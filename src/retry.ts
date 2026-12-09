// SPDX-License-Identifier: MIT
// Copyright (c) 2026 re@ch
//
// Which failures are retried, and after how long (docs/11 §2.2):
//
//   retried      network errors, per-attempt timeouts, 408, 409 idempotency_request_in_progress /
//                resource_locked, 429 (below), 500, 502, 503, 504
//   429          only rate_limited and send_rate_restricted, and only when Retry-After is missing
//                (backoff) or ≤ 60 s; over 60 s they are raised at once. Every other 429 (the quota
//                codes, an unknown code, a body that is not a re@ch error) is raised at once.
//   delay        Retry-After when given and ≤ 60 s, else random(0, min(8 s, 0.5 s × 2^attempt))
//
// Every method is safe to retry: GET, PATCH, PUT and DELETE are idempotent and every POST carries an
// Idempotency-Key that stays the same across the attempts of one call.

import { ConnectionError, ReatchError, TimeoutError, parseRetryAfter } from './errors.ts';

export { parseRetryAfter };

/** Retry-After values above this many seconds are not waited for. */
export const RETRY_AFTER_CEILING_SECONDS = 60;
const BACKOFF_BASE_MS = 500;
const BACKOFF_CAP_MS = 8_000;

const RETRIED_STATUSES = new Set([408, 429, 500, 502, 503, 504]);
const RETRIED_CONFLICTS = new Set(['idempotency_request_in_progress', 'resource_locked']);
const RETRIED_RATE_LIMITS = new Set(['rate_limited', 'send_rate_restricted']);

export interface RetryDecision {
  retry: boolean;
  delayMs: number;
}

export interface RetryDeps {
  /** Uniform random number in [0, 1); Math.random by default. */
  random?: () => number;
  /** The current time in ms, for HTTP-date Retry-After values. */
  now?: number;
}

/** Full-jitter exponential backoff for the retry after attempt `attempt` (0 = the first attempt). */
export function backoffMs(attempt: number, random: () => number = Math.random): number {
  return random() * Math.min(BACKOFF_CAP_MS, BACKOFF_BASE_MS * 2 ** attempt);
}

const NO: RetryDecision = { retry: false, delayMs: 0 };

/**
 * Decides whether a failed attempt is retried. `failure` is the error the attempt produced (a
 * ConnectionError, a TimeoutError or an API error) or the raw Response. `attempt` is the 0-based
 * number of the attempt that failed. Whether retries remain (`maxRetries`) is the caller's check.
 */
export function shouldRetry(failure: unknown, attempt: number, deps: RetryDeps = {}): RetryDecision {
  const random = deps.random ?? Math.random;
  if (failure instanceof ConnectionError || failure instanceof TimeoutError) {
    return { retry: true, delayMs: backoffMs(attempt, random) };
  }

  let status: number | null = null;
  let code: string | null = null;
  let headers: Headers | null = null;
  if (failure instanceof ReatchError) {
    ({ status, code, headers } = failure);
  } else if (failure instanceof Response) {
    ({ status, headers } = failure);
  }
  if (status === null || !RETRIED_STATUSES.has(status)) {
    if (status !== 409 || code === null || !RETRIED_CONFLICTS.has(code)) return NO;
  }

  const retryAfter = parseRetryAfter(headers?.get('retry-after') ?? null, deps.now ?? Date.now());
  if (status === 429) {
    if (code === null || !RETRIED_RATE_LIMITS.has(code)) return NO;
    if (retryAfter !== null && retryAfter > RETRY_AFTER_CEILING_SECONDS) return NO;
  }
  if (retryAfter !== null && retryAfter <= RETRY_AFTER_CEILING_SECONDS) {
    return { retry: true, delayMs: retryAfter * 1000 };
  }
  return { retry: true, delayMs: backoffMs(attempt, random) };
}
