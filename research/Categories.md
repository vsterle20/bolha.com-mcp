---
title: Categories
tags: [bolha, categories, hierarchy, taxonomy, sitemap]
status: complete
updated: 2026-10-02
---

# Categories

> Bolha's category system: flat slugs, numeric ids, and the difference between a landing page and a
> listing grid.
> Related: [[INDEX]] · [[Search]] · [[Filters]] · [[Listings]]

---

## 1. Slugs are flat; the hierarchy lives in the payload

**CONFIRMED.** A category URL is `/<slug>` — one segment. Depth is **not** encoded in the path.
The tree comes from `pageData.categories` and `pageData.breadcrumbs`, and each node carries a numeric
`id`.

Leaf-categories sitemap URLs confirm the flat form:

```xml
<!-- research/raw/sitemap-categories-01.xml, first entries -->
<loc>https://www.bolha.com/nepremicnine</loc>
<loc>https://www.bolha.com/avto-moto</loc>
<loc>https://www.bolha.com/racunalnistvo</loc>
<loc>https://www.bolha.com/oldtimerji</loc>
```

**Slug collisions are a real hazard.** A child category's `url` in the payload is root-relative
(`/brezprekinitvena-napajanja`) even when the breadcrumb shows a deep ancestor chain
(`Oglasnik → Marketplac → Telefonija → Mobilna telefonija → Pametni mobilni telefoni → Apple iPhone`).
Always resolve a category by slug **or** by numeric id from the payload, never by guessing a
path.

---

## 2. Two kinds of page under the same URL shape — BUG-006

This is the most important thing to know about categories.

| Page type | Example | Top-level state key | Has `regularListings`? |
|---|---|---|---|
| Leaf category | `/racunalnistvo`, `/avto-oglasi` | `browseListingsStore` | **yes** |
| Mid-level category | `/racunalnistvo` (also mid-level) | `browseListingsStore` | yes, plus `categories[]` |
| **Parent landing page** | `/avto-moto`, `/nepremicnine` | **`homeAutoMotoPage`** | **no — none at all** |

`/avto-moto` is a marketing page. Its `pageData` keys:

```
meta, categoryMeta, categories, carBrands, popularCarModels, superVauListings,
horizontalSuperVauListings, recommendedListings, quickSearch, currentlyActualContent,
trends, popularContent, catalogs, bannerZones
```

No `regularListings`, no `promotedListings`, no `listingsCount`, no `totalPageCount`.

The original implementation assumed `browseListingsStore` and failed with a misleading
"the site layout may have changed" error — on the **two most prominent categories on the site**,
i.e. the first thing a user would try.

**Fix:** `pickListingStore()` *discovers* the store by scanning for one that actually contains
`regularListings` or `promotedListings`. If none does, but some store carries a non-empty
`categories` array without a `regularListings` key, the page is a landing page and we raise a typed
`BolhaParentCategoryError`:

```
"https://www.bolha.com/avto-moto" is a top-level category landing page, not a listing
grid. It has no listings of its own — browse one of its subcategories instead.
```

The leaf category underneath it still works:

```
/avto-oglasi -> total=1884 listings=3
```

**Rule of thumb: use subcategories (`/avto-oglasi`), never the portal entries (`/avto-moto`).**

---

## 3. BUG-003 — top-level ids are not all numeric

`getTopCategories()` returned 2 of 4 entries. Bolha's two **portal** entries use **string** ids:

| id | title | url |
|---|---|---|
| `1` | Nepremičnine | `/nepremicnine` |
| `2` | Avto-moto | `/avto-moto` |
| `discount_and_catalogues` | Katalogi | `https://katalogi.bolha.com` |
| `marketplace` | Marketplac | `/marketplac` |

`toCategory` required a numeric id, so both string-id entries failed validation and were filtered
out — taking **29 subcategories** with them (all of Marketplac's).

`Category.id` is therefore `string | number`, and the normaliser preserves whichever form Bolha used.
Verified live:

```
count: 4
 - id=1 Nepremičnine (/nepremicnine) subs=0
 - id=2 Avto-moto (/avto-moto) subs=0
 - id=discount_and_catalogues Katalogi (https://katalogi.bolha.com) subs=0
 - id=marketplace Marketplac (/marketplac) subs=29
```

`discount_and_catalogues` also points at a **different host** (`katalogi.bolha.com`), so a category
URL is not always on `www.bolha.com`. The client treats `url` as opaque.

---

## 4. BUG-010 — the category list is nested one level deeper on browse pages

`getCategory('racunalnistvo')` returned `subcategories: []` although the page lists 32.

```
homePage.pageData.categories      -> [ {...}, {...} ]     (flat)
browse.pageData.categories        -> `[{...}, {...}, ...]`  (wrapped in an array)
```

`toCategories` mapped the outer array, so every element was an *array*, not a category, and all of
them failed validation.

**Fix:** `toCategories()` unwraps nested single-element arrays until it reaches real nodes. Callers
never need to know which page shape produced the list. Now returns 32 for `/racunalnistvo`.

A category node as it appears on a browse page:

```json
{ "id": 27562, "title": "Brezprekinitvena napajanja",
  "url": "/brezprekinitvena-napajanja",
  "listingsCountFormatted": "276", "subCategories": null }
```

and with children:

```json
{ "id": 27425, "title": "Dlančniki in oprema",
  "url": "/dlancniki-in-oprema",
  "listingsCountFormatted": "37",
  "subCategories": [
    { "id": 28821, "title": "Dlančniki", "url": "/dlancniki",
      "listingsCountFormatted": "29", "subCategories": null },
    { "id": 28822, "title": "Oprema za dlančnike", "url": "/oprema-za-dlancnike",
      "listingsCountFormatted": "8", "subCategories": null }
  ] }
```

Note `listingsCountFormatted` is Bolha's **localised string** (`"13.633"`), not a number. Kept as-is;
`parseBolhaCount()` is available for callers that want the integer.

---

## 5. Browse-page metadata

From `research/raw/cat-komputer.initial-state.json` (`/racunalnistvo`):

```jsonc
// browseListingsStore.pageData
{
  "listHeader": { "title": "Računalništvo", "description": "<html for the category banner>" },
  "breadcrumbs": [
    { "caption": "Oglasnik",   "route": "/",                "active": false },
    { "caption": "Marketplac",  "route": "/marketplac",       "active": false },
    { "caption": "Računalništvo","route": "/racunalnistvo",   "active": true  }
  ],
  "canonicalUrl": "…",
  "structuredData": { … },
  "isLeaf": false,
  "displayType": "list",
  "hasMapView": false,
  "isFiltered": false,
  "slugAffectingFields": ["categoryId"],
  "categoryId": 3,
  "rootSlug": "racunalnistvo",
  "listingsCount": 29095,
  "totalPageCount": 1164,
  "resultsType": "regularListings",
  "popularTags": [ … ], "featuredStores": [ … ],
  "bannerZones": [ … ]
}
```

`isLeaf: false` with `categories[]` present means a mid-level category: it has its own listings
*and* children. `isLeaf: true` would mean no children.

The store also carries two routing hints:

```json
"hierarchyChoiceRouteMap": { "categories": {}, "locations": {}, "vehicles": {} },
"stateTokens": { "paginationOffset": null,
                 "levelModelValues": { "locationIds": [], "vehicleIds": [] },
                 "nonFilterFields": ["sort", "page", "categoryId"] }
```

`nonFilterFields` names the three parameters that are not filters (`sort`, `page`, `categoryId`) —
useful when deciding what survives a filter round-trip.

---

## 6. Resolving a category by numeric id

`BolhaClient.getCategory()` accepts a slug or a numeric id. Numeric ids go through a distinct route:

```ts
const slug = typeof ref === 'number' ? null : normaliseSlug(ref);
const url  = slug ? `/${slug}` : `/category-by-id/${ref}`;
```

**PROBABLE** — `/category-by-id/<id>` is implemented and typed, but the captured evidence in
`research/raw/` does not include a fetch of that route; it is exercised through the public API
rather than a raw capture. Treat the route as **CONFIRMED-by-implementation, not by capture**.

---

## 7. Sitemap inventory

**CONFIRMED** from `research/raw/sitemap-index.xml` and the shards.

```
https://www.bolha.com/sitemap-index.xml
  ├── sitemap-index-ads.xml                      -> 26 shards (sitemap-ads-01..26.xml.gz)
  ├── sitemap-index-categories-aux-car.xml
  ├── sitemap-index-categories-aux-re.xml
  ├── sitemap-index-categories-misc-filtered.xml
  ├── sitemap-index-categories.xml               -> 1 shard,  2 788 URLs
  ├── sitemap-index-sellers.xml                  -> 1 shard, 37 049 URLs
  ├── sitemap-index-stores.xml                   -> 1 shard,    773 URLs
  ├── sitemap-index-tags.xml                     -> 1 shard,  9 689 URLs
  └── sitemap-index-title-pages.xml              -> 1 shard
```

`<loc>` counts are the total `<url>` entries in the decompressed shard; each of these indexes has
exactly one shard, so the number is also the total.

| Sitemap | Count | URL shape |
|---|---|---|
| ads | 26 shards | `/<category>/<title-slug>-oglas-<id>` |
| categories | 2 788 | `/<slug>` |
| sellers | 37 049 | `/uporabnik/<username-slug>` — see [[Sellers]] |
| stores | 773 | `/trgovina/<store-slug>` |
| tags | 9 689 | `/<category-slug>/<tag-slug>/` |
| title pages | 1 | title/keyword landing pages |

Sitemaps are the **politest** enumeration surface available and are preferable to `/search`
under Bolha's AI-crawler robots policy — see [[Authentication]].

---

## 8. What is unresolved

| Question | Status |
|---|---|
| `marketplaceCategories` on the homepage | **UNCERTAIN.** Present as a key on `homePage.pageData` but **not an array** in the captured payload. The client uses `homePage.pageData.categories` (4 entries, flat) and falls back to `main.mainNavigationCategories` (also 4, without counts). |
| Behaviour on 2nd/3rd-level leaf categories | **PARTIALLY CONFIRMED.** `/racunalnistvo` (mid-level, `isLeaf: false`) and `/avto-oglasi` (also `isLeaf: false`, 26 vehicle filters) both parse. A genuinely `isLeaf: true` page was not separately captured. |
| A machine-readable category tree export | **NOT BUILT.** `research/categories.json` is listed in the layout plan but does not exist. The tree is discoverable at runtime via `getCategory()`. |
| `superVauListings`, `headlineSlides`, `trends`, `catalogs` on the homepage | Out of scope — not listings. See [[Advertising]]. |

---

## 9. Related notes

- Filter sets differ per category and are discovered from the payload: [[Filters]]
- Sitemap-based discovery and the decoy trap: [[Advertising]]
- `adaptedCategoryId` on search URLs: [[Search]] §6