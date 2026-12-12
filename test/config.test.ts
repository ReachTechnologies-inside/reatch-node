// SPDX-License-Identifier: MIT
// Copyright (c) 2026 re@ch
import { afterEach, describe, expect, it } from 'vitest';
import { ConfigurationError, ReatchError } from '../src/errors.ts';
import { DEFAULT_BASE_URL, modeFromKey, resolveConfig } from '../src/config.ts';
import { Reatch, httpOf } from '../src/client.ts';
import { operations } from '../src/generated/operations.ts';
import { fakeFetch } from './helpers.ts';

const LIST = { object: 'list', has_more: false, next_cursor: null, prev_cursor: null, data: [] };

describe('resolveConfig', () => {
  it('uses argument > environment > default for the key and the base URL', () => {
    const env = { REATCH_API_KEY: 'rch_test_env', REATCH_BASE_URL: 'https://env.example' };
    expect(resolveConfig('rch_test_arg', { baseUrl: 'https://arg.example' }, env)).toMatchObject({
      apiKey: 'rch_test_arg',
      baseUrl: 'https://arg.example/v1',
    });
    expect(resolveConfig(undefined, {}, env)).toMatchObject({ apiKey: 'rch_test_env', baseUrl: 'https://env.example/v1' });
    expect(resolveConfig(undefined, {}, {})).toMatchObject({ apiKey: null, baseUrl: 'https://api.reatch.eu/v1' });
    expect(DEFAULT_BASE_URL).toBe('https://api.reatch.eu');
  });

  it('defaults to a 30 s timeout per attempt and 2 retries; options override them', () => {
    expect(resolveConfig('k', {}, {})).toMatchObject({ timeout: 30_000, maxRetries: 2 });
    expect(resolveConfig('k', { timeout: 500, maxRetries: 0 }, {})).toMatchObject({ timeout: 500, maxRetries: 0 });
  });

  it('treats empty values as unset', () => {
    expect(resolveConfig('', { baseUrl: '' }, { REATCH_API_KEY: '', REATCH_BASE_URL: '' })).toMatchObject({
      apiKey: null,
      baseUrl: 'https://api.reatch.eu/v1',
    });
  });

  it.each([
    ['https://api.reatch.eu', 'https://api.reatch.eu/v1'],
    ['https://api.reatch.eu/', 'https://api.reatch.eu/v1'],
    ['https://api.reatch.eu//', 'https://api.reatch.eu/v1'],
    // Review Focus 3: a path prefix, with and without a trailing slash, keeps its last segment.
    ['https://proxy.internal/reatch/', 'https://proxy.internal/reatch/v1'],
    ['https://proxy.internal/reatch', 'https://proxy.internal/reatch/v1'],
    ['https://proxy.internal/a/b/', 'https://proxy.internal/a/b/v1'],
    ['http://127.0.0.1:4010', 'http://127.0.0.1:4010/v1'],
    // The base URL is the origin without the version: /v1 is always appended, also after a /v1 prefix.
    ['https://x.example/v1', 'https://x.example/v1/v1'],
    ['https://proxy.internal/reatch/v1/', 'https://proxy.internal/reatch/v1/v1'],
  ])('base URL %s → %s', (given, root) => {
    expect(resolveConfig('k', { baseUrl: given }, {}).baseUrl).toBe(root);
    expect(resolveConfig('k', {}, { REATCH_BASE_URL: given }).baseUrl).toBe(root);
  });

  it('rejects a base URL that is not an http(s) URL', () => {
    expect(() => resolveConfig('k', { baseUrl: 'api.reatch.eu' }, {})).toThrow(ConfigurationError);
    expect(() => resolveConfig('k', { baseUrl: 'ftp://api.reatch.eu' }, {})).toThrow(/REATCH_BASE_URL|baseUrl/);
    expect(() => resolveConfig('k', { baseUrl: 'https://api.reatch.eu/?x=1' }, {})).toThrow(ConfigurationError);
  });

  it('reads no other environment variable', () => {
    const env = { OTHER_API_KEY: 'other_x', REATCH_KEY: 'rch_live_x', API_KEY: 'x', REATCH_TIMEOUT: '1' };
    expect(resolveConfig(undefined, {}, env)).toMatchObject({ apiKey: null, timeout: 30_000 });
  });
});

describe('mode', () => {
  it('comes from the key prefix', () => {
    expect(modeFromKey('rch_live_abc')).toBe('live');
    expect(modeFromKey('rch_test_abc')).toBe('test');
    expect(modeFromKey('sk_abc')).toBeNull();
    expect(modeFromKey(null)).toBeNull();
    expect(new Reatch('rch_live_abc').mode).toBe('live');
    expect(new Reatch('rch_test_abc').mode).toBe('test');
  });
});

describe('Reatch configuration', () => {
  const saved = { key: process.env.REATCH_API_KEY, base: process.env.REATCH_BASE_URL };
  afterEach(() => {
    for (const [name, value] of [['REATCH_API_KEY', saved.key], ['REATCH_BASE_URL', saved.base]] as const) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  });

  it('reads the environment when the client is created, not when the module is imported', async () => {
    process.env.REATCH_API_KEY = 'rch_test_set_after_import';
    process.env.REATCH_BASE_URL = 'https://proxy.internal/reatch/';
    const { fetch, requests } = fakeFetch([{ status: 200, body: LIST }]);
    const reatch = new Reatch(undefined, { fetch });
    expect(reatch.mode).toBe('test');
    process.env.REATCH_API_KEY = 'rch_live_changed_later';
    process.env.REATCH_BASE_URL = 'https://elsewhere.example';
    await httpOf(reatch).request(operations.listDomains, {});
    expect(requests[0]!.url).toBe('https://proxy.internal/reatch/v1/domains');
    expect(requests[0]!.headers.get('authorization')).toBe('Bearer rch_test_set_after_import');
  });

  it('exposes no method besides request() and its resources', () => {
    const own = Object.getOwnPropertyNames(Reatch.prototype).filter((name) => name !== 'constructor');
    expect(own).toEqual(['request']);
  });

  it('the key argument wins over REATCH_API_KEY', async () => {
    process.env.REATCH_API_KEY = 'rch_test_environment';
    const { fetch, requests } = fakeFetch([{ status: 200, body: LIST }]);
    await httpOf(new Reatch('rch_test_argument', { fetch })).request(operations.listDomains, {});
    expect(requests[0]!.headers.get('authorization')).toBe('Bearer rch_test_argument');
  });

  it('a missing key fails at the first call with a ConfigurationError naming REATCH_API_KEY, and sends nothing', async () => {
    delete process.env.REATCH_API_KEY;
    const { fetch, requests } = fakeFetch([]);
    const reatch = new Reatch(undefined, { fetch }); // creating the client does not throw
    expect(reatch.mode).toBeNull();
    const call = httpOf(reatch).request(operations.listDomains, {});
    await expect(call).rejects.toBeInstanceOf(ConfigurationError);
    await expect(call).rejects.toBeInstanceOf(ReatchError);
    await expect(call).rejects.toThrow(/REATCH_API_KEY/);
    expect(requests).toHaveLength(0);
  });

  it('every request below a prefix carries /v1 once', async () => {
    const { fetch, requests } = fakeFetch([{ status: 200, body: LIST }]);
    await httpOf(new Reatch('k', { fetch, baseUrl: 'https://proxy.internal/reatch/' })).request(operations.getEmail, {
      path: { id: 'abc' },
    });
    expect(requests[0]!.path).toBe('/reatch/v1/emails/abc');
  });
});
