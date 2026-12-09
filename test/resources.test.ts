// SPDX-License-Identifier: MIT
// Copyright (c) 2026 re@ch
import { describe, expect, expectTypeOf, it } from 'vitest';
import { Reatch, type Email, type EmailCreated, type Page, type PagePromise, type APIPromise, type SuppressionAdded } from '../src/index.ts';
import { operations } from '../src/generated/operations.ts';
import { fakeFetch, UUID_V4, type Step } from './helpers.ts';

const LIST = { object: 'list', has_more: false, next_cursor: null, prev_cursor: null, data: [{ id: 'x1' }] };

function client(steps: Step[]) {
  const fake = fakeFetch(steps);
  return { reatch: new Reatch('rch_test_key', { fetch: fake.fetch }), ...fake };
}

interface Expected {
  method: string;
  path: string;
  query?: Record<string, string>;
  body?: unknown;
}

/** One call per SDK method: what it is called with, and the request it must send. */
const cases: Array<{ name: string; call: (r: Reatch) => PromiseLike<unknown>; expect: Expected; respond?: Step }> = [
  // emails
  {
    name: 'emails.send',
    call: (r) => r.emails.send({ from: 'a@acme.test', to: ['b@example.test'], subject: 'Hi', text: 'Hi', replyTo: ['c@acme.test'], tags: { userId: '1' } }),
    expect: { method: 'POST', path: '/v1/emails', body: { from: 'a@acme.test', to: ['b@example.test'], subject: 'Hi', text: 'Hi', reply_to: ['c@acme.test'], tags: { userId: '1' } } },
  },
  { name: 'emails.list', call: (r) => r.emails.list({ limit: 2, lastEvent: 'delivered', tag: { orderRef: 'A' } }), expect: { method: 'GET', path: '/v1/emails', query: { limit: '2', last_event: 'delivered', 'tag[orderRef]': 'A' } }, respond: { status: 200, body: LIST } },
  { name: 'emails.get', call: (r) => r.emails.get('e1'), expect: { method: 'GET', path: '/v1/emails/e1' } },
  {
    name: 'emails.update',
    call: (r) => r.emails.update('e1', { scheduledAt: new Date('2026-12-10T08:00:00Z') }),
    expect: { method: 'PATCH', path: '/v1/emails/e1', body: { scheduled_at: '2026-12-10T08:00:00.000Z' } },
  },
  { name: 'emails.cancel', call: (r) => r.emails.cancel('e1'), expect: { method: 'POST', path: '/v1/emails/e1/cancel' } },
  { name: 'emails.search', call: (r) => r.emails.search({ recipient: 'b@example.test', limit: 5 }), expect: { method: 'POST', path: '/v1/emails/search', body: { recipient: 'b@example.test', limit: 5 } }, respond: { status: 200, body: LIST } },
  { name: 'emails.attachments.list', call: (r) => r.emails.attachments.list('e1'), expect: { method: 'GET', path: '/v1/emails/e1/attachments' }, respond: { status: 200, body: { object: 'list', data: [] } } },
  { name: 'emails.attachments.get', call: (r) => r.emails.attachments.get('e1', 'a1'), expect: { method: 'GET', path: '/v1/emails/e1/attachments/a1' } },
  { name: 'emails.recipients.list', call: (r) => r.emails.recipients.list('e1', { limit: 3 }), expect: { method: 'GET', path: '/v1/emails/e1/recipients', query: { limit: '3' } }, respond: { status: 200, body: LIST } },
  { name: 'emails.events.list', call: (r) => r.emails.events.list('e1'), expect: { method: 'GET', path: '/v1/emails/e1/events', query: {} }, respond: { status: 200, body: LIST } },
  // batch
  {
    name: 'batch.send',
    call: (r) => r.batch.send({ emails: [{ from: 'a@acme.test', to: ['b@example.test'], subject: 'One', text: 'x', tags: { order_ref: 'x' } }], validation: 'permissive' }),
    expect: { method: 'POST', path: '/v1/emails/batch', body: { emails: [{ from: 'a@acme.test', to: ['b@example.test'], subject: 'One', text: 'x', tags: { order_ref: 'x' } }], validation: 'permissive' } },
    respond: { status: 201, body: { object: 'list', data: [{ id: 'b1' }] } },
  },
  // domains
  { name: 'domains.create', call: (r) => r.domains.create({ name: 'acme.test' }), expect: { method: 'POST', path: '/v1/domains', body: { name: 'acme.test' } } },
  { name: 'domains.list', call: (r) => r.domains.list({ limit: 10 }), expect: { method: 'GET', path: '/v1/domains', query: { limit: '10' } }, respond: { status: 200, body: LIST } },
  { name: 'domains.get', call: (r) => r.domains.get('d1'), expect: { method: 'GET', path: '/v1/domains/d1' } },
  {
    name: 'domains.update',
    call: (r) => r.domains.update('d1', { tracking: { mode: 'analytics', consentSource: 'per_recipient' } }),
    expect: { method: 'PATCH', path: '/v1/domains/d1', body: { tracking: { mode: 'analytics', consent_source: 'per_recipient' } } },
  },
  { name: 'domains.delete', call: (r) => r.domains.delete('d1'), expect: { method: 'DELETE', path: '/v1/domains/d1' } },
  { name: 'domains.verify', call: (r) => r.domains.verify('d1'), expect: { method: 'POST', path: '/v1/domains/d1/verify' } },
  {
    name: 'domains.dnsSetup.cloudflare',
    call: (r) => r.domains.dnsSetup.cloudflare('d1', { apiToken: 'tok' }),
    expect: { method: 'POST', path: '/v1/domains/d1/dns-setup/cloudflare', body: { api_token: 'tok' } },
  },
  // apiKeys
  { name: 'apiKeys.create', call: (r) => r.apiKeys.create({ name: 'ci', permission: 'sending_access', domainIds: ['d1'] }), expect: { method: 'POST', path: '/v1/api-keys', body: { name: 'ci', permission: 'sending_access', domain_ids: ['d1'] } } },
  { name: 'apiKeys.list', call: (r) => r.apiKeys.list(), expect: { method: 'GET', path: '/v1/api-keys', query: {} }, respond: { status: 200, body: LIST } },
  { name: 'apiKeys.get', call: (r) => r.apiKeys.get('k1'), expect: { method: 'GET', path: '/v1/api-keys/k1' } },
  { name: 'apiKeys.update', call: (r) => r.apiKeys.update('k1', { name: 'ci-2' }), expect: { method: 'PATCH', path: '/v1/api-keys/k1', body: { name: 'ci-2' } } },
  { name: 'apiKeys.delete', call: (r) => r.apiKeys.delete('k1'), expect: { method: 'DELETE', path: '/v1/api-keys/k1' } },
  // webhooks
  {
    name: 'webhooks.create',
    call: (r) => r.webhooks.create({ url: 'https://hooks.acme.test/reatch', events: ['email.bounced'], description: 'main' }),
    expect: { method: 'POST', path: '/v1/webhooks', body: { url: 'https://hooks.acme.test/reatch', events: ['email.bounced'], description: 'main' } },
  },
  { name: 'webhooks.list', call: (r) => r.webhooks.list({ limit: 1 }), expect: { method: 'GET', path: '/v1/webhooks', query: { limit: '1' } }, respond: { status: 200, body: LIST } },
  { name: 'webhooks.get', call: (r) => r.webhooks.get('w1'), expect: { method: 'GET', path: '/v1/webhooks/w1' } },
  { name: 'webhooks.update', call: (r) => r.webhooks.update('w1', { status: 'disabled' }), expect: { method: 'PATCH', path: '/v1/webhooks/w1', body: { status: 'disabled' } } },
  { name: 'webhooks.delete', call: (r) => r.webhooks.delete('w1'), expect: { method: 'DELETE', path: '/v1/webhooks/w1' } },
  { name: 'webhooks.rotateSecret', call: (r) => r.webhooks.rotateSecret('w1'), expect: { method: 'POST', path: '/v1/webhooks/w1/rotate-secret' } },
  { name: 'webhooks.test', call: (r) => r.webhooks.test('w1'), expect: { method: 'POST', path: '/v1/webhooks/w1/test' } },
  {
    name: 'webhooks.deliveries.list',
    call: (r) => r.webhooks.deliveries.list('w1', { status: 'failed', eventType: 'email.bounced' }),
    expect: { method: 'GET', path: '/v1/webhooks/w1/deliveries', query: { status: 'failed', event_type: 'email.bounced' } },
    respond: { status: 200, body: LIST },
  },
  { name: 'webhooks.deliveries.get', call: (r) => r.webhooks.deliveries.get('w1', 'dl1'), expect: { method: 'GET', path: '/v1/webhooks/w1/deliveries/dl1' } },
  { name: 'webhooks.deliveries.replay', call: (r) => r.webhooks.deliveries.replay('w1', 'dl1'), expect: { method: 'POST', path: '/v1/webhooks/w1/deliveries/dl1/replay' } },
  {
    name: 'webhooks.deliveries.attempts.list',
    call: (r) => r.webhooks.deliveries.attempts.list('w1', 'dl1', { limit: 4 }),
    expect: { method: 'GET', path: '/v1/webhooks/w1/deliveries/dl1/attempts', query: { limit: '4' } },
    respond: { status: 200, body: LIST },
  },
  // suppressions
  { name: 'suppressions.add', call: (r) => r.suppressions.add({ emails: ['x@example.test'], reason: 'manual' }), expect: { method: 'POST', path: '/v1/suppressions', body: { emails: ['x@example.test'], reason: 'manual' } }, respond: { status: 201, body: { object: 'list', data: [] } } },
  {
    name: 'suppressions.list',
    call: (r) => r.suppressions.list({ createdAfter: new Date('2026-12-01T00:00:00Z') }),
    expect: { method: 'GET', path: '/v1/suppressions', query: { created_after: '2026-12-01T00:00:00.000Z' } },
    respond: { status: 200, body: LIST },
  },
  { name: 'suppressions.get', call: (r) => r.suppressions.get('s1'), expect: { method: 'GET', path: '/v1/suppressions/s1' } },
  { name: 'suppressions.delete', call: (r) => r.suppressions.delete('s1'), expect: { method: 'DELETE', path: '/v1/suppressions/s1' } },
  { name: 'suppressions.lookup', call: (r) => r.suppressions.lookup({ email: 'x@example.test' }), expect: { method: 'POST', path: '/v1/suppressions/lookup', body: { email: 'x@example.test' } } },
  { name: 'suppressions.remove', call: (r) => r.suppressions.remove({ emails: ['x@example.test'] }), expect: { method: 'POST', path: '/v1/suppressions/remove', body: { emails: ['x@example.test'] } }, respond: { status: 200, body: { object: 'list', data: [] } } },
  // privacy
  { name: 'privacy.erasures.create', call: (r) => r.privacy.erasures.create({ email: 'x@example.test', keepSuppression: true }), expect: { method: 'POST', path: '/v1/privacy/erasures', body: { email: 'x@example.test', keep_suppression: true } } },
  { name: 'privacy.erasures.get', call: (r) => r.privacy.erasures.get('p1'), expect: { method: 'GET', path: '/v1/privacy/erasures/p1' } },
  { name: 'privacy.exports.create', call: (r) => r.privacy.exports.create({ email: 'x@example.test', format: 'csv' }), expect: { method: 'POST', path: '/v1/privacy/exports', body: { email: 'x@example.test', format: 'csv' } } },
  { name: 'privacy.exports.get', call: (r) => r.privacy.exports.get('p1'), expect: { method: 'GET', path: '/v1/privacy/exports/p1' } },
  { name: 'privacy.exports.download', call: (r) => r.privacy.exports.download('p1'), expect: { method: 'GET', path: '/v1/privacy/exports/p1/file' }, respond: { status: 200, body: 'a,b\n1,2\n', headers: { 'content-type': 'text/csv' } } },
  { name: 'privacy.objections.create', call: (r) => r.privacy.objections.create({ email: 'x@example.test', scope: 'all' }), expect: { method: 'POST', path: '/v1/privacy/objections', body: { email: 'x@example.test', scope: 'all' } } },
  { name: 'privacy.purges.list', call: (r) => r.privacy.purges.list({ dataClass: 'content' }), expect: { method: 'GET', path: '/v1/privacy/purges', query: { data_class: 'content' } }, respond: { status: 200, body: LIST } },
  { name: 'privacy.requests.list', call: (r) => r.privacy.requests.list({ kind: 'erasure' }), expect: { method: 'GET', path: '/v1/privacy/requests', query: { kind: 'erasure' } }, respond: { status: 200, body: LIST } },
  { name: 'privacy.restrictions.create', call: (r) => r.privacy.restrictions.create({ email: 'x@example.test' }), expect: { method: 'POST', path: '/v1/privacy/restrictions', body: { email: 'x@example.test' } } },
  { name: 'privacy.restrictions.delete', call: (r) => r.privacy.restrictions.delete('r1'), expect: { method: 'DELETE', path: '/v1/privacy/restrictions/r1' } },
  { name: 'privacy.retention.get', call: (r) => r.privacy.retention.get(), expect: { method: 'GET', path: '/v1/privacy/retention' } },
  { name: 'privacy.retention.update', call: (r) => r.privacy.retention.update({ contentDays: 7 }), expect: { method: 'PATCH', path: '/v1/privacy/retention', body: { content_days: 7 } } },
  { name: 'privacy.subjects.search', call: (r) => r.privacy.subjects.search({ email: 'x@example.test' }), expect: { method: 'POST', path: '/v1/privacy/subjects/search', body: { email: 'x@example.test' } } },
  // usage
  { name: 'usage.get', call: (r) => r.usage.get(), expect: { method: 'GET', path: '/v1/usage' } },
];

describe('resources: one call per SDK method', () => {
  it('covers every operation that has an SDK method', () => {
    const methods = Object.values(operations)
      .map((op) => op.sdkMethod)
      .filter((m) => m !== null)
      .sort();
    expect(cases.map((c) => c.name).sort()).toEqual(methods);
  });

  for (const c of cases) {
    it(`${c.name} → ${c.expect.method} ${c.expect.path}`, async () => {
      const { reatch, requests } = client([c.respond ?? { status: 200, body: { id: 'x1' } }]);
      await c.call(reatch);
      expect(requests).toHaveLength(1);
      const request = requests[0]!;
      expect(request.method).toBe(c.expect.method);
      expect(request.path).toBe(c.expect.path);
      if (c.expect.query !== undefined) expect(Object.fromEntries(request.query)).toEqual(c.expect.query);
      if (c.expect.body !== undefined) expect(request.json).toEqual(c.expect.body);
      else expect(request.body).toBeNull();
      if (c.expect.method === 'POST') expect(request.headers.get('idempotency-key')).toMatch(UUID_V4);
      else expect(request.headers.has('idempotency-key')).toBe(false);
    });
  }
});

describe('resources: results', () => {
  it('a single resource is converted and the call gives its metadata', async () => {
    const { reatch } = client([{ status: 200, body: { object: 'email', id: 'e1', reply_to: ['c@acme.test'], tags: { order_ref: 'x' }, created_at: '2026-12-09T10:00:00Z' }, headers: { 'Reatch-Request-Id': 'req_9' } }]);
    const { data, response } = await reatch.emails.get('e1').withResponse();
    expect(data).toMatchObject({ id: 'e1', replyTo: ['c@acme.test'], tags: { order_ref: 'x' } });
    expect(data.createdAt).toBeInstanceOf(Date);
    expect(response.requestId).toBe('req_9');
  });

  it('a paged list is a PagePromise: a page, iterable across pages', async () => {
    const { reatch, requests } = client([
      { status: 200, body: { ...LIST, has_more: true, next_cursor: 'c2', data: [{ id: 'd1' }] } },
      { status: 200, body: { ...LIST, data: [{ id: 'd2' }] } },
    ]);
    const ids: string[] = [];
    for await (const domain of reatch.domains.list({ limit: 1 })) ids.push(domain.id);
    expect(ids).toEqual(['d1', 'd2']);
    expect(requests[1]!.query.get('cursor')).toBe('c2');
  });

  it('the four unpaged lists resolve to the list itself, not a page', async () => {
    const { reatch } = client([
      { status: 201, body: { object: 'list', data: [{ id: 'b1' }] } },
      { status: 200, body: { object: 'list', data: [{ id: 'a1', content_type: 'application/pdf' }] } },
      { status: 201, body: { object: 'list', data: [] } },
      { status: 200, body: { object: 'list', data: [] } },
    ]);
    const batch = await reatch.batch.send({ emails: [{ from: 'a@acme.test', to: ['b@example.test'], subject: 'x', text: 'x' }] });
    expect(batch).toEqual({ object: 'list', data: [{ id: 'b1' }] });
    expect(batch).not.toHaveProperty('nextPage');
    const attachments = await reatch.emails.attachments.list('e1');
    expect(attachments).toEqual({ object: 'list', data: [{ id: 'a1', contentType: 'application/pdf' }] });
    expect(await reatch.suppressions.add({ emails: ['x@example.test'], reason: 'manual' })).toEqual({ object: 'list', data: [] });
    expect(await reatch.suppressions.remove({ emails: ['x@example.test'] })).toEqual({ object: 'list', data: [] });
  });

  it('privacy.exports.download resolves to the file bytes', async () => {
    const { reatch, requests } = client([{ status: 200, body: 'email_id,subject\n1,Bestätigung\n', headers: { 'content-type': 'text/csv; charset=utf-8' } }]);
    const file = await reatch.privacy.exports.download('p1');
    expect(file).toBeInstanceOf(Uint8Array);
    expect(new TextDecoder().decode(file)).toBe('email_id,subject\n1,Bestätigung\n');
    expect(requests[0]!.headers.get('accept')).toBe('*/*');
  });

  it('per-request options are passed through (idempotency key, retries)', async () => {
    const { reatch, requests } = client([{ status: 500, body: {} }]);
    await expect(reatch.emails.send({ from: 'a@acme.test', to: ['b@example.test'], subject: 'x', text: 'x' }, { idempotencyKey: 'invoice-1042', maxRetries: 0 })).rejects.toThrow();
    expect(requests).toHaveLength(1);
    expect(requests[0]!.headers.get('idempotency-key')).toBe('invoice-1042');
  });

  it('path parameters are encoded, and an empty one is refused before sending', async () => {
    const { reatch, requests } = client([{ status: 200, body: {} }]);
    await reatch.webhooks.deliveries.get('w/1', 'd 1');
    expect(requests[0]!.url).toBe('https://api.reatch.eu/v1/webhooks/w%2F1/deliveries/d%201');
    await expect(reatch.emails.get('')).rejects.toBeInstanceOf(TypeError);
    expect(requests).toHaveLength(1);
  });

  it('the client exposes the resource groups, and nothing of the HTTP core', () => {
    const reatch = new Reatch('rch_test_key');
    expect(Object.keys(reatch).sort()).toEqual(['apiKeys', 'batch', 'domains', 'emails', 'mode', 'privacy', 'suppressions', 'usage', 'webhooks']);
  });

  it('types: results and lists are typed from the document', () => {
    const reatch = new Reatch('rch_test_key');
    expectTypeOf(reatch.emails.send).returns.toEqualTypeOf<APIPromise<EmailCreated>>();
    expectTypeOf(reatch.emails.get).returns.toEqualTypeOf<APIPromise<Email>>();
    expectTypeOf(reatch.emails.list).returns.toMatchTypeOf<PagePromise<unknown>>();
    expectTypeOf<Awaited<ReturnType<typeof reatch.domains.list>>>().toMatchTypeOf<Page<{ id: string }>>();
    expectTypeOf(reatch.suppressions.add).returns.toEqualTypeOf<APIPromise<SuppressionAdded>>();
    expectTypeOf(reatch.privacy.exports.download).returns.toEqualTypeOf<APIPromise<Uint8Array>>();
    expectTypeOf<Email['createdAt']>().toEqualTypeOf<Date>();
  });
});
