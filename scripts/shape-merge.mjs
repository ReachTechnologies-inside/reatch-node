// SPDX-License-Identifier: MIT
// Copyright (c) 2026 re@ch
//
// Merging the conversion shapes of a union's members (scripts/gen.mjs). Kept apart so it can be tested.

/** The scalar of a schema without an explicit type (`{}`, `null`): it adds nothing to a union. */
export const SCALAR = Object.freeze({ kind: 'scalar' });

/** The scalar of a schema with an explicit non-date type (`string`, `integer`, …). */
export function typedScalar(types) {
  return Object.freeze({ kind: 'scalar', types: [...types].sort() });
}

/**
 * Merges two shapes of a union. A scalar adds nothing to an object, map or array (the value's own
 * type picks the conversion at run time); other kinds must agree. A date-time meeting a scalar with
 * an explicit type (`string`, `integer`, …) throws: a plain string member would be turned into a Date
 * whenever it happens to parse as one.
 */
export function merge(a, b, where) {
  if (a === b) return a;
  if (a.kind === 'scalar' && b.kind === 'scalar') return a.types ? a : b;
  if ((a.kind === 'date' && b.types) || (b.kind === 'date' && a.types)) {
    const types = (a.types ?? b.types).join('|');
    throw new Error(`${where}: a union mixes a date-time and a ${types} scalar; decide how to convert it`);
  }
  if (a.kind === 'scalar') return b;
  if (b.kind === 'scalar') return a;
  if (a.kind !== b.kind) throw new Error(`${where}: a union mixes ${a.kind} and ${b.kind}; decide how to convert it`);
  if (a.kind === 'array') return { kind: 'array', items: merge(a.items, b.items, `${where}[]`) };
  if (a.kind === 'object') {
    const props = { ...a.props };
    for (const [key, shape] of Object.entries(b.props)) {
      props[key] = key in props ? merge(props[key], shape, `${where}.${key}`) : shape;
    }
    return { kind: 'object', props };
  }
  return a; // map, date
}
