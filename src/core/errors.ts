/**
 * Errors thrown by the Bolha client.
 *
 * Every error carries a stable machine-readable `code` so that CLI callers can map
 * to exit codes and MCP clients can branch without string-matching messages.
 */

export type BolhaErrorCode =
  /** The site returned a non-success HTTP status. */
  | 'HTTP_ERROR'
  /** Network/DNS/TLS failure, or the request was aborted. */
  | 'NETWORK_ERROR'
  /** The request exceeded its timeout budget. */
  | 'TIMEOUT'
  /** Bolha's robots.txt or a block page prevented a legitimate read. */
  | 'BLOCKED'
  /** Caller-supplied arguments were invalid (bad sort, negative page, …). */
  | 'INVALID_ARGUMENT'
  /** A listing/category/seller URL or id does not exist. */
  | 'NOT_FOUND'
  /**
   * The listing exists but is no longer available.
   *
   * Kept for completeness, but NOT currently emitted: Bolha answers removed and
   * nonexistent listings with HTTP 404, which surfaces as NOT_FOUND.
   */
  | 'REMOVED'
  /** The page loaded but did not contain the expected structured data. */
  | 'PARSE_ERROR'
  /** The site layout changed in a way that silently produced fewer results than expected. */
  | 'SITE_CHANGED'
  /** A top-level category landing page was used where a listing grid was expected. */
  | 'PARENT_CATEGORY'
  /** A bounded limit was exceeded (page/limit caps). */
  | 'LIMIT_EXCEEDED'
  /** Anything genuinely unexpected. */
  | 'UNKNOWN';

export interface BolhaErrorOptions {
  /** Machine-readable context, e.g. { url, status, expected, found }. */
  details?: Record<string, unknown>;
  cause?: unknown;
}

/** Base class for all errors raised by this library. */
export class BolhaError extends Error {
  readonly code: BolhaErrorCode;
  readonly details: Record<string, unknown>;

  constructor(code: BolhaErrorCode, message: string, options: BolhaErrorOptions = {}) {
    super(message, options.cause !== undefined ? { cause: options.cause } : undefined);
    this.name = 'BolhaError';
    this.code = code;
    this.details = options.details ?? {};
  }

  /** JSON-safe representation, used by the CLI's `--json` error output. */
  toJSON(): { error: { code: BolhaErrorCode; message: string; details: Record<string, unknown> } } {
    return { error: { code: this.code, message: this.message, details: this.details } };
  }
}

export class BolhaHttpError extends BolhaError {
  readonly status: number;
  constructor(status: number, message: string, options: BolhaErrorOptions = {}) {
    super('HTTP_ERROR', message, options);
    this.name = 'BolhaHttpError';
    this.status = status;
  }
}

export class BolhaNetworkError extends BolhaError {
  constructor(message: string, options: BolhaErrorOptions = {}) {
    super('NETWORK_ERROR', message, options);
    this.name = 'BolhaNetworkError';
  }
}

export class BolhaTimeoutError extends BolhaError {
  constructor(message: string, options: BolhaErrorOptions = {}) {
    super('TIMEOUT', message, options);
    this.name = 'BolhaTimeoutError';
  }
}

export class BolhaBlockedError extends BolhaError {
  constructor(message: string, options: BolhaErrorOptions = {}) {
    super('BLOCKED', message, options);
    this.name = 'BolhaBlockedError';
  }
}

export class BolhaInvalidArgumentError extends BolhaError {
  constructor(message: string, options: BolhaErrorOptions = {}) {
    super('INVALID_ARGUMENT', message, options);
    this.name = 'BolhaInvalidArgumentError';
  }
}

export class BolhaNotFoundError extends BolhaError {
  constructor(message: string, options: BolhaErrorOptions = {}) {
    super('NOT_FOUND', message, options);
    this.name = 'BolhaNotFoundError';
  }
}

export class BolhaRemovedError extends BolhaError {
  constructor(message: string, options: BolhaErrorOptions = {}) {
    super('REMOVED', message, options);
    this.name = 'BolhaRemovedError';
  }
}

export class BolhaParseError extends BolhaError {
  constructor(message: string, options: BolhaErrorOptions = {}) {
    super('PARSE_ERROR', message, options);
    this.name = 'BolhaParseError';
  }
}

export class BolhaSiteChangedError extends BolhaError {
  constructor(message: string, options: BolhaErrorOptions = {}) {
    super('SITE_CHANGED', message, options);
    this.name = 'BolhaSiteChangedError';
  }
}

/**
 * Raised when a caller browses a top-level category landing page (e.g. /avto-moto).
 * These pages list no ads of their own; they only link to their subcategories.
 */
export class BolhaParentCategoryError extends BolhaError {
  constructor(message: string, options: BolhaErrorOptions = {}) {
    super('PARENT_CATEGORY', message, options);
    this.name = 'BolhaParentCategoryError';
  }
}

export class BolhaLimitError extends BolhaError {
  constructor(message: string, options: BolhaErrorOptions = {}) {
    super('LIMIT_EXCEEDED', message, options);
    this.name = 'BolhaLimitError';
  }
}

/** Narrow an unknown thrown value to a BolhaError. */
export function isBolhaError(value: unknown): value is BolhaError {
  return value instanceof BolhaError;
}
