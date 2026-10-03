/**
 * A small TTL cache for slow-changing Bolha data.
 *
 * Categories, the sitemap inventory and filter metadata change rarely, so caching
 * them avoids repeatedly hitting Bolha. Search results and listing details are
 * volatile and are deliberately NOT cached for long (see CACHE_TTL below).
 *
 * An in-memory layer is always present. A file layer can be enabled so that a
 * CLI invocation or an MCP server restart does not refetch everything.
 */

import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile, rename } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { homedir } from 'node:os';

export type CacheKind = 'categories' | 'sitemap' | 'filters' | 'listing' | 'search' | 'browse' | 'other';

/**
 * Bump when the shape of anything we cache changes. Entries written by an
 * older version are ignored rather than silently reused.
 */
export const CACHE_SCHEMA_VERSION = 2;

interface CacheEntry<T> {
  value: T;
  storedAt: number;
  version?: number;
}

/** Default lifetimes. Volatile data stays short-lived by design. */
export const CACHE_TTL: Record<CacheKind, number> = {
  categories: 6 * 60 * 60 * 1000, // 6 hours
  sitemap: 24 * 60 * 60 * 1000, // 1 day
  filters: 6 * 60 * 60 * 1000,
  listing: 5 * 60 * 1000, // 5 minutes
  search: 60 * 1000, // 1 minute
  browse: 60 * 1000, // 1 minute
  other: 5 * 60 * 1000,
};

export interface FileCacheOptions {
  /** Directory for the file cache. Defaults to ~/.bolha/cache. */
  dir?: string;
  /** Master switch. Defaults to true. */
  enabled?: boolean;
  maxEntries?: number;
}

export class BolhaCache {
  private readonly memory = new Map<string, CacheEntry<unknown>>();
  private readonly schemaVersion = CACHE_SCHEMA_VERSION;
  private readonly dir: string;
  private readonly enabled: boolean;
  private readonly maxEntries: number;
  private fileReady: Promise<void> | null = null;

  constructor(options: FileCacheOptions = {}) {
    this.enabled = options.enabled !== false;
    this.dir = options.dir ?? join(homedir(), '.bolha', 'cache');
    this.maxEntries = options.maxEntries ?? 2000;
  }

  get<T>(key: string, kind: CacheKind = 'other'): T | undefined {
    const now = Date.now();
    const ttl = CACHE_TTL[kind];
    const memoryHit = this.memory.get(key) as CacheEntry<T> | undefined;
    if (memoryHit && now - memoryHit.storedAt < ttl) return memoryHit.value;
    if (memoryHit) this.memory.delete(key);
    return undefined;
  }

  set<T>(key: string, value: T, kind: CacheKind = 'other'): void {
    this.memory.set(key, { value, storedAt: Date.now(), version: this.schemaVersion });
    if (this.memory.size > this.maxEntries) {
      const oldest = this.memory.keys().next();
      if (!oldest.done) this.memory.delete(oldest.value);
    }
    if (this.enabled) void this.writeToDisk(key, value);
  }

  /** Read through the memory layer, then the file layer, then call `loader`. */
  async remember<T>(key: string, kind: CacheKind, loader: () => Promise<T>): Promise<T> {
    const hit = this.get<T>(key, kind);
    if (hit !== undefined) return hit;
    const fromDisk = await this.readFromDisk<T>(key, kind);
    if (fromDisk !== undefined) {
      this.memory.set(key, { value: fromDisk, storedAt: Date.now(), version: this.schemaVersion });
      return fromDisk;
    }
    const fresh = await loader();
    this.set(key, fresh, kind);
    return fresh;
  }

  clear(): void {
    this.memory.clear();
  }

  private filePath(key: string): string {
    const hash = createHash('sha256').update(key).digest('hex').slice(0, 32);
    return join(this.dir, `${hash}.json`);
  }

  private ensureDir(): Promise<void> {
    if (!this.fileReady) {
      this.fileReady = mkdir(this.dir, { recursive: true }).then(() => undefined);
    }
    return this.fileReady;
  }

  private async readFromDisk<T>(key: string, kind: CacheKind): Promise<T | undefined> {
    if (!this.enabled) return undefined;
    try {
      await this.ensureDir();
      const raw = await readFile(this.filePath(key), 'utf8');
      const parsed = JSON.parse(raw) as CacheEntry<T>;
      if (typeof parsed?.storedAt !== 'number') return undefined;
      // Reject entries written by an older normaliser version.
      if (parsed.version !== CACHE_SCHEMA_VERSION) return undefined;
      if (Date.now() - parsed.storedAt > CACHE_TTL[kind]) return undefined;
      return parsed.value;
    } catch {
      return undefined;
    }
  }

  private async writeToDisk(key: string, value: unknown): Promise<void> {
    if (!this.enabled) return;
    try {
      await this.ensureDir();
      const target = this.filePath(key);
      const tmp = `${target}.${process.pid}.tmp`;
      const payload = JSON.stringify({ value, storedAt: Date.now(), version: CACHE_SCHEMA_VERSION });
      await writeFile(tmp, payload, 'utf8');
      // Atomic rename so a crashed write never leaves a half-parsed cache entry.
      await rename(tmp, target);
    } catch {
      // Caching is best-effort; never fail a request because of it.
    }
  }
}

/** Cache key for a GET of a given URL and kind. */
export function cacheKeyForUrl(url: string, kind: CacheKind): string {
  return `${kind}:${url}`;
}