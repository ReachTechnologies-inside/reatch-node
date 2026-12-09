// SPDX-License-Identifier: MIT
// Copyright (c) 2026 re@ch
import { describe, expect, it } from 'vitest';
import {
  ApiError,
  AuthenticationError,
  ConfigurationError,
  ConflictError,
  ConnectionError,
  InvalidRequestError,
  NotFoundError,
  PermissionDeniedError,
  QuotaExceededError,
  RateLimitError,
  ReatchError,
  SendRateRestrictedError,
  TimeoutError,
  WebhookVerificationError,
  errorFromResponse,
} from '../src/errors.ts';
import { apiError } from './helpers.ts';

const NOW = Date.parse('2026-12-09T10:00:00Z');

function fromApi(status: number, body: unknown, headers: Record<string, string> = {}) {
  return errorFromResponse(status, new Headers(headers), typeof body === 'string' ? body : JSON.stringify(body), NOW);
}

describe('error mapping by type', () => {
  it.each([
    [400, 'invalid_request_error', 'parameter_invalid', InvalidRequestError],
    [401, 'authentication_error', 'api_key_invalid', AuthenticationError],
    [403, 'permission_error', 'permission_denied', PermissionDeniedError],
    [404, 'not_found_error', 'resource_not_found', NotFoundError],
    [409, 'conflict_error', 'idempotency_key_reused', ConflictError],
    [429, 'rate_limit_error', 'rate_limited', RateLimitError],
    [500, 'api_error', 'internal_error', ApiError],
  ] as const)('%i %s → %o', (status, type, code, Class) => {
    const err = fromApi(status, apiError(type, code, { param: 'to', details: [{ code, param: 'to', message: 'x' }] }), {
      'Reatch-Request-Id': 'req_header',
    });
    expect(err).toBeInstanceOf(Class);
    expect(err).toBeInstanceOf(ReatchError);
    expect(err).toBeInstanceOf(Error);
    expect(err.name).toBe(Class.name);
    expect(err.constructor.name).toBe(Class.name);
    expect(err).toMatchObject({
      status,
      type,
      code,
      message: `${code} happened.`,
      param: 'to',
      details: [{ code, param: 'to', message: 'x' }],
      requestId: 'req_01jfzb00000000000000000001',
      docsUrl: `https://docs.reatch.eu/errors/${code}`,
    });
    expect(err.headers?.get('reatch-request-id')).toBe('req_header');
  });

  it('an unknown type (a newer API release) is the base class, with its fields', () => {
    const err = fromApi(400, apiError('brand_new_error', 'brand_new_code'));
    expect(err.constructor).toBe(ReatchError);
    expect(err).toMatchObject({ status: 400, type: 'brand_new_error', code: 'brand_new_code', requestId: 'req_01jfzb00000000000000000001' });
  });

  it('other new codes stay plain InvalidRequestError with that code', () => {
    for (const code of ['headers_too_large', 'contact_limit_reached']) {
      const err = fromApi(422, apiError('invalid_request_error', code));
      expect(err.constructor).toBe(InvalidRequestError);
      expect(err.code).toBe(code);
    }
  });

  it('the request id falls back to the Reatch-Request-Id header', () => {
    const body = apiError('not_found_error', 'resource_not_found');
    delete (body.error as Record<string, unknown>).request_id;
    expect(fromApi(404, body, { 'Reatch-Request-Id': 'req_from_header' }).requestId).toBe('req_from_header');
  });
});

describe('rate-limit codes', () => {
  it('rate_limited carries retryAfter in seconds', () => {
    const err = fromApi(429, apiError('rate_limit_error', 'rate_limited'), { 'Retry-After': '61' });
    expect(err.constructor).toBe(RateLimitError);
    expect((err as RateLimitError).retryAfter).toBe(61);
    expect((fromApi(429, apiError('rate_limit_error', 'rate_limited')) as RateLimitError).retryAfter).toBeNull();
    const dated = fromApi(429, apiError('rate_limit_error', 'rate_limited'), { 'Retry-After': new Date(NOW + 3000).toUTCString() });
    expect((dated as RateLimitError).retryAfter).toBe(3);
  });

  it('send_rate_restricted → SendRateRestrictedError (a RateLimitError) with tier, window and limit', () => {
    const details = { tier: 't0', window: '1h', limit: 50 };
    const err = fromApi(429, apiError('rate_limit_error', 'send_rate_restricted', { details }), { 'Retry-After': '3600' });
    expect(err).toBeInstanceOf(SendRateRestrictedError);
    expect(err).toBeInstanceOf(RateLimitError);
    expect(err).toMatchObject({ retryAfter: 3600, tier: 't0', window: '1h', limit: 50, details, type: 'rate_limit_error' });
  });

  it('send_rate_restricted without details has null tier, window and limit', () => {
    expect(fromApi(429, apiError('rate_limit_error', 'send_rate_restricted'))).toMatchObject({ tier: null, window: null, limit: null });
  });

  it.each([
    ['daily_quota_exceeded', 'daily'],
    ['monthly_quota_exceeded', 'monthly'],
  ])('%s → QuotaExceededError, period %s, retryAfter always null', (code, period) => {
    const err = fromApi(429, apiError('rate_limit_error', code), { 'Retry-After': '1' });
    expect(err).toBeInstanceOf(QuotaExceededError);
    expect(err).toBeInstanceOf(RateLimitError);
    expect(err).toMatchObject({ period, retryAfter: null, code, status: 429 });
  });
});

describe('bodies that are not a re@ch error', () => {
  it('an HTML page from a proxy → ApiError with code invalid_response', () => {
    const err = fromApi(502, '<html><head><title>502 Bad Gateway</title></head></html>', { 'Content-Type': 'text/html' });
    expect(err.constructor).toBe(ApiError);
    expect(err).toMatchObject({ status: 502, code: 'invalid_response', type: null, param: null, requestId: null });
    expect(err.message).toMatch(/502/);
  });

  it('JSON without the error envelope, and an empty body, are invalid_response too', () => {
    expect(fromApi(500, { message: 'oops' })).toMatchObject({ code: 'invalid_response', status: 500 });
    expect(fromApi(503, '')).toMatchObject({ code: 'invalid_response', status: 503 });
    expect(fromApi(429, 'Too Many Requests').constructor).toBe(ApiError);
  });
});

describe('client-side errors', () => {
  it('have the base fields set to null', () => {
    for (const err of [
      new ConnectionError({ cause: new TypeError('fetch failed') }),
      new TimeoutError(30_000),
      new ConfigurationError('missing'),
      new WebhookVerificationError('bad signature'),
    ]) {
      expect(err).toBeInstanceOf(ReatchError);
      expect(err).toMatchObject({ status: null, type: null, code: null, param: null, details: null, requestId: null, docsUrl: null, headers: null });
      expect(err.name).toBe(err.constructor.name);
    }
    expect(new ConnectionError({ cause: 'x' }).cause).toBe('x');
    expect(new TimeoutError(300).message).toMatch(/300 ms/);
  });
});
