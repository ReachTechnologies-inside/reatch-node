// SPDX-License-Identifier: MIT
// Copyright (c) 2026 re@ch

import { modeFromKey, readEnv, resolveConfig, type ClientOptions, type Mode } from './config.ts';
import { HttpClient } from './http.ts';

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
  readonly #http: HttpClient;

  static {
    httpOfClient = (client) => client.#http;
  }

  constructor(apiKey?: string, options: ClientOptions = {}) {
    const config = resolveConfig(apiKey, options, readEnv());
    this.mode = modeFromKey(config.apiKey);
    this.#http = new HttpClient(config, options.fetch ? { fetch: options.fetch } : {});
  }
}

/**
 * The HTTP core of a client, for the SDK's own modules (resources, conformance harness, tests): it
 * keeps the client's public surface to its resources. Not exported from the package entry point.
 */
export function httpOf(client: Reatch): HttpClient {
  return httpOfClient(client);
}
