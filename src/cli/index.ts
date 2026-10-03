#!/usr/bin/env node
/**
 * The `bolha` command-line interface.
 *
 * Design goals, in order: correct data, predictable machine-readable output,
 * useful errors, sane exit codes. Every command supports `--json` so the CLI can
 * be piped into other programs, and `--verbose` for request-level diagnostics.
 */

import { BolhaClient, LIMITS } from '../core/client.js';
import { BolhaError, isBolhaError } from '../core/errors.js';
import {
  EXIT,
  getBoolean,
  getList,
  getNumber,
  getString,
  parseArgs,
  parseConditions,
  parseSort,
  type ParsedArgs,
} from './args.js';
import {
  bold,
  cyan,
  dim,
  formatCategoryTree,
  formatFilters,
  formatListingDetail,
  formatListingTable,
  formatPageSummary,
  formatSeller,
  formatSortOptions,
  green,
  pad,
  red,
  yellow,
} from './format.js';
import { CONDITION_LABELS, SORT_LABELS } from '../core/url.js';
import { CONDITIONS, SORT_ORDERS } from '../types/index.js';
import { runDoctor } from './doctor.js';

const VERSION = '0.1.0';

const HELP = `${bold('bolha')} — client for bolha.com (Slovenian classifieds)

${bold('USAGE')}
  bolha <command> [options]

${bold('COMMANDS')}
  search <query>          Search listings
  browse <category>       Browse a category by slug or URL
  listing <url|id>        Show one listing (needs the full URL)
  categories              List top-level categories
  category <slug>         Show a category with subcategories and filters
  facets <category>       List a category's facet sub-pages (makes, brands, …)
  locations [category]    List Bolha localities (regions and towns)
  regions [category]      List Slovenian regions (statistical areas)
  towns [category]        List towns and settlements
  location-categories     Show which categories support locality filtering
  filters [category]      Show the filters Bolha advertises
  sort [category]         Show the sort orders Bolha offers
  seller <slug|url>       Show a private seller (/uporabnik/) or store (/trgovina/)
  doctor                  Check that Bolha is reachable and parsing correctly

${bold('SEARCH / BROWSE OPTIONS')}
  --limit <n>             Max listings to return (default 25, cap ${LIMITS.maxListings})
  --page <n>              1-based page number
  --sort <order>          ${SORT_ORDERS.join(' | ')}
  --category <slug>       Restrict to a category slug
  --category-id <n>       Restrict to a Bolha numeric category id
  --min-price <n>         Minimum price in EUR
  --max-price <n>         Maximum price in EUR
  --condition <c>         Repeatable: ${CONDITIONS.join(' | ')}
  --lat <n> --lng <n>     Coordinates for a radius search
  --radius <km>           Radius in km (1,2,5,10,20,50,100,200)
  --region <slug>         Region filter, e.g. koroska (needs --category)
  --locality <slug>       Town filter, e.g. maribor (needs --category)
  --ads-with-images       Only listings with a photo
  --param <k=v>           Escape hatch: any extra Bolha URL parameter (repeatable)

${bold('GLOBAL OPTIONS')}
  --json                  Emit machine-readable JSON (no decoration)
  --verbose, -v           Log each HTTP request
  --timeout <ms>          Per-request timeout (default 20000)
  --concurrency <n>       Max simultaneous requests (default 3)
  --no-cache              Bypass the local cache
  --cache-dir <path>      Cache location (default ~/.bolha/cache)
  --user-agent <ua>       Override the User-Agent
  --retries <n>           Retry attempts for transient failures (default 3)
  --help, -h              Show this help
  --version               Print the version

${bold('EXAMPLES')}
  bolha search "RTX 5090" --json
  bolha search "iPhone" --condition new --min-price 100 --max-price 900 --sort cheap
  bolha search "kolo" --category rekreacija-sport --limit 50
  bolha browse avto-oglasi --min-price 5000 --max-price 20000 --sort cheap
  bolha browse nepremicnine --lat 46.05 --lng 14.51 --radius 20
  bolha category telefonija
  bolha filters avto-oglasi
  bolha listing /apple-iphone/prodam-apple-iphone-14-oglas-16445305
  bolha seller _borut_007
  bolha doctor --verbose

${bold('NOTES')}
  Promoted (paid) placements are marketplace listings and are included; they are
  marked with ★. Third-party display advertising is never treated as a listing.
  Exit codes: 0 ok, 2 usage error, 3 not found, 4 failure, 130 interrupted.
`;

function buildClient(args: ParsedArgs): BolhaClient {
  return new BolhaClient({
    verbose: false,
    ...(getBoolean(args, 'verbose') ? { logger: (m: string) => process.stderr.write(`${dim(m)}\n`) } : {}),
    ...(getNumber(args, 'timeout') !== undefined ? { timeoutMs: getNumber(args, 'timeout') } : {}),
    ...(getNumber(args, 'concurrency') !== undefined ? { maxConcurrency: getNumber(args, 'concurrency') } : {}),
    ...(getNumber(args, 'retries') !== undefined ? { maxRetries: getNumber(args, 'retries') } : {}),
    ...(getString(args, 'user-agent') ? { userAgent: getString(args, 'user-agent') as string } : {}),
    cache: !getBoolean(args, 'no-cache'),
    ...(getString(args, 'cache-dir') ? { cacheDir: getString(args, 'cache-dir') as string } : {}),
  } as ConstructorParameters<typeof BolhaClient>[0]);
}

/** Collect the shared filter flags used by both `search` and `browse`. */
function commonFilterArgs(args: ParsedArgs): Record<string, unknown> {
  const extra: Record<string, string | number | boolean | string[]> = {};
  for (const pair of getList(args, 'param')) {
    const eq = pair.indexOf('=');
    if (eq <= 0) {
      throw new (class extends Error {})(`--param expects key=value, got "${pair}"`);
    }
    extra[pair.slice(0, eq)] = pair.slice(eq + 1);
  }

  const locationIds = getList(args, 'location');
  const lat = getNumber(args, 'lat');
  const lng = getNumber(args, 'lng');
  const radius = getNumber(args, 'radius');

  return {
    priceMin: getNumber(args, 'min-price'),
    priceMax: getNumber(args, 'max-price'),
    conditions: parseConditions(args),
    sort: parseSort(args),
    adsWithImages: getBoolean(args, 'ads-with-images'),
    ...(Object.keys(extra).length > 0 ? { extraParams: extra } : {}),
    ...(lat !== undefined || lng !== undefined || radius !== undefined || locationIds.length > 0
      ? {
          geo: {
            ...(lat !== undefined ? { latitude: lat } : {}),
            ...(lng !== undefined ? { longitude: lng } : {}),
            ...(radius !== undefined ? { radius } : {}),
            ...(locationIds.length > 0 ? { locationIds } : {}),
          },
        }
      : {}),
  };
}

/** Map a BolhaError code to a documented CLI exit code. */
function exitCodeForError(code: string): number {
  switch (code) {
    case 'INVALID_ARGUMENT':
    case 'LIMIT_EXCEEDED':
      return EXIT.USAGE;
    case 'NOT_FOUND':
    case 'REMOVED':
    case 'PARENT_CATEGORY':
      return EXIT.NOT_FOUND;
    default:
      return EXIT.FAILURE;
  }
}

async function main(): Promise<number> {
  const args = parseArgs(process.argv.slice(2));
  const json = getBoolean(args, 'json');

  if (getBoolean(args, 'help') || args.command === '' || args.command === 'help') {
    process.stdout.write(HELP);
    return EXIT.OK;
  }
  if (args.command === 'version' || getBoolean(args, 'version')) {
    process.stdout.write(json ? `${JSON.stringify({ version: VERSION })}\n` : `${VERSION}\n`);
    return EXIT.OK;
  }

  const client = buildClient(args);
  const started = Date.now();
  // Emit JSON to stdout only, so `bolha ... --json | jq` always works.
  const out = (text: string): void => {
    process.stdout.write(`${text}\n`);
  };

  switch (args.command) {
    case 'search': {
      const query = args.positionals.join(' ').trim();
      if (query === '') {
        throw new Error('search needs a query, e.g. bolha search "iPhone"');
      }
      // Bolha silently ignores keywords on a locality path, so a text search
      // scoped to a place must be resolved client-side.
      const region = getString(args, 'region');
      const locality = getString(args, 'locality');
      if (region !== undefined || locality !== undefined) {
        const scope = getString(args, 'category');
        if (!scope) {
          throw new Error('search --region/--locality also needs --category <slug>, e.g. --category prodaja-hise');
        }
        const scoped = await client.searchInLocation({
          categorySlug: scope,
          query,
          ...(region !== undefined ? { region } : {}),
          ...(locality !== undefined ? { locality } : {}),
          ...(getNumber(args, 'limit') !== undefined ? { limit: getNumber(args, 'limit') } : {}),
          ...(getNumber(args, 'page') !== undefined ? { page: getNumber(args, 'page') } : {}),
        });
        if (json) {
          out(JSON.stringify(scoped, null, 2));
        } else {
          out(formatListingTable(scoped.listings));
          out('');
          out(
            dim(
              scoped.matchTotal +
                ' match' +
                (scoped.matchTotal === 1 ? '' : 'es') +
                ' in ' +
                (region ?? locality) +
                '  ·  scanned ' +
                scoped.scannedTotal +
                ' listings' +
                (scoped.truncatedScan ? '  (scan truncated — raise --limit)' : ''),
            ),
          );
        }
        return scoped.isEmpty ? EXIT.NOT_FOUND : EXIT.OK;
      }
      const categoryId = getNumber(args, 'category-id');
      const page = await client.search({
        query,
        ...(categoryId !== undefined ? { categoryId } : {}),
        ...(getNumber(args, 'limit') !== undefined ? { limit: getNumber(args, 'limit') } : {}),
        ...(getNumber(args, 'page') !== undefined ? { page: getNumber(args, 'page') } : {}),
        ...(commonFilterArgs(args) as object),
      });

      if (json) {
        out(JSON.stringify(page, null, 2));
      } else {
        out(formatListingTable(page.listings));
        out('');
        out(formatPageSummary(page, Date.now() - started));
      }
      return page.isEmpty ? EXIT.NOT_FOUND : EXIT.OK;
    }

    case 'browse': {
      const slug = args.positionals[0] ?? getString(args, 'category');
      if (!slug) throw new Error('browse needs a category slug, e.g. bolha browse avto-oglasi');
      const page = await client.browseCategory(slug, {
        ...(getNumber(args, 'limit') !== undefined ? { limit: getNumber(args, 'limit') } : {}),
      ...(getString(args, 'region') !== undefined ? { region: getString(args, 'region') } : {}),
      ...(getString(args, 'locality') !== undefined ? { locality: getString(args, 'locality') } : {}),
        ...(getNumber(args, 'page') !== undefined ? { page: getNumber(args, 'page') } : {}),
        ...(commonFilterArgs(args) as object),
      });

      if (json) out(JSON.stringify(page, null, 2));
      else {
        out(formatListingTable(page.listings));
        out('');
        out(formatPageSummary(page, Date.now() - started));
      }
      return page.isEmpty ? EXIT.NOT_FOUND : EXIT.OK;
    }

    case 'listing': {
      const ref = args.positionals[0] ?? getString(args, 'url') ?? getString(args, 'ref');
      if (!ref) throw new Error('listing needs a Bolha listing URL, e.g. bolha listing /<cat>/<slug>-oglas-<id>');
      const detail = await client.getListing(ref);
      out(json ? JSON.stringify(detail, null, 2) : formatListingDetail(detail));
      return EXIT.OK;
    }

    case 'categories': {
      const cats = await client.getTopCategories();
      if (json) out(JSON.stringify(cats, null, 2));
      else out(formatCategoryTree(cats));
      return EXIT.OK;
    }

    case 'category': {
      const slug = args.positionals[0] ?? getString(args, 'category');
      if (!slug) throw new Error('category needs a slug, e.g. bolha category telefonija');
      const detail = await client.getCategory(slug);
      if (json) {
        out(JSON.stringify(detail, null, 2));
      } else {
        out(bold(detail.title));
        out(dim(detail.breadcrumbs.map((b) => b.caption).join(' > ')));
        out('');
        if (detail.subcategories.length > 0) {
          out(bold('Subcategories'));
          out(formatCategoryTree(detail.subcategories, 1));
          out('');
        }
        if (detail.sort.length > 0) {
          out(bold('Sort orders'));
          out(formatSortOptions(detail.sort));
          out('');
        }
        if (detail.filters.length > 0) {
          out(bold('Filters'));
          out(formatFilters(detail.filters));
        }
      }
      return EXIT.OK;
    }

    case 'facets': {
      const slug = args.positionals[0] ?? getString(args, 'category');
      if (!slug) throw new Error('facets needs a category slug, e.g. bolha facets avto-oglasi');
      const facets = await client.getCategoryFacets(slug, {
        ...(getNumber(args, 'limit') !== undefined ? { limit: getNumber(args, 'limit') } : {}),
      });
      if (json) {
        out(JSON.stringify(facets, null, 2));
      } else if (facets.length === 0) {
        out(yellow(`Bolha renders no facet sub-pages for "${slug}".`));
        out(dim('Facets only exist where the site links them — e.g. /avto-oglasi lists makes,'));
        out(dim('but /racunalnistvo does not. Use `bolha filters ' + slug + '` to see the filters that do exist.'));
      } else {
        out(`${bold(facets.length + ' facets')} for ${slug} — pass one to browse:`);
        out('');
        for (const f of facets) {
          out(`  ${pad(f.name, 24)} ${dim(f.url)}`);
        }
      }
      return facets.length === 0 ? EXIT.NOT_FOUND : EXIT.OK;
    }

    case 'locations': {
      const category = args.positionals[0];
      const query = getString(args, 'query');
      const locales =
        query !== undefined && query !== ''
          ? await client.findLocations(query, category ? { category } : {})
          : await client.getLocations(category ? { category } : {});
      if (category && locales.length === 0 && !query) {
        out(yellow('Bolha publishes no locality paths for "' + category + '".'));
        out(dim('Locality filtering works only in real-estate categories. List them with:'));
        out(dim('  bolha location-categories'));
        out(dim('Elsewhere, filter by coordinates: bolha browse ' + category + ' --lat <n> --lng <n> --radius <km>'));
        return EXIT.NOT_FOUND;
      }

      if (json) {
        out(JSON.stringify(locales, null, 2));
      } else if (locales.length === 0) {
        out(yellow(query ? `No Bolha locality matches "${query}".` : 'No localities found.'));
      } else {
        const regions = locales.filter((l) => l.isRegion);
        const towns = locales.filter((l) => !l.isRegion);
        const scope = category ? ` for ${bold(category)}` : '';
        out(
          bold(String(locales.length)) +
            scope +
            '  ·  ' + regions.length + ' regions, ' + towns.length + ' towns',
        );
        out(dim('Pass one to browse: bolha browse <category>/<slug>'));
        out('');
        for (const l of regions) out(`  ${pad(l.name, 30)} ${yellow('[region]')}  ${dim(l.url)}`);
        if (regions.length > 0 && towns.length > 0) out('');
        for (const l of towns.slice(0, 80)) out(`  ${pad(l.name, 30)} ${dim(l.url)}`);
        if (towns.length > 80) out(dim(`  … and ${towns.length - 80} more towns`));
      }
      return locales.length === 0 ? EXIT.NOT_FOUND : EXIT.OK;
    }

    case 'regions': {
      const category = args.positionals[0];
      const regions = await client.getRegions(category ? { category } : {});
      if (json) {
        out(JSON.stringify(regions, null, 2));
      } else if (regions.length === 0) {
        out(yellow('No regions found.'));
      } else {
        out(bold(String(regions.length) + ' Slovenian regions'));
        for (const r of regions) {
          // When scoped to a category the URL is directly browsable; unscoped it
          // is an arbitrary pick, so show only the slug.
          out(category ? '  ' + pad(r.slug, 26) + dim(r.url) : '  ' + r.slug);
        }
        out('');
        out(dim('Filter with: bolha browse <category>/<region>, e.g. bolha browse prodaja-hise/koroska'));
        out(dim('Towns are separate: bolha towns [category]'));
      }
      return regions.length === 0 ? EXIT.NOT_FOUND : EXIT.OK;
    }

    case 'towns': {
      const category = args.positionals[0];
      const towns = await client.getTowns(category ? { category } : {});
      if (json) {
        out(JSON.stringify(towns, null, 2));
      } else if (towns.length === 0) {
        out(yellow('No towns found.'));
      } else {
        out(bold(String(towns.length) + ' towns and settlements'));
        for (const t of towns) {
          out(category ? '  ' + pad(t.slug, 30) + dim(t.url) : '  ' + t.slug);
        }
      }
      return towns.length === 0 ? EXIT.NOT_FOUND : EXIT.OK;
    }
    case 'location-categories': {
      const rows = await client.getLocationCategories();
      if (json) {
        out(JSON.stringify(rows, null, 2));
      } else {
        out(
          bold(String(rows.length)) +
            ' categories support locality filtering, e.g. bolha browse prodaja-hise/ljubljana',
        );
        out('');
        for (const r of rows) {
          out('  ' + pad(r.category, 32) + String(r.localityCount).padStart(4) + ' localities  ' + dim(r.regionCount + ' regions'));
        }
        out('');
        out(dim('Other categories (vehicles, computers, phones, ...) accept no locality path.'));
        out(dim('Filter those by coordinates: bolha browse <category> --lat <n> --lng <n> --radius <km>'));
      }
      return EXIT.OK;
    }
    case 'filters': {
      const slug = args.positionals[0];
      const filters = await client.getFilters(slug ? { categorySlug: slug } : {});
      out(json ? JSON.stringify(filters, null, 2) : formatFilters(filters));
      return EXIT.OK;
    }

    case 'sort': {
      const slug = args.positionals[0];
      const options = await client.getSortOrders(slug ? { categorySlug: slug } : {});
      out(json ? JSON.stringify(options, null, 2) : formatSortOptions(options));
      return EXIT.OK;
    }

    case 'seller': {
      const ref = args.positionals[0] ?? getString(args, 'ref');
      if (!ref) throw new Error('seller needs a slug or URL, e.g. bolha seller _borut_007');
      const profile = await client.getSeller(ref, {
        ...(getNumber(args, 'limit') !== undefined ? { limit: getNumber(args, 'limit') } : {}),
      });
      out(json ? JSON.stringify(profile, null, 2) : formatSeller(profile));
      return EXIT.OK;
    }

    case 'doctor': {
      const code = await runDoctor({ client, args, json });
      return code;
    }

    default:
      process.stderr.write(`${red('Unknown command')} "${args.command}"\n\n`);
      process.stderr.write(HELP);
      return EXIT.USAGE;
  }
}

main()
  .then((code) => {
    process.exitCode = code;
  })
  .catch((error: unknown) => {
    const json = process.argv.includes('--json');
    if (isBolhaError(error)) {
      if (json) {
        process.stdout.write(`${JSON.stringify(error.toJSON(), null, 2)}\n`);
      } else {
        process.stderr.write(`${red('Error')} [${error.code}] ${error.message}\n`);
        if (getBoolean(parseArgs(process.argv.slice(2)), 'verbose') && Object.keys(error.details).length > 0) {
          process.stderr.write(`${dim(JSON.stringify(error.details, null, 2))}\n`);
        }
      }
      // Map error codes to stable, documented exit codes so scripts can branch.
      process.exitCode = exitCodeForError(error.code);
      return;
    }
    const message = error instanceof Error ? error.message : String(error);
    if (json) {
      process.stdout.write(`${JSON.stringify({ error: { code: 'UNKNOWN', message, details: {} } }, null, 2)}\n`);
    } else {
      process.stderr.write(`${red('Error')} ${message}\n`);
    }
    process.exitCode = EXIT.FAILURE;
  });
