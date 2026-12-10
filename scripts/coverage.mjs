#!/usr/bin/env node
// SPDX-License-Identifier: MIT
// Copyright (c) 2026 re@ch
//
// SDK method coverage against the pinned API document (openapi/openapi.json):
//   - every operation with `x-reatch-phase` ≤ 1 and an `x-reatch-sdk-method` has that method on a
//     Reatch instance;
//   - every public method of a Reatch instance (its resources, at any depth) is such an operation's
//     method, or one of the local methods below.
// Exits 1 on any gap. Loads the SDK from src/ (Node type stripping: Node 22.18+, or 22.6+ with
// --experimental-strip-types).
//
//   node scripts/coverage.mjs

import { readFileSync } from 'node:fs';
import { Reatch } from '../src/index.ts';

/** Public methods that call no API operation. */
const LOCAL_METHODS = new Map([
  ['webhooks.verify', 'verifies a webhook signature locally'],
  ['request', 'calls any path with a wire-form request'],
]);

const doc = JSON.parse(readFileSync(new URL('../openapi/openapi.json', import.meta.url), 'utf8'));

/** SDK method → { operationId, phase }, for every operation that names one. */
const documented = new Map();
for (const item of Object.values(doc.paths)) {
  for (const op of Object.values(item)) {
    const method = op?.['x-reatch-sdk-method'];
    if (typeof method === 'string') documented.set(method, { operationId: op.operationId, phase: op['x-reatch-phase'] ?? null });
  }
}

const isResource = (value) => typeof value === 'object' && value !== null && Object.getPrototypeOf(value) !== Object.prototype && !Array.isArray(value);

/** The public methods of an object (own prototype chain, up to Object.prototype), dotted under `prefix`. */
function methodsOf(target, prefix, out) {
  for (let proto = Object.getPrototypeOf(target); proto && proto !== Object.prototype; proto = Object.getPrototypeOf(proto)) {
    for (const name of Object.getOwnPropertyNames(proto)) {
      if (name === 'constructor' || name.startsWith('_')) continue;
      if (typeof Object.getOwnPropertyDescriptor(proto, name)?.value === 'function') out.add(`${prefix}${name}`);
    }
  }
  for (const [name, value] of Object.entries(target)) {
    if (isResource(value)) methodsOf(value, `${prefix}${name}.`, out);
  }
  return out;
}

const methods = methodsOf(new Reatch('rch_test_coverage'), '', new Set());

const missing = [...documented]
  .filter(([method, { phase }]) => phase !== null && phase <= 1 && !methods.has(method))
  .map(([method, { operationId }]) => `${method} (${operationId})`);
const unmapped = [];
for (const method of methods) {
  if (LOCAL_METHODS.has(method)) continue;
  const op = documented.get(method);
  if (op === undefined) unmapped.push(`${method}: no operation has this x-reatch-sdk-method`);
  else if (op.phase === null || op.phase > 1) unmapped.push(`${method}: ${op.operationId} is phase ${op.phase}, not shipped`);
}

const covered = [...documented].filter(([method, { phase }]) => phase !== null && phase <= 1 && methods.has(method)).length;
console.log(`${covered} operations covered; ${methods.size} public methods (${LOCAL_METHODS.size} local).`);
for (const line of missing) console.log(`MISSING  ${line}`);
for (const line of unmapped) console.log(`UNMAPPED ${line}`);
const excluded = Object.values(doc.paths)
  .flatMap((item) => Object.values(item))
  .filter((op) => op?.operationId && op['x-reatch-sdk-method'] === null)
  .map((op) => `${op.operationId} (${op['x-reatch-sdk-exclusion'] ?? 'no reason given'})`);
if (excluded.length > 0) console.log(`excluded by the document: ${excluded.join(', ')}`);
process.exit(missing.length + unmapped.length > 0 ? 1 : 0);
