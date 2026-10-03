---
title: Sellers
tags: [bolha, sellers, stores, profiles, seller]
status: partial
updated: 2026-10-02
---

# Sellers

> Two distinct namespaces — private sellers and business stores — with different URL shapes, different
> parsing needs, and one genuinely awkward gap: **a search card's seller is not resolvable**.
> Related: [[INDEX]] · [[Listings]] · [[Authentication]]

---

## 1. Two namespaces

**CONFIRMED** from the sitemap shards and from live listing data.

| Kind | URL shape | Sitemap | Count |
|---|---|---|---|
| Private seller | `/uporabnik/<username-slug>/` | `sitemap-sellers-01.xml` | 37 049 |
| Business store | `/trgovina/<store-slug>` | `sitemap-stores-01.xml` | 773 |

Sitemap examples:

```xml
<!-- sellers -->
<loc>https://www.bolha.com/uporabnik/___natali</loc>
<loc>https://www.bolha.com/uporabnik/__david__</loc>
<loc>https://www.bolha.com/uporabnik/__martin__</loc>

<!-- stores -->
<loc>https://www.bolha.com/trgovina/silessp</loc>
<loc>https://www.bolha.com/trgovina/mlinar</loc>
<loc>https://www.bolha.com/trgovina/24nep-doo</loc>
```

Note the trailing slash on `uporabnik` and **no** trailing slash on `trgovina`. `resolveSellerRef()`
reproduces this:

```ts
if (clean.startsWith('trgovina/'))  return { kind: 'store',   slug, url: `/${clean}` };
if (clean.startsWith('uporabnik/')) return { kind: 'private', slug, url: `/${clean}/` };
// bare slug -> private (far more common)
```

It accepts a full URL, a root-relative path, or a bare slug, strips scheme/query/trailing slashes,
and rejects anything else with `INVALID_ARGUMENT`.

---

## 2. The `owner` object

### On a search card — **only an id**

**CONFIRMED** from `search-iphone.initial-state.json`:

```jsonc
"owner": {
  "id": "2683031",              // <-- a string, and NOT the profile slug
  "userName": null,
  "profileName": null,
  "profileUrl": null,           // <-- null
  "profilePictureUrl": null,
  "isPhoneVerified": false,
  "address": { "country": null, "region": null, "streetName": null,
               "houseNumber": null, "town": null, "zipCode": null },
  "contactWebUrl": null, "contactEmail": null, "additionalContact": null,
  "averageRatingAsSeller": 0,
  "numberOfReviewsAsSeller": 0,
  "isSeller": false, "isBuyer": false,
  "isStore": false,
  "isResidentialSeller": true,
  "isActive": false, "isBlocked": false,
  "hasMessagingEnabled": false
}
```

### On the listing detail page — the full thing

**CONFIRMED** from `listing-detail.initial-state.json`:

```jsonc
"owner": {
  "id": "2833925",
  "userName": "lemojbor",
  "profileName": "lemojbor",
  "profileUrl": "/uporabnik/lemojbor",        // <-- HERE
  "profilePictureUrl": null,
  "isPhoneVerified": true,                     // <-- and this
  "address": { "country": "Slovenija", "region": "Pomurska",
               "streetName": null, "houseNumber": null,
               "town": "Apače", "zipCode": "9253" },
  "averageRatingAsSeller": 0,
  "numberOfReviewsAsSeller": 0,
  "isSeller": true, "isBuyer": false,
  "isStore": false,
  "isResidentialSeller": true,
  "isActive": true, "isBlocked": false,
  "hasMessagingEnabled": true
}
```

### The gap, stated plainly

**A search card exposes only a numeric owner id, and `/uporabnik/<id>` returns 404.** Bolha's profile
route is `/uporabnik/<username-slug>`; the id `2683031` is an internal user id, not a route segment.

There is therefore **no way to go from a search result card directly to a seller profile.** The only
correct path is:

```mermaid
flowchart LR
  Card["Search / browse card<br/>owner.id = 2683031<br/>profileUrl = null"]
  Det["Listing detail page<br/>owner.profileUrl = /uporabnik/lemojbor"]
  Prof["Seller profile"]
  Card -.->|"profileUrl is null;<br/>/uporabnik/2683031 -> 404"| Det
  Det --> Prof
```

`resolveSellerFromListing()` does exactly this, and is the honest API for it:

```ts
async resolveSellerFromListing(listingUrlOrId: string): Promise<string | null> {
  const detail = await this.getListing(listingUrlOrId);
  return detail.seller?.profileUrl ?? null;
}
```

**Cost: one extra HTTP request per seller.** There is no batch endpoint, because there is no
endpoint at all for "owner id → profile". This is a genuine limitation, not an oversight — see
[[Known Limitations]].

### `kind` derivation

`SellerSummary.kind` is derived, never invented:

| Condition | `kind` |
|---|---|
| `isStore === true` | `store` |
| `isResidentialSeller === true` | `private` |
| neither | `residential` |
| nothing usable | `unknown` |

---

## 3. Seller pages have no `__INITIAL_STATE__`

**CONFIRMED.** Both captured seller and store pages were checked directly:

| File | `window.__INITIAL_STATE__` | JSON-LD |
|---|---|---|
| `research/raw/seller-profile.html` | **absent** | **absent** |
| `research/raw/store.html` | **absent** | — |

So the whole fallback chain described in [[Architecture]] §4 — `__INITIAL_STATE__` → JSON-LD →
semantic HTML — **runs out here.** HTML parsing is the only option, and `getSeller()` does it
without changing `HttpClient` (which is why the layer boundary in [[Architecture]] §5 matters).

### What we extract from the HTML

| Field | Method | Verified example |
|---|---|---|
| listing URLs | regex over `href="/<cat>/<slug>-oglas-<id>"`, de-duplicated, order-preserving | 30 URLs found on `_borut_007` |
| `name` | `<h1>`, falling back to `<title>` | `<h1>\n  _borut_007\n</h1>`, title `Vsi oglasi uporabnika: _borut_007` |
| `isPhoneVerified` | `/telefon\s+je\s+potrjen|verified/i` over the page | unverified on the captured page |
| `memberSince` | `/(?:Član(?:stvo)? (?:od|since)|Registriran)[:\s]*([0-9]{4})/i` | **UNCERTAIN — never observed matching** |
| `location` | `/(?:Lokacija|Location)[:\s]*<\/[^>]+>\s*<[^>]+>([^<]+)/i` | **UNCERTAIN — never observed matching** |
| `description` | `<meta name="description">` | — |
| `kind` | from the URL namespace | — |

**Honest caveat:** `memberSince` and `location` are regexes whose target markup was never observed
in the captures. They are **UNCERTAIN** and may return `null` in practice. `SellerProfile.rating` and
`reviewCount` are **hard-coded `null`** — not because ratings don't exist, but because no reliable
extraction was found; returning `0` would be a fabricated number.

A page is treated as *not* a seller page when it has no listing URLs **and** none of
`uporabnik/`, `trgovina/`, `Shrani oglas`, `Oglasi uporabnika` — then `BolhaNotFoundError`.

### Listing hydration

Seller pages give listing **URLs** but no structured listing data (there is no state payload to
hydrate from). `hydrateListingSummaries()` therefore fetches each listing's detail page in turn,
paced by the `HttpClient`, and converts it with `detailToSummary()`. A single unavailable listing is
skipped rather than failing the whole seller lookup.

**Cost: ~1 request per listing, sequentially.** Capped at `LIMITS.maxListings` (500). This is the
heaviest operation in the client and is why `bolha seller` should be used with an explicit `limit`.

### CSS classes are page-type-specific

`EntityList-item` is alive on seller pages even though it is **dead** on `/avto-moto` — the two page
types do not share markup. Do not generalise a selector found on one to the other. See
[[Advertising]] for the same class of problem.

---

## 4. Store pages — still under-verified

| Item | Status |
|---|---|
| `store.html` has no `__INITIAL_STATE__` | **CONFIRMED** |
| Store URLs live at `/trgovina/<slug>`, 773 in the sitemap | **CONFIRMED** |
| Store page HTML structure | **UNCERTAIN** — the captured store page was not verified field-by-field, and the earlier attempt to probe `/trgovina/test-trgovina` and `/trgovina/avto-trgovina` returned **404** (invented slugs) |
| A real store slug from a store-owned listing | **NOT DONE** |

The honest position: `getSeller()` treats `trgovina/*` with the same HTML extraction path as
`uporabnik/*`, and the namespace/URL logic is solid, but **store-specific markup is unverified.**
A real store slug should be taken from a listing whose `owner.isStore === true`. See
[[Known Limitations]] and [[EXISTING_PROJECTS]] §8.3, which reached the same conclusion
independently.

---

## 5. Why this is read-only

`owner.hasMessagingEnabled: true`, `isPhoneVerified: true`, `contactEmail`, `contactWebUrl` and
`address.zipCode` are all present on detail pages — and all of them are **exposed but not used**.
Messaging a seller, favouriting an ad, and editing a listing are all authenticated writes.

See [[Authentication]] for the full out-of-scope list and the ethics position.

---

## 6. Summary table

| Question | Answer | Status |
|---|---|---|
| Seller URL shape | `/uporabnik/<username-slug>/` | CONFIRMED |
| Store URL shape | `/trgovina/<store-slug>` | CONFIRMED |
| How many of each | 37 049 sellers, 773 stores | CONFIRMED |
| State payload on those pages | **none** | CONFIRMED |
| Seller id on a card | numeric string, `profileUrl: null` | CONFIRMED |
| `/uporabnik/<id>` | **404** | CONFIRMED |
| Card → seller profile | **only via the listing detail page** | CONFIRMED |
| Store-specific markup | — | UNCERTAIN |
| `memberSince`, `location` extraction | — | UNCERTAIN |
| Seller rating / review count | hard-coded `null` | by design |

---

## 7. Related notes

- The `owner` object in full: [[Listings]] §2
- robots.txt group structure and what it means here: [[Authentication]]
- Prior art on seller-page parsing: [[EXISTING_PROJECTS]] §8.2