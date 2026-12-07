/**
 * Public data types for the Bolha.com client.
 *
 * These are the shapes returned to CLI users and MCP clients. They intentionally
 * mirror what bolha.com actually exposes, and nothing more. Fields that Bolha
 * does not provide for a given listing are omitted rather than invented.
 *
 * See AGENTS.md §3 for the research that justifies each field.
 */

/** ISO-4217 currency code. Bolha is Slovenia-only, so this is effectively always EUR. */
export type CurrencyCode = 'EUR';

/**
 * A price as reported by Bolha.
 *
 * Bolha listings are not always numeric: "Cena po dogovoru" (price on request) and
 * hidden prices are common. `amount` is therefore optional and `formatted` is
 * always the site's own string, which is the authoritative representation.
 */
export interface Price {
  /** Numeric amount, or null when the price is negotiable / hidden / unparseable. */
  amount: number | null;
  currency: CurrencyCode;
  /** Exactly as rendered by Bolha, e.g. "300 €", "Cena po dogovoru". */
  formatted: string;
  /** True when Bolha says the price is negotiable ("Cena po dogovoru"). */
  isPriceOnRequest: boolean;
  /** True when the seller chose to hide the numeric price. */
  hidePrice: boolean;
  /** Lower bound for listings that advertise a range. */
  min?: { amount: number | null; formatted: string } | null;
  /** Upper bound for listings that advertise a range. */
  max?: { amount: number | null; formatted: string } | null;
}

/** A named value pair attached to a listing card, e.g. "Lokacija" -> "Ljubljana". */
export interface ListingAbstract {
  caption: string;
  value: string;
  highlight?: boolean;
}

/** A highlighted badge on a listing card, e.g. { id: "condition", label: "Stanje", value: "rabljeno" }. */
export interface ListingHighlight {
  id: string;
  label: string;
  value: string;
}

/** An image attached to a listing, at three known Bolha renditions. */
export interface ListingImage {
  id: string;
  type: string;
  thumbnailUrl: string;
  previewUrl: string;
  fullUrl: string;
  width: number | null;
  height: number | null;
}

/** Structured seller information attached to a listing. */
export interface SellerSummary {
  id: string | null;
  username: string | null;
  profileName: string | null;
  profileUrl: string | null;
  profilePictureUrl: string | null;
  /** Bolha flags this when the phone number has been verified by the platform. */
  isPhoneVerified: boolean;
  /** "private" | "store" | "residential" — derived from the boolean flags below. */
  kind: SellerKind;
  isStore: boolean;
  isResidentialSeller: boolean;
  isSeller: boolean;
  isBuyer: boolean;
  averageRatingAsSeller: number | null;
  numberOfReviewsAsSeller: number | null;
  /** Present only when Bolha exposes it. Never synthesised. */
  contactWebUrl?: string | null;
  contactEmail?: string | null;
  address?: {
    country: string | null;
    region: string | null;
    streetName: string | null;
    houseNumber: string | null;
    town: string | null;
    zipCode: string | null;
  } | null;
}

export type SellerKind = 'private' | 'store' | 'residential' | 'unknown';

/**
 * A listing as it appears in a search result or category grid.
 * This is intentionally compact: it carries enough to decide whether to fetch the
 * full detail, without loading every description into an LLM context.
 */
export interface ListingSummary {
  id: number;
  title: string;
  url: string;
  /** Absolute image URL of the card thumbnail. */
  image: string | null;
  price: Price;
  categorySlug: string | null;
  titleSlug: string | null;
  /** ISO-8601 UTC timestamp. */
  createdAt: string | null;
  /** Bolha's own localised date, e.g. "30.09.2026.". */
  createdAtFormatted: string | null;
  expiresAt: string | null;
  /** Free-text location as Bolha renders it, e.g. "Selo pri Zagorju - Zagorje ob Savi". */
  location: string | null;
  condition: string | null;
  /** True for paid "izpostavljen" placements. These are still marketplace listings. */
  isPromoted: boolean;
  isSaved: boolean;
  isCompareAvailable: boolean;
  isNewCar: boolean;
  isOnlinePaymentEnabled: boolean;
  hasMap: boolean;
  hasVideo: boolean;
  hasVirtualTour: boolean;
  abstracts: ListingAbstract[];
  highlights: ListingHighlight[];
  seller: SellerSummary | null;
}

/** Sort orders supported by Bolha search (see AGENTS.md §3.3). */
export type SortOrder = 'relevance' | 'new' | 'old' | 'cheap' | 'expensive' | 'distance';

export const SORT_ORDERS: readonly SortOrder[] = [
  'relevance',
  'new',
  'old',
  'cheap',
  'expensive',
  'distance',
] as const;

/** Condition values Bolha uses in `condition[...]` parameters. */
export type Condition = 'new' | 'used' | 'defective';

export const CONDITIONS: readonly Condition[] = ['new', 'used', 'defective'] as const;

/** Geographic filter. Bolha supports both a radius and an explicit location hierarchy. */
export interface GeoFilter {
  latitude?: number;
  longitude?: number;
  /** Radius in km. Bolha's own slider offers 1,2,5,10,20,50,100,200 and "all". */
  radius?: number;
  /**
   * Bolha internal location IDs (region/city).
   *
   * UNSUPPORTED: the ids are not published in any payload we can reach, and
   * Bolha ignores geo[autoComplete] server-side, so a place name cannot be
   * resolved to ids by this client. Radius search via lat/lng/radius works.
   * See research/Locations.md.
   */
  locationIds?: string[];
}

/** Options accepted by {@link BolhaClient.search}. */
export interface SearchOptions {
  query?: string;
  /**
   * Restrict to a locality, given as Bolha slugs.
   *
   * Bolha does NOT combine a text search with a locality server-side, so this is
   * resolved by browsing the locality and filtering the text locally. That is
   * exact but only sees as many listings as it fetched — check `matchTotal` versus
   * `scannedTotal` on the result to know whether anything was left unseen.
   */
  region?: string;
  locality?: string;
  /** Bolha numeric category id. */
  categoryId?: number;
  categorySlug?: string;
  /** Minimum price in EUR. */
  priceMin?: number;
  /** Maximum price in EUR. */
  priceMax?: number;
  /**
   * Aliases accepted for convenience, matching the CLI and MCP surface.
   * If both are given, the *Min/*Max spellings win.
   */
  minPrice?: number;
  maxPrice?: number;
  conditions?: Condition[];
  sort?: SortOrder;
  /** 1-based. Bolha page size is 25. */
  page?: number;
  /** Max total listings to walk across pages, independent of `page`. */
  limit?: number;
  geo?: GeoFilter;
  adsWithImages?: boolean;
  dontMatchAdDescription?: boolean;
  isOnlinePaymentEnabled?: boolean;
  webshopProductLink?: boolean;
  /** Escape hatch for category-specific filters not modelled above. */
  extraParams?: Record<string, string | number | boolean | string[]>;
  signal?: AbortSignal;
}

/** Options accepted by {@link BolhaClient.browseCategory}. */
export interface BrowseOptions {
  /**
   * Region slug to filter by, e.g. "koroska". See {@link getRegions}.
   *
   * Where Bolha publishes locality paths the filter is exact; elsewhere it is
   * applied as a radius around the region's centre, so listings just outside
   * the circle are excluded. See {@link RegionCentre}.
   */
  region?: string;
  /**
   * Town slug, e.g. "maribor". Exact where Bolha publishes locality paths;
   * ignored elsewhere, where only a region-level radius can be applied.
   */
  locality?: string;
  page?: number;
  limit?: number;
  sort?: SortOrder;
  priceMin?: number;
  priceMax?: number;
  /** Convenience aliases; priceMin/priceMax win when both are present. */
  minPrice?: number;
  maxPrice?: number;
  conditions?: Condition[];
  geo?: GeoFilter;
  adsWithImages?: boolean;
  extraParams?: Record<string, string | number | boolean | string[]>;
  signal?: AbortSignal;
}

/** One node of the category tree. */
export interface Category {
  /**
   * Bolha's internal id. Numeric for real categories, but the two top-level
   * portal entries use string ids ("marketplace", "discount_and_catalogues"),
   * so this is deliberately string | number.
   */
  id: string | number;
  title: string;
  /** Root-relative path, e.g. "/racunalnistvo/graficne-kartice". */
  url: string;
  /** Bolha's localised count, e.g. "1.234". Not parsed to a number by default. */
  listingsCountFormatted: string | null;
  subcategories: Category[] | null;
}

/**
 * A facet sub-page linked from a category, e.g. /avto-oglasi/audi.
 *
 * Bolha populates some filter widgets (vehicle make, locality) from an internal
 * endpoint that is not publicly reachable, so those filters' `choices` are empty.
 * The equivalent facets are nevertheless crawlable sub-pages, and this type
 * exposes them so callers can narrow a search honestly instead of guessing ids.
 */
export interface CategoryFacet {
  /** Slug of the facet, e.g. "audi". */
  slug: string;
  /** Root-relative Bolha URL, e.g. "/avto-oglasi/audi". */
  url: string;
  /** Slug rendered as words, e.g. "alfa romeo". */
  name: string;
}

/** A category together with its resolved position in the tree and breadcrumb trail. */
export interface CategoryDetail {
  category: Category;
  id: number;
  slug: string;
  title: string;
  /** Ancestors from root to immediate parent, inclusive of the category itself last. */
  breadcrumbs: Breadcrumb[];
  subcategories: Category[];
  listingsCount: number | null;
  totalPageCount: number | null;
  /** Category-specific filter definitions, when Bolha exposes them. */
  filters: FilterDefinition[];
  sort: SortOption[];
}

export interface Breadcrumb {
  caption: string;
  /** Root-relative path; null for the non-clickable root entry. */
  url: string | null;
  active: boolean;
}

/** A filter as advertised by Bolha, derived from the self-describing filter layout. */
export interface FilterDefinition {
  /** Bolha's internal key, e.g. "price", "condition", "mileage". */
  id: string;
  /** Control type, e.g. "GraphPriceRange", "MultipleCheckboxValueOne", "Select", "Checkbox". */
  type: string;
  /** Slovenian label shown by the site. */
  label: string | null;
  /** The query-parameter name(s) this filter serialises to. */
  parameterNames: string[];
  /** Known allowed values, when Bolha inlines them. */
  choices: FilterChoice[];
  /** True when allowed values are fetched dynamically rather than embedded. */
  hasDynamicChoices: boolean;
}

export interface FilterChoice {
  id: string;
  label: string;
}

export interface SortOption {
  id: SortOrder;
  label: string;
}

/**
 * A page of results filtered by a locality within a text search.
 *
 * Bolha cannot combine the two server-side, so this reports both how many
 * listings matched and how many were inspected, so a caller can tell whether
 * anything may have been missed.
 */
export interface LocalitySearchPage extends ListingPage {
  /** How many listings actually matched the text within the locality. */
  matchTotal: number;
  /** How many listings were fetched and inspected to find them. */
  scannedTotal: number;
  /** True when more listings exist in the locality than were inspected. */
  truncatedScan: boolean;
}

/** A page of search or browse results. */
export interface ListingPage {
  listings: ListingSummary[];
  /** Bolha's total match count, across all pages. */
  totalCount: number;
  /** Number of pages Bolha reports for this query. */
  totalPages: number;
  /** 1-based page actually returned. */
  page: number;
  pageSize: number;
  /** The exact URL that produced this page, for reproducibility. */
  url: string;
  /** Count of promoted placements included in `listings`. */
  promotedCount: number;
  /** True when Bolha returned zero results (as opposed to us failing to parse). */
  isEmpty: boolean;
}

/** Full detail for a single listing. */
export interface ListingDetail {
  /** HTML fallback contains only explicitly extracted fields; collections may be incomplete. */
  source: 'state' | 'html';
  id: number;
  title: string;
  url: string;
  canonicalUrl: string | null;
  /** Bolha's internal state, e.g. "ACTIVE". */
  state: string | null;
  categorySlug: string | null;
  titleSlug: string | null;
  price: Price | null;
  description: string | null;
  /** ISO-8601 UTC. */
  createdAt: string | null;
  expiresAt: string | null;
  createdAtFormatted: string | null;
  location: string | null;
  condition: string | null;
  coordinates: { latitude: number; longitude: number } | null;
  isApproximateLocation: boolean | null;
  viewCount: number | null;
  isPromoted: boolean | null;
  isOnlinePaymentEnabled: boolean | null;
  isOwnerSeller: boolean | null;
  isOwnerStore: boolean | null;
  isSaveAvailable: boolean | null;
  isCompareAvailable: boolean | null;
  /** Raw "basic details" attribute table as Bolha renders it. */
  attributes: Record<string, string>;
  images: ListingImage[];
  groundPlans: ListingImage[];
  videos: ListingImage[];
  breadcrumbs: Breadcrumb[];
  seller: SellerSummary | null;
  relatedListings: ListingSummary[];
  recommendedListings: ListingSummary[];
  /** Related CATEGORIES Bolha suggests, not ads. */
  relatedCategories: Array<{ title: string; url: string }>;
  /** schema.org Product payload, when present. */
  structuredData: Record<string, unknown> | null;
  /** True when the listing id exists but is no longer available. */
  isRemoved: boolean;
}

/** Options accepted by {@link BolhaClient.getFilters}. */
export interface FilterQuery {
  /** Category slug to inspect, e.g. "avto-oglasi". */
  categorySlug?: string;
  /** Category numeric id to inspect. */
  categoryId?: number;
  /** Include category-specific filters (vehicles, real estate, …) as well as the global ones. */
  includeCategorySpecific?: boolean;
  signal?: AbortSignal;
}

/**
 * A Bolha locality, as exposed in crawlable category paths rather than the
 * internal geo[locationIds] hierarchy.
 *
 * Bolha addresses location as a URL segment: /prodaja-hise/ljubljana filters to
 * Ljubljana. The vocabulary is published in the public sitemap
 * /sitemap-categories-aux-re-01.xml.gz (238 distinct slugs), so these are real,
 * published values rather than guesses.
 */
export interface LocationFacet {
  /** URL slug, e.g. "ljubljana", "osrednjeslovenska", "ljubljana-center". */
  slug: string;
  /** Root-relative Bolha URL for this locality within a category. */
  url: string;
  /** Slug rendered as words, e.g. "ljubljana center". */
  name: string;
  /** True when the slug names a region (zupanija / broader area) rather than a settlement. */
  isRegion: boolean;
}

/**
 * A category that supports locality filtering.
 *
 * Bolha only publishes /<category>/<locality> routes for real-estate
 * categories; every other category 404s on that shape. This makes the
 * supported set queryable instead of something a caller has to guess.
 */
export interface LocationCategory {
  /** Category slug, e.g. "prodaja-hise". */
  category: string;
  /** Root-relative category URL. */
  url: string;
  /** How many localities Bolha publishes for it. */
  localityCount: number;
  /** How many of those are regional buckets. */
  regionCount: number;
}

/**
 * The centre and radius used to approximate a region geographically.
 *
 * Derived from real listing coordinates, so it is evidence-based rather than
 * recalled. See src/core/regions.ts.
 */
export interface RegionCentre {
  lat: number;
  lng: number;
  /** Radius in km that contains every sampled listing in the region. */
  radius: number;
}

/** A geographic option in Bolha's location hierarchy. */
export interface LocationOption {
  id: string;
  name: string;
  /** Number of child locations, when known. */
  childCount?: number | null;
  level?: number | null;
}

export interface LocationTreeOptions {
  /** Numeric Bolha location id to expand. Omit for the root list. */
  parentId?: string;
  signal?: AbortSignal;
}

/** Public seller or store profile. */
export interface SellerProfile {
  kind: SellerKind;
  slug: string;
  url: string;
  name: string | null;
  isStore: boolean;
  isPhoneVerified: boolean;
  memberSince: string | null;
  rating: number | null;
  reviewCount: number | null;
  location: string | null;
  description: string | null;
  listings: ListingSummary[];
  listingsCount: number | null;
}

/** A resolved Bolha URL — the main entry point for `listing` and `seller` commands. */
export interface ResolvedListingRef {
  id: number | null;
  slug: string;
  url: string;
  title: string | null;
}
