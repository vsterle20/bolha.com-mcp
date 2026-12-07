# STATUS

**Last updated:** 2026-10-03 · **Version:** 0.1.0

**Publication status: clean-history copy prepared at `tmp/publication-ready`.** Use that repository for publication, never this original local history. BUG-021/022/023 are resolved for that copy. Metadata targets `vsterle20/bolha.com-mcp`; no remote or push was performed. See [`PREPARE.md`](PREPARE.md).

Current state of the Bolha.com library, CLI and MCP server. Only claims verified by actually
running the thing appear here. See [`BUGS.md`](BUGS.md) for the full bug log and
[`research/INDEX.md`](research/INDEX.md) for the research knowledge base.

---

## Summary

| Area | Status |
|---|---|
| Research | Complete for the features implemented |
| Core library | Working, live-tested |
| CLI | Working, all commands exercised |
| MCP server | Working, every tool called against the live site |
| Tests | 85 unit test declarations; live integration and MCP checks include known failures (see below) |
| Documentation | README, AGENTS.md, BUGS.md, research knowledge base |

---

## Historical live verification (2026-10-02)

The observations below are historical, not a current guarantee. Subsequent live tests exposed site changes and location failures. Category-restricted keyword searches can also return misleadingly empty results; see [`research/Known Limitations.md`](research/Known%20Limitations.md).

| Feature | Result | Evidence |
|---|---|---|
| Text search | **PASS** | `search("iPhone")` → 1388 results, URLs and ids correct |
| Slovenian characters | **PASS** | `"češnjevo drevo"` → 2 results; URL encoding round-trips |
| Price range filter | **PASS** | `maxPrice=300` → `price[max]=300`; all results ≤ €300 |
| Condition filter | **PASS** | `condition[used]=1` applied |
| Sorting | **PASS** | `sort=cheap` returns ascending prices |
| Pagination | **PASS** | `limit=60` walks 3 pages; no duplicate regular ids |
| Page selection | **PASS** | `page=2` returns substantially new content; promoted placement and live drift can cause overlap |
| Category browse | **PASS** | `/avto-oglasi` → 1884 listings |
| Category tree | **PASS** | 4 top-level categories, 29 under Marketplac, 32 under `/racunalnistvo` |
| Category-specific filters | **PASS** | `/avto-oglasi` advertises 31 filters incl. `mileage`, `yearManufactured` |
| Category filter applied | **PASS** | `yearManufactured[min]=2020` accepted and returns results |
| Listing detail | **PASS** | Price, description, images, seller, breadcrumbs, attributes |
| Image renditions | **PASS** | thumbnail / preview / full (`image-xlsize`) all present |
| Seller profile | **PASS** | Resolved from a listing, then read; listings returned |
| Store profile | **PASS** | `/trgovina/<slug>` supported |
| Empty results | **PASS** | 0 results; Bolha's 6 decoy ads correctly ignored |
| Removed listing | **PASS** | Clean `NOT_FOUND` error, no crash |
| Parent category page | **PASS** | Clear `PARENT_CATEGORY` error naming subcategories |
| Invalid arguments | **PASS** | Rejected before any network call |
| CLI `--json` | **PASS** | Valid JSON on stdout only |
| CLI exit codes | **PASS** | 0 / 2 / 3 / 4 all verified |
| `bolha doctor` | **PASS** | 9/9 checks pass |
| MCP server | **PASS** | Connects over stdio; all 6 tools called live |
| MCP output schemas | **PASS** | `structuredContent` validated by the SDK |
| MCP schema strictness | **PASS** | Unknown arguments rejected |

---

## Architecture (as built)

```
Bolha.com
   │  server-rendered HTML carrying window.__INITIAL_STATE__
   ▼
src/parsing/state.ts      extract + parse the JSON payload (brace-balanced scan)
src/parsing/normalise.ts  raw objects → typed public models
   ▼
src/core/client.ts        BolhaClient: search, browse, listing, categories, filters, seller
   ├── http.ts            fetch, retries, backoff, pacing, timeout, block detection
   ├── url.ts             canonical query building (Bolha's own parameter order)
   ├── cache.ts           TTL cache (memory + file), schema-versioned
   └── errors.ts          typed error taxonomy
   ▼
src/cli/index.js          the `bolha` command
src/mcp/server.js         MCP stdio server, six tools
```

Data source: **`window.__INITIAL_STATE__`**, not HTML scraping. Fallback: schema.org JSON-LD.
Browser automation is deliberately **not** used for public data.

---

## Known gaps and limitations

These are real and deliberate; details in `research/Known Limitations.md`.

1. ~~Location hierarchy cannot be enumerated.~~ **RESOLVED, and region filtering now
   works in every category** (exact locality path in real estate, measured radius elsewhere). Bolha's internal
   `locationsHierarchy` endpoint is still unreachable, but Bolha publishes the same vocabulary as
   crawlable category paths — `/prodaja-hise/maribor` — and the complete list is in the public
   sitemap `/sitemap-categories-aux-re-01.xml.gz` (**238 distinct slugs**, 1,149 category-scoped
   URLs). `getLocations()`/`findLocations()`, `bolha locations` and `bolha_get_locations` expose it.
   Verified: `/prodaja-hise` 3,750 listings → `/prodaja-hise/maribor` 97, all in Maribor.
   Only the internal numeric `geo[locationIds]` ids remain unavailable, and nothing depends on them.
2. **Dynamic filter choices are not enumerable, but facet pages are.** Filters such as vehicle make
   (`vehicleIds`) and locality are populated from the unreachable `/papi` endpoint (NOTE-010), so
   their `choices` are empty. As a working substitute, `bolha_get_facets` / `bolha facets` lists the
   facet sub-pages Bolha itself links from a category — 60 makes under `/avto-oglasi`, for example —
   each of which browses normally. Note that facets exist only where Bolha renders them.
3. **Seller ratings are mostly null.** Bolha only exposes ratings to authenticated/privileged
   callers; we never fabricate them.
4. **Seller profiles require one extra request.** Search cards carry only a numeric owner id, and
   `/uporabnik/<id>` 404s, so the profile URL must be read from a listing detail page.
5. **Write operations are not implemented.** Favourites, messaging, publishing and account
   changes need authentication and explicit authorisation.
6. **Display advertising is ignored by construction.** Only `regularListings` and
   `promotedListings` are treated as results.

---

## Next work

See [`TODO.md`](TODO.md).