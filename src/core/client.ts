/**
 * The Bolha client: the single public surface shared by the CLI and the MCP server.
 *
 * Every method returns typed, structured data. No method returns raw HTML, and no
 * Bolha-internal identifier (numeric category ids, bracketed query keys) leaks
 * into the interface unless the caller explicitly asks for it.
 *
 * The client is read-only by design. Write operations (favourites, messaging,
 * publishing) require an authenticated session and are deliberately out of scope
 * until the user authorises them; see AGENTS.md 2.5.
 */

import { BolhaCache, cacheKeyForUrl, type CacheKind } from './cache.js';
import {
  BolhaInvalidArgumentError,
  BolhaLimitError,
  BolhaNotFoundError,
  BolhaParentCategoryError,
  BolhaParseError,
  BolhaSiteChangedError,
} from './errors.js';
import { HttpClient, type HttpClientOptions } from './http.js';
import { categoryUrl, normaliseSlug, searchUrl, type Params } from './url.js';
import { REGION_CENTRES, getRegionCentre } from './regions.js';
import { extractInitialState, getStore, tryExtractInitialState } from '../parsing/state.js';
import {
  toCategories,
  toCategory,
  toFilterDefinitions,
  toListingDetail,
  toLegacyListingDetail,
  toListingPage,
  toSortOptions,
  toBreadcrumbs,
} from '../parsing/normalise.js';
import type {
  BrowseOptions,
  Category,
  CategoryDetail,
  CategoryFacet,
  LocationFacet,
  LocationCategory,
  FilterDefinition,
  FilterQuery,
  ListingDetail,
  ListingPage,
  SearchOptions,
  SellerProfile,
  LocalitySearchPage,
  SortOrder,
  SortOption,
} from '../types/index.js';

/** Bolha returns 25 listings per page. Confirmed in AGENTS.md 3.3. */
export const BOLHA_PAGE_SIZE = 25;

/**
 * Hard safety caps so an AI agent cannot accidentally request an unbounded crawl.
 * These are limits on *our* client, not on Bolha.
 */
export const LIMITS = {
  /** Max listings returned by a single call. */
  maxListings: 500,
  /** Max pages a single call will walk. */
  maxPages: 20,
  /** Highest page number a caller may request directly. */
  maxPage: 100,
  /** Max listings a category tree expansion will return. */
  maxCategoryNodes: 5000,
} as const;

export interface BolhaClientOptions extends HttpClientOptions {
  /** Disable the disk cache entirely. */
  cache?: boolean;
  /** Directory for the file cache. */
  cacheDir?: string;
  /**
   * How strictly to validate that a page yielded what it should have.
   * 'strict' raises SITE_CHANGED when a non-empty page parses to zero listings.
   */
  strictness?: 'strict' | 'lenient';
}

interface StateShape {
  main?: unknown;
  searchPage?: unknown;
  browseListingsStore?: unknown;
  listingDetail?: unknown;
  listingDetailStore?: unknown;
  homePage?: unknown;
}

export class BolhaClient {
  readonly http: HttpClient;
  private readonly cache: BolhaCache;
  private readonly strictness: 'strict' | 'lenient';

  constructor(options: BolhaClientOptions = {}) {
    this.http = new HttpClient(options);
    this.cache = new BolhaCache({
      enabled: options.cache !== false,
      ...(options.cacheDir ? { dir: options.cacheDir } : {}),
    });
    this.strictness = options.strictness ?? 'strict';
  }

  // ---------------------------------------------------------------- search ---

  /**
   * Search Bolha.
   *
   * `limit` walks multiple pages as needed and returns everything gathered, so a
   * caller asking for 50 results gets 50 rather than being silently capped at 25.
   */
  async search(options: SearchOptions = {}): Promise<ListingPage> {
    const { limit, page, ...rest } = options;

    // An empty query would silently become an unfiltered browse of everything,
    // which is both slow and not what the caller asked for.
    if (rest.query !== undefined && rest.query.trim() === '') {
      throw new BolhaInvalidArgumentError(
        'Search query must not be empty. Use browseCategory() to list a category without a text search.',
        { details: { query: rest.query } },
      );
    }

    const target = this.resolveSearchLimit(limit, page);

    // Map every option explicitly. Spreading `...rest` relied on searchUrl()
    // accepting SearchOptions verbatim, but its parameter names differ
    // (keywords vs query), so price and conditions were silently dropped and the
    // search degraded to an unfiltered one.
    const firstUrl = searchUrl({
      ...(rest.query !== undefined ? { keywords: rest.query } : {}),
      ...(rest.categoryId !== undefined ? { categoryId: rest.categoryId } : {}),
      ...priceBounds(rest),
      ...(rest.conditions !== undefined ? { conditions: rest.conditions } : {}),
      ...(rest.sort !== undefined ? { sort: rest.sort } : {}),
      ...(rest.geo !== undefined ? { geo: rest.geo } : {}),
      ...(rest.adsWithImages !== undefined ? { adsWithImages: rest.adsWithImages } : {}),
      ...(rest.dontMatchAdDescription !== undefined
        ? { dontMatchAdDescription: rest.dontMatchAdDescription }
        : {}),
      ...(rest.isOnlinePaymentEnabled !== undefined
        ? { isOnlinePaymentEnabled: rest.isOnlinePaymentEnabled }
        : {}),
      ...(rest.webshopProductLink !== undefined ? { webshopProductLink: rest.webshopProductLink } : {}),
      ...(rest.extraParams !== undefined ? { extraParams: rest.extraParams } : {}),
      ...(page !== undefined ? { page } : {}),
      base: this.http.baseUrl,
    });

    const first = await this.fetchListingPage(firstUrl, 'searchPage', 'search');
    if (target.remaining <= first.listings.length || first.totalPages <= first.page) {
      return this.clamp(first, target.cap);
    }

    return this.walkPages(first, target, rest, 'search');
  }

  // -------------------------------------------------------- category browse ---

  /** Browse a category by slug (e.g. "avto-oglasi", "racunalnistvo/graficne-kartice"). */
  async browseCategory(slug: string, options: BrowseOptions = {}): Promise<ListingPage> {
    let normalised = normaliseSlug(slug);
    if (!normalised) throw new BolhaInvalidArgumentError('A category slug or URL is required.');

    // A region/locality may be passed separately or already folded into the path.
    const { limit, page, region, locality, ...rest } = options;
    const scope = await this.resolveLocationScope(normalised, { region, locality });
    if (scope.path) normalised = scope.path;

    const target = this.resolveSearchLimit(limit, page);

    // Where the category has no locality path we fall back to a radius around the
    // region centre. Explicit coordinates, when given, take precedence: the caller
    // asked for a specific place, and silently overriding it with the region
    // centroid would answer a different question than the one asked.
    let geo = rest.geo;
    if (scope.geo) {
      const hasExplicitPoint = rest.geo?.latitude !== undefined && rest.geo?.longitude !== undefined;
      if (hasExplicitPoint) {
        geo = { ...scope.geo, ...rest.geo };
      } else {
        geo = { ...rest.geo, ...scope.geo };
      }
    }

    const firstUrl = categoryUrl({
      slug: normalised,
      ...priceBounds(rest),
      ...rest,
      ...(geo !== undefined ? { geo } : {}),
      ...(page !== undefined ? { page } : {}),
      base: this.http.baseUrl,
    });

    const first = await this.fetchListingPage(firstUrl, 'browseListingsStore', 'browse');
    if (target.remaining <= first.listings.length || first.totalPages <= first.page) {
      return this.clamp(first, target.cap);
    }
    return this.walkPages(first, target, { ...rest, ...priceBounds(rest), geo, slug: normalised }, 'browse');
  }

  // -------------------------------------------------------------- listings ---

  /**
   * Fetch a single listing.
   *
   * @param ref a full URL, a root-relative path, or a bare numeric listing id.
   * @throws BolhaNotFoundError when the listing does not exist.
   * @throws BolhaParseError when the id exists but the page has no listing payload.
   */
  async getListing(ref: string | number, options: { signal?: AbortSignal } = {}): Promise<ListingDetail> {
    const url = this.resolveListingUrl(ref);

    let response;
    try {
      response = await this.http.get(url, {
        ...(options.signal ? { signal: options.signal } : {}),
      });
    } catch (error) {
      if (isNotFound(error)) {
        throw new BolhaNotFoundError(`No Bolha listing found at ${url}.`, {
          details: { url, ref: String(ref) },
          cause: error,
        });
      }
      throw error;
    }

    // A malformed state is a parse error, not evidence that the listing store is absent.
    const state = response.html.includes('window.__INITIAL_STATE__=')
      ? extractInitialState<StateShape>(response.html, response.url)
      : null;
    const storeName = state?.listingDetail ? 'listingDetail' : 'listingDetailStore';
    if (!state || !state[storeName]) {
      const legacy = toLegacyListingDetail(response.html, response.url);
      if (legacy && String(legacy.id) === url.match(/-oglas-(\d+)(?:[/?#]|$)/)?.[1]) return legacy;
      const reason = detectMissingListing(response.html, url);
      throw reason;
    }

    const store = getStore<{ pageData: unknown }>(state as Record<string, unknown>, storeName, url);
    try {
      return toListingDetail(store.pageData, url);
    } catch (error) {
      throw new BolhaParseError(`Bolha returned a listing page we could not interpret: ${url}`, {
        details: { url },
        cause: error,
      });
    }
  }

  /**
   * Get the top-level categories from the homepage payload.
   * Cheap, and cached for hours because the top-level tree is stable.
   */
  async getTopCategories(options: { signal?: AbortSignal } = {}): Promise<Category[]> {
    return this.cache.remember('categories:top', 'categories', async () => {
      const response = await this.http.get('/', options.signal ? { signal: options.signal } : {});
      const state = extractInitialState<StateShape>(response.html, response.url);
      const home = (state as Record<string, unknown>)['homePage'] as { categories?: unknown } | undefined;
      const main = (state as Record<string, unknown>)['main'] as
        | { mainNavigationCategories?: unknown }
        | undefined;

      const fromHome = toCategories(home?.categories);
      if (fromHome.length > 0) return fromHome;
      return toCategories(main?.mainNavigationCategories);
    });
  }

  /**
   * Get a category's full detail: its own metadata, its position in the tree,
   * its subcategories, its listing counts and its available filters.
   */
  async getCategory(
    ref: string | number,
    options: { signal?: AbortSignal; includeFilters?: boolean } = {},
  ): Promise<CategoryDetail> {
    const slug = typeof ref === 'number' ? null : normaliseSlug(ref);
    const url = slug ? `/${slug}` : `/category-by-id/${ref}`;

    const response = await this.http.get(url, options.signal ? { signal: options.signal } : {});
    const state = tryExtractInitialState<StateShape>(response.html);
    const store = ((state as Record<string, unknown> | null)?.['browseListings'] ?? (state as Record<string, unknown> | null)?.['browseListingsStore']) as
      | { pageData?: Record<string, unknown> }
      | undefined;

    if (!store?.pageData) {
      // A top-level category (e.g. /avto-moto) is a marketing landing page served
      // from a different store, so there is no browse pageData to read. That is a
      // different situation from a genuine parse failure, and deserves a different
      // error: this one is actionable by the caller.
      const landing = landingPageFrom(state as StateShape, url);
      if (landing) {
        throw new BolhaParentCategoryError(
          `"${url}" is a top-level category landing page and has no listings of its own — inspect one of its subcategories instead.`,
          { details: { ref: String(ref), url, ...landing } },
        );
      }
      throw new BolhaParseError(`Could not read category data for "${String(ref)}".`, {
        details: { ref: String(ref), url, stores: Object.keys((state as object) ?? {}) },
      });
    }

    const pageData = store.pageData;
    const subcategories = toCategories(pageData['categories']);
    const self = toCategory({
      id: pageData['categoryId'],
      title: asRecord(pageData['listHeader'])['title'],
      url: `/${slug ?? pageData['rootSlug'] ?? ''}`,
      subCategories: subcategories,
    });

    const breadcrumbs = toBreadcrumbs(pageData['breadcrumbs']);

    return {
      category:
        self ?? {
          id: Number(pageData['categoryId'] ?? 0),
          title: String(asRecord(pageData['listHeader'])['title'] ?? slug ?? ''),
          url: `/${slug ?? ''}`,
          listingsCountFormatted: null,
          subcategories,
        },
      id: Number(pageData['categoryId'] ?? self?.id ?? 0),
      slug: String(pageData['rootSlug'] ?? slug ?? ''),
      title: String(asRecord(pageData['listHeader'])['title'] ?? self?.title ?? slug ?? ''),
      breadcrumbs,
      subcategories,
      listingsCount: asNumber(pageData['listingsCount']),
      totalPageCount: asNumber(pageData['totalPageCount']),
      filters: options.includeFilters === false ? [] : toFilterDefinitions(pageData['filtersLayout']),
      sort: toSortOptions(pageData['sortLayout']),
    };
  }

  /**
   * Get the filter definitions Bolha advertises for a category.
   * This is how category-specific filters (mileage, engine power, fuel, …) are
   * discovered generically rather than hardcoded.
   */
  async getFilters(query: FilterQuery = {}): Promise<FilterDefinition[]> {
    const slug = query.categorySlug ? normaliseSlug(query.categorySlug) : null;
    if (!slug && query.categoryId === undefined) {
      // Global filters: available on any search page.
      const response = await this.http.get('/search/?keywords=a', query.signal ? { signal: query.signal } : {});
      const state = extractInitialState<StateShape>(response.html, response.url);
      const name = pickListingStore(state, 'searchPage');
      if (!name) throw new BolhaParseError('Could not read global filter metadata.', { details: { url: response.url } });
      const page = getStore<{ pageData: { filtersLayout?: unknown } }>(state as Record<string, unknown>, name, response.url);
      return toFilterDefinitions(page.pageData.filtersLayout);
    }

    const url = slug
      ? `/${slug}`
      : `/search/?keywords=a&categoryId=${query.categoryId ?? ''}`;
    const response = await this.http.get(url, query.signal ? { signal: query.signal } : {});
    const state = tryExtractInitialState<StateShape>(response.html);
    const name = state ? pickListingStore(state, slug ? 'browseListingsStore' : 'searchPage') : null;
    const page = name ? (state as Record<string, unknown>)[name] as { pageData?: { filtersLayout?: unknown } } : undefined;
    if (!page?.pageData) {
      throw new BolhaParseError(`Could not read filter metadata for "${String(slug ?? query.categoryId)}".`, {
        details: { query },
      });
    }
    return toFilterDefinitions(page.pageData.filtersLayout);
  }

  /** Get the sort orders Bolha offers for a category. */
  async getSortOrders(
    query: FilterQuery = {},
  ): Promise<SortOption[]> {
    const slug = query.categorySlug ? normaliseSlug(query.categorySlug) : null;
    const url = slug ? `/${slug}` : searchUrl({ keywords: 'a', ...(query.categoryId !== undefined ? { categoryId: query.categoryId } : {}), base: this.http.baseUrl });
    const response = await this.http.get(url, query.signal ? { signal: query.signal } : {});
    const state = tryExtractInitialState<StateShape>(response.html);
    const name = state ? pickListingStore(state, slug ? 'browseListingsStore' : 'searchPage') : null;
    const store = name ? (state as Record<string, unknown>)[name] as { pageData?: { sortLayout?: unknown } } : undefined;
    if (!store?.pageData) throw new BolhaParseError('Could not read sort metadata.', { details: { url } });
    return toSortOptions(store.pageData.sortLayout);
  }


  /**
   * List the facet sub-pages Bolha links to from a category page.
   *
   * For example /avto-oglasi links to every make (/avto-oglasi/audi,
   * /avto-oglasi/bmw, …) and /racunalnistvo to every brand tag. Each returned slug
   * is a normal Bolha category URL and can be passed straight to
   * {@link browseCategory}.
   *
   * @param slug       category slug, e.g. "avto-oglasi"
   * @param limit      maximum facets to return (default 200)
   */
  async getCategoryFacets(
    slug: string,
    options: { limit?: number; signal?: AbortSignal } = {},
  ): Promise<CategoryFacet[]> {
    const normalised = normaliseSlug(slug);
    if (!normalised) throw new BolhaInvalidArgumentError('A category slug is required.');

    const response = await this.http.get(
      `/${normalised}`,
      options.signal ? { signal: options.signal } : {},
    );

    const seen = new Set<string>();
    const facets: CategoryFacet[] = [];
    // Facet links are always a direct child of the category path.
    const re = new RegExp(`href="(/${normalised.replace(/[.*+?^${}()|[\]\\]/g, '\\  // --------------------------------------------------------------- sellers ---')}/([a-z0-9-]+))"`, 'gi');
    let match: RegExpExecArray | null;

    while ((match = re.exec(response.html)) !== null) {
      const url = match[1] as string;
      const name = match[2] as string;
      // Skip listing pages and paging artifacts.
      if (/-oglas-\d+/.test(url) || seen.has(url)) continue;
      seen.add(url);
      facets.push({ slug: name, url, name: name.replace(/-/g, ' ') });
      if (facets.length >= (options.limit ?? 200)) break;
    }

    return facets;
  }

  /**
   * List the regions Bolha publishes, optionally for one category.
   *
   * Regions are the broader statistical areas that span many towns, as opposed to
   * an individual settlement. Discovered by probing, not assumed — see REGION_SLUGS.
   */
  async getRegions(
    options: { category?: string; signal?: AbortSignal } = {},
  ): Promise<LocationFacet[]> {
    const all = await this.getLocations(options);
    const regions = all.filter((l) => l.isRegion);

    // getLocations() emits one entry per (category, locality) pair, so without a
    // category the same region appears once per category that publishes it
    // (122 rows for 11 real regions). Collapse to one per slug, keeping the
    // richest url so the caller still gets a usable path.
    const bySlug = new Map<string, LocationFacet>();
    for (const r of regions) {
      const existing = bySlug.get(r.slug);
      if (!existing || r.url.length > existing.url.length) bySlug.set(r.slug, r);
    }
    return [...bySlug.values()].sort((a, b) => a.slug.localeCompare(b.slug));
  }

  /**
   * List towns and settlements, excluding regional buckets.
   *
   * Use this when you want "a specific town" rather than "somewhere in the region".
   */
  async getTowns(
    options: { category?: string; signal?: AbortSignal } = {},
  ): Promise<LocationFacet[]> {
    const all = await this.getLocations(options);
    const bySlug = new Map<string, LocationFacet>();
    for (const t of all) {
      if (t.isRegion) continue;
      const existing = bySlug.get(t.slug);
      if (!existing || t.url.length > existing.url.length) bySlug.set(t.slug, t);
    }
    return [...bySlug.values()].sort((a, b) => a.slug.localeCompare(b.slug));
  }

  /**
   * Resolve a loose place name to the Bolha slugs that match it.
   *
   * Accepts "koroska", "Koroška" or "Koroska" and ranks exact matches first, then
   * prefixes, then substrings. Diacritics are tolerated on either side.
   */
  async resolveLocation(
    query: string,
    options: { category?: string; signal?: AbortSignal } = {},
  ): Promise<LocationFacet[]> {
    const all = await this.getLocations(options);
    return rankLocationMatches(all, query);
  }
  /**
   * Search within a region or town.
   *
   * Bolha does not combine a text search with a locality server-side: passing
   * \`keywords\` to a \`<category>/<locality>\` page is silently ignored (verified), so
   * this browses the locality and filters the text locally.
   *
   * That is exact, but it can only see the listings it fetched. The result
   * reports \`scannedTotal\` alongside \`matchTotal\` so a caller can tell whether the
   * locality held more listings than were inspected, and raise \`limit\` to widen
   * the sweep. Prefer {@link browseCategory} when no text term is needed — that is
   * a real server-side filter.
   *
   * @param options.query       text to match in the listing title
   * @param options.region      region slug, e.g. "koroska"
   * @param options.locality    town slug, e.g. "maribor". Wins over \`region\`.
   * @param options.categorySlug category the locality belongs to; required, since
   *                             Bolha only publishes locality paths per category.
   */
  async searchInLocation(
    options: {
      categorySlug: string;
      query: string;
      region?: string;
      locality?: string;
      limit?: number;
      page?: number;
      sort?: SortOrder;
      minPrice?: number;
      maxPrice?: number;
      signal?: AbortSignal;
    },
  ): Promise<LocalitySearchPage> {
    const locality = options.locality ?? options.region;
    if (!locality) {
      throw new BolhaInvalidArgumentError(
        'searchInLocation needs a region or locality slug.',
        { details: { options } },
      );
    }
    if (!options.query || options.query.trim() === '') {
      throw new BolhaInvalidArgumentError(
        'searchInLocation needs a query. To list a locality without a text term, use browseCategory("<category>/<locality>").',
        { details: { options } },
      );
    }

    const scope = `${normaliseSlug(options.categorySlug)}/${normaliseSlug(locality)}`;

    // Scan the whole locality (bounded), then filter the text locally.
    const scanLimit = Math.min(options.limit ?? LIMITS.maxListings, LIMITS.maxListings);
    const scanned = await this.browseCategory(scope, {
      limit: scanLimit,
      ...(options.sort !== undefined ? { sort: options.sort } : {}),
      ...(options.minPrice !== undefined ? { minPrice: options.minPrice } : {}),
      ...(options.maxPrice !== undefined ? { maxPrice: options.maxPrice } : {}),
      ...(options.signal ? { signal: options.signal } : {}),
    });

    const needle = foldDiacritics(options.query).toLowerCase();
    const matches = scanned.listings.filter((l) => {
      const title = foldDiacritics(l.title).toLowerCase();
      if (title.includes(needle)) return true;
      // Fall back to the category path, which often names the place.
      return foldDiacritics(l.url).includes(needle);
    });

    const page = options.page ?? 1;
    const pageSize = 25;
    const start = (page - 1) * pageSize;

    return {
      ...scanned,
      listings: matches.slice(start, start + pageSize),
      totalCount: matches.length,
      totalPages: Math.ceil(matches.length / pageSize),
      page,
      pageSize,
      matchTotal: matches.length,
      scannedTotal: scanned.listings.length,
      truncatedScan: scanned.listings.length < scanned.totalCount,
    };
  }
  /**
   * Work out how to express a region or locality filter for a given category.
   *
   * Bolha publishes `<category>/<locality>` paths only for real-estate
   * categories. Where they exist the filter is exact. Where they do not, we fall
   * back to a radius around the region's measured centre, which Bolha applies
   * server-side to every category — that is what makes region filtering work for
   * vehicles, computers and phones too.
   */
  private async resolveLocationScope(
    categorySlug: string,
    wanted: { region?: string; locality?: string },
  ): Promise<{ path?: string; geo?: { latitude: number; longitude: number; radius: number }; exact: boolean }> {
    const locality = wanted.locality ?? wanted.region;
    if (!locality) return { exact: true };
    const slug = normaliseSlug(locality);
    if (!slug) return { exact: true };

    const supports = await this.supportsLocations(categorySlug);
    if (supports) return { path: categorySlug + '/' + slug, exact: true };

    const centre = getRegionCentre(slug);
    if (!centre) {
      throw new BolhaInvalidArgumentError(
        'Unknown region "' + slug + '". Call getRegions() for the eleven Slovenian regions.',
        { details: { region: slug, known: Object.keys(REGION_CENTRES) } },
      );
    }
    return {
      geo: { latitude: centre.lat, longitude: centre.lng, radius: centre.radius },
      exact: false,
    };
  }
  // --------------------------------------------------------------- sellers ---

  /**
   * Fetch a seller (private, /uporabnik/<slug>/) or store (/trgovina/<slug>) page.
   * These pages do not expose __INITIAL_STATE__, so we parse the listing cards
   * out of the HTML and read the profile header from its semantic markup.
   */
  async getSeller(
    ref: string,
    options: { signal?: AbortSignal; limit?: number } = {},
  ): Promise<SellerProfile> {
    const { kind, slug, url } = resolveSellerRef(ref);
    const response = await this.http.get(url, options.signal ? { signal: options.signal } : {});

    const listingUrls = extractListingUrls(response.html);
    if (listingUrls.length === 0 && !looksLikeSellerPage(response.html)) {
      throw new BolhaNotFoundError(`No Bolha seller or store page found at ${url}.`, {
        details: { url, ref },
      });
    }

    const listings = await this.hydrateListingSummaries(listingUrls, options);

    return {
      kind,
      slug,
      url,
      name: extractSellerName(response.html),
      isStore: kind === 'store',
      isPhoneVerified: /telefon\s+je\s+potrjen|verified/i.test(response.html),
      memberSince: extractMemberSince(response.html),
      rating: null,
      reviewCount: null,
      location: extractSellerLocation(response.html),
      description: extractSellerDescription(response.html),
      listings,
      listingsCount: listings.length,
    };
  }


  /**
   * Resolve a seller's profile URL from one of their listings.
   *
   * Search result cards carry only a numeric owner id; Bolha's profile route is
   * /uporabnik/<username-slug>, and /uporabnik/<numeric-id> returns 404. The
   * listing DETAIL page does expose the real profile URL, so we read it from
   * there. This is the honest way to go from "a card" to "a seller".
   */
  async resolveSellerFromListing(
    listingUrlOrId: string,
    options: { signal?: AbortSignal } = {},
  ): Promise<string | null> {
    const detail = await this.getListing(listingUrlOrId, options);
    return detail.seller?.profileUrl ?? null;
  }


  /**
   * List Bolha's localities for a category.
   *
   * Bolha's own location widget is fed by an internal endpoint that is not publicly
   * routable (see NOTE-010 in BUGS.md), so the widget's choices cannot be listed.
   * However, Bolha publishes the same vocabulary as crawlable category paths —
   * `/prodaja-hise/ljubljana` — and the complete list lives in the public sitemap
   * `/sitemap-categories-aux-re-01.xml.gz`.
   *
   * Every returned slug is a real, published value and can be passed straight to
   * {@link browseCategory} as `"<category>/<slug>"`.
   *
   * @param category category slug to scope to, e.g. "prodaja-hise". Omit for every locality Bolha publishes.
   */
  async getLocations(
    options: { category?: string; signal?: AbortSignal } = {},
  ): Promise<LocationFacet[]> {
    return this.getLocationsWithCache(options, false);
  }

  private async loadLocationCatalogue(
    signal?: AbortSignal,
  ): Promise<Map<string, Set<string>>> {
    const pairs = await this.cache.remember<Array<[string, string[]]>>(
      'sitemap:locations:v2',
      'categories',
      async () => {
        const response = await this.http.get(LOCATION_SITEMAP, {
          gzip: true,
          ...(signal ? { signal } : {}),
        });
        const xml = response.body ?? response.html;
        if (!xml.includes('<loc>')) {
          throw new BolhaParseError('The Bolha location sitemap did not contain any <loc> entries.', {
            details: { url: LOCATION_SITEMAP, bytes: xml.length },
          });
        }
        return [...extractSitemapLocations(xml)].map(([k, v]) => [k, [...v]]);
      },
    );
    const map = new Map<string, Set<string>>();
    if (Array.isArray(pairs)) for (const [k, v] of pairs) map.set(k, new Set(v));
    return map;
  }
  private async getLocationsWithCache(
    options: { category?: string; signal?: AbortSignal },
    forceRefresh: boolean,
  ): Promise<LocationFacet[]> {
    // NOTE: cached as a plain array of pairs, never a Map. The file cache
    // serialises with JSON, and a Map round-trips to {} — which made the second
    // run against the same cache directory throw "catalogue is not iterable".
    const load = async (): Promise<Array<[string, string[]]>> => {
        const response = await this.http.get(LOCATION_SITEMAP, {
          gzip: true,
          ...(options.signal ? { signal: options.signal } : {}),
        });
        const xml = response.body ?? response.html;
        if (!xml.includes('<loc>')) {
          throw new BolhaParseError('The Bolha location sitemap did not contain any <loc> entries.', {
            details: { url: LOCATION_SITEMAP, bytes: xml.length },
          });
        }
      return [...extractSitemapLocations(xml)].map(([k, v]) => [k, [...v]]);
    };

    // Cache as plain pairs: the file cache serialises with JSON, and a Map would
    // round-trip to {} (BUG-015).
    const key = 'sitemap:locations:v2';
    let pairs = forceRefresh ? undefined : this.cache.get<Array<[string, string[]]>>(key, 'categories');
    if (pairs === undefined) {
      pairs = await load();
      this.cache.set(key, pairs, 'categories');
    }

    // A cache entry written by an older/broken build (or truncated) is
    // discarded and refetched rather than surfaced as an error: the cache is an
    // optimisation, never a source of truth.
    if (!Array.isArray(pairs) || pairs.length === 0) {
      return this.getLocationsWithCache(options, true);
    }

    const wanted = options.category ? normaliseSlug(options.category) : null;
    const out: LocationFacet[] = [];

    for (const [categorySlug, localities] of pairs) {
      if (wanted && !categorySlug.startsWith(wanted)) continue;
      for (const slug of localities) {
        out.push({
          slug,
          url: `/${categorySlug}/${slug}`,
          name: slug.replace(/-/g, ' '),
          isRegion: isRegionSlug(slug),
        });
      }
    }

    // De-duplicate identical slugs that appear under several categories.
    const seen = new Set<string>();
    return out.filter((l) => {
      const key = `${l.url}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }

  /**
   * Find localities whose slug or name matches a free-text query.
   *
   * Lets a caller find "Ljubljana" without knowing Bolha's exact slug.
   */
  async findLocations(
    query: string,
    options: { category?: string; signal?: AbortSignal } = {},
  ): Promise<LocationFacet[]> {
    const all = await this.getLocations(options);
    const needle = query.trim().toLowerCase();
    if (needle === '') return all;
    return all.filter((l) => l.slug.includes(needle) || l.name.includes(needle));
  }

  /**
   * List the categories Bolha publishes locality paths for.
   *
   * Locality filtering only works where Bolha publishes a /<category>/<locality>
   * route. Measured: those 15 real-estate categories, and nowhere else --
   * /avto-oglasi/ljubljana and /racunalnistvo/ljubljana both 404. Callers need to
   * know this before promising a place filter, so it is exposed as data rather
   than a footnote in the docs.
   */
  async getLocationCategories(options: { signal?: AbortSignal } = {}): Promise<LocationCategory[]> {
    const pairs = await this.loadLocationCatalogue(options.signal);
    return [...pairs.keys()]
      .map((slug) => {
        const localities = [...(pairs.get(slug) ?? [])];
        const regions = localities.filter((s) => isRegionSlug(s));
        return {
          category: slug,
          url: '/' + slug,
          localityCount: localities.length,
          regionCount: regions.length,
        };
      })
      .sort((a, b) => b.localityCount - a.localityCount);
  }

  /**
   * Does this category support <category>/<locality> filtering?
   */
  async supportsLocations(
    category: string,
    options: { signal?: AbortSignal } = {},
  ): Promise<boolean> {
    const cats = await this.getLocationCategories(options);
    const wanted = normaliseSlug(category);
    return cats.some((c) => c.category === wanted);
  }
  // -------------------------------------------------------------- internal ---

  private resolveSearchLimit(
    limit: number | undefined,
    page: number | undefined,
  ): { cap: number; remaining: number } {
    if (page !== undefined && page < 1) {
      throw new BolhaInvalidArgumentError(`Page must be >= 1 (got ${page}).`, { details: { page } });
    }
    if (page !== undefined && page > LIMITS.maxPage) {
      throw new BolhaInvalidArgumentError(
        `Page must be <= ${LIMITS.maxPage} (got ${page}). Use limit to walk further instead.`,
        { details: { page, maxPage: LIMITS.maxPage } },
      );
    }
    if (limit !== undefined && limit < 1) {
      throw new BolhaInvalidArgumentError(`Limit must be >= 1 (got ${limit}).`, { details: { limit } });
    }
    const cap = Math.min(limit ?? BOLHA_PAGE_SIZE, LIMITS.maxListings);
    if (limit !== undefined && limit > LIMITS.maxListings) {
      throw new BolhaLimitError(
        `Requested ${limit} listings, which exceeds the safety cap of ${LIMITS.maxListings}.`,
        { details: { limit, cap: LIMITS.maxListings } },
      );
    }
    return { cap, remaining: cap };
  }

  private async fetchListingPage(
    url: string,
    expectedStore: 'searchPage' | 'browseListingsStore',
    kind: CacheKind,
  ): Promise<ListingPage> {
    const key = cacheKeyForUrl(url, kind);
    const cached = this.cache.get<ListingPage>(key, kind);
    if (cached) {
      // Validate cached pages too. A stale or truncated entry must not be able to
      // bypass the breakage check that fresh pages are subject to.
      this.assertNotSilentlyEmpty(cached, url);
      return cached;
    }

    const response = await this.http.get(url);
    const state = tryExtractInitialState<StateShape>(response.html);

    if (!state) {
      throw new BolhaSiteChangedError(
        'Bolha returned a page without its expected data payload. The site layout may have changed.',
        { details: { url, store: expectedStore, bytes: response.html.length } },
      );
    }

    // Bolha picks a different store per page type. Search always uses
    // searchPage; browse may be a grid (browseListingsStore) or a parent-category
    // landing page (homeAutoMotoPage and friends) that has no grid at all.
    const storeName = pickListingStore(state, expectedStore);
    if (!storeName) {
      // A page with no grid store is either a landing page or a genuine empty result.
      const landing = landingPageFrom(state, url);
      if (landing) {
        throw new BolhaParentCategoryError(
          `"${url}" is a top-level category landing page, not a listing grid. It has no listings of its own — browse one of its subcategories instead.`,
          { details: { url, ...landing } },
        );
      }
      if (looksLikeEmptyResults(response.html)) {
        const empty: ListingPage = {
          listings: [],
          totalCount: 0,
          totalPages: 0,
          page: 1,
          pageSize: 0,
          url,
          promotedCount: 0,
          isEmpty: true,
        };
        this.cache.set(key, empty, kind);
        return empty;
      }
      throw new BolhaSiteChangedError(
        'Bolha returned a page without any recognisable listing store. The site layout may have changed.',
        { details: { url, expected: expectedStore, available: Object.keys(state), bytes: response.html.length } },
      );
    }

    const store = getStore<{ pageData: unknown }>(state as Record<string, unknown>, storeName, url);
    const page = toListingPage(store.pageData, url);

    // Breakage detection: a results page that reports listings but yields none
    // almost always means our parser no longer matches the markup.
    this.assertNotSilentlyEmpty(page, url);

    this.cache.set(key, page, kind);
    return page;
  }

  private assertNotSilentlyEmpty(page: ListingPage, url: string): void {
    if (this.strictness !== 'strict') return;
    if (page.isEmpty && page.totalCount > 0) {
      throw new BolhaSiteChangedError(
        `Bolha reported ${page.totalCount} listings for ${url} but none could be parsed. This usually means the site layout changed.`,
        { details: { url, reportedCount: page.totalCount, parsedCount: 0 } },
      );
    }
  }

  private async walkPages(
    first: ListingPage,
    target: { cap: number; remaining: number },
    rest: SearchOptions | (BrowseOptions & { slug: string }),
    kind: CacheKind,
  ): Promise<ListingPage> {
    const collected = [...first.listings];
    let page = first.page;
    let pagesFetched = 1;

    while (
      collected.length < target.cap &&
      page < first.totalPages &&
      pagesFetched < LIMITS.maxPages
    ) {
      page += 1;
      const nextUrl =
        kind === 'search'
          ? searchUrl({
              ...((rest as SearchOptions).query !== undefined
                ? { keywords: (rest as SearchOptions).query }
                : {}),
              ...((rest as SearchOptions).categoryId !== undefined
                ? { categoryId: (rest as SearchOptions).categoryId }
                : {}),
              ...priceBounds(rest as SearchOptions),
              ...((rest as SearchOptions).conditions !== undefined
                ? { conditions: (rest as SearchOptions).conditions }
                : {}),
              ...((rest as SearchOptions).sort !== undefined
                ? { sort: (rest as SearchOptions).sort }
                : {}),
              ...((rest as SearchOptions).geo !== undefined ? { geo: (rest as SearchOptions).geo } : {}),
              ...((rest as SearchOptions).adsWithImages !== undefined
                ? { adsWithImages: (rest as SearchOptions).adsWithImages }
                : {}),
              ...((rest as SearchOptions).dontMatchAdDescription !== undefined
                ? { dontMatchAdDescription: (rest as SearchOptions).dontMatchAdDescription }
                : {}),
              ...((rest as SearchOptions).isOnlinePaymentEnabled !== undefined
                ? { isOnlinePaymentEnabled: (rest as SearchOptions).isOnlinePaymentEnabled }
                : {}),
              ...((rest as SearchOptions).webshopProductLink !== undefined
                ? { webshopProductLink: (rest as SearchOptions).webshopProductLink }
                : {}),
              ...((rest as SearchOptions).extraParams !== undefined
                ? { extraParams: (rest as SearchOptions).extraParams }
                : {}),
              page,
              base: this.http.baseUrl,
            })
          : categoryUrl({
              ...(rest as BrowseOptions & { slug: string }),
              page,
              base: this.http.baseUrl,
            });

      const next = await this.fetchListingPage(nextUrl, 'searchPage', kind);
      if (next.listings.length === 0) break;

      // Guard against a pagination loop returning the same page repeatedly.
      const newItems = next.listings.filter((item) => !collected.some((c) => c.id === item.id));
      if (newItems.length === 0) break;

      collected.push(...newItems);
      pagesFetched += 1;
    }

    return {
      ...first,
      listings: collected.slice(0, target.cap),
      pageSize: Math.min(collected.length, target.cap),
    };
  }

  private clamp(page: ListingPage, cap: number): ListingPage {
    if (page.listings.length <= cap) return page;
    return { ...page, listings: page.listings.slice(0, cap), pageSize: cap };
  }

  private resolveListingUrl(ref: string | number): string {
    if (typeof ref === 'number') {
      throw new BolhaInvalidArgumentError(
        'A numeric listing id alone is not enough — Bolha URLs are /<category>/<title-slug>-oglas-<id>. Pass the full URL or path.',
        { details: { id: ref } },
      );
    }
    const trimmed = ref.trim();
    if (/^https?:\/\//i.test(trimmed)) return trimmed;
    if (/^\d+$/.test(trimmed)) {
      throw new BolhaInvalidArgumentError(
        `"${trimmed}" looks like a bare listing id. Bolha needs the full listing URL, e.g. /<category>/<slug>-oglas-${trimmed}.`,
        { details: { id: trimmed } },
      );
    }
    const path = trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
    if (!/-oglas-\d+/.test(path)) {
      throw new BolhaInvalidArgumentError(
        `"${ref}" does not look like a Bolha listing URL (expected a '-oglas-<id>' suffix).`,
        { details: { ref } },
      );
    }
    return path;
  }

  /** Fetch summary data for a set of listing URLs, in order, paced. */
  private async hydrateListingSummaries(
    urls: string[],
    options: { signal?: AbortSignal; limit?: number },
  ): Promise<import('../types/index.js').ListingSummary[]> {
    const capped = urls.slice(0, Math.min(options.limit ?? LIMITS.maxListings, LIMITS.maxListings));
    const results: import('../types/index.js').ListingSummary[] = [];

    for (const url of capped) {
      try {
        const detail = await this.getListing(url, options.signal ? { signal: options.signal } : {});
        // Summary's non-null flags and price cannot faithfully represent partial HTML data.
        if (detail.source === 'state' && detail.price !== null) results.push(detailToSummary(detail));
      } catch (error) {
        if (options.signal?.aborted) throw error;
        // A single unavailable listing must not fail the whole seller lookup.
      }
    }
    return results;
  }
}


/**
 * Choose the state store that actually holds a listing grid.
 * Only regularListings/promotedListings count as a grid; a store that merely
 * contains "recommended" or "latest" ads does not.
 */
function pickListingStore(
  state: StateShape,
  expected: string,
): string | null {
  const order = expected === 'searchPage'
    ? ['search', 'searchPage', 'browseListings', 'browseListingsStore']
    : ['browseListings', 'browseListingsStore', 'search', 'searchPage'];
  for (const name of order) {
    const store = (state as Record<string, unknown>)[name];
    if (!store || typeof store !== 'object') continue;
    const pageData = (store as { pageData?: Record<string, unknown> }).pageData;
    if (!pageData) continue;
    if (Array.isArray(pageData['regularListings']) || Array.isArray(pageData['promotedListings'])) {
      return name;
    }
  }
  return null;
}

/** If this page is a category landing page, describe the categories it links to. */
function landingPageFrom(
  state: StateShape,
  url: string,
): { categoryTitle: string | null; subcategories: Array<{ title: string; url: string }> } | null {
  for (const value of Object.values(state as Record<string, unknown>)) {
    if (!value || typeof value !== 'object') continue;
    const pageData = (value as { pageData?: Record<string, unknown> }).pageData;
    if (!pageData) continue;
    const rawCategories = pageData['categories'];
    if (!Array.isArray(rawCategories) || rawCategories.length === 0) continue;
    if (!('regularListings' in pageData)) {
      const subs = toCategories(rawCategories)
        .slice(0, 12)
        .map((c) => ({ title: c.title, url: c.url }));
      return { categoryTitle: subs.length > 0 ? subs[0]?.title ?? null : null, subcategories: subs };
    }
  }
  void url;
  return null;
}


/**
 * Accept both priceMin/priceMax and minPrice/maxPrice spellings.
 * Bolha-facing code uses priceMin/priceMax; the CLI and MCP use minPrice/maxPrice.
 */
function priceBounds(options: { priceMin?: number; priceMax?: number; minPrice?: number; maxPrice?: number }): {
  priceMin?: number;
  priceMax?: number;
} {
  return {
    ...(options.priceMin ?? options.minPrice) !== undefined
      ? { priceMin: (options.priceMin ?? options.minPrice) as number }
      : {},
    ...(options.priceMax ?? options.maxPrice) !== undefined
      ? { priceMax: (options.priceMax ?? options.maxPrice) as number }
      : {},
  };
}

/** Bolha publishes its location vocabulary in this public sitemap shard. */
const LOCATION_SITEMAP = '/sitemap-categories-aux-re-01.xml.gz';

/**
 * Parse the gzip-compressed location sitemap into category -> locality slugs.
 *
 * The shard lists URLs of the form /<category>/<locality>, which is exactly the shape
 * Bolha's browse path accepts, so no identifier translation is needed.
 */
function extractSitemapLocations(xml: string): Map<string, Set<string>> {
  const out = new Map<string, Set<string>>();
  const re = /<loc>https?:\/\/www\.bolha\.com\/([a-z0-9-]+)\/([a-z0-9-]+)<\/loc>/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(xml)) !== null) {
    const category = m[1] as string;
    const locality = m[2] as string;
    if (!out.has(category)) out.set(category, new Set());
    (out.get(category) as Set<string>).add(locality);
  }
  return out;
}

/**
 * Distinguish a region (zupanija / broader area) from a settlement.
 *
 * Bolha mixes both in one flat slug space, so callers that want only cities need to
 * separate them. This uses Slovenia's own naming: the twelve statistical regions
 * plus the "izven Slovenije" catch-all.
 */
export function isRegionSlug(slug: string): boolean {
  return REGION_SLUGS.has(slug);
}

/**
 * Slovenia's statistical regions (NUTS-3), plus Bolha's cross-border bucket.
 * Discovered by comparing what each slug actually returns, not assumed from the name.
 * Note `ljubljana` is deliberately absent: although it is a statistical region, Bolha
 * uses that slug for the settlement (/prodaja-hise/ljubljana -> 4 results, all inside
 * Ljubljana), while the region bucket is `osrednjeslovenska` (94 results, many towns).
 */
/**
 * Bolha's region slugs, derived by measurement rather than assumption.
 *
 * Method: every one of the 238 published slugs was probed in /prodaja-hise and the
 * number of DISTINCT settlements its listings span was counted. Regions span many
 * towns; settlements stay within one. These 11 span three or more.
 *
 * Note: Bolha also lists Croatian counties (istrska-zupanija, zadarska-zupanija, ...)
 * under the same catalogue, because bolha.com operates in both countries. Those are
 * NOT Slovenian regions and are deliberately absent here.
 */
export const REGION_SLUGS: ReadonlySet<string> = new Set([
  'osrednjeslovenska',   // Ljubljana, Vrhnika, Litija, ...
  'podravska',          // Maribor, Ptuj, Duplek
  'gorenjska',          // Kranj, Radovljica, Bohinj
  'goriska',            // Nova Gorica, Ajdovscina, Kanal ob Soci
  'obalno-kraska',      // Koper, Komen, Kozina
  'savinjska',          // Velenje, Zrece, Rogaska Slatina
  'pomurska',          // Murska Sobota, Lendava, Apace
  'jugovzhodna-slovenija', // Novo mesto, Trebnje, Smarske Toplice
  'posavska',          // Krsko, Sevnica, Brezice
  'koroska',           // Ravne na Koroskem, Mezica, Dravograd
  'zasavska',          // Zagorje ob Savi, Trbovlje, Hrastnik
]);

/**
 * Fold diacritics and lowercase, so "koroska" matches "Koroška".
 * Uses the combining-mark range explicitly rather than a literal, which keeps
 * this file ASCII-safe for editors and diff tools.
 */
function foldDiacritics(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

/**
 * Rank locality matches for a free-text place query: exact slug first, then
 * slug-prefix, then substring, so "maribor" ranks "maribor" above
 * "maribor-okolica" and both above "pesnica-pri-mariboru".
 */
function rankLocationMatches(all: LocationFacet[], query: string): LocationFacet[] {
  const needle = query.trim();
  if (needle === '') return all;
  const target = foldDiacritics(needle);

  const exact: LocationFacet[] = [];
  const prefix: LocationFacet[] = [];
  const contains: LocationFacet[] = [];

  for (const l of all) {
    const slug = foldDiacritics(l.slug);
    if (slug === target) exact.push(l);
    else if (slug.startsWith(target)) prefix.push(l);
    else if (slug.includes(target)) contains.push(l);
  }
  return [...exact, ...prefix, ...contains];
}

/** Does a listing's free-text location string belong to a locality slug? */
function locationMatchesSlug(listingLocation: string | null, slug: string): boolean {
  if (!listingLocation) return false;
  const haystack = foldDiacritics(listingLocation);
  const needle = foldDiacritics(slug).replace(/-/g, ' ');
  return haystack.includes(needle);
}
// ------------------------------------------------------------------ helpers ---

function detailToSummary(detail: ListingDetail): import('../types/index.js').ListingSummary {
  if (detail.price === null || detail.isPromoted === null || detail.isCompareAvailable === null || detail.isOnlinePaymentEnabled === null) {
    throw new Error('Cannot convert partial listing details to a summary.');
  }
  return {
    id: detail.id,
    title: detail.title,
    url: detail.url,
    image: detail.images[0]?.previewUrl ?? null,
    price: detail.price,
    categorySlug: detail.categorySlug,
    titleSlug: detail.titleSlug,
    createdAt: detail.createdAt,
    createdAtFormatted: detail.createdAtFormatted,
    expiresAt: detail.expiresAt,
    location: detail.location,
    condition: detail.condition,
    isPromoted: detail.isPromoted,
    isSaved: false,
    isCompareAvailable: detail.isCompareAvailable,
    isNewCar: false,
    isOnlinePaymentEnabled: detail.isOnlinePaymentEnabled,
    hasMap: detail.coordinates !== null,
    hasVideo: detail.videos.length > 0,
    hasVirtualTour: false,
    abstracts: [],
    highlights: [],
    seller: detail.seller,
  };
}

function isNotFound(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    ((error as { code?: string }).code === 'NOT_FOUND' ||
      (error as { code?: string }).code === 'HTTP_ERROR' ||
      (error as { status?: number }).status === 404 ||
      (error as { status?: number }).status === 410)
  );
}

/**
 * A page arrived with no listing payload and without a 404.
 *
 * Bolha answers genuinely removed or nonexistent listings with HTTP 404, which the HTTP layer
 * already converts to NOT_FOUND. So reaching this function means something else: a page that
 * loaded but carried no listing data, which is far more likely to be a layout change than an
 * expiry. We say exactly that instead of guessing.
 */
function detectMissingListing(html: string, url: string): Error {
  return new BolhaSiteChangedError(
    `Bolha returned a page for ${url} with no listing data. A removed ad would 404, so this most likely means the layout changed.`,
    { details: { url, bytes: html.length } },
  );
}

function looksLikeEmptyResults(html: string): boolean {
  return /ni zadetkov|no results|ni bilo zadetkov/i.test(html);
}

function looksLikeSellerPage(html: string): boolean {
  return /uporabnik\/|trgovina\/|Shrani oglas|Oglasi uporabnika/i.test(html);
}

function extractListingUrls(html: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  const re = /href="(\/[a-z0-9\-]+\/[a-z0-9\-]+-oglas-\d+)"/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html)) !== null) {
    const url = m[1] as string;
    if (seen.has(url)) continue;
    seen.add(url);
    out.push(url);
  }
  return out;
}

function textOf(html: string, patterns: RegExp[]): string | null {
  for (const pattern of patterns) {
    const m = html.match(pattern);
    if (m?.[1]) {
      const value = m[1].replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
      if (value) return value;
    }
  }
  return null;
}

function extractSellerName(html: string): string | null {
  return textOf(html, [
    /<h1[^>]*>([^<]+)<\/h1>/i,
    /<title>([^<|]+)/i,
  ]);
}

function extractMemberSince(html: string): string | null {
  return textOf(html, [/(?:Član(?:stvo)? (?:od|since)|Registriran)[:\s]*([0-9]{4})/i]);
}

function extractSellerLocation(html: string): string | null {
  return textOf(html, [/(?:Lokacija|Location)[:\s]*<\/[^>]+>\s*<[^>]+>([^<]+)/i]);
}

function extractSellerDescription(html: string): string | null {
  return textOf(html, [/<meta[^>]+name="description"[^>]+content="([^"]+)"/i]);
}

export function resolveSellerRef(ref: string): { kind: 'private' | 'store'; slug: string; url: string } {
  const trimmed = ref.trim();
  const clean = trimmed
    .replace(/^https?:\/\/[^/]+/i, '')
    .replace(/^\/+/, '')
    .replace(/\/+$/, '')
    .split(/[?#]/)[0] as string;

  if (clean.startsWith('trgovina/')) {
    const slug = clean.slice('trgovina/'.length);
    return { kind: 'store', slug, url: `/${clean}` };
  }
  if (clean.startsWith('uporabnik/')) {
    const slug = clean.slice('uporabnik/'.length);
    return { kind: 'private', slug, url: `/${clean}/` };
  }
  // Bare slug: default to the private-seller namespace, which is far more common.
  if (clean && !clean.includes('/')) {
    return { kind: 'private', slug: clean, url: `/uporabnik/${clean}/` };
  }
  throw new BolhaInvalidArgumentError(
    `"${ref}" is not a recognisable Bolha seller or store reference. Use /uporabnik/<slug>/ or /trgovina/<slug>.`,
    { details: { ref } },
  );
}


function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
}

function asNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

export type { Params };