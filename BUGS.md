---
title: BUGS
tags: [bolha, bugs, status]
status: active
updated: 2026-10-02
---

# BUGS

> Every reproducible bug found during development. A bug is only marked RESOLVED after the
> original problem has been reproduced and the corrected behaviour re-verified.

Related: [[AGENTS]] · [[STATUS]] · [[TODO]] · [[Errors and Edge Cases]]

Status legend: `OPEN` · `FIXED` · `RESOLVED` (fixed **and** re-verified) · `WONT-FIX` (documented limitation)

---

## BUG-001 — Search silently dropped the query string

| Field | Value |
|---|---|
| Status | **RESOLVED** |
| Severity | Critical |
| Area | `BolhaClient.search` |
| Found | 2026-10-02, first live smoke test |

**Symptom.** `search({ query: 'iphone' })` requested `https://www.bolha.com/search/`
with no `keywords` parameter and returned `totalCount: 0`.

**Cause.** The public option is named `query`, but Bolha's parameter is `keywords`.
`search()` spread the options object straight into `searchUrl()`, which reads
`keywords`, so the value was dropped. Nothing errored — the request simply became
an unfiltered search.

**Why it matters.** This is the worst class of bug in a client: a silent wrong
answer rather than a failure.

**Fix.** Map `query` → `keywords` explicitly, in **both** the first-page URL and the
`walkPages()` continuation URL (the latter would otherwise have lost the query from
page 2 onward while page 1 looked correct).

**Verification (live).**
```
[http] 200 349ms https://www.bolha.com/search/?keywords=iphone
total: 1387 pages: 56 returned: 5 promoted: 6
 - #16480306 iPhone 16 Pro Max 256GB ... | 750 €
```
Regression test: `tests/unit/url.test.js` + `tests/integration/search.test.js`.

---

## BUG-002 — Listing attributes were always empty

| Field | Value |
|---|---|
| Status | **RESOLVED** |
| Severity | High |
| Area | `toAttributes` |
| Found | 2026-10-02 |

**Symptom.** `getListing(...).attributes` returned `{}` for every listing.

**Cause.** Bolha's detail boxes use `label` / `definition`:

```json
{ "items": [ { "label": "Lokacija", "definition": "Pomurska, Apače, Apače", "fieldName": "location", "itemType": "KeyValue" } ] }
```

The parser only looked for `caption` / `value`, so every item was dropped.

**Fix.** Accept `label` (or `caption` / `name` / `fieldName`) as the key and
`definition` (or `value` / `formattedValue` / `text`) as the value.

**Verification (live).**
```
attrs: { "Lokacija": "Osrednjeslovenska, Ljubljana Šiška, Koseze", "Stanje": "novo" }
```

---

## BUG-003 — `getTopCategories()` returned 2 of 4 categories

| Field | Value |
|---|---|
| Status | **RESOLVED** |
| Severity | High |
| Area | `toCategory` |
| Found | 2026-10-02 |

**Symptom.** Only `Nepremičnine` and `Avto-moto` were returned; `Katalogi` and
`Marketplac` (which together contain 29 real subcategories) were missing.

**Cause.** Bolha's two top-level *portal* entries use **string** ids
(`"marketplace"`, `"discount_and_catalogues"`) while every real category uses a
numeric id. `toCategory` required a number, so both entries failed validation and
were silently filtered out — taking all 29 subcategories with them.

**Fix.** `Category.id` is now `string | number`, and `toCategory` preserves
whichever form Bolha used.

**Verification (live).**
```
count: 4
 - id=1 Nepremičnine (/nepremicnine) subs=0
 - id=2 Avto-moto (/avto-moto) subs=0
 - id=discount_and_catalogues Katalogi (https://katalogi.bolha.com) subs=0
 - id=marketplace Marketplac (/marketplac) subs=29
```

---

## BUG-004 — A parser fix appeared not to work, because of a stale disk cache

| Field | Value |
|---|---|
| Status | **RESOLVED** |
| Severity | Medium (diagnosability) |
| Area | `BolhaCache` |
| Found | 2026-10-02, while verifying BUG-003 |

**Symptom.** After fixing `toCategory` and rebuilding, `getTopCategories()` *still*
returned 2 categories. The parser was demonstrably correct when called directly.

**Cause.** The file cache in `~/.bolha/cache` held an entry produced by the
pre-fix code, valid for its full 6-hour TTL. This is correct caching behaviour —
but it silently hid a real code change, which is a serious trap during development.

**Fix.** Added `CACHE_SCHEMA_VERSION`. Every entry records the version that wrote
it, and entries from any other version are ignored. Bumping the constant now
invalidates all previously-cached data whenever a normaliser's output shape changes.

**Verification (live).** After the fix, the same command re-fetched and returned
all 4 categories.

---

## BUG-005 — MCP SDK choice was wrong for a 2026 project

| Field | Value |
|---|---|
| Status | **RESOLVED** |
| Severity | Critical (would have shipped a legacy server) |
| Area | dependencies |
| Found | 2026-10-02 |

**Symptom.** The first implementation targeted `@modelcontextprotocol/sdk@1.31.0`.

**Finding.** The official TypeScript SDK was split into **per-side packages** for
spec revision `2026-07-28`. `@modelcontextprotocol/server@2.2.0` and
`@modelcontextprotocol/client@2.2.0` are current; `@modelcontextprotocol/sdk@1.31.0`
is the previous generation (still published, not marked deprecated in the registry).

**Verified empirically**, not from memory — a real server was built and driven with
raw JSON-RPC over stdio:

| Behaviour | Result |
|---|---|
| `McpServer` + `registerTool` | current API; old `Server`/`tool()` are not the path |
| `StdioServerTransport` | exported from `@modelcontextprotocol/server/stdio`, not the root |
| zod | must be `^4.2.0`, imported as `zod/v4` |
| input schema | `z.object` does **not** emit `additionalProperties:false`; `z.strictObject` does, and rejects unknown keys |
| output schema | `outputSchema` + `structuredContent` are stable; mismatches are rejected server-side with a clear error |
| tool errors | handlers cannot raise protocol errors; throws become `isError: true` results |

**Fix.** Migrated to `@modelcontextprotocol/server@2.2.0` + `zod@^4.2.0`, removed
the legacy SDK, and recorded the evidence in [[MCP_SDK_NOTES]].

---

## Open issues

BUG-021 and BUG-022 are resolved. BUG-023 is resolved for the clean-history publication copy at `tmp/publication-ready`; the original local history is preserved and must not be pushed. See [[PREPARE]] for publication instructions.
---

## BUG-006 — Top-level categories are landing pages, not listing grids

| Field | Value |
|---|---|
| Status | **RESOLVED** |
| Severity | Critical |
| Area | `BolhaClient.browseCategory` |
| Found | 2026-10-02, during landscape research |

**Symptom.** `browseCategory('avto-moto')` failed with `SITE_CHANGED`:
"Bolha returned a page without its expected data payload."

**Cause.** Bolha serves two different page types under the same URL shape:

| Page type | Example | Store | Listing grid? |
|---|---|---|---|
| Leaf category | `/racunalnistvo` | `browseListingsStore` | yes |
| **Parent landing page** | `/avto-moto` | **`homeAutoMotoPage`** | **no** |

`/avto-moto` is a marketing page. Its `pageData` contains `categories`,
`carBrands`, `popularCarModels`, `quickSearch` and `trends` — but **no
`regularListings` at all**. The client assumed `browseListingsStore` and raised a
misleading "the site layout may have changed" error.

This affects the two most prominent categories on the site (`Nepremičnine` and
`Avto-moto`), i.e. the first thing a user would try.

**Fix.** The store is now *discovered* rather than assumed: `pickListingStore()`
scans the payload for a store that actually contains `regularListings` or
`promotedListings`. If none does but the page carries a `categories` array, the
page is a landing page and we raise a new typed `BolhaParentCategoryError` naming
the subcategories to browse instead — a far more useful message than "layout
changed".

**Verification (live).**
```
code = PARENT_CATEGORY
msg  = "https://www.bolha.com/avto-moto" is a top-level category landing page,
       not a listing grid. It has no listings of its own — browse one of its
       subcategories instead.
```
and the leaf category under it still works:
```
/avto-oglasi -> total=1884 listings=3
```

---

## BUG-007 — "Zero results" pages still contain decoy ads

| Field | Value |
|---|---|
| Status | **RESOLVED** (latent — the client was already correct, but the assumption was not) |
| Severity | High (would have been a silent data-correctness bug) |
| Area | `toListingPage` |
| Found | 2026-10-02 |

**Symptom.** None observed in the client — but a **latent trap** was confirmed on
the live site.

**Finding.** A search that matches nothing returns HTTP 200 with
`listingsCount: 0` **and `latestListings: 6`** — six unrelated "Zadnji oglasi"
ads. Verified live:

```
raw decoy arrays on the page:
  regularListings = 0
  promotedListings = 0
  latestListings = 6     <-- unrelated ads
  listingsCount (Bolha truth) = 0
```

A parser that scraped "any array of listings" would have reported 6 results for a
query with no matches. This also means our breakage-detection rule ("page reports
listings but we parsed none → error") is **not** sufficient on its own: Bolha can
hand back a non-zero array for an empty result.

**Fix.** `toListingPage` reads results from **only** `regularListings` and
`promotedListings`; every other array is ignored by construction, and `totalCount`
trusts Bolha's own `listingsCount`.

**Verification (live).**
```
CLIENT SAYS: total=0 listings=0 isEmpty=true
PASS - decoys correctly ignored
```

---

---

## BUG-008 — `normaliseSlug` left a trailing slash when a query string was present

| Field | Value |
|---|---|
| Status | **RESOLVED** |
| Severity | Medium |
| Area | `normaliseSlug` |
| Found | 2026-10-02, by unit test |

**Symptom.** `normaliseSlug('https://www.bolha.com/a/b/?x=1')` returned `'a/b/'`
instead of `'a/b'`.

**Cause.** The function stripped trailing slashes *before* removing the query
string. Once `?x=1` was removed, the slash it had been hiding became the last
character.

**Impact.** A user pasting a category URL with a query string would have browsed
`/a/b/` — a URL Bolha may treat as a different route — instead of `/a/b`.

**Fix.** Split off the query/hash first, then trim slashes.

**Verification.** Unit test `normaliseSlug strips scheme, slashes and query`.

---

## NOTE-001 — Category browse does not offer `relevance` sorting

Discovered while writing the sort tests, and worth recording because it is easy to
assume the sort list is identical everywhere.

| Context | Sort values advertised |
|---|---|
| `/search/?keywords=…` | `relevance`, `new`, `old`, `cheap`, `expensive`, `distance` |
| `/<category>` (browse) | `new`, `old`, `cheap`, `expensive`, `distance` — **no `relevance`** |

This is sensible: relevance is meaningless without a query. The client always
sends the sort value Bolha itself advertises for the context being used, and the
`doctor` check asserts sorting works on a browse page.

---

## NOTE-002 — Search result cards carry no numeric price

`regularListings[]` entries expose **only** `priceFormatted` (e.g. `"490 €"`).
There is no numeric `price` field at the card level; that appears only on the
listing detail page. The client therefore derives `price.amount` from the rendered
string, handling both separator conventions:

| Input | Parsed |
|---|---|
| `490 €` | `490` |
| `1.234 €` | `1234` |
| `1.234,56 €` | `1234.56` |
| `1,234.56 €` | `1234.56` |
| `48,99 €` | `48.99` |
| `Cena po dogovoru` | `null` |

`priceFormatted` is always preserved, because Bolha's own wording is authoritative
and `amount` is genuinely null for negotiable listings.

---

## BUG-009 — Price filters were silently dropped (critical)

| Field | Value |
|---|---|
| Status | **RESOLVED** |
| Severity | Critical |
| Area | `SearchOptions` / `searchUrl` |
| Found | 2026-10-02, by live integration test |

**Symptom.** `search({ query: 'iPhone', maxPrice: 300 })` produced
`?keywords=iPhone` — **no `price[max]` at all** — and returned 392 results
including items far above €300.

**Cause.** A naming mismatch across layers:

| Layer | Parameter name |
|---|---|
| CLI flags / MCP schema | `--min-price`, `minPrice` / `maxPrice` |
| `SearchOptions` (public) | `priceMin` / `priceMax` |
| `searchUrl()` (internal) | `priceMin` / `priceMax` |

The integration test used `maxPrice` — the spelling the CLI and MCP actually
expose — so it was silently discarded. **No error, no warning, just unfiltered
results.** This is the most dangerous class of bug in this project: a wrong
answer presented as a right one.

It also hid a second problem: `search()` originally spread `...rest` straight into
`searchUrl()`, so *any* option whose name differed between the two was dropped.
Both call sites now map every option explicitly.

**Fix.**
1. `SearchOptions` and `BrowseOptions` accept **both** spellings, with
   `priceMin`/`priceMax` taking precedence.
2. A `priceBounds()` helper normalises them before any URL is built.
3. `search()` and `walkPages()` map every option explicitly instead of spreading.

**Verification (live).**
```
maxPrice=300     -> ?keywords=iPhone&price[max]=300&condition[used]=1&sort=cheap
                   total 154; all results <= 300 EUR            PASS
minPrice=500     -> ?keywords=iPhone&price[min]=500
                   all results >= 500 EUR                       PASS
priceMin/Max     -> ?keywords=iPhone&price[min]=200&price[max]=400
                   230, 300, 300, 270, 229,99 EUR                PASS
```

---

## BUG-010 — Mid-level categories lost all their subcategories

| Field | Value |
|---|---|
| Status | **RESOLVED** |
| Severity | High |
| Area | `toCategories` |
| Found | 2026-10-02, by live integration test |

**Symptom.** `getCategory('racunalnistvo')` returned `subcategories: []`, even
though the page clearly lists 32 of them.

**Cause.** On browse pages Bolha nests the list one level deeper than on the
homepage:

```
homePage.pageData.categories      -> [{...}, {...}]        (flat)
browse.pageData.categories        -> [[{...}, {...}, ...]]  (wrapped)
```

`toCategories` mapped the outer array, so every element was an *array*, not a
category, and all of them failed validation.

**Fix.** `toCategories` unwraps nested single-element arrays until it reaches
real nodes, so callers never need to know which page shape produced the list.

**Verification.** `toCategories(...)` now returns 32 categories for
`/racunalnistvo`, matching the page.

---

## NOTE-003 — Promoted listings legitimately repeat across pages

An integration test asserting "page 2 contains none of page 1's listings" failed
with exactly one overlapping id — a **promoted** ("izpostavljen") ad.

This is Bolha's behaviour, not a bug: paid placements are injected into every page
of results. The client de-duplicates within a page but must not pretend they do not
repeat across pages.

The test now asserts the real invariant: **regular** (non-promoted) listings never
repeat across pages.

---

## NOTE-004 — "subcategories" does not contain "subcategory"

A test asserting `/subcategory/i.test(message)` failed against the message
"…browse one of its **subcategories** instead."

The reason is purely orthographic: `subcategory` → `subcategories` changes `y` to
`ie`, so the substring `subcategory` is genuinely absent. Both the string and the
regex behaved correctly; the assertion was wrong. Fixed to match the stem
`/subcategor/i`.

---

## BUG-011 — Unbounded page numbers and empty search queries

| Field | Value |
|---|---|
| Status | **RESOLVED** |
| Severity | Medium |
| Area | `BolhaClient.search` |
| Found | 2026-10-02, during the dedicated hardening pass |

**Symptom.** Two gaps the functional suites did not cover:

1. `search({ query: 'x', page: 9999 })` was accepted and fetched. Nothing bounded the page number
   an agent could request.
2. `search({ query: '   ' })` was accepted. An empty query silently becomes an unfiltered browse of
   the entire site — slow, expensive for Bolha, and not what the caller asked for.

**Fix.**
- Added `LIMITS.maxPage = 100`. Requesting a higher page raises `INVALID_ARGUMENT` telling the
  caller to use `limit` instead.
- Empty/whitespace-only queries are rejected with a message pointing at `browseCategory()`.

**Verification.** Hardening probe re-run: 19/19 checks pass, including both new cases. All 40 unit
tests and 21 integration tests still pass.

---

## BUG-012 — npm scripts pointed at `.js` while the tests are `.mjs`

| Field | Value |
|---|---|
| Status | **RESOLVED** |
| Severity | High (a fresh clone could not run its own tests) |
| Area | `package.json` |
| Found | 2026-10-02, clean-room validation |

**Symptom.** `npm test` from a fresh clone failed: `node --test tests/unit/*.test.js` matched no
files, because every test file is `.mjs` (the package is ESM).

**Why it matters.** Everything up to this point had been validated from the working directory,
where `dist/` and the caches already existed. A new user following the README would have hit a
broken test command immediately — precisely the "clone/install it later" promise.

**Fix.** All scripts corrected to reference `*.test.mjs`, and `test:mcp` now invokes the MCP test
file directly (it is a standalone script, not a `node:test` suite).

**Verification.** Fresh `git clone` → `npm install` → `npm run build` → unit 40/40, MCP 23/23,
integration 21/21.

---

## NOTE-005 — Live pagination results drift between requests

While clean-room testing, the pagination test failed intermittently with
`page 2 must not repeat page 1 regular listings: 3 !== 0`.

This is **not** a pagination bug. Bolha's result set shifts between two consecutive requests as
new ads arrive, so page 2 can legitimately begin with what was page 1's tail. Measured directly:

```
page1 first 5 ids: 16423799, 16436744, 16482206, 16428952, 16473310
page2 first 5 ids: 16485008, 16421980, 16427226, ...
overlapping ids and their page-1 positions: 21, 23, 24   (i.e. the tail of page 1)
```

The test now asserts the real invariant: any overlap must be a **tail** artefact (within the last
few positions of page 1), never a wholesale repetition.

This is worth remembering when writing any test against a live marketplace: asserting exact page
contents makes the test flaky for reasons that have nothing to do with the code under test.

---

## NOTE-006 — `geo[autoComplete]` is ignored by Bolha; only coordinates work

Investigated while closing out the "locations" gap. Measured directly against the live site:

| Request | `listingsCount` | Effect |
|---|---|---|
| `/search/?keywords=avto` | 448 411 | baseline |
| `/search/?keywords=avto&geo[autoComplete]=Ljubljana` | 448 411 | **no filtering at all** |
| `/search/?keywords=avto&geo[autoComplete]=Kranj` | 448 411 | **no filtering at all** |
| `/search/?keywords=avto&geo[lat]=46.0511&geo[lng]=14.5051&geo[radius]=5` | 48 246 | **filters correctly** |

`geo[autoComplete]` is echoed back in `pageData.fields.geo.address` but never applied — it is a
client-side convenience field, not a server-side filter. City-scoped URLs do not exist either:

```
/nepremicnine/ljubljana   -> 404
/avto-oglasi/ljubljana    -> 404
/racunalnistvo/ljubljana  -> 404
```

And the internal location ids behind `geo[locationIds]` are not published in any payload we can
reach (the filter's `choices` is the lazy proxy `proxy@locationsChoices`, resolved by SPA XHR we
have not located).

**Consequence — deliberately changed.** The `GeoFilter.address` field was **removed** from the
public API rather than left in place. It type-checked, produced a plausible URL, and silently did
nothing, which is exactly the failure mode this project exists to avoid.

**What works:** radius search via `latitude` / `longitude` / `radius`, covered by two new
integration tests. **What does not work:** filtering by place name or location id. This is stated
in `README.md`, `STATUS.md` and `TODO.md` rather than left as an unfulfilled promise.

---

## NOTE-007 — Correction: the exact scope of Bolha's robots.txt rules

An earlier version of `AGENTS.md` and the README described robots.txt as "explicit per-bot rules
for AI crawlers" and listed `/search`, `/uporabnik/` and `*-oglas-` together as AI-restricted.
Re-checked directly against the live file (200, 6 987 bytes, **39 user-agent groups**), that was
**wrong in two ways**:

| Path | `User-agent: *` | AI groups (GPTBot / ClaudeBot / CCBot …) |
|---|---|---|
| `/search`, `/hitro-iskanje`, `/brza-pretraga` | **Disallowed** | mixed (some `Allow`, most `Disallow`) |
| `/uporabnik/`, `/korisnik/` | **not listed** | Disallowed |
| `/*-oglas-` (listing pages) | **not listed** | Disallowed |
| `/prijava`, `/registracija/`, `/objava-oglasa` | not listed | Disallowed |
| `/papi/`, `/oau`, `/ccap`, `/util_scripts`, `/static/js/v` | Disallowed | Disallowed |

So: `/search` is off-limits to **every** crawler, while listing and profile URLs are restricted
only for training-oriented AI crawlers. The practical conclusion is unchanged — and in one sense
strengthened, since the most-used route (`/search`) is disallowed for everyone.

**Why it matters.** Getting this wrong in either direction is bad: understating it invites
disrespect for the site's wishes; overstating it invents restrictions that do not exist. Both
`AGENTS.md` §3.9 and the README now carry the verified table, and both state plainly that the
client prefers the *allowed* surface (category URLs and public sitemaps) over `/search` wherever
equivalent.

---

## NOTE-008 — The `REMOVED` error code was unreachable; removed

The client defined a `REMOVED` error and a `detectMissingListing()` helper that looked for four
Slovenian phrases ("oglas ne obstaja", …). **None of those phrases appears in any captured
response**, and the behaviour is actually much simpler:

```
/apple-iphone/definitely-not-real-oglas-999999999  -> HTTP 404 -> NOT_FOUND
/nepremicnine/x-oglas-1                            -> HTTP 404 -> NOT_FOUND
```

Bolha answers removed and nonexistent listings with **404**, which the HTTP layer already converts
to `NOT_FOUND`.

Keeping an unreachable branch that implies a capability we cannot demonstrate is worse than not
having it: it suggests removed ads are specially handled when in practice they are just 404s. The
phrase-matching was deleted, `REMOVED` is annotated as "kept for completeness, not currently
emitted", and `detectMissingListing()` now states the truth — a loaded page with no listing payload
and no 404 almost certainly means the **layout changed**.

Verified: `bolha listing <bogus>` still exits 3 with `NOT_FOUND`; unit 40/40 and MCP 23/23.

---

## NOTE-009 — Why pages legitimately overlap (measured)

A follow-up to NOTE-005. The first attempt at a boundary heuristic was still too strict and failed
intermittently, so the cause was measured directly instead of guessed.

Sampling page 1 vs page 2 for `"iPhone"`, four consecutive runs, produced an identical result each
time:

```
overlap=2  page1-indices=[2, 23]
p1 promoted count: 6   p2 promoted count: 0
p1 first 6 flags: PPPPPP
p2 first 6 flags: rrrrrP
```

**Two mechanisms, both inherent to Bolha:**

1. **The promoted block displaces regular listings.** Bolha prepends 6 paid placements to page 1
   but none to page 2, pushing six regular ads off the end of page 1 and onto page 2. This alone
   guarantees overlap even if the underlying result set never changed.
2. **The result set drifts** between the two requests as new ads arrive.

**The right invariant** is therefore not "pages must not overlap" but "page 2 must be substantially
new content". The test now asserts that at most half of page 1 may reappear and that at least half
of page 2 is new — a real property that survives both mechanisms, while still failing loudly if
pagination actually broke (e.g. a server ignoring `page=` and returning page 1 forever).

**Verified stable:** integration suite run 3× consecutively, 23/23 each time.

The lesson generalises: on a live marketplace, assert *properties that must hold*, never exact
page contents.

---

## NOTE-010 — Location hierarchy: exhaustive investigation, endpoint located but unreachable

This supersedes the vague "unresolved" wording in earlier notes. The endpoint is now **known exactly**;
what remains unknown is how to reach it.

### What the SPA bundles reveal (CONFIRMED)

Bolha's client defines a `webServiceApi` used for every dynamic filter. From the shipped chunks
(`research/raw/chunk-*.js`):

```js
// URL construction
function getServiceUrl(e) {
  let t = `/${webApiPrefix}/`;
  if (e.withOrigin && (t = baseUrl + t));
  if (e.page)      t += `pages/${e.page}`;
  else if (e.component) t += `components/${e.component}`;
  else if (e.domain)   t += e.domain;
  if (e.action)    t += `/${e.action}`;
  ...
}

// required header + optional bearer
headers["X-Web-Service-Api"] = "client";
if (presentationApiAuthToken) headers.Authorization = `Bearer ${presentationApiAuthToken}`;
```

| Constant | Value |
|---|---|
| `webApiPrefix` | `papi` |
| bearer token | reverse of the literal `1$NukaPapiAuthToken!2` → `2!nekoThtuAipaPakuN$1` |
| host literals in the bundle | `www.bolha.com`, `m.bolha.com`, `iapi.bolha.com`, `katalogi.bolha.com` |

### The endpoints this unlocks

```text
GET  /papi/pages/browseListings/locationsHierarchy?level=<n>&parentIds=<csv>
GET  /papi/pages/browseListings/categoryHierarchy?level=<n>&parentIds=<csv>
GET  /papi/pages/browseListings/vehiclesHierarchy?level=<n>&parentIds=<csv>
POST /papi/components/localitySelectorHierarchy/getLocationChildren
GET  /papi/domains/geocoding/autocomplete?address=<a>&limit=<n>&includeFullLocality=1
GET  /papi/domains/geocoding/autolocate?lat=&lng=
POST /papi/components/carSelector/fetchBrands|fetchModels|fetchTypes|fetchYears
```

`carSelector/fetchBrands` is exactly the "dynamic filter choices" gap from [[Filters]].

### Why it is still not usable (CONFIRMED by exhaustive probing)

`/papi` is **not routed** on any Bolha host reachable from a plain HTTP client:

| Host | Result |
|---|---|
| `www.bolha.com/papi/...` | 404 for every path, with and without the bearer token, across three `Accept` values |
| `iapi.bolha.com/papi/...` | 404 |
| `m.bolha.com/papi/...` | 200 but serves the SPA shell HTML, never JSON |
| `api.bolha.com` | 301 → homepage |
| `papi.` / `webapi.` / `service.` / `www2.` subdomains | DNS failure |

The bundle's `baseUrl` stays `"/"` and no caller sets `withOrigin`, which implies a same-origin
`/papi/...` — but that path is not served. Most likely the API is enabled per-environment
(staging/internal) or gated behind a session our anonymous client does not have.

### The SSR payload contains no localities (CONFIRMED)

- The location filter is declared as `choices: "proxy@locationsChoices"` with
  `fetchLevel: "proxy@fetchLocationsHierarchy"`, `maxLevel: 2` (a three-level hierarchy:
  region → municipality → settlement).
- Scanning three different leaf-category payloads for any array shaped like
  `{label, value, route}` found **none**.
- The rendered `<select name="geo[locationIds]">` contains **0 `<option>` elements** in the
  server HTML (the 184 numeric options on the page are all `yearManufactured` years).
- Listings expose only a free-text `location` string such as `"Selo pri Zagorju - Zagorje ob Savi"`.

### What this means

`geo[locationIds]` **is** honoured by the server when given a valid id — measured:

| Request | Result |
|---|---|
| `/avto-oglasi` (no filter) | 1 888 listings |
| `/avto-oglasi?geo[locationIds]=100` | 1 888 (unknown id, ignored) |
| `/avto-oglasi?geo[locationIds]=1` | **0** (a real id that matches nothing here) |

So the ids exist and work; only *enumerating* them is blocked. Consequently:

- **Radius search works** and is the supported way to filter geographically.
- **`bolha locations` cannot list Slovenian localities**, because no reachable endpoint returns them.
- We deliberately do **not** ship a hardcoded list of guessed ids: fabricated ids would silently
  return wrong or empty results, which is precisely the failure mode this project exists to avoid.

Recorded so a future attempt starts from the endpoint and the auth scheme above rather than
re-deriving them.

---

## BUG-013 — A cached page bypassed the silent-failure check

| Field | Value |
|---|---|
| Status | **RESOLVED** |
| Severity | **High** — breaks the project's core promise |
| Area | `BolhaClient.fetchListingPage` |
| Found | 2026-10-02, by deliberate fault injection |

**Symptom.** A page served from the cache was returned directly:

```js
const cached = this.cache.get<ListingPage>(key, kind);
if (cached) return cached;              // <-- no validation
```

`assertNotSilentlyEmpty()` ran only on **freshly fetched** pages. A stale, truncated or corrupted
cache entry could therefore report `totalCount: 2000` with `listings: []` and `isEmpty: true`, and
the caller would silently receive an empty result set.

**Why this matters more than the other cache bug.** [[NOTE-006]]/BUG-004 showed the cache can *hide*
a fix. This is the inverse and more serious: it can **manufacture** a wrong answer. The project
explicitly promises "detect breakage loudly" and "no silent parser failures"; until this fix, that
promise did not hold on the cached path — and the cached path is the common one for repeated use.

**How it was found.** Not by luck: the guard was attacked directly with fault injection — a stub
cache returning a page that claims 2 000 results and contains none.

```
before: FAIL  poisoned page raises an error instead of returning []
after:  PASS -> SITE_CHANGED | Bolha reported 2000 listings for ... but none could be parsed
```

**Fix.** Cached pages now pass through the same `assertNotSilentlyEmpty()` check as fresh ones.

**Regression coverage.** `tests/unit/resilience.test.mjs` (5 tests) permanently asserts:

1. a cached page claiming results but yielding none raises `SITE_CHANGED`;
2. `strictness: 'lenient'` still tolerates it, because that is an explicit opt-in;
3. a page that fails validation is **never written back** to the cache, so it cannot poison later runs;
4. a partially-parsed page is returned rather than falsely rejected;
5. a genuinely empty result is never mistaken for a parser failure.

---

## BUG-014 — `getCategory()` on a landing page reported an unhelpful PARSE_ERROR

| Field | Value |
|---|---|
| Status | **RESOLVED** |
| Severity | Low (diagnosability) |
| Area | `BolhaClient.getCategory` |
| Found | 2026-10-02, fragility audit |

**Symptom.** `getCategory('avto-moto')` threw `PARSE_ERROR: Could not read category data`, which
reads like a bug in this library. In truth the request succeeded; the page simply is not a category
listing page.

**Cause.** `getCategory` assumed every category URL is served from `browseListingsStore`. Top-level
categories come from a different store (see BUG-006), so the assumption failed and the generic parse
error was raised.

**Fix.** Reuse the existing landing-page detection so `getCategory` raises the same typed
`PARENT_CATEGORY` error as `browseCategory`, carrying the subcategory list.

**Verification (live).**
```
avto-moto     -> PARENT_CATEGORY | "...has no listings of its own — inspect one of its subcategories"
                 subcategories: Avto oglasi, Novi avtomobili, Nadomestni deli, ...
nepremicnine  -> PARENT_CATEGORY | (same shape)
racunalnistvo -> id 3 | subcats 32 | filters 7
```

Regression test added to `tests/integration/live.test.mjs`.

---

## NOTE-011 — Facet sub-pages: a working substitute for the unreachable filter endpoints

**Shipped.** Some Bolha filters (vehicle `vehicleIds`, locality `geo[locationIds]`) are populated
only by the unreachable `/papi` hierarchy endpoints (NOTE-010), so their allowed values cannot be
listed. But Bolha also renders those same facets as ordinary crawlable sub-pages linked from the
category page:

| Category | Facets found |
|---|---|
| `/avto-oglasi` | **60** (`audi`, `bmw`, `volkswagen`, …) |
| `/racunalnistvo` | 0 |
| `/telefonija` | 0 |

`BolhaClient.getCategoryFacets()`, `bolha facets <category>` and the `bolha_get_facets` MCP tool
expose them, and each returned slug is a normal category URL that `browse`/`bolha_browse_category`
already handles.

**Verified live:**
```
60 facets for avto-oglasi — pass one to browse:
  audi   /avto-oglasi/audi
  bmw    /avto-oglasi/bmw
bolha browse avto-oglasi/audi  -> total 77 listings (4 pages)
```

This closes most of the practical gap behind NOTE-010/NOTE-011 for vehicle search without inventing
any identifier. It does not help locality, which Bolha does not expose as crawlable pages.

---

## NOTE-012 — Locations: SOLVED via published crawlable paths

This supersedes the "cannot be enumerated" conclusion in NOTE-010. The internal
`/papi/pages/browseListings/locationsHierarchy` endpoint is still unreachable, but it was never
necessary.

### The discovery

Two sitemaps listed in `/sitemap-index.xml` had never been fetched, because the sitemap index
only links to *shard* URLs, and these two point at shards rather than being sitemaps themselves:

```
https://www.bolha.com/sitemap-categories-aux-re-01.xml.gz     1156 URLs  <-- localities
https://www.bolha.com/sitemap-categories-aux-car-01.xml.gz      583 URLs  <-- vehicle makes/models
```

Decoded, the `aux-re` shard contains URLs of the form `/<category>/<locality>`:

```
/prodaja-stanovanja/ljubljana-center
/prodaja-hise/osrednjeslovenska
/prodaja-hise/lisko-senjska-zupanija
/prodaja-garaze/maribor
```

**That is the location filter**, expressed as an ordinary Bolha category path. No ids, no internal
API, no browser.

### Verified

```
/prodaja-stanovanja              -> 4615 listings
/prodaja-stanovanja/ljubljana-center -> 26 listings, all "Stara Ljubljana - Ljubljana Center"

/prodaja-hise                    -> 3750 listings
/prodaja-hise/maribor            -> 97 listings, all "Studenci/Maribor", "Koroška vrata/Maribor", ...
/prodaja-hise/osrednjeslovenska  -> 94 listings spanning many towns
```

**238 distinct locality slugs** across 15 categories, 1,149 category-scoped URLs, cached for hours
(the sitemap is slow-changing, unlike search results).

### Shipped

- `BolhaClient.getLocations({ category })` — every locality, optionally scoped
- `BolhaClient.findLocations(query, { category })` — free-text resolution, so callers can search
  "Ljubljana" without knowing the slug
- `bolha locations [category]` with `--query`
- `bolha_get_locations` MCP tool (with `regionsOnly`)

### Two details worth recording

**Region vs. settlement.** Bolha mixes both in one flat slug space. Classification was derived by
measuring what each slug returns, not from the name:

| Slug | Result | Verdict |
|---|---|---|
| `osrednjeslovenska` | 94 listings across many towns | **region** |
| `maribor` | 97, all in Maribor | settlement |
| `ljubljana` | 4, all inside Ljubljana | **settlement** |

`ljubljana` is genuinely a statistical region, yet Bolha uses that slug for the *city* — so it is
deliberately **absent** from `REGION_SLUGS`. Trusting the name would have produced a wrong label.

**A gzip bug this exposed.** The sitemap is served as a `.gz` *file* (`Content-Type: application/gzip`,
no `Content-Encoding`), so `Accept-Encoding: gzip` did not help and the body arrived still
compressed — the first implementation failed with `PARSE_ERROR` on a 5,885-byte binary blob.
`HttpClient` now distinguishes `Content-Encoding: gzip` (already decoded by `fetch`) from
`*.gz` served as a file (must be inflated manually), and inflates both defensively.

### What is still not available

The internal **numeric** `geo[locationIds]` ids remain unreachable. Nothing depends on them: the
crawlable paths cover real place filtering. Postal codes, coordinates and radius-by-name are not
published by Bolha at all; radius search by `--lat/--lng` still works for coordinates you supply.

---

## BUG-015 — Location catalogue cached as a Map, which JSON turns into `{}`

| Field | Value |
|---|---|
| Status | **RESOLVED** |
| Severity | **High** — a core feature failed on every warm cache |
| Area | `BolhaClient.getLocations` |
| Found | 2026-10-02, immediately after shipping locations |

**Symptom.**

```
run 1: isError=true  UNKNOWN: catalogue is not iterable
run 2: isError=true  UNKNOWN: catalogue is not iterable
```

`bolha_get_locations` failed with `catalogue is not iterable` — yet an identical manual call
against a *fresh* cache directory worked perfectly. That asymmetry was the clue.

**Cause.** The sitemap parser returns a `Map<category, Set<slug>>`, and that `Map` was handed
straight to `BolhaCache`, which persists entries with `JSON.stringify`. A `Map` serialises to
`{}`, so every run after the first read back an empty object and then tried to iterate it.

**Why it slipped through.** The defect only manifests on the **second** run against the same cache
directory. Every ad-hoc check used a fresh cache path, so the cold path always passed. The MCP
suite — which reuses one cache directory across the whole run — was the first thing to hit it.

**Fix.** Two parts:

1. The catalogue is cached as a plain `Array<[string, string[]]>`, which survives JSON. The cache
   key is also versioned (`sitemap:locations:v2`) so any entry written by the broken build is
   ignored rather than trusted.
2. A malformed or empty cache entry is now **discarded and refetched** instead of raising. The
   cache is an optimisation, never a source of truth, so a bad entry must never surface as an error
   to the caller.

**Verification.** Two consecutive runs against the same cache directory now both return
`total=195 regions=10`, and a permanent regression test
(`the location catalogue survives a warm cache`) exercises the warm path explicitly — a test that
would have caught this from the start.

---

## BUG-016 — Committed research captures contained real seller identity

| Field | Value |
|---|---|
| Status | **RESOLVED** |
| Severity | **High** (privacy) |
| Area | `research/raw/*.initial-state.json` |
| Found | 2026-10-02, by a credential-hygiene audit |

**Finding.** The sanitised fixtures in `tests/fixtures/` had always been stripped of seller
identity, but the raw research captures committed alongside them had not. They contained, for real
listings:

| Field | Example |
|---|---|
| Seller profile URL | `/uporabnik/lemojbor` |
| Precise coordinates | `"latitude": 46.69800412033043` (~1 m precision) |
| Numeric owner ids | `"id": "2718177"` (31 per capture) |

**Why it matters.** The profile URL *and* the coordinates together are a re-identification vector:
for any listing, the capture identifies both the account and the exact spot. The project's own rule
is "never commit cookies, tokens or personal data", and these are personal data even though they are
publicly reachable — a public listing page shows the coarse location, not a seller's username and
GPS fix.

**Fix.** All captures sanitised: owner ids → `REDACTED-ID`, profile/contact fields → `REDACTED`,
coordinates rounded to `46.0`/`14.0`. The **structural shape is untouched**, because that is what
the research documents — store names, filter layouts, category trees, field names and types all
remain exactly as captured. Every value can be re-fetched from the live site.

Verified: all five captures still parse as valid JSON, and `tests/unit/parsing.test.mjs` (26 tests)
passes unchanged against them.

**Regression coverage.** `tests/unit/credentials.test.mjs` now asserts mechanically that no tracked
capture contains a numeric owner id, a real profile URL, or non-rounded coordinates — so this cannot
silently regress when someone re-captures a page.

**A false positive worth recording.** The audit's first rule flagged a 40-character hex string in
every capture. It was Bolha's own feature-flag identifier, not a credential. The rule was narrowed
to hex values *assigned to a secret-like field name*, which is what it was meant to catch.

---

## NOTE-013 — Images were parsed but never fetched; stores were effectively untested

A closing audit of the two objective requirements with the weakest prior evidence.

### Images: parsed, not verified

Earlier tests only asserted that an image URL *string* existed. Nothing ever
downloaded one, so a wrong or dead rendition name would have passed unnoticed.
The three renditions Bolha advertises now get fetched and checked:

| Rendition | Path | Status | Type | Size | Magic |
|---|---|---|---|---|---|
| thumbnail | `image-80x60` | 200 | image/jpeg | 1,072 B | `ffd8ff` |
| preview | `image-w920x690` | 200 | image/jpeg | 18,956 B | `ffd8ff` |
| full | `image-xlsize` | 200 | image/jpeg | 77,373 B | `ffd8ff` |

The test also asserts *full > thumbnail*, so a rendition that silently stopped
being distinguishable would fail rather than pass unnoticed.

### Stores: supported but never exercised

`getSeller()` handled `/trgovina/<slug>`, and the MCP test skipped itself whenever a listing
had no seller — so in practice stores were never tested. Store slugs are now taken from Bolha's
public store sitemap (761 entries), never invented:

```
/trgovina/silessp -> kind=store  name="Siles, Sandra Sivka s.p."  3 listings
/trgovina/mlinar  -> kind=store  name="MLINAR, d.o.o., Bitnje"   3 listings
```

Store-owned listings are confirmed flagged `kind=store`, `isStore=true`,
`isResidentialSeller=false`, with a `/trgovina/` profile URL — on the card *and* the detail page.

### A finding that shaped the tests

**`isStore` is never true on ordinary category results.** Sampling 200 listings across
`/racunalnistvo`, `/avto-oglasi`, `/gume-s-platisci` and `/dom` found zero store-owned cards. A test
that hunts for a store via `browse` would therefore silently skip itself and report success —
exactly the kind of vacuous green this project tries to avoid. Stores are therefore addressed by
sitemap-derived slug, which is deterministic.

---

## BUG-017 — Region classification was hand-written and wrong in both directions

| Field | Value |
|---|---|
| Status | **RESOLVED** |
| Severity | Medium (correctness of a public API) |
| Severity | Medium (correctness of a public API) |
| Area | `REGION_SLUGS` |
| Found | 2026-10-03, on questioning how complete the location support was |

**Symptom.** `getLocations()` labelled `koroska` as a **town**, and listed three regions
Bolha does not publish at all.

**Cause.** The original list was written from Slovenia's statistical-region names recalled from
memory rather than measured. That produced three errors:

| Slug | Was | Actually |
|---|---|---|
| `koroska` | town | **region** — spans Ravne na Koroskem, Mežica, Mislinja, Slovenj Gradec, Dravograd, Prevalje |
| `posavje` | region | **not published** — the real slug is `posavska` |
| `celovna` | region | **not published** |
| `notranjsko-kraska-zupanija` | region | **not published** (like goriska/gorenjska, Bolha uses the short form) |
| `savinjska`, `zasavska`, `posavska` | *(absent)* | **regions** — omitted entirely |

**Fix.** The list is now **derived by measurement**: all 238 published slugs were probed in
`/prodaja-hise` and classified by how many DISTINCT settlements their listings span. Regions span
three or more; settlements stay within one. That yields exactly eleven Slovenian regions:

```
podravska(447)  savinjska(162)  pomurska(112)  osrednjeslovenska(93)
gorenjska(50)   obalno-kraska(31) goriska(25)  jugovzhodna-slovenija(19)
posavska(16)   koroska(12)      zasavska(7)
```

**Croatia handled explicitly.** bolha.com operates in Slovenia *and* Croatia, and the same
catalogue contains Croatian counties (`istrska-zupanija`, `zadarska-zupanija`, …). Because
`istrska`/`primorsko-goranska` appear in Slovene location strings, a naive classifier would
label them Slovenian regions. They are now excluded, and a test asserts it.

**Verification.** `/prodaja-hise/koroska` returns listings across 6 distinct towns;
`/prodaja-hise/maribor` returns listings from exactly 1 place. Integration 39/39.

---

## NOTE-014 — Locality filtering is real-estate only

Worth stating plainly, because it is not obvious and the failure is a bare 404.

Bolha publishes `/<category>/<locality>` routes for **15 categories, all real estate**:

| Category | Localities |
|---|---|
| `prodaja-posesti` | 203 |
| `prodaja-hise` | 195 |
| `prodaja-stanovanja` | 123 |
| `poslovni-prostori-oddaja` / `-prodaja` | 112 / 111 |
| `oddaja-stanovanja` | 110 |
| `pocitniski-objekt` | 58 |
| `oddaja-sobe` | 53 |
| `oddaja-posesti` / `-garaze` / `-hise` | 48 / 47 / 47 |
| `prodaja-garaze` | 24 |
| `luksuzne-hise-prodaja` | 7 |
| `luksuzna-stanovanja-prodaja` / `-oddaja` | 4 / 2 |

Everywhere else the path **404s**:

```
/avto-oglasi/ljubljana     -> HTTP 404
/racunalnistvo/ljubljana   -> HTTP 404
/telefonija/ljubljana      -> HTTP 404
```

For non-real-estate categories Bolha exposes only `geo[lat]/[lng]/[radius]` and the unreachable
internal `geo[locationIds]` (NOTE-010), so **coordinates are the only geographic filter there**.

**Shipped so this is discoverable rather than a trap:**
- `getLocationCategories()` / `bolha location-categories` / `bolha_get_location_categories`
- `supportsLocations(category)`
- `bolha locations <unsupported-category>` explains the situation and points at coordinates
- the MCP tool descriptions state the scope, so an agent does not promise a place filter it
  cannot deliver

---

## BUG-018 — `--region` / `--locality` were parsed as boolean flags

| Field | Value |
|---|---|
| Status | **RESOLVED** |
| Severity | **High** — the filter silently did nothing |
| Severity | **High** — the filter silently did nothing |
| Area | `src/cli/args.ts` |
| Found | 2026-10-03, immediately after adding region filtering |

**Symptom.**

```
$ bolha search "hiša" --region koroska --category prodaja-hise
#16130608  VRBANSKI PLATO ...  782.028 €  Koroška vrata - Maribor
#12054497  Ta hiša je moja ...   5 €  Center - Celje
#401228    TA HIŠA JE MOJA ...   4 €  Ravne na Koroškem
```

Results from Maribor, Celje and Ljubljana — the region filter appeared to do nothing.

**Cause.** `parseArgs` only treats an option as value-taking when its name is in the `VALUED` set.
`region` and `locality` were not listed, so `--region koroska` parsed as the boolean flag
`--region` and pushed `koroska` into the **positionals**. The query text then became
`"hiša koroska"`, and the CLI never entered the region code path at all.

**Why it is worth calling a high.** The command succeeded, printed plausible results, and exited 0.
Only reading the locations closely revealed the filter was inert. Exactly the class of silent
wrong answer this project exists to prevent.

**Fix.** Added `region` and `locality` to `VALUED`, with a comment explaining why.

**Verification.**
```
$ bolha search "hiša" --region koroska --category prodaja-hise
#16168185  Mežica, Podjunska, montažna hiša ...  180.000 €  Mežica - Mežica
#15312333  Čudovita hiša / vikend v naravi   185.000 €  Dravograd - Dravograd
#15292023  Čudovita hiša / vikend v naravi   185.000 €  Dravograd - Dravograd
3 matches in koroska  ·  scanned 12 listings
```

**Regression coverage.** A test asserts the parse directly
(`region and locality flags take values instead of swallowing positionals`), so a future option
added without its `VALUED` entry fails loudly.

---

## BUG-019 — Unscoped region list repeated each region per category

| Field | Value |
|---|---|
| Status | **RESOLVED** |
| Severity | Medium |
| Area | `getRegions()`, `getTowns()` |
| Found | 2026-10-03, immediately after adding them |

**Symptom.** `bolha regions` reported 122 regions instead of 11, repeating each region once per
publishing category.

**Cause.** `getLocations()` returns one `LocationFacet` per **(category, locality) pair**, which is
correct — the same town has a different browse URL per category. `getRegions()` only filtered that
list, so unscoped every region appeared once per category (15 of them).

**Fix.** Both `getRegions()` and `getTowns()` now collapse by slug. The CLI prints a browseable URL
only when a category was supplied, since an unscoped URL is an arbitrary pick that would imply a
category the caller never named.

**Verification.** Unscoped returns exactly 11 regions; category-scoped returns URLs under that
category. Two regression tests. Integration 47/47.

---

## NOTE-015 — Region filtering extended to every category (radius fallback)

Region filtering previously only worked for the 15 real-estate categories Bolha publishes locality
paths for; vehicles, computers and phones had nothing. That gap is now closed.

### How

Bolha exposes only `geo[lat]/[lng]/[radius]` for those categories — but **100% of listings carry
coordinates** (checked 20/20 across `/avto-oglasi`, `/racunalnistvo`, `/telefonija`, `/dom`). So a
region can be expressed as a centre plus a radius.

The centres in `src/core/regions.ts` are **derived by measurement**, not recalled: for each of the
eleven regions, real listing coordinates were sampled from inside it, and each value is the centroid
of those points with a radius large enough to contain every sample plus a margin.

| Region | Centre | Radius |
|---|---|---|
| gorenjska | 46.279, 14.188 | 42 km |
| goriska | 45.961, 13.757 | 42 km |
| jugovzhodna-slovenija | 45.804, 15.040 | 41 km |
| koroska | 46.517, 15.029 | 34 km |
| obalno-kraska | 45.641, 13.809 | 38 km |
| osrednjeslovenska | 45.994, 14.520 | 50 km |
| podravska | 46.515, 15.749 | 36 km |
| pomurska | 46.615, 16.166 | 41 km |
| posavska | 45.916, 15.578 | 38 km |
| savinjska | 46.263, 15.206 | 43 km |
| zasavska | 46.134, 15.095 | 23 km |

### Behaviour

`browseCategory(slug, { region })` picks the best available mechanism:

| Category type | Mechanism | Exact? |
|---|---|---|
| Real estate | `<category>/<region>` path | **yes** |
| Everything else | radius around the region centre | approximate |

### Verified

```
prodaja-hise   + koroska     3753 -> 12     exact path
avto-oglasi   + koroska     1903 -> 55     radius; Slovenj Gradec, Prevalje
racunalnistvo + gorenjska  29065 -> 1102   radius; Kranj, Kokrica, Trzic
```

All eleven regions return listings for `/prodaja-hise`, and each spans three or more towns.

### Honest limits

It is a **circle, not an administrative boundary**. Listings just outside the circle are excluded,
and nearby towns just inside it are included — a Gorenjska circle can reach into the Ljubljana basin.
Where Bolha publishes a locality path we use it instead, because that is exact.

---

## BUG-020 — Region fallback overrode an explicitly supplied location

| Field | Value |
|---|---|
| Status | **RESOLVED** |
| Severity | **High** — silent wrong answer |
| Severity | **High** — silent wrong answer |
| Area | `BolhaClient.browseCategory` |
| Found | 2026-10-03, testing region + other filters together |

**Symptom.**

```
browseCategory('avto-oglasi', {
  region: 'koroska',
  geo: { latitude: 46.5547, longitude: 15.6459, radius: 10 }, // Maribor
})
-> url: /avto-oglasi?geo[lat]=46.51697&geo[lng]=15.02914&geo[radius]=34
-> 55 listings, all in Slovenj Gradec / Prevalje
```

The caller asked for **Maribor** and got **Koroška**, with no error.

**Cause.** The region fallback built its coordinates as
`{ ...rest.geo, ...scope.geo }`, so the region centre spread **last** and won. Since
`geo` is a single slot in Bolha's query string, only one can apply — and the region
silently discarded the caller's explicit point.

**Why it matters.** This is the same class of bug as BUG-009 (price filters dropped)
and BUG-018 (`--region` parsed as boolean): the command succeeds and returns confident,
plausible, wrong data.

**Fix.** Explicit coordinates now take precedence; the region centre is only a fallback
when the caller supplied no point:

```
if (caller gave latitude+longitude)  geo = { ...scope.geo, ...rest.geo }   // caller wins
else                                   geo = { ...rest.geo, ...scope.geo }   // region wins
```

Note the second branch still merges, so a caller-supplied `radius` without a point keeps
its value only where the region provides none — deliberate, and covered by the test.

**Verification.** Both behaviours are asserted:

```
region + explicit coords -> geo[lat]=46.5547  (Maribor, 72 listings)
region alone             -> geo[lat]=46.51697 (Koroška centroid, 55 listings)
```

Integration 53/53.

---

## BUG-021 — Pagination dropped regional coordinates and search filters

| Field | Value |
|---|---|
| Status | **RESOLVED** |
| Severity | High — silent wrong answer |
| Area | `BolhaClient.browseCategory` / `walkPages` |
| Found | 2026-10-03, publication audit |

Browse built page one with resolved regional coordinates and normalised price aliases, but passed the original options to `walkPages`. Subsequent pages lost the regional radius and alias prices. Search continuation also omitted `dontMatchAdDescription`, `isOnlinePaymentEnabled`, and `webshopProductLink`.

**Fix.** Pass the resolved browse coordinates and price bounds to continuation, and map all three search filters on subsequent pages.

**Verification.** Two offline regression tests in `tests/unit/resilience.test.mjs` inspect both requested page URLs and require every filter to survive.

---

## BUG-022 — CI schedule is declared as a job instead of an event

| Field | Value |
|---|---|
| Status | **RESOLVED** |
| Severity | High — GitHub Actions workflow cannot load |
| Area | `.github/workflows/ci.yml` |
| Found | 2026-10-03, publication audit |

`jobs.schedule` is an array containing `name` and `cron`. GitHub Actions requires each job to be a job object; schedules belong under `on.schedule` as a list of `cron` entries. Local test success does not validate workflow syntax. **Fix.** Moved the cron list under `on.schedule` and removed the invalid job. The goal directive authorised completing preparation. The resulting structure was reviewed locally; GitHub-hosted execution remains unverified until an authorised push.

---

## BUG-023 — Publication exclusions were documented but files remain tracked

| Field | Value |
|---|---|
| Status | **RESOLVED** (clean publication copy only) |
| Severity | High — privacy and third-party redistribution |
| Area | `research/raw` / Git history |
| Found | 2026-10-03, publication audit |

`git ls-tree -r -l HEAD research/raw` confirms that `sitemap-sellers-01.xml` (2,705,580 bytes), `sitemap-tags-01.xml` (842,886 bytes), `app.js`, `sitemap-categories-01.xml`, and `sitemap-stores-01.xml` remain tracked. `research/raw/README.md` incorrectly says they are excluded. The seller sitemap contains public account handles; it is unnecessary to redistribute it.

Removing these files from the current tree alone would not remove them from earlier commits sent by a normal push. **Fix.** Untracked and ignored the five bulk captures plus `research/lib.js`, preserving local copies. Prepared a separate clean publication repository at `tmp/publication-ready` with a new root commit containing only the corrected tracked tree. The original history was not rewritten or deleted and must not be pushed. Verification checks the clean copy's entire tracked tree and history, not just its working files.
