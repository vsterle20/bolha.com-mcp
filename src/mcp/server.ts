/**
 * MCP server exposing the Bolha client as tools.
 *
 * Design notes:
 *
 *  - Input schemas are `z.strictObject` so unknown arguments are rejected
 *    instead of silently ignored. See research/MCP_SDK_NOTES.md.
 *  - Every tool declares an `outputSchema`; the SDK validates our
 *    `structuredContent` against it before the result leaves the process.
 *  - Results are deliberately compact. Search returns just enough to decide
 *    which listings are worth opening, so an agent does not have to pull every
 *    description into its context. `bolha_get_listing` fetches the full detail.
 *  - Numeric Bolha internals (category ids, bracketed parameter names) are
 *    resolved by the core client, so callers work in human-readable terms.
 */

import { McpServer } from '@modelcontextprotocol/server';
import { StdioServerTransport } from '@modelcontextprotocol/server/stdio';
import * as z from 'zod/v4';
import { pathToFileURL } from 'node:url';

import { BolhaClient, LIMITS } from '../core/client.js';
import { isBolhaError } from '../core/errors.js';
import { CONDITION_LABELS, SORT_LABELS } from '../core/url.js';
import { CONDITIONS, SORT_ORDERS } from '../types/index.js';

/** Bounded defaults: an agent should never be able to flood a context window. */
const MAX_LISTINGS = 100;
const MAX_DESCRIPTION_CHARS = 4000;

// Common URL parameters are owned by the explicit tool arguments (and region
// resolution), even when those arguments are omitted. Do not let the escape
// hatch override them or alter control/search behaviour.
const reservedFilterRoots = new Set([
  'ctl', 'keywords', 'categoryid', 'showallcategories', 'price', 'condition',
  'geo', 'adswithimages', 'dontmatchaddescription', 'isonlinepaymentenabled',
  'firstcreatedts', 'forceoriginalsearchterm', 'adaptedcategoryid', 'sort',
  'page', 'webshopproductlink', 'region', 'locality', 'limit', 'query',
  'category', 'minprice', 'maxprice', 'conditions', 'withimagesonly',
  '__proto__', 'prototype', 'constructor',
]);
const filterKey = z.string().max(128).regex(/^[A-Za-z][A-Za-z0-9_]*(?:\[[A-Za-z0-9_]+\])*$/)
  .refine((key) => !reservedFilterRoots.has(key.split('[')[0]!.toLowerCase()),
    'Common parameters cannot be used as category filters.');
const filterValue = z.union([
  z.string().min(1).max(500),
  z.number().finite(),
  z.boolean(),
  z.array(z.string().min(1).max(500)).min(1).max(50),
]);
const categoryFilters = z.record(filterKey, filterValue)
  .refine((filters) => Object.keys(filters).length <= 50, 'At most 50 category filters are allowed.')
  .optional()
  .describe('Category-specific Bolha parameter names and values from bolha_get_category. Common parameters such as price, sort and page are reserved.');

const priceSchema = z
  .object({
    amount: z.number().nullable().describe('Numeric price, or null when negotiable/hidden/unparseable.'),
    currency: z.literal('EUR'),
    formatted: z.string().describe("Bolha's own rendering, e.g. \"300 €\" or \"Cena po dogovoru\"."),
    isPriceOnRequest: z.boolean(),
    hidePrice: z.boolean(),
  })
  .describe('Price as advertised by the seller.');

const sellerSchema = z
  .object({
    id: z.string().nullable(),
    name: z.string().nullable(),
    kind: z.enum(['private', 'store', 'residential', 'unknown']),
    profileUrl: z.string().nullable(),
    isPhoneVerified: z.boolean(),
    rating: z.number().nullable(),
    reviewCount: z.number().nullable(),
  })
  .describe('Seller summary. Bolha only exposes what it publicly shows.');

const listingSummarySchema = z.object({
  id: z.number().describe('Bolha listing id.'),
  title: z.string(),
  url: z.string().describe('Root-relative path; prefix with https://www.bolha.com to open.'),
  priceFormatted: z.string(),
  location: z.string().nullable(),
  condition: z.string().nullable(),
  createdAtFormatted: z.string().nullable(),
  isPromoted: z.boolean().describe('Paid "izpostavljen" placement. Still a real marketplace listing.'),
  imageUrl: z.string().nullable(),
  sellerName: z.string().nullable(),
});

const searchArgs = z.strictObject({
  query: z.string().min(1).max(200).describe('Search text. Slovenian diacritics are supported.'),
  category: z
    .string()
    .optional()
    .describe('Category slug to restrict to, e.g. "avto-oglasi" or "racunalnistvo". Use bolha_get_categories to discover valid slugs.'),
  categoryId: z
    .number()
    .int()
    .positive()
    .optional()
    .describe('Bolha numeric category id. Prefer the readable "category" slug.'),
  minPrice: z.number().int().min(0).optional().describe('Minimum price in EUR.'),
  maxPrice: z.number().int().min(0).optional().describe('Maximum price in EUR.'),
  conditions: z
    .array(z.enum(['new', 'used', 'defective']))
    .optional()
    .describe('Condition filter: new = novo, used = rabljeno, defective = poškodovano/pokvarjeno.'),
  sort: z
    .enum(['relevance', 'new', 'old', 'cheap', 'expensive', 'distance'])
    .optional()
    .describe('relevance = Primernost, new = Najnovejši, old = Najstarejši, cheap = Z nižjo ceno, expensive = Z višjo ceno, distance = Po oddaljenosti.'),
  page: z.number().int().min(1).max(20).optional().describe('1-based page number. Bolha returns 25 per page.'),
  limit: z.number().int().min(1).max(MAX_LISTINGS).optional().describe(`Maximum listings to return (default 25, cap ${MAX_LISTINGS}).`),
  withImagesOnly: z.boolean().optional().describe('Only listings that have a photo.'),
  extraParams: categoryFilters,
});

const searchOutputShape = {
  totalCount: z.number().describe("Bolha's total number of matches."),
  totalPages: z.number(),
  page: z.number(),
  returned: z.number(),
  listings: z.array(listingSummarySchema),
  nextPage: z.number().nullable().describe('Page number to request next, or null at the end.'),
  url: z.string().describe('Exact Bolha URL these results came from.'),
};

function toSummaryShape(l: import('../types/index.js').ListingSummary): z.infer<typeof listingSummarySchema> {
  return {
    id: l.id,
    title: l.title,
    url: l.url,
    priceFormatted: l.price.formatted || (l.price.isPriceOnRequest ? 'Cena po dogovoru' : ''),
    location: l.location,
    condition: l.condition,
    createdAtFormatted: l.createdAtFormatted,
    isPromoted: l.isPromoted,
    imageUrl: l.image,
    sellerName: l.seller?.profileName ?? l.seller?.username ?? null,
  };
}

/** Uniform error shape so an agent can branch without parsing prose. */
function errorResult(code: string, message: string, details: Record<string, unknown> = {}) {
  const structured = { ok: false as const, error: { code, message, details } };
  return {
    isError: true as const,
    content: [{ type: 'text' as const, text: `${code}: ${message}` }],
    structuredContent: structured,
  };
}

function success(structured: Record<string, unknown>, text: string) {
  return {
    content: [{ type: 'text' as const, text }],
    structuredContent: structured,
  };
}

export function createBolhaMcpServer(client: BolhaClient = new BolhaClient()): McpServer {
  const server = new McpServer({ name: 'bolha', version: '0.1.0' });

  // ------------------------------------------------------------- search ----
  server.registerTool(
    'bolha_search',
    {
      title: 'Search bolha.com',
      description:
        'Search the bolha.com classifieds marketplace (Slovenia). Returns compact listing summaries — enough to choose which listings to open, without loading every description. Use bolha_get_listing afterwards for full details of a specific listing. Prices may be negotiable ("Cena po dogovoru"), in which case priceFormatted carries the seller\'s own wording.',
      inputSchema: searchArgs,
      outputSchema: z.object(searchOutputShape),
    },
    async (args) => {
      try {
        const categoryId = args.categoryId ?? (args.category ? (await client.getCategory(args.category, { includeFilters: false })).id : undefined);
        const finalPage = await client.search({
          query: args.query,
          ...(categoryId !== undefined ? { categoryId } : {}),
          ...(args.minPrice !== undefined ? { priceMin: args.minPrice } : {}),
          ...(args.maxPrice !== undefined ? { priceMax: args.maxPrice } : {}),
          ...(args.conditions !== undefined ? { conditions: args.conditions } : {}),
          ...(args.sort !== undefined ? { sort: args.sort } : {}),
          ...(args.page !== undefined ? { page: args.page } : {}),
          ...(args.limit !== undefined ? { limit: args.limit } : {}),
          ...(args.withImagesOnly !== undefined ? { adsWithImages: args.withImagesOnly } : {}),
          ...(args.extraParams !== undefined ? { extraParams: args.extraParams } : {}),
        });

        const structured = {
          totalCount: finalPage.totalCount,
          totalPages: finalPage.totalPages,
          page: finalPage.page,
          returned: finalPage.listings.length,
          listings: finalPage.listings.map(toSummaryShape),
          nextPage: finalPage.page < finalPage.totalPages ? finalPage.page + 1 : null,
          url: finalPage.url,
        };

        const text =
          `${finalPage.totalCount} results for "${args.query}" ` +
          `(page ${finalPage.page}/${finalPage.totalPages || 1}, showing ${finalPage.listings.length}).\n` +
          finalPage.listings
            .map((l) => `- #${l.id} ${l.title} — ${l.price.formatted} [${l.url}]`)
            .join('\n');
        return success(structured, text);
      } catch (error) {
        return toError(error);
      }
    },
  );

  // --------------------------------------------------------- categories ----
  server.registerTool(
    'bolha_get_categories',
    {
      title: 'List bolha.com categories',
      description:
        'List bolha.com top-level categories with their subcategories. Use this to discover valid category slugs before searching or browsing. Note that some top-level entries (e.g. "avto-moto", "nepremicnine") are landing pages with no listings of their own — use one of their subcategories instead.',
      inputSchema: z.strictObject({}),
      outputSchema: z.object({
        categories: z.array(
          z.object({
            id: z.union([z.number(), z.string()]),
            title: z.string(),
            url: z.string(),
            listingsCountFormatted: z.string().nullable(),
            subcategories: z.array(
              z.object({
                id: z.union([z.number(), z.string()]),
                title: z.string(),
                url: z.string(),
                listingsCountFormatted: z.string().nullable(),
              }),
            ),
          }),
        ),
      }),
    },
    async () => {
      try {
        const categories = await client.getTopCategories();
        const structured = {
          categories: categories.map((c) => ({
            id: c.id,
            title: c.title,
            url: c.url,
            listingsCountFormatted: c.listingsCountFormatted,
            subcategories: (c.subcategories ?? []).map((s) => ({
              id: s.id,
              title: s.title,
              url: s.url,
              listingsCountFormatted: s.listingsCountFormatted,
            })),
          })),
        };
        const text = categories
          .map(
            (c) =>
              `${c.title} (${c.url})\n` +
              (c.subcategories ?? []).map((s) => `    ${s.title} (${s.url})`).join('\n'),
          )
          .join('\n');
        return success(structured, text);
      } catch (error) {
        return toError(error);
      }
    },
  );

  // ----------------------------------------------------------- category ----
  server.registerTool(
    'bolha_get_category',
    {
      title: 'Inspect one bolha.com category',
      description:
        'Get one category\'s subcategories, available filters and sort orders. Call this before filtering by a category-specific attribute (e.g. vehicle mileage or engine power), because each category advertises different filters.',
      inputSchema: z.strictObject({
        category: z.string().min(1).describe('Category slug or full Bolha URL, e.g. "avto-oglasi".'),
      }),
      outputSchema: z.object({
        id: z.union([z.number(), z.string()]),
        title: z.string(),
        breadcrumbs: z.array(z.object({ caption: z.string(), url: z.string().nullable() })),
        listingsCount: z.number().nullable(),
        subcategories: z.array(
          z.object({ id: z.union([z.number(), z.string()]), title: z.string(), url: z.string() }),
        ),
        filters: z.array(
          z.object({
            id: z.string(),
            type: z.string(),
            label: z.string().nullable(),
            parameterNames: z.array(z.string()),
            choices: z.array(z.object({ id: z.string(), label: z.string() })),
            hasDynamicChoices: z.boolean(),
          }),
        ),
        sortOptions: z.array(z.object({ id: z.string(), label: z.string() })),
      }),
    },
    async ({ category }) => {
      try {
        const detail = await client.getCategory(category);
        const structured = {
          id: detail.id,
          title: detail.title,
          breadcrumbs: detail.breadcrumbs.map((b) => ({ caption: b.caption, url: b.url })),
          listingsCount: detail.listingsCount,
          subcategories: detail.subcategories.map((s) => ({ id: s.id, title: s.title, url: s.url })),
          filters: detail.filters.map((f) => ({
            id: f.id,
            type: f.type,
            label: f.label,
            parameterNames: f.parameterNames,
            choices: f.choices,
            hasDynamicChoices: f.hasDynamicChoices,
          })),
          sortOptions: detail.sort.map((s) => ({ id: s.id, label: s.label })),
        };
        const text = [
          `${detail.title} — ${detail.listingsCount ?? '?'} listings`,
          `Subcategories: ${detail.subcategories.map((s) => s.title).join(', ') || '(none — this is a leaf category)'}`,
          `Sort: ${detail.sort.map((s) => `${s.id}=${s.label}`).join(', ')}`,
          `Filters: ${detail.filters.map((f) => f.id).join(', ')}`,
        ].join('\n');
        return success(structured, text);
      } catch (error) {
        return toError(error);
      }
    },
  );

  // ------------------------------------------------------------ listing ----
  server.registerTool(
    'bolha_get_listing',
    {
      title: 'Get one bolha.com listing',
      description:
        'Fetch the full detail of a single listing: description, price, photos, seller, category path and Bolha\'s own attribute table. Accepts the listing URL or path returned by bolha_search. A bare numeric id is NOT enough — Bolha URLs include the category and title slug.',
      inputSchema: z.strictObject({
        url: z
          .string()
          .min(1)
          .describe('Full Bolha URL or root-relative path, e.g. "/apple-iphone/prodam-iphone-14-oglas-16445305".'),
        includeDescription: z
          .boolean()
          .optional()
          .describe('Include the full seller description (default true). Set false to save context.'),
      }),
      outputSchema: z.object({
        id: z.number(),
        title: z.string(),
        url: z.string(),
        state: z.string().nullable(),
        source: z.enum(['state', 'html']),
        priceFormatted: z.string().nullable(),
        priceAmount: z.number().nullable(),
        description: z.string().nullable(),
        categoryPath: z.array(z.string()),
        attributes: z.record(z.string(), z.string()),
        imageUrls: z.array(z.string()),
        seller: sellerSchema.nullable(),
        isPromoted: z.boolean().nullable(),
        createdAt: z.string().nullable(),
        expiresAt: z.string().nullable(),
      }),
    },
    async ({ url, includeDescription }) => {
      try {
        const d = await client.getListing(url);
        const description =
          includeDescription === false
            ? null
            : d.description
              ? d.description.length > MAX_DESCRIPTION_CHARS
                ? `${d.description.slice(0, MAX_DESCRIPTION_CHARS)}… [truncated]`
                : d.description
              : null;

        const structured = {
          id: d.id,
          title: d.title,
          url: d.url,
          state: d.state,
          source: d.source,
          priceFormatted: d.price?.formatted ?? null,
          priceAmount: d.price?.amount ?? null,
          description,
          categoryPath: d.breadcrumbs.map((b) => b.caption),
          attributes: d.attributes,
          imageUrls: d.images.map((i) => i.fullUrl),
          seller: d.seller
            ? {
                id: d.seller.id,
                name: d.seller.profileName ?? d.seller.username,
                kind: d.seller.kind,
                profileUrl: d.seller.profileUrl,
                isPhoneVerified: d.seller.isPhoneVerified,
                rating: d.seller.averageRatingAsSeller,
                reviewCount: d.seller.numberOfReviewsAsSeller,
              }
            : null,
          isPromoted: d.isPromoted,
          createdAt: d.createdAt,
          expiresAt: d.expiresAt,
        };

        const text = [
          `${d.title} (#${d.id})`,
          `Price: ${d.price?.formatted ?? 'unknown'}`,
          d.source === 'html' ? 'Partial HTML data; collections may be incomplete.' : '',
          `Category: ${d.breadcrumbs.map((b) => b.caption).join(' > ')}`,
          description ? `\n${description}` : '',
          `\nImages: ${d.images.length}`,
        ]
          .filter(Boolean)
          .join('\n');
        return success(structured, text);
      } catch (error) {
        return toError(error);
      }
    },
  );

  // ------------------------------------------------------------- seller ----
  server.registerTool(
    'bolha_get_seller',
    {
      title: 'Get a bolha.com seller or store profile',
      description:
        'Look up a private seller (bolha.com/uporabnik/<slug>) or a business store (bolha.com/trgovina/<slug>). Returns the profile header plus that seller\'s current listings. Bolha shows no phone numbers to anonymous clients, so none are returned.',
      inputSchema: z.strictObject({
        seller: z
          .string()
          .min(1)
          .describe('Username slug, e.g. "_borut_007", or a full /uporabnik/ or /trgovina/ URL.'),
        limit: z.number().int().min(1).max(20).optional().describe('Max listings to return (default 10).'),
      }),
      outputSchema: z.object({
        kind: z.enum(['private', 'store']),
        slug: z.string(),
        url: z.string(),
        name: z.string().nullable(),
        isPhoneVerified: z.boolean(),
        location: z.string().nullable(),
        listingsCount: z.number().nullable(),
        listings: z.array(listingSummarySchema),
      }),
    },
    async ({ seller, limit }) => {
      try {
        const p = await client.getSeller(seller, limit !== undefined ? { limit } : {});
        const structured = {
          kind: p.kind,
          slug: p.slug,
          url: p.url,
          name: p.name,
          isPhoneVerified: p.isPhoneVerified,
          location: p.location,
          listingsCount: p.listingsCount,
          listings: p.listings.map(toSummaryShape),
        };
        const text = [
          `${p.name ?? p.slug} (${p.kind}) — ${p.url}`,
          `${p.listings.length} listings`,
          ...p.listings.map((l) => `- #${l.id} ${l.title} — ${l.price.formatted}`),
        ].join('\n');
        return success(structured, text);
      } catch (error) {
        return toError(error);
      }
    },
  );

  // ------------------------------------------------------------- browse ----
  server.registerTool(
    'bolha_browse_category',
    {
      title: 'Browse a bolha.com category',
      description:
        'List the newest or cheapest listings inside one category without a text search. Use a leaf category such as "avto-oglasi" — top-level entries like "avto-moto" are landing pages and will return a PARENT_CATEGORY error explaining which subcategory to use.',
      inputSchema: z.strictObject({
        category: z.string().min(1).describe('Category slug, e.g. "avto-oglasi".'),
        region: z
          .string()
          .min(1)
          .optional()
          .describe('Region slug to filter by, e.g. "koroska". Works in ANY category: exact where Bolha publishes locality paths, otherwise a radius around the region centre. See bolha_get_regions.'),
        sort: z
          .enum(['relevance', 'new', 'old', 'cheap', 'expensive', 'distance'])
          .optional()
          .describe('Sort order. new = Najnovejši, cheap = Z nižjo ceno.'),
        minPrice: z.number().int().min(0).optional(),
        maxPrice: z.number().int().min(0).optional(),
        page: z.number().int().min(1).max(20).optional(),
        limit: z.number().int().min(1).max(MAX_LISTINGS).optional(),
        extraParams: categoryFilters,
      }),
      outputSchema: z.object(searchOutputShape),
    },
    async (args) => {
      try {
        const page = await client.browseCategory(args.category, {
          ...(args.region !== undefined ? { region: args.region } : {}),
          ...(args.sort !== undefined ? { sort: args.sort } : {}),
          ...(args.minPrice !== undefined ? { priceMin: args.minPrice } : {}),
          ...(args.maxPrice !== undefined ? { priceMax: args.maxPrice } : {}),
          ...(args.page !== undefined ? { page: args.page } : {}),
          ...(args.limit !== undefined ? { limit: args.limit } : {}),
          ...(args.extraParams !== undefined ? { extraParams: args.extraParams } : {}),
        });
        const structured = {
          totalCount: page.totalCount,
          totalPages: page.totalPages,
          page: page.page,
          returned: page.listings.length,
          listings: page.listings.map(toSummaryShape),
          nextPage: page.page < page.totalPages ? page.page + 1 : null,
          url: page.url,
        };
        const text =
          `${page.totalCount} listings in ${args.category} ` +
          `(page ${page.page}/${page.totalPages || 1})\n` +
          page.listings.map((l) => `- #${l.id} ${l.title} — ${l.price.formatted}`).join('\n');
        return success(structured, text);
      } catch (error) {
        return toError(error);
      }
    },
  );

  // -------------------------------------------------------------- facets ----
  server.registerTool(
    'bolha_get_facets',
    {
      title: 'List a bolha.com category\'s facets',
      description:
        'List the facet sub-pages Bolha links from a category — vehicle makes for /avto-oglasi, brand tags for /racunalnistvo, and so on. Use this when you need to narrow a category search by make or brand: some Bolha filter widgets are populated from an internal endpoint that is not publicly reachable, so their allowed values cannot be listed, but the equivalent facet pages are crawlable and can be passed straight to bolha_browse_category.',
      inputSchema: z.strictObject({
        category: z
          .string()
          .min(1)
          .describe('Category slug, e.g. "avto-oglasi". Returns makes; "racunalnistvo" returns brand tags.'),
        limit: z.number().int().min(1).max(500).optional().describe('Maximum facets to return (default 200).'),
      }),
      outputSchema: z.object({
        category: z.string(),
        count: z.number(),
        facets: z.array(
          z.object({
            slug: z.string(),
            url: z.string(),
            name: z.string(),
          }),
        ),
      }),
    },
    async ({ category, limit }) => {
      try {
        const facets = await client.getCategoryFacets(category, limit !== undefined ? { limit } : {});
        const structured = { category, count: facets.length, facets };
        const text =
          facets.length === 0
            ? `No facet sub-pages found for "${category}".`
            : `${facets.length} facets under ${category} (pass a slug to bolha_browse_category):\n` +
              facets.map((f) => `- ${f.name} (${f.url})`).join('\n');
        return success(structured, text);
      } catch (error) {
        return toError(error);
      }
    },
  );

  // ----------------------------------------------------------- locations ----
  server.registerTool(
    'bolha_get_locations',
    {
      title: 'List bolha.com localities',
      description:
        'List Slovenian localities (regions and towns) that Bolha publishes, optionally scoped to one category or filtered by free text. Use this to filter by place: each slug is a normal Bolha category path segment, so pass category + / + slug to bolha_browse_category (for example prodaja-hise/maribor). SCOPE: Bolha publishes locality paths ONLY for real-estate categories -- vehicles, computers and phones return 404 on that shape. Call bolha_get_location_categories first if unsure. Bolha does not expose postal codes, coordinates or name-based radius filtering.',
      inputSchema: z.strictObject({
        query: z
          .string()
          .min(1)
          .optional()
          .describe('Free text matched against locality slugs, e.g. "ljubljana" or "maribor".'),
        category: z
          .string()
          .min(1)
          .optional()
          .describe('Restrict to localities Bolha publishes for this category, e.g. "prodaja-hise".'),
        regionsOnly: z.boolean().optional().describe('Return only regional buckets (zupanija or broader areas).'),
        limit: z.number().int().min(1).max(500).optional().describe('Maximum localities to return (default 100).'),
      }),
      outputSchema: z.object({
        total: z.number(),
        regions: z.number(),
        locations: z.array(
          z.object({
            slug: z.string(),
            name: z.string(),
            url: z.string(),
            isRegion: z.boolean(),
          }),
        ),
      }),
    },
    async ({ query, category, regionsOnly, limit }) => {
      try {
        const found =
          query !== undefined
            ? await client.findLocations(query, category ? { category } : {})
            : await client.getLocations(category ? { category } : {});
        const filtered = regionsOnly ? found.filter((l) => l.isRegion) : found;
        const capped = filtered.slice(0, limit ?? 100);
        const structured = {
          total: found.length,
          regions: found.filter((l) => l.isRegion).length,
          locations: capped,
        };
        const tag = (l: { isRegion: boolean }) => (l.isRegion ? ' [region]' : '');
        const text =
          capped.length === 0
            ? `No Bolha locality matched${query ? ` "${query}"` : ''}.`
            : `${found.length} localities (${structured.regions} regions). Browse one with bolha_browse_category:\n` +
              capped.map((l) => `- ${l.name}${tag(l)}  ${l.url}`).join('\n');
        return success(structured, text);
      } catch (error) {
        return toError(error);
      }
    },
  );
  // ------------------------------------------------- location categories ----
  server.registerTool(
    'bolha_get_location_categories',
    {
      title: 'Which bolha.com categories support locality filtering',
      description:
        'List the categories where Bolha accepts a /<category>/<locality> path, with how many localities and regions each has. IMPORTANT: locality filtering works ONLY in these real-estate categories; /avto-oglasi/ljubljana and /racunalnistvo/ljubljana return 404. To filter vehicles, computers or phones by place, use coordinates instead (bolha_browse_category takes no location, so combine with a text search that names the town, or use bolha_search).',
      inputSchema: z.strictObject({}),
      outputSchema: z.object({
        count: z.number(),
        note: z.string(),
        categories: z.array(
          z.object({
            category: z.string(),
            url: z.string(),
            localityCount: z.number(),
            regionCount: z.number(),
          }),
        ),
      }),
    },
    async () => {
      try {
        const rows = await client.getLocationCategories();
        const structured = {
          count: rows.length,
          note:
            'Locality paths exist only for these real-estate categories. Other categories must be filtered by coordinates.',
          categories: rows,
        };
        const text =
          `${rows.length} categories support <category>/<locality> filtering:\n` +
          rows.map((r) => `- ${r.category}: ${r.localityCount} localities, ${r.regionCount} regions`).join('\n') +
          '\n\nOther categories (vehicles, computers, phones, ...) accept no locality path.';
        return success(structured, text);
      } catch (error) {
        return toError(error);
      }
    },
  );
  // -------------------------------------------------------------- regions ----
  server.registerTool(
    'bolha_get_regions',
    {
      title: 'List Slovenian regions on bolha.com',
      description:
        'List the eleven Slovenian statistical regions Bolha publishes as locality buckets (Gorenjska, Goriska, Jugovzhodna Slovenija, Koroska, Obalno-krška, Osrednjeslovenska, Podravska, Pomurska, Posavska, Savinjska, Zasavska). Use the returned slug with bolha_browse_category ("<category>/<region>") or with bolha_search_in_location. For a specific town instead of a region, use bolha_get_locations and filter for isRegion=false.',
      inputSchema: z.strictObject({
        category: z
          .string()
          .min(1)
          .optional()
          .describe('Restrict to regions published for this category, e.g. "prodaja-hise".'),
      }),
      outputSchema: z.object({
        count: z.number(),
        regions: z.array(
          z.object({ slug: z.string(), name: z.string(), url: z.string(), isRegion: z.boolean() }),
        ),
      }),
    },
    async ({ category }) => {
      try {
        const regions = await client.getRegions(category ? { category } : {});
        const structured = { count: regions.length, regions };
        const text =
          regions.length === 0
            ? 'No regions found.'
            : `${regions.length} Slovenian regions:\n` +
              regions.map((r) => `- ${r.name} (${r.url})`).join('\n');
        return success(structured, text);
      } catch (error) {
        return toError(error);
      }
    },
  );

  // ------------------------------------------------------ search in region ----
  server.registerTool(
    'bolha_search_in_location',
    {
      title: 'Search bolha.com inside a region or town',
      description:
        'Search for text inside one region or town, e.g. houses for sale in Koroska. Bolha cannot combine a text search with a locality server-side (keywords are silently ignored on a locality page), so this browses the locality and filters the text locally: results are exact, but only over the listings it fetched. Read scannedTotal and truncatedScan in the output - if truncatedScan is true, some listings may not have been inspected and you can raise the limit. Without a text term, prefer bolha_browse_category, which is a true server-side filter. Note: locality paths exist only for real-estate categories; call bolha_get_location_categories to check.',
      inputSchema: z.strictObject({
        query: z.string().min(1).describe('Text to match in the listing title.'),
        category: z.string().min(1).describe('Category the locality belongs to, e.g. "prodaja-hise".'),
        region: z.string().min(1).optional().describe('Region slug, e.g. "koroska". Wins nothing over locality.'),
        locality: z.string().min(1).optional().describe('Town slug, e.g. "maribor". Takes precedence over region.'),
        limit: z.number().int().min(1).max(200).optional().describe('How many locality listings to scan (default 25). Raise it if truncatedScan is true.'),
      }),
      outputSchema: z.object({
        matchTotal: z.number(),
        scannedTotal: z.number(),
        truncatedScan: z.boolean(),
        listings: z.array(listingSummarySchema),
      }),
    },
    async ({ query, category, region, locality, limit }) => {
      try {
        const r = await client.searchInLocation({
          categorySlug: category,
          query,
          ...(region !== undefined ? { region } : {}),
          ...(locality !== undefined ? { locality } : {}),
          ...(limit !== undefined ? { limit } : {}),
        });
        const structured = {
          matchTotal: r.matchTotal,
          scannedTotal: r.scannedTotal,
          truncatedScan: r.truncatedScan,
          listings: r.listings.map(toSummaryShape),
        };
        const text =
          `${r.matchTotal} match${r.matchTotal === 1 ? '' : 'es'} for "${query}" ` +
          `(scanned ${r.scannedTotal}${r.truncatedScan ? ', scan truncated — raise limit' : ''}):\n` +
          r.listings.map((l) => `- #${l.id} ${l.title} — ${l.price.formatted} [${l.location ?? '?'}]`).join('\n');
        return success(structured, text);
      } catch (error) {
        return toError(error);
      }
    },
  );
  return server;
}

function toError(error: unknown) {
  if (isBolhaError(error)) {
    return errorResult(error.code, error.message, error.details);
  }
  return errorResult('UNKNOWN', error instanceof Error ? error.message : String(error));
}

// ---------------------------------------------------------------- entry ----

async function main(): Promise<void> {
  const client = new BolhaClient({
    ...(process.env.BOLHA_VERBOSE === '1' ? { logger: (m: string) => process.stderr.write(m + '\n') } : {}),
    ...(process.env.BOLHA_CACHE_DIR ? { cacheDir: process.env.BOLHA_CACHE_DIR } : {}),
    ...(process.env.BOLHA_USER_AGENT ? { userAgent: process.env.BOLHA_USER_AGENT } : {}),
    cache: process.env.BOLHA_NO_CACHE !== '1',
  });

  const server = createBolhaMcpServer(client);
  // stdout is the JSON-RPC channel; all logging must go to stderr.
  if (process.env.BOLHA_VERBOSE === '1') {
    process.stderr.write(
      `bolha MCP server ready — sorts: ${SORT_ORDERS.map((s) => `${s}=${SORT_LABELS[s]}`).join(', ')}; ` +
        `conditions: ${CONDITIONS.map((c) => `${c}=${CONDITION_LABELS[c]}`).join(', ')}; cap ${LIMITS.maxListings}\n`,
    );
  }
  await server.connect(new StdioServerTransport());
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error: unknown) => {
    process.stderr.write(`Fatal: ${error instanceof Error ? error.stack ?? error.message : String(error)}\n`);
    process.exit(1);
  });
}
