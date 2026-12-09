// SPDX-License-Identifier: MIT
// Copyright (c) 2026 re@ch
import { describe, expect, it } from 'vitest';
import { resolveConfig } from '../src/config.ts';
import { HttpClient } from '../src/http.ts';
import { PagePromise, requestPage } from '../src/pagination.ts';
import { operations } from '../src/generated/operations.ts';
import { fakeFetch, UUID_V4, type Step } from './helpers.ts';

function summary(id: string) {
  return { object: 'email', id, subject: 'Hello', last_event: 'delivered', tags: { order_ref: id }, created_at: '2026-12-09T10:00:00Z' };
}

function page(ids: string[], next: string | null, hasMore = next !== null, prev: string | null = null) {
  return { status: 200, body: { object: 'list', has_more: hasMore, next_cursor: next, prev_cursor: prev, data: ids.map(summary) } };
}

function client(steps: Step[], baseUrl?: string) {
  const fake = fakeFetch(steps);
  const http = new HttpClient(resolveConfig('rch_test_key', baseUrl ? { baseUrl } : {}, {}), { fetch: fake.fetch });
  return { http, ...fake };
}

describe('pagination', () => {
  it('a page has data, hasMore, nextCursor, prevCursor and nextPage()', async () => {
    const { http, requests } = client([page(['e1'], 'cur_2', true, null), page(['e2'], null, false, 'cur_1')]);
    const first = await requestPage(http, operations.listEmails, { query: { limit: 1 } });
    expect(first).toMatchObject({ hasMore: true, nextCursor: 'cur_2', prevCursor: null });
    expect(first.data).toHaveLength(1);
    expect(first.data[0]).toMatchObject({ id: 'e1', lastEvent: 'delivered', tags: { order_ref: 'e1' } });
    expect((first.data[0] as { createdAt: Date }).createdAt).toBeInstanceOf(Date);
    const second = await first.nextPage();
    expect(second).toMatchObject({ hasMore: false, nextCursor: null, prevCursor: 'cur_1' });
    expect(await second!.nextPage()).toBeNull();
    expect(requests).toHaveLength(2);
  });

  it('a page keeps the list envelope: object, and fields of a newer API release under their wire names', async () => {
    const { http } = client([{ status: 200, body: { object: 'list', has_more: false, next_cursor: null, prev_cursor: null, total_estimate: 7, data: [] } }]);
    const first = await requestPage(http, operations.listEmails, {});
    expect(first).toMatchObject({ object: 'list', hasMore: false, total_estimate: 7, data: [] });
    expect(typeof first.nextPage).toBe('function');
  });

  it('iterates across three pages, sending each cursor back unchanged with the filters of the first call', async () => {
    const odd = 'eyJpZCI6IjEyMyJ9+/=&x y';
    const { http, requests } = client([page(['e1', 'e2'], odd), page(['e3'], 'cur_3'), page(['e4'], null)]);
    const ids: string[] = [];
    for await (const email of requestPage<{ id: string }>(http, operations.listEmails, { query: { limit: 2, status: 'sent' } })) {
      ids.push(email.id);
    }
    expect(ids).toEqual(['e1', 'e2', 'e3', 'e4']);
    expect(requests.map((r) => Object.fromEntries(r.query))).toEqual([
      { limit: '2', status: 'sent' },
      { limit: '2', status: 'sent', cursor: odd },
      { limit: '2', status: 'sent', cursor: 'cur_3' },
    ]);
  });

  it('stops when has_more is false, even if next_cursor is set', async () => {
    const { http, requests } = client([page(['e1'], 'cur_ignored', false)]);
    const items = [];
    for await (const item of requestPage(http, operations.listEmails, {})) items.push(item);
    expect(items).toHaveLength(1);
    expect(requests).toHaveLength(1);
  });

  it('an empty first page iterates to nothing', async () => {
    const { http } = client([page([], null)]);
    const items = [];
    for await (const item of requestPage(http, operations.listDomains, {})) items.push(item);
    expect(items).toEqual([]);
  });

  it('a nested list keeps its path on every page, and /v1 once under a prefix', async () => {
    const { http, requests } = client([page(['d1'], 'cur_d2'), page(['d2'], null)], 'https://proxy.internal/reatch/');
    const items = [];
    for await (const item of requestPage(http, operations.listWebhookDeliveries, { path: { id: 'w1' }, query: { limit: 1 } })) items.push(item);
    expect(items).toHaveLength(2);
    expect(requests.map((r) => r.path)).toEqual(['/reatch/v1/webhooks/w1/deliveries', '/reatch/v1/webhooks/w1/deliveries']);
  });

  it('a search list sends the cursor in the body, with a new Idempotency-Key per page', async () => {
    const { http, requests } = client([page(['e1'], 'cur_s2'), page(['e2'], null)]);
    const ids = [];
    for await (const item of requestPage<{ id: string }>(http, operations.searchEmails, { body: { recipient: 'a@example.test', limit: 1 }, options: { idempotencyKey: 'search-1' } })) {
      ids.push(item.id);
    }
    expect(ids).toEqual(['e1', 'e2']);
    expect(requests.map((r) => r.json)).toEqual([
      { recipient: 'a@example.test', limit: 1 },
      { recipient: 'a@example.test', limit: 1, cursor: 'cur_s2' },
    ]);
    expect(requests[0]!.headers.get('idempotency-key')).toBe('search-1');
    expect(requests[1]!.headers.get('idempotency-key')).toMatch(UUID_V4);
  });

  it('PagePromise is an APIPromise of the page and async-iterable', async () => {
    const { http } = client([page(['e1'], null, false), page(['e1'], null, false)]);
    const call = requestPage(http, operations.listEmails, {});
    expect(call).toBeInstanceOf(PagePromise);
    expect(call).toBeInstanceOf(Promise);
    expect(typeof call[Symbol.asyncIterator]).toBe('function');
    const { data, response } = await call.withResponse();
    expect(data.data).toHaveLength(1);
    expect(response.status).toBe(200);
  });

  it('refuses an operation that is not a paged list', () => {
    const { http } = client([]);
    expect(() => requestPage(http, operations.sendBatch, {})).toThrow(/paged/);
  });
});
