---
title: Listings
tags: [bolha, listings, cards, detail, price, images]
status: complete
updated: 2026-10-02
---

# Listings

> The two shapes a listing takes: the compact **result card** on search/browse pages and the full
> **detail page**. Price parsing, images, attributes and the JSON-LD fallback.
> Related: [[INDEX]] · [[Search]] · [[Sellers]] · [[Advertising]]

---

## 1. URL scheme

**CONFIRMED.** Always `/<category-slug>/<title-slug>-oglas-<numericId>`:

```
/apple-iphone/prodam-apple-iphone-14-128-gb-oglas-16445305
/apple-iphone/prodam-apple-iphone-14-128-gb-oglas-16433643   (title slug differs, id is the key)
```

The client can rebuild this from a card when `url` is absent:

```ts
buildListingUrl(categorySlug, titleSlug, id)  // -> "/" + categorySlug + "/" + titleSlug + "-oglas-" + id
```

`resolveListingUrl()` **refuses** a bare numeric id:

```ts
if (/^\d+$/.test(trimmed)) throw new BolhaInvalidArgumentError(
  `"${trimmed}" looks like a bare listing id. Bolha needs the full listing URL, ` +
  `e.g. /<category>/<slug>-oglas-${trimmed}.`);
```

**Why:** the numeric id alone does not identify a route on Bolha — the path is required. Rejecting
it early turns a confusing 404 into an actionable message. Any `ref` without `-oglas-<digits>` is
rejected before a request is made.

---

## 2. The result card

From `regularListings[0]` / `promotedListings[]` in `searchPage.pageData`:

```jsonc
{
  "id": 16433643,
  "title": "Iphone 15",
  "url": "/apple-iphone/iphone-15-oglas-16433643",
  "categorySlug": "apple-iphone",
  "titleSlug": "iphone-15",
  "image": "https://www.bolha.com/image-200x150/apple-iphone/iphone-15-slika-62672941.jpg",

  "priceFormatted": "490 €",            // <-- NO numeric price on a card
  "priceMinFormatted": null,
  "priceMaxFormatted": null,
  "isPriceOnRequest": false,
  "hidePrice": false,

  "createdAt": "2026-09-30T17:43:53.000Z",
  "createdAtFormatted": "30.09.2026.",
  "deadlineAt": null,
  "deadlineAtFormatted": null,

  "location": "Selo pri Zagorju - Zagorje ob Savi",
  "condition": "rabljeno",

  "abstracts": [ { "caption": "Lokacija", "value": "Zagorje ob Savi, Selo pri Zagorju",
                   "highlight": false } ],
  "highlights": [ { "id": "condition", "label": "Stanje", "value": "rabljeno" } ],

  "isPromoted": false,
  "isSaved": false,
  "isCompared": false,
  "isSaveAvailable": true,
  "isCompareAvailable": false,
  "isNewCar": false,
  "hasVirtualTour": false,
  "hasVideo": false,
  "hasMap": true,
  "hasGroundPlan": false,
  "isOnlinePaymentEnabled": false,
  "isLuxuryRealEstate": false,
  "hasCarWarranty": false, "hasG1Warranty": false, "hasHKSCertificate": false,
  "itemSize": null,
  "bankLoanFinancing": null,

  "owner": { /* see [[Sellers]] — only a numeric id on cards */ }
}
```

`toListingSummary()` returns `null` for a card with **no `id`** — it never fabricates one. That is
why "silently return `[]`" is impossible for malformed input: the array shrinks visibly.

### Compact by design

`ListingSummary` exists so an agent can choose which listings to open without loading every
description into context. The MCP `bolha_search` tool returns this shape; `bolha_get_listing` returns
the full detail. See [[Architecture]] §9.

---

## 3. Price — NOTE-002

**A card has no numeric price.** Only `priceFormatted`. The detail page does have `price`.

### `parseLocaleNumber` — handling both separator conventions

The parser decides which separator is decimal by position and grouping:

| Input | Parsed |
|---|---|
| `490 €` | `490` |
| `1.234 €` | `1234` |
| `1.234,56 €` | `1234.56` |
| `1,234.56 €` | `1234.56` |
| `48,99 €` | `48.99` |
| `Cena po dogovoru` | `null` |
| `13.633` (a count) | `13633` |

Rules:

- both separators present → the **last one** is the decimal point, the other is stripped;
- a single comma/decimal → decimal **unless exactly 3 digits follow**, in which case it is a
  thousands separator;
- no separator → plain integer;
- a leading or embedded `-` yields a negative number.

### The `Price` type is honest about non-numeric prices

Bolha listings are frequently not numeric:

| Situation | `amount` | `formatted` | flag |
|---|---|---|---|
| `"490 €"` | `490` | `"490 €"` | — |
| `"Cena po dogovoru"` (price on request) | `null` | `"Cena po dogovoru"` | `isPriceOnRequest: true` |
| seller hid the price | `null` | Bolha's own string | `hidePrice: true` |
| a range | `null` | range string | `min` / `max` objects populated |

`formatted` is **always** preserved because Bolha's own wording is authoritative, and `amount` is
genuinely `null` for negotiable listings — not a parse failure. `currency` is typed `'EUR'`;
Bolha is Slovenia-only so it is effectively always EUR.

---

## 4. Images

**CONFIRMED.** Three renditions, path-based sizes. From `listingDetailStore.pageData.media.photos[0]`:

```json
{
  "type": "PHOTO",
  "id": "62719195",
  "thumbnailUrl": "https://www.bolha.com/image-80x60/apple-iphone/prodam-apple-iphone-14-128-gb-slika-62719195.jpg",
  "previewUrl":   "https://www.bolha.com/image-w920x690/apple-iphone/prodam-apple-iphone-14-128-gb-slika-62719195.jpg",
  "fullUrl":      "https://www.bolha.com/image-xlsize/apple-iphone/prodam-apple-iphone-14-128-gb-slika-62719195.jpg",
  "width": 1200, "height": 1600
}
```

Observed size tokens in the path: `image-80x60`, `image-200x150`, `image-360x360c`, `image-w920x690`,
`image-xlsize`, `image-big`. The original is `fullUrl` (`image-xlsize`).

`media` has four arrays, only two of which we populate:

| Key | Populated? | Note |
|---|---|---|
| `photos` | yes | the image list |
| `videos` | yes (count) | `ListingImage[]` shape reused; `hasVideo` derives from length |
| `groundPlans` | yes (count) | property floor plans, real-estate only |
| `media3d` | **no** | 3D/virtual-tour media; `hasVirtualTour` is hard-coded `false` on summaries |

The card-level `image` is a separate single URL (e.g. `image-200x150/...`) with no width/height
metadata.

---

## 5. The detail page

**CONFIRMED.** `listingDetailStore.pageData` keys:

```
meta, canonicalUrl, structuredData, listingBannerData, breadcrumbs,
isQcMode, isPreviewMode, isSandboxMode, userHasMessagingEnabled,
userHasWholesaleTradingFeatureEnabled, isListingOwnerBlockedByUser,
isEligibleForFirstDeliveryAppsPromo, shouldTrackMetrics, trackMetricsPayload,
listing, boxes, media, boxesOrder, similarListings, recommendedListings, bannerZones
```

### `listing`

```jsonc
{
  "id": 16445305,
  "title": "Prodam Apple iphone 14 128 gb",
  "url": "/apple-iphone/prodam-apple-iphone-14-128-gb-oglas-16445305",
  "categorySlug": "apple-iphone",
  "titleSlug": "prodam-apple-iphone-14-128-gb",
  "state": "ACTIVE",
  "listingType": "SIMPLE",

  "image": "https://www.bolha.com/scripts/get_image_variation.php?image_id=62719195&var_suff=w185",

  "price": 300,                      // <-- numeric price exists HERE, not on cards
  "priceFormatted": "300 €",
  "priceMin": null, "priceMinFormatted": null,
  "priceMax": null, "priceMaxFormatted": null,

  "createdAt": "2026-09-25T12:56:26.000Z",
  "expiresAt":  "2026-10-09T16:48:13.000Z",
  "deadlineAtFormatted": null,
  "viewCount": 316,

  "category": { "id": 29832, "title": "Apple iPhone", "url": "/apple-iphone",
                "isSimilarityEnabled": false },

  "coordinates": { "latitude": 46.69800412033043, "longitude": 15.909272876595496 },
  "isApproximateLocationOnMap": true,

  "isOwnerSeller": true, "isOwnerStore": false,
  "isOnlinePaymentEnabled": true, "isPaidToBePromoted": true,
  "isSaved": false, "isCompareAvailable": false,
  "isSaveAvailable": true, "canBeEdited": true, "canBeRenewed": true,
  "hasWholesalePrice": false, "isInJobsVertical": false,
  "highlightedWords": [],

  "owner": { /* full seller object — see [[Sellers]] */ }
}
```

`listing.category.id` (`29832` for Apple iPhone) is the same number that search pages put in
`fields.adaptedCategoryId` — see [[Search]] §6.

Note `listing.image` uses a **different** image service (`scripts/get_image_variation.php?...&var_suff=w185`)
than `media.photos[]`. Prefer `media.photos[]`; they are the real renditions.

### `boxes` — the detail boxes

24 boxes observed, including ones for verticals this listing does not use:

```
notificationsBox, summaryBox, returnBox, mapBox, highlightedDetailsBox,
detailDescriptionBox, basicDetailsBox, additionalDetailsBox,
belongsToNewRealEstateBox, connectedFlatsBox, connectedHousesBox,
connectedBusinessSpacesBox, connectedHolidayPropertiesBox, webshopLinkBox,
systemDetailsBox, siblingLocationsBox, relatedListingsBox, similarListingsBox,
recommendedListingsBox, materialsBox, ownerToolbarBox, ownerDetailsBox,
documentsBox, virtualTourBox
```

`boxesOrder` declares which boxes go where — and it also contains the **advertising** boxes:

```json
{
  "contentPrimaryAbove": [],
  "mainContent": ["notificationsBox","summaryBox","dfpRectangleBelowGalleryMobileBannerBox",
                  "basicDetailsBox","detailDescriptionBox","mapBox","ownerDetailsBox",
                  "systemDetailsBox","dfpRectangle2MobileBannerBox","recommendedListingsBox",
                  "returnBox"],
  "contentAside": ["ownerDetailsBox","relatedListingsBox","dfpHalfpageBannerBox","returnBox"]
}
```

Any `dfp*` entry is an ad container, never content. See [[Advertising]].

---

## 6. BUG-002 — attributes are `label` / `definition`

`getListing(...).attributes` returned `{}` for every listing because the parser looked for
`caption` / `value`. Bolha's detail boxes actually use:

```json
// boxes.basicDetailsBox
{ "items": [
    { "label": "Lokacija", "definition": "Pomurska, Apače, Apače",
      "fieldName": "location", "itemType": "KeyValue" },
    { "label": "Stanje",   "definition": "rabljeno",
      "fieldName": "conditionId", "itemType": "KeyValue" } ] }
```

Fix: accept `label` (or `caption` / `name` / `fieldName`) as the key and `definition` (or `value` /
`formattedValue` / `text`) as the value. Verified live:

```
attrs: { "Lokacija": "Osrednjeslovenska, Ljubljana Šiška, Koseze", "Stanje": "novo" }
```

Note this is the *opposite* convention from card `abstracts`, which use `caption` / `value`. Both
are normalised to `ListingAbstract { caption, value }` / `Record<string,string>`.

---

## 7. Breadcrumbs

The full ancestor chain — six levels for one leaf — comes from the detail page:

```json
[ { "caption": "Oglasnik",              "route": "/",                          "active": false },
  { "caption": "Marketplac",             "route": "/marketplac",                "active": false },
  { "caption": "Telefonija",             "route": "/telefonija",                "active": false },
  { "caption": "Mobilna telefonija",     "route": "/mobilna-telefonija",        "active": false },
  { "caption": "Pametni mobilni telefoni","route": "/pametni-mobilni-telefoni",  "active": false },
  { "caption": "Apple iPhone",           "route": "/apple-iphone",              "active": true  } ]
```

This is where the category hierarchy actually lives — the URL is flat, the breadcrumbs are not.
See [[Categories]] §1.

---

## 8. JSON-LD — the fallback, and a cross-check

`listingDetailStore.pageData.structuredData` contains a schema.org `@graph` with `Product` and
`BreadcrumbList`:

```jsonc
{
  "@context": "https://schema.org",
  "@graph": [
    { "@type": "Product",
      "name": "Prodam Apple iphone 14 128 gb",
      "description": "Prodam lepo ohranjen Apple iphone 14 Purple 128 gb. …",
      "image": "https://www.bolha.com/image-xlsize/apple-iphone/prodam-…-slika-62719195.jpg",
      "sku": 16445305,
      "offers": { "@type": "Offer",
                   "availability": "https://schema.org/InStock",
                   "url": "https://www.bolha.com/apple-iphone/…-oglas-16445305",
                   "price": 300, "priceCurrency": "EUR",
                   "itemCondition": "https://schema.org/UsedCondition" } },
    { "@type": "BreadcrumbList", "itemListElement": [ … ] }
  ]
}
```

`extractJsonLd()` additionally parses standalone
`<script type="application/ld+json">` blocks, and a malformed third-party block is skipped rather
than throwing. `ListingDetail.structuredData` exposes the graph so a caller can consume it
directly.

Useful detail: `offers.itemCondition` is a URL (`…/UsedCondition`), so condition semantics survive
even where `basicDetailsBox` is sparse.

---

## 9. Missing and removed listings

Three distinct outcomes, deliberately separated:

| Situation | Error | `code` |
|---|---|---|
| URL does not look like a listing | before any request | `INVALID_ARGUMENT` |
| HTTP 404 / 410 | `BolhaNotFoundError` | `NOT_FOUND` |
| Page loads, no `listingDetailStore`, and Bolha's own removal wording is present | `BolhaRemovedError` | `REMOVED` |
| Page loads, no store, no removal wording | `BolhaSiteChangedError` | `SITE_CHANGED` |

`detectMissingListing()` keys off Bolha's Slovenian strings — `oglas ne obstaja`,
`oglas ni več na voljo`, `ne najdemo oglasa`, `listing ne obstaja`.

**Unverified caveat:** none of these four phrases appears in any captured page under
`research/raw/`, so which one (if any) Bolha actually serves for an expired ad is **UNCERTAIN**. The
substrings were chosen from Bolha's standard Slovenian wording, not observed firing. Consequence: a
removed listing will still produce a clean `NOT_FOUND` via the HTTP status, but the `REMOVED` branch
is **CONFIRMED-by-implementation, not by capture**, and may currently be dead code. See
[[Known Limitations]].

The point of the split is that a **removed ad is not a layout change**; conflating them produces a
meaningless error during normal operation, since Bolha listings expire constantly.

`ListingDetail.isRemoved` exists for the same reason on the success path.

---

## 10. Related notes

- Only `regularListings` and `promotedListings` count as results: [[Search]] §4, [[Advertising]]
- The seller object on cards vs detail pages: [[Sellers]]