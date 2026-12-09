// SPDX-License-Identifier: MIT
// Copyright (c) 2026 re@ch
//
// Client configuration (docs/11 §2.1): explicit argument, then environment, then default. Only
// REATCH_API_KEY and REATCH_BASE_URL are read, when the client is created.

import { ConfigurationError } from './errors.ts';

/** The API origin; the SDK appends `/v1`. */
export const DEFAULT_BASE_URL = 'https://api.reatch.eu';
export const API_VERSION_PREFIX = '/v1';
export const DEFAULT_TIMEOUT_MS = 30_000;
export const DEFAULT_MAX_RETRIES = 2;

export interface ClientOptions {
  /**
   * The API origin, optionally with a path prefix (`https://proxy.internal/reatch`), without the
   * version: the SDK appends `/v1`. Default: REATCH_BASE_URL, then `https://api.reatch.eu`.
   */
  baseUrl?: string;
  /** Per-attempt timeout in milliseconds. Default 30 000. */
  timeout?: number;
  /** Retries after the first attempt; 0 disables retries. Default 2. */
  maxRetries?: number;
  /** A `fetch` implementation (proxies, tests). Default: the global `fetch`. */
  fetch?: typeof fetch;
}

export interface ResolvedConfig {
  apiKey: string | null;
  /** The API root: origin + optional prefix + `/v1`, without a trailing slash. */
  baseUrl: string;
  timeout: number;
  maxRetries: number;
}

export type Env = Readonly<Record<string, string | undefined>>;

export type Mode = 'live' | 'test';

/** Reads the two variables the SDK uses, where an environment exists (not in browsers or workers). */
export function readEnv(): Env {
  const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env;
  if (!env) return {};
  const read = (name: string) => {
    try {
      return env[name];
    } catch {
      return undefined; // a runtime that denies environment access (Deno without --allow-env)
    }
  };
  return { REATCH_API_KEY: read('REATCH_API_KEY'), REATCH_BASE_URL: read('REATCH_BASE_URL') };
}

function present(value: string | null | undefined): string | null {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
}

/** Origin + prefix (trailing slashes removed) + `/v1`, appended once. */
export function apiRoot(base: string, source: string): string {
  let url: URL;
  try {
    url = new URL(base);
  } catch {
    throw new ConfigurationError(`${source} must be an absolute http(s) URL such as ${DEFAULT_BASE_URL}, got ${JSON.stringify(base)}.`);
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    throw new ConfigurationError(`${source} must be an http(s) URL, got ${JSON.stringify(base)}.`);
  }
  if (url.search || url.hash || url.username || url.password) {
    throw new ConfigurationError(`${source} must not carry a query, a fragment or credentials, got ${JSON.stringify(base)}.`);
  }
  // The base URL is the origin (and prefix) without the version: /v1 is always appended, once.
  const path = url.pathname.replace(/\/+$/, '');
  return `${url.origin}${path}${API_VERSION_PREFIX}`;
}

/** `value`, or `fallback` when undefined; a non-number, NaN, ±Infinity or a value below `min` throws. */
export function checkedNumber(value: number | undefined, name: string, fallback: number, min: number): number {
  if (value === undefined) return fallback;
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min) {
    throw new ConfigurationError(`${name} must be a number of at least ${min}, got ${String(value)}.`);
  }
  return value;
}

/** Resolves the configuration: argument > environment > default. */
export function resolveConfig(apiKey: string | null | undefined, options: ClientOptions = {}, env: Env = readEnv()): ResolvedConfig {
  const fromOption = present(options.baseUrl);
  const fromEnv = present(env.REATCH_BASE_URL);
  const base = fromOption ?? fromEnv ?? DEFAULT_BASE_URL;
  return {
    apiKey: present(apiKey) ?? present(env.REATCH_API_KEY),
    baseUrl: apiRoot(base, fromOption ? 'The baseUrl option' : fromEnv ? 'REATCH_BASE_URL' : 'The base URL'),
    timeout: checkedNumber(options.timeout, 'timeout', DEFAULT_TIMEOUT_MS, 1),
    maxRetries: Math.floor(checkedNumber(options.maxRetries, 'maxRetries', DEFAULT_MAX_RETRIES, 0)),
  };
}

/** `live` for `rch_live_` keys, `test` for `rch_test_` keys, null otherwise. */
export function modeFromKey(apiKey: string | null | undefined): Mode | null {
  if (apiKey?.startsWith('rch_live_')) return 'live';
  if (apiKey?.startsWith('rch_test_')) return 'test';
  return null;
}
