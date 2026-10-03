---
title: Locations
tags: [bolha, geo, locations, filters, regions]
status: solved-with-caveats
updated: 2026-10-03
---

# Locations

> Bolha's geographic filtering. The parameter names and the radius ladder are **CONFIRMED**. The
> location **hierarchy** — the ids `geo[locationIds]` expects — is **not resolved**, and this note
> says so plainly.
> Related: [[INDEX]] · [[Filters]] · [[Search]]

---

## 1. Status summary

| Area | Status |
|---|---|
| `geo[lat]`, `geo[lng]` | **CONFIRMED** |
| `geo[radius]` and its allowed values | **CONFIRMED** |
| `geo[autoComplete]` (free text) | **CONFIRMED as a parameter but CONFIRMED INERT** — Bolha echoes it back in `fields.geo.address` yet applies no filtering (measured: 448411 results with and without it). See [[Known Limitations]]. |
| `geo[locationIds]` — parameter and array semantics | **CONFIRMED** |
| `geo[locationIds]` — the **values** | **UNCERTAIN / unresolved** |
| `locationId`, `locationIds` (singular/bare variants) | **PROBABLE** — appear in vehicle-category URL order, semantics unknown |

---

## 2. The `GeoLocationSelector` control

**CONFIRMED**, from `searchPage.pageData.filtersLayout`. One cell, `id: "geo"`,
`type: "GeoLocationSelector"`, and it is by far the most richly-specified control in the payload:

```jsonc
{
  "id": "searchForm-geo",
  "label": "Lokacija",
  "name": "geo",
  "currentSort": "proxy@currentSort",
  "onResetSort": "proxy@resetSort",
  "onApplyFilters": "proxy@sortByDistance",
  "autocompleteProps":  { "id": "searchForm-geo-autoComplete", "label": "", "name": "geo[autoComplete]" },
  "addressProps":       { "id": "searchForm-geo-address",      "label": "", "name": "geo[address]" },
  "autolocateProps":    { "id": "searchForm-geo-autoLocate",   "label": "", "name": "geo[autoLocate]" },
  "latProps":           { "id": "searchForm-geo-lat", "name": "geo[lat]" },
  "lngProps":           { "id": "searchForm-geo-lng", "name": "geo[lng]" },
  "radiusProps": {
    "id": "searchForm-geo-radius", "name": "geo[radius]",
    "radiusValues": [ 1, 2, 5, 10, 20, 50, 100, 200, 99999 ]
  },
  "locationIdsProps": {
    "id": "searchForm-geo-locationIds",
    "label": ["Lokacija"],
    "name": "geo[locationIds]",
    "maxLevel": 0,
    "levelModelValue": [[]],
    "placeholder": ["Izberi", "Izberi"],
    "maxValuesCount": { "amount": 50, "message": "Ni mogoče izbrati več kot toliko polj št. lokacij: 50" },
    "renderChoice": "proxy@renderMultipleSelectOption",
    "choices": "proxy@locationsChoices"        // <-- the unresolved part
  },
  "isAutocompleteActive":  true,
  "isAddressActive":       true,
  "isAutolocateActive":    true,
  "isRangeActive":         true,
  "isHierarchyActive":     true
}
```

Five sub-modes, all active on every page:

| Mode | Parameter | Notes |
|---|---|---|
| autocomplete | `geo[autoComplete]` | free text, resolved by Bolha |
| explicit address | `geo[address]` | ⚠ **not** a key in `urlParametersOrder`; seen only in this control's props |
| autolocate | `geo[autoLocate]` | same caveat; a client-side capability, not a URL filter |
| radius | `geo[lat]`, `geo[lng]`, `geo[radius]` | fully modelled |
| hierarchy | `geo[locationIds]` | parameter known, values unknown |

**Note the asymmetry:** `fieldsMapper.toWebQuery` maps the `geo` field to only
`geo[lat]`, `geo[lng]`, `geo[radius]`, `geo[locationIds]`, `geo[autoComplete]`. `geo[address]` and
`geo[autoLocate]` are internal sub-fields the control reads, not query keys. Our `GeoFilter.address`
maps to `geo[autoComplete]`, matching the mapper's `valueMap`:

```json
"geo": {
  "to": ["geo[lat]","geo[lng]","geo[radius]","geo[locationIds]","geo[autoComplete]"],
  "mapper": ["geoLocationSelector", {
    "valueMap": { "geo[lat]": "lat", "geo[lng]": "lng", "geo[radius]": "radius",
                  "geo[locationIds]": "locationIds", "geo[autoComplete]": "address" }
  }]
}
```

---

## 3. Radius — the confirmed ladder

**CONFIRMED.** `radiusValues`:

```
1, 2, 5, 10, 20, 50, 100, 200, 99999
```

| Value | Meaning |
|---|---|
| 1–200 | kilometres |
| `99999` | effectively "no limit" — the site renders this as an "all"/unrestricted option |

Default state when nothing is selected (both `/search` and `/racunalnistvo`):

```json
"geo": { "lat": null, "lng": null, "address": null, "radius": 20, "locationIds": [] }
```

`radius: 20` is present even with no coordinates, so it is inert until `lat`/`lng` are set. It is
never sent by our client unless the caller supplies a radius with coordinates.

---

## 4. `geo[locationIds]` — CONFIRMED shape, UNCERTAIN values

### What we know (CONFIRMED)

- The key is `geo[locationIds]`.
- It is an **array**: `fields.geo.locationIds` is `[]`, and the value serialises by **repeating
  the key** (our `buildQueryString` appends each item), e.g.
  `geo[locationIds]=X&geo[locationIds]=Y`.
- **At most 50 values** — `maxValuesCount.amount: 50`, with the Slovenian error message
  *"Ni mogoče izbrati več kot toliko polj št. lokacij: 50"*.
- It is **hierarchical and multi-level** — `maxLevel`, `levelModelValue: [[]]` and
  `placeholder: ["Izberi","Izberi"]` (two placeholder slots) indicate a multi-level picker. With
  `maxLevel: 0` on this page, Bolha is not currently requesting an explicit depth.
- The options come from `proxy@locationsChoices` and are therefore **absent from the payload**.
- `browseListingsStore.stateTokens.levelModelValues.locationIds` is `[]` in every captured page.
- `browseListingsStore.hierarchyChoiceRouteMap.locations` is `{}` in every captured page.

### What we do not know (UNCERTAIN)

1. **What a location id looks like.** Numeric? String? A composite?
2. **The level structure.** Slovenia has 12 statistical regions (`regije`) and 212 municipalities
   (`občine`), and Bolha's listing `owner.address` uses exactly that vocabulary
   (`region: "Pomurska"`, `town: "Apače"`). It is **PROBABLE** that `geo[locationIds]` accepts
   region and/or municipality ids — but no id has ever been observed in a URL or a payload.
3. **The endpoint** the SPA calls to hydrate `proxy@locationsChoices` was never identified.
4. **Whether an unknown id is silently ignored** or errors. Not tested — testing it would require
   guessing ids, which hard rule #1 forbids.

### Consequences — stated honestly

> **Corrected 2026-10-03.** This section originally said no `getLocations()` method existed and
> that place filtering was unusable without knowing Bolha's ids. That is no longer true: the
> vocabulary turned out to be published as crawlable category paths, and the client now exposes
> `getLocations()`, `getRegions()`, `getTowns()`, `getLocationCategories()` and
> `resolveLocation()`. See [[Known Limitations]] and `BUGS.md` NOTE-012 and NOTE-015.

`BolhaClient` **exposes** `geo.locationIds?: string[]` and serialises it, but the internal numeric ids
remain the one thing we cannot discover — they are served only by an endpoint that is not publicly
routable (BUGS.md NOTE-010).

That no longer blocks place filtering, because Bolha also publishes the same vocabulary as ordinary
category paths:

```
/prodaja-hise/koroska    ->  exact, 12 listings
/prodaja-hise/maribor    ->  exact, 97 listings
```

So `getLocations()` reads those paths, and `browseCategory(slug, { region })` applies them. For
categories Bolha publishes no paths for, `{ region }` falls back to a radius around the region's
**measured centre** — see BUGS.md NOTE-015.

The working alternatives are:

| Approach | Status |
|---|---|
| `geo.latitude` + `geo.longitude` + `geo.radius` | **fully supported and verified** |
| `geo.address` → `geo[autoComplete]` | **supported**; Bolha resolves the text server-side |
| Post-filter on the free-text `listing.location` / `listing.abstracts` "Lokacija" field | **works**, and is what a client without ids should do |

The third is genuinely usable: `ListingSummary.location` carries Bolha's own rendering, e.g.
`"Selo pri Zagorju - Zagorje ob Savi"`, and `basicDetailsBox` gives the full
`"Pomurska, Apače, Apače"` on the detail page.

**This is the single largest open gap in the client.** See [[Known Limitations]].

---

## 5. `locationId` vs `locationIds` vs `geo[locationIds]`

`/avto-oglasi`'s `urlParametersOrder` contains all three:

```json
["…","locationId","locationIds","geo[lat]","geo[lng]","geo[radius]","geo[locationIds]","geo[autoComplete]","geo", …]
```

`/search` and `/racunalnistvo` contain only the `geo[...]` forms.

**UNCERTAIN.** Whether `locationId` / `locationIds` are (a) legacy aliases, (b) vehicle-specific
parameters that constrain the "Lokacija vozila" filter differently from buyer location, or (c)
simply present in the shared order template without being used. We could not distinguish these
without a vehicle URL that actually sets them. Our client sends only the `geo[...]` forms.

---

## 6. Coordinates on listings

Distinct from the *filter*: individual listings carry their own coordinates on the detail page.

```json
// listingDetailStore.pageData.listing
"coordinates": { "latitude": 46.69800412033043, "longitude": 15.909272876595496 },
"isApproximateLocationOnMap": true
```

`isApproximateLocationOnMap: true` means Bolha is **deliberately fuzzing the point** — do not treat
it as an exact address. `ListingDetail.coordinates` is null when absent;
`hasMap` on a card is derived from it.

---

## 7. How we would close this gap

Recorded as a concrete next step rather than a vague TODO:

1. Inspect Bolha's JS bundle for the string `locationsChoices` and follow the resolver definition to
   the endpoint it calls. **Checked and inconclusive (2026-10-02):** `research/raw/app.js` is only
   the **router bootstrap** (a Vite `__vite__mapDeps` chunk list plus the route table). A grep for
   `locationsChoices`, `categoriesChoices`, `priceRangesChoices` and `locationIds` returns **zero
   occurrences**. The real components are lazy-loaded chunks (`CRIRylR1F.js` for `search`,
   `CjeueCrqN.js` for `browseListings`, `u8yO3I-zB.js` for `listingDetail`, per the route table)
   and those chunks were never captured. Fetching `CRIRylR1F.js` and `CjeueCrqN.js` is the next
   concrete step.
2. Alternatively, perform one search whose URL carries a real `geo[locationIds]` value, taken from
   Bolha's own UI by interacting with the location picker. This requires a browser session and is
   therefore blocked by the read-only-first constraint until authorised.
3. Once one real id is observed, one `/<category>` page's
   `browseListingsStore.hierarchyChoiceRouteMap.locations` may populate with siblings.

None of these has been performed. Until they are, §4 stands.

---

## 8. Related notes

- The `fieldsMapper` that maps `geo` to URL keys: [[Filters]] §3
- The `GeoFilter` public type and how it is built into URLs: [[Search]] §2
- Everything else we did not solve: [[Known Limitations]]
## Measured: `geo[autoComplete]` is inert

**CONFIRMED** on 2026-10-02 by issuing the requests directly and reading
`pageData.listingsCount` from each response:

| Request | `listingsCount` | Filtering applied? |
|---|---|---|
| `/search/?keywords=avto` | 448 411 | baseline |
| `/search/?keywords=avto&geo[autoComplete]=Ljubljana` | 448 411 | **no** |
| `/search/?keywords=avto&geo[autoComplete]=Kranj` | 448 411 | **no** |
| `/search/?keywords=avto&geo[lat]=46.0511&geo[lng]=14.5051&geo[radius]=5` | 48 246 | **yes** |

City-scoped URLs do not exist either (all **404**):

```
/nepremicnine/ljubljana
/avto-oglasi/ljubljana
/racunalnistvo/ljubljana
```

**Consequence.** The client removed `GeoFilter.address` from its public API rather than ship a
parameter that built a plausible URL and silently did nothing. `geo.locationIds` is retained but
documented as unsupported. **Radius search (`latitude`/`longitude`/`radius`) is the only working
geographic filter**, and it is covered by two live integration tests.

Related: [[Known Limitations]] · [[Errors and Edge Cases]]
