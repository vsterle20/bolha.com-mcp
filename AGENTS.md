# AGENTS.md — Bolha.com MCP + CLI Project

**This file is the contract for the whole project.** It records what we are building, what has been
confirmed about the live site, every decision made, and the exact work that remains. Keep it current.
Any future engineer or agent must be able to continue from this file alone.

Related knowledge base: [[research/INDEX]] (Obsidian vault, see `research/`).

---

## 1. Mission

Deliver a **fully working, tested** Bolha.com client library, CLI and MCP server so that humans and AI
agents can use bolha.com reliably without the web UI.

```
Bolha website
      ↓
Bolha core/client  (src/core)
      ↓
 ┌──────────────┐
 │              │
MCP (src/mcp)   CLI (src/cli)
```

One core library, two front-ends. Never two independent implementations.

---

## 2. Hard rules (from the project owner — non-negotiable)

1. **Never invent Bolha details.** Every URL, ID, parameter, filter key and field must come from
   something we actually observed. Mark anything unverified as UNCERTAIN.
2. **The website is correct; our assumptions are wrong.** When behaviour differs from expectation,
   fix the code, not the expectation.
3. **Local git from day one**, meaningful commits at stable milestones. No `git reset --hard`,
   no `git clean -fd`.
4. **Never bypass auth, CAPTCHA or security checks.** No hardcoded credentials. No secrets or
   cookies in git. Session state lives in `.bolha/` which is gitignored.
5. **Read-only first.** Do not automate sending messages, publishing, deleting or account changes
   during testing without explicit authorisation.
6. **Do not hammer Bolha.** Concurrency limits, pacing, retries, timeouts, caching.
7. **Detect breakage loudly.** A parser that expects results and finds zero must raise a real error,
   never silently return `[]`.
8. **Don't confuse "works once" with "works."** Multi-query, multi-category, Unicode, empty results,
   pagination, bad input, removed listings — all must be tested.
9. **Preserve discoveries in the repo**, not in chat or terminal history.
10. **Documentation must be honest.** Only claim what was actually executed and verified.

---

## 3. Confirmed research findings (verified against the live site, 2026-10-02)

All verified by fetching the real site. Full detail in `research/`.

### 3.1 Rendering model — the single most important finding

Bolha is **server-side rendered Vue**. Every page embeds a complete JSON payload:

```html
<script>window.__INITIAL_STATE__={"main":{...},"searchPage":{...}}</script>
```

This payload contains listings, counts, filter definitions, sort options, breadcrumbs and the
category tree **as structured data**. We parse it instead of scraping HTML. This is far more stable
than CSS selectors and is the foundation of the whole design.

Store keys observed:

| Page | `__INITIAL_STATE__` top-level key |
|---|---|
| `/search/?keywords=…` | `searchPage` |
| `/<category>` (browse) | `browseListingsStore` |
| `/<category>/<slug>-oglas-<id>` | `listingDetailStore` |
| `/` (home) | `homePage` |

**Fallback:** if `__INITIAL_STATE__` is missing, fall back to JSON-LD (`structuredData` /
`<script type="application/ld+json">`) and then to semantic-HTML parsing. HTML alone is never the
primary path.

### 3.2 URLs

| Purpose | Pattern | Confirmed |
|---|---|---|
| Search | `/search/?keywords=<q>&page=<n>&sort=<s>` | yes |
| Category browse | `/<category-slug>` | yes |
| Listing | `/<category-slug>/<title-slug>-oglas-<numericId>` | yes |
| Private seller | `/uporabnik/<username-slug>/` | yes |
| Business store | `/trgovina/<store-slug>` | yes |
| Tag page | `/<category-slug>/<tag-slug>/` | yes |
| Site map | `/zemljevid-strani/` | yes |
| Login / register | `/prijava/`, `/registracija/` | yes |
| Post a listing | `/objava-oglasa` | yes |

Category slugs are **flat** (all depth 1). Hierarchy is *not* in the URL — it comes from
`pageData.categories` / breadcrumbs, with numeric `categoryId`s (e.g. `racunalnistvo` → `3`,
`avto-oglasi` → `13688`).

### 3.3 Search & filters

- Sort values: `distance`, `relevance`, `old`, `new`, `expensive`, `cheap` (Slovenian labels).
- `page` is 1-based; page size **25**; `listingsCount` + `totalPageCount` are provided.
- Filters are **self-describing**: `pageData.fields` (current state) + `pageData.filtersLayout`
  (definitions) + `pageData.fieldsMapper` (state → URL param mapping) + `pageData.urlParametersOrder`.
- Known URL parameter keys:
  `keywords`, `categoryId`, `price[min]`, `price[max]`, `condition[new]`, `condition[used]`,
  `condition[defective]`, `geo[lat]`, `geo[lng]`, `geo[radius]`, `geo[locationIds]`,
  `geo[autoComplete]`, `adsWithImages`, `dontMatchAdDescription`, `isOnlinePaymentEnabled`,
  `webshopProductLink`, `sort`, `page`, `adaptedCategoryId`, `showAllCategories`,
  `forceOriginalSearchTerm`.
- Category-specific filters exist and differ per category (e.g. vehicles add `mileage[min|max]`,
  `yearManufactured[min|max]`, `motorPower[min|max]`, `motorSize[min|max]`, `fuelConsumption[min|max]`,
  `co2Emission[min|max]`, `transmissionTypeId[610..613]`, `fuelTypeId`, `bodyTypeId`, `driveTypeId`,
  `doorCountId`, `seatCountId`, `colorId`, `vehicleIds_level_0/1`, `onlyFullPrice`).
  These must be supported generically, not hardcoded per category.
- Filter `choices` are often **proxy references** (e.g. `proxy@categoryChoices`,
  `proxy@locationsChoices`) rather than inline values — dynamic choice lists resolve client-side.
  This is a known open item (see §7).

### 3.4 Listing result cards

From `regularListings[]` / `promotedListings[]`: `id`, `title`, `url`, `image`, `priceFormatted`,
`priceMin/MaxFormatted`, `isPriceOnRequest`, `hidePrice`, `categorySlug`, `titleSlug`, `createdAt`
(+ `createdAtFormatted`), `deadlineAt`, `location`, `condition`, `isPromoted`, `isSaved`,
`isCompareAvailable`, `isNewCar`, `isOnlinePaymentEnabled`, `hasMap`, `hasVideo`, `highlights[]`,
`abstracts[]`, `owner{}` (with `isStore`, `isResidentialSeller`, `averageRatingAsSeller`,
`numberOfReviewsAsSeller`, `isPhoneVerified`, `address{}`, `profileUrl`).

Promoted vs. regular listings are **separate arrays** — marketplace ads, not display ads.

### 3.5 Listing detail

`listingDetailStore.pageData` provides `listing{}`, `boxes{}` (summaryBox, basicDetailsBox,
detailDescriptionBox, mapBox, ownerDetailsBox, systemDetailsBox, relatedListingsBox,
recommendedListingsBox, …), `media.photos[]` (`thumbnailUrl` / `previewUrl` / `fullUrl`, width,
height), `media.groundPlans[]`, `media.videos[]`, `media3d[]`, `breadcrumbs[]`, `bannerZones[]`,
and `structuredData` with schema.org `Product` + `BreadcrumbList` JSON-LD.

Image URL sizes are path-based: `image-80x60`, `image-200x150`, `image-360x360c`, `image-w920x690`,
`image-xlsize`, `image-big`. Originals are available via `media.photos[].fullUrl`.

### 3.6 Sellers vs. stores

Two distinct namespaces: **private sellers** `/uporabnik/<slug>/` (~37 049 in sitemap) and
**business stores** `/trgovina/<slug>` (773 in sitemap). A listing's `owner.isStore` /
`owner.isResidentialSeller` distinguishes them. Store/seller pages did **not** expose
`__INITIAL_STATE__` in our capture — they need HTML/JSON-LD parsing or a discovered endpoint.

### 3.7 Discovery surfaces

`https://www.bolha.com/robots.txt` and `https://www.bolha.com/sitemap-index.xml` are public and
rich. Sitemaps: ads (26 shards), categories (2 788), sellers (37 049), stores (773), tags (9 689),
title pages.

### 3.8 Advertising & noise

Third-party display/analytics scripts confirmed present and must never be parsed as listings:
`micro.rubiconproject.com` (Prebid), `pagead2.googlesyndication.com` (GPT), `tag.aticdn.net`
(Piano), `script.dotmetrics.net`, Hotjar, Defractal, Didomi/`sdk.privacy-center.org`, Shieldsquare,
freshatl, `cdn.defractal.com`.

Bolha also serves its own **banner zones** (`pageData.bannerZones[]`, `listingBannerData`) and
`dfp*BannerBox` entries in `boxesOrder`. These are advertising containers. Rule: only
`regularListings` / `promotedListings` / `latestListings` / `superVauListings` are marketplace
listings. Never scrape banner zones, and block third-party ad/tracking origins during automated
browsing.

### 3.9 robots.txt — read this carefully

Bolha serves a `robots.txt` with **39 separate user-agent groups**. The exact rules matter,
because a first reading gets them wrong. Re-verified directly from
`https://www.bolha.com/robots.txt` on 2026-10-02:

| Path | `User-agent: *` (everyone) | AI groups |
|---|---|---|
| `/search`, `/hitro-iskanje`, `/brza-pretraga` | **Disallowed** | allowed for some ad/search bots, disallowed for others |
| `/uporabnik/`, `/korisnik/` | **not listed** | disallowed for GPTBot-style training crawlers |
| `/*-oglas-` (listing pages) | **not listed** | disallowed for GPTBot-style training crawlers |
| `/prijava`, `/registracija/`, `/objava-oglasa` | not listed | disallowed for the AI groups |
| `/papi/`, `/oau`, `/ccap`, `/util_scripts`, `/static/js/v` | Disallowed | Disallowed |

Two corrections to earlier notes in this file, which overstated the AI-specific scope:

1. **`/search` is disallowed for `User-agent: *`** — i.e. for every crawler, not only AI ones.
2. **`/uporabnik/` and `/*-oglas-` are NOT in the `*` group.** They appear only in the
   GPTBot/ClaudeBot/CCBot-style training-crawler group.

**What this means for us.** This tool is a *user-operated* client: it runs on the user's machine,
on their behalf, at human pace, and returns results to that user's own terminal or agent session.
It does not train models, does not crawl systematically, does not re-publish content, and does not
attempt to defeat a block or CAPTCHA — if Bolha serves a challenge the client reports it and stops.

Even so, the honest engineering response to `/search` being disallowed for `*` is to prefer the
routes that are not:

- prefer **category browsing** (`/<category-slug>`) over `/search` whenever equivalent — the client
  exposes both, and category URLs are not disallowed;
- support the **public sitemaps** (`/sitemap-index.xml`, categories/sellers/stores/tags) as the
  discovery surface;
- send a descriptive, honest `User-Agent` (overridable via `BOLHA_USER_AGENT`) so Bolha can
  identify and contact the operator;
- keep concurrency low, pace requests, and cache aggressively;
- document this position in the README rather than hiding it.

If a future version wanted to lean further toward the allowed surface, the natural next step is a
`research/categories.json` built from the sitemap, so category discovery never needs `/search`.

---

## 4. Technical decisions

| Decision | Choice | Why |
|---|---|---|
| Language | TypeScript + Node ≥20 | fits both CLI and MCP; user preference |
| Data source | `__INITIAL_STATE__` JSON | structured, stable, complete |
| Fallback | JSON-LD → semantic HTML | resilience if the payload changes |
| Browser automation | **not** used for public data | unnecessary; HTTP + parsing is faster and lighter |
| HTTP client | native `fetch` (undici) | no extra runtime dep |
| HTML parsing | **none** | the `__INITIAL_STATE__` payload made it unnecessary; `cheerio` was dropped as unused |
| Validation | `zod@^4` (imported as `zod/v4`) | shared by core + MCP schemas |
| MCP SDK | `@modelcontextprotocol/server@2.4.0` (Node ≥20) | patched 2.x release; historical research in [[MCP_SDK_NOTES]] |

> **Correction (2026-10-03).** An earlier version of this table named
> `@modelcontextprotocol/sdk@1.31.0` and `cheerio`. Both were wrong at the time this
> row was first written: the SDK had been superseded by the split v2 packages
> (BUG-005), and `cheerio` was never used by the final implementation.
| Build | `tsc` → `dist/` | simple, no bundler |
| Tests | `node:test` | zero extra deps |
| Module system | ESM (`"type": "module"`, `Node16`) | current Node default |

Rejected: Playwright-for-everything (heavy, fragile, unnecessary for public reads — reconsider only
if a feature genuinely needs a browser); raw HTML scraping as primary (fragile); a second scraping
implementation for the MCP (forbidden duplication).

---

## 5. Repository layout

```
bolha/
├── AGENTS.md              ← this file
├── STATUS.md              ← what works / what is tested / blockers / next
├── TODO.md                ← remaining work
├── BUGS.md                ← bug log with status
├── README.md              ← user-facing documentation
├── package.json / tsconfig.json / .gitignore
├── research/              ← Obsidian knowledge base
│   ├── INDEX.md, MCP_SDK_NOTES.md, EXISTING_PROJECTS.md,
│   ├── Network API.md, Search.md, Categories.md, Filters.md, Locations.md,
│   ├── Listings.md, Sellers.md, Authentication.md, Pagination.md,
│   ├── Advertising.md, Architecture.md, Known Limitations.md, Errors and Edge Cases.md
│   ├── categories.json    ← machine-readable category tree
│   └── raw/               ← captured HTML/JSON evidence (html/gz gitignored)
├── src/
│   ├── types/             ← shared public types
│   ├── parsing/           ← __INITIAL_STATE__ extraction + normalisers
│   ├── core/              ← BolhaClient: search, listing, categories, filters, locations, seller
│   ├── cli/               ← bolha CLI
│   └── mcp/               ← MCP stdio server
└── tests/
    ├── fixtures/          ← sanitised fixtures (no cookies/tokens)
    ├── unit/              ← parsing, URL building, filter mapping
    └── integration/       ← live, read-only, discovery-based
```

---

## 6. Work plan and status

**Publication preparation, 2026-10-03:** BUG-021 (pagination filter loss) and BUG-022 (CI schedule placement) are fixed. BUG-023 is resolved by a separate clean-history snapshot at `tmp/publication-ready`; the original history remains local and must not be pushed. Metadata targets the authenticated account `vsterle20/bolha.com-mcp`. See PREPARE.md; nothing was pushed.

All phases complete. Verified live against bolha.com on 2026-10-02.

| Phase | Status |
|---|---|
| 0 — Setup | Done |
| 1 — Research | Done (14 notes, ~190 KB, in `research/`) |
| 2 — Design | Done (recorded in §4) |
| 3 — Core library | Done, live-tested |
| 4 — CLI | Done, all commands exercised |
| 5 — MCP server | Done, all 11 tools called live |
| 6 — Tests | Done: 67 unit + 53 integration + 48 MCP |
| 7 — Hardening & docs | Done: README, STATUS, TODO, BUGS |

### Final test results

| Suite | Result |
|---|---|
| `npm test` (unit, offline fixtures) | **67/67 pass** |
| `npm run test:integration` (live) | **53/53 pass** |
| `npm run test:mcp` (live, real MCP client) | **48/48 pass** |
| `bolha doctor` | **9/9 checks pass** |
| Clean-room: fresh clone → install → build → test | **all pass** |

### Commits (chronological)

```
research: map Bolha structure, discover __INITIAL_STATE__ payload, scaffold core client
fix: correct search query mapping, listing attributes and top-level categories
feat: add CLI, and fix parent-category and decoy-listing bugs
feat: add MCP server exposing six Bolha tools over stdio
test: add unit and live integration suites; fix price filter and category bugs
hardening: bound page numbers and reject empty queries; add README and status docs
fix: correct npm test scripts to match .mjs test files
fix: remove the misleading GeoFilter.address field
docs: complete the research knowledge base and drop the unused dependency
research: document the location-hierarchy endpoint and prove it unreachable over HTTP
fix: validate cached pages so a corrupt entry cannot fake a result
test: cover network failure handling, retries and cancellation
fix: report landing pages clearly from getCategory, not as a parse error
feat: expose category facets, a working substitute for unreachable filter endpoints
feat: location filtering via Bolha's published locality paths
fix: cache the location catalogue as JSON-safe pairs
fix: sanitise committed research captures that leaked seller identity
fix: remove the misleading GeoFilter.address field
docs: complete the research knowledge base and drop the unused dependency
```

### Bugs found and fixed (20 bugs and 15 research notes, all in BUGS.md)

The four most instructive, because each produced a **wrong answer rather than an error**:

- **BUG-001** search dropped the query (public `query` vs Bolha's `keywords`) → unfiltered search, 0 results.
- **BUG-006** top-level categories are landing pages with no listing grid → misleading SITE_CHANGED.
- **BUG-007** empty searches still ship 6 decoy ads → only `regularListings`/`promotedListings` count.
- **BUG-009** price filters silently dropped (`maxPrice` vs `priceMax`) → unfiltered results.

Also BUG-002 (empty attributes), BUG-003 (2 of 4 categories), BUG-004 (stale cache masked a fix),
BUG-005 (wrong MCP SDK generation), BUG-008 (trailing slash), BUG-010 (nested category array),
BUG-011 (unbounded page / empty query), BUG-012 (npm scripts pointed at .js, not .mjs).

## 7. Known gaps and limitations (carried into TODO.md)

1. **~~Location hierarchy cannot be enumerated.~~ SOLVED, and extended to every category.**
   Bolha publishes the vocabulary as crawlable category paths in
   `/sitemap-categories-aux-re-01.xml.gz` — 238 slugs: 11 Slovenian statistical regions
   (derived by measurement, see BUGS.md BUG-017) plus 184 towns/settlements. Those paths are exact
   for the 15 real-estate categories. For every other category `browseCategory(slug, { region })`
   falls back to a radius around the region's **measured centre** (sampled from real listing
   coordinates, `src/core/regions.ts`), which Bolha applies server-side everywhere. Explicit
   coordinates always win over the centroid (BUG-020).
2. **Some filter value lists are unresolved, mitigated by facets.** Filters fed by
   `proxy@…Choices` report `hasDynamicChoices: true` with no `choices`. `getCategoryFacets()`
   returns the facet sub-pages Bolha links from a category (60 makes under `/avto-oglasi`, each
   browsable), which covers vehicle search. Facets exist only where Bolha renders them.
3. **Seller ratings are mostly null.** Bolha withholds them from anonymous clients; never
   fabricated.
4. **Seller profiles cost one extra request.** Cards carry a numeric owner id and
   `/uporabnik/<id>` 404s, so the real URL comes from a listing detail page.
5. **Seller/store pages expose no `__INITIAL_STATE__`**, so they are parsed from HTML — the least
   robust part of the client.
6. **Write operations are not implemented** (favourite, message, publish, account changes); they
   require authentication and explicit owner authorisation.

## 8. Conventions

- TypeScript strict mode, no `any` in public API.
- Every core method returns typed structured objects, never raw HTML.
- Prices: return both numeric `amount` and `currency`, plus the site's `priceFormatted`, because
  Bolha uses non-numeric prices like "Cena po dogovoru" (price on request).
- All public methods accept an `AbortSignal` / timeout.
- Errors extend `BolhaError` with a stable `code`.
- Comments explain *why*, not *what*.
- Commit messages follow the prefixes already used in git history
  (`research:`, `feat:`, `test:`, `fix:`, `hardening:`, `docs:`).
