---
title: COMPLETION REPORT
tags: [bolha, report, testing]
status: final
updated: 2026-10-02
---

# Completion report

Every row below was **actually executed** against bolha.com on 2026-10-02. Nothing is claimed on
the basis of "should work".

Legend: **PASS** · **FAIL** · **LIMITATION** · **NOT APPLICABLE**

---

## 1. Research

| Feature | Result | Evidence |
|---|---|---|
| Site structure mapped | PASS | Homepage, category, listing, seller, store, tag, sitemap, help pages fetched |
| Complete category inventory | PASS | `sitemap-categories-01.xml.gz` → 2 788 category URLs |
| Seller / store / tag inventory | PASS | 37 049 sellers, 773 stores, 9 689 tags |
| Search semantics | PASS | `/search/?keywords=&page=&sort=`, page size 25 |
| Filter system | PASS | Self-describing: `fields` / `filtersLayout` / `fieldsMapper` / `urlParametersOrder` |
| Category-specific filters | PASS | `/avto-oglasi` advertises 31 filters incl. `mileage`, `yearManufactured` |
| Sorting | PASS | search: 6 orders; browse: 5 (no `relevance`) |
| Pagination | PASS | `page` param; multi-page walking verified |
| Listing structure | PASS | Card + detail fields extracted and documented |
| Seller structure | PASS | `/uporabnik/` vs `/trgovina/`, distinct namespaces |
| Location behaviour | PARTIAL → **LIMITATION** | lat/lng/radius works; `autoComplete` inert; ids unresolved |
| Authentication | NOT APPLICABLE | Read-only client; no auth needed or used |
| Network/API behaviour | PASS | No public API; see `research/EXISTING_PROJECTS.md` |
| Advertising does not contaminate | PASS | 6 decoy ads on an empty search, correctly ignored |
| robots.txt | PASS | 39 groups read; scope corrected (NOTE-007) |

## 2. Core library

| Feature | Result | Evidence |
|---|---|---|
| Public search | PASS | 1 388 results for "iPhone" |
| Category browsing | PASS | `/avto-oglasi` → 1 884 listings |
| Category discovery | PASS | 4 top-level, 29 under Marketplac, 32 under `/racunalnistvo` |
| Listing retrieval | PASS | price, description, images, seller, breadcrumbs, attributes |
| Pagination | PASS | `limit=60` walks 3 pages |
| Sorting | PASS | `sort=cheap` ascending |
| Filters | PASS | `price[max]=300` → all results ≤ €300 |
| Category-specific filters | PASS | `yearManufactured[min]=2020` applied |
| Location filtering | PASS | `/prodaja-hise` 3,750 → `/prodaja-hise/maribor` 97, all in Maribor; 238 slugs from the public sitemap |
| Category facets | PASS | `/avto-oglasi` → 60 makes; `/avto-oglasi/audi` → 77 listings |
| Seller information | PASS | Profile resolved from a listing, then read |
| Unicode / Slovenian | PASS | `češnjevo drevo` → 2 results; URL round-trips |
| Structured errors | PASS | 11 error codes with stable `code` |
| Network failures handled | PASS | Retry, backoff, timeout, pacing |
| Removed listings | PASS | HTTP 404 → `NOT_FOUND`, exit 3 |
| Layout drift detected | PASS | `SITE_CHANGED` when results are reported but unparseable |

## 3. CLI

| Feature | Result | Evidence |
|---|---|---|
| Installs and starts | PASS | Fresh clone → `npm install` → `npm run build` → runs |
| `--help` | PASS | 9 commands, all options documented |
| Human output | PASS | Table, colours, Slovenian text |
| `--json` | PASS | Valid JSON, stdout only |
| Search / categories / listing | PASS | All exercised live |
| `facets <category>` | PASS | 60 vehicle makes listed and browsable |
| `locations [category]` | PASS | 195 localities for `prodaja-hise`; cold and warm cache both correct |
| Filtering / sorting / pagination | PASS | All exercised live |
| Invalid arguments | PASS | Rejected before any request |
| Exit codes | PASS | 0 / 2 / 3 / 4 all verified |
| Debug / verbose | PASS | Per-request logging to stderr |
| Scriptable | PASS | Piped into `jq` and a Node consumer successfully |

## 4. MCP

| Feature | Result | Evidence |
|---|---|---|
| Server starts and connects | PASS | Real `Client` over stdio |
| Every tool called live | PASS | 8/8 tools exercised |
| Structured output | PASS | `outputSchema` advertised and validated |
| Strict input schemas | PASS | Unknown key rejected |
| Useful descriptions | PASS | 220–351 chars each |
| Context discipline | PASS | Summaries carry no descriptions; capped at 100 listings |
| Errors | PASS | Structured `{ code, message, details }` |
| CLI/MCP consistency | PASS | Both call the same `BolhaClient` |

## 5. Reliability

| Feature | Result | Evidence |
|---|---|---|
| Several unrelated queries | PASS | iPhone, bicykel, avto, češnjevo drevo, nonsense |
| Slovenian characters | PASS | Verified repeatedly |
| Multiple top-level categories | PASS | Nepremičnine, Avto-moto, Marketplac + subcategories |
| Multiple subcategories | PASS | `/avto-oglasi`, `/racunalnistvo`, `/apple-iphone` |
| Category-specific filters | PASS | 31 advertised; one applied |
| Multiple pages | PASS | Pages 1 and 2 compared |
| Multiple sort orders | PASS | cheap, new, relevance |
| Low/high price filtering | PASS | min, max and both |
| No-result search | PASS | 0 results, decoys ignored |
| Many / few images | PASS | Listings with 2 and with 8 images |
| Private vs store seller | PASS | Both typed and distinguished; store listings carry `isStore=true, isResidentialSeller=false` |
| Removed listing | PASS | Clean `NOT_FOUND` |
| Malformed input | PASS | 9 validation cases |
| Transient failure | PASS | Retries with backoff, bounded |
| Duplicate results | PASS | 0 duplicates across multi-page walks (search and browse, 50–60 listings) |
| Fault injection | PASS | A poisoned page raises `SITE_CHANGED`; never silently returns `[]` |
| Retry/abort behaviour | PASS | 5xx retried, 4xx not, abort prompt, budget bounded — 7 dedicated tests |
| No exposed credentials | PASS | 6 automated tests: no secrets in tracked files, no writes outside the cache dir, captures carry no seller identity |
| No seller-identity leakage | PASS | Captures sanitised (BUG-016); enforced by a regression test |

## 6. Recorded bugs (23)

All 23 recorded bugs are resolved for the clean publication copy. The 2026-10-03 audit fixed BUG-021 (pagination filter loss), corrected BUG-022 (CI schedule placement), and resolved BUG-023 with a separate clean-history snapshot at `tmp/publication-ready`. Original local history is preserved and must not be pushed. No publication was performed.

Generated from `BUGS.md`, which carries the full detail for each.

| ID | Severity | Summary |
|---|---|---|
| BUG-001 | Critical | Search silently dropped the query string |
| BUG-002 | High | Listing attributes were always empty |
| BUG-003 | High | `getTopCategories()` returned 2 of 4 categories |
| BUG-004 | Medium (diagnosability) | A parser fix appeared not to work, because of a stale disk cache |
| BUG-005 | Critical (would have shipped a legacy server) | MCP SDK choice was wrong for a 2026 project |
| BUG-006 | Critical | Top-level categories are landing pages, not listing grids |
| BUG-007 | High (would have been a silent data-correctness bug) | "Zero results" pages still contain decoy ads |
| BUG-008 | Medium | `normaliseSlug` left a trailing slash when a query string was present |
| BUG-009 | Critical | Price filters were silently dropped (critical) |
| BUG-010 | High | Mid-level categories lost all their subcategories |
| BUG-011 | Medium | Unbounded page numbers and empty search queries |
| BUG-012 | High (a fresh clone could not run its own tests) | npm scripts pointed at `.js` while the tests are `.mjs` |
| BUG-013 | — | A cached page bypassed the silent-failure check |
| BUG-014 | Low (diagnosability) | `getCategory()` on a landing page reported an unhelpful PARSE_ERROR |
| BUG-015 | — | Location catalogue cached as a Map, which JSON turns into `{}` |
| BUG-016 | — | Committed research captures contained real seller identity |
| BUG-017 | Medium (correctness of a public API) | Region classification was hand-written and wrong in both directions |
| BUG-018 | — | `--region` / `--locality` were parsed as boolean flags |
| BUG-019 | Medium | Unscoped region list repeated each region per category |
| BUG-020 | — | Region fallback overrode an explicitly supplied location |
## 7. Final results

| Suite | Result |
|---|---|
| `npm test` (unit, offline) | **67/67 PASS** |
| `npm run test:integration` (live) | **53/53 PASS** |
| `npm run test:mcp` (live, real MCP client) | **48/48 PASS** |
| `bolha doctor` | **9/9 PASS** |
| Clean-room: fresh clone → install → build → all suites | **PASS** |

## 8. Honest limitations

1. **~~No filtering by place name.~~ SOLVED.** Bolha publishes its full locality vocabulary
   (238 slugs) as crawlable category paths in `/sitemap-categories-aux-re-01.xml.gz`. Shipped as
   `getLocations()`/`findLocations()`, `bolha locations` and `bolha_get_locations`. Only the
   internal **numeric** `geo[locationIds]` ids remain unavailable, and nothing depends on them.
   Postal codes, coordinates and radius-by-name are not published by Bolha at all.
2. **Some filter value lists are unresolved, but facets compensate.** Filters advertising
   `proxy@…Choices` report `hasDynamicChoices: true` with an empty `choices` array — never
   fabricated. As a working substitute, `bolha_get_facets` / `bolha facets` returns the facet
   sub-pages Bolha links from a category (60 makes under `/avto-oglasi`, each browsable). Facets
   exist only where Bolha renders them.
3. **Seller/store pages are parsed heuristically.** They expose no `__INITIAL_STATE__`, so they
   are read from HTML and are the least robust part of the client.
4. **Seller ratings are usually null.** Bolha withholds them from anonymous clients.
5. **Write operations are not implemented** — they need authentication and explicit authorisation.
6. **`adaptedCategoryId`** appears in Bolha's own search URLs; whether omitting it changes results
   was not established, so it is neither sent nor relied upon.

Related: [[Known Limitations]] · [[Errors and Edge Cases]] · [[INDEX]]