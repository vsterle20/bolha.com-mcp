---
title: Errors and Edge Cases
tags: [bolha, errors, edge-cases, bugs, taxonomy]
status: complete
updated: 2026-10-02
---

# Errors and Edge Cases

> The error taxonomy, the breakage-detection rules, and every trap that actually bit us — with the
> evidence that caught it.
> Related: [[INDEX]] · [[Architecture]] · [[Advertising]] · [[Known Limitations]] · `BUGS.md`

---

## 1. The error taxonomy

One base class, `BolhaError`, with a **stable string `code`**. CLI exit codes and MCP branching use
the code; the message is free to change.

| Code | Class | Raised when |
|---|---|---|
| `HTTP_ERROR` | `BolhaHttpError` | non-2xx response (carries `.status`) |
| `NETWORK_ERROR` | `BolhaNetworkError` | DNS/TLS failure, or the request was aborted by the caller |
| `TIMEOUT` | `BolhaTimeoutError` | exceeded the timeout budget |
| `BLOCKED` | `BolhaBlockedError` | robots.txt or an anti-bot challenge prevented a legitimate read |
| `INVALID_ARGUMENT` | `BolhaInvalidArgumentError` | caller input rejected **before** any request |
| `NOT_FOUND` | `BolhaNotFoundError` | the listing / category / seller URL does not exist |
| `REMOVED` | `BolhaRemovedError` | the id exists but the listing is gone |
| `PARSE_ERROR` | `BolhaParseError` | page loaded, expected structured data absent |
| `SITE_CHANGED` | `BolhaSiteChangedError` | layout changed in a way that silently lost results |
| `PARENT_CATEGORY` | `BolhaParentCategoryError` | a landing page was used where a grid was expected |
| `LIMIT_EXCEEDED` | `BolhaLimitError` | a client-side cap was exceeded |
| `UNKNOWN` | `BolhaError` | genuinely unexpected |

Every error carries machine-readable `details` and serialises as:

```json
{ "error": { "code": "SITE_CHANGED", "message": "…", "details": { "url": "…", "reportedCount": 1387, "parsedCount": 0 } } }
```

`getStore()` uses `details` well — a missing store names what *was* available:

```
Bolha's state payload did not contain the "searchPage" store. Available: main, homePage.
```

### CLI exit-code mapping

| Codes | Exit code |
|---|---|
| `INVALID_ARGUMENT`, `LIMIT_EXCEEDED` | usage (2) |
| `NOT_FOUND`, `REMOVED`, `PARENT_CATEGORY` | not found |
| everything else | failure (1) |
| `doctor` with any FAIL | 4 |

---

## 2. Breakage detection

Project hard rule #7: *"A parser that expects results and finds zero must raise a real error, never
silently return `[]`."*

```ts
if (page.isEmpty && page.totalCount > 0) {
  throw new BolhaSiteChangedError(
    `Bolha reported ${page.totalCount} listings for ${url} but none could be parsed. ` +
    `This usually means the site layout changed.`,
    { details: { url, reportedCount, parsedCount: 0 } });
}
```

Default `strictness: 'strict'`; `'lenient'` disables it for debugging.

**This check is necessary but not sufficient.** BUG-007 proved Bolha returns a *non-zero* decoy
array for a genuinely empty result, so a count-based check alone cannot be trusted. The complete
defence is: allowlist the two result arrays **and** run this check. See [[Advertising]] §1.

There is a third, cheaper defence: `toListingSummary()` returns `null` for a card with no `id`.
Malformed input shrinks the array visibly instead of silently producing zeros.

---

## 3. The bugs that actually happened

Each of these was found by a real test, and each is now covered by a regression test.

### BUG-001 — search silently dropped the query string `CRITICAL`

`search({ query: 'iphone' })` requested `/search/` with **no `keywords`** and returned
`totalCount: 0`. The public option is `query`; Bolha's parameter is `keywords`; the value was
spread straight through and dropped.

**Why it matters:** the worst class of bug in a client — a silent wrong answer rather than a
failure. Fix: explicit mapping in **both** the first-page URL and every `walkPages()` continuation
URL, since page 2 would otherwise have lost the query while page 1 looked correct.

### BUG-009 — price filters were silently dropped `CRITICAL`

Same shape, one layer up. CLI/MCP expose `minPrice`/`maxPrice`; the builder speaks
`priceMin`/`priceMax`.

```
search({ query: 'iPhone', maxPrice: 300 })
  -> ?keywords=iPhone          (no price[max])
  -> 392 results, many far above €300
```

No error, no warning, just unfiltered results. Fix: accept both spellings, normalise with
`priceBounds()` before any URL is built, and map every option explicitly instead of spreading.
`priceMin`/`priceMax` win when both are present.

**Lesson absorbed project-wide: a wrong answer presented as a right one is worse than a failure.**

### BUG-006 — top-level categories are landing pages, not grids `CRITICAL`

`browseCategory('avto-moto')` failed with `SITE_CHANGED` on the two most prominent categories on
the site. `/avto-moto` is served by `homeAutoMotoPage`, whose `pageData` has **no `regularListings`
at all** — just `categories`, `carBrands`, `popularCarModels`, `quickSearch`, `trends`.

Fix: discover the store instead of assuming it; raise `PARENT_CATEGORY` naming the subcategories.
See [[Categories]] §2.

### BUG-003 — `getTopCategories()` returned 2 of 4 categories `HIGH`

The two portal entries use **string** ids (`"marketplace"`, `"discount_and_catalogues"`) while real
categories use numeric ids. Validation rejected both, taking 29 subcategories with them.
Fix: `Category.id` is `string | number`.

### BUG-007 — decoy ads on a zero-result page `HIGH`

See [[Advertising]] §1. No client bug observed, but a latent data-correctness trap confirmed live.

### BUG-010 — mid-level categories lost all subcategories `HIGH`

`homePage.pageData.categories` is flat; `browse.pageData.categories` is wrapped one level deeper.
`toCategories` mapped the outer array, so every element was an array and all failed validation.
Fix: unwrap nested single-element arrays.

### BUG-002 — listing attributes were always empty `HIGH`

Detail boxes use `label` / `definition`; the parser looked for `caption` / `value`. Every item was
dropped, so `attributes` was `{}` for every listing.

```json
{ "items": [ { "label": "Lokacija", "definition": "Pomurska, Apače, Apače",
               "fieldName": "location", "itemType": "KeyValue" } ] }
```

Note this is the **opposite** convention from card `abstracts` (`caption` / `value`). Fix: accept
both, plus `name` / `fieldName` and `value` / `formattedValue` / `text`.

### BUG-005 — the MCP SDK choice was wrong for a 2026 project `CRITICAL`

Targeted `@modelcontextprotocol/sdk@1.31.0`. The official TypeScript SDK was split into per-side
packages for spec revision `2026-07-28`; `@modelcontextprotocol/server@2.2.0` is current.
Verified empirically by building and driving a real server over raw JSON-RPC. Full findings in
[[MCP_SDK_NOTES]].

### BUG-004 — a parser fix appeared not to work, because of a stale cache `MEDIUM`

After fixing BUG-003 and rebuilding, `getTopCategories()` **still** returned 2 categories. The
parser was demonstrably correct when called directly. The 6-hour file cache held an entry written
by the pre-fix normaliser.

This was correct caching behaviour that **silently hid a real code change** — a serious trap during
development. Fix: `CACHE_SCHEMA_VERSION`; entries written by any other version are ignored, and
bumping the constant invalidates everything.

### BUG-008 — `normaliseSlug` left a trailing slash `MEDIUM`

`normaliseSlug('https://www.bolha.com/a/b/?x=1')` returned `'a/b/'`. Trailing slashes were stripped
*before* the query string, so removing `?x=1` exposed the slash it had been hiding. A user pasting a
category URL would have browsed `/a/b/` — possibly a different route — instead of `/a/b`.
Fix: split off query/hash **first**, then trim slashes.

---

## 4. Non-bugs worth remembering

### NOTE-001 — browse pages do not offer `relevance`

| Context | Sort values |
|---|---|
| `/search/?keywords=…` | `relevance`, `new`, `old`, `cheap`, `expensive`, `distance` |
| `/<category>` | `new`, `old`, `cheap`, `expensive`, `distance` — **no `relevance`** |

Sensible (relevance needs a query) and easy to assume away. The client always sends a sort Bolha
itself advertises for that context.

### NOTE-002 — cards have no numeric price

Only `priceFormatted`. Amount is derived by parsing the string, handling `1.234,56` and `1,234.56`.
`Cena po dogovoru` → `amount: null`, `isPriceOnRequest: true`. See [[Listings]] §3.

### NOTE-003 — promoted listings repeat across pages

By design. The invariant tested is that **regular** listings never repeat.

### NOTE-004 — "subcategories" does not contain "subcategory"

A test asserting `/subcategory/i.test(message)` failed against *"browse one of its **subcategories**
instead."* Purely orthographic: `subcategory` → `subcategories` changes `y` to `ie`, so the
substring is genuinely absent. Both the string and the regex were correct; the assertion was wrong.
Fixed to the stem `/subcategor/i`.

This is a good reminder that a failing test is not automatically a code bug.

---

## 5. Input validation — rejected before any request

| Input | Behaviour |
|---|---|
| `query: ''` or whitespace | `INVALID_ARGUMENT` — "Use browseCategory() to list a category without a text search." An empty query would silently become an unfiltered browse of **everything**. |
| `sort: 'cheapest'` | `INVALID_ARGUMENT`, lists supported values |
| `page < 1` | `INVALID_ARGUMENT` |
| `page > 100` | `INVALID_ARGUMENT` — "Use limit to walk further instead." |
| `limit < 1` | `INVALID_ARGUMENT` |
| `limit > 500` | `LIMIT_EXCEEDED` — **throws**, does not silently clamp |
| empty category slug | `INVALID_ARGUMENT` |
| bare numeric listing id | `INVALID_ARGUMENT` — explains the required URL shape |
| `ref` without `-oglas-<digits>` | `INVALID_ARGUMENT` |
| unknown seller ref | `INVALID_ARGUMENT` — shows both valid namespaces |
| unknown condition | `INVALID_ARGUMENT` |

Throwing rather than clamping on `limit` is deliberate: silently returning 500 when 5 000 was
requested is exactly the silent-wrong-answer failure mode of BUG-001/BUG-009.

---

## 6. Adversarial and degenerate cases

| Case | Handling |
|---|---|
| Pagination loop returning the same page | `walkPages()` filters ids already collected; **zero new items ⇒ stop** |
| Promoted ad repeated on every page | kept, de-duplicated within a page, allowed across pages |
| Empty result | `isEmpty: true`, `totalCount: 0`, `isPromoted` untouched — **not** an error |
| Parent landing page | `PARENT_CATEGORY` with the subcategory list — not a crash |
| One dead listing inside a seller | skipped; does not fail the whole seller lookup |
| `/search` with no params at all | works (that is a browse), but an empty `query` string is rejected |
| Slovenian diacritics (`češnjevo drevo`) | percent-encoded; `bolha doctor` asserts this live |
| Very large page (hundreds of KB) | `looksBlocked()` skips its scan above 400 000 bytes to avoid false positives |
| Malformed third-party JSON-LD | `extractJsonLd()` skips the block instead of throwing |
| Cache write interrupted | temp file + atomic rename; caching failures never fail a request |
| Caller aborts mid-request | `NETWORK_ERROR` (cancelled), distinguished from `TIMEOUT` |

---

## 7. Distinguishing a removed listing from a layout change

Bolha listings expire constantly, so a removed ad is *normal* operation, not breakage.

| Signal | Conclusion |
|---|---|
| HTTP 404 / 410 | `NOT_FOUND` |
| page loads, no `listingDetailStore`, one of Bolha's removal phrases present | `REMOVED` |
| page loads, no store, no removal phrase | `SITE_CHANGED` |

**Unverified:** none of the four removal phrases (`oglas ne obstaja`, `oglas ni več na voljo`,
`ne najdemo oglasa`, `listing ne obstaja`) appears in any capture under `research/raw/`. The
`REMOVED` branch is confirmed-by-implementation but may be dead code in practice — the HTTP status
path is what actually fires. See [[Known Limitations]].

---

## 8. Related notes

- Why decoys exist and the full array inventory: [[Advertising]]
- The cache schema version that caused BUG-004: [[Architecture]] §7
- The MCP error semantics (handlers cannot raise protocol errors): [[MCP_SDK_NOTES]]