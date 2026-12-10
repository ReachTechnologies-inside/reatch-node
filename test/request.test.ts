// SPDX-License-Identifier: MIT
// Copyright (c) 2026 re@ch
import { describe, expect, it } from 'vitest';
import { Reatch } from '../src/client.ts';
import { ConfigurationError, NotFoundError } from '../src/errors.ts';
import { UUID_V4, apiError, fakeFetch, jsonResponse, type Step } from './helpers.ts';

function client(steps: Step[]) {
  const fake = fakeFetch(steps);
  return { reatch: new Reatch('rch_test_key', { fetch: fake.fetch, maxRetries: 2 }), ...fake };
}

describe('client.request()', () => {
  it('sends wire form untouched', async () => {
    const response = { created_at: '2026-12-09T10:00:00Z', some_new_field: 1 };
    const { reatch, requests } = client([{ status: 201, body: response }]);
    const body = { reply_to: 'a@x.eu', tags: { Order_ID: '1' }, scheduled_at: '2026-12-10T09:00:00+01:00' };
    const result = await reatch.request('POST', '/emails', { body });
    expect(requests[0]!.json).toEqual(body);
    expect(requests[0]!.body).toBe(JSON.stringify(body));
    expect(requests[0]!.headers.get('content-type')).toBe('application/json');
    expect(requests[0]!.headers.get('authorization')).toBe('Bearer rch_test_key');
    expect(requests[0]!.headers.get('user-agent')).toMatch(/^reatch-node\//);
    expect(requests[0]!.headers.get('accept')).toContain('application/json');
    expect(result).toEqual(response);
  });

  it('POST carries an idempotency key, the same on retry', async () => {
    const { reatch, requests } = client([{ status: 503, body: apiError('api_error', 'unavailable') }, { status: 201, body: {} }]);
    await reatch.request('POST', '/emails', { body: {} });
    expect(requests).toHaveLength(2);
    const key = requests[0]!.headers.get('idempotency-key')!;
    expect(key).toMatch(UUID_V4);
    expect(requests[1]!.headers.get('idempotency-key')).toBe(key);
  });

  it('uses options.idempotencyKey verbatim; GET, PATCH, PUT and DELETE carry none', async () => {
    const { reatch, requests } = client([{ status: 200 }, { status: 200 }, { status: 200 }, { status: 200 }, { status: 200 }]);
    await reatch.request('POST', '/emails', { body: {} }, { idempotencyKey: 'invoice-1' });
    for (const method of ['GET', 'PATCH', 'PUT', 'DELETE'] as const) await reatch.request(method, '/x');
    expect(requests[0]!.headers.get('idempotency-key')).toBe('invoice-1');
    for (const request of requests.slice(1)) expect(request.headers.has('idempotency-key')).toBe(false);
  });

  it('encodes the query: arrays repeated, objects in brackets, undefined and null skipped, dates as ISO', async () => {
    const { reatch, requests } = client([{ status: 200 }]);
    await reatch.request('GET', '/emails', {
      query: { status: 'failed', to: ['a', 'b'], tag: { k: 'v' }, skip: undefined, none: null, since: new Date('2026-12-10T09:00:00Z') },
    });
    expect(requests[0]!.url).toBe('https://api.reatch.eu/v1/emails?status=failed&to=a&to=b&tag[k]=v&since=2026-12-10T09%3A00%3A00.000Z');
  });

  it('puts the path below /v1 and rejects a path without a leading slash before any request', async () => {
    const { reatch, requests } = client([{ status: 200 }]);
    await reatch.request('GET', '/emails/em_1');
    expect(requests[0]!.url).toBe('https://api.reatch.eu/v1/emails/em_1');
    await expect(reatch.request('GET', 'emails')).rejects.toBeInstanceOf(TypeError);
    expect(requests).toHaveLength(1);
  });

  it('returns bytes for a non-JSON body and null for an empty one', async () => {
    const answers = [
      new Response('a,b\n1,2\n', { status: 200, headers: { 'content-type': 'text/csv' } }),
      new Response(null, { status: 204 }),
      new Response('{"a":1}', { status: 200, headers: { 'content-type': 'text/plain; x=application/json' } }),
      jsonResponse(200, '{"a":1}', { 'content-type': 'application/problem+json' }),
      jsonResponse(200, 'not json', { 'content-type': 'application/json', 'reatch-request-id': 'req_9' }),
    ];
    const reatch = new Reatch('rch_test_key', { fetch: (async () => answers.shift()!) as typeof fetch, maxRetries: 0 });
    const bytes = await reatch.request<Uint8Array>('GET', '/export');
    expect(bytes).toBeInstanceOf(Uint8Array);
    expect(new TextDecoder().decode(bytes)).toBe('a,b\n1,2\n');
    expect(await reatch.request('DELETE', '/x')).toBeNull();
    expect(await reatch.request('GET', '/x')).toBeInstanceOf(Uint8Array);
    expect(await reatch.request('GET', '/x')).toEqual({ a: 1 });
    await expect(reatch.request('GET', '/x')).rejects.toMatchObject({ code: 'invalid_response', requestId: 'req_9' });
  });

  it('errors are typed', async () => {
    const { reatch } = client([{ status: 404, body: apiError('not_found_error', 'email_not_found') }]);
    const error = await reatch.request('GET', '/emails/nope').catch((e: unknown) => e);
    expect(error).toBeInstanceOf(NotFoundError);
    expect((error as NotFoundError).requestId).toBe('req_01jfzb00000000000000000001');

    const fake = fakeFetch([]);
    const keyless = new Reatch(undefined, { fetch: fake.fetch });
    await expect(keyless.request('GET', '/emails')).rejects.toBeInstanceOf(ConfigurationError);
    expect(fake.requests).toHaveLength(0);
  });

  it('withResponse gives the data and the response metadata', async () => {
    const { reatch } = client([{ status: 200, body: { a: 1 }, headers: { 'Reatch-Request-Id': 'req_3', 'Idempotent-Replayed': 'true' } }]);
    const { data, response } = await reatch.request('POST', '/emails', { body: {} }).withResponse();
    expect(data).toEqual({ a: 1 });
    expect(response).toMatchObject({ status: 200, requestId: 'req_3', idempotentReplayed: true });
  });

  it('checks the key before the URL, and refuses a body on GET and DELETE before any request', async () => {
    const fake = fakeFetch([]);
    const keyless = new Reatch(undefined, { fetch: fake.fetch });
    await expect(keyless.emails.get('')).rejects.toBeInstanceOf(ConfigurationError);
    await expect(keyless.request('GET', 'bad')).rejects.toBeInstanceOf(ConfigurationError);
    const { reatch, requests } = client([]);
    await expect(reatch.request('GET', '/x', { body: {} })).rejects.toBeInstanceOf(TypeError);
    await expect(reatch.request('DELETE', '/x', { body: {} })).rejects.toBeInstanceOf(TypeError);
    expect(fake.requests).toHaveLength(0);
    expect(requests).toHaveLength(0);
  });
});
