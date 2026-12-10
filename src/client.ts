// SPDX-License-Identifier: MIT
// Copyright (c) 2026 re@ch

import { modeFromKey, readEnv, resolveConfig, type ClientOptions, type Mode } from './config.ts';
import { HttpClient, type APIPromise, type RequestOptions } from './http.ts';
import { ApiKeys } from './resources/api-keys.ts';
import { Batch } from './resources/batch.ts';
import { Domains } from './resources/domains.ts';
import { Emails } from './resources/emails.ts';
import { Privacy } from './resources/privacy.ts';
import { Suppressions } from './resources/suppressions.ts';
import { Usage } from './resources/usage.ts';
import { Webhooks } from './resources/webhooks.ts';

let httpOfClient: (client: Reatch) => HttpClient;

/**
 * The re@ch API client.
 *
 * ```ts
 * const reatch = new Reatch(process.env.REATCH_API_KEY); // or new Reatch() to read REATCH_API_KEY
 * ```
 *
 * The key and base URL come from the arguments, else from REATCH_API_KEY and REATCH_BASE_URL (read
 * here, when the client is created), else the default base URL. A missing key is reported at the
 * first call, as a ConfigurationError, before anything is sent.
 */
export class Reatch {
  /** `live` or `test` from the key prefix (`rch_live_`, `rch_test_`); null without a recognised key. */
  readonly mode: Mode | null;
  readonly emails: Emails;
  readonly batch: Batch;
  readonly domains: Domains;
  readonly apiKeys: ApiKeys;
  readonly webhooks: Webhooks;
  readonly suppressions: Suppressions;
  readonly privacy: Privacy;
  readonly usage: Usage;
  readonly #http: HttpClient;

  static {
    httpOfClient = (client) => client.#http;
  }

  constructor(apiKey?: string, options: ClientOptions = {}) {
    const config = resolveConfig(apiKey, options, readEnv());
    this.mode = modeFromKey(config.apiKey);
    const http = new HttpClient(config, options.fetch ? { fetch: options.fetch } : {});
    this.#http = http;
    this.emails = new Emails(http);
    this.batch = new Batch(http);
    this.domains = new Domains(http);
    this.apiKeys = new ApiKeys(http);
    this.webhooks = new Webhooks(http);
    this.suppressions = new Suppressions(http);
    this.privacy = new Privacy(http);
    this.usage = new Usage(http);
  }

  /**
   * Calls any API operation with a wire-form request (snake_case names, dates as strings) and gives
   * the wire-form answer untouched: no conversion either way. `path` starts with `/` and sits below
   * the base URL (`/emails/em_1`); encode path segments yourself. `query` arrays are repeated,
   * plain objects are sent as `name[key]=value`. The answer is the parsed JSON, `null` for an empty
   * body, or a `Uint8Array` for a body that is not JSON. Retries, an automatic Idempotency-Key on
   * POST, timeouts and typed errors are the same as for the resource methods.
   */
  request<T = unknown>(
    method: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE',
    path: string,
    params: { query?: Record<string, unknown>; body?: unknown } = {},
    options: RequestOptions = {},
  ): APIPromise<T> {
    return this.#http.rawRequest<T>(method, path, params, options);
  }
}

/**
 * The HTTP core of a client, for the SDK's own modules (resources, conformance harness, tests): it
 * keeps the client's public surface to its resources. Not exported from the package entry point.
 */
export function httpOf(client: Reatch): HttpClient {
  return httpOfClient(client);
}
