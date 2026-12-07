/**
 * Normalisers converting Bolha's raw state objects into our public types.
 *
 * Everything here is defensive: Bolha omits or nulls fields depending on the
 * seller type and category, so each field is read defensively and omitted rather
 * than fabricated. See AGENTS.md 3.4 and 3.5.
 */

import type {
  Breadcrumb,
  Category,
  FilterChoice,
  FilterDefinition,
  ListingAbstract,
  ListingDetail,
  ListingHighlight,
  ListingImage,
  ListingPage,
  ListingSummary,
  Price,
  SellerKind,
  SellerSummary,
  SortOption,
} from '../types/index.js';
import { decodeEntities, normaliseWhitespace } from './state.js';
import { parseBolhaCount } from '../core/url.js';

type Dict = Record<string, unknown>;

const asDict = (value: unknown): Dict => (value && typeof value === 'object' ? (value as Dict) : {});
const asArray = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
const str = (value: unknown): string | null => {
  if (typeof value === 'string') {
    const trimmed = value.trim();
    return trimmed === '' ? null : trimmed;
  }
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  return null;
};
const num = (value: unknown): number | null => {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string') {
    const parsed = parseLocaleNumber(value);
    if (parsed !== null) return parsed;
  }
  return null;
};

/**
 * Parse a number out of a Bolha-formatted string.
 *
 * Bolha is inconsistent about separators: "1.234,56" (Slovenian, full stop as
 * thousands separator) and "1,234.56" (English) both occur, as do prices like
 * "48,99 €" and "1.25 €". We decide the separator meaning by looking at the
 * digits that follow it, which handles both conventions without guessing.
 */
export function parseLocaleNumber(input: string): number | null {
  const text = input.replace(/[^\d,.'\-\s]/g, '').trim();
  if (text === '') return null;

  const negative = /^\s*-/.test(text) || /-\s*\d/.test(text);
  const digits = text.replace(/[^\d.]/g, '');

  // No separator at all.
  if (!/[.,]/.test(text)) {
    const n = Number.parseInt(digits, 10);
    return Number.isFinite(n) ? (negative ? -n : n) : null;
  }

  const lastComma = text.lastIndexOf(',');
  const lastDot = text.lastIndexOf('.');
  let normalised: string;

  if (lastComma > -1 && lastDot > -1) {
    // Whichever separator comes last is the decimal point.
    normalised = lastComma > lastDot ? text.replace(/\./g, '').replace(',', '.') : text.replace(/,/g, '');
  } else if (lastComma > -1) {
    // A single comma: decimal if it has 1-2 digits after, else a thousands separator.
    const after = text.length - lastComma - 1;
    normalised = after === 3 ? text.replace(/,/g, '') : text.replace(',', '.');
  } else {
    const after = text.length - lastDot - 1;
    normalised = after === 3 ? text.replace(/\./g, '') : text;
  }

  const parsed = Number.parseFloat(normalised);
  return Number.isFinite(parsed) ? (negative ? -parsed : parsed) : null;
}
const bool = (value: unknown): boolean => value === true || value === 'true' || value === 1 || value === '1';

/**
 * Build a Price from any combination of Bolha fields.
 *
 * Bolha's numeric price is authoritative when present. `priceFormatted` is always
 * preserved because Bolha renders meaningful non-numeric prices such as
 * "Cena po dogovoru" (price on request).
 */
export function toPrice(source: Dict): Price {
  const formatted = str(source['priceFormatted']) ?? '';
  const rawAmount = num(source['price']);
  // Search result cards expose only priceFormatted, never a numeric field, so we
  // derive the amount from the rendered text. "Cena po dogovoru" and similar
  // yield null, which is the honest answer.
  const amount = rawAmount ?? parseLocaleNumber(formatted);
  const minFormatted = str(source['priceMinFormatted']);
  const maxFormatted = str(source['priceMaxFormatted']);
  const price: Price = {
    amount,
    currency: 'EUR',
    formatted,
    isPriceOnRequest: bool(source['isPriceOnRequest']),
    hidePrice: bool(source['hidePrice']),
  };
  if (minFormatted !== null) price.min = { amount: num(source['priceMin']), formatted: minFormatted };
  if (maxFormatted !== null) price.max = { amount: num(source['priceMax']), formatted: maxFormatted };
  return price;
}

function toAbstracts(value: unknown): ListingAbstract[] {
  return asArray(value)
    .map((entry) => {
      const d = asDict(entry);
      const caption = str(d['caption']);
      const val = str(d['value']);
      if (caption === null || val === null) return null;
      const abstract: ListingAbstract = { caption, value: val };
      if (bool(d['highlight'])) abstract.highlight = true;
      return abstract;
    })
    .filter((x): x is ListingAbstract => x !== null);
}

function toHighlights(value: unknown): ListingHighlight[] {
  return asArray(value)
    .map((entry) => {
      const d = asDict(entry);
      const id = str(d['id']);
      const label = str(d['label']);
      const val = str(d['value']);
      if (id === null || label === null || val === null) return null;
      const highlight: ListingHighlight = { id, label, value: val };
      return highlight;
    })
    .filter((x): x is ListingHighlight => x !== null);
}

function toSellerKind(source: Dict): SellerKind {
  if (bool(source['isStore'])) return 'store';
  if (bool(source['isResidentialSeller'])) return 'residential';
  if (bool(source['isSeller'])) return 'private';
  return 'unknown';
}

export function toSellerSummary(value: unknown): SellerSummary | null {
  if (!value || typeof value !== 'object') return null;
  const d = asDict(value);
  const id = str(d['id']);
  if (id === null && str(d['profileUrl']) === null && str(d['profileName']) === null) return null;

  const seller: SellerSummary = {
    id,
    username: str(d['userName']),
    profileName: str(d['profileName']),
    profileUrl: str(d['profileUrl']),
    profilePictureUrl: str(d['profilePictureUrl']),
    isPhoneVerified: bool(d['isPhoneVerified']),
    kind: toSellerKind(d),
    isStore: bool(d['isStore']),
    isResidentialSeller: bool(d['isResidentialSeller']),
    isSeller: bool(d['isSeller']),
    isBuyer: bool(d['isBuyer']),
    averageRatingAsSeller: num(d['averageRatingAsSeller']),
    numberOfReviewsAsSeller: num(d['numberOfReviewsAsSeller']),
  };

  // Bolha omits profileUrl on search cards but always includes the owner id.
  // /uporabnik/<username> is the real path (a numeric id 404s), so we cannot
  // synthesise a URL from the id; we simply record that the profile exists and
  // let getSeller() resolve it from a detail page instead.
  const contactWebUrl = str(d['contactWebUrl']);
  if (contactWebUrl !== null) seller.contactWebUrl = contactWebUrl;
  const contactEmail = str(d['contactEmail']);
  if (contactEmail !== null) seller.contactEmail = contactEmail;

  const address = asDict(d['address']);
  if (Object.keys(address).length > 0) {
    seller.address = {
      country: str(address['country']),
      region: str(address['region']),
      streetName: str(address['streetName']),
      houseNumber: str(address['houseNumber']),
      town: str(address['town']),
      zipCode: str(address['zipCode']),
    };
  }

  return seller;
}

/**
 * Convert a raw `regularListings[]` / `promotedListings[]` entry.
 * Returns null when the entry lacks the one field we cannot do without: the id.
 */
export function toListingSummary(value: unknown): ListingSummary | null {
  const d = asDict(value);
  const id = num(d['id']);
  const title = str(d['title']);
  if (id === null || title === null) return null;

  const categorySlug = str(d['categorySlug']);
  const titleSlug = str(d['titleSlug']);
  const url = str(d['url']) ?? buildListingUrl(categorySlug, titleSlug, id);

  const abstracts = toAbstracts(d['abstracts']);
  const location =
    str(d['location']) ??
    abstracts.find((a) => a.caption.toLowerCase().includes('lokac'))?.value ??
    null;

  return {
    id,
    title,
    url,
    image: str(d['image']),
    price: toPrice(d),
    categorySlug,
    titleSlug,
    createdAt: str(d['createdAt']),
    createdAtFormatted: str(d['createdAtFormatted']),
    expiresAt: str(d['deadlineAt']) ?? str(d['expiresAt']),
    location,
    condition: str(d['condition']) ?? highlightsCondition(d),
    isPromoted: bool(d['isPromoted']),
    isSaved: bool(d['isSaved']),
    isCompareAvailable: bool(d['isCompareAvailable']),
    isNewCar: bool(d['isNewCar']),
    isOnlinePaymentEnabled: bool(d['isOnlinePaymentEnabled']),
    hasMap: bool(d['hasMap']),
    hasVideo: bool(d['hasVideo']),
    hasVirtualTour: bool(d['hasVirtualTour']),
    abstracts,
    highlights: toHighlights(d['highlights']),
    seller: toSellerSummary(d['owner']),
  };
}

function highlightsCondition(d: Dict): string | null {
  for (const h of toHighlights(d['highlights'])) {
    if (h.id === 'condition') return h.value;
  }
  return null;
}

/** Bolha listing URLs are always /<category-slug>/<title-slug>-oglas-<id>. */
export function buildListingUrl(categorySlug: string | null, titleSlug: string | null, id: number): string {
  const category = categorySlug ?? '';
  const title = titleSlug ?? 'oglas';
  return `/${category}/${title}-oglas-${id}`.replace(/\/{2,}/g, '/');
}

/** Convert the whole page payload into a ListingPage. */
export function toListingPage(pageData: unknown, url: string, fallbackPage = 1): ListingPage {
  const d = asDict(pageData);

  // ONLY these two arrays are search/browse results. Bolha also ships
  // latestListings, recommendedListings, superVauListings and similar decoy
  // arrays even when a search matches nothing, so counting them would turn an
  // empty result into a page full of unrelated ads. See research/EXISTING_PROJECTS.md.
  const promoted = asArray(d['promotedListings'])
    .map(toListingSummary)
    .filter((x): x is ListingSummary => x !== null);
  const regular = asArray(d['regularListings'])
    .map(toListingSummary)
    .filter((x): x is ListingSummary => x !== null);

  // Bolha keeps promoted and regular listings in separate arrays. Both are
  // marketplace listings, so both are returned. They are de-duplicated by id in
  // case a promoted card is also present in the regular feed.
  const seen = new Set<number>();
  const listings: ListingSummary[] = [];
  for (const item of [...promoted, ...regular]) {
    if (seen.has(item.id)) continue;
    seen.add(item.id);
    listings.push(item);
  }

  // listingsCount is Bolha's own total. Trust it over anything we parsed: when a
  // query matches nothing it is 0, even though decoy arrays are still populated.
  const reported = num(d['listingsCount']);
  const totalCount = reported ?? listings.length;
  const totalPages = num(d['totalPageCount']) ?? (listings.length === 0 ? 0 : 1);
  const page = num(asDict(d['fields'])['page']) ?? fallbackPage;

  return {
    listings,
    totalCount,
    totalPages,
    page,
    pageSize: listings.length,
    url,
    promotedCount: promoted.length,
    isEmpty: listings.length === 0,
  };
}

export function toBreadcrumbs(value: unknown): Breadcrumb[] {
  return asArray(value)
    .map((entry) => {
      const d = asDict(entry);
      const caption = str(d['caption']);
      if (caption === null) return null;
      const route = d['route'];
      const url = typeof route === 'string' ? route : str(asDict(route)['url']);
      return { caption: decodeEntities(caption), url, active: bool(d['active']) };
    })
    .filter((x): x is Breadcrumb => x !== null);
}

export function toCategory(value: unknown): Category | null {
  const d = asDict(value);
  // Bolha mixes numeric ids (real categories) with string ids for the two
  // top-level portal entries, so accept either and keep the original value.
  const rawId = d['id'];
  const id =
    typeof rawId === 'number'
      ? rawId
      : typeof rawId === 'string' && rawId.trim() !== ''
        ? rawId
        : null;
  const title = str(d['title']);
  const url = str(d['url']);
  if (id === null || title === null || url === null) return null;
  // Bolha nests subcategories under both subCategories and (on the homepage)
  // subCategories inside mainNavigationCategories entries. Accept either.
  const childSource = d['subCategories'] ?? d['categories'];
  const children = asArray(childSource).map(toCategory).filter((x): x is Category => x !== null);
  return {
    id,
    title,
    url,
    listingsCountFormatted: str(d['listingsCountFormatted']),
    subcategories: children.length > 0 ? children : null,
  };
}

export function toCategories(value: unknown): Category[] {
  // Bolha wraps category lists in an extra array on browse pages
  // (pageData.categories is [[{...},{...}]]). Unwrap until we reach real nodes so
  // callers never have to know which page shape produced the list.
  let current = asArray(value);
  while (current.length === 1 && Array.isArray(current[0])) {
    current = asArray(current[0]);
  }
  return current.map(toCategory).filter((x): x is Category => x !== null);
}

export function toImages(value: unknown): ListingImage[] {
  return asArray(value)
    .map((entry) => {
      const d = asDict(entry);
      const id = str(d['id']);
      const fullUrl = str(d['fullUrl']);
      if (id === null || fullUrl === null) return null;
      return {
        id,
        type: str(d['type']) ?? 'PHOTO',
        thumbnailUrl: str(d['thumbnailUrl']) ?? fullUrl,
        previewUrl: str(d['previewUrl']) ?? fullUrl,
        fullUrl,
        width: num(d['width']),
        height: num(d['height']),
      };
    })
    .filter((x): x is ListingImage => x !== null);
}

export function toSortOptions(sortLayout: unknown): SortOption[] {
  const out: SortOption[] = [];
  const visit = (node: unknown): void => {
    if (Array.isArray(node)) {
      node.forEach(visit);
      return;
    }
    if (!node || typeof node !== 'object') return;
    const d = asDict(node);
    if (str(d['id']) === 'sort' && d['props']) {
      const choices = asArray(asDict(d['props'])['choices']);
      for (const choice of choices) {
        const c = asDict(choice);
        const id = str(c['id']) ?? str(c['value']);
        const label = str(c['label']);
        if (id !== null && label !== null) out.push({ id: id as SortOption['id'], label });
      }
    }
    for (const value of Object.values(d)) visit(value);
  };
  visit(sortLayout);
  return out;
}

/** True when a `choices` value is a lazy proxy reference rather than inline data. */
function isProxyRef(value: unknown): boolean {
  return typeof value === 'string' && /^proxy@/.test(value);
}

export function toFilterDefinitions(filtersLayout: unknown): FilterDefinition[] {
  const out = new Map<string, FilterDefinition>();

  const visit = (node: unknown): void => {
    if (Array.isArray(node)) {
      node.forEach(visit);
      return;
    }
    if (!node || typeof node !== 'object') return;
    const d = asDict(node);

    const id = str(d['id']);
    const type = str(d['type']);
    if (id !== null && type !== null) {
      const props = asDict(d['props']);
      const rawChoices = props['choices'];

      const choices: FilterChoice[] = [];
      let dynamic = false;

      if (isProxyRef(rawChoices)) {
        dynamic = true;
      } else if (Array.isArray(rawChoices)) {
        for (const choice of rawChoices) {
          const c = asDict(choice);
          const choiceId = str(c['id']) ?? str(c['value']);
          const label = str(c['label']);
          if (choiceId !== null && label !== null) choices.push({ id: choiceId, label });
        }
      }

      // Range filters encode their sub-parameters as minItemProps / maxItemProps.
      const parameterNames: string[] = [];
      const minItem = asDict(props['minItemProps']);
      const maxItem = asDict(props['maxItemProps']);
      const minName = str(minItem['name']);
      const maxName = str(maxItem['name']);
      if (minName !== null) parameterNames.push(minName);
      if (maxName !== null) parameterNames.push(maxName);
      if (parameterNames.length === 0) {
        const own = str(props['name']);
        if (own !== null) parameterNames.push(own);
      }

      // Checkbox groups such as condition map to condition[new] etc.
      if (parameterNames.length === 1 && choices.length > 0 && type === 'MultipleCheckboxValueOne') {
        const base = (parameterNames[0] as string).replace(/\[.+\]$/, '');
        parameterNames.length = 0;
        for (const choice of choices) parameterNames.push(`${base}[${choice.id}]`);
      }

      if (!out.has(id)) {
        out.set(id, {
          id,
          type,
          label: str(props['label']),
          parameterNames,
          choices,
          hasDynamicChoices: dynamic,
        });
      }
    }

    for (const value of Object.values(d)) visit(value);
  };

  visit(filtersLayout);
  return [...out.values()];
}

/**
 * Flatten the "basic details" box into a plain attribute record.
 * Bolha renders these as caption/value pairs in `items` or similar.
 */
export function toAttributes(box: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  const d = asDict(box);
  if (Object.keys(d).length === 0) return out;

  const push = (value: unknown): void => {
    const item = asDict(value);
    const caption =
      str(item['label']) ?? str(item['caption']) ?? str(item['name']) ?? str(item['fieldName']);
    const val =
      str(item['definition']) ??
      str(item['value']) ??
      str(item['formattedValue']) ??
      str(item['text']);
    if (caption !== null && val !== null && !out[caption]) out[caption] = val;
  };

  for (const key of ['items', 'attributes', 'details', 'values', 'rows']) {
    asArray(d[key]).forEach(push);
  }
  // Some boxes expose a plain record of caption -> value.
  for (const [key, value] of Object.entries(d)) {
    if (['items', 'attributes', 'details', 'values', 'rows', 'caption', 'label', 'title'].includes(key)) continue;
    if (typeof value === 'string' && key.length > 0 && !out[key]) out[key] = value;
  }

  return out;
}

/** Extract the plain-text description from Bolha's description box. */
export function toDescription(box: unknown): string | null {
  const d = asDict(box);
  for (const key of ['text', 'description', 'content', 'value', 'html']) {
    const raw = d[key];
    if (typeof raw === 'string' && raw.trim() !== '') {
      return normaliseWhitespace(decodeEntities(stripHtml(raw)));
    }
  }
  return null;
}

function stripHtml(html: string): string {
  return html
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li)>/gi, '\n')
    .replace(/<[^>]+>/g, '');
}

/** Parse the older server-rendered listing layout, only with corroborating identity. */
export function toLegacyListingDetail(html: string, responseUrl: string): ListingDetail | null {
  const meta = new Map<string, string>();
  for (const tag of html.match(/<meta\b[^>]*>/gi) ?? []) {
    const attrs = new Map<string, string>();
    for (const m of tag.matchAll(/([\w:-]+)\s*=\s*(["'])(.*?)\2/g)) attrs.set(m[1]!.toLowerCase(), decodeEntities(m[3]!));
    const key = attrs.get('property');
    const value = attrs.get('content');
    if (key && value) meta.set(key.toLowerCase(), value);
  }
  if (meta.get('og:type') !== 'product' || !/class=["'][^"']*\bClassifiedDetailBasicDetails\b/i.test(html)) return null;
  const title = meta.get('og:title')?.trim();
  const canonical = meta.get('og:url');
  if (!title || !canonical) return null;
  let parsed: URL;
  let response: URL;
  try { parsed = new URL(canonical); response = new URL(responseUrl, 'https://www.bolha.com'); } catch { return null; }
  const match = parsed.pathname.match(/^\/([^/]+)\/(.+)-oglas-(\d+)\/?$/);
  const responseId = response.pathname.match(/-oglas-(\d+)\/?$/)?.[1];
  if (parsed.hostname !== 'www.bolha.com' || response.hostname !== 'www.bolha.com' || !match || match[3] !== responseId) return null;

  const text = (value: string): string => normaliseWhitespace(decodeEntities(stripHtml(value)));
  const attributes: Record<string, string> = {};
  const section = html.match(/<dl\b[^>]*class=["'][^"']*ClassifiedDetailBasicDetails-list\b[^"']*["'][^>]*>([\s\S]*?)<\/dl>/i)?.[1] ?? '';
  for (const pair of section.matchAll(/<dt\b[^>]*>([\s\S]*?)<\/dt>\s*<dd\b[^>]*>([\s\S]*?)<\/dd>/gi)) {
    const key = text(pair[1]!); const value = text(pair[2]!);
    if (key && value) attributes[key] = value;
  }
  const descriptionHtml = html.match(/<div\b[^>]*class=["'][^"']*\bClassifiedDetailDescription-text\b[^"']*["'][^>]*>([\s\S]*?)<\/div>/i)?.[1];
  return {
    source: 'html', id: Number(match[3]), title, url: parsed.pathname, canonicalUrl: canonical,
    state: null, categorySlug: match[1]!, titleSlug: match[2]!, price: null,
    description: descriptionHtml ? text(descriptionHtml) || null : null,
    createdAt: null, expiresAt: null, createdAtFormatted: null,
    location: attributes['Lokacija'] ?? attributes['Lokacija ponudnika storitev'] ?? null,
    condition: attributes['Stanje'] ?? null, coordinates: null, isApproximateLocation: null,
    viewCount: null, isPromoted: null, isOnlinePaymentEnabled: null, isOwnerSeller: null,
    isOwnerStore: null, isSaveAvailable: null, isCompareAvailable: null,
    attributes, images: [], groundPlans: [], videos: [], breadcrumbs: [], seller: null,
    relatedListings: [], recommendedListings: [], relatedCategories: [], structuredData: null, isRemoved: false,
  };
}

/** Assemble a full ListingDetail from the listing detail page payload. */
export function toListingDetail(pageData: unknown, fallbackUrl: string): ListingDetail {
  const d = asDict(pageData);
  const listing = asDict(d['listing']);
  const boxes = asDict(d['boxes']);
  const media = asDict(d['media']);
  const id = num(listing['id']);
  if (id === null) {
    throw new Error('Listing detail payload is missing a numeric id.');
  }

  const categorySlug = str(listing['categorySlug']);
  const titleSlug = str(listing['titleSlug']);
  const url = str(listing['url']) ?? buildListingUrl(categorySlug, titleSlug, id);

  const attributes: Record<string, string> = {
    ...toAttributes(boxes['basicDetailsBox']),
    ...toAttributes(boxes['systemDetailsBox']),
  };

  const description =
    toDescription(boxes['detailDescriptionBox']) ?? toDescription(boxes['summaryBox']) ?? null;

  const coords = asDict(listing['coordinates']);
  const lat = num(coords['latitude']);
  const lng = num(coords['longitude']);

  const structuredData = asDict(d['structuredData']);

  // Bolha's relatedListingsBox lists related CATEGORIES (entries[]), not ads, and
  // recommendedListingsBox carries only placement config (limit/placement). Neither
  // yields listing summaries, so both correctly stay empty here. Related category
  // links are exposed separately as relatedCategories.
  const related = asArray(boxes['relatedListingsBox'])
    .flatMap((b) => asArray(asDict(b)['listings']))
    .map(toListingSummary)
    .filter((x): x is ListingSummary => x !== null);

  const recommended = asArray(boxes['recommendedListingsBox'])
    .flatMap((b) => asArray(asDict(b)['listings']))
    .map(toListingSummary)
    .filter((x): x is ListingSummary => x !== null);

  return {
    source: 'state',
    id,
    title: str(listing['title']) ?? '',
    url,
    canonicalUrl: str(d['canonicalUrl']),
    state: str(listing['state']),
    categorySlug,
    titleSlug,
    price: toPrice(listing),
    description,
    createdAt: str(listing['createdAt']),
    expiresAt: str(listing['expiresAt']) ?? str(listing['deadlineAt']),
    createdAtFormatted: str(listing['createdAtFormatted']),
    location: str(listing['location']) ?? attributes['Lokacija'] ?? null,
    condition: str(listing['condition']) ?? attributes['Stanje'] ?? null,
    coordinates: lat !== null && lng !== null ? { latitude: lat, longitude: lng } : null,
    isApproximateLocation: bool(listing['isApproximateLocationOnMap']),
    viewCount: num(listing['viewCount']),
    isPromoted: bool(listing['isPaidToBePromoted']),
    isOnlinePaymentEnabled: bool(listing['isOnlinePaymentEnabled']),
    isOwnerSeller: bool(listing['isOwnerSeller']),
    isOwnerStore: bool(listing['isOwnerStore']),
    isSaveAvailable: bool(listing['isSaveAvailable']),
    isCompareAvailable: bool(listing['isCompareAvailable']),
    attributes,
    images: toImages(media['photos']),
    groundPlans: toImages(media['groundPlans']),
    videos: toImages(media['videos']),
    breadcrumbs: toBreadcrumbs(d['breadcrumbs']),
    seller: toSellerSummary(listing['owner']) ?? toSellerSummary(boxes['ownerDetailsBox']),
    relatedListings: related,
    recommendedListings: recommended,
    relatedCategories: asArray(asDict(boxes['relatedListingsBox'])['entries'])
      .map((entry) => {
        const e = asDict(entry);
        const title = str(e['title']);
        const url = str(e['url']);
        return title !== null && url !== null ? { title, url } : null;
      })
      .filter((x): x is { title: string; url: string } => x !== null),
    structuredData: Object.keys(structuredData).length > 0 ? structuredData : null,
    isRemoved: false,
  };
}