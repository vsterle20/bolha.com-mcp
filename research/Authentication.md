---
title: Authentication
tags: [bolha, auth, ethics, robots, compliance, scope]
status: complete
updated: 2026-10-02
---

# Authentication

> What authentication surfaces exist on Bolha, what this client deliberately does **not** do, and the
> ethics/compliance position this project takes.
> Related: [[INDEX]] · [[Sellers]] · [[Advertising]] · [[Known Limitations]]

---

## 1. What exists on Bolha

**CONFIRMED** — these routes are present in the site's router (`research/raw/app.js` route table)
and are publicly reachable.

| Route | Purpose |
|---|---|
| `/prijava/` | login |
| `/registracija/` | registration |
| `/objava-oglasa` | post a listing |
| `/prijava/2fa` (`2fa_login`) | two-factor step |
| `/odjava` (`logout`) | logout |
| `/pozabljeno-geslo` (`passwordResetRequest`) / `passwordResetConfirm` | password reset |
| user area: `userDashboard*`, `userMessages*`, `userSavedAds`, `userAllAdsStore`, `userExpiredAdsStore`, `userSoldAdsStore` | account surfaces |
| `userEscrow*`, `userPushUp*`, `businessUserAnalytics` | seller/business surfaces |
| `listingSubmit`, `listingEdit`, `listingRenew`, `adSubmit`, `adEdit` | authenticated listing lifecycle |

The router also reveals three distinct **registration flows**, gated by a feature flag
(`isDecoupledUserRegistrationEnabled`):

- `register` — legacy generic
- `registerBuyer` — buyer
- `registerSeller` — seller
- `registerStore` — business/store

**CONFIRMED: there is no developer API, no OAuth surface and no API-key mechanism.** `api.bolha.com`
301-redirects to the homepage; the help centre offers no programmatic access. See
[[EXISTING_PROJECTS]] §6 for the full negative result.

---

## 2. What this client does: **read-only, unauthenticated**

The client's position is one sentence from the project contract:

> **Do not automate sending messages, publishing, deleting or account changes during testing without
> explicit authorisation.**

So there is no login, no session, no cookie jar, no token storage, and **no code path that could
perform a write** — not just "writes are disabled by default".

| Never implemented | Why |
|---|---|
| login / registration | out of scope until authorised |
| favourites ("Shrani oglas") | a write against the user's account |
| messaging a seller | a write; irreversible from our side |
| publishing / editing / renewing a listing | a write |
| reporting a listing | a write |
| comparing saved listings | needs a saved-items account state |
| pushing ("izpostavitev") an ad | a payment |

`BolhaClient`'s own docstring states it: *"The client is read-only by design. Write operations
(favourites, messaging, publishing) require an authenticated session and are deliberately out of
scope until the user authorises them."*

Session state would live in `.bolha/` if it were ever added — which is gitignored, so no cookie or
token could reach the repository. **No secrets or cookies are in git.** Fixtures under
`tests/fixtures/` are sanitised payloads.

---

## 3. Protected data that is exposed but deliberately unused

The listing detail payload hands us personal data. We expose what a shopper would already see
publicly and nothing more.

| Field | Handling |
|---|---|
| `owner.address` (`region`, `town`, `zipCode`, `country`) | exposed on `SellerSummary.address` — this is Bolha's own public seller location |
| `owner.isPhoneVerified` | exposed |
| `owner.hasMessagingEnabled` | exposed as a flag; **we never act on it** |
| `owner.contactEmail`, `contactWebUrl`, `additionalContact` | exposed only when Bolha publishes them; never used to contact anyone |
| `coordinates` | exposed, with `isApproximateLocationOnMap` preserved so the caller knows Bolha fuzzed it |

Phone numbers are **never** present in the payloads we parse and are never extracted from HTML.

---

## 4. robots.txt — the AI-crawler policy

**CONFIRMED** by fetching `https://www.bolha.com/robots.txt` (HTTP 200, **6 987 bytes**) on
2026-10-02 — see the full verbatim blocks in §4.1. Bolha serves **explicit per-bot rules for AI
crawlers**, and the structure matters more than the summary usually given.

### 4.1 The four groups that matter, verbatim

**Group 1 — `User-agent: *`** (every well-behaved bot, 25 rules):

```
Disallow: /search
Disallow: /hitro-iskanje
Disallow: /brza-pretraga
Disallow: /compare-ads
Disallow: /contact-us
Disallow: /report-ad/
Disallow: /posalji-lozinku
Disallow: /poslji-geslo
Disallow: /ccap
Disallow: /papi/
Disallow: /oau
Disallow: /util_scripts
Disallow: /static/js/v
Disallow: /payprotect/ponuda/
Disallow: /*ctl=browse_ads
Disallow: /*ctl=show_saved_ads
Disallow: /*ctl=compare_ads
Disallow: /*ctl=contact
Disallow: /*ctl=seller_contact
Disallow: /*ctl=report_ad
Disallow: /image-80x60  /image-w185  /image-165x100
Disallow: /image-140x140  /image-VL  /image-w620
```

**This is the load-bearing fact: `/search` is disallowed for `*` — i.e. for every crawler,
not only AI ones.**

**Group 2 — search/answer engines** (`OAI-SearchBot`, `Claude-SearchBot`, `PerplexityBot`,
`MistralAI-Index`, `Meta-WebIndexer`, `YouBot`): the whole `*` set **plus**
`/prijava`, `/registracija/`, `/predaja-oglasa`, `/objava-oglasa`, `/moje-nj`, `/moja-bo`,
`/moje-fi`, **`/uporabnik/`**, `/korisnik/`, `/slicni-oglasi/`, `/podobni-oglasi/`.

**Group 3 — training crawlers** (`GPTBot`, `ClaudeBot`, `anthropic-ai`, `Claude-Web`, `CCBot`,
`Meta-ExternalAgent`, `Google-Extended`, `Applebot-Extended`, `Google-CloudVertexBot`, `Bytespider`,
`cohere-training-data-crawler`, `cohere-ai`, `AI2Bot`, `ChatGLM-Spider`): everything from group 2
**plus `Disallow: /*-oglas-`** — the entire listing-detail route.

**Group 4 — user-triggered AI assistants** (`ChatGPT-User`, `Claude-User`, `Perplexity-User`,
`MistralAI-User`, `Meta-ExternalFetcher`, `Gemini-Deep-Research`, `DuckAssistBot`, `Amazonbot`):
the `*` set plus `/prijava`, `/registracija/`, `/predaja-oglasa`, `/objava-oglasa`, `/moje-nj`,
`/moja-bo`, `/moje-fi`.

### 4.2 Two corrections to how this is usually summarised

These are the details that get flattened, so they are worth being precise about:

1. **`/uporabnik/` and `/*-oglas-` are NOT in the `*` group, and NOT in the group that contains
   `ChatGPT-User`.** They are disallowed for the search-engine group (2) and the training-crawler
   group (3) only. A widely-repeated summary — including the one in this project's own
   `EXISTING_PROJECTS.md` §9 — implies `ChatGPT-User` is blocked from `/uporabnik/` and
   `*-oglas-`. Reading the file, it is not: `ChatGPT-User` gets the same rules as `*`, plus the
   account routes. **The practical conclusion is the same** (those routes are hard to want at
   scale), but the stated reason was wrong.
2. **`/*-oglas-` is only in the training-crawler group.** It is the single most significant rule
   in the file for this project, and it targets exactly the training use case: *no training crawler
   may fetch listing detail pages.*

### 4.3 What this means for a user-operated client

| Route | Crawler (`*`) | `ChatGPT-User` | Training crawlers |
|---|---|---|---|
| `/search` | disallowed | disallowed | disallowed |
| `/uporabnik/` | allowed | allowed | disallowed |
| `/<cat>/<slug>-oglas-<id>` | allowed | allowed | disallowed |
| `/<category>` browse | allowed | allowed | allowed |
| sitemaps | allowed (`Sitemap:` declared) | allowed | allowed |

That table is the honest basis for this project's position, and it is a stronger one than "we're
disallowed everywhere". Bolha's rules are **drawn along the training/assistant axis**: block
training crawlers from listing pages, and block *every* crawler from `/search`.

---
## 5. The ethics position — stated honestly

This is a **user-operated** client: a human, or their own AI assistant, using Bolha on their own
behalf. It is **not** a training crawler and not a bulk re-publisher. Concretely:

| We do | We do not |
|---|---|
| serve one user, interactively | crawl for training data |
| pace requests (≥350 ms apart, ≤3 concurrent) | fetch sitemaps in a tight loop |
| cache aggressively (categories 6 h, search 60 s) | hammer endpoints for "completeness" |
| send a descriptive, honest `User-Agent` | impersonate a browser or a crawler we are not |
| prefer category browsing and sitemap surfaces over `/search` where equivalent | deliberately route around a robots rule |
| stop and surface a block | defeat a block, CAPTCHA or challenge |

Default `User-Agent`:

```
bolha-cli/0.1 (+https://github.com/bolha-client; user-operated Bolha.com client)
```

`HttpClient.looksBlocked()` scans an otherwise-200 response for challenge markers (`captcha`,
`preveri da si človek`, `are you a robot`, `access denied`, `robot check`, `cloudflare`, `blocked`,
`zablokiran`) and raises `BolhaBlockedError`:

> *"Bolha served a bot-protection or challenge page instead of content. This tool will not attempt
> to bypass it."*

**We never attempt to defeat a block.** That is a hard rule, not a policy preference.

### The uncomfortable part, stated rather than hidden

`/search` — the single most-used endpoint in this client, and the one with the most prior-art
scrapers (see [[EXISTING_PROJECTS]]) — is **disallowed for `User-agent: *`**, i.e. for every crawler
including AI assistants. That is a harder fact than "AI crawlers are blocked somewhere": the search
endpoint is off-limits to crawls generally.

Our position:

1. Bolha's robots.txt governs **crawlers**. A user-operated tool acting for one user on that user's
   instruction is a different activity, and pretending otherwise would be dishonest in the other
   direction.
2. **But we do not lean on that reading as a licence.** `/search` remains the endpoint behind
   `bolha search`, and the project records that as a tension rather than resolving it by assertion.
   Where an equivalent exists, we prefer category browsing and the sitemaps, which Bolha *does*
   publish and *does* allow (§4.3).
3. Regardless of interpretation, the project's own rules are stricter than the minimum: low
   concurrency, pacing, caching, no evasion, no bulk republishing.
4. **This is documented in the README as an explicit position**, not buried. A user who disagrees
   with our interpretation has the facts needed to decide for themselves.
5. If Bolha starts rejecting our requests, that is a **limitation to document**, not a problem to
   engineer around.

---

## 6. Session state — the design, deferred

If and when authentication is authorised, the constraints are already fixed:

| Constraint | Rationale |
|---|---|
| Session state lives in `.bolha/` | gitignored; no cookie can reach the repo |
| No hardcoded credentials, ever | project hard rule #4 |
| Cookies are opaque to the client | passed as `HttpClient` headers, never parsed into public types |
| Write operations get their own client methods | not bolted onto read methods behind a flag |
| Every write is dry-run-able | hard rule #5 |

None of this is implemented. Recording it now prevents a future contributor from inventing
something inconsistent.

---

## 7. Related notes

- What the client exposes from seller payloads: [[Sellers]] §5
- Rate limiting, retries, blocking detection: [[Architecture]] §6
- The negative result on any official API: [[EXISTING_PROJECTS]] §6
- Honest gaps, including the unverified robots claims: [[Known Limitations]]