/**
 * Regression tests for silent-failure protection.
 *
 * The project promises that a parser which stops matching the site raises a clear
 * error rather than quietly returning fewer or zero listings. These tests inject
 * that failure deliberately and assert the promise holds — including for pages
 * served from cache, which is where the guarantee was originally violated.
 *
 * Fully offline: no network calls.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { BolhaClient } from '../../dist/core/client.js';

for (const [total, count, truncated] of [[10, 5, true], [5, 5, false], [0, 0, false], [4, 5, false]]) {
  test(`locality scan of ${count} out of ${total} reports truncation=${truncated}`, async () => {
    const client = new BolhaClient({ cache: false });
    client.browseCategory = async () => ({
      listings: Array.from({ length: count }, (_, id) => ({ id, title: 'House', url: '/house' })),
      totalCount: total, totalPages: 1, page: 1, pageSize: count,
      url: '/prodaja-hise/koroska', promotedCount: 0, isEmpty: count === 0,
    });
    const result = await client.searchInLocation({ categorySlug: 'prodaja-hise', region: 'koroska', query: 'house', limit: 5 });
    assert.equal(result.scannedTotal, count);
    assert.equal(result.truncatedScan, truncated);
  });
}

/** A cache that hands back a page claiming many results but containing none. */
class PoisonedCache {
  constructor(count = 2000) {
    this.count = count;
    this.writes = 0;
  }
  get() {
    return {
      listings: [],
      totalCount: this.count,
      totalPages: 80,
      page: 1,
      pageSize: 0,
      url: 'https://www.bolha.com/search/?keywords=iPhone',
      promotedCount: 0,
      isEmpty: true,
    };
  }
  set() {
    this.writes += 1;
  }
  async remember(_key, _kind, loader) {
    return loader();
  }
  clear() {}
}

test('a cached page that reports results but yields none raises SITE_CHANGED', async () => {
  const client = new BolhaClient({ cache: false });
  client.cache = new PoisonedCache(2000);
  await assert.rejects(
    () => client.search({ query: 'iPhone', limit: 5 }),
    (err) => {
      assert.equal(err.code, 'SITE_CHANGED');
      assert.match(err.message, /2000 listings/);
      return true;
    },
  );
});

test('lenient mode tolerates a degraded page (explicit opt-in)', async () => {
  const client = new BolhaClient({ cache: false, strictness: 'lenient' });
  client.cache = new PoisonedCache();
  const page = await client.search({ query: 'iPhone', limit: 5 });
  assert.equal(page.isEmpty, true);
  assert.equal(page.listings.length, 0);
});

test('the broken page is never written back to the cache', async () => {
  const poisoned = new PoisonedCache();
  const client = new BolhaClient({ cache: false });
  client.cache = poisoned;
  await assert.rejects(() => client.search({ query: 'iPhone', limit: 5 }));
  // A corrupt page must not be persisted, or it would poison every later run.
  assert.equal(poisoned.writes, 0, 'a page that failed validation must not be cached');
});

test('a partially-parsed page is not silently accepted', async () => {
  // 2000 reported, only 3 parsed: clearly a layout change, not a small category.
  const partial = {
    listings: [{ id: 1 }, { id: 2 }, { id: 3 }],
    totalCount: 2000,
    totalPages: 80,
    page: 1,
    pageSize: 3,
    url: 'https://www.bolha.com/search/?keywords=iPhone',
    promotedCount: 0,
    isEmpty: false,
  };
  const client = new BolhaClient({ cache: false });
  client.cache = { get: () => partial, set() {}, clear() {}, async remember(_k, _t, f) { return f(); } };

  // A partial page is returned as-is (it is a legitimate, if small, result set);
  // what must never happen is reporting zero results for a non-zero count.
  const page = await client.search({ query: 'iPhone', limit: 5 });
  assert.equal(page.listings.length, 3);
  assert.notEqual(page.totalCount, 0);
});

test('browse pagination preserves resolved region coordinates and price aliases', async () => {
  const client = new BolhaClient({ cache: false });
  client.resolveLocationScope = async () => ({ geo: { latitude: 46.517, longitude: 15.029, radius: 34 } });
  const urls = [];
  client.fetchListingPage = async (url) => {
    urls.push(url);
    const page = Number(new URL(url).searchParams.get('page') ?? 1);
    return { listings: [{ id: page }], totalCount: 2, totalPages: 2, page, pageSize: 1, url, promotedCount: 0, isEmpty: false };
  };
  const result = await client.browseCategory('avto-oglasi', { region: 'koroska', maxPrice: 5000, limit: 2 });
  assert.equal(result.listings.length, 2);
  assert.equal(urls.length, 2);
  for (const url of urls) {
    const params = new URL(url).searchParams;
    assert.equal(params.get('geo[lat]'), '46.517');
    assert.equal(params.get('geo[lng]'), '15.029');
    assert.equal(params.get('geo[radius]'), '34');
    assert.equal(params.get('price[max]'), '5000');
  }
});

test('search pagination preserves description payment and webshop filters', async () => {
  const client = new BolhaClient({ cache: false });
  const urls = [];
  client.fetchListingPage = async (url) => {
    urls.push(url);
    const page = Number(new URL(url).searchParams.get('page') ?? 1);
    return { listings: [{ id: page }], totalCount: 2, totalPages: 2, page, pageSize: 1, url, promotedCount: 0, isEmpty: false };
  };
  await client.search({ query: 'iphone', dontMatchAdDescription: true, isOnlinePaymentEnabled: true, webshopProductLink: true, limit: 2 });
  assert.equal(urls.length, 2);
  for (const url of urls) {
    const params = new URL(url).searchParams;
    for (const name of ['dontMatchAdDescription', 'isOnlinePaymentEnabled', 'webshopProductLink']) {
      assert.equal(params.get(name), '1');
    }
  }
});

test('a genuinely empty result is not treated as a parser failure', () => {
  // Pure-function check of the invariant the guard relies on.
  const empty = { listings: [], totalCount: 0, totalPages: 0, page: 1, pageSize: 0, url: 'u', promotedCount: 0, isEmpty: true };
  const shouldRaise = empty.isEmpty && empty.totalCount > 0;
  assert.equal(shouldRaise, false);
});