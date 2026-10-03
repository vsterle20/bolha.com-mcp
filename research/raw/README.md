---
title: Raw research captures
status: sanitised
updated: 2026-10-02
---

# Raw research captures

Server-rendered payloads captured from bolha.com while reverse-engineering its behaviour.
These are the evidence behind [[Network API]], [[Search]], [[Categories]], [[Filters]] and
[[Listings]], and they are what the unit-test fixtures were derived from.

## They are sanitised

Seller identity and precise location are **removed**. Everything else — store names, filter
layouts, category trees, field names, types, counts — is exactly as captured, because that is
the part the documentation relies on.

| Field | Stored as |
|---|---|
| numeric owner ids | `REDACTED-ID` |
| `profileUrl` / `profileName` / `userName` | `REDACTED` |
| `latitude` / `longitude` | `46.0` / `14.0` (rounded) |

The reasoning: a profile URL plus a ~1 m coordinate for the same listing identifies both the
person and the spot, which is personal data even though both are technically reachable on the
public site. See NOTE-016 in `BUGS.md`.

If you need the original values, re-fetch the page — the client does this on every call anyway.

## Publication audit warning — 2026-10-03

The files below are now untracked and ignored, with their local copies preserved. Earlier commits in the original repository still contain them. BUG-023 is resolved for the separate clean-history publication copy at `tmp/publication-ready`; **do not push the original repository history**. No original history was rewritten.

## Excluded from the publication copy

Deliberately excluded from the repository, because the client does not need them and they
carry data we have no need to redistribute:

| File | Why it is excluded |
|---|---|
| `app.js` | Bolha's own bundled JavaScript. Third-party code, and we do not redistribute it. The findings it yielded are documented in [[Architecture]]. |
| `sitemap-tags-01.xml` | 843 KB of tag pages, referenced by nothing. |
| `sitemap-sellers-01.xml` | 2.7 MB listing 37,049 public usernames. Only the count is cited in [[Sellers]]; the raw list is not needed, and republishing it serves nobody. |
| `sitemap-categories-01.xml`, `sitemap-stores-01.xml` | Bulk URL lists; the counts are cited, the lists are not. |

Everything left in this directory is small, load-bearing evidence for a documented claim.

## Files

- `*.initial-state.json` — the parsed `window.__INITIAL_STATE__` payloads
- `*.html` — raw HTML captures (gitignored; kept locally only)
- `sitemap-*.xml(.gz)` — decoded sitemap shards, including the locality vocabulary
- `chunk-*.js` — SPA bundles used to locate Bolha's internal endpoints (gitignored)

Related: [[INDEX]] · [[Known Limitations]] · [[Architecture]]
