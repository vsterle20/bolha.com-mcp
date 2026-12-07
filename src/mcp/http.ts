import { timingSafeEqual } from 'node:crypto';
import { createMcpHandler } from '@modelcontextprotocol/server';
import { BolhaClient } from '../core/client.js';
import { createBolhaMcpServer } from './server.js';

export const MAX_REQUEST_BYTES = 1024 * 1024;

// A shared client preserves pacing inside a warm instance; disk caching is never enabled.
const client = new BolhaClient({ cache: false, maxConcurrency: 1, minRequestIntervalMs: 700, timeoutMs: 15_000, maxRetries: 1 });
const handler = createMcpHandler(() => createBolhaMcpServer(client), {
  legacy: 'stateless', maxRequestBodySize: MAX_REQUEST_BYTES, responseMode: 'json', maxSubscriptions: 0,
});

export default async function handleRequest(request: Request): Promise<Response> {
  const secret = process.env.MCP_AUTH_TOKEN;
  if (!secret || !secret.trim()) return new Response('MCP authentication is not configured', { status: 503, headers: { 'cache-control': 'no-store' } });
  const auth = request.headers.get('authorization') ?? '';
  const expected = Buffer.from(`Bearer ${secret}`);
  const actual = Buffer.from(auth);
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) {
    return new Response('Unauthorized', { status: 401, headers: { 'www-authenticate': 'Bearer', 'cache-control': 'no-store' } });
  }
  const origin = request.headers.get('origin');
  if (origin && origin !== new URL(request.url).origin) return new Response('Origin not allowed', { status: 403 });
  const length = request.headers.get('content-length');
  if (length && /^\d+$/.test(length) && Number(length) > MAX_REQUEST_BYTES) return new Response('Request too large', { status: 413 });
  return handler.fetch(request);
}
