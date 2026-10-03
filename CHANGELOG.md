# Changelog

All notable changes to this project are documented here.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and
this project uses [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

Nothing yet.

## [0.1.0] — 2026-10-03

First release. Read-only client for [bolha.com](https://www.bolha.com), Slovenia's
classifieds marketplace, as a library, a CLI and an MCP server.

### Added

**Core** — one `BolhaClient` powering both front-ends:

- `search` — text search with price, condition, sort and pagination
- `browseCategory` — category listing, with filter support
- `getListing` — full detail: description, all image renditions, seller,
  category path, Bolha's attribute table
- `getTopCategories`, `getCategory`, `getFilters`, `getSortOrders`
- `getSeller` — private sellers (`/uporabnik/`) and business stores (`/trgovina/`)
- `getCategoryFacets` — a category's facet sub-pages (60 vehicle makes under
  `/avto-oglasi`)
- `getLocations`, `getRegions`, `getTowns`, `resolveLocation` — Bolha's full
  locality vocabulary: 11 Slovenian statistical regions and 184 towns/settlements
- `getLocationCategories` — which categories support locality filtering
- `searchInLocation` — text search scoped to a region or town
- Region filtering in **every** category: an exact locality path where Bolha
  publishes one, a measured radius around the region centre everywhere else
- `doctor` — nine live checks that surface silent breakage

**CLI** — 14 commands with `--json`, `--help`, verbose mode and documented exit
codes (0 ok, 2 usage, 3 not found, 4 failure).

**MCP server** — 11 tools over stdio with strict input schemas and validated
structured output, on `@modelcontextprotocol/server@2.2.0` and zod 4.

### Notes

- Reads Bolha's server-rendered `window.__INITIAL_STATE__` payload rather than
  scraping HTML. No browser automation, no third-party HTTP dependency.
- Read-only by design: no posting, messaging, favouriting or account changes.
    Tested live throughout: 64 unit, 53 integration and 48 MCP checks.
- 20 bugs found and fixed during development, each documented in `BUGS.md` with
  symptom, cause, fix and evidence.