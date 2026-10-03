/**
 * Argument parsing for the `bolha` CLI.
 *
 * Hand-rolled rather than pulling in a framework: the surface is small, and this
 * keeps `--help` output, error messages and exit codes fully under our control,
 * which matters because the CLI is also driven by scripts and AI agents.
 */

import { BolhaInvalidArgumentError } from '../core/errors.js';
import { CONDITIONS, SORT_ORDERS, type Condition, type SortOrder } from '../types/index.js';

/** Process exit codes. Stable, so scripts can branch on them. */
export const EXIT = {
  OK: 0,
  /** Bad usage: unknown command, missing/invalid argument. */
  USAGE: 2,
  /** The request was valid but Bolha returned nothing (e.g. no results). */
  NOT_FOUND: 3,
  /** Network/HTTP/parse failure. */
  FAILURE: 4,
  /** Interrupted. */
  INTERRUPTED: 130,
} as const;

export interface ParsedArgs {
  command: string;
  positionals: string[];
  flags: Map<string, string | boolean | string[]>;
}

const REPEATABLE = new Set(['condition', 'param']);
/** Flags that take a value. Everything else is boolean. */
const VALUED = new Set([
  'category', 'category-id', 'min-price', 'max-price', 'sort', 'page', 'limit',
  'lat', 'lng', 'radius', 'location', 'url', 'ref', 'id', 'query', 'q',
  'timeout', 'concurrency', 'cache-dir', 'fields', 'user-agent', 'retries',
  // Location filters. These MUST be listed: without them "--region koroska"
  // parses as a boolean flag and pushes "koroska" into the positional args,
  // which silently disables the filter.
  'region', 'locality',
]);

export function parseArgs(argv: string[]): ParsedArgs {
  const flags = new Map<string, string | boolean | string[]>();
  const positionals: string[] = [];

  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i] as string;

    if (token === '--') {
      positionals.push(...argv.slice(i + 1));
      break;
    }

    if (!token.startsWith('-')) {
      positionals.push(token);
      continue;
    }

    const withoutDashes = token.replace(/^--?/, '');
    const eq = withoutDashes.indexOf('=');
    let key: string;
    let inlineValue: string | undefined;

    if (eq >= 0) {
      key = withoutDashes.slice(0, eq);
      inlineValue = withoutDashes.slice(eq + 1);
    } else {
      key = withoutDashes;
    }

    // --no-foo means boolean false
    if (key.startsWith('no-')) {
      flags.set(key.slice(3), false);
      continue;
    }

    if (inlineValue !== undefined) {
      setFlag(flags, key, inlineValue);
      continue;
    }

    if (VALUED.has(key)) {
      const next = argv[i + 1];
      if (next === undefined || next.startsWith('-')) {
        throw new BolhaInvalidArgumentError(`Option --${key} requires a value.`, { details: { key } });
      }
      setFlag(flags, key, next);
      i += 1;
      continue;
    }

    flags.set(key, true);
  }

  const command = positionals.shift() ?? '';
  return { command, positionals, flags };
}

function setFlag(flags: Map<string, string | boolean | string[]>, key: string, value: string): void {
  if (REPEATABLE.has(key)) {
    const existing = flags.get(key);
    if (Array.isArray(existing)) existing.push(value);
    else flags.set(key, [value]);
    return;
  }
  flags.set(key, value);
}

export function getString(args: ParsedArgs, key: string): string | undefined {
  const v = args.flags.get(key);
  return typeof v === 'string' ? v : undefined;
}

export function getBoolean(args: ParsedArgs, key: string): boolean {
  return args.flags.get(key) === true;
}

export function getNumber(args: ParsedArgs, key: string): number | undefined {
  const raw = getString(args, key);
  if (raw === undefined) return undefined;
  const n = Number(raw);
  if (!Number.isFinite(n)) {
    throw new BolhaInvalidArgumentError(`Option --${key} must be a number (got "${raw}").`, {
      details: { key, value: raw },
    });
  }
  return n;
}

export function getList(args: ParsedArgs, key: string): string[] {
  const v = args.flags.get(key);
  if (v === undefined) return [];
  if (Array.isArray(v)) return v;
  if (typeof v === 'string') return [v];
  return [];
}

export function parseConditions(args: ParsedArgs): Condition[] | undefined {
  const raw = getList(args, 'condition');
  if (raw.length === 0) return undefined;
  const out: Condition[] = [];
  for (const value of raw) {
    // Accept both "new" and the Slovenian label.
    const normalised = value.trim().toLowerCase();
    if ((CONDITIONS as readonly string[]).includes(normalised)) {
      out.push(normalised as Condition);
      continue;
    }
    const byLabel = CONDITIONS.find((c) => c === normalised);
    if (byLabel) {
      out.push(byLabel);
      continue;
    }
    throw new BolhaInvalidArgumentError(
      `Unknown --condition "${value}". Supported: ${CONDITIONS.join(', ')}.`,
      { details: { value, supported: CONDITIONS } },
    );
  }
  return out;
}

export function parseSort(args: ParsedArgs): SortOrder | undefined {
  const raw = getString(args, 'sort');
  if (raw === undefined) return undefined;
  const normalised = raw.trim().toLowerCase();
  if ((SORT_ORDERS as readonly string[]).includes(normalised)) return normalised as SortOrder;
  throw new BolhaInvalidArgumentError(
    `Unknown --sort "${raw}". Supported: ${SORT_ORDERS.join(', ')}.`,
    { details: { value: raw, supported: SORT_ORDERS } },
  );
}