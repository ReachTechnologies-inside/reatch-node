// SPDX-License-Identifier: MIT
// Copyright (c) 2026 re@ch
//
// Schema-driven conversion between the SDK's form (camelCase, `Date`) and the wire form
// (snake_case, RFC 3339 strings). Only properties the document declares are renamed; the contents
// of a map are never touched, at any depth; unknown properties keep their name and value, so a
// field of a newer API release (possibly a map) is never mangled.

import type { Shape } from './generated/shapes.ts';
import type { DateTimeString } from './generated/types.ts';

/** `reply_to` → `replyTo`. */
export function camelCase(wireName: string): string {
  return wireName.replace(/_([a-z0-9])/g, (_, c: string) => c.toUpperCase());
}

type ObjectShape = Extract<Shape, { kind: 'object' }>;

/** camelCase name → wire name, per object shape. */
const sdkNames = new WeakMap<ObjectShape, Map<string, string>>();

function wireNameOf(shape: ObjectShape, key: string): string | undefined {
  if (Object.hasOwn(shape.props, key)) return key;
  let names = sdkNames.get(shape);
  if (!names) {
    names = new Map(Object.keys(shape.props).map((wire) => [camelCase(wire), wire]));
    sdkNames.set(shape, names);
  }
  return names.get(key);
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

/** Sets an own property, also for a key such as `__proto__` (which plain assignment would not). */
function put(out: Record<string, unknown>, key: string, value: unknown): void {
  Object.defineProperty(out, key, { value, enumerable: true, writable: true, configurable: true });
}

/** SDK form → wire form. `Date` values of date-time fields become RFC 3339 strings in UTC. */
export function toWire(value: unknown, shape: Shape | undefined): unknown {
  if (value === null || value === undefined || shape === undefined) return value;
  switch (shape.kind) {
    case 'date':
      return value instanceof Date ? value.toISOString() : value;
    case 'array':
      return Array.isArray(value) ? value.map((item) => toWire(item, shape.items)) : value;
    case 'object': {
      if (!isPlainObject(value)) return value;
      const out: Record<string, unknown> = {};
      for (const [key, item] of Object.entries(value)) {
        if (item === undefined) continue;
        const wire = wireNameOf(shape, key);
        if (wire === undefined) put(out, key, item);
        else put(out, wire, toWire(item, shape.props[wire]));
      }
      return out;
    }
    default: // map, scalar
      return value;
  }
}

/** Wire form → SDK form. Date-time strings become `Date` (a string that is not a date is kept). */
export function fromWire(value: unknown, shape: Shape | undefined): unknown {
  if (value === null || value === undefined || shape === undefined) return value;
  switch (shape.kind) {
    case 'date': {
      if (typeof value !== 'string') return value;
      const date = new Date(value);
      return Number.isNaN(date.getTime()) ? value : date;
    }
    case 'array':
      return Array.isArray(value) ? value.map((item) => fromWire(item, shape.items)) : value;
    case 'object': {
      if (!isPlainObject(value)) return value;
      const out: Record<string, unknown> = {};
      for (const [key, item] of Object.entries(value)) {
        const declared = Object.hasOwn(shape.props, key) ? shape.props[key] : undefined;
        if (declared === undefined) put(out, key, item);
        else put(out, camelCase(key), fromWire(item, declared));
      }
      return out;
    }
    default: // map, scalar
      return value;
  }
}

// ---------------------------------------------------------------------------------------------
// The same conversion at the type level, over the generated wire types (src/generated/types.ts).
// ---------------------------------------------------------------------------------------------

/** `reply_to` → `replyTo`, as `camelCase` does at run time. */
export type CamelCase<S extends string> = S extends `${infer Head}_${infer Tail}` ? `${Head}${Capitalize<CamelCase<Tail>>}` : S;

/** An object with a string index signature is a map: its keys are never converted. */
type IsMap<T> = string extends keyof T ? true : false;

/** The SDK form of a wire type returned by the API: camelCase names, `Date` for date-times, maps as they are. */
export type Sdk<W> = W extends DateTimeString
  ? Date
  : W extends readonly (infer Item)[]
    ? Sdk<Item>[]
    : W extends object
      ? IsMap<W> extends true
        ? W
        : { [K in keyof W as K extends string ? CamelCase<K> : K]: Sdk<W[K]> }
      : W;

/** The SDK form of a wire type sent to the API: as `Sdk`, but date-times accept `Date` or an RFC 3339 string. */
export type SdkInput<W> = W extends DateTimeString
  ? Date | string
  : W extends readonly (infer Item)[]
    ? SdkInput<Item>[]
    : W extends object
      ? IsMap<W> extends true
        ? W
        : { [K in keyof W as K extends string ? CamelCase<K> : K]: SdkInput<W[K]> }
      : W;
