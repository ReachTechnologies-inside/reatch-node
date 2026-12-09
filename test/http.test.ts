// SPDX-License-Identifier: MIT
// Copyright (c) 2026 re@ch
import { describe, expect, it } from 'vitest';
import { resolveConfig, type ClientOptions } from '../src/config.ts';
import { ApiError, ConfigurationError, ConnectionError, InvalidRequestError, NotFoundError, RateLimitError, SendRateRestrictedError, TimeoutError } from '../src/errors.ts';
import { APIPromise, HttpClient, userAgent } from '../src/http.ts';
import { operations } from '../src/generated/operations.ts';
import { VERSION } from '../src/version.ts';
import { EMAIL_CREATED, UUID_V4, apiError, fakeFetch, recordingSleep, type Step } from './helpers.ts';
import packageJson from '../package.json' with { type: 'json' };

const SEND = { from: 'Acme <orders@acme.test>', to: ['delivered@test.reatch.eu'], subject: 'Hello', text: 'Hello' };

function client(steps: Step[], options: ClientOptions = {}) {
  const fake = fakeFetch(steps);
  const timing = recordingSleep();
  const http = new HttpClient(resolveConfig('rch_test_key', options, {}), { fetch: fake.fetch, sleep: timing.sleep, random: () => 0.5 });
  return { http, ...fake, ...timing };
}

const send = (http: HttpClient, options = {}) => http.request(operations.sendEmail, { body: SEND, options });

describe('requests', () => {
  it('send JSON with the key, the User-Agent and Accept; the response is converted and typed metadata returned', async () => {
    const { http, requests } = client([{ status: 201, body: EMAIL_CREATED, headers: { 'Reatch-Request-Id': 'req_1' } }]);
    const { data, response } = await send(http).withResponse();
    const request = requests[0]!;
    expect(request.method).toBe('POST');
    expect(request.url).toBe('https://api.reatch.eu/v1/emails');
    expect(request.headers.get('authorization')).toBe('Bearer rch_test_key');
    expect(request.headers.get('content-type')).toBe('application/json');
    expect(request.headers.get('accept')).toBe('application/json');
    expect(request.json).toEqual(SEND);
    expect(data).toMatchObject({ id: EMAIL_CREATED.id, status: 'queued', scheduledAt: null });
    expect((data as { createdAt: Date }).createdAt).toBeInstanceOf(Date);
    expect(response).toMatchObject({ status: 201, requestId: 'req_1', idempotentReplayed: false });
    expect(response.headers).toBeInstanceOf(Headers);
  });

  it('APIPromise is a Promise of the data', async () => {
    const { http } = client([{ status: 201, body: EMAIL_CREATED }]);
    const call = send(http);
    expect(call).toBeInstanceOf(Promise);
    expect(call).toBeInstanceOf(APIPromise);
    await expect(call).resolves.toMatchObject({ id: EMAIL_CREATED.id });
    const chained = call.then((email) => (email as { id: string }).id);
    expect(chained).not.toBeInstanceOf(APIPromise);
    await expect(chained).resolves.toBe(EMAIL_CREATED.id);
  });

  it('User-Agent: reatch-node/<version> <runtime>/<version>', async () => {
    const { http, requests } = client([{ status: 200, body: {} }]);
    await http.request(operations.getEmail, { path: { id: 'e1' } });
    const ua = requests[0]!.headers.get('user-agent')!;
    expect(ua).toBe(userAgent());
    expect(ua).toBe(`reatch-node/${packageJson.version} node/${process.versions.node}`);
    expect(ua).toMatch(/^reatch-node\/\d+\.\d+\.\d+\S* [a-z][a-z0-9_-]*\/\d+(?:\.\d+)*\S*$/);
    expect(VERSION).toBe(packageJson.version);
  });

  it('encode path parameters and refuse an empty one before sending', async () => {
    const { http, requests } = client([{ status: 200, body: {} }]);
    await http.request(operations.getWebhookDelivery, { path: { id: 'a/b c', delivery_id: 'd?1' } });
    expect(requests[0]!.path).toBe('/v1/webhooks/a%2Fb%20c/deliveries/d%3F1');
    await expect(http.request(operations.getEmail, { path: { id: '' } })).rejects.toThrow(/id/);
    await expect(http.request(operations.getEmail, {})).rejects.toThrow(/id/);
    await expect(http.request(operations.getEmail, { path: { id: '..' } })).rejects.toThrow(/id/);
    expect(requests).toHaveLength(1);
  });

  it('serialise the query: names in snake_case, dates in UTC, maps as deepObject, undefined dropped', async () => {
    const { http, requests } = client([{ status: 200, body: { object: 'list', has_more: false, next_cursor: null, prev_cursor: null, data: [] } }]);
    await http.request(operations.listEmails, {
      query: {
        limit: 10,
        lastEvent: 'delivered',
        createdAfter: new Date('2026-12-09T09:00:00+01:00'),
        tag: { userId: '1', order_ref: 'x' },
        domainId: undefined,
        cursor: 'a+b/=&c d',
      },
    });
    const query = requests[0]!.query;
    expect([...query.keys()].sort()).toEqual(['created_after', 'cursor', 'last_event', 'limit', 'tag[order_ref]', 'tag[userId]']);
    expect(query.get('created_after')).toBe('2026-12-09T08:00:00.000Z');
    expect(query.get('tag[userId]')).toBe('1');
    expect(query.get('cursor')).toBe('a+b/=&c d');
    expect(requests[0]!.url).toContain('cursor=a%2Bb%2F%3D%26c%20d');
  });

  it('a POST without a body sends none (and no Content-Type), with an Idempotency-Key', async () => {
    const { http, requests } = client([{ status: 200, body: {} }]);
    await http.request(operations.rotateWebhookSecret, { path: { id: 'w1' } });
    expect(requests[0]!.body).toBeNull();
    expect(requests[0]!.headers.get('content-type')).toBeNull();
    expect(requests[0]!.headers.get('idempotency-key')).toMatch(UUID_V4);
  });

  it('Idempotent-Replayed is exposed in the metadata', async () => {
    const { http } = client([{ status: 201, body: EMAIL_CREATED, headers: { 'Idempotent-Replayed': 'true' } }]);
    const { response } = await send(http).withResponse();
    expect(response.idempotentReplayed).toBe(true);
  });

  it('a 2xx body that is not JSON → ApiError invalid_response', async () => {
    const { http } = client([{ status: 200, body: '<html>maintenance</html>' }]);
    await expect(http.request(operations.getEmail, { path: { id: 'e1' } })).rejects.toMatchObject({
      constructor: ApiError,
      status: 200,
      code: 'invalid_response',
    });
  });

  it('a binary response is returned as bytes, unconverted', async () => {
    const { http } = client([{ status: 200, body: 'id,email\n1,a@example.test\n', headers: { 'content-type': 'text/csv' } }]);
    const data = await http.request<Uint8Array>(operations.downloadPrivacyExport, { path: { id: 'x' } });
    expect(new TextDecoder().decode(data)).toBe('id,email\n1,a@example.test\n');
  });
});

describe('idempotency', () => {
  it('every POST carries a UUIDv4 Idempotency-Key, the same on every retry', async () => {
    const { http, requests } = client([
      { status: 503, body: apiError('api_error', 'service_unavailable') },
      { networkError: true },
      { status: 201, body: EMAIL_CREATED },
    ]);
    await send(http);
    expect(requests).toHaveLength(3);
    const key = requests[0]!.headers.get('idempotency-key');
    expect(key).toMatch(UUID_V4);
    expect(requests.map((r) => r.headers.get('idempotency-key'))).toEqual([key, key, key]);
  });

  it('each logical call gets its own key', async () => {
    const { http, requests } = client([
      { status: 201, body: EMAIL_CREATED },
      { status: 201, body: EMAIL_CREATED },
    ]);
    await send(http);
    await send(http);
    expect(requests[0]!.headers.get('idempotency-key')).not.toBe(requests[1]!.headers.get('idempotency-key'));
  });

  it('the caller key is sent verbatim, on the first attempt and on the retry', async () => {
    const { http, requests } = client([{ status: 500, body: apiError('api_error', 'internal_error') }, { status: 201, body: EMAIL_CREATED }]);
    await send(http, { idempotencyKey: 'invoice-1042' });
    expect(requests.map((r) => r.headers.get('idempotency-key'))).toEqual(['invoice-1042', 'invoice-1042']);
  });

  it('a POST whose response is lost after the server accepted it is retried with the same key (Review Focus 1)', async () => {
    const { http, requests } = client([{ status: 201, brokenBody: true }, { status: 201, body: EMAIL_CREATED, headers: { 'Idempotent-Replayed': 'true' } }]);
    const { data, response } = await send(http).withResponse();
    expect(requests[0]!.headers.get('idempotency-key')).toBe(requests[1]!.headers.get('idempotency-key'));
    expect(data).toMatchObject({ id: EMAIL_CREATED.id });
    expect(response.idempotentReplayed).toBe(true);
  });

  it('keeps the same key across a retry when the caller passes an AbortSignal that never aborts', async () => {
    const controller = new AbortController();
    const { http, requests } = client([{ status: 503, body: apiError('api_error', 'service_unavailable') }, { networkError: true }, { status: 201, body: EMAIL_CREATED }]);
    await send(http, { signal: controller.signal });
    expect(requests).toHaveLength(3);
    const key = requests[0]!.headers.get('idempotency-key');
    expect(key).toMatch(UUID_V4);
    expect(requests.map((r) => r.headers.get('idempotency-key'))).toEqual([key, key, key]);
    expect(controller.signal.aborted).toBe(false);
  });

  it.each([
    ['GET', operations.getEmail],
    ['PATCH', operations.updateEmail],
    ['DELETE', operations.deleteDomain],
  ] as const)('%s carries no Idempotency-Key, even when the caller gives one', async (_method, op) => {
    const { http, requests } = client([{ status: 200, body: {} }]);
    await http.request(op, { path: { id: 'x' }, body: op.method === 'PATCH' ? { scheduledAt: 'in 1 hour' } : undefined, options: { idempotencyKey: 'k' } });
    expect(requests[0]!.headers.has('idempotency-key')).toBe(false);
  });
});

describe('retries through the HTTP core', () => {
  it('wait the backoff between attempts and give up after maxRetries with the last error', async () => {
    const { http, requests, delays } = client([
      { status: 500, body: apiError('api_error', 'internal_error') },
      { status: 502, body: apiError('api_error', 'bad_gateway') },
      { status: 504, body: apiError('api_error', 'gateway_timeout', { request_id: 'req_last' }) },
    ]);
    await expect(http.request(operations.getEmail, { path: { id: 'e1' } })).rejects.toMatchObject({ constructor: ApiError, status: 504, requestId: 'req_last' });
    expect(requests).toHaveLength(3);
    expect(delays).toEqual([250, 500]); // random 0.5 of 500 ms and 1000 ms
  });

  it('maxRetries 0 on the client disables retries; a per-request value overrides it either way', async () => {
    const off = client([{ status: 503, body: apiError('api_error', 'service_unavailable') }], { maxRetries: 0 });
    await expect(off.http.request(operations.getEmail, { path: { id: 'e1' } })).rejects.toBeInstanceOf(ApiError);
    expect(off.requests).toHaveLength(1);

    const raised = client([{ status: 503, body: {} }, { status: 200, body: {} }], { maxRetries: 0 });
    await raised.http.request(operations.getEmail, { path: { id: 'e1' }, options: { maxRetries: 1 } });
    expect(raised.requests).toHaveLength(2);

    const lowered = client([{ status: 503, body: apiError('api_error', 'service_unavailable') }]);
    await expect(lowered.http.request(operations.getEmail, { path: { id: 'e1' }, options: { maxRetries: 0 } })).rejects.toBeInstanceOf(ApiError);
    expect(lowered.requests).toHaveLength(1);
  });

  it('Retry-After 60 is waited, 61 is raised at once with retryAfter', async () => {
    const sixty = client([{ status: 429, body: apiError('rate_limit_error', 'rate_limited'), headers: { 'Retry-After': '60' } }, { status: 201, body: EMAIL_CREATED }]);
    await send(sixty.http);
    expect(sixty.delays).toEqual([60_000]);

    const over = client([
      { status: 429, body: apiError('rate_limit_error', 'send_rate_restricted', { details: { tier: 't0', window: '1h', limit: 50 } }), headers: { 'Retry-After': '61' } },
    ]);
    await expect(send(over.http)).rejects.toMatchObject({ constructor: SendRateRestrictedError, retryAfter: 61, tier: 't0', window: '1h', limit: 50 });
    expect(over.requests).toHaveLength(1);
    expect(over.delays).toEqual([]);
  });

  it('quota codes are never retried', async () => {
    const { http, requests } = client([{ status: 429, body: apiError('rate_limit_error', 'daily_quota_exceeded'), headers: { 'Retry-After': '1' } }]);
    await expect(send(http)).rejects.toMatchObject({ code: 'daily_quota_exceeded', retryAfter: null });
    expect(requests).toHaveLength(1);
  });

  it('a 429 with an unknown code or a non-re@ch body is raised at once', async () => {
    const unknown = client([{ status: 429, body: apiError('rate_limit_error', 'concurrency_limited') }, { status: 201, body: EMAIL_CREATED }]);
    await expect(send(unknown.http)).rejects.toMatchObject({ constructor: RateLimitError, status: 429, code: 'concurrency_limited' });
    expect(unknown.requests).toHaveLength(1);
    expect(unknown.delays).toEqual([]);

    const html = client([{ status: 429, body: '<html>Too Many Requests</html>' }, { status: 201, body: EMAIL_CREATED }]);
    await expect(send(html.http)).rejects.toMatchObject({ constructor: ApiError, status: 429, code: 'invalid_response' });
    expect(html.requests).toHaveLength(1);
    expect(html.delays).toEqual([]);
  });

  it('4xx other than the listed ones are raised at once', async () => {
    const { http, requests } = client([{ status: 404, body: apiError('not_found_error', 'resource_not_found') }]);
    await expect(http.request(operations.getEmail, { path: { id: 'e1' } })).rejects.toBeInstanceOf(NotFoundError);
    const invalid = client([{ status: 422, body: apiError('invalid_request_error', 'parameter_missing') }]);
    await expect(send(invalid.http)).rejects.toBeInstanceOf(InvalidRequestError);
    expect(requests.length + invalid.requests.length).toBe(2);
  });

  it('a network failure on every attempt → ConnectionError with the cause', async () => {
    const { http, requests } = client([{ networkError: true }, { networkError: true }, { networkError: true }]);
    const err = await http.request(operations.getEmail, { path: { id: 'e1' } }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ConnectionError);
    expect((err as ConnectionError).cause).toBeInstanceOf(TypeError);
    expect(requests).toHaveLength(3);
  });

  it('a 429 RateLimitError without Retry-After is retried with backoff', async () => {
    const { http, delays } = client([{ status: 429, body: apiError('rate_limit_error', 'rate_limited') }, { status: 201, body: EMAIL_CREATED }]);
    await send(http);
    expect(delays).toEqual([250]);
  });

  it('a 429 rate_limited on every attempt raises RateLimitError after the retries', async () => {
    const limited = { status: 429, body: apiError('rate_limit_error', 'rate_limited') };
    const { http, requests } = client([limited, limited, limited]);
    const err = await send(http).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(RateLimitError);
    expect(err).not.toBeInstanceOf(SendRateRestrictedError);
    expect(err).toMatchObject({ status: 429, code: 'rate_limited' });
    expect(requests).toHaveLength(3);
  });
});

describe('timeouts and cancellation', () => {
  it('a per-attempt timeout is retried with the same key, then succeeds', async () => {
    const { http, requests } = client([{ hang: true }, { status: 201, body: EMAIL_CREATED }], { timeout: 50 });
    await expect(send(http)).resolves.toMatchObject({ id: EMAIL_CREATED.id });
    expect(requests).toHaveLength(2);
    expect(requests[0]!.headers.get('idempotency-key')).toBe(requests[1]!.headers.get('idempotency-key'));
  });

  it('when every attempt times out the call raises TimeoutError', async () => {
    const { http, requests } = client([{ hang: true }, { hang: true }], { timeout: 30, maxRetries: 1 });
    await expect(http.request(operations.getEmail, { path: { id: 'e1' } })).rejects.toBeInstanceOf(TimeoutError);
    expect(requests).toHaveLength(2);
  });

  it('a per-request timeout overrides the client default', async () => {
    const { http } = client([{ hang: true }], { timeout: 60_000 });
    const started = Date.now();
    await expect(http.request(operations.getEmail, { path: { id: 'e1' }, options: { timeout: 30, maxRetries: 0 } })).rejects.toBeInstanceOf(TimeoutError);
    expect(Date.now() - started).toBeLessThan(5_000);
  });

  it('a body that stalls past the timeout counts as a timeout', async () => {
    const stalled = async () =>
      new Response(new ReadableStream({ start: (c) => c.enqueue(new TextEncoder().encode('{')) }), { status: 200 });
    const http = new HttpClient(resolveConfig('k', { timeout: 30, maxRetries: 0 }, {}), { fetch: stalled as unknown as typeof fetch });
    await expect(http.request(operations.getEmail, { path: { id: 'e1' } })).rejects.toBeInstanceOf(TimeoutError);
  });

  it('an AbortSignal aborts the call without a retry', async () => {
    const { http, requests } = client([{ hang: true }, { status: 201, body: EMAIL_CREATED }]);
    const controller = new AbortController();
    const call = send(http, { signal: controller.signal });
    setTimeout(() => controller.abort(), 20);
    await expect(call).rejects.toMatchObject({ name: 'AbortError' });
    expect(requests).toHaveLength(1);
  });

  it('an AbortSignal aborts the wait between retries', async () => {
    const fake = fakeFetch([{ status: 503, body: {} }, { status: 201, body: EMAIL_CREATED }]);
    const http = new HttpClient(resolveConfig('k', {}, {}), { fetch: fake.fetch, random: () => 1 });
    const controller = new AbortController();
    const call = http.request(operations.sendEmail, { body: SEND, options: { signal: controller.signal } });
    setTimeout(() => controller.abort(new Error('stop')), 20);
    await expect(call).rejects.toThrow('stop');
    expect(fake.requests).toHaveLength(1);
  });

  it('an already aborted signal sends nothing', async () => {
    const { http, requests } = client([{ status: 201, body: EMAIL_CREATED }]);
    await expect(send(http, { signal: AbortSignal.abort() })).rejects.toMatchObject({ name: 'AbortError' });
    expect(requests).toHaveLength(0);
  });
});

describe('missing key', () => {
  it('rejects with ConfigurationError and makes no request', async () => {
    const fake = fakeFetch([]);
    const http = new HttpClient(resolveConfig(undefined, {}, {}), { fetch: fake.fetch });
    await expect(send(http)).rejects.toThrow(/REATCH_API_KEY/);
    expect(fake.requests).toHaveLength(0);
  });
});

describe('per-request options are validated like the client options', () => {
  for (const [name, value] of [
    ['maxRetries', Number.NaN],
    ['maxRetries', -1],
    ['maxRetries', Number.POSITIVE_INFINITY],
    ['maxRetries', '2'],
    ['timeout', Number.NaN],
    ['timeout', 0],
    ['timeout', Number.NEGATIVE_INFINITY],
  ] as const) {
    it(`${name}: ${String(value)} → ConfigurationError, nothing sent`, async () => {
      const { http, requests } = client([{ status: 500, body: {} }, { status: 500, body: {} }]);
      await expect(send(http, { [name]: value })).rejects.toMatchObject({ constructor: ConfigurationError, message: expect.stringContaining(name) });
      expect(requests).toHaveLength(0);
    });
  }

  it('a fractional maxRetries is floored, as on the client', async () => {
    const { http, requests } = client([{ status: 500, body: {} }, { status: 500, body: {} }, { status: 500, body: {} }]);
    await expect(send(http, { maxRetries: 1.9 })).rejects.toBeInstanceOf(ApiError);
    expect(requests).toHaveLength(2);
  });
});

describe('query encoding', () => {
  it('a Date in a query parameter is sent as RFC 3339 in UTC', async () => {
    const { http, requests } = client([{ status: 200, body: { object: 'list', data: [], has_more: false } }]);
    await http.request(operations.listEmails, { query: { createdAfter: new Date('2026-12-01T01:00:00+01:00') } });
    expect(requests[0]!.query.get('created_after')).toBe('2026-12-01T00:00:00.000Z');
  });

  it('an object in a form parameter is refused with a TypeError, never sent as [object Object]', async () => {
    const { http, requests } = client([{ status: 200, body: {} }]);
    await expect(http.request(operations.listEmails, { query: { status: { a: 1 } } })).rejects.toMatchObject({ constructor: TypeError, message: expect.stringContaining('status') });
    await expect(http.request(operations.listEmails, { query: { status: [{ a: 1 }] } })).rejects.toBeInstanceOf(TypeError);
    await expect(http.request(operations.listEmails, { query: { tag: { nested: { a: 1 } } } })).rejects.toMatchObject({ constructor: TypeError, message: expect.stringContaining('tag[nested]') });
    expect(requests).toHaveLength(0);
  });
});
