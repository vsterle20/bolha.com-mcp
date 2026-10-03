---
title: Search
tags: [bolha, search, pagination, sort, url]
status: complete
updated: 2026-10-02
---

# Search

> `/search/` behaviour, the canonical query grammar, pagination and sorting.
> Related: [[INDEX]] · [[Filters]] · [[Categories]] · [[Listings]] · [[Advertising]]

---

## 1. The search URL

**CONFIRMED** from `research/raw/search-iphone.initial-state.json` and verified live.

```
https://www.bolha.com/search/?keywords=<q>&page=<n>&sort=<s>
```

Bolha's own canonical parameter order, published verbatim in
`searchPage.pageData.urlParametersOrder`:

```json
["ctl","keywords","categoryId","showAllCategories","price[min]","price[max]","price",
 "condition[new]","condition[used]","condition[defective]","condition",
 "geo[lat]","geo[lng]","geo[radius]","geo[locationIds]","geo[autoComplete]","geo",
 "adsWithImages","dontMatchAdDescription","isOnlinePaymentEnabled","firstCreatedTs",
 "forceOriginalSearchTerm","adaptedCategoryId","sort","page","webshopProductLink"]
```

`url.ts` hardcodes exactly this list as `URL_PARAMETER_ORDER`, sorts known keys by it, and appends
unknown keys alphabetically after. **Why:** our URLs then look like Bolha's own, which makes results
reproducible and the cache effective. Unconfirmed extra keys (e.g. a category-specific
`mileage[min]`) still work — they just sort to the end.

**Brackets are literal.** `URLSearchParams` percent-encodes them, so `buildQueryString()` reverses
`%5B` → `[` and `%5D` → `]`. Array values **repeat the key** (`search.append` in a loop), which is
Bolha's own style:

```
/search/?keywords=iphone&condition[new]=1&condition[used]=1
```

Booleans serialise as `1` / `0`; empty values are omitted entirely; `page` is only emitted when `> 1`.

---

## 2. Parameter reference

**CONFIRMED.** Grouped by the mapper name Bolha uses for each in `pageData.fieldsMapper.toWebQuery`.

| Public option | URL parameter | Mapper | Notes |
|---|---|---|---|
| `query` | `keywords` | `default` | ⚠ name differs from the URL param — see §3 |
| `categoryId` | `categoryId` | `default` | numeric; see [[Categories]] |
| `priceMin` / `minPrice` | `price[min]` | `range` | both spellings accepted |
| `priceMax` / `maxPrice` | `price[max]` | `range` | both spellings accepted |
| `conditions[]` | `condition[new]`, `condition[used]`, `condition[defective]` | `multipleCheckboxValueOne` | `=1` each |
| `sort` | `sort` | `default` | validated against `SORT_ORDERS` |
| `page` | `page` | `default` | 1-based, omitted when 1 |
| `geo.latitude` | `geo[lat]` | `geoLocationSelector` | see [[Locations]] |
| `geo.longitude` | `geo[lng]` | `geoLocationSelector` | |
| `geo.radius` | `geo[radius]` | `geoLocationSelector` | km; Bolha's ladder |
| `geo.locationIds[]` | `geo[locationIds]` (repeated) | `geoLocationSelector` | ⚠ ids unresolved — see [[Locations]] |
| `geo.address` | `geo[autoComplete]` | `geoLocationSelector` | free text |
| `adsWithImages` | `adsWithImages` | `valueOne` | `=1` |
| `dontMatchAdDescription` | `dontMatchAdDescription` | `valueOne` | `=1`; title-only search |
| `isOnlinePaymentEnabled` | `isOnlinePaymentEnabled` | `valueOne` | `=1`; BREZ SKRBI ads only |
| `webshopProductLink` | `webshopProductLink` | `valueOne` | `=1` |
| `adaptedCategoryId` | `adaptedCategoryId` | `default` | see §6 |
| `extraParams` | *anything* | — | escape hatch for category-specific filters |

Not modelled but present in Bolha's order list: `ctl`, `price`, `condition`, `geo`, `firstCreatedTs`,
`forceOriginalSearchTerm`, `showAllCategories`. The bare names are grouping keys, not usable
parameters.

---

## 3. Two silent-drop bugs that shaped the design

These are the reason `search()` maps every option explicitly instead of spreading.

### BUG-001 — the query string was dropped

`search()` spread its options into `searchUrl()`, but the public option is `query` while the URL
builder reads `keywords`. The value vanished with no error and the request became an unfiltered
search.

```
search({ query: 'iphone' })
  -> requested https://www.bolha.com/search/     (no keywords)
  -> returned totalCount: 0
```

Fix: explicit `query → keywords` mapping, in **both** the first page and every `walkPages()`
continuation URL (page 2 would otherwise have lost the query while page 1 looked correct).

### BUG-009 — price filters were dropped

The same class of bug, one layer up: the CLI and MCP expose `minPrice`/`maxPrice`, the internal
builder speaks `priceMin`/`priceMax`, and `maxPrice` was silently discarded.

```
search({ query: 'iPhone', maxPrice: 300 })
  -> ?keywords=iPhone            (no price[max] at all)
  -> 392 results, many far above €300
```

Fix: `SearchOptions` and `BrowseOptions` accept **both** spellings, a `priceBounds()` helper
normalises them before any URL is built, and both call sites map every option explicitly.
`priceMin`/`priceMax` win when both are present.

Verified live after the fix:

```
maxPrice=300 -> ?keywords=iPhone&price[max]=300&condition[used]=1&sort=cheap
               total 154; all results <= 300 EUR            PASS
minPrice=500 -> ?keywords=iPhone&price[min]=500
               all results >= 500 EUR                       PASS
```

**The lesson is a project-wide rule: a wrong answer presented as a right one is worse than a
failure.** Every public option is now mapped by hand.

---

## 4. Result counts, page size and pagination

**CONFIRMED.** `searchPage.pageData` carries Bolha's own counts:

```json
{ "listingsCount": 1387, "totalPageCount": 56 }
```

| Property | Value |
|---|---|
| Page size | **25** (`BOLHA_PAGE_SIZE`) |
| Page numbering | 1-based |
| Result arrays | `regularListings` (25) and `promotedListings` (6) — **separate arrays** |
| `page` (the current page) | `pageData.fields.page` |

### `limit` vs `page`

`limit` is a *total across pages*: asking for 50 walks two pages and returns 50, rather than being
silently capped at 25. `walkPages()` stops when it has enough, at `totalPages`, at
`LIMITS.maxPages`, or when a page contributes **no new ids** (a pagination-loop guard).

Over-cap requests **throw** rather than clamp:

```ts
if (limit > LIMITS.maxListings) throw new BolhaLimitError(...)
```

`page` may be requested directly, 1 ≤ `page` ≤ 100.

### NOTE-003 — promoted listings legitimately repeat across pages

An integration test asserting "page 2 contains none of page 1's ids" failed with exactly one
overlap — a **promoted** ("izpostavljen") ad. This is Bolha's design: paid placements are injected
into every page of results.

The client de-duplicates *within* a page. It must **not** pretend promoted ads don't repeat across
pages. The test now asserts the real invariant: **regular (non-promoted) listings never repeat
across pages.**

### Only two arrays are results

`toListingPage()` reads `regularListings` and `promotedListings` and nothing else. Bolha also ships
`latestListings`, `recommendedListings`, `superVauListings`, `similarListings` and
`userPromotedListings`, and populates some of them even when a query matches nothing.
See [[Advertising]] §decoy trap — this is the single highest-value trap in the project.

`totalCount` trusts Bolha's `listingsCount`, not our parsed length.

---

## 5. Sorting

**CONFIRMED.** Two different sets, and they are *not* the same:

| Context | Sort values | Source |
|---|---|---|
| `/search/?keywords=…` | `relevance`, `new`, `old`, `cheap`, `expensive`, `distance` | `searchPage.pageData.sortLayout` |
| `/<category>` (browse) | `new`, `old`, `cheap`, `expensive`, `distance` — **no `relevance`** | `browseListingsStore.pageData.sortLayout` |

NOTE-001: this is sensible — relevance is meaningless without a query — and it is easy to assume the
list is identical everywhere. Bolha always advertises the order via a `Select` cell with `id: "sort"`
in `sortLayout`, so the client reads it from the page rather than assuming.

Slovenian labels (from `sortLayout`, matching `SORT_LABELS` in `url.ts`):

| Value | Label |
|---|---|
| `relevance` | Primernost |
| `new` | Najnovejši |
| `old` | Najstarejši |
| `cheap` | Z nižjo ceno |
| `expensive` | Z višjo ceno |
| `distance` | Po oddaljenosti |

Unknown sort values are rejected **before** any request via `assertSort()`:

```
Unknown sort order "cheapest". Supported: relevance, new, old, cheap, expensive, distance.
```

---

## 6. `adaptedCategoryId` — open question

`pageData.fields.adaptedCategoryId` is `29832` for the `iphone` search, which is the id of the
`Apple iPhone` leaf category (`listing.category.id` on the captured listing detail is also `29832`).
Bolha appears to inject this when it narrows a query to a leaf category it believes you meant.

**UNCERTAIN.** We have not established whether omitting it changes results. It is exposed as an
optional parameter (`adaptedCategoryId`) and otherwise not sent — our URLs stay minimal and the
observed result counts are correct, which suggests it is a hint rather than a filter. Re-verifying
this properly requires comparing result sets with and without it on the same query.

---

## 7. Empty queries and empty results

| Situation | Behaviour |
|---|---|
| `query` is `''` or whitespace | `BolhaInvalidArgumentError` — "Use browseCategory() to list a category without a text search." An empty query would silently become an unfiltered browse of everything. |
| query matches nothing | HTTP 200, `listingsCount: 0`, `totalPageCount: 0`, and six unrelated `latestListings`. Client returns `ListingPage` with `isEmpty: true`, `totalCount: 0`. |
| page reports listings but we parsed none | `BolhaSiteChangedError` in strict mode — see §8 |

Raw proof from `research/raw/search-empty.initial-state.json`:

```
listingsCount      0
totalPageCount     0
regularListings    0
promotedListings   0
latestListings     6     <-- unrelated "Zadnji oglasi"
```

---

## 8. Breakage detection

`assertNotSilentlyEmpty()` runs on every fetched listing page in `strict` mode (the default):

```ts
if (page.isEmpty && page.totalCount > 0) {
  throw new BolhaSiteChangedError(
    `Bolha reported ${page.totalCount} listings for ${url} but none could be parsed. ` +
    `This usually means the site layout changed.`,
    { details: { url, reportedCount, parsedCount: 0 } });
}
```

`strictness: 'lenient'` disables it for debugging.

Note the check is **necessary but not sufficient** — BUG-007 proved Bolha can hand back a
non-zero decoy array for a genuinely empty result. That is why the check is combined with
"only `regularListings` and `promotedListings` count", not used alone.

---

## 9. Walkthrough: a real captured search

`research/raw/search-iphone.initial-state.json`, top-level keys `main`, `searchPage`:

```jsonc
// searchPage.pageData
{
  "meta": { "title": "iphone - Iskanje na bolha.com", "description": "", "keywords": "" },
  "originalSearchTerm": "iphone",
  "resultsType": "regularListings",
  "promotedListings": [ /* 6 */ ],
  "userPromotedListings": [ /* 0 */ ],
  "regularListings": [ /* 25 */ ],
  "latestListings": [ /* 6 */ ],          // decoy — ignored
  "isCompareAvailable": false,
  "listingsCount": 1387,
  "totalPageCount": 56,
  "fields": { "sort": "relevance", "search": "iphone", "categoryId": null,
              "price": { "min": null, "max": null }, "condition": [],
              "geo": { "lat": null, "lng": null, "address": null,
                       "radius": 20, "locationIds": [] },
              "page": 1, "adaptedCategoryId": 29832, "…": "…" },
  "fieldsMapper": { "toWebQuery": { /* state -> URL mapping */ } },
  "urlParametersOrder": [ /* … */ ],
  "filtersLayout": { /* … */ },
  "sortLayout": { /* … */ },
  "bannerZones": [ /* advertising — never listings */ ]
}
```

Default `geo.radius` on an unset search is **20 km**.

---

## 10. Related notes

- Filter semantics for the *values* behind these parameters: [[Filters]]
- Geographic parameters and what is still unknown: [[Locations]]
- Why decoy arrays exist and what else is noise: [[Advertising]]
- The full trap list: [[Errors and Edge Cases]]