/**
 * Unit tests for URL construction and query serialisation.
 * These run entirely offline — no network.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  buildQueryString,
  buildUrl,
  categoryUrl,
  normaliseSlug,
  parseBolhaCount,
  searchUrl,
  assertSort,
  assertCondition,
} from '../../dist/core/url.js';

test('buildQueryString omits empty values', () => {
  assert.equal(buildQueryString({ a: 'x', b: null, c: undefined, d: '' }), 'a=x');
});

test('buildQueryString keeps Bolha brackets literal', () => {
  const qs = buildQueryString({ 'price[min]': 100, 'price[max]': 200 });
  assert.equal(qs, 'price[min]=100&price[max]=200');
  assert.ok(!qs.includes('%5B'), 'brackets should not be percent-encoded');
});

test('buildQueryString repeats the key for arrays (Bolha style)', () => {
  assert.equal(buildQueryString({ 'geo[locationIds]': ['1', '2'] }), 'geo[locationIds]=1&geo[locationIds]=2');
});

test('buildQueryString encodes booleans as 1/0', () => {
  assert.equal(buildQueryString({ adsWithImages: true }), 'adsWithImages=1');
  assert.equal(buildQueryString({ adsWithImages: false }), 'adsWithImages=0');
});

test('searchUrl maps query -> keywords and omits default page', () => {
  const url = searchUrl({ keywords: 'iphone', base: 'https://www.bolha.com' });
  assert.equal(url, 'https://www.bolha.com/search/?keywords=iphone');
});

test('searchUrl preserves category-constrained keywords without inventing adaptedCategoryId', () => {
  assert.equal(
    searchUrl({ keywords: 'laptop', categoryId: 9605 }),
    'https://www.bolha.com/search/?keywords=laptop&categoryId=9605',
  );
  assert.equal(
    searchUrl({ keywords: 'laptop', categoryId: 9616, adaptedCategoryId: 9616 }),
    'https://www.bolha.com/search/?keywords=laptop&categoryId=9616&adaptedCategoryId=9616',
  );
});

test('searchUrl includes page only when > 1', () => {
  assert.ok(!searchUrl({ keywords: 'x', page: 1 }).includes('page='));
  assert.ok(searchUrl({ keywords: 'x', page: 2 }).includes('page=2'));
});

test('searchUrl serialises conditions as bracketed checkboxes', () => {
  const url = searchUrl({ keywords: 'x', conditions: ['new', 'used'] });
  assert.ok(url.includes('condition[new]=1'));
  assert.ok(url.includes('condition[used]=1'));
});

test('searchUrl serialises price range and geo', () => {
  const url = searchUrl({
    keywords: 'x',
    priceMin: 10,
    priceMax: 20,
    geo: { latitude: 46.05, longitude: 14.51, radius: 20 },
  });
  assert.ok(url.includes('price[min]=10'));
  assert.ok(url.includes('price[max]=20'));
  assert.ok(url.includes('geo[lat]=46.05'));
  assert.ok(url.includes('geo[radius]=20'));
});

test('searchUrl percent-encodes Slovenian characters', () => {
  const url = searchUrl({ keywords: 'češnjevo drevo' });
  assert.ok(url.includes('%C4%8De%C5%A1njevo'), `expected encoded diacritics in ${url}`);
  // The raw value must not appear un-encoded.
  assert.ok(!url.includes('češnjevo'));
});

test('buildUrl orders params by Bolha canonical order', () => {
  const url = buildUrl('/search/', {
    page: 2,
    keywords: 'x',
    sort: 'new',
    'price[min]': 5,
  });
  const keys = [...new URL(url).searchParams.keys()];
  assert.deepEqual(keys, ['keywords', 'price[min]', 'sort', 'page']);
});

test('categoryUrl normalises slugs and rejects empty', () => {
  assert.equal(categoryUrl({ slug: '/racunalnistvo/' }), 'https://www.bolha.com/racunalnistvo');
  assert.equal(categoryUrl({ slug: 'https://www.bolha.com/avto-oglasi' }), 'https://www.bolha.com/avto-oglasi');
  assert.throws(() => categoryUrl({ slug: '' }), /slug is required/);
});

test('normaliseSlug strips scheme, slashes and query', () => {
  assert.equal(normaliseSlug('https://www.bolha.com/a/b/?x=1'), 'a/b');
  assert.equal(normaliseSlug('///a/b///'), 'a/b');
});

test('assertSort / assertCondition reject unknown values', () => {
  assert.throws(() => assertSort('bogus'), /Unknown sort order/);
  assert.throws(() => assertCondition('broken'), /Unknown condition/);
  assert.doesNotThrow(() => assertSort('cheap'));
  assert.doesNotThrow(() => assertCondition('defective'));
});

test('parseBolhaCount handles Slovenian thousands separators', () => {
  assert.equal(parseBolhaCount('1.482'), 1482);
  assert.equal(parseBolhaCount('310.433'), 310433);
  assert.equal(parseBolhaCount('0'), 0);
  assert.equal(parseBolhaCount(null), null);
  assert.equal(parseBolhaCount('n/a'), null);
});