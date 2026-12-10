// SPDX-License-Identifier: MIT
// Copyright (c) 2026 re@ch
//
// The HTTP core: builds one API call from an OperationDef, sends it with a per-attempt timeout,
// retries it (retry.ts) with one Idempotency-Key per logical call, converts the request and the
// response (convert.ts) and maps error responses to typed errors (errors.ts). Nothing is sent
// anywhere but the configured API.

import { checkedNumber, type ResolvedConfig } from './config.ts';
import { fromWire, toWire } from './convert.ts';
import { ApiError, ConfigurationError, ConnectionError, ReatchError, TimeoutError, errorFromResponse } from './errors.ts';
import type { OperationDef } from './generated/operations.ts';
import { shapes } from './generated/shapes.ts';
import { shouldRetry } from './retry.ts';
import { VERSION } from './version.ts';

/** Options of one call; each overrides the client's value. */
export interface RequestOptions {
  /** Sent verbatim as `Idempotency-Key` on POSTs instead of a generated UUIDv4 (e.g. `invoice-1042`). */
  idempotencyKey?: string;
  /** Per-attempt timeout in milliseconds. */
  timeout?: number;
  /** Retries after the first attempt; 0 disables retries. */
  maxRetries?: number;
  /** Aborts the call (no retry follows); the call rejects with the signal's reason. */
  signal?: AbortSignal;
}

/** What the response said besides its body. */
export interface ResponseMeta {
  status: number;
  /** `Reatch-Request-Id`: quote it to support. */
  requestId: string | null;
  /** True when the API replayed the stored response of an earlier call with the same Idempotency-Key. */
  idempotentReplayed: boolean;
  /** All response headers, including the rate-limit and quota headers. */
  headers: Headers;
}

export interface WithResponse<T> {
  data: T;
  response: ResponseMeta;
}

/** The arguments of one operation, in SDK form; path parameters by wire name. */
export interface RequestArgs {
  path?: Record<string, string>;
  query?: object;
  body?: unknown;
  options?: RequestOptions;
}

/** A Promise of the result that can also give the response metadata: `await call.withResponse()`. */
export class APIPromise<T> extends Promise<T> {
  // then/catch/finally of derived promises build plain Promises, not APIPromises.
  static override get [Symbol.species]() {
    return Promise;
  }

  readonly #response: Promise<WithResponse<T>>;
  #data: Promise<T> | undefined;

  constructor(response: Promise<WithResponse<T>>) {
    super((resolve) => resolve(undefined as T)); // placeholder: then/catch/finally read #response
    this.#response = response;
  }

  /** The result together with the response metadata (`requestId`, `idempotentReplayed`, …). */
  withResponse(): Promise<WithResponse<T>> {
    return this.#response;
  }

  #result(): Promise<T> {
    this.#data ??= this.#response.then((r) => r.data);
    return this.#data;
  }

  override then<R1 = T, R2 = never>(
    onfulfilled?: ((value: T) => R1 | PromiseLike<R1>) | null,
    onrejected?: ((reason: unknown) => R2 | PromiseLike<R2>) | null,
  ): Promise<R1 | R2> {
    return this.#result().then(onfulfilled, onrejected);
  }

  override catch<R = never>(onrejected?: ((reason: unknown) => R | PromiseLike<R>) | null): Promise<T | R> {
    return this.#result().catch(onrejected);
  }

  override finally(onfinally?: (() => void) | null): Promise<T> {
    return this.#result().finally(onfinally);
  }
}

/** `<runtime>/<version>` of the JavaScript runtime. */
function runtime(): string {
  const g = globalThis as {
    Deno?: { version?: { deno?: string } };
    Bun?: { version?: string };
    process?: { versions?: { node?: string } };
  };
  if (g.Deno?.version?.deno) return `deno/${g.Deno.version.deno}`;
  if (g.Bun?.version) return `bun/${g.Bun.version}`;
  if (g.process?.versions?.node) return `node/${g.process.versions.node}`;
  return 'unknown/0';
}

/** `reatch-node/<sdk version> <runtime>/<runtime version>` (docs/11 §2.9). */
export function userAgent(): string {
  return `reatch-node/${VERSION} ${runtime()}`;
}

/** Waits `ms`, or rejects with the signal's reason when it aborts first. */
function abortableSleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(signal.reason);
    const onAbort = () => {
      clearTimeout(timer);
      reject(signal!.reason);
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

/**
 * Reads the whole body, or rejects when the signal aborts first (a timeout or the caller): a fetch
 * that does not tie its body stream to the request signal must not stall the call.
 */
function readBody(response: Response, signal: AbortSignal): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    const onAbort = () => {
      reject(signal.reason);
      response.body?.cancel(signal.reason).catch(() => undefined);
    };
    if (signal.aborted) return onAbort();
    signal.addEventListener('abort', onAbort, { once: true });
    response.arrayBuffer().then(
      (buffer) => {
        signal.removeEventListener('abort', onAbort);
        resolve(new Uint8Array(buffer));
      },
      (error: unknown) => {
        signal.removeEventListener('abort', onAbort);
        reject(error);
      },
    );
  });
}

function uuid(): string {
  return globalThis.crypto.randomUUID();
}

export interface HttpDeps {
  fetch?: typeof fetch;
  /** Waits between attempts; tests inject one that records the delay instead. */
  sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
  random?: () => number;
}

/** A query value as text: a `Date` as RFC 3339 in UTC; an object has no form encoding and throws. */
function queryText(label: string, name: string, value: unknown): string {
  if (value instanceof Date) return value.toISOString();
  if (typeof value === 'object' || typeof value === 'function' || typeof value === 'symbol') {
    throw new TypeError(`${label}: the query parameter ${name} must be a string, number or boolean (or a list of them).`);
  }
  return String(value);
}

/** `label` names the call in errors; `isDeep` says which object values go in bracket form `name[key]=value`. */
function encodeQuery(label: string, isDeep: (name: string, value: unknown) => boolean, query: Record<string, unknown>): string {
  const parts: string[] = [];
  const add = (name: string, value: unknown) => {
    if (value === undefined || value === null) return;
    parts.push(`${encodeURIComponent(name)}=${encodeURIComponent(queryText(label, name, value))}`);
  };
  for (const [name, value] of Object.entries(query)) {
    if (typeof value === 'object' && value !== null && isDeep(name, value)) {
      for (const [key, inner] of Object.entries(value)) {
        if (inner !== undefined && inner !== null) parts.push(`${encodeURIComponent(name)}[${encodeURIComponent(key)}]=${encodeURIComponent(queryText(label, `${name}[${key}]`, inner))}`);
      }
    } else if (Array.isArray(value)) {
      for (const item of value) add(name, item);
    } else {
      add(name, value);
    }
  }
  return parts.length > 0 ? `?${parts.join('&')}` : '';
}

/** A plain object (not an array, a Date or a class instance): the one kind of query value sent in bracket form by `request()`. */
function isPlainObject(_name: string, value: unknown): boolean {
  const proto = Object.getPrototypeOf(value) as unknown;
  return proto === Object.prototype || proto === null;
}

/** Failure of one attempt before a response was read in full. */
type AttemptFailure = ConnectionError | TimeoutError;

export class HttpClient {
  readonly config: ResolvedConfig;
  readonly #fetch: typeof fetch | undefined;
  readonly #sleep: (ms: number, signal?: AbortSignal) => Promise<void>;
  readonly #random: () => number;

  constructor(config: ResolvedConfig, deps: HttpDeps = {}) {
    this.config = config;
    this.#fetch = deps.fetch;
    this.#sleep = deps.sleep ?? abortableSleep;
    this.#random = deps.random ?? Math.random;
  }

  /** Calls one operation. The result is converted to SDK form with the operation's response shape. */
  request<T>(op: OperationDef, args: RequestArgs = {}): APIPromise<T> {
    return new APIPromise<T>(this.requestWithResponse<T>(op, args));
  }

  async requestWithResponse<T>(op: OperationDef, args: RequestArgs = {}): Promise<WithResponse<T>> {
    this.#apiKey();
    const url = this.#url(op, args);
    const headers: Record<string, string> = {
      // A file download may be CSV or JSON; errors are JSON either way.
      Accept: op.responseType === 'binary' ? '*/*' : 'application/json',
    };
    let body: string | undefined;
    if (op.requestShape !== null && args.body !== undefined) {
      body = JSON.stringify(toWire(args.body, shapes[op.requestShape]));
    }
    return this.#send(op.method, url, headers, body, op.idempotent, args.options ?? {}, (response, bytes) => this.#parse<T>(op, response, bytes));
  }

  /**
   * Calls any path with a wire-form request and returns the wire-form answer: no name or date
   * conversion either way. The same key check, retries, Idempotency-Key (on every POST), timeouts,
   * errors and User-Agent as an operation. The result kind comes from the response.
   */
  rawRequest<T>(method: string, path: string, params: { query?: Record<string, unknown>; body?: unknown } = {}, options: RequestOptions = {}): APIPromise<T> {
    return new APIPromise<T>(this.#rawWithResponse<T>(method, path, params, options));
  }

  async #rawWithResponse<T>(method: string, path: string, params: { query?: Record<string, unknown>; body?: unknown }, options: RequestOptions): Promise<WithResponse<T>> {
    this.#apiKey();
    if (!path.startsWith('/')) throw new TypeError(`request: the path must start with "/" (got ${JSON.stringify(path)}).`);
    if (params.body !== undefined && (method === 'GET' || method === 'DELETE')) throw new TypeError(`request: a ${method} request cannot have a body.`);
    const url = `${this.config.baseUrl}${path}${params.query === undefined ? '' : encodeQuery('request', isPlainObject, params.query)}`;
    const body = params.body === undefined ? undefined : JSON.stringify(params.body);
    return this.#send(method, url, { Accept: 'application/json, */*;q=0.1' }, body, method === 'POST', options, (response, bytes) => this.#parseRaw<T>(response, bytes));
  }

  /** The API key, or the ConfigurationError that comes before anything else (before the URL is built). */
  #apiKey(): string {
    const { apiKey } = this.config;
    if (apiKey === null) {
      throw new ConfigurationError('No API key: pass one to new Reatch(apiKey) or set the REATCH_API_KEY environment variable.');
    }
    return apiKey;
  }

  /** The steps every call shares: key, limits, headers, attempts with retries, error mapping. */
  async #send<T>(
    method: string,
    url: string,
    extraHeaders: Record<string, string>,
    body: string | undefined,
    idempotent: boolean,
    options: RequestOptions,
    parse: (response: Response, bytes: Uint8Array) => T,
  ): Promise<WithResponse<T>> {
    const apiKey = this.#apiKey();
    // The same rule as the client options: NaN retries would never stop, a NaN timeout would fire at once.
    const maxRetries = Math.floor(checkedNumber(options.maxRetries, 'maxRetries', this.config.maxRetries, 0));
    // setTimeout fires at once above 2^31 − 1 ms; cap there (about 24.8 days).
    const timeout = Math.min(checkedNumber(options.timeout, 'timeout', this.config.timeout, 1), 2_147_483_647);
    const headers: Record<string, string> = { Authorization: `Bearer ${apiKey}`, 'User-Agent': userAgent(), ...extraHeaders };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (idempotent) headers['Idempotency-Key'] = options.idempotencyKey ?? uuid();

    const signal = options.signal;
    for (let attempt = 0; ; attempt += 1) {
      if (signal?.aborted) throw signal.reason;
      let failure: ReatchError;
      const outcome = await this.#attempt(url, { method, headers, body }, timeout, signal);
      if (outcome instanceof ReatchError) {
        failure = outcome;
      } else if (outcome.response.ok) {
        return { data: parse(outcome.response, outcome.bytes), response: meta(outcome.response) };
      } else {
        failure = errorFromResponse(outcome.response.status, outcome.response.headers, new TextDecoder().decode(outcome.bytes));
      }
      if (attempt >= maxRetries) throw failure;
      const decision = shouldRetry(failure, attempt, { random: this.#random });
      if (!decision.retry) throw failure;
      await this.#sleep(decision.delayMs, signal);
    }
  }

  #url(op: OperationDef, args: RequestArgs): string {
    const path = op.path.replace(/\{([^}]+)\}/g, (_, name: string) => {
      const value = args.path?.[name];
      // '.' and '..' are dot segments a URL parser would resolve to another path.
      if (typeof value !== 'string' || value === '' || value === '.' || value === '..') {
        throw new TypeError(`${op.sdkMethod ?? op.operationId}: the path parameter ${name} must be a non-empty string other than "." and "..".`);
      }
      return encodeURIComponent(value);
    });
    let query = '';
    if (args.query !== undefined && op.queryShape !== null) {
      query = encodeQuery(op.sdkMethod ?? op.operationId, (name) => op.query[name] === 'deepObject', toWire(args.query, shapes[op.queryShape]) as Record<string, unknown>);
    }
    return `${this.config.baseUrl}${path}${query}`;
  }

  /** One attempt: the response with its body read in full, or the failure that ended it. */
  async #attempt(
    url: string,
    init: { method: string; headers: Record<string, string>; body: string | undefined },
    timeout: number,
    signal: AbortSignal | undefined,
  ): Promise<{ response: Response; bytes: Uint8Array } | AttemptFailure> {
    const controller = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort(new TimeoutError(timeout));
    }, timeout);
    const onAbort = () => controller.abort(signal!.reason);
    signal?.addEventListener('abort', onAbort, { once: true });
    try {
      const fetchImpl = this.#fetch ?? globalThis.fetch;
      const response = await fetchImpl(url, { ...init, signal: controller.signal });
      const bytes = await readBody(response, controller.signal);
      return { response, bytes };
    } catch (cause) {
      if (signal?.aborted) throw signal.reason;
      if (timedOut) return new TimeoutError(timeout);
      return new ConnectionError({ cause });
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
    }
  }

  /** `request()` result: JSON as sent, `null` for no body, else the bytes. */
  #parseRaw<T>(response: Response, bytes: Uint8Array): T {
    if (bytes.length === 0) return null as T;
    if (!isJson(response.headers.get('content-type'))) return bytes as T;
    return this.#json(response, bytes) as T;
  }

  #json(response: Response, bytes: Uint8Array): unknown {
    try {
      return JSON.parse(new TextDecoder().decode(bytes));
    } catch {
      throw new ApiError(`The API answered ${response.status} with a body that is not JSON.`, {
        status: response.status,
        code: 'invalid_response',
        requestId: response.headers.get('reatch-request-id'),
        headers: response.headers,
      });
    }
  }

  #parse<T>(op: OperationDef, response: Response, bytes: Uint8Array): T {
    if (op.responseType === 'binary') return bytes as T;
    if (op.responseType === 'none' || bytes.length === 0) return undefined as T;
    const body = this.#json(response, bytes);
    return fromWire(body, op.responseShape === null ? undefined : shapes[op.responseShape]) as T;
  }
}

/** `application/json` or any `+json` media type; parameters after `;` are ignored. */
function isJson(contentType: string | null): boolean {
  const type = (contentType ?? '').split(';')[0]!.trim().toLowerCase();
  return type === 'application/json' || type.endsWith('+json');
}

function meta(response: Response): ResponseMeta {
  return {
    status: response.status,
    requestId: response.headers.get('reatch-request-id'),
    idempotentReplayed: response.headers.get('idempotent-replayed')?.trim().toLowerCase() === 'true',
    headers: response.headers,
  };
}
