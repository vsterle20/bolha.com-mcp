/**
 * HTTP access to bolha.com.
 *
 * Responsibilities kept deliberately narrow: build the request, apply timeouts,
 * pace and retry, classify failures into typed errors, and return the HTML.
 * It knows nothing about Bolha's data model.
 *
 * Politeness (AGENTS.md §3.9, §2.6): a descriptive User-Agent, a small
 * concurrency limit, a minimum gap between requests and a disk cache for
 * slow-changing data. We never attempt to defeat a block — BolhaBlockedError is
 * surfaced to the caller instead.
 */

import { setTimeout as delay } from 'node:timers/promises';
import { gunzipSync } from 'node:zlib';
import {
  BolhaBlockedError,
  BolhaHttpError,
  BolhaInvalidArgumentError,
  BolhaNetworkError,
  BolhaTimeoutError,
} from './errors.js';

export const DEFAULT_BASE_URL = 'https://www.bolha.com';

/** Status codes worth retrying: transient server and rate-limit responses. */
const RETRYABLE_STATUS = new Set([408, 425, 429, 500, 502, 503, 504]);

/** Substrings that indicate an anti-bot / challenge interstitial. */
const BLOCK_MARKERS = [
  'captcha',
  'preveri da si človek',
  'are you a robot',
  'access denied',
  'robot check',
  'cloudflare',
  'blocked',
  'zablokiran',
];

export interface HttpClientOptions {
  baseUrl?: string;
  /** Total per-request timeout in ms. */
  timeoutMs?: number;
  /** Maximum attempts, including the first. */
  maxRetries?: number;
  /** Base delay for exponential backoff, in ms. */
  retryBaseDelayMs?: number;
  /** Maximum backoff delay, in ms. */
  retryMaxDelayMs?: number;
  /** Minimum gap between consecutive requests, in ms. Paces the client. */
  minRequestIntervalMs?: number;
  /** Max simultaneous in-flight requests. */
  maxConcurrency?: number;
  userAgent?: string;
  /** Extra headers sent with every request. */
  headers?: Record<string, string>;
  /** Receives one line per request when verbose logging is enabled. */
  logger?: (message: string) => void;
  signal?: AbortSignal;
}

export interface RequestOptions {
  signal?: AbortSignal;
  /** Override the per-request timeout. */
  timeoutMs?: number;
  /** Skip the on-disk cache (used for volatile data like search results). */
  noCache?: boolean;
  /** Accept header override. */
  accept?: string;
  /**
   * Ask for gzip and transparently decompress. `fetch` does not do this by itself,
   * so callers reading the public sitemaps must opt in.
   */
  gzip?: boolean;
}

const DEFAULTS = {
  timeoutMs: 20_000,
  maxRetries: 3,
  retryBaseDelayMs: 400,
  retryMaxDelayMs: 5_000,
  minRequestIntervalMs: 350,
  maxConcurrency: 3,
} as const;

/** Simple FIFO concurrency gate. */
class Semaphore {
  private active = 0;
  private readonly queue: Array<() => void> = [];

  constructor(private readonly limit: number) {}

  async acquire(): Promise<void> {
    if (this.active < this.limit) {
      this.active += 1;
      return;
    }
    await new Promise<void>((resolve) => this.queue.push(resolve));
  }

  release(): void {
    const next = this.queue.shift();
    // Transfer the occupied slot directly to the oldest waiter. A newcomer must
    // not be able to take it before that waiter resumes.
    if (next) next();
    else this.active -= 1;
  }
}

export interface HttpResponse {
  url: string;
  status: number;
  html: string;
  /** True when the body was served from cache. */
  fromCache: boolean;
  /**
   * Decompressed body, present only when the server sent `Content-Encoding: gzip`.
   * Needed for the public sitemaps, which are always gzipped XML.
   */
  body?: string;
}

export class HttpClient {
  readonly baseUrl: string;
  private readonly timeoutMs: number;
  private readonly maxRetries: number;
  private readonly retryBaseDelayMs: number;
  private readonly retryMaxDelayMs: number;
  private readonly minRequestIntervalMs: number;
  private readonly userAgent: string;
  private readonly extraHeaders: Record<string, string>;
  private readonly logger: ((message: string) => void) | undefined;
  private readonly semaphore: Semaphore;
  private lastRequestAt: number | undefined;
  private pacing: Promise<void> = Promise.resolve();
  private readonly outerSignal: AbortSignal | undefined;

  constructor(options: HttpClientOptions = {}) {
    this.baseUrl = options.baseUrl ?? DEFAULT_BASE_URL;
    try {
      const base = new URL(this.baseUrl);
      if (!['http:', 'https:'].includes(base.protocol) || base.username || base.password) throw new Error();
    } catch {
      throw new BolhaInvalidArgumentError('Invalid HTTP base URL.');
    }
    this.timeoutMs = options.timeoutMs ?? DEFAULTS.timeoutMs;
    this.maxRetries = options.maxRetries ?? DEFAULTS.maxRetries;
    this.retryBaseDelayMs = options.retryBaseDelayMs ?? DEFAULTS.retryBaseDelayMs;
    this.retryMaxDelayMs = options.retryMaxDelayMs ?? DEFAULTS.retryMaxDelayMs;
    this.minRequestIntervalMs = options.minRequestIntervalMs ?? DEFAULTS.minRequestIntervalMs;
    this.logger = options.logger;
    this.outerSignal = options.signal;
    this.userAgent =
      options.userAgent ??
      'bolha-cli/0.1 (user-operated read-only Bolha.com client)';
    this.extraHeaders = options.headers ?? {};
    this.semaphore = new Semaphore(options.maxConcurrency ?? DEFAULTS.maxConcurrency);
  }

  /** Absolute URL for a root-relative or absolute path. */
  resolve(pathOrUrl: string): string {
    let url: URL;
    try {
      // Preserve the historic base-path behavior for ordinary relative paths, but
      // parse network-path references and absolute URLs as URLs, not path text.
      const absolute = /^[a-z][a-z\d+.-]*:/i.test(pathOrUrl) || /^[\\/]{2}/.test(pathOrUrl);
      const base = this.baseUrl.replace(/\/+$/, '');
      url = new URL(absolute ? pathOrUrl : `${base}${pathOrUrl.startsWith('/') ? '' : '/'}${pathOrUrl}`, this.baseUrl);
    } catch {
      throw new BolhaInvalidArgumentError('Invalid request URL.');
    }
    return this.validateUrl(url);
  }

  private validateUrl(url: URL): string {
    const base = new URL(this.baseUrl);
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.origin !== base.origin) {
      throw new BolhaInvalidArgumentError('Request URL must use the configured base origin and contain no credentials.');
    }
    return url.href;
  }

  /** Fetch a page, returning its HTML. Retries transient failures with backoff. */
  async get(pathOrUrl: string, options: RequestOptions = {}): Promise<HttpResponse> {
    const url = this.resolve(pathOrUrl);
    const timeoutMs = options.timeoutMs ?? this.timeoutMs;
    let lastError: unknown;

    for (let attempt = 1; attempt <= this.maxRetries; attempt += 1) {
      await this.semaphore.acquire();
      let backoff: number | undefined;
      try {
        const response = await this.fetchOnce(url, timeoutMs, options);
        return response;
      } catch (error) {
        lastError = error;
        const retryable = this.isRetryable(error);
        if (!retryable || attempt === this.maxRetries) {
          if (error instanceof BolhaHttpError && RETRYABLE_STATUS.has(error.status) && attempt === this.maxRetries) {
            throw new BolhaHttpError(
              error.status,
              `Bolha returned HTTP ${error.status} for ${url} after ${attempt} attempt(s).`,
              { details: { url, status: error.status, attempts: attempt }, cause: error },
            );
          }
          throw error;
        }
        backoff = Math.min(
          this.retryMaxDelayMs,
          this.retryBaseDelayMs * 2 ** (attempt - 1) + Math.floor(Math.random() * 150),
        );
        this.log(`retry ${attempt}/${this.maxRetries - 1} in ${backoff}ms: ${url}`);
      } finally {
        this.semaphore.release();
      }
      if (backoff !== undefined) await delay(backoff);
    }

    throw lastError instanceof Error
      ? lastError
      : new BolhaNetworkError(`Request to ${url} failed.`, { cause: lastError });
  }

  private async fetchOnce(
    url: string,
    timeoutMs: number,
    options: RequestOptions,
  ): Promise<HttpResponse> {
    const controller = new AbortController();
    const onOuterAbort = () => controller.abort();
    if (this.outerSignal) {
      if (this.outerSignal.aborted) controller.abort();
      else this.outerSignal.addEventListener('abort', onOuterAbort, { once: true });
    }
    if (options.signal) {
      if (options.signal.aborted) controller.abort();
      else options.signal.addEventListener('abort', onOuterAbort, { once: true });
    }

    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const started = Date.now();

    try {
      let currentUrl = url;
      let response: Response;
      for (let redirects = 0; ; redirects += 1) {
        response = await this.pace(() => fetch(currentUrl, {
          method: 'GET',
          redirect: 'manual',
          signal: controller.signal,
          headers: {
            'User-Agent': this.userAgent,
            Accept: options.accept ?? 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
            'Accept-Language': 'sl-SI,sl;q=0.9,en-US;q=0.8,en;q=0.7',
            'Cache-Control': 'no-cache',
            ...(options.gzip ? { 'Accept-Encoding': 'gzip' } : {}),
            ...this.extraHeaders,
          },
        }));
        const location = response.headers.get('location');
        if (![301, 302, 303, 307, 308].includes(response.status) || !location) break;
        await response.body?.cancel();
        if (redirects >= 20) {
          throw new BolhaInvalidArgumentError('Too many redirects.');
        }
        try {
          currentUrl = this.validateUrl(new URL(location, currentUrl));
        } catch (error) {
          if (error instanceof BolhaInvalidArgumentError) throw error;
          throw new BolhaInvalidArgumentError('Invalid redirect URL.');
        }
      }

      const encoding = (response.headers.get('content-encoding') ?? '').toLowerCase();
      let body: string | undefined;
      let html: string;

      const contentType = (response.headers.get('content-type') ?? '').toLowerCase();
      const servedAsFile =
        contentType.includes('gzip') ||
        contentType.includes('x-gzip') ||
        /\.gz($|\?)/i.test(currentUrl);

      if (encoding.includes('gzip') || servedAsFile) {
        const buf = Buffer.from(await response.arrayBuffer());
        // A file served as .gz is already-compressed data; inflate it. A
        // Content-Encoding body may already have been decoded by fetch, in
        // which case inflating would throw and we fall back to plain text.
        try {
          body = gunzipSync(buf).toString('utf8');
        } catch {
          body = buf.toString('utf8');
        }
        html = body;
      } else {
        html = await response.text();
      }

      const finalUrl = response.url || currentUrl;
      this.log(`${response.status} ${Date.now() - started}ms ${finalUrl}`);

      if (!response.ok) {
        throw new BolhaHttpError(response.status, `Bolha returned HTTP ${response.status} for ${finalUrl}.`, {
          details: { url: finalUrl, status: response.status },
        });
      }

      if (this.looksBlocked(html)) {
        throw new BolhaBlockedError(
          'Bolha served a bot-protection or challenge page instead of content. This tool will not attempt to bypass it.',
          { details: { url: finalUrl, status: response.status } },
        );
      }

      return body !== undefined
        ? { url: finalUrl, status: response.status, html, body, fromCache: false }
        : { url: finalUrl, status: response.status, html, fromCache: false };
    } catch (error) {
      if (error instanceof BolhaHttpError || error instanceof BolhaBlockedError || error instanceof BolhaInvalidArgumentError) throw error;
      if (isAbortError(error)) {
        const timedOut = !options.signal?.aborted && !this.outerSignal?.aborted;
        if (timedOut) {
          throw new BolhaTimeoutError(`Request to ${url} timed out after ${timeoutMs}ms.`, {
            details: { url, timeoutMs },
            cause: error,
          });
        }
        throw new BolhaNetworkError(`Request to ${url} was cancelled.`, {
          details: { url },
          cause: error,
        });
      }
      throw new BolhaNetworkError(`Network failure requesting ${url}: ${(error as Error).message}`, {
        details: { url },
        cause: error,
      });
    } finally {
      clearTimeout(timer);
      if (this.outerSignal) this.outerSignal.removeEventListener('abort', onOuterAbort);
      if (options.signal) options.signal.removeEventListener('abort', onOuterAbort);
    }
  }

  private isRetryable(error: unknown): boolean {
    if (error instanceof BolhaHttpError) return RETRYABLE_STATUS.has(error.status);
    if (error instanceof BolhaTimeoutError) return true;
    if (error instanceof BolhaNetworkError) return true;
    return false;
  }

  /** Detect anti-bot interstitials in an otherwise-200 response. */
  private looksBlocked(html: string): boolean {
    if (html.length > 400_000) return false;
    const head = html.slice(0, 8_000).toLowerCase();
    return BLOCK_MARKERS.some((marker) => head.includes(marker));
  }

  private async pace<T>(start: () => Promise<T>): Promise<T> {
    const previous = this.pacing;
    let release!: () => void;
    this.pacing = new Promise<void>((resolve) => { release = resolve; });
    await previous;
    try {
      // Recheck after each timer: timers can fire early, and a delayed waiter
      // must not allow subsequent requests to bunch together.
      while (this.lastRequestAt !== undefined) {
        const wait = this.lastRequestAt + this.minRequestIntervalMs - Date.now();
        if (wait <= 0) break;
        await delay(wait);
      }
      this.lastRequestAt = Date.now();
      return start();
    } finally {
      release();
    }
  }

  private log(message: string): void {
    this.logger?.(message);
  }
}

function isAbortError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'name' in error &&
    (error as { name?: string }).name === 'AbortError'
  );
}
