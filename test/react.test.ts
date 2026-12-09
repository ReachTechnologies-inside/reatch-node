// SPDX-License-Identifier: MIT
// Copyright (c) 2026 re@ch
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Reatch, ReactRenderError } from '../src/index.ts';
import { fakeFetch, EMAIL_CREATED, type Step } from './helpers.ts';

const render = vi.fn(async (node: unknown, options?: { plainText?: boolean }) => {
  const { name } = node as { name: string };
  return options?.plainText ? `Hello ${name}` : `<p>Hello ${name}</p>`;
});
vi.mock('@react-email/render', () => ({ render }));

const element = (name: string) => ({ name }); // stands in for a React element: the SDK never looks inside
const BASE = { from: 'a@acme.test', to: ['b@example.test'], subject: 'Hi' };

function client(steps: Step[]) {
  const fake = fakeFetch(steps);
  return { reatch: new Reatch('rch_test_key', { fetch: fake.fetch }), ...fake };
}

beforeEach(() => {
  render.mockClear();
});

describe('React Email', () => {
  it('emails.send renders react to html and text; react is never sent', async () => {
    const { reatch, requests } = client([{ status: 201, body: EMAIL_CREATED }]);
    await reatch.emails.send({ ...BASE, react: element('Lena') });
    expect(requests[0]!.json).toEqual({ ...BASE, html: '<p>Hello Lena</p>', text: 'Hello Lena' });
    expect(render).toHaveBeenCalledTimes(2);
    expect(render).toHaveBeenCalledWith({ name: 'Lena' }, { plainText: true });
  });

  it('keeps the text the caller gave', async () => {
    const { reatch, requests } = client([{ status: 201, body: EMAIL_CREATED }]);
    await reatch.emails.send({ ...BASE, react: element('Lena'), text: 'My own text' });
    expect(requests[0]!.json).toEqual({ ...BASE, html: '<p>Hello Lena</p>', text: 'My own text' });
    expect(render).toHaveBeenCalledTimes(1);
  });

  it('batch.send renders each item that has react, and leaves the others', async () => {
    const { reatch, requests } = client([{ status: 201, body: { object: 'list', data: [{ id: 'b1' }, { id: 'b2' }] } }]);
    await reatch.batch.send({ emails: [{ ...BASE, react: element('One') }, { ...BASE, html: '<p>Two</p>' }], validation: 'permissive' });
    expect(requests[0]!.json).toEqual({
      emails: [
        { ...BASE, html: '<p>Hello One</p>', text: 'Hello One' },
        { ...BASE, html: '<p>Two</p>' },
      ],
      validation: 'permissive',
    });
  });

  it('react together with html is refused before any request', async () => {
    const { reatch, requests } = client([]);
    await expect(reatch.emails.send({ ...BASE, react: element('Lena'), html: '<p>x</p>' })).rejects.toMatchObject({
      constructor: ReactRenderError,
      message: expect.stringContaining('html'),
    });
    await expect(reatch.batch.send({ emails: [{ ...BASE, react: element('Lena'), html: '<p>x</p>' }] })).rejects.toBeInstanceOf(ReactRenderError);
    expect(requests).toHaveLength(0);
    expect(render).not.toHaveBeenCalled();
  });

  it('a component that throws becomes a ReactRenderError with the cause, and nothing is sent', async () => {
    const { reatch, requests } = client([]);
    const boom = new Error('boom');
    render.mockRejectedValueOnce(boom);
    const error = await reatch.emails.send({ ...BASE, react: element('Lena') }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ReactRenderError);
    expect((error as Error).cause).toBe(boom);
    expect(requests).toHaveLength(0);
  });

  it('the same Idempotency-Key covers the rendered body on a retry; withResponse works', async () => {
    const { reatch, requests } = client([{ status: 503, body: {} }, { status: 201, body: EMAIL_CREATED, headers: { 'Reatch-Request-Id': 'req_r' } }]);
    const { response } = await reatch.emails.send({ ...BASE, react: element('Lena') }, { maxRetries: 1 }).withResponse();
    expect(response.requestId).toBe('req_r');
    expect(requests).toHaveLength(2);
    expect(requests[1]!.headers.get('idempotency-key')).toBe(requests[0]!.headers.get('idempotency-key'));
    expect(requests[1]!.json).toEqual(requests[0]!.json);
    expect(render).toHaveBeenCalledTimes(2); // rendered once per logical call, not per attempt
  });
});
