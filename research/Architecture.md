---
title: Architecture
tags: [bolha, architecture, design, code]
status: complete
updated: 2026-10-02
---

# Architecture

> How the Bolha client is built, and why each decision was made. Every rationale traces back to
[[AGENTS]] §4 or to a bug in [[BUGS]].

Related: [[INDEX]] · [[Search]] · [[Listings]] · [[Errors and Edge Cases]] · [[MCP_SDK_NOTES]]

---

## 1. The core idea: one library, two front-ends

There is exactly **one** implementation of Bolha's behaviour. The CLI and the MCP server are thin
adapters over it. This was a hard rule from the project owner: never two independent
implementations.

```mermaid
flowchart TD
  Site["bolha.com<br/>(server-rendered Vue)"]
  Core["src/core<br/>BolhaClient"]
  Cli["src/cli<br/>`bolha` command"]
  Mcp["src/mcp<br/>stdio MCP server"]

  Site -->|"HTTP + window.__INITIAL_STATE__"| Core
  Cli --> Core
  Mcp --> Core

  subgraph parsing["src/parsing"]
    State["state.ts<br/>balanced-JSON extractor"]
    Norm["normalise.ts<br/>payload -> typed objects"]
  end
  Core --> parsing
```

**Why:** BUG-009 (price filters silently dropped) and BUG-001 (query string silently dropped) were
both bugs where the *public option name* and the *internal URL-builder name* diverged. With one
shared implementation and explicit mapping at the boundary, that class of bug has a single place to
live and a single place to be tested.

---

## 2. Repository layout

```
bolha/
├── AGENTS.md                  master contract + confirmed findings
├── BUGS.md                    bug log with live evidence
├── STATUS.md / TODO.md        delivery status
├── README.md                  user documentation
├── research/                  this Obsidian vault
│   ├── INDEX.md … Known Limitations.md
│   ├── EXISTING_PROJECTS.md   landscape survey
│   ├── MCP_SDK_NOTES.md       current SDK reference
│   └── raw/                   captured HTML + state payloads (evidence)
├── src/
│   ├── types/index.ts         public types (no `any`)
│   ├── parsing/state.ts       __INITIAL_STATE__ extraction + JSON-LD + entities
│   ├── parsing/normalise.ts   payload -> ListingPage / ListingDetail / Category …
│   ├── core/http.ts           fetch, timeout, retry, pacing, block detection
│   ├── core/url.ts            canonical query building
│   ├── core/cache.ts          TTL + file cache, schema-versioned
│   ├── core/errors.ts         BolhaError hierarchy
│   ├── core/client.ts         BolhaClient — the public API
│   ├── cli/                   search, browse, listing, categories, category,
│   │                          filters, sort, seller, doctor
│   └── mcp/server.ts          six tools over stdio
└── tests/
    ├── fixtures/              sanitised payloads (no cookies, no tokens)
    ├── unit/                  parsing + URL building
    ├── integration/           live, read-only, discovery-based
    └── mcp/                   live MCP over stdio
```

---

## 3. The request flow

This is the single most important diagram in the project.

```mermaid
flowchart TD
  Caller["CLI or MCP tool call"]
  Client["BolhaClient.search() /<br/>browseCategory() / getListing() …"]
  Url["url.ts<br/>searchUrl() / categoryUrl()<br/>canonical parameter order"]
  Cache{"BolhaCache<br/>memory -> disk"}
  Http["HttpClient<br/>pace, timeout, retry, UA"]
  Site["bolha.com"]
  Extract["state.ts<br/>findJsonObjectEnd + JSON.parse"]
  Pick{"pickListingStore()<br/>which store has a grid?"}
  Norm["normalise.ts<br/>toListingPage / toListingDetail"]
  Guard["assertNotSilentlyEmpty()<br/>reported>0 but parsed==0 -> error"]
  Out["typed result"]

  Caller --> Client --> Url --> Cache
  Cache -->|miss| Http --> Site
  Cache -->|hit| Out
  Site --> Extract --> Pick
  Pick -->|grid store found| Norm --> Guard --> Out
  Pick -->|none, has categories| Parent["BolhaParentCategoryError<br/>(landing page)"]
  Pick -->|none, empty marker| Empty["ListingPage isEmpty=true"]
  Pick -->|none, neither| Changed["BolhaSiteChangedError"]
```

Three things in that diagram were added *because of a bug*:

- `pickListingStore()` **discovers** the store instead of assuming it → **BUG-006**
  (parent category landing pages have no grid).
- `toListingPage()` reads **only** `regularListings` + `promotedListings` → **BUG-007**
  (decoy arrays are populated on zero-hit searches).
- `assertNotSilentlyEmpty()` raises instead of returning `[]` → project hard rule #7.

---

## 4. Why `__INITIAL_STATE__` and not the DOM

**CONFIRMED.** Every Bolha page embeds a complete application state object:

```html
<script>window.__INITIAL_STATE__={"main":{...},"searchPage":{...}}</script>
```

It contains listings, counts, breadcrumbs, the filter layout, the sort layout, the field→URL mapper,
the category tree and (on listing pages) a schema.org `Product` graph. Parsing structured data rather
than CSS selectors is far more stable across redesigns.

`state.ts` does **not** use a regex. A naive

```ts
html.match(/__INITIAL_STATE__=(\{.*\})/)
```

breaks on the first `}` that occurs inside a string value. `findJsonObjectEnd()` walks the source
with a brace counter that tracks string state and backslash escapes:

```ts
if (ch === '"' || ch === "'") { inString = true; quote = ch; continue; }
if (ch === '{') depth += 1;
else if (ch === '}') { depth -= 1; if (depth === 0) return i + 1; }
```

Four unit tests cover exactly this: braces inside strings, escaped quotes, nested objects/arrays,
unterminated input.

**Fallback chain** — `__INITIAL_STATE__` → JSON-LD (`extractJsonLd`) → semantic HTML. HTML is never
the primary path. See [[Errors and Edge Cases]] for what happens when the chain runs out (it does,
on seller pages).

---

## 5. Layer boundaries and why they are strict

| Layer | Knows about | Must not know about |
|---|---|---|
| `core/http.ts` | URLs, timeouts, retries, status codes | Bolha's data model |
| `core/url.ts` | Bolha's query-parameter grammar | The DOM, caching, transport |
| `parsing/state.ts` | the HTML envelope | what the data means |
| `parsing/normalise.ts` | Bolha's data model | transport, caching |
| `core/client.ts` | orchestration, limits, breakage detection | the DOM |
| `cli/`, `mcp/` | formatting, presentation | how a URL is built |

**Result:** `HttpClient` knows nothing about Bolha's data model, so it cannot accidentally grow
Bolha-specific assumptions. This is also why `BolhaClient.getSeller()` can parse seller pages from
raw HTML without `HttpClient` changing — see [[Sellers]].

---

## 6. Politeness and load control (see also [[Authentication]])

| Control | Value | Where |
|---|---|---|
| User-Agent | `bolha-cli/0.1 (+https://github.com/bolha-client; user-operated Bolha.com client)` | `http.ts` |
| `Accept-Language` | `sl-SI,sl;q=0.9,en-US;q=0.8,en;q=0.7` | `http.ts` |
| Max in-flight requests | 3 (FIFO semaphore) | `http.ts` |
| Minimum gap between requests | 350 ms | `http.ts` |
| Per-request timeout | 20 000 ms | `http.ts` |
| Retries | 3 attempts, exponential backoff 400 ms → 5 000 ms ± 150 ms jitter | `http.ts` |
| Retryable statuses | 408, 425, 429, 500, 502, 503, 504 | `http.ts` |

A block or CAPTCHA is **surfaced, never evaded**: `looksBlocked()` scans the first 8 KB of an
otherwise-200 response for challenge markers and raises `BolhaBlockedError`.

### Safety caps on the client's own surface

`LIMITS` in `client.ts` bounds what a caller (especially an AI agent) can ask for in one call:

```ts
maxListings: 500,      // hard cap; above this we throw, not clamp
maxPages: 20,          // pages walked by limit-based pagination
maxPage: 100,          // highest directly requestable page number
maxCategoryNodes: 5000,
```

---

## 7. Caching

Two layers, both in `core/cache.ts`.

| Layer | Purpose |
|---|---|
| In-memory `Map` | always on, per process |
| File cache under `~/.bolha/cache` | survives CLI invocations and MCP restarts |

TTL by data kind:

| Kind | TTL | Rationale |
|---|---|---|
| `categories` | 6 hours | top-level tree is stable |
| `sitemap` | 24 hours | changes on the order of days |
| `filters` | 6 hours | filter layout changes rarely |
| `listing` | 5 minutes | volatile |
| `search`, `browse` | 60 seconds | volatile, deliberately short |

**`CACHE_SCHEMA_VERSION` exists because of BUG-004.** A parser fix appeared not to work because a
6-hour-old cache entry, written by the *pre-fix* normaliser, was still valid. Every entry records the
version that wrote it; entries from any other version are ignored. Bumping the constant invalidates
everything. Disk writes go through a temp file + atomic rename so a crash cannot leave a
half-parsed entry.

---

## 8. Error model

Full detail in [[Errors and Edge Cases]]. Design rules:

- One base class `BolhaError` with a **stable string `code`** — the CLI maps codes to exit codes and
  MCP callers branch on them, so messages are free to change but codes are not.
- `BolhaError.toJSON()` gives `--json` a stable error shape:
  `{ "error": { "code", "message", "details" } }`.
- `details` carries machine-readable context (`url`, `status`, `reportedCount`, `parsedCount`) so a
  failure is diagnosable without re-running anything.

CLI exit-code mapping (`src/cli/index.ts`):

| Error code | Exit code |
|---|---|
| `INVALID_ARGUMENT`, `LIMIT_EXCEEDED` | usage |
| `NOT_FOUND`, `REMOVED`, `PARENT_CATEGORY` | not found |
| everything else | failure |

---

## 9. Front-ends

### CLI (`src/cli/`)

Commands: `search`, `browse`, `listing`, `categories`, `category`, `filters`, `sort`, `seller`,
`doctor`, `help`, `version`. Global flags include `--json`, `--verbose`, `--limit`, `--page`.

`--json` emits JSON to **stdout only**, so `bolha search ... --json | jq` always works; all human
logging goes to stderr.

`bolha doctor` exists specifically because scrapers fail *silently*. It runs nine live read-only
checks and prints PASS/WARN/FAIL for each:

1. Site reachable and homepage parses
2. Search works (ASCII query)
3. Search works (Slovenian diacritics, e.g. `češnjevo drevo`)
4. Empty results handled cleanly (nonsense query must yield `isEmpty`, not an error)
5. Category browsing works
6. Category tree and filters parse
7. Listing detail parses (**discovered live**, never a hardcoded id)
8. Nonexistent listing reports `NOT_FOUND`
9. Sorting works

### MCP (`src/mcp/server.ts`)

Six tools:

| Tool | Purpose |
|---|---|
| `bolha_search` | compact listing summaries for a query |
| `bolha_get_categories` | top-level categories → valid slugs |
| `bolha_get_category` | one category: subcategories, filters, sort orders, breadcrumbs |
| `bolha_browse_category` | newest/cheapest listings in one category |
| `bolha_get_listing` | full detail: description, price, photos, seller, JSON-LD |
| `bolha_get_seller` | private seller or business store profile + their listings |

Implementation details and the API corrections behind them are in [[MCP_SDK_NOTES]]. The important
architectural points here:

- Input schemas are `z.strictObject`, so a mistyped argument is **rejected**, not ignored. (After
  BUG-009, silently-ignored arguments are unacceptable.)
- Every tool declares an `outputSchema`; the SDK validates `structuredContent` before it leaves the
  process.
- Search results are deliberately compact so an agent does not pull every description into context.

---

## 10. Testing strategy

| Suite | Scope |
|---|---|
| `tests/unit/` | `findJsonObjectEnd`, `extractInitialState`, `parseLocaleNumber`, `toPrice`, `toListingPage` decoy trap, `toCategory` string ids, `toAttributes`, `toFilterDefinitions`, `toSortOptions`, `toListingDetail`, plus the whole `url.ts` surface |
| `tests/integration/` | **live, read-only, discovery-based** — 22 tests that find a listing via search and then open it, rather than hardcoding an id that will expire |
| `tests/mcp/` | the real server driven over stdio |

Fixtures in `tests/fixtures/` are sanitised payloads. **No cookies, no tokens, no session state**
(`.bolha/` is gitignored).

Discovery-based testing matters here: Bolha ids expire, listings get removed, and a test that pins
`#16445305` fails for reasons unrelated to the client.

---

## 11. What is deliberately absent

| Rejected | Why |
|---|---|
| Playwright / headless browser for public data | Bolha is SSR; the state payload is complete. A browser is heavier and more fragile for no gain. |
| Raw HTML scraping as the primary path | brittle; the JSON payload is strictly better |
| A second scraping implementation for MCP | forbidden duplication |
| Any write operation (favourites, messaging, publishing) | requires auth; out of scope until authorised. See [[Authentication]] |
| Bundler | `tsc` → `dist/` is sufficient |
| Test framework dependency | `node:test` covers everything we need |

See [[Known Limitations]] for what is *missing* rather than rejected.