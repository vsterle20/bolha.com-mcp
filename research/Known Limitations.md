---
title: Known Limitations
tags: [bolha, limitations, open-questions, honest]
status: current
updated: 2026-10-03
---

# Known Limitations

> An honest list of what this client does **not** do, does not do reliably, or has not verified.
> If something is not listed here and it is broken, that is a bug — see `BUGS.md`.
> Related: [[INDEX]] · [[Locations]] · [[Sellers]] · [[Authentication]]

---

## Current search caveat

Live browser checks on 2026-12-07 showed that [`keywords=laptop&categoryId=9605`](https://www.bolha.com/search/?keywords=laptop&categoryId=9605) returns **0** results even though its category facet reports matching child categories, including HP/Compaq (19) and other laptops (32). The [parent category browse page](https://www.bolha.com/prenosni-racunalniki-in-oprema) showed 2,700 listings without a text filter. Following the site's HP/Compaq search link, [`keywords=laptop&categoryId=9616&adaptedCategoryId=9616`](https://www.bolha.com/search/?keywords=laptop&categoryId=9616&adaptedCategoryId=9616), returned 19 results; omitting `adaptedCategoryId` also returned 19, while adding `adaptedCategoryId=9605` to the parent search still returned 0. Counts change over time.

This confirms the discrepancy on Bolha itself, not its cause or a general rule for parent categories. The client preserves both text and category ID; it does not silently remove either or pretend that zero proves no descendant matches. Browse the parent separately (not a text-filtered substitute), or search specific child categories and inspect results. Searching children individually is not verified to provide complete or deduplicated parent results. Adding `keywords=laptop` to the parent browse URL showed the same 2,700 listings, so it is not a verified text-search workaround.

## 1. Partly resolved

> **Corrected 2026-10-03.** This note originally said a caller *cannot* filter by region or
> municipality. That is no longer true. The internal numeric ids remain unknown, but Bolha
> publishes the same vocabulary as crawlable category paths, and the client uses them. See
> BUGS.md NOTE-010, NOTE-012 and NOTE-015.

### 1.1 Location filtering — **SOLVED**, with one honest caveat

**What is still unknown:** the internal numeric ids that `geo[locationIds]` expects. Those are
served only by `/papi/pages/browseListings/locationsHierarchy`, which is **not routed** on any
reachable Bolha host, and the server-rendered `geo[locationIds]` select contains **zero** options.
Verified, not assumed — BUGS.md NOTE-010.

**Why it does not matter any more:** Bolha publishes the same vocabulary as ordinary category
paths, listed in the public sitemap `/sitemap-categories-aux-re-01.xml.gz`:

| | |
|---|---|
| Distinct slugs | **238** |
| Slovenian statistical regions | **11** (derived by measurement — BUGS.md BUG-017) |
| Towns and settlements | 184 |

```
/prodaja-hise/koroska    ->  12 listings, exact
/prodaja-hise/maribor    ->  97 listings, exact
```

``getLocations()` reads those paths, and `browseCategory(slug, { region })` applies them for the
**15 real-estate categories** that Bolha publishes them for.

**The one caveat:** for every other category — vehicles, computers, phones — Bolha publishes no
locality path, so `{ region }` falls back to a **radius around the region's measured centre** (the
centroid of real listing coordinates sampled inside it). That works everywhere, but a circle is not
an administrative boundary: a Gorenjska circle can reach into the Ljubljana basin. Explicit
`--lat/--lng` always take precedence over the centroid (BUGS.md BUG-020).

Full detail: [[Locations]].

### 1.2 Dynamic filter `choices` generally

Same root cause. `proxy@categoriesChoices` and `proxy@priceRangesChoices` are also unresolved.

Partially mitigated: the category tree is readable from `pageData.categories`, so the `categoryId`
filter is usable without the proxy; and `price[min]`/`price[max]` need no choices. But for any
filter whose options Bolha only exposes via a proxy, the client reports
`hasDynamicChoices: true` with an **empty** `choices` array — it never fabricates values.

See [[Filters]] §6.

### 1.3 Store-page markup

`/trgovina/<slug>` has **no** `__INITIAL_STATE__` (CONFIRMED), and the store-specific HTML was never
verified field-by-field. The earlier probe of `/trgovina/test-trgovina` and
`/trgovina/avto-trgovina` returned 404 — those slugs were invented.

`getSeller()` runs the same HTML extraction as for private sellers, and the URL/namespace logic is
solid, but **store-specific fields are unverified.** Next step: take a real store slug from a
listing whose `owner.isStore === true`, not from a guessed URL.

See [[Sellers]] §4, and [[EXISTING_PROJECTS]] §8.3, which reached the same conclusion.

### 1.4 `adaptedCategoryId`

Bolha injects `adaptedCategoryId: 29832` into search state. **UNCERTAIN** whether omitting it
changes results. We do not send it; observed result counts are correct, which suggests it is a
hint rather than a filter — but this was not tested by comparing result sets with and without it.

See [[Search]] §6.

### 1.5 `REMOVED` error branch

`detectMissingListing()` keys off four Slovenian phrases. **None of them appears in any capture**,
so which (if any) Bolha actually serves for an expired ad is unverified, and the branch may be dead
code. In practice a removed listing surfaces as `NOT_FOUND` via the HTTP status, which is correct
but less specific.

See [[Errors and Edge Cases]] §7.

---

## 2. Deliberately not implemented

### 2.1 No authentication, no write operations

The client has no login, no session, no cookie jar, and **no code path that could perform a write**.
Favourites, messaging, publishing, editing, renewing, reporting and "push" are all absent.

Not a limitation so much as a scope decision — but it does mean the client is **read-only forever**
until someone explicitly authorises otherwise. Full reasoning and the robots.txt position in
[[Authentication]].

### 2.2 No browser automation

Bolha is server-rendered and the state payload is complete, so HTTP + parsing is sufficient for
everything implemented. The cost: anything that genuinely requires client-side hydration — most
notably the dynamic filter `choices` in §1.2 and the autocomplete endpoint — is out of reach by
design.

### 2.3 No WebSocket / live surfaces

Messaging, user dashboards and the Bolha app backend were not investigated.

### 2.4 No category tree export file

`research/categories.json` is listed in the repository layout plan but **does not exist**. The tree
is discoverable at runtime via `getCategory()`; there is no checked-in snapshot. A snapshot would
go stale silently and would need the same cache-schema-version treatment as everything else.

### 2.5 No comparison feature

The router defines a `compareListings` route, and robots.txt disallows `/compare-ads` for every
crawler. It is not implemented; it requires saved listings, i.e. authentication.

**UNCERTAIN:** the concrete URL slug for this route was never determined. The captured route table
lists route *names* (`compareListings`, `browseListingsMap`, `tagListings`, `quickSearch`,
`nearbyListings`, `sitemap`, …) but their paths live in a separate path map that was not captured.

---

## 3. Modelling gaps

### 3.1 Vehicle `condition[test]`

The public `Condition` type models the global set `new | used | defective`. The **vehicle** category
uses `condition[new]`, `condition[test]`, `condition[used]` instead. A vehicle `condition[test]=1` is
reachable only via `extraParams`, and passing `conditions: ['defective']` to a vehicle search
serialises `condition[defective]=1`, a key that category does not advertise.

This is a real modelling inconsistency, not a bug — the values are simply category-specific and the
type is global. See [[Filters]] §5.

### 3.2 `media3d` is not parsed

`media.media3d` is ignored; `hasVirtualTour` is hard-coded `false` on listing summaries and
`hasVirtualTour: false` is synthesised in `detailToSummary()`. A listing with a 3D tour will be
reported as not having one.

### 3.3 `locationId` / `locationIds` (bare variants)

These appear in `/avto-oglasi`'s `urlParametersOrder` but not in `/search`'s. Their relationship to
`geo[locationIds]` is **UNCERTAIN** — legacy alias, vehicle-specific, or present-but-unused. We
send only the `geo[...]` forms.

### 3.4 `marketplaceCategories` on the homepage

Present as a key on `homePage.pageData` but **not an array** in the capture. The client uses
`homePage.pageData.categories` (4 entries, flat) and falls back to `main.mainNavigationCategories`
(also 4, without counts). We do not know what `marketplaceCategories` actually contains.

### 3.5 Seller rating and review count are hard-coded `null`

`SellerProfile.rating` and `reviewCount` are always `null`. Ratings exist on Bolha; no reliable
extraction was found on the HTML-only seller page. Returning `0` would be a fabricated number, so
we return `null` and say so. See [[Sellers]] §3.

### 3.6 `memberSince` and seller `location` extraction is unverified

Both are regexes written against markup never observed in a capture. They may always return `null`.

---

## 4. Performance and cost

### 4.1 Seller lookups are expensive

Seller pages carry no state payload, so `getSeller()` must fetch **one HTTP request per listing** to
hydrate listing summaries — up to 500, sequentially, paced at ≥350 ms.

**Worst case for a large seller: ~3 minutes.** Always pass an explicit `limit` to `bolha seller`.

### 4.2 Card → seller costs an extra hop

Search cards expose only a numeric `owner.id`, and `/uporabnik/<id>` returns 404. Reaching a profile
requires fetching the listing detail page first. `resolveSellerFromListing()` does this, and there is
no way around it. See [[Sellers]] §2.

### 4.3 `limit` is bounded by design

`maxListings: 500`, `maxPages: 20`, `maxPage: 100`. Bolha itself advertises far more (e.g. 1 164
pages for `/racunalnistvo`). These are **our** caps, protecting against accidental crawls; exceeding
`limit` **throws** rather than clamping.

### 4.4 Search cache is only 60 seconds

Deliberate — search results are volatile. Repeated calls in a loop will re-fetch.

---

## 5. Operational uncertainty

### 5.1 Bolha's anti-bot behaviour is unquantified

We have never been blocked, and we never tested what happens if we were. `looksBlocked()` exists and
raises `BolhaBlockedError`, but:

- the marker list is a guess at what a challenge page would look like;
- there is **no** signal-to-noise baseline — we do not know our normal request rate as Bolha sees it;
- **we will not test evasion.** If Bolha starts rejecting requests, that is a limitation to document,
  not an engineering problem to solve.

See [[Authentication]] §5.

### 5.2 Every payload is a point-in-time snapshot

Captures are dated 2026-10-02. Bolha's `main.applicationVersion` exists in the payload but we do not
track it, so there is **no** automatic signal that the site changed shape beyond a parser failing
outright. `bolha doctor` is the manual answer to "did anything break?".

### 5.3 Live integration tests depend on Bolha's data

The tests are **discovery-based** (search, then open what comes back) rather than pinned to ids,
because listings expire. They are still not hermetic: a Bolha outage, a block, or a query that
legitimately returns nothing will fail a test that is not really testing our code. They are not run
in `npm test` (unit only); they are `npm run test:integration` / `test:mcp`.

---

## 6. Summary table

| Area | Status |
|---|---|
| `geo[locationIds]` values | **unresolved** — but unnecessary; category paths and a measured radius cover it |
| Dynamic filter `choices` | **unresolved** — endpoint not identified |
| Store-page markup | **unverified** |
| `adaptedCategoryId` | **unverified** whether it affects results |
| `REMOVED` error branch | **probably dead code** |
| Vehicle `condition[test]` | modelling gap, reachable via `extraParams` |
| `media3d` | not parsed; `hasVirtualTour` always `false` |
| Seller rating / review count | always `null` |
| Seller `memberSince` / `location` | regexes never observed matching |
| Auth / writes | out of scope by decision |
| Seller listing hydration | ~1 request per listing; slow for large sellers |
| Anti-bot behaviour | unquantified; evasion refused |
| Layout-drift detection | reactive only (`doctor`), no version tracking |
| `research/categories.json` | not built |

---

## 7. What would most improve this

In order of value:

1. **Resolve `geo[locationIds]`** (§1.1) — unlocks real geographic filtering.
2. **Identify the dynamic-choices endpoints** (§1.2) — unlocks every proxied filter.
3. **Verify store pages** from a real store listing (§1.3).
4. **Compare results with and without `adaptedCategoryId`** (§1.4).
5. **Track `main.applicationVersion`** and warn on change (§5.2).

Items 1–2 are the same investigation: read the lazy-loaded SPA chunks.