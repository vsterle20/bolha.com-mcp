import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { Readable, Writable } from 'node:stream';
import ts from 'typescript';
import { pipeline } from 'node:stream/promises';
import { readFile } from 'node:fs/promises';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';

// Bridge real HTTP traffic to the Fetch API handler without emulating Vercel.
// No calls to bolha.com are needed: listing tools and invalid arguments are local.
const token = 'test-secret-with-sufficient-length';
const originalToken = process.env.MCP_AUTH_TOKEN;
let server;
let endpoint;

before(async () => {
  process.env.MCP_AUTH_TOKEN = token;
  const { default: handler, MAX_REQUEST_BYTES } = await import('../../dist/mcp/http.js');
  assert.equal(typeof handler, 'function', 'http.ts must default-export a Fetch request handler');
  assert.equal(MAX_REQUEST_BYTES, 1024 * 1024);
  server = createServer((req, res) => {
    (async () => {
      const request = new Request(`http://127.0.0.1:${server.address().port}${req.url}`, {
        method: req.method,
        headers: req.headers,
        ...(req.method === 'GET' || req.method === 'HEAD' ? {} : { body: Readable.toWeb(req), duplex: 'half' }),
      });
      const response = await handler(request);
      // A Fetch handler may reject on headers alone; drain unread Node input so
      // keep-alive connections are safe and the response reaches the client.
      if (!req.readableEnded && !req.destroyed) {
        req.resume();
      }
      res.writeHead(response.status, Object.fromEntries(response.headers));
      if (response.body) await pipeline(Readable.fromWeb(response.body), res);
      else res.end();
    })().catch((error) => {
      if (!res.headersSent) res.writeHead(500);
      res.end(String(error));
    });
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  endpoint = new URL('/api/mcp', `http://127.0.0.1:${server.address().port}`);
});

after(async () => {
  if (originalToken === undefined) delete process.env.MCP_AUTH_TOKEN;
  else process.env.MCP_AUTH_TOKEN = originalToken;
  if (server) {
    server.closeAllConnections();
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
});

test('Vercel adapter settles and cancels its source on response disconnect', async () => {
  // Compile the actual Vercel entrypoint, substituting only its Fetch handler so
  // the source stream can remain open until the simulated client disconnects.
  const source = await readFile(new URL('../../api/mcp.ts', import.meta.url), 'utf8');
  const compiled = ts.transpileModule(source.replace(
    "import handleRequest from '../src/mcp/http.js';",
    'const handleRequest = globalThis.__testMcpHandler;',
  ), { compilerOptions: { module: ts.ModuleKind.ES2022, target: ts.ScriptTarget.ES2022 } }).outputText;
  let cancelled;
  const cancellation = new Promise((resolve) => { cancelled = resolve; });
  globalThis.__testMcpHandler = async () => new Response(new ReadableStream({
    start(controller) { controller.enqueue(new TextEncoder().encode('first')); },
    cancel(reason) { cancelled(reason); },
  }));
  try {
    const { default: adapter } = await import(`data:text/javascript;base64,${Buffer.from(compiled).toString('base64')}`);
    const req = Readable.from([]);
    Object.assign(req, { method: 'GET', url: '/api/mcp', headers: {} });
    let disconnect;
    const disconnected = new Promise((resolve) => { disconnect = resolve; });
    const res = new Writable({ write(_chunk, _encoding, callback) { callback(); disconnect(); } });
    res.setHeader = () => {};
    const result = adapter(req, res);
    await disconnected;
    res.destroy();
    let timer;
    try {
      await Promise.race([
        Promise.all([result, cancellation]),
        new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('adapter did not settle and cancel source')), 1000); }),
      ]);
    } finally { clearTimeout(timer); }
    assert.equal(res.destroyed, true);
  } finally { delete globalThis.__testMcpHandler; }
});

const headers = (authorization = `Bearer ${token}`) => ({
  ...(authorization === null ? {} : { authorization }),
  'content-type': 'application/json',
  accept: 'application/json, text/event-stream',
});
const rpc = (method, id = 1, params = {}) => JSON.stringify({ jsonrpc: '2.0', id, method, params });
const post = (body, authorization) => fetch(endpoint, { method: 'POST', headers: headers(authorization), body });

test('bearer authentication rejects missing, incorrect and malformed credentials', async () => {
  for (const authorization of [null, 'Bearer wrong', `Basic ${token}`, `Bearer ${token}extra`]) {
    const response = await post(rpc('tools/list'), authorization);
    assert.equal(response.status, 401, `authorization ${authorization} must be rejected`);
    assert.ok(!response.headers.has('mcp-session-id'));
    await response.body?.cancel();
  }
});

test('missing or empty configured token fails closed', async () => {
  try {
    for (const value of [undefined, '']) {
      if (value === undefined) delete process.env.MCP_AUTH_TOKEN;
      else process.env.MCP_AUTH_TOKEN = value;
      const response = await post(rpc('tools/list'));
      assert.ok(response.status >= 400, `unconfigured token returned ${response.status}`);
      await response.body?.cancel();
    }
  } finally {
    process.env.MCP_AUTH_TOKEN = token;
  }
});

test('rejects invalid JSON and bodies larger than 1 MiB', async () => {
  const invalid = await post('{');
  assert.ok(invalid.status >= 400 && invalid.status < 500, `invalid JSON returned ${invalid.status}`);
  await invalid.body?.cancel();
  // Call the Fetch handler directly: Vercel owns the Node request-body adapter.
  const { default: handler } = await import('../../dist/mcp/http.js');
  const body = ' '.repeat(1024 * 1024 + 1);
  const oversized = await handler(new Request(endpoint, { method: 'POST', headers: { ...headers(), 'content-length': String(body.length) }, body }));
  assert.equal(oversized.status, 413);
  await oversized.body?.cancel();
  const streamed = await handler(new Request(endpoint, { method: 'POST', headers: headers(), body }));
  assert.equal(streamed.status, 413, 'body limit must apply even without Content-Length');
  await streamed.body?.cancel();
});

test('real MCP HTTP clients initialize and use tools without server sessions', async () => {
  const realFetch = globalThis.fetch;
  const categories = JSON.parse(await readFile(new URL('../fixtures/home-categories.json', import.meta.url), 'utf8'));
  let upstreamCalls = 0;
  globalThis.fetch = async (url, init) => {
    const parsed = new URL(url instanceof Request ? url.url : url);
    if (parsed.hostname === 'www.bolha.com' || parsed.hostname === 'bolha.com') {
      upstreamCalls++;
      return new Response(`<script>window.__INITIAL_STATE__=${JSON.stringify({ homePage: { categories } })}</script>`, { status: 200 });
    }
    assert.equal(parsed.origin, endpoint.origin, 'unexpected network access');
    return realFetch(url, init);
  };
  try {
  for (let i = 0; i < 2; i++) {
    const requests = [];
    const client = new Client({ name: `http-test-${i}`, version: '1.0.0' });
    const transport = new StreamableHTTPClientTransport(endpoint, {
      requestInit: { headers: { authorization: `Bearer ${token}` } },
      fetch: async (url, init) => {
        requests.push({ method: init?.method, headers: new Headers(init?.headers) });
        const response = await fetch(url, init);
        assert.ok(!response.headers.has('mcp-session-id'), 'endpoint must not create sessions');
        return response;
      },
    });
    try {
      await client.connect(transport).catch((error) => { throw new Error('initialize failed', { cause: error }); });
      const { tools } = await client.listTools().catch((error) => { throw new Error('tools/list failed', { cause: error }); });
      assert.ok(tools.some((tool) => tool.name === 'bolha_search'));
      const categoryResult = await client.callTool({ name: 'bolha_get_categories', arguments: {} });
      assert.notEqual(categoryResult.isError, true);
      assert.ok(categoryResult.structuredContent?.categories?.length > 0);
      const result = await client.callTool({ name: 'bolha_search', arguments: { query: 'x', limit: 5000 } });
      assert.equal(result.isError, true, 'invalid tool arguments must be rejected locally');
      assert.ok(requests.filter((r) => r.method === 'POST').length >= 3);
      assert.ok(requests.every((r) => !r.headers.has('mcp-session-id')), 'client must not need a session ID');
    } finally {
      await client.close();
    }
  }
  assert.ok(upstreamCalls >= 1, 'a successful tool call must exercise the mocked upstream');
  } finally {
    globalThis.fetch = realFetch;
  }
});
