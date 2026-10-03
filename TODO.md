# TODO

**Publication preparation (2026-10-03):** use the separate clean-history copy at `tmp/publication-ready`. Original local history must not be pushed. Metadata targets `vsterle20/bolha.com-mcp`; CI schedule placement is corrected. No remote was added and nothing was published. See [`PREPARE.md`](PREPARE.md).

Remaining work, ordered by value. Everything marked ✅ is done and verified (see
[`STATUS.md`](STATUS.md)).

---

## ✅ Completed

- ✅ **Phase 1 — Research.** Site map, category system, search semantics, filters, listings,
  sellers, advertising inventory, robots.txt policy. No official API exists.
- ✅ **Phase 2 — Design.** `__INITIAL_STATE__` as the data source; HTTP + parsing rather than
  browser automation.
- ✅ **Phase 3 — Core library.** `BolhaClient` with search, browse, listing, categories, filters,
  sort orders, seller profiles; typed errors, caching, retry/backoff, pacing.
- ✅ **Phase 4 — CLI.** `search`, `browse`, `listing`, `categories`, `category`, `filters`, `sort`,
  `seller`, `doctor`; `--json`, exit codes, verbose mode.
- ✅ **Phase 5 — MCP server.** Six tools over stdio with strict input schemas and validated output.
- ✅ **Phase 6 — Tests.** 40 unit (offline fixtures), 21 integration (live), 23 MCP checks (live).
- ✅ **Phase 7a — Hardening.** Adversarial pass fixed two real gaps (unbounded page numbers,
  empty search queries).

---

## High value

### 1. Location hierarchy — DONE via published crawlable paths  ✅
The `/papi` endpoint remains unreachable (NOTE-010), but Bolha publishes its full location
vocabulary as category path segments and in the sitemap `/sitemap-categories-aux-re-01.xml.gz`.
Shipped: `getLocations()`, `findLocations()`, `bolha locations`, `bolha_get_locations`.
238 distinct slugs (regions + towns), 5 live integration tests and 5 MCP checks.

### 2. Dynamic filter choices — MITIGATED via facets, endpoint still blocked  ⏸
The `/papi` endpoint behind `proxy@categoryChoices` / `proxy@vehiclesHierarchy` is identified but
unreachable (NOTE-010), so allowed values still cannot be listed for those filters.
**Shipped mitigation:** `bolha_get_facets` / `bolha facets` returns the facet sub-pages Bolha links
from a category — `/avto-oglasi` yields 60 makes, each browsable (e.g. /avto-oglasi/audi -> 77 listings). Verified end-to-end in
the MCP suite. Facets exist only where Bolha renders them (`/racunalnistvo` has none).

### 3. `research/categories.json`  ⬜
Publish the machine-readable category tree (id, slug, title, url, parent, counts).
- **Why:** agents should not have to crawl to discover slugs.
- **Approach:** walk the top-level → subcategory pages via the existing client and emit JSON.

### 4. `bolha locations` command + MCP tool  ⬜
Expose whatever location data becomes available (depends on #1).

---

## Medium value

### 5. Field selection on listing output  ⬜
Let callers request a subset of listing fields to cut context further
(`bolha listing <url> --fields title,price,images`).

### 6. Store listings  ⬜
`/trgovina/<slug>` pages currently expose listings but are parsed by the same generic path; verify
and optimise, and surface store-specific fields.

### 7. Watch/compare  ⬜
Bolha's compare feature (`/*ctl=compare_ads` is robots-disallowed) — **do not implement** without
reconsidering the robots position.

### 8. Cache tuning CLI  ⬜
`bolha cache --clear`, `--stats` for cache introspection.

---

## Explicitly out of scope

- ❌ **Write operations** (post/edit/delete a listing, message a seller, favourite, change account
  data). Require authentication and explicit owner authorisation. See
  [`research/Authentication.md`](research/Authentication.md).
- ❌ **Bypassing anti-bot measures or CAPTCHAs.** If Bolha blocks us, document and stop.
- ❌ **Bulk harvesting / training data collection.** This tool serves one user, on their machine.

---

## Housekeeping

- [ ] Re-run the full suite (`npm run test:all`) after any change.
- [ ] Add a regression test alongside every bug fix (see `BUGS.md` for the format).
- [ ] Keep `research/` notes updated as behaviour is discovered.