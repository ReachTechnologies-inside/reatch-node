// SPDX-License-Identifier: MIT
// Copyright (c) 2026 re@ch
import { describe, expect, it } from 'vitest';
import { ConnectionError, TimeoutError, errorFromResponse, type ReatchError } from '../src/errors.ts';
import { backoffMs, parseRetryAfter, shouldRetry } from '../src/retry.ts';
import { apiError } from './helpers.ts';

const NOW = Date.parse('2026-12-09T10:00:00Z');
const MAX = () => 0.999999; // the top of the jitter range

function failure(status: number, body: unknown, headers: Record<string, string> = {}): ReatchError {
  return errorFromResponse(status, new Headers(headers), JSON.stringify(body), NOW);
}

function decide(err: ReatchError | Response, attempt = 0) {
  return shouldRetry(err, attempt, { random: MAX, now: NOW });
}

describe('backoff', () => {
  it('is random(0, min(8 s, 0.5 s × 2^attempt))', () => {
    expect(backoffMs(0, () => 0)).toBe(0);
    expect(backoffMs(0, MAX)).toBeLessThanOrEqual(500);
    expect(backoffMs(0, MAX)).toBeGreaterThan(499);
    expect(backoffMs(1, MAX)).toBeGreaterThan(999);
    expect(backoffMs(1, MAX)).toBeLessThanOrEqual(1000);
    expect(backoffMs(3, MAX)).toBeLessThanOrEqual(4000);
    expect(backoffMs(4, MAX)).toBeLessThanOrEqual(8000);
    expect(backoffMs(10, MAX)).toBeLessThanOrEqual(8000);
    expect(backoffMs(10, MAX)).toBeGreaterThan(7999);
    expect(backoffMs(2, () => 0.5)).toBe(1000);
  });
});

describe('Retry-After', () => {
  it('is parsed as seconds or as an HTTP date', () => {
    expect(parseRetryAfter('1', NOW)).toBe(1);
    expect(parseRetryAfter('60', NOW)).toBe(60);
    expect(parseRetryAfter('0', NOW)).toBe(0);
    expect(parseRetryAfter(new Date(NOW + 3000).toUTCString(), NOW)).toBe(3);
    expect(parseRetryAfter(new Date(NOW + 2500).toUTCString(), NOW)).toBe(2); // whole seconds of the date
    expect(parseRetryAfter(new Date(NOW - 5000).toUTCString(), NOW)).toBe(0); // in the past: now
    expect(parseRetryAfter(null, NOW)).toBeNull();
    expect(parseRetryAfter('soon', NOW)).toBeNull();
    expect(parseRetryAfter('-3', NOW)).toBeNull();
  });
});

describe('shouldRetry: retried', () => {
  it('network errors, with backoff', () => {
    expect(decide(new ConnectionError({ cause: new TypeError('fetch failed') }), 1)).toEqual({ retry: true, delayMs: expect.closeTo(1000, 0) });
  });

  it('per-attempt timeouts, with backoff', () => {
    expect(decide(new TimeoutError(30_000))).toEqual({ retry: true, delayMs: expect.closeTo(500, 0) });
  });

  it('408', () => {
    expect(decide(failure(408, apiError('api_error', 'request_timeout'))).retry).toBe(true);
  });

  it.each(['idempotency_request_in_progress', 'resource_locked'])('409 %s', (code) => {
    expect(decide(failure(409, apiError('conflict_error', code))).retry).toBe(true);
  });

  it.each([500, 502, 503, 504])('%i', (status) => {
    expect(decide(failure(status, apiError('api_error', 'internal_error'))).retry).toBe(true);
    expect(decide(new Response(null, { status })).retry).toBe(true);
  });

  it.each(['rate_limited', 'send_rate_restricted'])('429 %s with Retry-After 1 waits 1 s', (code) => {
    expect(decide(failure(429, apiError('rate_limit_error', code), { 'Retry-After': '1' }))).toEqual({ retry: true, delayMs: 1000 });
  });

  it.each(['rate_limited', 'send_rate_restricted'])('429 %s with Retry-After 60 (the ceiling) waits 60 s', (code) => {
    expect(decide(failure(429, apiError('rate_limit_error', code), { 'Retry-After': '60' }))).toEqual({ retry: true, delayMs: 60_000 });
  });

  it('429 with Retry-After as an HTTP date 3 s ahead waits 3 s (Review Focus 4)', () => {
    const headers = { 'Retry-After': new Date(NOW + 3000).toUTCString() };
    expect(decide(failure(429, apiError('rate_limit_error', 'rate_limited'), headers))).toEqual({ retry: true, delayMs: 3000 });
  });

  it('429 without Retry-After falls back to the backoff (Review Focus 4)', () => {
    expect(decide(failure(429, apiError('rate_limit_error', 'rate_limited')), 2)).toEqual({ retry: true, delayMs: expect.closeTo(2000, 0) });
  });

  it('a retried 503 uses Retry-After ≤ 60 s instead of the backoff, and the backoff above it', () => {
    expect(decide(failure(503, apiError('api_error', 'service_unavailable'), { 'Retry-After': '2' }))).toEqual({ retry: true, delayMs: 2000 });
    expect(decide(failure(503, apiError('api_error', 'service_unavailable'), { 'Retry-After': '120' }))).toEqual({
      retry: true,
      delayMs: expect.closeTo(500, 0),
    });
  });
});

describe('shouldRetry: not retried', () => {
  it.each(['rate_limited', 'send_rate_restricted'])('429 %s with Retry-After 61 is raised at once', (code) => {
    const err = failure(429, apiError('rate_limit_error', code, code === 'send_rate_restricted' ? { details: { tier: 't0', window: '1h', limit: 50 } } : {}), {
      'Retry-After': '61',
    });
    expect(decide(err)).toEqual({ retry: false, delayMs: 0 });
    expect(err).toMatchObject({ retryAfter: 61 });
  });

  it('429 with an HTTP-date Retry-After more than 60 s ahead is raised at once', () => {
    const headers = { 'Retry-After': new Date(NOW + 120_000).toUTCString() };
    expect(decide(failure(429, apiError('rate_limit_error', 'rate_limited'), headers)).retry).toBe(false);
  });

  it.each(['daily_quota_exceeded', 'monthly_quota_exceeded'])('429 %s, even with a short Retry-After', (code) => {
    expect(decide(failure(429, apiError('rate_limit_error', code), { 'Retry-After': '1' })).retry).toBe(false);
  });

  it.each([
    [400, 'invalid_request_error', 'parameter_invalid'],
    [401, 'authentication_error', 'api_key_invalid'],
    [403, 'permission_error', 'permission_denied'],
    [404, 'not_found_error', 'resource_not_found'],
    [409, 'conflict_error', 'idempotency_key_reused'],
    [413, 'invalid_request_error', 'request_too_large'],
    [422, 'invalid_request_error', 'parameter_missing'],
    [501, 'api_error', 'not_implemented'],
  ])('%i %s %s', (status, type, code) => {
    expect(decide(failure(status, apiError(type, code)))).toEqual({ retry: false, delayMs: 0 });
  });

  it('429 with an unknown code, even without Retry-After', () => {
    expect(decide(failure(429, apiError('rate_limit_error', 'concurrency_limited')))).toEqual({ retry: false, delayMs: 0 });
    expect(decide(failure(429, apiError('rate_limit_error', 'concurrency_limited'), { 'Retry-After': '1' })).retry).toBe(false);
  });

  it('429 with a body that is not a re@ch error (invalid_response)', () => {
    const html = errorFromResponse(429, new Headers({ 'Content-Type': 'text/html' }), '<html>Too Many Requests</html>', NOW);
    expect(html.code).toBe('invalid_response');
    expect(decide(html)).toEqual({ retry: false, delayMs: 0 });
  });

  it('a bare 429 Response (no code)', () => {
    expect(decide(new Response(null, { status: 429 }))).toEqual({ retry: false, delayMs: 0 });
    expect(decide(new Response(null, { status: 429, headers: { 'Retry-After': '1' } })).retry).toBe(false);
  });

  it('a 409 without a code (no JSON body)', () => {
    expect(decide(new Response(null, { status: 409 })).retry).toBe(false);
  });

  it('errors raised before sending', () => {
    expect(decide(new TypeError('bad argument') as unknown as ReatchError).retry).toBe(false);
  });
});
