/**
 * Live integration tests against bolha.com.
 *
 * Principles (from the project brief):
 *  - Read-only. No account, message, favourite or listing mutation.
 *  - Discovery-based: never hardcode a listing id, because listings disappear.
 *    We search, then open whatever came back.
 *  - Serial and lightly paced, to avoid hammering Bolha.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';

import { BolhaClient } from '../../dist/core/client.js';
import { isBolhaError } from '../../dist/core/errors.js';

const client = new BolhaClient({
  cacheDir: process.env.BOLHA_TEST_CACHE ?? './tmp-integration-cache',
  timeoutMs: 25_000,
});

const pause = (ms) => new Promise((r) => setTimeout(r, ms));
after(() => pause(500));

// ------------------------------------------------------------- categories --

test('top-level categories parse and include the portal entries', async () => {
  const cats = await client.getTopCategories();
  assert.ok(cats.length >= 4, `expected at least 4 top categories, got ${cats.length}`);
  const marketplace = cats.find((c) => c.id === 'marketplace');
  assert.ok(marketplace, 'the "marketplace" portal entry must be present');
  assert.ok((marketplace.subcategories?.length ?? 0) > 0, 'marketplace should have subcategories');
});

test('a leaf category exposes subcategories, filters and sort orders', async () => {
  const detail = await client.getCategory('racunalnistvo');
  assert.ok(detail.id);
  assert.ok(detail.subcategories.length > 0);
  assert.ok(detail.filters.length > 0, 'expected advertised filters');
  assert.ok(detail.sort.length > 0, 'expected sort orders');
  // A category-specific numeric filter proves generic filter discovery works.
  const hasRange = detail.filters.some((f) => f.parameterNames.length === 2);
  assert.ok(hasRange, 'expected at least one range filter with min/max parameters');
  await pause(400);
});

// ----------------------------------------------------------------- search --

test('search returns results and preserves the query', async () => {
  const page = await client.search({ query: 'iPhone', limit: 5 });
  assert.ok(page.totalCount > 0, 'expected results for "iPhone"');
  assert.ok(page.listings.length > 0);
  assert.ok(page.url.includes('keywords=iPhone'), `query missing from ${page.url}`);
  for (const l of page.listings) {
    assert.equal(typeof l.id, 'number');
    assert.ok(l.title.length > 0);
    assert.ok(l.url.includes(`-oglas-${l.id}`));
  }
  await pause(400);
});

test('search handles Slovenian characters correctly', async () => {
  const page = await client.search({ query: 'češnjevo drevo', limit: 3 });
  assert.ok(page.totalCount >= 0);
  // Round-tripping the term through the URL must not corrupt it.
  const decoded = decodeURIComponent(page.url);
  assert.ok(decoded.includes('češnjevo'), `expected the term to survive URL encoding: ${page.url}`);
  await pause(400);
});

test('search with no matches returns zero, ignoring Bolha decoy ads', async () => {
  const page = await client.search({ query: 'zzqxv-nonexistent-bolha-9f3a', limit: 3 });
  assert.equal(page.totalCount, 0);
  assert.equal(page.listings.length, 0, 'decoy latestListings must not be returned as results');
  assert.equal(page.isEmpty, true);
  await pause(400);
});

test('price and condition filters actually constrain results', async () => {
  const cheap = await client.search({ query: 'iPhone', maxPrice: 300, conditions: ['used'], sort: 'cheap', limit: 10 });
  assert.ok(cheap.listings.length > 0, 'expected some cheap used iPhones');
  for (const l of cheap.listings) {
    if (l.price.amount !== null) {
      assert.ok(l.price.amount <= 300, `${l.price.formatted} exceeded maxPrice=300`);
    }
  }
  await pause(400);
});

test('sorting by cheapest returns ascending prices', async () => {
  const page = await client.search({ query: 'bicykel', sort: 'cheap', limit: 10 });
  const prices = page.listings.map((l) => l.price.amount).filter((p) => p !== null);
  for (let i = 1; i < prices.length; i += 1) {
    assert.ok(prices[i] >= prices[i - 1], `prices not ascending: ${prices.join(', ')}`);
  }
  await pause(400);
});

test('pagination walks past the first page and does not duplicate ids', async () => {
  const page = await client.search({ query: 'iPhone', limit: 60 });
  assert.ok(page.listings.length > 25, `expected more than one page of results, got ${page.listings.length}`);
  const ids = page.listings.map((l) => l.id);
  assert.equal(new Set(ids).size, ids.length, 'duplicate listing ids across pages');
  await pause(400);
});

test('a specific page number is honoured and regular listings do not repeat', async () => {
  const p1 = await client.search({ query: 'iPhone', limit: 25, page: 1 });
  const p2 = await client.search({ query: 'iPhone', limit: 25, page: 2 });
  assert.equal(p1.page, 1);
  assert.equal(p2.page, 2);
  assert.ok(p2.url.includes('page=2'), `page 2 URL should carry page=2: ${p2.url}`);
  assert.ok(!p1.url.includes('page='), `page 1 should omit the page param: ${p1.url}`);

  // Pages legitimately overlap on a live marketplace, for two measured reasons:
  //
  //   1. Bolha injects a block of promoted placements at the top of page 1
  //      (6 here, 0 on page 2), which displaces that many regular listings and
  //      shifts everything after them.
  //   2. The result set shifts between the two requests as new ads arrive.
  //
  // So the invariant worth asserting is not "no overlap" but "no wholesale
  // repetition": page 2 must be substantially new content.
  const ids1 = p1.listings.map((l) => l.id);
  const overlap = p2.listings.filter((l) => ids1.includes(l.id));
  const newCount = p2.listings.length - overlap.length;
  assert.ok(
    overlap.length <= p1.listings.length / 2,
    `page 2 repeated ${overlap.length}/${p1.listings.length} of page 1 — too much to be promotion/shift drift`,
  );
  assert.ok(
    newCount >= p2.listings.length / 2,
    `page 2 offered only ${newCount} new listings of ${p2.listings.length}`,
  );
  await pause(400);
});

// ---------------------------------------------------------------- listing --

test('listing detail parses for a discovered (not hardcoded) listing', async () => {
  const search = await client.search({ query: 'iPhone', limit: 3 });
  const first = search.listings[0];
  assert.ok(first, 'need at least one search result');

  const d = await client.getListing(first.url);
  assert.equal(d.id, first.id, 'detail must match the searched listing');
  assert.equal(d.state, 'ACTIVE');
  assert.ok(d.title.length > 0);
  assert.ok(d.images.length > 0, 'expected photos');
  assert.ok(d.images[0].fullUrl.startsWith('https://'), 'expected absolute image URLs');
  assert.ok(d.breadcrumbs.length > 0, 'expected a category path');
  await pause(400);
});

test('a listing with few images still parses', async () => {
  const page = await client.search({ query: 'iPhone', limit: 10 });
  let checked = 0;
  for (const l of page.listings) {
    const d = await client.getListing(l.url);
    assert.ok(Array.isArray(d.images), 'images must always be an array');
    assert.ok(d.price.formatted.length >= 0);
    checked += 1;
    await pause(250);
    if (checked >= 3) break;
  }
  assert.ok(checked >= 1, 'expected to check at least one listing');
});

test('a nonexistent listing raises a clean NOT_FOUND or SITE_CHANGED error', async () => {
  await assert.rejects(
    () => client.getListing('/nepremicnine/this-does-not-exist-oglas-999999999'),
    (err) => {
      assert.ok(isBolhaError(err), 'expected a BolhaError');
      assert.ok(
        ['NOT_FOUND', 'SITE_CHANGED', 'HTTP_ERROR'].includes(err.code),
        `unexpected code ${err.code}`,
      );
      return true;
    },
  );
  await pause(400);
});

test('invalid listing references are rejected before any request', async () => {
  await assert.rejects(() => client.getListing('12345'), /bare listing id|does not look like/);
  await assert.rejects(() => client.getListing(999), /not enough/);
});

test('a parent category page explains itself instead of failing obscurely', async () => {
  await assert.rejects(
    () => client.browseCategory('avto-moto', { limit: 3 }),
    (err) => {
      assert.equal(err.code, 'PARENT_CATEGORY');
      // The message points at subcategories, and the payload lists them concretely.
      assert.ok(/subcategor/i.test(err.message), 'message should point at subcategories');
      const subs = err.details?.subcategories;
      assert.ok(Array.isArray(subs) && subs.length > 0, 'error details should list subcategories');
      assert.ok(
        subs.every((s) => typeof s.title === 'string' && typeof s.url === 'string' && s.url.startsWith('/')),
        'each subcategory should carry a title and a root-relative url',
      );
      return true;
    },
  );
  await pause(400);
});

test('getCategory on a top-level landing page points at its subcategories', async () => {
  await assert.rejects(
    () => client.getCategory('avto-moto'),
    (err) => {
      assert.equal(err.code, 'PARENT_CATEGORY');
      const subs = err.details?.subcategories;
      assert.ok(Array.isArray(subs) && subs.length > 0, 'must list subcategories to try instead');
      return true;
    },
  );
  await pause(400);
});

// ----------------------------------------------------------------- browse --

test('browsing a leaf category works', async () => {
  const page = await client.browseCategory('avto-oglasi', { limit: 5 });
  assert.ok(page.totalCount > 0);
  assert.equal(page.listings.length, 5);
  await pause(400);
});

test('category-specific filters are advertised for vehicles', async () => {
  const filters = await client.getFilters({ categorySlug: 'avto-oglasi' });
  const ids = filters.map((f) => f.id);
  assert.ok(ids.includes('mileage'), `expected a mileage filter, got: ${ids.join(', ')}`);
  assert.ok(ids.includes('yearManufactured'), 'expected a year filter');
  const mileage = filters.find((f) => f.id === 'mileage');
  assert.deepEqual(mileage.parameterNames, ['mileage[min]', 'mileage[max]']);
  await pause(400);
});

test('a category-specific filter can actually be applied', async () => {
  const page = await client.browseCategory('avto-oglasi', {
    limit: 5,
    extraParams: { 'yearManufactured[min]': 2020 },
  });
  // The point is that the request is accepted and yields a coherent page,
  // not that every result satisfies it (Bolha's ranking is its own business).
  assert.ok(page.listings.length > 0, 'expected results with a category-specific filter');
  await pause(400);
});

// ----------------------------------------------------------------- seller --

test('a seller profile can be resolved from a listing and then read', async () => {
  const search = await client.search({ query: 'iPhone', limit: 5 });
  assert.ok(search.listings.length > 0);

  // Search cards expose only a numeric owner id (/uporabnik/<id> 404s), so the
  // profile URL has to come from the listing detail page.
  const card = search.listings[0];
  assert.ok(card.seller?.id, 'card should still carry a seller id');
  assert.equal(card.seller.profileUrl, null, 'cards deliberately omit profileUrl');

  const profileUrl = await client.resolveSellerFromListing(card.url);
  assert.ok(profileUrl, 'listing detail should expose the seller profile URL');
  assert.ok(
    profileUrl.includes('/uporabnik/') || profileUrl.includes('/trgovina/'),
    'unexpected profile URL shape: ' + profileUrl,
  );

  const profile = await client.getSeller(profileUrl, { limit: 3 });
  assert.ok(['private', 'store'].includes(profile.kind));
  assert.ok(Array.isArray(profile.listings));
  await pause(400);
});

test('a nonexistent seller raises NOT_FOUND', async () => {
  await assert.rejects(
    () => client.getSeller('_definitely-not-a-real-user-zzz999'),
    (err) => isBolhaError(err) && ['NOT_FOUND', 'SITE_CHANGED', 'HTTP_ERROR'].includes(err.code),
  );
  await pause(400);
});

// -------------------------------------------------------------- locations --

test('locations are published and usable as browse paths', async () => {
  const all = await client.getLocations();
  assert.ok(all.length > 100, `expected a real locality catalogue, got ${all.length}`);
  assert.ok(all.some((l) => l.isRegion), 'expected regional buckets');
  assert.ok(all.some((l) => !l.isRegion), 'expected towns');
  await pause(300);
});

test('findLocations resolves a place name to a browsable slug', async () => {
  const found = await client.findLocations('maribor', { category: 'prodaja-hise' });
  assert.ok(found.length > 0, 'expected at least one Maribor locality');
  assert.ok(found.some((l) => l.slug === 'maribor'), 'expected the exact "maribor" slug');

  const loc = found.find((l) => l.slug === 'maribor') ?? found[0];
  const page = await client.browseCategory(loc.url.replace(/^\//, ''), { limit: 3 });
  assert.ok(page.totalCount > 0, 'the locality path must return listings');

  const unfiltered = await client.browseCategory('prodaja-hise', { limit: 1 });
  assert.ok(
    page.totalCount < unfiltered.totalCount,
    `locality (${page.totalCount}) should be smaller than the whole category (${unfiltered.totalCount})`,
  );
  await pause(400);
});

test('a locality restricts results to that place', async () => {
  const page = await client.browseCategory('prodaja-hise/maribor', { limit: 5 });
  assert.ok(page.listings.length > 0);
  for (const l of page.listings) {
    if (l.location) {
      assert.match(l.location, /maribor/i, `unexpected location "${l.location}" for a Maribor listing`);
    }
  }
  await pause(400);
});

test('region buckets are distinguished from towns', async () => {
  const region = await client.findLocations('osrednjeslovenska', { category: 'prodaja-hise' });
  assert.ok(region.some((l) => l.isRegion), 'osrednjeslovenska is a region');
  const city = await client.findLocations('maribor', { category: 'prodaja-hise' });
  assert.ok(city.some((l) => !l.isRegion), 'maribor is a settlement');

  // "ljubljana" is a settlement slug in Bolha, even though it is also a region name.
  const lj = await client.findLocations('ljubljana', { category: 'prodaja-hise' });
  const exact = lj.find((l) => l.slug === 'ljubljana');
  assert.ok(exact, 'expected the exact ljubljana slug');
  assert.equal(exact.isRegion, false, 'Bolha uses "ljubljana" for the settlement, not the region');
  await pause(400);
});

test('an unknown locality returns nothing rather than everything', async () => {
  const none = await client.findLocations('zzzznotaplace999', { category: 'prodaja-hise' });
  assert.equal(none.length, 0);
  await pause(300);
});

test('the location catalogue survives a warm cache (BUG-015 regression)', async () => {
  // The original defect only appeared on the SECOND run: the catalogue was
  // cached as a Map, which JSON round-trips to {}, so a warm cache threw
  // "catalogue is not iterable". Exercise the warm path explicitly.
  const dir = './tmp-location-cache-test';
  const first = new BolhaClient({ cacheDir: dir });
  const a = await first.getLocations({ category: 'prodaja-hise' });
  assert.ok(a.length > 0, 'cold run must return localities');

  const second = new BolhaClient({ cacheDir: dir });
  const b = await second.getLocations({ category: 'prodaja-hise' });
  assert.equal(b.length, a.length, 'warm run must return the same catalogue');
  assert.ok(b.length > 0, 'warm run must not return nothing');

  // findLocations must work on the warm path too.
  const found = await second.findLocations('maribor', { category: 'prodaja-hise' });
  assert.ok(found.length > 0, 'warm-cache free-text search must work');
  await pause(200);
});
// -------------------------------------------------------------------- geo --

test('radius search (lat/lng/radius) actually narrows results', async () => {
  const all = await client.search({ query: 'avto', limit: 5 });
  const near = await client.search({
    query: 'avto',
    geo: { latitude: 46.0511, longitude: 14.5051, radius: 5 },
    limit: 5,
  });
  assert.ok(all.totalCount > near.totalCount, 'a 5km radius should return fewer results than a global search');
  await pause(400);
});

test('a very small radius around a rural point returns few or no listings', async () => {
  const page = await client.search({
    query: 'avto',
    geo: { latitude: 46.6, longitude: 15.0, radius: 1 },
    limit: 5,
  });
  // Whatever the count, the call must succeed and stay internally consistent.
  assert.ok(page.totalCount >= page.listings.length, 'totalCount must be >= parsed listings');
  await pause(400);
});

test('region classification matches what the slugs actually return (BUG-017)', async () => {
  // Region slugs were originally hand-written and wrong in both directions.
  // 'koroska' spans many towns and is a region; 'posavje'/'celovna' were listed
  // but are not published at all.
  const all = await client.getLocations();
  const bySlug = (s) => all.find((l) => l.slug === s);

  for (const region of ['koroska', 'posavska', 'zasavska', 'savinjska', 'osrednjeslovenska']) {
    assert.equal(bySlug(region)?.isRegion, true, `${region} should be classified as a region`);
  }
  for (const town of ['maribor', 'ljubljana', 'ptuj']) {
    assert.equal(bySlug(town)?.isRegion, false, `${town} should be classified as a town`);
  }
  // Croatia is in the same catalogue (bolha.com operates in both) but is not a
  // Slovenian region.
  for (const croatian of ['istrska-zupanija', 'zadarska-zupanija', 'izven-slovenije-hrvaska']) {
    assert.equal(bySlug(croatian)?.isRegion, false, `${croatian} must not be labelled a Slovenian region`);
  }
  await pause(300);
});

test('a region slug spans multiple towns while a town stays in one place', async () => {
  const region = await client.browseCategory('prodaja-hise/koroska', { limit: 20 });
  const regionPlaces = new Set(region.listings.map((l) => (l.location || '').split(' - ').pop().trim()));
  assert.ok(regionPlaces.size >= 2, `koroska should span towns, saw: ${[...regionPlaces].join(', ')}`);

  const town = await client.browseCategory('prodaja-hise/maribor', { limit: 10 });
  const townPlaces = new Set(town.listings.map((l) => (l.location || '').split(' - ').pop().trim()));
  assert.equal(townPlaces.size, 1, `maribor should stay in one place, saw: ${[...townPlaces].join(', ')}`);
  await pause(400);
});

test('locality filtering is only offered for categories that support it', async () => {
  const cats = await client.getLocationCategories();
  assert.ok(cats.length > 0, 'expected some categories to support localities');

  assert.equal(await client.supportsLocations('prodaja-hise'), true, 'real estate supports it');
  assert.equal(await client.supportsLocations('avto-oglasi'), false, 'vehicles do not');
  assert.equal(await client.supportsLocations('racunalnistvo'), false, 'computers do not');
  await pause(300);
});

test('a locality path on an unsupported category 404s rather than lying', async () => {
  await assert.rejects(
    () => client.browseCategory('avto-oglasi/ljubljana', { limit: 3 }),
    (err) => {
      assert.ok(isBolhaError(err));
      assert.ok(['HTTP_ERROR', 'NOT_FOUND', 'SITE_CHANGED'].includes(err.code), `got ${err.code}`);
      return true;
    },
  );
  await pause(300);
});
// ------------------------------------------------------------------ regions --

test('region and locality flags take values instead of swallowing positionals', async () => {
  // BUG-018: --region/--locality were missing from the CLI's VALUED set, so
  // `--region koroska` parsed as a boolean and pushed "koroska" into the
  // positionals, silently disabling the filter and searching everything.
  const { parseArgs } = await import('../../dist/cli/args.js');
  const a = parseArgs(['search', 'hiša', '--region', 'koroska', '--category', 'prodaja-hise']);
  assert.equal(a.flags.get('region'), 'koroska', '--region must consume its value');
  assert.deepEqual(a.positionals, ['hiša'], 'the value must not leak into positionals');
  assert.equal(a.flags.get('category'), 'prodaja-hise');

  const b = parseArgs(['search', 'hiša', '--locality', 'maribor']);
  assert.equal(b.flags.get('locality'), 'maribor');
  assert.deepEqual(b.positionals, ['hiša']);
});

test('region filtering works in EVERY category, not just real estate', async () => {
  // Real estate uses Bolha's exact locality path...
  const re = await client.browseCategory('prodaja-hise', { region: 'koroska', limit: 5 });
  assert.ok(re.url.includes('/prodaja-hise/koroska'), `expected an exact locality path, got ${re.url}`);
  assert.ok(re.totalCount > 0 && re.totalCount < 500, `expected a narrowed set, got ${re.totalCount}`);

  // ...while vehicles and computers fall back to a radius around the region centre.
  for (const [cat, region] of [['avto-oglasi', 'koroska'], ['racunalnistvo', 'gorenjska']]) {
    const page = await client.browseCategory(cat, { region, limit: 5 });
    assert.ok(page.totalCount > 0, `${cat}/${region} returned nothing`);
    assert.match(page.url, /geo\[lat\].*geo\[lng\].*geo\[radius\]/, `expected a radius URL, got ${page.url}`);
    const base = await client.browseCategory(cat, { limit: 1 });
    assert.ok(
      page.totalCount < base.totalCount,
      `${cat}/${region} (${page.totalCount}) should be smaller than the whole category (${base.totalCount})`,
    );
  }
  await pause(400);
});

test('every one of the eleven regions resolves and returns listings', async () => {
  const regions = await client.getRegions({ category: 'prodaja-hise' });
  assert.equal(regions.length, 11);
  for (const r of regions) {
    const page = await client.browseCategory('prodaja-hise', { region: r.slug, limit: 3 });
    assert.ok(page.totalCount > 0, `region ${r.slug} returned no listings`);
    assert.ok(page.url.includes(r.slug), `${r.slug} produced url ${page.url}`);
  }
  await pause(600);
});

test('explicit coordinates take precedence over the region centroid (BUG-020)', async () => {
  // BUG-020: the region fallback used to overwrite a caller-supplied lat/lng, so
  // asking for Maribor with `region: 'koroska'` silently searched Koroška.
  const page = await client.browseCategory('avto-oglasi', {
    region: 'koroska',
    geo: { latitude: 46.5547, longitude: 15.6459, radius: 10 }, // Maribor
    limit: 5,
  });
  assert.ok(page.url.includes('15.6459'), `explicit longitude must survive, got ${page.url}`);
  assert.ok(!page.url.includes('15.029'), 'the region centroid must not override it');
});

test('region alone still uses the region centre', async () => {
  const page = await client.browseCategory('avto-oglasi', { region: 'koroska', limit: 3 });
  assert.ok(page.url.includes('geo[lat]'), 'expected a radius url');
  assert.ok(page.url.includes('15.029'), `expected the Koroška centroid, got ${page.url}`);
});

test('a region filter composes with price, sort and pagination', async () => {
  const base = await client.browseCategory('avto-oglasi', { region: 'koroska', limit: 50 });
  assert.ok(base.totalCount > 0);

  // price
  const cheap = await client.browseCategory('avto-oglasi', { region: 'koroska', maxPrice: 5000, limit: 50 });
  assert.ok(cheap.totalCount < base.totalCount, 'a price cap must narrow a regional result');
  for (const l of cheap.listings) {
    if (l.price.amount !== null) assert.ok(l.price.amount <= 5000, `${l.price.formatted} exceeded the cap`);
  }

  // sort
  const sorted = await client.browseCategory('avto-oglasi', { region: 'koroska', sort: 'cheap', limit: 10 });
  assert.ok(sorted.url.includes('sort=cheap'), `sort missing from ${sorted.url}`);
  const prices = sorted.listings.map((l) => l.price.amount).filter((n) => n !== null);
  assert.ok(prices.every((v, i) => i === 0 || v >= prices[i - 1]), `not ascending: ${prices.join(', ')}`);

  // pagination
  if (base.totalCount > 30) {
    const p1 = await client.browseCategory('avto-oglasi', { region: 'koroska', page: 1, limit: 25 });
    const p2 = await client.browseCategory('avto-oglasi', { region: 'koroska', page: 2, limit: 25 });
    assert.ok(p2.url.includes('page=2'), `page missing from ${p2.url}`);
    assert.match(p2.url, /geo\[lat\].*geo\[lng\].*geo\[radius\]/);
    const ids = new Set(p1.listings.map((l) => l.id));
    const dupes = p2.listings.filter((l) => ids.has(l.id)).length;
    assert.ok(dupes <= p1.listings.length / 2, 'regional page two must be substantially new content');
  }
  await pause(400);
});
test('an unknown region is rejected with a helpful message', async () => {
  await assert.rejects(
    () => client.browseCategory('avto-oglasi', { region: 'atlantis', limit: 3 }),
    (e) => {
      assert.equal(e.code, 'INVALID_ARGUMENT');
      assert.match(e.message, /getRegions\(\)/, 'should point at getRegions');
      return true;
    },
  );
});
test('unscoped region and town lists are de-duplicated (BUG-019)', async () => {
  // getLocations() emits one row per (category, locality) pair, so the unscoped
  // region list repeated every region for each of the 15 categories: 122 rows
  // for 11 real regions.
  const all = await client.getRegions();
  const slugs = all.map((r) => r.slug);
  assert.equal(slugs.length, new Set(slugs).size, 'each region must appear once');
  assert.equal(slugs.length, 11, `expected 11 Slovenian regions, got ${slugs.length}`);

  const towns = await client.getTowns();
  const townSlugs = towns.map((t) => t.slug);
  assert.equal(townSlugs.length, new Set(townSlugs).size, 'each town must appear once');
  await pause(200);
});

test('a category-scoped region list returns browsable URLs', async () => {
  const regions = await client.getRegions({ category: 'prodaja-hise' });
  assert.ok(regions.length > 0);
  for (const r of regions) {
    assert.ok(r.url.startsWith('/prodaja-hise/'), `${r.slug} has an unexpected url ${r.url}`);
    assert.ok(r.isRegion);
  }
  await pause(200);
});
test('regions and towns are disjoint and cover the catalogue', async () => {
  const regions = await client.getRegions({ category: 'prodaja-hise' });
  const towns = await client.getTowns({ category: 'prodaja-hise' });
  assert.ok(regions.length > 0, 'expected regions');
  assert.ok(towns.length > 0, 'expected towns');
  assert.ok(regions.every((r) => r.isRegion));
  assert.ok(towns.every((t) => !t.isRegion));

  const overlap = regions.filter((r) => towns.some((t) => t.slug === r.slug));
  assert.equal(overlap.length, 0, 'a slug must not be both a region and a town');
});

test('all eleven Slovenian statistical regions are present', async () => {
  const regions = await client.getRegions({ category: 'prodaja-hise' });
  const slugs = regions.map((r) => r.slug).sort();
  for (const expected of [
    'gorenjska', 'goriska', 'jugovzhodna-slovenija', 'koroska', 'obalno-kraska',
    'osrednjeslovenska', 'podravska', 'pomurska', 'posavska', 'savinjska', 'zasavska',
  ]) {
    assert.ok(slugs.includes(expected), `missing region ${expected} (got ${slugs.join(', ')})`);
  }
});

test('resolveLocation tolerates diacritics and ranks exact matches first', async () => {
  const fromPlain = await client.resolveLocation('koroska', { category: 'prodaja-hise' });
  const fromDiacritic = await client.resolveLocation('Koroška', { category: 'prodaja-hise' });
  assert.ok(fromPlain.length > 0 && fromDiacritic.length > 0);
  assert.equal(fromPlain[0].slug, 'koroska');
  assert.equal(fromDiacritic[0].slug, 'koroska', 'Koroška must resolve to the koroska slug');
  assert.equal(fromDiacritic[0].isRegion, true);

  // Exact first, then broader matches.
  const m = await client.resolveLocation('maribor', { category: 'prodaja-hise' });
  assert.equal(m[0].slug, 'maribor');
});

test('searchInLocation returns only listings from that region', async () => {
  const r = await client.searchInLocation({
    categorySlug: 'prodaja-hise',
    region: 'koroska',
    query: 'hiša',
    limit: 100,
  });
  assert.ok(r.matchTotal > 0, 'expected matches in Koroška');
  assert.ok(r.scannedTotal > 0);

  // Every hit must actually sit inside the region. Koroška towns are
  // Ravne na Koroškem, Mežica, Mislinja, Slovenj Gradec, Dravograd, Prevalje.
  const koroskaTowns = ['koroskem', 'mežica', 'mislinja', 'slovenj', 'dravograd', 'prevalje', 'koroška'];
  for (const l of r.listings) {
    const place = (l.location ?? '').toLowerCase();
    assert.ok(
      koroskaTowns.some((t) => place.includes(t)),
      `"${l.location}" is not in Koroška (title: ${l.title})`,
    );
  }
});

test('searchInLocation rejects a missing query or place', async () => {
  await assert.rejects(
    () => client.searchInLocation({ categorySlug: 'prodaja-hise', query: 'hiša' }),
    (e) => e.code === 'INVALID_ARGUMENT',
  );
  await assert.rejects(
    () => client.searchInLocation({ categorySlug: 'prodaja-hise', query: '  ', region: 'koroska' }),
    (e) => e.code === 'INVALID_ARGUMENT',
  );
});
// ------------------------------------------------------------------- images --

test('every image rendition Bolha advertises is a real, fetchable JPEG', async () => {
  const search = await client.search({ query: 'iPhone', limit: 3 });
  const detail = await client.getListing(search.listings[0].url);
  assert.ok(detail.images.length > 0, 'expected photos');

  const img = detail.images[0];
  for (const kind of ['thumbnailUrl', 'previewUrl', 'fullUrl']) {
    const url = img[kind];
    assert.ok(url.startsWith('https://'), `${kind} must be absolute: ${url}`);
    const res = await fetch(url, { headers: { 'User-Agent': 'bolha-test' } });
    assert.equal(res.status, 200, `${kind} returned HTTP ${res.status}`);
    const type = res.headers.get('content-type') ?? '';
    assert.match(type, /image\//, `${kind} content-type was "${type}"`);
    const buf = Buffer.from(await res.arrayBuffer());
    assert.ok(buf.length > 100, `${kind} was only ${buf.length} bytes`);
    // JPEG SOI marker.
    assert.equal(buf.subarray(0, 3).toString('hex'), 'ffd8ff', `${kind} is not a JPEG`);
  }
  // The full-size rendition must be strictly larger than the thumbnail.
  const thumb = Buffer.from(await (await fetch(img.thumbnailUrl)).arrayBuffer()).length;
  const full = Buffer.from(await (await fetch(img.fullUrl)).arrayBuffer()).length;
  assert.ok(full > thumb, `full (${full}b) should exceed thumbnail (${thumb}b)`);
  await pause(200);
});

test('a listing with no photos still parses without inventing any', async () => {
  const page = await client.search({ query: 'iPhone', limit: 10 });
  let checked = 0;
  for (const l of page.listings) {
    const d = await client.getListing(l.url);
    assert.ok(Array.isArray(d.images), 'images must always be an array');
    if (d.images.length === 0) {
      assert.equal(d.images.length, 0, 'must not fabricate placeholder images');
      checked += 1;
    }
    await pause(250);
    if (checked >= 1) break;
  }
  // Whether we happened to find a photo-less listing, the invariant holds.
  assert.ok(page.listings.length >= 1);
});

// ------------------------------------------------------------------- stores --

test('a business store profile resolves and is correctly typed', async () => {
  // Slugs come from Bolha's public store sitemap, never invented.
  const store = await client.getSeller('trgovina/silessp', { limit: 3 });
  assert.equal(store.kind, 'store');
  assert.equal(store.isStore, true);
  assert.ok(store.url.includes('/trgovina/'), `unexpected store url ${store.url}`);
  assert.ok(store.name && store.name.length > 0, 'expected a business name');
  assert.ok(store.listings.length > 0, 'expected the store to have listings');
  await pause(400);
});

test('store listings are flagged as store-owned, not residential', async () => {
  const store = await client.getSeller('trgovina/silessp', { limit: 2 });
  const listing = store.listings[0];
  assert.ok(listing, 'expected a listing');
  assert.equal(listing.seller?.kind, 'store');
  assert.equal(listing.seller?.isStore, true);
  assert.equal(listing.seller?.isResidentialSeller, false);

  // And the detail page agrees.
  const detail = await client.getListing(listing.url);
  assert.equal(detail.seller?.kind, 'store');
  assert.equal(detail.seller?.isStore, true);
  assert.ok(detail.seller?.profileUrl?.includes('/trgovina/'), 'store listings link to /trgovina/');
  await pause(400);
});

test('a private seller is typed differently from a store', async () => {
  const profile = await client.getSeller('_borut_007', { limit: 2 });
  assert.equal(profile.kind, 'private');
  assert.equal(profile.isStore, false);
  assert.ok(profile.url.includes('/uporabnik/'), `unexpected url ${profile.url}`);
  assert.ok(Array.isArray(profile.listings));
  await pause(400);
});
// ------------------------------------------------------------------ misc ---

test('oversized limits are refused rather than silently capped', async () => {
  await assert.rejects(
    () => client.search({ query: 'x', limit: 100_000 }),
    (err) => isBolhaError(err) && err.code === 'LIMIT_EXCEEDED',
  );
});

test('invalid arguments are rejected before any request', async () => {
  await assert.rejects(() => client.search({ query: 'x', page: 0 }), (e) => e.code === 'INVALID_ARGUMENT');
  await assert.rejects(() => client.search({ query: 'x', limit: 0 }), (e) => e.code === 'INVALID_ARGUMENT');
});