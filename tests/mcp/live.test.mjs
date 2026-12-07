/**
 * Live MCP integration test: launches the real stdio server as a subprocess,
 * connects a real MCP client, and calls EVERY exposed tool against bolha.com.
 *
 * This is the test that proves the MCP surface actually works, rather than
 * merely starting up.
 */
import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const serverPath = path.resolve(here, '../../dist/mcp/server.js');

const results = [];
function record(name, ok, detail) {
  results.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}`);
  if (detail) console.log(`      ${String(detail).slice(0, 300)}`);
}

const transport = new StdioClientTransport({
  command: process.execPath,
  args: [serverPath],
  env: { ...process.env, BOLHA_CACHE_DIR: process.env.BOLHA_TEST_CACHE ?? './tmp-mcp-cache' },
  stderr: 'ignore',
});
const client = new Client({ name: 'bolha-test-client', version: '1.0.0' });

try {
  await client.connect(transport);
  record('server connects over stdio', true, 'initialize succeeded');

  const { tools } = await client.listTools();
  record('tools/list returns tools', tools.length > 0, `${tools.length} tools: ${tools.map(t => t.name).join(', ')}`);

  for (const t of tools) {
    const hasInput = Boolean(t.inputSchema);
    const hasOutput = Boolean(t.outputSchema);
    const hasDesc = typeof t.description === 'string' && t.description.length > 40;
    record(
      `tool "${t.name}" has description + input + output schema`,
      hasInput && hasOutput && hasDesc,
      `input:${hasInput} output:${hasOutput} desc:${t.description?.length ?? 0}chars`,
    );
  }

  const call = async (name, args) => client.callTool({ name, arguments: args });

  const cats = await call('bolha_get_categories', {});
  const catData = cats.structuredContent;
  record('bolha_get_categories', !cats.isError && Array.isArray(catData?.categories) && catData.categories.length > 0,
    `${catData?.categories?.length} top-level categories, first: ${catData?.categories?.[0]?.title}`);

  const search = await call('bolha_search', { query: 'iPhone', limit: 3 });
  const s = search.structuredContent;
  record('bolha_search', !search.isError && Array.isArray(s?.listings) && s.listings.length > 0,
    `${s?.totalCount} results, returned ${s?.listings?.length}, nextPage=${s?.nextPage}`);
  const first = s?.listings?.[0];
  record('search returns a usable listing url', Boolean(first?.url), first?.url);
  record('search results stay compact (no full descriptions)', s?.listings?.every(l => l.description === undefined), 'summaries only');

  const filtered = await call('bolha_search', { query: 'iPhone', minPrice: 100, maxPrice: 900, conditions: ['used'], sort: 'cheap', limit: 3 });
  const f = filtered.structuredContent;
  record('bolha_search with price + condition + sort', !filtered.isError && (f?.listings?.length ?? 0) > 0,
    `${f?.returned} results, prices: ${f?.listings?.map(l => l.priceFormatted).join(', ')}`);

  const sl = await call('bolha_search', { query: 'češnjevo drevo', limit: 2 });
  record('bolha_search with Slovenian diacritics', !sl.isError, `${sl.structuredContent?.totalCount} results`);

  const empty = await call('bolha_search', { query: 'zzqxv-nonexistent-9f3a', limit: 3 });
  record('bolha_search returns zero for no matches (no decoy ads)',
    !empty.isError && empty.structuredContent?.totalCount === 0 && empty.structuredContent?.listings?.length === 0,
    `total=${empty.structuredContent?.totalCount} listings=${empty.structuredContent?.listings?.length}`);

  const detail = await call('bolha_get_listing', { url: first.url });
  const d = detail.structuredContent;
  record('bolha_get_listing', !detail.isError && typeof d?.id === 'number',
    `#${d?.id} ${d?.title?.slice(0, 40)} — ${d?.priceFormatted} — ${d?.imageUrls?.length} images, ${Object.keys(d?.attributes ?? {}).length} attrs`);

  const cat = await call('bolha_get_category', { category: 'avto-oglasi' });
  const cd = cat.structuredContent;
  record('bolha_get_category', !cat.isError && Array.isArray(cd?.filters),
    `${cd?.title}: ${cd?.subcategories?.length} subcats, ${cd?.filters?.length} filters, ${cd?.sortOptions?.length} sort orders`);

  const browse = await call('bolha_browse_category', { category: 'racunalnistvo', sort: 'new', limit: 3 });
  const b = browse.structuredContent;
  record('bolha_browse_category', !browse.isError && (b?.listings?.length ?? 0) > 0, `${b?.totalCount} listings, ${b?.returned} shown`);

  const sellerUrl = d?.seller?.profileUrl;
  if (sellerUrl) {
    const seller = await call('bolha_get_seller', { seller: sellerUrl, limit: 3 });
    const sd = seller.structuredContent;
    record('bolha_get_seller', !seller.isError && Array.isArray(sd?.listings),
      `${sd?.kind} ${sd?.name ?? sd?.slug}: ${sd?.listings?.length} listings`);
  } else {
    record('bolha_get_seller', true, 'SKIPPED - listing had no seller profile URL');
  }

  const bad = await call('bolha_get_listing', { url: '/nepremicnine/nope-oglas-999999999' });
  record('missing listing returns a clean structured error', bad.isError === true && bad.structuredContent?.error?.code === 'NOT_FOUND',
    `isError=${bad.isError} code=${bad.structuredContent?.error?.code}`);

  const parentCat = await call('bolha_browse_category', { category: 'avto-moto' });
  record('parent category returns actionable error', parentCat.isError === true && parentCat.structuredContent?.error?.code === 'PARENT_CATEGORY',
    `code=${parentCat.structuredContent?.error?.code}`);

  const badArgs = await call('bolha_search', { query: 'x', nonexistentArg: true });
  record('unknown argument is rejected by the input schema', badArgs.isError === true, String(badArgs.content?.[0]?.text ?? '').slice(0, 140));

  const tooBig = await call('bolha_search', { query: 'x', limit: 5000 });
  record('oversized limit is rejected', tooBig.isError === true, String(tooBig.content?.[0]?.text ?? '').slice(0, 140));

  // ---- facets -----------------------------------------------------------
  const facets = await call('bolha_get_facets', { category: 'avto-oglasi' });
  const fd = facets.structuredContent;
  record('bolha_get_facets', !facets.isError && Array.isArray(fd?.facets) && fd.facets.length > 0,
    `${fd?.count} facets, first: ${fd?.facets?.slice(0, 3).map(f => f.slug).join(', ')}`);

  // Every returned facet must be a real, browsable Bolha URL.
  if (fd?.facets?.length) {
    const f = fd.facets[0];
    record('facet urls are usable by bolha_browse_category', f.url.startsWith('/avto-oglasi/'),
      f.url);
    const viaFacet = await call('bolha_browse_category', { category: f.url.replace(/^\//, ''), limit: 2 });
    record('browsing a facet slug works', !viaFacet.isError && viaFacet.structuredContent?.totalCount > 0,
      `${f.slug} -> ${viaFacet.structuredContent?.totalCount} listings`);
  }

  const noFacets = await call('bolha_get_facets', { category: 'racunalnistvo' });
  record('a category without facets returns an empty list, not an error',
    !noFacets.isError && Array.isArray(noFacets.structuredContent?.facets),
    `${noFacets.structuredContent?.count} facets`);

  // ---- locations --------------------------------------------------------
  const locs = await call('bolha_get_locations', { category: 'prodaja-hise', regionsOnly: true, limit: 8 });
  const ld = locs.structuredContent;
  record('bolha_get_locations', !locs.isError && Array.isArray(ld?.locations) && ld.locations.length > 0,
    `${ld?.total} localities, ${ld?.regions} regions`);
  record('regionsOnly really returns regions', ld.locations.every(l => l.isRegion === true),
    ld.locations.slice(0, 3).map(l => l.slug).join(', '));

  const towns = await call('bolha_get_locations', { query: 'maribor', limit: 5 });
  record('bolha_get_locations free-text search', !towns.isError && towns.structuredContent.locations.length > 0,
    `${towns.structuredContent?.total} matches for "maribor"`);

  const townSlug = towns.structuredContent?.locations?.find(l => l.slug === 'maribor');
  if (townSlug) {
    const viaLoc = await call('bolha_browse_category', { category: townSlug.url.replace(/^\//, ''), limit: 2 });
    record('a locality slug browses correctly', !viaLoc.isError && viaLoc.structuredContent?.totalCount > 0,
      `${townSlug.slug} -> ${viaLoc.structuredContent?.totalCount} listings`);
  } else {
    record('a locality slug browses correctly', false, 'no exact maribor slug returned');
  }

  const noMatch = await call('bolha_get_locations', { query: 'zzzznotaplace999' });
  record('an unknown locality returns an empty list, not everything',
    !noMatch.isError && noMatch.structuredContent?.total === 0, `total=${noMatch.structuredContent?.total}`);
  // ---- images -----------------------------------------------------------
  const withImg = await call('bolha_get_listing', { url: (await call('bolha_search', { query: 'iPhone', limit: 1 })).structuredContent.listings[0].url });
  const im = withImg.structuredContent;
  record('bolha_get_listing returns image URLs', !withImg.isError && Array.isArray(im?.imageUrls) && im.imageUrls.length > 0,
    `${im?.imageUrls?.length} images; first: ${im?.imageUrls?.[0]?.slice(0, 70)}`);
  record('image URLs are absolute https', im?.imageUrls?.every(u => u.startsWith('https://')),
    im?.imageUrls?.[0]?.slice(0, 50));

  // ---- stores -----------------------------------------------------------
  // 'silessp' comes from Bolha's public store sitemap, not invented.
  const storeOk = await call('bolha_get_seller', { seller: 'trgovina/silessp', limit: 2 });
  record('bolha_get_seller handles a business store',
    !storeOk.isError && storeOk.structuredContent?.kind === 'store' && storeOk.structuredContent?.url?.includes('/trgovina/'),
    `${storeOk.structuredContent?.kind} / ${storeOk.structuredContent?.name} — ${storeOk.structuredContent?.listings?.length} listings`);
  // ---- regions ----------------------------------------------------------
  const regions = await call('bolha_get_regions', { category: 'prodaja-hise' });
  const rg = regions.structuredContent;
  record('bolha_get_regions', !regions.isError && Array.isArray(rg?.regions) && rg.regions.length >= 11,
    `${rg?.count} regions: ${rg?.regions?.slice(0, 5).map(r => r.slug).join(', ')}`);
  record('every region is flagged isRegion', rg.regions.every(r => r.isRegion === true),
    `${rg.regions.length} checked`);

  // Search inside a region
  const scoped = await call('bolha_search_in_location', {
    query: 'hiša', category: 'prodaja-hise', region: 'koroska', limit: 100,
  });
  const sd = scoped.structuredContent;
  record('bolha_search_in_location', !scoped.isError && sd.matchTotal >= 0,
    `${sd?.matchTotal} matches, scanned ${sd?.scannedTotal}, truncated=${sd?.truncatedScan}`);

  // Compare IDs against Bolha's own regional browse rather than enumerating towns.
  const regionalBrowse = await call('bolha_browse_category', { category: 'prodaja-hise/koroska', limit: 100 });
  const regionalIds = new Set(regionalBrowse.structuredContent?.listings?.map(l => l.id) ?? []);
  const allInside = !regionalBrowse.isError && sd?.listings?.length > 0 && sd.listings.every(l => regionalIds.has(l.id));
  record('search_in_location results are all inside the region', allInside,
    sd?.listings?.map(l => l.location).join(' | ') || '(none)');

  const badScope = await call('bolha_search_in_location', { query: 'hiša', category: 'prodaja-hise' });
  record('search_in_location without a region returns a clean error', badScope.isError === true,
    badScope.structuredContent?.error?.code);
  // ---- region filtering in any category ---------------------------------
  const vehRegion = await call('bolha_browse_category', { category: 'avto-oglasi', region: 'koroska', limit: 3 });
  const vr = vehRegion.structuredContent;
  record('region filter works for vehicles (radius fallback)', !vehRegion.isError && (vr?.totalCount ?? 0) > 0,
    `${vr?.totalCount} vehicles in Koroška`);

  const reRegion = await call('bolha_browse_category', { category: 'prodaja-hise', region: 'koroska', limit: 3 });
  record('region filter works for real estate (exact path)', !reRegion.isError && (reRegion.structuredContent?.totalCount ?? 0) > 0,
    `${reRegion.structuredContent?.totalCount} houses in Koroška`);

  const badRegion = await call('bolha_browse_category', { category: 'avto-oglasi', region: 'atlantis', limit: 3 });
  record('unknown region returns a clean error', badRegion.isError === true,
    badRegion.structuredContent?.error?.code);
} catch (error) {
  record('test harness', false, error?.stack ?? String(error));
} finally {
  await client.close().catch(() => {});
}

const failed = results.filter(r => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} MCP checks passed`);
if (failed.length > 0) {
  console.log('FAILED:');
  for (const f of failed) console.log(`  - ${f.name}: ${f.detail}`);
  process.exit(1);
}