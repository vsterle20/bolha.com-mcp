/**
 * `bolha doctor` — diagnostics.
 *
 * Scrapers fail silently: a page loads, the HTML looks plausible, and the parser
 * quietly returns zero rows. This command makes that class of failure visible by
 * running a small set of real, read-only checks and reporting PASS/FAIL for each
 * one, so breakage is obvious before it is mistaken for "no results".
 */

import type { BolhaClient } from '../core/client.js';
import { isBolhaError } from '../core/errors.js';
import type { ParsedArgs } from './args.js';
import { getBoolean } from './args.js';
import { bold, cyan, dim, green, red, yellow } from './format.js';

export interface CheckResult {
  name: string;
  status: 'PASS' | 'FAIL' | 'WARN';
  detail: string;
  elapsedMs: number;
}

async function time<T>(fn: () => Promise<T>): Promise<{ value: T; elapsedMs: number }> {
  const started = Date.now();
  const value = await fn();
  return { value, elapsedMs: Date.now() - started };
}

function classify(error: unknown): { status: 'FAIL' | 'WARN'; detail: string } {
  if (isBolhaError(error)) {
    // A block or a missing payload is the important signal here; be explicit.
    const status = error.code === 'BLOCKED' || error.code === 'SITE_CHANGED' ? 'FAIL' : 'WARN';
    return { status, detail: `[${error.code}] ${error.message}` };
  }
  return { status: 'FAIL', detail: error instanceof Error ? error.message : String(error) };
}

export async function runDoctor(input: {
  client: BolhaClient;
  args: ParsedArgs;
  json: boolean;
}): Promise<number> {
  const { client, args, json } = input;
  const checks: CheckResult[] = [];

  const record = async (name: string, fn: () => Promise<string>): Promise<void> => {
    try {
      const { value, elapsedMs } = await time(fn);
      checks.push({ name, status: 'PASS', detail: value, elapsedMs });
    } catch (error) {
      const { status, detail } = classify(error);
      checks.push({ name, status, detail, elapsedMs: 0 });
    }
  };

  // 1. Reachability + homepage parse.
  await record('Site reachable and homepage parses', async () => {
    const cats = await client.getTopCategories();
    if (cats.length === 0) throw new Error('Homepage parsed but returned no top-level categories.');
    return `${cats.length} top-level categories`;
  });

  // 2. Search, including a Slovenian-character query.
  await record('Search works (ASCII query)', async () => {
    const page = await client.search({ query: 'bicykel', limit: 5 });
    return `${page.totalCount} results, ${page.listings.length} parsed`;
  });

  await record('Search works (Slovenian diacritics)', async () => {
    const page = await client.search({ query: 'češnjevo drevo', limit: 3 });
    return `"češnjevo drevo" → ${page.totalCount} results`;
  });

  // 3. Empty-result handling must not be mistaken for a parser failure.
  await record('Empty results handled cleanly', async () => {
    const page = await client.search({ query: 'zzqxvbolha-nonexistent-9f3a', limit: 3 });
    if (!page.isEmpty) throw new Error('Expected zero results for a nonsense query.');
    return 'zero-result query returned an empty page, not an error';
  });

  // 4. Category browsing.
  await record('Category browsing works', async () => {
    const page = await client.browseCategory('racunalnistvo', { limit: 5 });
    return `${page.totalCount} listings in /racunalnistvo`;
  });

  // 5. Category metadata + hierarchy.
  await record('Category tree and filters parse', async () => {
    const detail = await client.getCategory('racunalnistvo');
    return `${detail.subcategories.length} subcategories, ${detail.filters.length} filters, ${detail.sort.length} sort orders`;
  });

  // 6. Listing detail, discovered from live search rather than a hardcoded id.
  await record('Listing detail parses (discovered live)', async () => {
    const page = await client.search({ query: 'iPhone', limit: 3 });
    const first = page.listings[0];
    if (!first) throw new Error('Search returned nothing to open.');
    const detail = await client.getListing(first.url);
    if (detail.images.length === 0) throw new Error('Listing parsed but exposed no images.');
    return `#${detail.id}: ${detail.images.length} images, ${Object.keys(detail.attributes).length} attributes`;
  });

  // 7. A removed/nonexistent listing must be reported clearly, not crash.
  await record('Nonexistent listing reports NOT_FOUND', async () => {
    try {
      await client.getListing('/nepremicnine/does-not-exist-oglas-999999999');
      throw new Error('Expected a NOT_FOUND error for a bogus listing id.');
    } catch (error) {
      if (isBolhaError(error) && (error.code === 'NOT_FOUND' || error.code === 'SITE_CHANGED')) {
        return `cleanly reported [${error.code}]`;
      }
      throw error;
    }
  });

  // 8. Sorting.
  await record('Sorting works', async () => {
    const page = await client.browseCategory('racunalnistvo', { sort: 'new', limit: 3 });
    return `sort=new returned ${page.listings.length} listings`;
  });

  const failed = checks.filter((c) => c.status === 'FAIL');
  const warned = checks.filter((c) => c.status === 'WARN');

  if (json) {
    process.stdout.write(
      `${JSON.stringify(
        {
          ok: failed.length === 0,
          summary: { pass: checks.length - failed.length - warned.length, warn: warned.length, fail: failed.length },
          checks,
        },
        null,
        2,
      )}\n`,
    );
  } else {
    process.stdout.write(`${bold('bolha doctor')}\n\n`);
    for (const c of checks) {
      const badge =
        c.status === 'PASS' ? green('PASS') : c.status === 'WARN' ? yellow('WARN') : red('FAIL');
      process.stdout.write(`${badge}  ${bold(c.name)}\n`);
      process.stdout.write(`      ${dim(c.detail)}${c.elapsedMs > 0 ? dim(`  (${c.elapsedMs}ms)`) : ''}\n`);
    }
    process.stdout.write('\n');
    if (failed.length === 0) {
      process.stdout.write(green(`All ${checks.length} checks passed.`) + '\n');
    } else {
      process.stdout.write(red(`${failed.length} check(s) failed.`) + ' Bolha may have changed, or may be rate-limiting.\n');
    }
    if (getBoolean(args, 'verbose') && warned.length > 0) {
      process.stdout.write(`\n${yellow('Warnings')}\n`);
      for (const w of warned) process.stdout.write(`  ${cyan(w.name)}: ${w.detail}\n`);
    }
  }

  return failed.length === 0 ? 0 : 4;
}