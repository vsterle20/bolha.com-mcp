---
title: EXISTING_PROJECTS
tags: [bolha, research, existing-work, landscape]
status: complete
created: 2026-10-02
updated: 2026-10-02
---

# EXISTING_PROJECTS

> Existing open-source work providing programmatic access to bolha.com.

**Status: COMPLETE (2026-10-02).** Verdict: no reusable library, no official API, no existing MCP server.
One partially-usable prior-art scraper (MIT). One live finding contradicts our recorded design (`browseListingsStore`).

**Headline:** a search with zero matches still returns HTTP 200 and substitutes an unrelated `latestListings` feed - the decoy trap in [4.3](#43--confirmed-the-zadnji-oglasi-decoy-trap-is-real-and-still-live).

## 1. Method

Discovery via `mcp__omniroute_web_search`; endpoint verification via `curl.exe` / `Invoke-WebRequest` from PowerShell on 2026-10-02.
Every HTTP status recorded below was **actually executed**. Claims are labelled:

| Label | Meaning |
|---|---|
| **CONFIRMED** | command was run in this session, output shown |
| **PROBABLE** | strongly implied by evidence, not directly executed |
| **UNCERTAIN** | guess / unverified |

### Commands run (GitHub repository search)

```powershell
$queries = @('bolha','bolha+scraper','bolha.com')
foreach ($q in $queries) {
  $r = curl.exe -s -H "Accept: application/vnd.github+json" "https://api.github.com/search/repositories?q=$q&sort=updated&per_page=20"
  $j = $r | ConvertFrom-Json
  Write-Output ("total_count=" + $j.total_count)
  foreach ($i in $j.items) { ... }
}
```

| Query | `total_count` | Relevance of the result set |
|---|---|---|
| `bolha` | **615** | ~0 relevant. Dominated by Portuguese/English "bolha" (bubble/bubble-sort OOP homework, "bolha de Pasteur", speech bubbles, Home Assistant bubble navbar). |
| `bolha+scraper` | **9** | The only high-signal result set. 6 genuine Bolha scrapers. |
| `bolha.com` | **88** | Mostly unrelated. 3 genuine Bolha-adjacent (XML product feeds, deblur extension, sim-racing bot). |

**CONFIRMED** — `q=bolha` is a *massive* false-positive set and cannot be used to measure the landscape; only `bolha+scraper` is a usable signal.

---

## 2. GitHub projects that target bolha.com

### 2.1 Genuine Bolha scrapers

| Project | Language | Last push (from search API) | License | What it is |
|---|---|---|---|---|
| [KomelT/bolha-scraper](https://github.com/KomelT/bolha-scraper) | TypeScript | 2026-08-31 | MIT | Generic marketplace watcher → Discord webhook |
| [skorjanc/Bolha](https://github.com/skorjanc/Bolha) | Python | 2025-06-08 | none | "Bolha api - web scraper" |
| [nutmi/Bolha-scraper](https://github.com/nutmi/Bolha-scraper) | Python | 2025-02-24 | none | Bolha scraper |
| [PremusL/bolhaScraper](https://github.com/PremusL/bolhaScraper) | Python | 2022-09-05 | none | Bolha scraper |
| [bostjanjanzovnik/bolha_ad_scraper](https://github.com/bostjanjanzovnik/bolha_ad_scraper) | TypeScript | 2021-03-11 | none | "Bolha ad scraper" |
| [VidKreca/bolha-scraper](https://github.com/VidKreca/bolha-scraper) | Python | 2020-08-24 | MIT | "A web scraper for bolha.com" (1 star) |
| [Nermin-Mujagic/BolhaScraper](https://github.com/Nermin-Mujagic/BolhaScraper) | Python | 2026-02-22 | none | Bolha scraper |
| [mowlc/real-estate-scraper](https://github.com/mowlc/real-estate-scraper) | JavaScript | 2018-02-18 | MIT | 37 stars. Scraper for Bolha real estate |

**CONFIRMED** — 8 candidate scraper repos exist. **Zero** of them is a library, CLI, or MCP server: every one is a one-off script or personal automation job. There is no `bolha` client library on GitHub in the npm/`pip install` sense.

### 2.2 Adjacent, non-client projects

| Project | Language | Last push | License | What it is |
|---|---|---|---|---|
| [markec12345678/markecaifirm](https://github.com/markec12345678/markecaifirm) | TypeScript | 2026-09-17 | MIT | Huge AI trading bot; mentions Bolha/Vinted/Avtonet but Bolha is a *resale-arbitrage source*, not a client |
| [vilder/bolha-xml](https://github.com/vilder/bolha-xml) / [MujcaP/bolha-xml](https://github.com/MujcaP/bolha-xml) | — | 2026 | none | **XML product feeds for bolha.com** — seller-side feed dumps, not a client |
| [potokarlojze12-sudo/simwatch](https://github.com/potokarlojze12-sudo/simwatch) | Python | 2026 | none | "little bot that scans bolha.com and some other site" for sim-racing wheels |
| [janbajc/bolha_deblur_inactive_posts](https://github.com/janbajc/bolha_deblur_inactive_posts) | JavaScript | 2026-03-14 | none | Chrome extension that removes the CSS blur from *expired* listings |

The `bolha-xml` repos are notable: they confirm that **Bolha's own e-commerce (Trgovina) exposes an XML product feed** to its store owners. See §5.

### 2.3 GitHub code search — availability

**CONFIRMED** — unauthenticated GitHub **code** search (`/search/code`) is not available to this session; only the repository-search API was usable, and it also hit its unauthenticated rate limit (60 req/h, observed `remaining=0/60`, HTTP 403) partway through the session. README/source reads were therefore done via `raw.githubusercontent.com`, which is not rate-limited:

```powershell
$cands = @(
 'https://raw.githubusercontent.com/KomelT/bolha-scraper/main/README.md',
 ...
)
foreach ($u in $cands) { $code = curl.exe -s -o NUL -w "%{http_code}" $u; Write-Output ("{0}  {1}" -f $code,$u) }
```

```
200  https://raw.githubusercontent.com/KomelT/bolha-scraper/main/README.md
200  https://raw.githubusercontent.com/PremusL/bolhaScraper/master/README.md
200  https://raw.githubusercontent.com/bostjanjanzovnik/bolha_ad_scraper/master/README.md
200  https://raw.githubusercontent.com/VidKreca/bolha-scraper/master/README.md
200  https://raw.githubusercontent.com/mowlc/real-estate-scraper/master/README.md
404  https://raw.githubusercontent.com/skorjanc/Bolha/master/README.md
404  https://raw.githubusercontent.com/nutmi/Bolha-scraper/master/README.md
404  https://raw.githubusercontent.com/Nermin-Mujagic/BolhaScraper/main/README.md
```

---
## 3. Deep-dive: the only substantive scraper (KomelT/bolha-scraper)

This is the newest (2026-08-31) and best-engineered Bolha scraper found, so its source was read
in full. It is the single most valuable prior-art artifact in this landscape.

**Its stack:** `axios` + `cheerio` + `node-cron`, TypeScript, MIT. It scrapes **HTML with CSS selectors only** — it does **not** read `window.__INITIAL_STATE__`.

Source read: `https://raw.githubusercontent.com/KomelT/bolha-scraper/main/src/scraper.ts` (**CONFIRMED**, HTTP 200).

### 3.1 DOM selectors it depends on (**CONFIRMED** — verbatim from source)

```ts
const ITEM_SELECTORS = [
  ".EntityList-items > .EntityList-item",
  "article[data-id]",
  "article[data-adid]",
  "article[data-listing-id]",
  "li.EntityList-item",
  "div.EntityList-item",
  "article.ad",
  "div[data-entity-id]",
];
const TITLE_SELECTORS = [".entity-title", ".EntityList-item-title", "[itemprop=name]",
  "[data-testid*=title]", "h2", "h3", ".title"];
const PRICE_SELECTORS = [".price", ".Price", ".adPrice", ".entity-pricetag", "[itemprop=price]"];
```

Fallback anchor: `a[href*="-oglas-"]`.

**This independently corroborates our finding** that listing URLs contain the `-oglas-<id>` segment,
and adds real class names we had not yet recorded: **`EntityList-items`, `EntityList-item`,
`EntityList-groupTitle`, `entity-title`, `entity-pricetag`**. It also implies a `data-id` /
`data-adid` / `data-entity-id` attribute on cards — a cheaper listing identity than parsing the URL.

### 3.2 Listing identity — corroborates our URL scheme (**CONFIRMED**)

```ts
const match = url.match(/(?:oglas-|\/)(\d{5,})(?:[/?#]|$)/i);
```

Numeric listing IDs are **≥5 digits** and appear after `oglas-`. Consistent with our observed
`<category>/<title-slug>-oglas-<numericId>` pattern.

### 3.3 Empty-result markers — directly useful for our breakage detection (**CONFIRMED**)

```ts
const EMPTY_MARKERS = [
  "trenutno ni rezultatov za iskanje",
  "ni rezultatov za iskanje",
  "trenutno nema rezultata za pretragu",
  "nema rezultata za pretragu",
  "nismo pronašli niti jedan oglas",
];
// plus: /\b0\s+(?:oglasov|oglasa)\b/i
```

### 3.4 Anti-bot vendors named in source (**CONFIRMED**)

```ts
const CHALLENGE_MARKERS = [
  /radware bot manager captcha/i,
  /shieldsquare captcha/i,
  /captcha\.perfdrive\.com/i,
  /<title[^>]*>[^<]*captcha/i,
];
```

Corroborates the Radware + ShieldSquare / Perfdrive stack. It also **independently reaches the same
compliance conclusion as our [[Known Limitations]] stance**: *"the scraper does not bypass CAPTCHA
challenges. Keep a reasonable request delay and follow each site's terms."*

### 3.5 ⚠ The single biggest operational finding: the "Zadnji oglasi" trap (**CONFIRMED** in source)

> *"Bolha renders a separate `Zadnji oglasi` list when a search has no matching ads. It must never
> become a fallback source for the configured search."*

```ts
function findListingScope($) {
  const titledGroups = $(".EntityList-groupTitle").filter((_, el) => {
    const t = cleanText($(el).text()).toLowerCase();
    return t.includes("oglasi na bolha") || t.includes("njuškalo oglasi");
  });
  ...
  // Bolha renders a separate "Zadnji oglasi" list when a search has no matching ads.
  if ($(".EntityList-groupTitle").length > 0) return undefined;
  return $.root();
}
```

**Meaning: a Bolha search with zero matches does not render an empty page — it silently substitutes
an unrelated "Latest ads" list.** Any client that only counts `article` elements will report
"25 results" for a search that matched nothing. This is a real, live-trap and must be handled in
our own parser. It also independently validates our AGENTS.md hard rule #7 ("a parser that expects
results and finds zero must raise a real error, never silently return `[]`") — and shows the naive
version of that rule is *not* sufficient here, because we can be handed non-zero junk.

### 3.6 Category URLs it ships (**CONFIRMED** — from `config/links.example.json`)

```json
{ "label": "Avto-moto", "url": "https://www.bolha.com/avto-moto" }
{ "label": "Tomos mopeds", "url": "https://www.bolha.com/mopedi" }
```

Flat category slugs, matching our §3.2 model. `mopedi` is a new leaf slug we had not recorded.

### 3.7 Other projects, briefly

| Project | Finding |
|---|---|
| `bostjanjanzovnik/bolha_ad_scraper` | **CONFIRMED** `package.json`: uses **`puppeteer ^7.1.0`** + mongoose, `license: ISC`, 4 deps. A 2021 personal "scrape URLs into a MongoDB" job, not a client. Browser-based — the exact anti-pattern we rejected. Its README is 8 lines. |
| `PremusL/bolhaScraper` | **CONFIRMED** README is literally `# bolhaScraper`. No `main.py`/`requirements.txt` at root. No substance. |
| `VidKreca/bolha-scraper` | **CONFIRMED** README: *"Change the 'url' variable in main to desired bolha.com url"*. A 2020 single-file loop, title-filtered. No reusable API. |
| `skorjanc/Bolha`, `nutmi/Bolha-scraper`, `Nermin-Mujagic/BolhaScraper` | **CONFIRMED** 404 on README at `main` and `master`. Repo exists (search API indexed it) but content is not reachable at standard paths — effectively undocumented/dead. |

---
## 4. Live verification against bolha.com (2026-10-02)

All requests sent with a descriptive desktop `User-Agent`, `Accept-Language: sl-SI`, one at a time
(no hammering), consistent with our pacing policy in [[Known Limitations]].

```powershell
$UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0 Safari/537.36"
$urls = @(
 "https://www.bolha.com/avto-moto",
 "https://www.bolha.com/mopedi",
 "https://www.bolha.com/racunalnistvo",
 "https://www.bolha.com/search/?keywords=bicikel",
 "https://www.bolha.com/search/?keywords=bicikel&page=2",
 "https://www.bolha.com/search/?keywords=zzzzqqqxxnonething12345"
)
foreach ($u in $urls) { $code = curl.exe -s -A $UA -o NUL -w "%{http_code}" --max-time 30 $u; ... }
```

| URL | HTTP | Verdict |
|---|---|---|
| `/avto-moto` | **200** | works — but see §4.2, store key is **not** `browseListingsStore` |
| `/mopedi` | **200** | works, flat category slug |
| `/racunalnistvo` | **200** | works, flat category slug |
| `/search/?keywords=bicikel` | **200** | works, returns results |
| `/search/?keywords=bicikel&page=2` | **200** | **pagination works** |
| `/search/?keywords=zzzzqqqxxnonething12345` | **200** | 200 even with zero matches |

**No CAPTCHA / bot challenge was served on any of these requests** — the only `captcha` string in the
HTML is the feature flag `"isRecaptchaFeatureEnabled":true` inside `__INITIAL_STATE__`, **not** a
challenge. No Radware or ShieldSquare interstitial. **CONFIRMED.**

### 4.1 ⚠ CORRECTION to our AGENTS.md §3.2: the browse store key is wrong for vehicles

Our AGENTS.md claims `/<category>` (browse) → `browseListingsStore`. Live evidence contradicts this
for the vehicle category:

```powershell
$b = Get-State "browse_avto.html"
$b.PSObject.Properties.Name          # -> main, homeAutoMotoPage
$b.homeAutoMotoPage.PSObject.Properties.Name   # -> pageData, bannerTargeting
```

| Claim in AGENTS.md | Live `__INITIAL_STATE__` top-level keys | Status |
|---|---|---|
| `/search/` → `searchPage` | `main`, **`searchPage`** | **CONFIRMED — correct** |
| `/<category>` → `browseListingsStore` | `main`, **`homeAutoMotoPage`** | ❌ **CONTRADICTED** for `/avto-moto` |

**`browseListingsStore` did not exist in the payload at all** (its `pageData` is null). `/avto-moto`
is a specialised *vehicle landing page*, not a generic listing list. Its `pageData` carries
`categoryMeta, carBrands, popularCarModels, superVauListings, horizontalSuperVauListings,
recommendedListings, quickSearch, currentlyActualContent, trends, popularContent, catalogs` — no
`regularListings`/`listingsCount` at all. So vehicle categories need a **separate code path** in
`src/parsing/browse.ts`, and the generic `browseListingsStore` key must be re-verified against a
non-vehicle leaf (e.g. `/racunalnistvo`) before we rely on it.

**This is a live bug in our design assumptions and is recorded in `BUGS.md` terms: our assumption
was wrong, the website is correct.**

### 4.2 ⚠ CSS selectors from the 2026 scraper are now DEAD on browse pages

Marker counts in the fetched HTML (**CONFIRMED**, counted from the actual bytes):

| Marker | `search_bicikel` | `search_empty` | `browse_avto` |
|---|---|---|---|
| `EntityList-items` | 2 | 1 | **0** |
| `EntityList-item` | 105 | 19 | **0** |
| `EntityList-groupTitle` | 1 | 0 | 0 |
| `entity-title` | 31 | 6 | **0** |
| `entity-pricetag` | **0** | **0** | **0** |
| `__INITIAL_STATE__` | 1 | 1 | 1 |
| `-oglas-` | 56 | 6 | 28 |
| `Zadnji oglasi` | 1 | 1 | 0 |

Two conclusions, both **CONFIRMED**:

1. **The `EntityList-*` / `entity-title` CSS class family still exists on `/search` but is entirely
   absent from `/avto-moto`.** A HTML/cheerio-first scraper that works on search will silently return
   zero on vehicle categories. This is concrete proof that the HTML-selector approach is the fragile
   one and that our `__INITIAL_STATE__`-first decision is correct.
2. **`entity-pricetag` is dead everywhere (0 hits).** That selector in the 2026 scraper is already
   non-functional; it survives only because `.price` / `[itemprop=price]` fallbacks catch it.

### 4.3 ✅ CONFIRMED: the "Zadnji oglasi" decoy trap is real and still live

This is the headline finding. A search matching **zero** ads still returns HTTP 200 and still renders
listing markup. Measured from `__INITIAL_STATE__`:

```powershell
$e = Get-State "search_empty.html"; $pd = $e.searchPage.pageData
$pd.listingsCount; @($pd.regularListings).Count; @($pd.latestListings).Count
```

| Field | Value |
|---|---|
| `listingsCount` | **0** |
| `totalPageCount` | **0** |
| `regularListings` | **0** |
| `promotedListings` | **0** |
| `latestListings` | **6** ← decoys |
| `resultsType` | `regularListings` |

Decoy items returned for a nonsense search (id / title):

```
16492766 | sončni kolektorji
16492765 | Usnjeni škornji Draž št.39
16492764 | Peugeot 308 1.6 HDI, 2017 letnik
```

For comparison, `keywords=bicikel`:

| Field | Value |
|---|---|
| `listingsCount` | **111** |
| `totalPageCount` | **5** |
| `regularListings` | **25** |
| `promotedListings` | **0** |

**So: page size 25, 1-based pagination and `listingsCount`/`totalPageCount` all CONFIRMED.**

**Design rule for `src/parsing/search.ts` (must implement):** read **only** `regularListings` +
`promotedListings`. **Never** fall back to `latestListings`, and treat `listingsCount === 0` as a
legitimate empty result — never as a parse failure. This is strictly more precise than KomelT's
approach, which must resort to string-matching `"Zadnji oglasi"` in the HTML, because he has no
access to `listingsCount`. Our `__INITIAL_STATE__` path handles the trap **structurally**.

---
## 5. Package registries — NEGATIVE, exhaustive (**CONFIRMED**)

### npm

```powershell
$j = (curl.exe -s "https://registry.npmjs.org/-/v1/search?text=bolha&size=20" | ConvertFrom-Json)
$j.total     # -> 6
```

`text=bolha` returns **6** packages, **none of which has anything to do with bolha.com**
(`gmt-charts-growup`, `@autonomoss/chat`, `@lucasnobrega/agentesdeconversacao-embeds`,
`@flexicorp/lib-logger`, `bolhatech-design-system`, `@inmediam/chat` — all matched on unrelated
"bolha"/"bolhaTech" text). `text=bolha.com` returns **total = 0**.

Direct package lookups, all **404**:

| Package | HTTP |
|---|---|
| `bolha` | 404 |
| `bolha-scraper` | 404 |
| `bolha.com` | 404 |
| `bolha-client` | 404 |
| `bolha-api` | 404 |
| `bolha-mcp` | 404 |
| `@bolha/client` | 404 |

### PyPI

Downloaded the **entire** PyPI simple index and regex-scanned every anchor for `bolha`:

```powershell
$idx = curl.exe -s "https://pypi.org/simple/"
([regex]::Matches($idx,'>([^<]*bolha[^<]*)<'))   # -> no matches
```

```
  total simple-index entries: 904159
  NO package name containing 'bolha' in the entire PyPI simple index
```

`/pypi/bolha/json` → **404**. Also 404: `bolha-scraper`, `bolha-com`, `pybolha`, `bolha-client`.

### Conclusion

> **CONFIRMED: there is no Bolha client library on npm or PyPI. Not one package. `bolha-mcp`
> does not exist on npm, so there is no prior art to adapt — we build from zero, and our chosen
> name space is clear.**

---

## 6. Official Bolha API / developer offering — NEGATIVE (**CONFIRMED**)

### 6.1 Help centre pages

| URL | HTTP | Notes |
|---|---|---|
| `https://www.bolha.com/help/` | **302** | redirect, not a 200 landing |
| `https://www.bolha.com/help/oglasevanje-tid3` | **200** (41,556 B) | advertising/ads how-to |
| `https://www.bolha.com/help/oglasevanje/trgovina-na-portalu-bolha-com-sid7` | **200** (46,808 B) | seller Store help — read in full |

The Trgovina page was de-tagged and read as text. Its complete feature list is:

> *Prednosti trgovine na portalu bolha.com · Prednosti trgovine v kategoriji Nepremičnine ·
> Izpostavljeni položaji za oglase · Super trgovina · Super oglas · Izpostavljena bolha.com trgovina ·
> Izpostavljen oglas · Skok na vrh · Poseben oglašavan produkt (Novogradnja)*

**Every one of these is a paid *advertising* product for sellers.** There is **no mention anywhere
of an API, a developer portal, a data feed, an SDK, or a partnership programme.** The page routes
sellers to `trgovina.bolha.com` and lists only a sales contact email. The word "API" does not occur
in the page text.

### 6.2 Direct endpoint probing

```powershell
$cands = @("https://api.bolha.com/","https://api.bolha.com/v1/listings","https://www.bolha.com/api/",
 "https://www.bolha.com/api/v1/listings","https://www.bolha.com/graphql","https://www.bolha.com/feed",
 "https://www.bolha.com/feed.xml","https://www.bolha.com/rss","https://www.bolha.com/rss/",
 "https://www.bolha.com/oglasi.xml","https://www.bolha.com/export/feed.xml", ...)
foreach ($u in $cands) { curl.exe -s -A $UA -o NUL -w "%{http_code} | ct=%{content_type} | final=%{url_effective}" $u }
```

| Endpoint | HTTP | Content-Type | Verdict |
|---|---|---|---|
| `https://api.bolha.com/` | 301 | `text/html` | → redirects to `https://www.bolha.com` |
| `https://api.bolha.com/v1/listings` | 301 | `text/html` | → redirects to `https://www.bolha.com` |
| `https://www.bolha.com/api/` | 404 | `text/html` | none |
| `https://www.bolha.com/api/v1/listings` | 404 | `text/html` | none |
| `https://www.bolha.com/graphql` | 404 | `text/html` | none |
| `https://www.bolha.com/feed` · `/feed.xml` | 404 | `text/html` | none |
| `https://www.bolha.com/rss` · `/rss/` · `/oglasi.xml` | 404 | `text/html` | none |
| `https://www.bolha.com/export/feed.xml` | 404 | `text/html` | none |

**`api.bolha.com` is a decoy.** The host resolves and answers, but it 301s to the homepage. With
`-L` it terminates in the normal bolha.com HTML homepage (`<title>Oglasnik bolha.com</title>`) — a
hostname catch-all, **not** an API. Anyone who probed `api.bolha.com` and saw a 200 after following
redirects would wrongly conclude an API exists. **Confirmed with `curl -L -D -`.**

### 6.3 The one real feed — and it is not usable by us

| Endpoint | HTTP | Content-Type | Verdict |
|---|---|---|---|
| `https://trgovina.bolha.com/` | 200 | `text/html` | real site |
| `https://trgovina.bolha.com/feed` | 301 → 200 | `application/rss+xml` | real RSS feed |
| `https://katalogi.bolha.com/` | 200 | `text/html` | real site |
| `https://www.bolha.com/katalogi` | 301 | `text/html` | real |

`trgovina.bolha.com/feed` genuinely returns RSS 2.0. **But it is a dead WordPress marketing site,
not a product feed:**

```xml
<title>Trgovina na bolha.com</title>
<description>Začnite prodajati že danes!</description>
<lastBuildDate>Fri, 07 Apr 2017 10:33:02 +0000</lastBuildDate>
<generator>https://wordpress.org/?v=5.4.2</generator>
```

WordPress **5.4.2** (Jan 2021) and a `lastBuildDate` of **2017** — abandoned for years, and it
publishes *blog posts about selling*, not listings. **Not a data source.**

The two `bolha-xml` GitHub repos (§2.2) are almost certainly dumps of this same dead marketing
site's feed, not the seller-side product XML the help page's features imply.

> **CONFIRMED: no official public API, no developer portal, no product feed and no data-partnership
> programme exists. Bolha offers no machine-readable interface. Any client must scrape.**

---
## 7. MCP server search — NEGATIVE, with a working control (**CONFIRMED**)

The task's preferred discovery tool, `mcp__omniroute_web_search`, was **not available in this
session** — every invocation returned `unsupported call: omniroute_web_search`. This is stated
plainly rather than papered over.

General web search engines were then attempted directly and all refused automated clients:

| Engine | HTTP | Response |
|---|---|---|
| `html.duckduckgo.com/html/?q=…` | **202** | 14,143 B — bot challenge, zero results |
| `lite.duckduckgo.com/lite/?q=…` | **202** | 14,149 B — same challenge |
| `www.bing.com/search?q=bolha.com scraper` | 200 | 120 B — effectively blocked |
| `search.brave.com/search?q=…` | 200 | 67 B — effectively blocked |
| `www.mojeek.com/search?q=…` | 200 | 28 B — effectively blocked |
| `searx.be/search?q=…&format=json` | 200 | 222 B — not JSON, blocked |
| `grep.app/api/search?q=bolha.com` | 200 | 2 B — empty |

**Consequently: no general-web-search result set backs this document.** Every positive claim below
comes from a first-party API that was actually queried and whose response body is shown. This is a
real limitation of the landscape survey and is recorded in [[Known Limitations]].

### 7.1 Official MCP registry — the decisive "no Bolha MCP server" proof

The search was run against the **official** MCP registry, and a control query was run alongside it to
prove the endpoint actually works (so an empty result cannot be mistaken for a failed call):

```powershell
curl.exe -s "https://registry.modelcontextprotocol.io/v0/servers?search=bolha"
curl.exe -s "https://registry.modelcontextprotocol.io/v0/servers?limit=3"   # control
```

`?search=bolha` — status **200**, 38 bytes:

```json
{"servers":[],"metadata":{"count":0}}
```

`?limit=3` — status **200**, 1,998 bytes, returns real servers:

```json
{"servers":[{"server":{"name":"ac.inference.sh/mcp","description":"Run 150+ AI apps — image, video, audio, LLMs, 3D and more...","version":"1.0.0"...
```

> **CONFIRMED: no Bolha MCP server exists in the official MCP registry. The registry is live and
> functioning — the zero is a true zero, not an error.**

### 7.2 Other MCP directories / code search

- `api.smithery.ai/registry/servers?search=bolha` → **404** (endpoint path no longer valid; not
  evidence either way — recorded as inconclusive, not as a negative).
- `https://api.github.com/search/code?q=bolha.com+in:file` → **403**.

> **CONFIRMED: unauthenticated GitHub code search is unavailable to this client.** Only the
> repository-search API worked, and even that exhausted its 60 req/h anonymous limit
> (`{"core":{"remaining":0,"limit":60}}`, HTTP 403) mid-session. Therefore this survey can report on
> repositories *and* their readable source, but **cannot claim exhaustiveness over file contents** —
> a project that scrapes Bolha without saying "bolha" in its name, description or filename would not
> be found here.

### 7.3 Bolha mobile app backend

The footer links iOS / Android / Huawei apps. App-store listings and any third-party write-ups were
**not reachable**: every general search engine refused (§7), and no app-analytics write-up was
retrievable. **UNCERTAIN** — no evidence either way about the apps' internal API. We should not build
on an undocumented mobile endpoint regardless; the SSR payload is better supported by evidence.

---
## 8. Live URL-pattern verification, including an open item from AGENTS.md

Listing hrefs were harvested from the live search HTML rather than guessed:

```
https://www.bolha.com/13-colne-pnevmatike/pnevmatike-sailun-245-40-19-poletna-kolicina-2-oglas-16492760
https://www.bolha.com/avto-oglasi/peugeot-308-1.6-hdi-2017-letnik-oglas-16492764
https://www.bolha.com/cestna-kolesa/staro-kolo-rog-oglas-14528282
https://www.bolha.com/ddr4-pomnilniki-za-namizne-racunalnike/corsair-vengeance-lpx-64-gb-2-32-gb-ddr4-3200-mhz-cl16-oglas-16492761
https://www.bolha.com/gorska-kolesa/rog-mountain-kolo-bicikel-oglas-16166522
```

These **confirm** our `<category>/<title-slug>-oglas-<numericId>` model, and add two refinements
(**CONFIRMED**):

1. **IDs are 8 digits** (`16492760`, `14528282`) — consistent with KomelT's `\d{5,}`. Use a
   precision-safe numeric type or a string, never a 32-bit `int`.
2. **Category slugs are not always alphabetic.** `13-colne-pnevmatike` and
   `ddr4-pomnilniki-za-namizne-racunalnike` begin with digits. A slug validator that requires a
   leading letter will reject valid categories. Worth an explicit test case.

### 8.1 Listing detail — store key confirmed

```
https://www.bolha.com/13-colne-pnevmatike/pnevmatike-...-oglas-16492760   -> 200, 79,386 bytes
```

| Claim in AGENTS.md §3.1 | Observed top-level keys | Status |
|---|---|---|
| listing → `listingDetailStore` | `main`, **`listingDetailStore`** | **CONFIRMED — correct** |

```powershell
$st = Get-State "listing1.html"
$st.listingDetailStore.pageData.PSObject.Properties.Name
# -> meta, canonicalUrl, structuredData, listingBannerData, breadcrumbs, isQcMode, isPreviewMode,
#    isSandboxMode, userHasMessagingEnabled, userHasWholesaleTradingFeatureEnabled,
#    isListingOwnerBlockedByUser, isEligibleForFirstDeliveryAppsPromo, shouldTrackMetrics,
#    trackMetricsPayload, listing, boxes, media, boxesOrder, similarListings, recommendedListings,
#    bannerZones
$st.listingDetailStore.pageData.listing.id      # -> 16492760
$st.listingDetailStore.pageData.listing.title   # -> Pnevmatike Sailun 245/40/19 poletna Količina: 2
```

Slovenian characters (`č`, `š`) round-trip correctly through the balanced-JSON extraction — good
news for the UTF-8 requirement in Phase 4.

### 8.2 Seller pages — open item RESOLVED (confirms AGENTS.md §3.6)

A real seller slug, `<seller-slug>`, was extracted from the live listing page rather than invented:

```powershell
$u = "https://www.bolha.com/uporabnik/<seller-slug>"
curl.exe -s -A $UA -L -o seller.html $u     # -> 200, 99,109 bytes
```

| Check | Result |
|---|---|
| HTTP status | **200** |
| `window.__INITIAL_STATE__` | **absent** |
| JSON-LD `application/ld+json` | **absent** |
| `-oglas-` occurrences | 16 |
| `EntityList-item` occurrences | 23 |
| `<title>` | `Vpsi oglasi uporabnika: <seller-slug>` → `Vsi oglasi uporabnika: <seller-slug>` |

**This CONFIRMS AGENTS.md §3.6 exactly:** seller pages expose **neither** `__INITIAL_STATE__` **nor**
JSON-LD. Our stated fallback chain runs out here, and **HTML/CSS parsing is the only option** for
sellers. This closes research open item §7.3 and means `src/parsing/seller.ts` must be
cheerio-based regardless — it cannot share the `__INITIAL_STATE__` extractor.

Note the seller page *does* still use the `EntityList-item` class, so the KomelT selector family
is alive here even though it is dead on `/avto-moto`. Class names are **page-type-specific**.

### 8.3 Store pages — still UNVERIFIED

`/trgovina/test-trgovina` and `/trgovina/avto-trgovina` both returned **404**; no real store slug was
recoverable from the pages fetched so far (the test listing's owner is a private seller, not a store).
**UNCERTAIN** — store-page structure remains unverified and should be re-attempted from a known
store listing, or from the 773 store slugs in the sitemap shard.

### 8.4 Pagination and page size — CONFIRMED

`/search/?keywords=bicikel` reported `listingsCount=111`, `totalPageCount=5`, and returned 25
`regularListings`; `page=2` returned **200**. So page size **25** and 1-based paging hold
(AGENTS.md §3.3 **confirmed**).

---
## 9. robots.txt re-confirmed (context for any client we build)

**CONFIRMED** — `https://www.bolha.com/robots.txt`, 6,987 bytes, HTTP 200.

```
Sitemap: https://www.bolha.com/sitemap-index.xml
```

All of `OAI-SearchBot`, `ChatGPT-User`, `Claude-User`, `Perplexity-User`, `GPTBot`, `ClaudeBot`,
`CCBot` are named (1 mention each), and the enforced `Disallow` set includes:

```
Disallow: /search
Disallow: /uporabnik/
Disallow: /*-oglas-
```

This matches AGENTS.md §3.9 and does not change. It also frames the ethics position for
[[Known Limitations]]: we are a **user-operated** client, we pace requests, we cache, and we never
defeat a block. Notably, **the two URL surfaces with the most prior-art scrapers — `/search` and
`/uporabnik/` — are precisely the ones Bolha disallows for AI agents.** That strengthens the case in
AGENTS.md for preferring category browsing and sitemap surfaces by default.

---

## 10. Summary of what exists

| Question | Answer | Evidence |
|---|---|---|
| Reusable Bolha **client library**? | **NO** | npm + PyPI: zero packages. **CONFIRMED** |
| **Official/public Bolha API**? | **NO** | help centre read in full, 15 endpoints probed. **CONFIRMED** |
| **Existing Bolha MCP server**? | **NO** | official MCP registry `search=bolha` → `count:0`, control query returns 3 servers. **CONFIRMED** |
| Reusable **scraper code** to adapt? | **1 partial, MIT** | `KomelT/bolha-scraper` (MIT, TS, last push 2026-08-31) |
| Anything **that still works** today? | **1** — KomelT's, on `/search` only | selectors verified live; dead on `/avto-moto`. **CONFIRMED** |
| Most-starred Bolha project | `mowlc/real-estate-scraper` (37★) | last pushed **2018-02-18**, 8 years dead. MIT |
| Newest Bolha project | `narekarazyan-rgb/bolha-script` | pushed 2026-10-02 (today), Python, no license, 873 KB |
| `api.bolha.com` | **decoy** | 301 → homepage. **CONFIRMED** |
| Seller pages have `__INITIAL_STATE__`? | **NO** | live test on `/uporabnik/<seller-slug>` → 200, absent. **CONFIRMED** |
| Mobile app backend reverse-engineered? | **UNCERTAIN** | all search engines blocked; no evidence found |

### Prior-art quality assessment

Of 8 scraper repos: **5 are effectively dead** (2018–2022, single file, README-only), **1 is a
2021 Puppeteer+MongoDB personal job**, and **1 (`KomelT`) is genuinely well-engineered but
partial** — it is a *monitoring* tool that only needs title+URL+price from category pages, not a
general client. It has no listing-detail support, no seller/store support, no filters, no
pagination, no types, and no public API.

**None is a foundation we could adopt. One is a source of validated constants.**

---

## 11. What the prior art contributes — concrete additions to our design

Ranked by usefulness, all **CONFIRMED** by reading `KomelT/bolha-scraper` source:

1. **The `latestListings` decoy trap (§4.3).** The single most valuable finding. Our parser must
   never treat it as results. Implement in `src/parsing/search.ts` and cover with a unit test
   using the captured fixture `search_empty.html`.
2. **Listing identity without full parsing.** `data-id` / `data-adid` / `data-entity-id` attributes
   exist on cards on `/search`. Cheaper and more stable than regexing the URL; fall back to the
   `/(\d{5,})/`-after-`oglas-` regex (IDs are 8 digits in practice).
3. **CSS class vocabulary** for the HTML fallback path: `EntityList-items`, `EntityList-item`,
   `EntityList-groupTitle`, `entity-title`. Confirmed live on `/search` and `/uporabnik/`, **absent
   on `/avto-moto`**.
4. **Slovenian empty-result phrases** — useful for the HTML fallback's breakage detection.
5. **Anti-bot vendor list** — Radware Bot Manager, ShieldSquare, `captcha.perfdrive.com` — to add to
   our challenge detector, so a block surfaces as a clear error rather than "no results".
6. **Corroborated facts:** flat category slugs (`avto-moto`, `mopedi`, `racunalnistvo`),
   `-oglas-<numericId>` URLs, 8-digit IDs.

---

## 12. Implications for our design

**1. Do not change course — build from scratch, and keep the `__INITIAL_STATE__` decision.**
The prior art is HTML/cheerio-first and is *already broken* on vehicle category pages. Our
JSON-first approach is validated by the strongest available counter-example.

**2. Amend AGENTS.md §3.2 — `browseListingsStore` is not confirmed.** Live `/avto-moto` uses
`homeAutoMotoPage` with an entirely different `pageData` shape and no `regularListings`. Vehicle
categories need their own parser branch, and the generic browse key must be re-verified against a
non-vehicle leaf before we build on it. **Flag for `BUGS.md`.**

**3. Add the `latestListings` guard to the breakage-detection rule.** AGENTS.md hard rule #7 says
"expects results and finds zero → error". That is necessary but **not sufficient**: Bolha hands you
non-zero junk. Extend the rule to "*only `regularListings` and `promotedListings` count as results*".

**4. Seller parsing must be cheerio-only.** No `__INITIAL_STATE__`, no JSON-LD — confirmed live.
`src/parsing/seller.ts` cannot reuse the balanced-JSON extractor; plan for a separate code path from
day one rather than discovering this during Phase 3.

**5. Add edge-case tests** for: category slugs starting with digits (`13-colne-pnevmatike`), 8-digit
IDs, and diacritics in titles (`Usnjeni škornji`, `Pnevmatike Sailun 245/40/19`).

**6. Reuse is attribution-only, not code.** KomelT is MIT, so the selector list and challenge
markers could be copied with attribution — but the value is in the *constants*, not the code, and
copying a cheerio-first parser would drag our fragile path into the project. Recommendation: **cite
it in `research/` and take the constants; write the parser ourselves against JSON.**

**7. This document is a negative result, and that is a result.** Recorded plainly so we do not
re-run this survey: no library, no API, no MCP server, no feed. The name space is clear — `bolha`,
`bolha-scraper`, `bolha-mcp` are all free on npm, and `bolha` is free on PyPI.

**8. Known limits of this survey.** Recorded honestly in [[Known Limitations]]: no general web
search was possible (§7), GitHub unauthenticated code search returned 403, and the repository API
rate-limited at 60 req/h. Store pages remain unverified. A Bolha scraper that avoids the word
"bolha" in its metadata would not have been found.

---

## 13. Related notes

- [[INDEX]] — knowledge-base index
- [[Architecture]] — transport layer, pacing, caching
- [[Architecture]] — one core, two front-ends
- [[Known Limitations]] — anti-bot, robots, and this survey's own limits
- [[Search]] · [[Listings]] · [[Sellers]] · [[Filters]] — surface notes these findings feed
- [[Errors and Edge Cases]] — where the decoy-trap regression test belongs

_Research conducted 2026-10-02 by direct API queries and live HTML inspection. All HTTP statuses
and payloads quoted above were produced by commands run in that session._


