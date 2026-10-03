---
title: Filters
tags: [bolha, filters, facets, url-parameters]
status: complete
updated: 2026-10-02
---

# Filters

> Bolha's filter system is **self-describing**: the page tells you what filters exist, what state
> they are in, and how to serialise that state into a URL. We read the description rather than
> hardcoding filters per category.
> Related: [[INDEX]] · [[Search]] · [[Categories]] · [[Locations]]

---

## 1. The four objects that define a filter system

**CONFIRMED.** Every search and browse page carries all four, in the same store.

| Object | Role | Example location |
|---|---|---|
| `pageData.fields` | **current state** — what is applied right now | `fields.sort === "relevance"` |
| `pageData.fieldsMapper.toWebQuery` | **state → URL** mapping, including the mapper used | `"price" → ["price[min]","price[max]"], mapper: "range"` |
| `pageData.urlParametersOrder` | **canonical order** for the query string | the array in [[Search]] §1 |
| `pageData.filtersLayout` | **definitions** — control id, type, label, choices, layout | nested `blocks[].rows[].columns[].cells[]` |

The layout shape is deeply nested and varies per page:

```
filtersLayout
└── blocks[]
    └── rows[]
        └── columns[]
            └── cells[]          <- a cell IS a filter definition: { id, type, props }
```

`sortLayout` uses the identical shape, with a single cell whose `id` is `"sort"` and whose
`props.choices` is the sort list.

This is why nothing about filters is hardcoded: **navigate to a category, read its layout, and you
know its filters.** A category added to Bolha tomorrow works without a code change.

---

## 2. Control types observed

| `type` | Seen on | Meaning |
|---|---|---|
| `Select` | sort, `luxuryVehicle`, `fuelTypeId`, `colorId` | one of N |
| `MultipleCheckboxValueOne` | `condition` | checkboxes; serialises to `condition[x]=1` per choice |
| `MultipleCheckbox` | `transmissionTypeId`, `airbagTypeId` | checkboxes; serialises to `transmissionTypeId[610]=1` |
| `Checkbox` | `adsWithImages`, `dontMatchAdDescription`, `isOnlinePaymentEnabled`, `webshopProductLink`, `onlyFullPrice` | boolean, `=1` |
| `Hidden` | `page`, `showAllCategories`, `adaptedCategoryId`, `forceOriginalSearchTerm` | not user-facing |
| `PriceRange` / `GraphPriceRange` | `price` | `price[min]`, `price[max]` |
| `IntegerRange` / `FloatRange` / `SelectRange` | `mileage`, `motorPower`, `motorSize`, `fuelConsumption`, `co2Emission`, `yearManufactured` | `[min]` / `[max]` |
| `GeoLocationSelector` | `geo` | see [[Locations]] |
| `NarrowResults` | `categoryId` on search | see [[Categories]] |
| `HierarchySelector` | `categoryId` on `/avto-oglasi` | vehicle brand/model |
| `MultipleOptionHierarchySelector` | `vehicleIds` | "Znamka,Model" |

---

## 3. Mapper names

`fieldsMapper.toWebQuery` names the serialiser for each field. The observed vocabulary:

| Mapper | Behaviour |
|---|---|
| `default` | 1:1 |
| `valueOne` | boolean → `1` / `0` |
| `range` | object `{min,max}` → `<base>[min]`, `<base>[max]` |
| `multipleCheckboxValueOne` | array of ids → `condition[id]=1` |
| `multipleCheckbox` | array of ids → `transmissionTypeId[id]=1` |
| `multipleSelect` | array of ids → repeated bare key |
| `geoLocationSelector` | `{lat,lng,radius,locationIds,address}` → the five `geo[...]` keys |
| `forceValue` | a constant; `categoryId` uses `forceValue: null` on `/avto-oglasi` |

`toFilterDefinitions()` reproduces the `range` and `multipleCheckboxValueOne` expansions:

- a range filter's parameter names come from `props.minItemProps.name` and `props.maxItemProps.name`
  (`"mileage[min]"`, `"mileage[max]"`);
- a `MultipleCheckboxValueOne` filter with one parameter name and N choices expands `condition` into
  `condition[new]`, `condition[used]`, `condition[defective]`.

---

## 4. Global filters — `/search/?keywords=iphone`

**CONFIRMED**, from `search-iphone.initial-state.json`.

| id | type | label | choices |
|---|---|---|---|
| `categoryId` | `NarrowResults` | Izberite kategorijo za filtriranje rezultatov iskanja: | **`proxy@categoriesChoices`** |
| `price` | `GraphPriceRange` | Cenovni razpon (v EUR) | **`proxy@priceRangesChoices`** |
| `isOnlinePaymentEnabled` | `Checkbox` | Samo BREZ SKRBI oglasi | — |
| `condition` | `MultipleCheckboxValueOne` | Stanje | 3 inline |
| `geo` | `GeoLocationSelector` | Lokacija | nested proxy refs |
| `adsWithImages` | `Checkbox` | Samo oglasi s fotografijo | — |
| `dontMatchAdDescription` | `Checkbox` | Išči samo po naslovu oglasa | — |
| `webshopProductLink` | `Checkbox` | Nakup preko spleta | — |
| `page` | `Hidden` | — | — |
| `showAllCategories` | `Hidden` | — | — |
| `adaptedCategoryId` | `Hidden` | — | — |
| `forceOriginalSearchTerm` | `Hidden` | — | — |

The only **inline** choices are the three conditions:

```json
[ { "id": "new",       "label": "novo",                       "name": "condition[new]",       "value": "new",       "checked": false },
  { "id": "used",      "label": "rabljeno",                   "name": "condition[used]",      "value": "used",      "checked": false },
  { "id": "defective", "label": "poškodovano/pokvarjeno",      "name": "condition[defective]", "value": "defective", "checked": false } ]
```

Corresponding `fields` state:

```json
{ "sort": "relevance", "search": "iphone", "categoryId": null,
  "price": { "min": null, "max": null },
  "isOnlinePaymentEnabled": false, "condition": [],
  "geo": { "lat": null, "lng": null, "address": null, "radius": 20, "locationIds": [] },
  "adsWithImages": false, "dontMatchAdDescription": false, "webshopProductLink": false,
  "page": 1, "showAllCategories": false, "adaptedCategoryId": 29832,
  "forceOriginalSearchTerm": false }
```

---

## 5. Category filters differ, and are generic

**CONFIRMED.** `/avto-oglasi` (`categoryId: 13688`) advertises **31 filters**, from
`research/raw/cat-avto-oglasi.html`:

| id | type | label | inline choices |
|---|---|---|---|
| `categoryId` | `HierarchySelector` | Kategorija | — |
| `vehicleIds` | `MultipleOptionHierarchySelector` | Znamka,Model | — |
| `geo` | `GeoLocationSelector` | Lokacija vozila | — |
| `price` | `PriceRange` | Cena (v EUR) | — |
| `onlyFullPrice` | `Checkbox` | Samo vozila z zadnjo ceno v RS | — |
| `luxuryVehicle` | `Select` | Luksuzno vozilo | 1 |
| `yearManufactured` | `SelectRange` | Leto izdelave | 56 |
| `mileage` | `IntegerRange` | Prevoženi kilometri | — |
| `fuelTypeId` | `Select` | Motor | 4 |
| `motorPower` | `IntegerRange` | Moč motorja (v kW) | — |
| `bodyTypeId` | `Select` | Oblika karoserije | 8 |
| `condition` | `MultipleCheckboxValueOne` | Stanje | 3 |
| `webshopProductLink` | `Checkbox` | Nakup preko spleta | — |
| `adsWithImages` | `Checkbox` | Samo oglasi s sliko | — |
| `motorSize` | `IntegerRange` | Delovna prostornina (v ccm) | — |
| `driveTypeId` | `Select` | Vrsta pogona | 3 |
| `fuelHasLpg` | `Select` | Plin | 2 |
| `airConditionTypeId` | `Select` | Klimatska naprava | 3 |
| `transmissionTypeId` | `MultipleCheckbox` | Menjalnik | 4 |
| `gearNumberId` | `Select` | Število prestav | 3 |
| `doorCountId` | `Select` | Število vrat | 5 |
| `seatCountId` | `Select` | Število sedežev | 9 |
| `colorId` | `Select` | Barva | 21 |
| `fuelConsumption` | `FloatRange` | Poraba (l/100 km) | — |
| `co2Emission` | `FloatRange` | Emisija CO2 (g/km) | — |
| `ecologyTypeId` | `Select` | Ekološka kategorija vozila | 7 |
| `registrationExpiryTs` | `Select` | Registracija do | 13 |
| `ownerCountId` | `Select` | Lastnik | 3 |
| `radioTypeId` | `Select` | Avtoradio | 4 |
| `airbagTypeId` | `MultipleCheckbox` | Varnostne blazine | 3 |
| `page` | `Hidden` | — | — |

A plainer category, `/racunalnistvo`, has only eight: `sort`, `geo`, `price`,
`isOnlinePaymentEnabled`, `condition`, `webshopProductLink`, `adsWithImages`, `page`.

**Conclusion (CONFIRMED): there is no fixed global filter set.** Per-category filters must be read
from the page.

### Its URL grammar

`/avto-oglasi`'s `urlParametersOrder` — note the bracketed ids, which is how Bolha serialises an
id-set filter:

```jsonc
["categoryId","categoryIds","modelId","vehicleIds","onlyFullPrice",
 "price[min]","price[max]","price","locationId","locationIds",
 "geo[lat]","geo[lng]","geo[radius]","geo[locationIds]","geo[autoComplete]","geo",
 "yearManufactured[min]","yearManufactured[max]","yearManufactured",
 "bodyTypeId","condition[new]","condition[test]","condition[used]","condition",
 "webshopProductLink","adsWithImages","fuelTypeId","fuelHasLpg",
 "motorSize[min]","motorSize[max]","motorSize",
 "motorPower[min]","motorPower[max]","motorPower","driveTypeId",
 "mileage[min]","mileage[max]","mileage","airConditionTypeId",
 "transmissionTypeId[610]","transmissionTypeId[611]","transmissionTypeId[612]","transmissionTypeId[613]","transmissionTypeId",
 "fuelConsumption[min]","fuelConsumption[max]","fuelConsumption",
 "co2Emission[min]","co2Emission[max]","co2Emission",
 "ecologyTypeId","doorCountId","seatCountId","gearNumberId","colorId",
 "registrationExpiryTs","ownerCountId",
 "airbagTypeId[61]","airbagTypeId[62]","airbagTypeId[63]","airbagTypeId",
 "radioTypeId","luxuryVehicle","sort","page"]
```

Note `condition[test]` exists on the vehicle category — vehicles use `new` / `test` / `used` instead
of `new` / `used` / `defective`. Our public `Condition` type models the global set
(`new | used | defective`); a vehicle `condition[test]=1` is reachable only through
`extraParams`. **This is a known modelling gap** — see [[Known Limitations]].

---

## 6. Dynamic `choices` — the unresolved part

Many controls do not carry their option list. Instead `props.choices` is a **string** naming a lazy
proxy:

```
"choices": "proxy@categoriesChoices"      // categoryId on /search
"choices": "proxy@priceRangesChoices"     // price on /search
"choices": "proxy@locationsChoices"       // geo[locationIds] on every page
"onClick":  "proxy@sortOnClick"
"currentSort": "proxy@currentSort"
"onApplyFilters": "proxy@sortByDistance"
"renderChoice": "proxy@renderMultipleSelectOption"
```

The Vue app resolves these client-side after hydration. We are **read-only over HTTP**, so the
values are simply not in the payload.

The client handles this honestly rather than guessing:

- `FilterDefinition.hasDynamicChoices` is `true` when `choices` matches `/^proxy@/`.
- `FilterDefinition.choices` is then `[]` — never fabricated.
- `toFilterDefinitions()` never invents an option.

**UNCERTAIN — unresolved.** The endpoint the SPA calls to hydrate `proxy@categoriesChoices`,
`proxy@priceRangesChoices` and `proxy@locationsChoices` was **never identified**. Two notes:

- `browseListingsStore.stateTokens.levelModelValues` carries `{ "locationIds": [], "vehicleIds": [] }`
  and `browseListingsStore.hierarchyChoiceRouteMap` carries
  `{ "categories": {}, "locations": {}, "vehicles": {} }` — these empty maps look like the place
  Bolha would cache the hydrated hierarchy, and are the natural next place to look.
- `withFiltersConfigurationFetcher: false` on `/avto-oglasi` hints that *some* categories do fetch
  filter configuration lazily. **UNCERTAIN** what it gates.

**Practical workaround (CONFIRMED to work):** navigate to the category page and read
`pageData.categories` — that gives the real category tree with ids, which covers the
`categoryId` filter without the proxy. Numeric filter values (`fuelTypeId`, `colorId`, …) come from
the **inline** `choices` when Bolha provides them; when it does not, the filter is still usable, but
its option labels are unknown to us.

`price[min]` / `price[max]` need no choices at all — they are free numeric bounds.

---

## 7. Using filters

Through the public API, only the filters we model are named:

```ts
await client.search({
  query: 'iPhone',
  priceMax: 300,
  conditions: ['used'],
  sort: 'cheap',
  extraParams: { 'fuelTypeId': 1234, 'mileage[max]': 150000 },  // anything else
});
```

`extraParams` is the escape hatch and is merged into the params verbatim. **Caveat:** `searchUrl()`
adds `extraParams` *after* building the known params, and `buildUrl()` sorts unknown keys
alphabetically to the end — so ordering may differ from Bolha's canonical order. Results are
unaffected in our tests, but the URL will not be byte-identical to Bolha's.

`BolhaClient.getFilters({ categorySlug })` returns the full `FilterDefinition[]` for any category,
which is the supported way to discover what `extraParams` should contain.

---

## 8. Related notes

- The URL grammar these filters serialise into: [[Search]]
- Per-category discovery and the category tree: [[Categories]]
- `geo[...]` specifically, and the unresolved location hierarchy: [[Locations]]