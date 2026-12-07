import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import handleRequest from '../src/mcp/http.js';

// Keep the raw stream so the SDK's byte limit applies before JSON parsing.
export const config = { api: { bodyParser: false }, maxDuration: 60 };

export default async function mcp(req: IncomingMessage, res: ServerResponse): Promise<void> {
  try {
    const headers = new Headers();
    for (const [name, value] of Object.entries(req.headers)) {
      if (Array.isArray(value)) for (const entry of value) headers.append(name, entry);
      else if (value !== undefined) headers.set(name, value);
    }
    // Vercel supplies this host. It is not used as an outbound URL.
    const url = new URL(req.url ?? '/api/mcp', `https://${headers.get('host') ?? 'localhost'}`);
    const method = req.method ?? 'GET';
    const init: RequestInit & { duplex?: 'half' } = { method, headers };
    if (method !== 'GET' && method !== 'HEAD') {
      init.body = Readable.toWeb(req) as ReadableStream;
      init.duplex = 'half';
    }
    const response = await handleRequest(new Request(url, init));
    // Authentication and declared-length rejections can leave the request unread.
    if (!req.readableEnded && !req.destroyed) req.resume();
    res.statusCode = response.status;
    response.headers.forEach((value, key) => res.setHeader(key, value));
    if (!response.body) { res.end(); return; }
    await pipeline(Readable.fromWeb(response.body as import('node:stream/web').ReadableStream), res);
  } catch {
    if (!res.destroyed) {
      if (!res.headersSent) res.statusCode = 500;
      res.end();
    }
  }
}
