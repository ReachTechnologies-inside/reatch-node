// SPDX-License-Identifier: MIT
// Copyright (c) 2026 re@ch
//
// @react-email/render is not installed in this repository (an optional peer dependency).
import { describe, expect, it } from 'vitest';
import { Reatch, ReactRenderError } from '../src/index.ts';
import { fakeFetch } from './helpers.ts';

describe('React Email without @react-email/render', () => {
  it('raises ReactRenderError with the install command, before any request', async () => {
    const fake = fakeFetch([]);
    const reatch = new Reatch('rch_test_key', { fetch: fake.fetch });
    const error = await reatch.emails.send({ from: 'a@acme.test', to: ['b@example.test'], subject: 'Hi', react: { name: 'x' } }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ReactRenderError);
    expect((error as Error).message).toContain('npm install @react-email/render');
    expect((error as Error).cause).toBeDefined();
    expect(fake.requests).toHaveLength(0);
  });

  it('a call without react never loads it', async () => {
    const fake = fakeFetch([{ status: 201, body: { object: 'email', id: 'e1' } }]);
    const reatch = new Reatch('rch_test_key', { fetch: fake.fetch });
    await expect(reatch.emails.send({ from: 'a@acme.test', to: ['b@example.test'], subject: 'Hi', text: 'x' })).resolves.toMatchObject({ id: 'e1' });
  });
});
