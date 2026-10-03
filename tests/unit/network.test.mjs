/**
 * Network-failure regression tests.
 *
 * The objective requires that "network failures ... are handled cleanly". These
 * tests inject each failure mode and assert a typed error, a prompt return, and a
 * bounded retry budget. Offline except for two checks that use a deliberately
 * unresolvable host and bolha's own 404 page.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { BolhaClient } from '../../dist/core/client.js';
import { isBolhaError } from '../../dist/core/errors.js';

test('an unresolvable host produces NETWORK_ERROR, not a raw fetch rejection', async () => {
  const client = new BolhaClient({
    baseUrl: 'https://this-host-does-not-exist-zzz9.invalid',
    maxRetries: 1,
    timeoutMs: 5000,
    cache: false,
  });
  await assert.rejects(
    () => client.getTopCategories(),
    (err) => {
      assert.ok(isBolhaError(err), 'expected a BolhaError');
      assert.equal(err.code, 'NETWORK_ERROR');
      return true;
    },
  );
});

test('a 404 is surfaced as HTTP_ERROR carrying the status', async () => {
  const client = new BolhaClient({ maxRetries: 1, cache: false });
  await assert.rejects(
    () => client.http.get('/definitely-not-a-page-zzz9'),
    (err) => {
      assert.equal(err.code, 'HTTP_ERROR');
      assert.equal(err.status, 404);
      return true;
    },
  );
});

test('a request that exceeds its timeout fails within the budget', async () => {
  const client = new BolhaClient({ baseUrl: 'https://httpbin.org', timeoutMs: 1, maxRetries: 1, cache: false });
  const started = Date.now();
  await assert.rejects(
    () => client.http.get('/delay/5'),
    (err) => {
      assert.ok(isBolhaError(err));
      assert.ok(['TIMEOUT', 'NETWORK_ERROR'].includes(err.code), `unexpected code ${err.code}`);
      return true;
    },
  );
  assert.ok(Date.now() - started < 10_000, 'must not hang');
});

test('an AbortSignal cancels the request promptly', async () => {
  const client = new BolhaClient({ maxRetries: 1, cache: false });
  const controller = new AbortController();
  setTimeout(() => controller.abort(), 50);
  const started = Date.now();
  await assert.rejects(() => client.http.get('/', { signal: controller.signal }));
  assert.ok(Date.now() - started < 3000, 'abort must be observed quickly');
});

test('a 5xx is retried and the attempt count is reported', async () => {
  const client = new BolhaClient({ maxRetries: 3, retryBaseDelayMs: 10, retryMaxDelayMs: 20, cache: false });
  const realFetch = globalThis.fetch;
  let attempts = 0;
  globalThis.fetch = async () => {
    attempts += 1;
    return new Response('boom', { status: 500 });
  };
  try {
    await assert.rejects(() => client.http.get('/whatever'), (err) => err.code === 'HTTP_ERROR');
    assert.equal(attempts, 3, 'should retry up to maxRetries');
  } finally {
    globalThis.fetch = realFetch;
  }
});

test('the retry budget is bounded and cannot loop forever', async () => {
  const client = new BolhaClient({ maxRetries: 3, retryBaseDelayMs: 5, retryMaxDelayMs: 10, cache: false });
  const realFetch = globalThis.fetch;
  let attempts = 0;
  globalThis.fetch = async () => {
    attempts += 1;
    return new Response('x', { status: 503 });
  };
  const started = Date.now();
  try {
    await client.http.get('/x').catch(() => {});
    assert.ok(attempts <= 4, `expected a bounded number of attempts, got ${attempts}`);
    assert.ok(Date.now() - started < 5000);
  } finally {
    globalThis.fetch = realFetch;
  }
});

test('a 4xx is not retried (it will never succeed)', async () => {
  const client = new BolhaClient({ maxRetries: 3, retryBaseDelayMs: 5, cache: false });
  const realFetch = globalThis.fetch;
  let attempts = 0;
  globalThis.fetch = async () => {
    attempts += 1;
    return new Response('nope', { status: 403 });
  };
  try {
    await client.http.get('/x').catch(() => {});
    assert.equal(attempts, 1, 'a 403 must not be retried');
  } finally {
    globalThis.fetch = realFetch;
  }
});