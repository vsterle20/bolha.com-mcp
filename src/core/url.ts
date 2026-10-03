/**
 * URL construction and query-string serialisation for bolha.com.
 *
 * Bolha represents filters with bracketed query keys (`price[min]`,
 * `condition[used]`, `geo[locationIds]`) and orders them canonically via the
 * `urlParametersOrder` array it publishes in its own state payload. Reusing that
 * order keeps our URLs close to the site's own, which makes results reproducible
 * and cache-friendly. See AGENTS.md 3.3.
 */

import { BolhaInvalidArgumentError } from './errors.js';
import type { Condition, GeoFilter, SortOrder } from '../types/index.js';
import { CONDITIONS, SORT_ORDERS } from '../types/index.js';

/** Canonical parameter order published by Bolha in `pageData.urlParametersOrder`. */
export const URL_PARAMETER_ORDER: readonly string[] = [
  'ctl',
  'keywords',
  'categoryId',
  'showAllCategories',
  'price[min]',
  'price[max]',
  'price',
  'condition[new]',
  'condition[used]',
  'condition[defective]',
  'condition',
  'geo[lat]',
  'geo[lng]',
  'geo[radius]',
  'geo[locationIds]',
  'geo[autoComplete]',
  'geo',
  'adsWithImages',
  'dontMatchAdDescription',
  'isOnlinePaymentEnabled',
  'firstCreatedTs',
  'forceOriginalSearchTerm',
  'adaptedCategoryId',
  'sort',
  'page',
  'webshopProductLink',
];

export type ParamValue = string | number | boolean | string[] | number[] | null | undefined;
export type Params = Record<string, ParamValue>;

/**
 * Serialise params to a query string, omitting empty values.
 * Array values repeat the key, which is Bolha's own style.
 */
export function buildQueryString(params: Params): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === null || value === undefined || value === '') continue;
    if (Array.isArray(value)) {
      for (const item of value) {
        if (item === null || item === undefined || item === '') continue;
        search.append(key, String(item));
      }
      continue;
    }
    if (typeof value === 'boolean') {
      search.append(key, value ? '1' : '0');
      continue;
    }
    search.append(key, String(value));
  }
  // URLSearchParams percent-encodes brackets; Bolha keeps them literal.
  return search.toString().replace(/%5B/g, '[').replace(/%5D/g, ']');
}

/**
 * Build a Bolha path with a canonically-ordered query string.
 * Unknown keys are appended alphabetically after the known ones.
 */
export function buildUrl(path: string, params: Params, base = 'https://www.bolha.com'): string {
  const rank = new Map(URL_PARAMETER_ORDER.map((key, index) => [key, index]));
  const known = Object.keys(params).filter((key) => rank.has(key));
  const unknown = Object.keys(params).filter((key) => !rank.has(key)).sort();

  const ordered: Params = {};
  const orderedKeys = [
    ...known.sort((a, b) => (rank.get(a) as number) - (rank.get(b) as number)),
    ...unknown,
  ];
  for (const key of orderedKeys) {
    const value = params[key];
    if (value !== undefined) ordered[key] = value;
  }

  const qs = buildQueryString(ordered);
  const normalisedPath = path.startsWith('/') ? path : '/' + path;
  return base.replace(/\/+$/, '') + normalisedPath + (qs ? '?' + qs : '');
}

/** Build the canonical search URL. */
export function searchUrl(options: {
  keywords?: string;
  categoryId?: number;
  priceMin?: number;
  priceMax?: number;
  conditions?: Condition[];
  sort?: SortOrder;
  page?: number;
  geo?: GeoFilter;
  adsWithImages?: boolean;
  dontMatchAdDescription?: boolean;
  isOnlinePaymentEnabled?: boolean;
  webshopProductLink?: boolean;
  adaptedCategoryId?: number;
  extraParams?: Params;
  base?: string;
}): string {
  const params: Params = {};
  if (options.keywords) params['keywords'] = options.keywords;
  if (options.categoryId !== undefined) params['categoryId'] = options.categoryId;
  if (options.priceMin !== undefined) params['price[min]'] = options.priceMin;
  if (options.priceMax !== undefined) params['price[max]'] = options.priceMax;

  for (const condition of options.conditions ?? []) {
    assertCondition(condition);
    params['condition[' + condition + ']'] = 1;
  }
  if (options.sort !== undefined) {
    assertSort(options.sort);
    params['sort'] = options.sort;
  }
  if (options.page !== undefined && options.page > 1) params['page'] = options.page;
  applyGeo(params, options.geo);
  if (options.adsWithImages) params['adsWithImages'] = 1;
  if (options.dontMatchAdDescription) params['dontMatchAdDescription'] = 1;
  if (options.isOnlinePaymentEnabled) params['isOnlinePaymentEnabled'] = 1;
  if (options.webshopProductLink) params['webshopProductLink'] = 1;
  if (options.adaptedCategoryId !== undefined) params['adaptedCategoryId'] = options.adaptedCategoryId;
  if (options.extraParams) {
    for (const [key, value] of Object.entries(options.extraParams)) params[key] = value;
  }
  return buildUrl('/search/', params, options.base);
}

/** Build the canonical category browse URL. */
export function categoryUrl(options: {
  slug: string;
  page?: number;
  sort?: SortOrder;
  priceMin?: number;
  priceMax?: number;
  conditions?: Condition[];
  geo?: GeoFilter;
  adsWithImages?: boolean;
  extraParams?: Params;
  base?: string;
}): string {
  const slug = normaliseSlug(options.slug);
  if (!slug) throw new BolhaInvalidArgumentError('A category slug is required.');

  const params: Params = {};
  if (options.page !== undefined && options.page > 1) params['page'] = options.page;
  if (options.sort !== undefined) {
    assertSort(options.sort);
    params['sort'] = options.sort;
  }
  if (options.priceMin !== undefined) params['price[min]'] = options.priceMin;
  if (options.priceMax !== undefined) params['price[max]'] = options.priceMax;

  for (const condition of options.conditions ?? []) {
    assertCondition(condition);
    params['condition[' + condition + ']'] = 1;
  }
  applyGeo(params, options.geo);
  if (options.adsWithImages) params['adsWithImages'] = 1;
  if (options.extraParams) {
    for (const [key, value] of Object.entries(options.extraParams)) params[key] = value;
  }
  return buildUrl('/' + slug, params, options.base);
}

function applyGeo(params: Params, geo?: GeoFilter): void {
  if (!geo) return;
  if (geo.latitude !== undefined) params['geo[lat]'] = geo.latitude;
  if (geo.longitude !== undefined) params['geo[lng]'] = geo.longitude;
  if (geo.radius !== undefined) params['geo[radius]'] = geo.radius;
  if (geo.locationIds && geo.locationIds.length > 0) params['geo[locationIds]'] = geo.locationIds;
}

/** Strip scheme, surrounding slashes and any query/hash from a category slug. */
export function normaliseSlug(slug: string): string {
  return (
    slug
      .trim()
      .replace(/^https?:\/\/[^/]+/i, '')
      // Drop query/hash BEFORE trimming slashes, otherwise "a/b/?x=1" keeps a
      // trailing slash once the query is removed.
      .split(/[?#]/)[0]!
      .replace(/^\/+/, '')
      .replace(/\/+$/, '')
  );
}

export function assertSort(sort: string): asserts sort is SortOrder {
  if (!(SORT_ORDERS as readonly string[]).includes(sort)) {
    throw new BolhaInvalidArgumentError(
      'Unknown sort order "' + sort + '". Supported: ' + SORT_ORDERS.join(', ') + '.',
      { details: { sort, supported: SORT_ORDERS } },
    );
  }
}

export function assertCondition(condition: string): asserts condition is Condition {
  if (!(CONDITIONS as readonly string[]).includes(condition)) {
    throw new BolhaInvalidArgumentError(
      'Unknown condition "' + condition + '". Supported: ' + CONDITIONS.join(', ') + '.',
      { details: { condition, supported: CONDITIONS } },
    );
  }
}

/** Parse Bolha's localised thousands format ("1.234") into a number. */
export function parseBolhaCount(value: string | null | undefined): number | null {
  if (value === null || value === undefined) return null;
  const cleaned = value.replace(/[^\d]/g, '');
  if (cleaned === '') return null;
  const n = Number.parseInt(cleaned, 10);
  return Number.isFinite(n) ? n : null;
}

/** Human labels matching Bolha's Slovenian UI. */
export const SORT_LABELS: Record<SortOrder, string> = {
  relevance: 'Primernost',
  new: 'Najnovejši',
  old: 'Najstarejši',
  cheap: 'Z nižjo ceno',
  expensive: 'Z višjo ceno',
  distance: 'Po oddaljenosti',
};

export const CONDITION_LABELS: Record<Condition, string> = {
  new: 'novo',
  used: 'rabljeno',
  defective: 'poškodovano/pokvarjeno',
};