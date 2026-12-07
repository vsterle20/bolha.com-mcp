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

test('legacy HTML detail returns identified partial fields without inventing values', async () => {
  const client = new BolhaClient({ cache: false });
  const url = 'https://www.bolha.com/services/example-oglas-2210776';
  const html = `<meta content='product' property='og:type'><meta content='Repair &amp; service' property='og:title'>
    <meta property='og:url' content='${url}'>
    <div class='BlockStandard ClassifiedDetailBasicDetails'><dl class='ClassifiedDetailBasicDetails-list cf'>
    <dt><span>Lokacija ponudnika storitev</span></dt><dd><span>Štore &amp; Celje</span></dd></dl></div>
    <div class='ClassifiedDetailDescription-text'>Repair<br>phones &amp; tablets</div>`;
  client.http.get = async () => ({ url, html });
  const detail = await client.getListing('/services/example-oglas-2210776');
  assert.equal(detail.source, 'html');
  assert.equal(detail.id, 2210776);
  assert.equal(detail.title, 'Repair & service');
  assert.equal(detail.description, 'Repair phones & tablets');
  assert.equal(detail.location, 'Štore & Celje');
  assert.equal(detail.price, null);
  assert.equal(detail.isPromoted, null);
  assert.deepEqual(detail.images, []);
  client.http.get = async () => ({ url: 'https://www.bolha.com/services/other-oglas-1', html });
  await assert.rejects(() => client.getListing('/services/other-oglas-1'), error => error.code === 'SITE_CHANGED');
});

test('product metadata alone is not proof of a legacy listing', async () => {
  const client = new BolhaClient({ cache: false });
  client.http.get = async (url) => ({ url, html: '<meta property="og:type" content="product"><div class="ClassifiedDetailBasicDetails"></div>' });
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
