/**
 * Extraction of Bolha's server-rendered JSON payloads.
 *
 * Bolha embeds a complete application state in each page as
 * `window.__INITIAL_STATE__={...}`. Parsing that, rather than the DOM, is the
 * backbone of this client: it is structured, complete and far more stable than
 * CSS selectors. See AGENTS.md §3.1.
 *
 * These helpers are intentionally defensive. A naive
 * `html.match(/__INITIAL_STATE__=(\{.*\})/)` breaks on the first `}` inside a
 * string value, so we scan with a proper brace counter that tracks string state
 * and escapes.
 */

import { BolhaParseError } from '../core/errors.js';

const STATE_MARKER = 'window.__INITIAL_STATE__=';

/**
 * Find the end index (exclusive) of the JSON value that starts at `start`,
 * respecting nested objects/arrays, string literals and backslash escapes.
 *
 * @returns the index just past the closing brace, or -1 if the value is unterminated.
 */
export function findJsonObjectEnd(source: string, start: number): number {
  let depth = 0;
  let inString = false;
  let quote = '';
  let escaped = false;

  for (let i = start; i < source.length; i += 1) {
    const ch = source[i] as string;

    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === quote) {
        inString = false;
      }
      continue;
    }

    if (ch === '"' || ch === "'") {
      inString = true;
      quote = ch;
      continue;
    }

    if (ch === '{') {
      depth += 1;
    } else if (ch === '}') {
      depth -= 1;
      if (depth === 0) return i + 1;
      if (depth < 0) return -1;
    }
  }

  return -1;
}

/**
 * Extract and parse `window.__INITIAL_STATE__` from an HTML document.
 *
 * @throws BolhaParseError when the marker is absent or the JSON is malformed.
 */
export function extractInitialState<T = Record<string, unknown>>(html: string, sourceUrl?: string): T {
  const markerIndex = html.indexOf(STATE_MARKER);
  if (markerIndex === -1) {
    throw new BolhaParseError(
      'Could not find window.__INITIAL_STATE__ in the response. Bolha may have changed its rendering, or the page required a browser session.',
      { details: { sourceUrl, marker: STATE_MARKER } },
    );
  }

  const valueStart = markerIndex + STATE_MARKER.length;
  const end = findJsonObjectEnd(html, valueStart);
  if (end === -1) {
    throw new BolhaParseError('window.__INITIAL_STATE__ was found but its JSON object is unterminated.', {
      details: { sourceUrl, valueStart },
    });
  }

  const raw = html.slice(valueStart, end);
  try {
    return JSON.parse(raw) as T;
  } catch (cause) {
    throw new BolhaParseError('window.__INITIAL_STATE__ is present but is not valid JSON.', {
      details: { sourceUrl, bytes: raw.length, preview: raw.slice(0, 200) },
      cause,
    });
  }
}

/** Non-throwing variant, for fallback chains. */
export function tryExtractInitialState<T = Record<string, unknown>>(
  html: string,
): T | null {
  try {
    return extractInitialState<T>(html);
  } catch {
    return null;
  }
}

/**
 * Read a named top-level store (e.g. "searchPage", "browseListingsStore") from the
 * extracted state, with a helpful error if it is missing.
 */
export function getStore<T>(state: Record<string, unknown>, name: string, sourceUrl?: string): T {
  const value = state[name];
  if (value === undefined || value === null) {
    throw new BolhaParseError(
      `Bolha's state payload did not contain the "${name}" store. Available: ${Object.keys(state).join(', ') || '(none)'}.`,
      { details: { sourceUrl, store: name, available: Object.keys(state) } },
    );
  }
  return value as T;
}

/**
 * Extract every `<script type="application/ld+json">` block and parse it.
 * Bolha uses JSON-LD for Product and BreadcrumbList on listing pages.
 */
export function extractJsonLd(html: string): Record<string, unknown>[] {
  const out: Record<string, unknown>[] = [];
  const re = /<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let match: RegExpExecArray | null;

  while ((match = re.exec(html)) !== null) {
    const body = (match[1] ?? '').trim();
    if (!body) continue;
    try {
      const parsed = JSON.parse(body) as unknown;
      if (Array.isArray(parsed)) out.push(...(parsed as Record<string, unknown>[]));
      else if (parsed && typeof parsed === 'object') out.push(parsed as Record<string, unknown>);
    } catch {
      // A malformed third-party JSON-LD block must not break the whole page.
    }
  }

  return out;
}

/** Decode HTML entities that appear in Bolha's text fields. */
export function decodeEntities(input: string): string {
  return input
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;|&apos;/g, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec: string) => String.fromCodePoint(parseInt(dec, 10)));
}

/** Collapse runs of whitespace, preserving Slovenian diacritics untouched. */
export function normaliseWhitespace(input: string): string {
  return input.replace(/\s+/g, ' ').trim();
}
