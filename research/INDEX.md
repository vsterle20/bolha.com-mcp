---
title: INDEX
tags: [bolha, research, index, moc]
status: complete
updated: 2026-10-03
---

# INDEX — Bolha.com research vault

> Every note here documents something that was **observed**, not assumed. The project reads
`window.__INITIAL_STATE__` from Bolha's server-rendered pages; almost every claim below is traceable
to a captured payload in `research/raw/`.

## What this project is

A read-only Bolha.com (Slovenian classifieds) **client library**, **CLI** and **MCP server**, so that
humans and AI assistants can use bolha.com without the web UI. One core library, two front-ends.

- Stack: TypeScript + Node ≥20, ESM, no runtime HTTP dependency (native `fetch`).
- Data source: `window.__INITIAL_STATE__` JSON, with JSON-LD then semantic HTML as fallbacks.
- Status: implemented and tested (unit + live integration + MCP). See [[Known Limitations]] for what
  is deliberately *not* solved.

## The five things worth knowing before reading anything else

1. **Bolha is server-rendered Vue and ships a complete JSON state object on every page.** We parse
   that, never the DOM. [[Architecture]]
2. **Store keys differ by page type, and one page type has no listings at all.** `/avto-moto` is a
   marketing landing page (`homeAutoMotoPage`) with zero `regularListings`. [[Categories]]
3. **Only `regularListings` and `promotedListings` are results.** A zero-hit search still returns
   HTTP 200 with six unrelated `latestListings`. [[Advertising]]
4. **Category-specific filters are discovered, not hardcoded.** `/avto-oglasi` alone advertises 31
   filters via `pageData.filtersLayout`. [[Filters]]
5. **There is no official Bolha API and no prior Bolha MCP server.** `api.bolha.com` 301-redirects to
   the homepage. [[EXISTING_PROJECTS]]

## Start here

> **Updated 2026-10-03.** Location filtering was originally documented here as unresolved. It is
> now solved and works in every category — see [[Locations]] and [[Known Limitations]].

## Start here

- [[../COMPLETION_REPORT|Completion report]] — every feature with PASS/FAIL/LIMITATION and the evidence
- [[../AGENTS|AGENTS.md]] — project contract, confirmed findings, decisions
- [[../BUGS|BUGS.md]] — every bug found, with cause, fix and live evidence

## Notes

### Foundations

| Note | What it covers |
|---|---|
| [[Architecture]] | Project layout, layer boundaries, the request→parse→normalise→return flow, cache, rate limiting, why no browser automation |
| [[EXISTING_PROJECTS]] | Landscape survey: prior-art scrapers, registry and API checks, official-API negative result |
| [[MCP_SDK_NOTES]] | The **current** MCP TypeScript SDK (`@modelcontextprotocol/server@2.2.0`), verified by running a real server |

### Data model

| Note | What it covers |
|---|---|
| [[Search]] | `/search/` URLs, parameters, pagination (page size 25), sort orders, `limit` walking, promoted placements |
| [[Categories]] | Flat slugs vs numeric ids, parent landing pages vs leaf grids, the category tree, sitemap inventory |
| [[Filters]] | The self-describing `fields` / `filtersLayout` / `fieldsMapper` / `urlParametersOrder` quad, real filter keys per category, dynamic `choices` |
| [[Locations]] | `geo[lat|lng|radius|locationIds|autoComplete]`, the radius ladder, and Bolha's full locality vocabulary: 11 regions + 184 towns, usable as category paths |
| [[Listings]] | Result-card and detail-page structure, price parsing, images, attributes, JSON-LD |
| [[Sellers]] | `/uporabnik/` vs `/trgovina/`, why a numeric owner id is useless, how to resolve a real profile URL |

### Operations

| Note | What it covers |
|---|---|
| [[Authentication]] | Login/register/post-listing surfaces, why write operations are out of scope, the ethics position |
| [[Advertising]] | Third-party ad/tracking origins, Bolha's own `dfp*BannerBox` zones, the decoy-listing trap |
| [[Errors and Edge Cases]] | The error taxonomy, breakage detection, and every trap that actually bit us (BUG-001…BUG-010) |
| [[Known Limitations]] | Honest list of what remains unsolved or unverified |

## Evidence

`research/raw/` holds the captured ground truth:

| File | Captured page |
|---|---|
| `home.initial-state.json` / `home.html` | `https://www.bolha.com/` → `main`, `homePage` |
| `search-iphone.initial-state.json` | `/search/?keywords=iphone` → `main`, `searchPage` |
| `search-empty.initial-state.json` | zero-hit search — the decoy trap, raw |
| `cat-komputer.initial-state.json` | `/racunalnistvo` → `browseListingsStore`, 32 subcategories |
| `cat-avto-oglasi.html` | `/avto-oglasi` — 31 vehicle filters |
| `cat-avto-moto.html` | `/avto-moto` → `homeAutoMotoPage`, no grid |
| `listing-detail.initial-state.json` | a listing page → `listingDetailStore` |
| `seller-profile.html`, `store.html` | seller/store pages — **no `__INITIAL_STATE__` at all** |
| `sitemap-index*.xml`, `sitemap-*.xml` | the full sitemap inventory |

## Related project documents (outside this vault)

- `AGENTS.md` — the master contract and plan (this vault's source of truth for confirmed findings)
- `BUGS.md` — bug log with live evidence, referenced throughout these notes
- `STATUS.md`, `TODO.md`, `README.md` — delivery status and user documentation

## Confidence legend

| Mark | Meaning |
|---|---|
| **CONFIRMED** | Verified against the live site or a captured payload in `research/raw/` |
| **PROBABLE** | Inferred from confirmed evidence, not directly observed |
| **UNCERTAIN** | Open. Do not build on it without re-verifying |