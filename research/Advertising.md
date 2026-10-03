---
title: Advertising
tags: [bolha, advertising, tracking, decoys, noise]
status: complete
updated: 2026-10-02
---

# Advertising

> The single most dangerous thing on a Bolha page is not a broken selector — it is an array of
> **six real marketplace listings that are not search results**. This note covers that trap, Bolha's
> own ad containers, and the third-party origins present in every page.
> Related: [[INDEX]] · [[Search]] · [[Listings]] · [[Errors and Edge Cases]]

---

## 1. The decoy-listing trap (BUG-007)

**CONFIRMED**, twice: once in Bolha's own prior-art scraper's comments, and once in our raw capture.

A search that matches **nothing** does not return an empty page. It returns HTTP 200 with
`listingsCount: 0` **and six unrelated "Zadnji oglasi"** (latest ads).

From `research/raw/search-empty.initial-state.json`:

```
listingsCount      0
totalPageCount     0
regularListings    0
promotedListings   0
latestListings     6     <-- unrelated ads
```

Any parser that scrapes "an array that looks like listings" reports **6 results for a query that
matched nothing**. This is not hypothetical — the one prior-art scraper we found carries this exact
warning in its source:

> *"Bolha renders a separate `Zadnji oglasi` list when a search has no matching ads. It must never
> become a fallback source for the configured search."*

```ts
function findListingScope($) {
  const titledGroups = $(".EntityList-groupTitle").filter((_, el) => {
    const t = cleanText($(el).text()).toLowerCase();
    return t.includes("oglasi na bolha") || t.includes("njuškalo oglasi");
  });
  // Bolha renders a separate "Zadnji oglasi" list when a search has no matching ads.
  if ($(".EntityList-groupTitle").length > 0) return undefined;
  return $.root();
}
```

See [[EXISTING_PROJECTS]] §3.5 and §4.3 for the full source and live re-verification.

### Why this invalidates the obvious breakage check

The project rule is "a parser that expects results and finds zero must raise a real error". But
Bolha can hand back a **non-zero array of junk** for an empty result, so a count-based check alone
is not sufficient. Two independent defences are therefore required:

| Defence | Where |
|---|---|
| only `regularListings` and `promotedListings` count — every other array is ignored by construction | `toListingPage()` |
| `totalCount` trusts Bolha's own `listingsCount`, never our parsed length | `toListingPage()` |
| page reports listings but we parsed none → `SITE_CHANGED` | `assertNotSilentlyEmpty()` |

Verified:

```
CLIENT SAYS: total=0 listings=0 isEmpty=true
PASS - decoys correctly ignored
```

### The complete list of decoy arrays

| Array | Where | Is it a result? |
|---|---|---|
| `regularListings` | search, browse | **YES** |
| `promotedListings` | search, browse | **YES** (see §4) |
| `latestListings` | search, browse, detail, homepage | no — "Zadnji oglasi" |
| `recommendedListings` | detail page | no |
| `similarListings` / `slicni-oglasi` | detail page | no |
| `superVauListings`, `horizontalSuperVauListings` | homepage, landing pages | no |
| `userPromotedListings` | search | **UNCERTAIN** — `[]` in every capture; not counted |
| `headlineSlides`, `trends`, `catalogs`, `offeristaWidget`, `popularBrands` | homepage | no |
| `popularContent`, `featuredStores`, `popularTags` | browse | no |
| `superVauListings` in `boxes` (`recommendedListingsBox`) | detail | no |

Note `resultsType` tells you which array Bolha itself considers the grid — `"regularListings"` on
both search and browse. It is a useful cross-check but not the mechanism we rely on; the mechanism is
an allowlist, not a denylist.

---

## 2. Bolha's own banner zones

**CONFIRMED.** Bolha serves its own advertising containers alongside marketplace content. They are
easy to mistake for listings because they live in the same payload.

### `bannerZones`

From `listingDetailStore.pageData.bannerZones`:

```json
["dfpHalfpage","dfpBillboard","dfpFloating","dfpFloatingMobile",
 "dfpDetailBelow","dfpRectangle2Mobile","dfpRectangleBelowGalleryMobile","dfpInterstitialMobile"]
```

`dfp` = **DoubleClick for Publishers** (Google's ad exchange). Every entry is an ad slot.

### `dfp*BannerBox` in `boxesOrder`

```json
"contentPrimaryAbove": [],
"mainContent": ["notificationsBox","summaryBox","dfpRectangleBelowGalleryMobileBannerBox",
                "basicDetailsBox","detailDescriptionBox","mapBox","ownerDetailsBox",
                "systemDetailsBox","dfpRectangle2MobileBannerBox","recommendedListingsBox","returnBox"],
"contentAside": ["ownerDetailsBox","relatedListingsBox","dfpHalfpageBannerBox","returnBox"]
```

Three of the twelve `mainContent` boxes are ads. **Rule: any box whose id starts with `dfp` is an
advertising container, never content.**

### `listingBannerData`

A single object holding the promoted-ad payload:

```jsonc
{ "ad_id": "16445305",
  "ad_title": "Prodam Apple iphone 14 128 gb",
  "ad_url": "https://www.bolha.com/apple-iphone/prodam-apple-iphone-14-128-gb-oglas-16445305",
  "ad_image_url": "//www.bolha.com/image-big/apple-iphone/prodam-…-slika-62719195.jpg",
  "category_name": "Apple iPhone",
  "user_type": "…" }
```

Note it looks like a listing — same id, same title, same image — but it is a **banner record, not a
search result.** The rule again: results come only from `regularListings` / `promotedListings`.

### `category__container` markup inside `listHeader.description`

On browse pages, `listHeader.description` is **raw HTML**, not a string description:

```json
"listHeader": {
  "title": "Računalništvo",
  "description": "<!-- fix pasica start --> <style> .category__container { display: block; … } </style> "
                 + "<br /> <div class=\"category__container\"> <a href=\"https://www.bolha.com/racunalnistvo?isOnlinePaymentEnabled=1\"> … "
}
```

`<!-- fix pasica start -->` ("pasica" = a ribbon/banner) marks it as promotional markup. It is a
CSS-styled promo panel, not text content. We use `listHeader.title` and ignore `description`.

---

## 3. Third-party origins present in every page

**CONFIRMED** — counted across the captured HTML for `home`, `search-iphone`, `cat-komputer`,
`listing-detail`, `cat-avto-moto`, `seller-profile` and `store`.

| Origin | Hits | Role |
|---|---|---|
| `schema.org` | 34 | JSON-LD (this one is **ours**, not an ad) |
| `dev.visualwebsiteoptimizer.com` | 21 | VWO A/B testing |
| `sdk.privacy-center.org` | 14 | Didomi consent management |
| `micro.rubiconproject.com` | 7 | **Prebid** — programmatic ad exchange |
| `freshatl.azurewebsites.net` | 7 | third-party script |
| `pagead2.googlesyndication.com` | 7 | **Google GPT** — ad serving |
| `script.dotmetrics.net` | 7 | DotMetrics behaviour analytics |
| `cdn.perfdrive.com`, `cas.avalon.perfdrive.com` | 7 each | performance monitoring |
| `tag.aticdn.net` | 7 | **Piano** — subscription/analytics |
| `cdn.defractal.com` | 5 | Defractal recommendations |
| `logc173.xiti.com` | 7 | **Adobe Analytics** |
| `apps.apple.com`, `play.google.com`, `facebook.com`, `tiktok.com`, `instagram.com`, `youtube.com` | 7 each | app-store / social links |

`main.trackers` in the state payload confirms the analytics set programmatically:

```json
{ "dotmetrics": { "id": 2124 },
  "xiti": { "xtn2": "Search", "xtpage": "search_ads::keywords=iphone::display_on_front", "…": "…" },
  "googleTagManager": { "dataLayer": [] },
  "adsense": { "hintsKeywords": "iphone", "withTrigger": true },
  "defractal": { "defractalPage": { "type": "SEARCH" } } }
```

Note `xiti.xtpage` records the search term in analytics telemetry. Harmless here, but it is a
reminder that `/search` sends the query to at least two analytics vendors.

### Practical rule

**Never fetch a third-party origin during automated browsing, and never parse its output as
Bolha content.** Our `HttpClient` only ever requests `bolha.com` URLs — there is no code path that
follows an ad or tracking URL.

---

## 4. Promoted listings are not decoys

Worth stating separately, because the word "promoted" invites the wrong conclusion.

**CONFIRMED.** `promotedListings` ("izpostavljen") are **genuine marketplace listings** — real
sellers, real prices, real URLs. They differ from `regularListings` only in that the seller paid for
placement.

| Property | Promoted | Regular |
|---|---|---|
| is a marketplace listing | **yes** | yes |
| counted in results | **yes** | yes |
| counted in `listingsCount` | **CONFIRMED** — `listingsCount: 1387` with 25 regular + 6 promoted per page | yes |
| repeats across pages | **yes, by design** | no |

NOTE-003: an integration test asserting "page 2 contains none of page 1's ids" failed with exactly
one overlap — a promoted ad. That is Bolha injecting paid placements into **every** page. The client
de-duplicates within a page but does not pretend promoted ads don't repeat; the test now asserts
only that **regular** listings never repeat.

`ListingSummary.isPromoted` and `ListingPage.promotedCount` expose the distinction so a caller can
exclude them if they want to.

---

## 5. Class names are page-type-specific

A related trap, and the reason `getSeller()` cannot reuse the browse parser.

| Class family | Alive on | Dead on |
|---|---|---|
| `EntityList-item` | seller pages | `/avto-moto` landing pages |
| `EntityList-groupTitle` | search/browse | — |

**CONFIRMED** by the prior-art scraper's selectors failing live on `/avto-moto` while `EntityList-item`
still matching on seller pages. Do not generalise a selector found on one page type to another.

---

## 6. Checklist for anyone extending the parser

- [x] Results come **only** from `regularListings` + `promotedListings`.
- [x] `totalCount` comes from Bolha's `listingsCount`, never from our array length.
- [x] `bannerZones[]` is never scanned for listings.
- [x] `dfp*BannerBox` entries in `boxesOrder` are never treated as content.
- [x] `listingBannerData` is never emitted as a listing.
- [x] `listHeader.description` is treated as raw promotional HTML, not a description.
- [x] Third-party origins are never fetched or parsed.
- [x] Promoted listings are kept, de-duplicated within a page, and allowed to repeat across pages.

---

## 7. Related notes

- Pagination and NOTE-003: [[Search]] §4
- `boxesOrder` and the detail boxes: [[Listings]] §5
- The full trap list: [[Errors and Edge Cases]]