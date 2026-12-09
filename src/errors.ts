// SPDX-License-Identifier: MIT
// Copyright (c) 2026 re@ch
//
// Typed errors (docs/11 §2.5): one class per API error `type`, two subclasses of RateLimitError by
// `code`, and the client-side classes. Customer code branches on `code`.

export interface ErrorFields {
  status?: number | null;
  type?: string | null;
  code?: string | null;
  param?: string | null;
  details?: unknown;
  requestId?: string | null;
  docsUrl?: string | null;
  headers?: Headers | null;
  cause?: unknown;
}

/** The base class of every error the SDK throws. An error `type` this SDK does not know is a ReatchError. */
export class ReatchError extends Error {
  override name = 'ReatchError';
  /** The HTTP status, or null when no response was received. */
  readonly status: number | null;
  /** The API error `type` (`invalid_request_error`, …). */
  readonly type: string | null;
  /** The API error `code` (`parameter_invalid`, `rate_limited`, …): branch on this. */
  readonly code: string | null;
  /** The request field the error is about, when there is one. */
  readonly param: string | null;
  /** Extra detail from the API: a list of field errors, or an object (rate-limit tiers). */
  readonly details: unknown;
  readonly requestId: string | null;
  readonly docsUrl: string | null;
  /** The response headers, including the rate-limit and quota headers. */
  readonly headers: Headers | null;

  constructor(message: string, fields: ErrorFields = {}) {
    super(message, fields.cause === undefined ? undefined : { cause: fields.cause });
    this.status = fields.status ?? null;
    this.type = fields.type ?? null;
    this.code = fields.code ?? null;
    this.param = fields.param ?? null;
    this.details = fields.details ?? null;
    this.requestId = fields.requestId ?? null;
    this.docsUrl = fields.docsUrl ?? null;
    this.headers = fields.headers ?? null;
  }
}

/** `invalid_request_error`: the request was refused as sent (400, 413, 415, 422, …). */
export class InvalidRequestError extends ReatchError {
  override name = 'InvalidRequestError';
}

/** `authentication_error`: the API key is missing, invalid or revoked. */
export class AuthenticationError extends ReatchError {
  override name = 'AuthenticationError';
}

/** `permission_error`: the key may not do this. */
export class PermissionDeniedError extends ReatchError {
  override name = 'PermissionDeniedError';
}

/** `not_found_error`. */
export class NotFoundError extends ReatchError {
  override name = 'NotFoundError';
}

/** `conflict_error`. */
export class ConflictError extends ReatchError {
  override name = 'ConflictError';
}

/** `rate_limit_error`. `retryAfter` is the `Retry-After` header in seconds, or null. */
export class RateLimitError extends ReatchError {
  override name = 'RateLimitError';
  readonly retryAfter: number | null;

  constructor(message: string, fields: ErrorFields & { retryAfter?: number | null } = {}) {
    super(message, fields);
    this.retryAfter = fields.retryAfter ?? null;
  }
}

/** `rate_limit_error` with code `send_rate_restricted`: the sending cap of the account's trust tier. */
export class SendRateRestrictedError extends RateLimitError {
  override name = 'SendRateRestrictedError';
  readonly tier: string | null;
  readonly window: string | null;
  readonly limit: number | null;

  constructor(message: string, fields: ErrorFields & { retryAfter?: number | null } = {}) {
    super(message, fields);
    const details = isRecord(fields.details) ? fields.details : {};
    this.tier = typeof details.tier === 'string' ? details.tier : null;
    this.window = typeof details.window === 'string' ? details.window : null;
    this.limit = typeof details.limit === 'number' ? details.limit : null;
  }
}

/**
 * `rate_limit_error` with code `daily_quota_exceeded` or `monthly_quota_exceeded`. Never retried:
 * waiting does not help before the quota resets or the plan changes, so `retryAfter` is always null.
 */
export class QuotaExceededError extends RateLimitError {
  override name = 'QuotaExceededError';
  readonly period: 'daily' | 'monthly';

  constructor(message: string, fields: ErrorFields = {}) {
    super(message, { ...fields, retryAfter: null });
    this.period = fields.code === 'daily_quota_exceeded' ? 'daily' : 'monthly';
  }
}

/** `api_error`, and any response that is not a re@ch error (code `invalid_response`). */
export class ApiError extends ReatchError {
  override name = 'ApiError';
}

/** The request could not be sent or its response could not be read (DNS, refused, reset). */
export class ConnectionError extends ReatchError {
  override name = 'ConnectionError';

  constructor(fields: { cause?: unknown; message?: string } = {}) {
    super(fields.message ?? 'Connection error: the request did not complete.', { cause: fields.cause });
  }
}

/** The last attempt took longer than the per-attempt timeout. */
export class TimeoutError extends ReatchError {
  override name = 'TimeoutError';

  constructor(timeoutMs: number) {
    super(`Request timed out after ${timeoutMs} ms.`);
  }
}

/** A webhook signature, timestamp or header is invalid. */
export class WebhookVerificationError extends ReatchError {
  override name = 'WebhookVerificationError';
}

/**
 * A `react` email could not be rendered: `@react-email/render` is not installed, the component threw,
 * or `html` was given as well. Raised before any request is sent.
 */
export class ReactRenderError extends ReatchError {
  override name = 'ReactRenderError';
}

/** The client is configured wrongly (no API key, a base URL that is not an http(s) URL). */
export class ConfigurationError extends ReatchError {
  override name = 'ConfigurationError';
}

/**
 * Parses a `Retry-After` header: delay-seconds or an HTTP date (RFC 9110 §10.2.3). Returns whole
 * seconds from `now`, rounded up (0 for a date in the past), or null when the header is missing or malformed.
 */
export function parseRetryAfter(value: string | null, now: number = Date.now()): number | null {
  if (value === null) return null;
  const text = value.trim();
  if (/^\d+$/.test(text)) return Number(text);
  if (!/[a-z]/i.test(text)) return null; // "-3", "1.5": neither delay-seconds nor a date
  const date = Date.parse(text);
  if (Number.isNaN(date)) return null;
  return Math.max(0, Math.ceil((date - now) / 1000));
}

export const QUOTA_CODES: ReadonlySet<string> = new Set(['daily_quota_exceeded', 'monthly_quota_exceeded']);

const CLASS_BY_TYPE: Record<string, new (message: string, fields: ErrorFields) => ReatchError> = {
  invalid_request_error: InvalidRequestError,
  authentication_error: AuthenticationError,
  permission_error: PermissionDeniedError,
  not_found_error: NotFoundError,
  conflict_error: ConflictError,
  api_error: ApiError,
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function stringOrNull(value: unknown): string | null {
  return typeof value === 'string' ? value : null;
}

/** Builds the error for a non-2xx response from its status, headers and body text. */
export function errorFromResponse(status: number, headers: Headers, bodyText: string, now: number = Date.now()): ReatchError {
  let body: unknown;
  try {
    body = JSON.parse(bodyText);
  } catch {
    body = undefined;
  }
  const error = isRecord(body) && isRecord(body.error) ? body.error : null;
  const headerRequestId = headers.get('reatch-request-id');
  if (error === null || typeof error.type !== 'string') {
    const contentType = headers.get('content-type')?.split(';')[0]?.trim() || 'no content type';
    return new ApiError(`The API answered ${status} with a body that is not a re@ch error (${contentType}).`, {
      status,
      code: 'invalid_response',
      requestId: headerRequestId,
      headers,
    });
  }

  const code = stringOrNull(error.code);
  const fields: ErrorFields = {
    status,
    type: error.type,
    code,
    param: stringOrNull(error.param),
    details: error.details ?? null,
    requestId: stringOrNull(error.request_id) ?? headerRequestId,
    docsUrl: stringOrNull(error.docs_url),
    headers,
  };
  const message = stringOrNull(error.message) ?? `The API answered ${status} (${error.type}).`;

  if (error.type === 'rate_limit_error') {
    if (code !== null && QUOTA_CODES.has(code)) return new QuotaExceededError(message, fields);
    const retryAfter = parseRetryAfter(headers.get('retry-after'), now);
    if (code === 'send_rate_restricted') return new SendRateRestrictedError(message, { ...fields, retryAfter });
    return new RateLimitError(message, { ...fields, retryAfter });
  }
  const Class = CLASS_BY_TYPE[error.type] ?? ReatchError;
  return new Class(message, fields);
}
