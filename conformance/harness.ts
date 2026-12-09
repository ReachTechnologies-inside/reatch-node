// SPDX-License-Identifier: MIT
// Copyright (c) 2026 re@ch
//
// Conformance harness (reatch-sdk-conformance README, "Harness contract"): reads one scenario on
// stdin, performs its call through the SDK's public API only, and prints one JSON outcome line.
//
//   node --experimental-strip-types conformance/harness.ts      (also: bun …, deno run -A …)
//
// Scenario params are in wire form. The harness converts them to the SDK's form (camelCase names,
// map keys untouched, `datePaths` as Date) and converts the result back to wire form with the pinned
// API document (openapi/openapi.json): a property the document declares goes back to its wire name;
// anything else, such as a field of a newer API release, is reported exactly as the SDK returned it.
// This conversion is the harness's own, independent of the SDK's, so a naming bug in the SDK shows.

import { readFileSync } from 'node:fs';
import process from 'node:process';
import { Reatch, type ClientOptions, type RequestOptions } from '../src/index.ts';

type Json = null | boolean | number | string | Json[] | { [key: string]: Json };
type Schema = Record<string, unknown>;
type Obj = Record<string, unknown>;

interface Scenario {
  config: { apiKey: 'arg' | 'env' | 'none'; baseUrl: { via: 'option' | 'env' | 'default'; value?: string }; maxRetries?: number; timeoutMs?: number };
  call: {
    method: string;
    params?: Obj;
    options?: { idempotencyKey?: string; timeoutMs?: number; maxRetries?: number };
    iterate?: { maxItems: number };
    mapPaths?: string[];
    datePaths?: string[];
  };
}

const ARG_API_KEY = 'rch_test_conformance_argument';
const DEFAULT_ORIGIN = 'https://api.reatch.eu';
const doc = JSON.parse(readFileSync(new URL('../openapi/openapi.json', import.meta.url), 'utf8')) as {
  paths: Record<string, Record<string, Schema>>;
  components: { schemas: Record<string, Schema> };
};

// ---------------------------------------------------------------------------------------------
// Paths (`emails.*.tags`: `*` matches any array index or object key)
// ---------------------------------------------------------------------------------------------

function matches(patterns: readonly string[] | undefined, path: readonly string[]): boolean {
  return (patterns ?? []).some((pattern) => {
    const parts = pattern.split('.');
    return parts.length === path.length && parts.every((part, i) => part === '*' || part === path[i]);
  });
}

const isObject = (value: unknown): value is Obj => typeof value === 'object' && value !== null && !Array.isArray(value);
const camelCase = (name: string) => name.replace(/_([a-z0-9])/g, (_, c: string) => c.toUpperCase());

// ---------------------------------------------------------------------------------------------
// Params: wire form → SDK form
// ---------------------------------------------------------------------------------------------

function toSdk(value: unknown, path: string[], call: Scenario['call']): unknown {
  if (matches(call.datePaths, path) && typeof value === 'string') return new Date(value);
  if (matches(call.mapPaths, path)) return value;
  if (Array.isArray(value)) return value.map((item, i) => toSdk(item, [...path, String(i)], call));
  if (!isObject(value)) return value;
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [camelCase(key), toSdk(item, [...path, key], call)]));
}

// ---------------------------------------------------------------------------------------------
// Results: SDK form → wire form, guided by the document. A schema is handled as a union: a list of
// the schemas a value may follow (oneOf/anyOf/allOf members are flattened into it).
// ---------------------------------------------------------------------------------------------

function resolve(schema: unknown): Schema[] {
  if (!isObject(schema)) return [];
  if (typeof schema.$ref === 'string') return resolve(doc.components.schemas[schema.$ref.split('/').pop()!]);
  const members = ['allOf', 'anyOf', 'oneOf'].flatMap((key) => (Array.isArray(schema[key]) ? (schema[key] as unknown[]).flatMap(resolve) : []));
  return [schema, ...members];
}

function propertiesOf(union: Schema[]): Map<string, Schema[]> {
  const props = new Map<string, Schema[]>();
  for (const schema of union) {
    for (const [name, sub] of Object.entries((schema.properties ?? {}) as Obj)) props.set(name, [...(props.get(name) ?? []), ...resolve(sub)]);
  }
  return props;
}

const isMap = (union: Schema[]) => !union.some((s) => s.properties) && union.some((s) => s.additionalProperties !== undefined && s.additionalProperties !== false);
const itemsOf = (union: Schema[]) => union.flatMap((s) => resolve(s.items));

/** A value as received: dates as RFC 3339, bytes as UTF-8 text, nothing renamed. */
function plain(value: unknown): Json {
  if (value instanceof Date) return value.toISOString();
  if (value instanceof Uint8Array) return new TextDecoder().decode(value);
  if (Array.isArray(value)) return value.map(plain);
  if (isObject(value)) {
    return Object.fromEntries(Object.entries(value).filter(([, item]) => typeof item !== 'function').map(([key, item]) => [key, plain(item)]));
  }
  return value as Json;
}

function toWire(value: unknown, union: Schema[], path: string[], mapPaths: readonly string[] | undefined): Json {
  if (matches(mapPaths, path) || isMap(union) || value instanceof Date || value instanceof Uint8Array) return plain(value);
  if (Array.isArray(value)) {
    const items = itemsOf(union);
    return value.map((item, i) => toWire(item, items, [...path, String(i)], mapPaths));
  }
  if (!isObject(value)) return plain(value);
  const props = propertiesOf(union);
  const out: { [key: string]: Json } = {};
  for (const [key, item] of Object.entries(value)) {
    if (typeof item === 'function') continue; // Page.nextPage
    const wire = props.has(key) ? key : [...props.keys()].find((name) => camelCase(name) === key);
    out[wire ?? key] = wire === undefined ? plain(item) : toWire(item, props.get(wire)!, [...path, wire], mapPaths);
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// The call
// ---------------------------------------------------------------------------------------------

function operationOf(sdkMethod: string): { path: string; op: Schema } {
  for (const [path, item] of Object.entries(doc.paths)) {
    for (const op of Object.values(item)) if (isObject(op) && op['x-reatch-sdk-method'] === sdkMethod) return { path, op };
  }
  throw new Error(`no operation has x-reatch-sdk-method ${sdkMethod}`);
}

function responseSchema(op: Schema): Schema[] {
  const responses = Object.entries((op.responses ?? {}) as Record<string, Obj>).filter(([status]) => /^2\d\d$/.test(status));
  return responses.flatMap(([, response]) => resolve((response.content as Record<string, Obj> | undefined)?.['application/json']?.schema));
}

function client(scenario: Scenario, mockUrl: string): Reatch {
  const { config } = scenario;
  const options: ClientOptions = {};
  if (config.baseUrl.via === 'option') options.baseUrl = config.baseUrl.value;
  if (config.maxRetries !== undefined) options.maxRetries = config.maxRetries;
  if (config.timeoutMs !== undefined) options.timeout = config.timeoutMs;
  if (config.baseUrl.via === 'default') {
    // Requests to the default API go to the mock instead, path kept; no other URL is rewritten.
    options.fetch = (input, init) => {
      const url = String(input instanceof Request ? input.url : input);
      return fetch(url.startsWith(`${DEFAULT_ORIGIN}/`) ? `${mockUrl}${url.slice(DEFAULT_ORIGIN.length)}` : url, init);
    };
  }
  return new Reatch(config.apiKey === 'arg' ? ARG_API_KEY : undefined, options);
}

function sdkMethod(reatch: Reatch, name: string): (...args: unknown[]) => unknown {
  const names = name.split('.');
  const target = names.slice(0, -1).reduce<unknown>((resource, part) => (resource as Obj)[part], reatch) as Obj;
  const method = target?.[names.at(-1)!];
  if (typeof method !== 'function') throw new Error(`the SDK has no method ${name}`);
  return (...args) => (method as (...a: unknown[]) => unknown).apply(target, args);
}

interface Promised {
  withResponse(): Promise<{ data: unknown; response: { status: number; requestId: string | null; idempotentReplayed: boolean } }>;
}

async function perform(scenario: Scenario, mockUrl: string): Promise<Obj> {
  const { call } = scenario;
  const reatch = client(scenario, mockUrl);
  const method = sdkMethod(reatch, call.method);
  const params = call.params ?? {};

  if (call.method === 'webhooks.verify') {
    const { payload, payloadForm, headers, headersForm, secret, now } = params as {
      payload: string;
      payloadForm: 'string' | 'bytes';
      headers: Record<string, string>;
      headersForm: 'object' | 'headers';
      secret: string;
      now: number;
    };
    Date.now = () => now * 1000; // the verifier's clock (the SDK reads time through Date.now)
    const event = method({
      payload: payloadForm === 'bytes' ? new TextEncoder().encode(payload) : payload,
      headers: headersForm === 'headers' ? new Headers(headers) : { ...headers },
      secret,
    });
    return { ok: true, value: toWire(event, resolve(doc.components.schemas.WebhookEvent), [], call.mapPaths) };
  }

  const { path, op } = operationOf(call.method);
  const pathNames = [...path.matchAll(/\{([^}]+)\}/g)].map((m) => m[1]!);
  const rest = Object.fromEntries(Object.entries(params).filter(([key]) => !pathNames.includes(key)));
  const takesObject = op.requestBody !== undefined || ((op.parameters ?? []) as Obj[]).some((p) => p.in === 'query');
  const args: unknown[] = pathNames.map((name) => params[name]);
  if (takesObject) args.push(toSdk(rest, [], call));
  if (call.options) {
    const options: RequestOptions = {};
    if (call.options.idempotencyKey !== undefined) options.idempotencyKey = call.options.idempotencyKey;
    if (call.options.timeoutMs !== undefined) options.timeout = call.options.timeoutMs;
    if (call.options.maxRetries !== undefined) options.maxRetries = call.options.maxRetries;
    args.push(options);
  }
  const result = method(...args);
  const schema = responseSchema(op);

  if (call.iterate) {
    const items: unknown[] = [];
    for await (const item of result as AsyncIterable<unknown>) {
      items.push(item);
      if (items.length >= call.iterate.maxItems) break;
    }
    const itemSchema = itemsOf(propertiesOf(schema).get('data') ?? []);
    return { ok: true, value: items.map((item, i) => toWire(item, itemSchema, [String(i)], call.mapPaths)) };
  }

  const { data, response } = await (result as Promised).withResponse();
  return {
    ok: true,
    value: toWire(data, schema, [], call.mapPaths),
    meta: { status: response.status, request_id: response.requestId, idempotent_replayed: response.idempotentReplayed },
  };
}

function errorOutcome(err: unknown): Obj {
  const e = (isObject(err) || err instanceof Error ? err : { message: String(err) }) as Obj & { constructor?: { name?: string } };
  const field = (name: string) => (e[name] === undefined ? null : plain(e[name]));
  const error: Obj = {
    class: typeof e.name === 'string' ? e.name : (e.constructor?.name ?? 'Error'),
    status: field('status'),
    type: field('type'),
    code: field('code'),
    message: field('message'),
    param: field('param'),
    details: field('details'),
    request_id: field('requestId'),
    retry_after: field('retryAfter'),
  };
  if (error.class === 'SendRateRestrictedError') Object.assign(error, { tier: field('tier'), window: field('window'), limit: field('limit') });
  if (error.class === 'QuotaExceededError') error.period = field('period');
  return { ok: false, error };
}

let input = '';
for await (const chunk of process.stdin) input += String(chunk);
const { scenario, mockUrl } = JSON.parse(input) as { scenario: Scenario; mockUrl: string };
let outcome: Obj;
try {
  outcome = await perform(scenario, mockUrl);
} catch (err) {
  outcome = errorOutcome(err);
}
process.stdout.write(`${JSON.stringify(outcome)}\n`);
