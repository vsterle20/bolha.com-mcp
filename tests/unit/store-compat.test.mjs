import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { BolhaClient } from '../../dist/core/client.js';

const listing = JSON.parse(readFileSync(new URL('../fixtures/search-listing.json', import.meta.url)));
const detailPayload = JSON.parse(readFileSync(new URL('../fixtures/listing-detail-payload.json', import.meta.url)));
const filtersLayout = JSON.parse(readFileSync(new URL('../fixtures/browse-filters-layout.json', import.meta.url)));
const sortLayout = JSON.parse(readFileSync(new URL('../fixtures/browse-sort-layout.json', import.meta.url)));
const pageData = { regularListings: [listing], promotedListings: [], listingsCount: 1, totalPageCount: 1, categoryId: 3, rootSlug: 'racunalnistvo', listHeader: { title: 'Racunalnistvo' }, filtersLayout, sortLayout };

for (const detailStore of ['listingDetail', 'listingDetailStore']) {
  test(`listing detail and seller hydration support ${detailStore}`, async () => {
    const client = new BolhaClient({ cache: false });
    const listingUrl = '/example/example-oglas-1';
    const requests = [];
    client.http.get = async (url) => {
      requests.push(url);
      if (url === '/trgovina/example') {
        return { url, html: `<h1>Example store</h1><a href="${listingUrl}">listing</a><a href="${listingUrl}">duplicate</a>` };
      }
      return { url, html: `<script>window.__INITIAL_STATE__=${JSON.stringify({ [detailStore]: { pageData: detailPayload } })}</script>` };
    };
    const detail = await client.getListing(listingUrl);
    assert.equal(detail.id, detailPayload.listing.id);
    const seller = await client.getSeller('/trgovina/example', { limit: 1 });
    assert.equal(seller.listings.length, 1);
    assert.equal(seller.listings[0].id, detail.id);
    assert.equal(requests.filter(url => url === listingUrl).length, 2);
  });
}

test('missing listing payload remains a site change error', async () => {
  const client = new BolhaClient({ cache: false });
  client.http.get = async (url) => ({ url, html: '<html>no listing payload</html>' });
  await assert.rejects(() => client.getListing('/example/example-oglas-1'), error => error.code === 'SITE_CHANGED');
});

test('malformed initial state remains a parse error rather than a missing-store error', async () => {
  const client = new BolhaClient({ cache: false });
  client.http.get = async (url) => ({ url, html: '<script>window.__INITIAL_STATE__={"broken":}</script>' });
  await assert.rejects(() => client.getListing('/example/example-oglas-1'), error =>
    error.code !== 'SITE_CHANGED' && /not valid JSON/.test(error.message));
});

test('legacy server-rendered listing without a detail store does not return incomplete data', async () => {
  const client = new BolhaClient({ cache: false });
  client.http.get = async (url) => ({ url, html: '<html><head><meta property="og:type" content="product"></head><body><div class="ClassifiedDetail"><div class="ClassifiedDetailBasicDetails">Legacy listing</div></div></body></html>' });
  await assert.rejects(() => client.getListing('/services/example-oglas-2210776'), error => error.code === 'SITE_CHANGED');
});

for (const [searchStore, browseStore] of [['search', 'browseListings'], ['searchPage', 'browseListingsStore']]) {
  test(`listing and metadata discovery supports ${searchStore} and ${browseStore}`, async () => {
    const client = new BolhaClient({ cache: false });
    const urls = [];
    client.http.get = async (url) => {
      urls.push(url);
      const name = url.includes('/search/') ? searchStore : browseStore;
      return { url, html: `<script>window.__INITIAL_STATE__=${JSON.stringify({ [name]: { pageData } })}</script>` };
    };
    assert.equal((await client.search({ query: 'iphone' })).listings.length, 1);
    assert.equal((await client.browseCategory('racunalnistvo')).listings.length, 1);
    const category = await client.getCategory('racunalnistvo');
    assert.ok(category.filters.length > 0);
    assert.ok(category.sort.length > 0);
    assert.ok((await client.getFilters()).length > 0);
    assert.ok((await client.getFilters({ categorySlug: 'racunalnistvo' })).length > 0);
    assert.ok((await client.getFilters({ categoryId: 3 })).length > 0);
    assert.ok((await client.getSortOrders()).length > 0);
    assert.ok((await client.getSortOrders({ categoryId: 3 })).length > 0);
    assert.ok((await client.getSortOrders({ categorySlug: 'racunalnistvo' })).length > 0);
    assert.ok(urls.some(url => url.includes('categoryId=3')));
  });
}
