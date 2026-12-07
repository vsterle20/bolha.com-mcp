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
import { HttpClient } from '../../dist/core/http.js';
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

test('fetch confines initial URLs to the configured origin', async () => {
  const client = new HttpClient({ minRequestIntervalMs: 0 });
  const realFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url) => { calls.push(url); return new Response('ok'); };
  try {
    for (const url of ['http://127.0.0.1/', 'https://www.bolha.com.evil.test/', '//127.0.0.1/',
      'https://www.bolha.com@127.0.0.1/', 'https://user@www.bolha.com/', 'file:///etc/passwd',
      'https://www.bolha.com:444/']) {
      await assert.rejects(() => client.get(url), { code: 'INVALID_ARGUMENT' });
    }
    assert.equal(calls.length, 0);
    await client.get('/safe');
    await client.get('https://www.bolha.com/other');
    assert.deepEqual(calls, ['https://www.bolha.com/safe', 'https://www.bolha.com/other']);
  } finally { globalThis.fetch = realFetch; }
});

test('redirects are validated before following and same-origin redirects work', async () => {
  const client = new HttpClient({ minRequestIntervalMs: 0, maxRetries: 3 });
  const realFetch = globalThis.fetch;
  const calls = [];
  try {
    globalThis.fetch = async (url, options) => {
      calls.push(url);
      assert.equal(options.redirect, 'manual');
      return new Response(null, { status: 302, headers: { location: 'http://127.0.0.1/secret' } });
    };
    await assert.rejects(() => client.get('/start'), { code: 'INVALID_ARGUMENT' });
    assert.equal(calls.length, 1);
    calls.length = 0;
    globalThis.fetch = async (url) => {
      calls.push(url);
      return calls.length === 1
        ? new Response(null, { status: 301, headers: { location: '/end' } })
        : new Response('ok');
    };
    const response = await client.get('/start');
    assert.deepEqual(calls, ['https://www.bolha.com/start', 'https://www.bolha.com/end']);
    assert.equal(response.url, 'https://www.bolha.com/end');
  } finally { globalThis.fetch = realFetch; }
});

test('redirect loops are bounded and custom base origins remain usable', async () => {
  const client = new HttpClient({ baseUrl: 'http://localhost:8123', minRequestIntervalMs: 0 });
  const realFetch = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async () => { calls++; return new Response(null, { status: 302, headers: { location: '/loop' } }); };
  try {
    await assert.rejects(() => client.get('/start'), { code: 'INVALID_ARGUMENT' });
    assert.equal(calls, 21);
    await assert.rejects(() => client.get('http://localhost:8124/'), { code: 'INVALID_ARGUMENT' });
  } finally { globalThis.fetch = realFetch; }
});

test('semaphore transfers a released permit to its queued waiter before newcomers', async () => {
  const client = new HttpClient({ maxConcurrency: 1, minRequestIntervalMs: 0 });
  const gate = client.semaphore;
  await gate.acquire();
  let waiterAcquired = false;
  let newcomerAcquired = false;
  const waiter = gate.acquire().then(() => { waiterAcquired = true; });
  gate.release();
  const newcomer = gate.acquire().then(() => { newcomerAcquired = true; });
  await waiter;
  await Promise.resolve();
  try {
    assert.equal(waiterAcquired, true);
    assert.equal(newcomerAcquired, false, 'newcomer must not steal a reserved permit');
  } finally {
    gate.release();
    await newcomer;
    gate.release();
  }
});

test('simultaneous requests respect the concurrency limit under contention', async () => {
  const client = new HttpClient({ maxConcurrency: 2, minRequestIntervalMs: 0, maxRetries: 1 });
  const realFetch = globalThis.fetch;
  let active = 0;
  let peak = 0;
  globalThis.fetch = async () => {
    active++;
    peak = Math.max(peak, active);
    await new Promise((resolve) => setTimeout(resolve, 10));
    active--;
    return new Response('ok');
  };
  try {
    await Promise.all(Array.from({ length: 8 }, (_, i) => client.get(`/concurrency-${i}`)));
    assert.equal(peak, 2);
  } finally {
    globalThis.fetch = realFetch;
  }
});

test('pacing spaces actual fetch starts including queued requests, redirects, and retries', async () => {
  const interval = 35;
  const client = new HttpClient({ maxConcurrency: 2, minRequestIntervalMs: interval,
    maxRetries: 2, retryBaseDelayMs: 0, retryMaxDelayMs: 0 });
  const realFetch = globalThis.fetch;
  const starts = [];
  let first = true;
  let retry = true;
  globalThis.fetch = async (url) => {
    starts.push({ url, time: Date.now() });
    if (url.endsWith('/hold')) await new Promise((resolve) => setTimeout(resolve, 120));
    if (url.endsWith('/redirect') && first) {
      first = false;
      return new Response(null, { status: 302, headers: { location: '/end' } });
    }
    if (url.endsWith('/retry') && retry) {
      retry = false;
      return new Response('retry', { status: 503 });
    }
    return new Response('ok');
  };
  try {
    await Promise.all(['/hold', '/redirect', '/retry', '/four', '/five'].map((path) => client.get(path)));
    assert.equal(starts.length, 7);
    for (let i = 1; i < starts.length; i++) {
      assert.ok(starts[i].time - starts[i - 1].time >= interval - 1,
        `fetches ${starts[i - 1].url} and ${starts[i].url} started too close together`);
    }
  } finally { globalThis.fetch = realFetch; }
});

test('retry backoff does not occupy a concurrency permit', async () => {
  const client = new HttpClient({ maxConcurrency: 1, minRequestIntervalMs: 0,
    maxRetries: 2, retryBaseDelayMs: 150, retryMaxDelayMs: 150 });
  const realFetch = globalThis.fetch;
  const calls = [];
  let notifyRetry;
  const retryStarted = new Promise((resolve) => { notifyRetry = resolve; });
  globalThis.fetch = async (url) => {
    calls.push(url);
    if (url.endsWith('/retry') && calls.length === 1) {
      notifyRetry();
      return new Response('retry', { status: 503 });
    }
    return new Response('ok');
  };
  try {
    const retrying = client.get('/retry');
    await retryStarted;
    await client.get('/other');
    await retrying;
    assert.deepEqual(calls.map((url) => new URL(url).pathname), ['/retry', '/other', '/retry']);
  } finally { globalThis.fetch = realFetch; }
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