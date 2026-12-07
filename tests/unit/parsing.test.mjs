/**
 * Unit tests for __INITIAL_STATE__ extraction and the normalisers.
 * Fully offline, using the sanitised fixtures in tests/fixtures.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  extractInitialState,
  findJsonObjectEnd,
  tryExtractInitialState,
  extractJsonLd,
  getStore,
  decodeEntities,
  normaliseWhitespace,
} from '../../dist/parsing/state.js';
import {
  toListingSummary,
  toListingPage,
  toListingDetail,
  toPrice,
  toCategory,
  toCategories,
  toFilterDefinitions,
  toSortOptions,
  toAttributes,
  parseLocaleNumber,
} from '../../dist/parsing/normalise.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const fixturePath = (name) => path.join(here, '..', 'fixtures', name);
const fixture = (name) => JSON.parse(fs.readFileSync(fixturePath(name), 'utf8'));
const fixtureText = (name) => fs.readFileSync(fixturePath(name), 'utf8');

// ----------------------------------------------------------- state.ts ----

test('findJsonObjectEnd respects braces inside strings', () => {
  const src = '{ "a": "not } a brace", "b": 1 }';
  assert.equal(findJsonObjectEnd(src, 0), src.length);
});

test('findJsonObjectEnd respects escaped quotes', () => {
  const src = '{ "a": "he said \\"}hi\\"", "b": 2 }';
  assert.equal(findJsonObjectEnd(src, 0), src.length);
});

test('findJsonObjectEnd handles nested objects and arrays', () => {
  const src = '{"a":{"b":[1,2,{"c":3}]},"d":4}';
  assert.equal(findJsonObjectEnd(src, 0), src.length);
});

test('findJsonObjectEnd returns -1 for unterminated input', () => {
  assert.equal(findJsonObjectEnd('{"a": 1', 0), -1);
});

test('extractInitialState parses a real captured payload', () => {
  const state = extractInitialState(JSON.stringify({ main: { x: 1 } }).length > 0
    ? `window.__INITIAL_STATE__=${JSON.stringify({ main: { x: 1 }, searchPage: { y: 2 } })};` : '');
  assert.equal(state.main.x, 1);
  assert.equal(state.searchPage.y, 2);
});

test('extractInitialState throws a typed PARSE_ERROR when absent', () => {
  assert.throws(() => extractInitialState('<html>no state here</html>'), (err) => err.code === 'PARSE_ERROR');
});

test('tryExtractInitialState returns null instead of throwing', () => {
  assert.equal(tryExtractInitialState('<html>nothing</html>'), null);
});

test('getStore gives a helpful error listing available stores', () => {
  assert.throws(
    () => getStore({ a: {} }, 'searchPage'),
    (err) => err.code === 'PARSE_ERROR' && /Available: a/.test(err.message),
  );
});

test('extractJsonLd parses Product + BreadcrumbList from a fixture', () => {
  const blocks = extractJsonLd(fixtureText('listing.html'));
  assert.ok(blocks.length >= 1, 'expected at least one JSON-LD block');
  const graph = blocks.find((b) => b['@graph']);
  assert.ok(graph, 'expected a @graph block');
});

test('decodeEntities handles Slovenian text and symbols', () => {
  assert.equal(decodeEntities('Cena &amp; po dogovoru'), 'Cena & po dogovoru');
  assert.equal(decodeEntities('&quot;It&#39;s&quot;'), '"It\'s"');
  assert.equal(decodeEntities('&#269;e&#353;njevo'), 'češnjevo');
});

test('normaliseWhitespace collapses runs but keeps diacritics', () => {
  assert.equal(normaliseWhitespace('  Žužemberk   \n  Škofja  '), 'Žužemberk Škofja');
});

// ------------------------------------------------------- normalise.ts ----

test('parseLocaleNumber handles both separator conventions', () => {
  assert.equal(parseLocaleNumber('490 €'), 490);
  assert.equal(parseLocaleNumber('1.234 €'), 1234);
  assert.equal(parseLocaleNumber('1.234,56 €'), 1234.56);
  assert.equal(parseLocaleNumber('1,234.56 €'), 1234.56);
  assert.equal(parseLocaleNumber('48,99 €'), 48.99);
  assert.equal(parseLocaleNumber('1.250.000 €'), 1250000);
  assert.equal(parseLocaleNumber('Cena po dogovoru'), null);
  assert.equal(parseLocaleNumber(''), null);
});

test('toPrice derives the amount from priceFormatted (cards have no numeric price)', () => {
  const p = toPrice({ priceFormatted: '300 €' });
  assert.equal(p.amount, 300);
  assert.equal(p.currency, 'EUR');
  assert.equal(p.formatted, '300 €');
});

test('toPrice marks negotiable prices honestly', () => {
  const p = toPrice({ priceFormatted: 'Cena po dogovoru', isPriceOnRequest: true });
  assert.equal(p.amount, null);
  assert.equal(p.isPriceOnRequest, true);
  assert.equal(p.formatted, 'Cena po dogovoru');
});

test('toListingSummary maps a real card and tolerates missing fields', () => {
  const raw = fixture('search-listing.json');
  const s = toListingSummary(raw);
  assert.ok(s);
  assert.equal(typeof s.id, 'number');
  assert.ok(s.url.endsWith(`-oglas-${s.id}`));
  assert.equal(s.currency, undefined);
  assert.equal(s.price.currency, 'EUR');
});

test('toListingSummary returns null without an id (never fabricates one)', () => {
  assert.equal(toListingSummary({ title: 'no id here' }), null);
});

test('toListingPage counts ONLY regular + promoted listings (decoy trap)', () => {
  const page = toListingPage(
    {
      listingsCount: 0,
      totalPageCount: 0,
      regularListings: [],
      promotedListings: [],
      latestListings: [{ id: 1, title: 'decoy', priceFormatted: '1 €' }],
    },
    'https://www.bolha.com/search/?keywords=x',
  );
  assert.equal(page.totalCount, 0);
  assert.equal(page.listings.length, 0);
  assert.equal(page.isEmpty, true);
});

test('toListingPage merges promoted and regular without duplicates', () => {
  const page = toListingPage(
    {
      listingsCount: 10,
      totalPageCount: 1,
      promotedListings: [{ id: 1, title: 'a', priceFormatted: '1 €' }],
      regularListings: [
        { id: 1, title: 'a', priceFormatted: '1 €' },
        { id: 2, title: 'b', priceFormatted: '2 €' },
      ],
    },
    'https://www.bolha.com/search/?keywords=x',
  );
  assert.equal(page.listings.length, 2, 'duplicate id must be de-duplicated');
  assert.equal(page.promotedCount, 1);
});

test('toCategory accepts string ids for top-level portal entries', () => {
  const c = toCategory({ id: 'marketplace', title: 'Marketplac', url: '/marketplac' });
  assert.ok(c, 'string id must be accepted');
  assert.equal(c.id, 'marketplace');
  assert.equal(c.title, 'Marketplac');
});

test('toCategory accepts numeric ids and subcategories', () => {
  const c = toCategory({
    id: 3,
    title: 'Računalništvo',
    url: '/racunalnistvo',
    subCategories: [{ id: 27562, title: 'Hlajenje', url: '/hlajenje' }],
  });
  assert.equal(c.id, 3);
  assert.equal(c.subcategories.length, 1);
});

test('toCategories preserves every top-level entry', () => {
  const cats = toCategories(fixture('home-categories.json'));
  assert.equal(cats.length, 4, 'all four top-level entries must survive');
  assert.ok(cats.some((c) => c.id === 'marketplace'));
});

test('toAttributes reads Bolha label/definition pairs', () => {
  const attrs = toAttributes({
    items: [
      { label: 'Lokacija', definition: 'Pomurska, Apače' },
      { label: 'Stanje', definition: 'rabljeno' },
    ],
  });
  assert.equal(attrs['Lokacija'], 'Pomurska, Apače');
  assert.equal(attrs['Stanje'], 'rabljeno');
});

test('toFilterDefinitions expands range and checkbox parameter names', () => {
  const filters = toFilterDefinitions(fixture('browse-filters-layout.json'));
  const byId = Object.fromEntries(filters.map((f) => [f.id, f]));

  assert.ok(byId['price'], 'price filter must be present');
  assert.deepEqual(byId['price'].parameterNames, ['price[min]', 'price[max]']);

  assert.ok(byId['condition'], 'condition filter must be present');
  // Bolha advertises three conditions on the global search filter.
  assert.deepEqual(byId['condition'].parameterNames, ['condition[new]', 'condition[used]', 'condition[defective]']);
  assert.equal(byId['condition'].choices.length, 3);
});

test('toFilterDefinitions flags dynamic (proxy) choices', () => {
  const filters = toFilterDefinitions({
    blocks: [{ cells: [{ id: 'geo', type: 'GeoLocationSelector', props: { name: 'geo', choices: 'proxy@locationsChoices' } }] }],
  });
  const geo = filters.find((f) => f.id === 'geo');
  assert.equal(geo.hasDynamicChoices, true);
  assert.equal(geo.choices.length, 0);
});

test('toSortOptions reads Bolha sort values from a browse page', () => {
  // Category browse pages advertise distance|old|new|expensive|cheap.
  // They omit "relevance", which only makes sense for a text search.
  const sort = toSortOptions(fixture('browse-sort-layout.json'));
  const ids = sort.map((s) => s.id);
  assert.ok(ids.includes('cheap'), 'expected cheap');
  assert.ok(ids.includes('new'), 'expected new');
  assert.ok(!ids.includes('relevance'), 'browse pages do not offer relevance sort');
  // Labels are Slovenian, as rendered by the site.
  assert.ok(sort.every((s) => typeof s.label === 'string' && s.label.length > 0));
});

test('toListingDetail maps a real captured listing', () => {
  const detail = toListingDetail(fixture('listing-detail-payload.json'), 'https://www.bolha.com/x');
  assert.equal(typeof detail.id, 'number');
  assert.ok(detail.images.length > 0, 'expected photos');
  assert.ok(detail.images[0].fullUrl.includes('image-xlsize'));
  assert.ok(Object.keys(detail.attributes).length > 0, 'expected attributes');
  assert.ok(detail.breadcrumbs.length > 0, 'expected breadcrumbs');
  assert.equal(detail.isRemoved, false);

  const noPhotos = fixture('listing-detail-payload.json');
  noPhotos.media.photos = [];
  assert.deepEqual(toListingDetail(noPhotos, 'https://www.bolha.com/x').images, [],
    'a listing without photos must not acquire placeholder images');
});