// SPDX-License-Identifier: MIT
// Copyright (c) 2026 re@ch
import { describe, expect, it } from 'vitest';
import { SCALAR, merge, typedScalar } from '../scripts/shape-merge.mjs';

const date = { kind: 'date' } as const;
const map = { kind: 'map' } as const;

describe('gen: merging the shapes of a union', () => {
  it('an untyped scalar (null, {}) adds nothing to a date-time', () => {
    expect(merge(SCALAR, date, 'x')).toBe(date);
    expect(merge(date, SCALAR, 'x')).toBe(date);
  });

  it('a date-time meeting a scalar with an explicit type throws, in either order', () => {
    for (const types of [['string'], ['integer'], ['boolean'], ['number', 'string']]) {
      expect(() => merge(typedScalar(types), date, 'Thing.when'), types.join()).toThrow(/Thing\.when: a union mixes a date-time and a/);
      expect(() => merge(date, typedScalar(types), 'Thing.when'), types.join()).toThrow(/date-time/);
    }
  });

  it('a typed scalar survives merging with an untyped one, so a later date-time still throws', () => {
    const merged = merge(SCALAR, typedScalar(['string']), 'x');
    expect(merged).toMatchObject({ kind: 'scalar', types: ['string'] });
    expect(merge(merged, SCALAR, 'x')).toBe(merged);
    expect(() => merge(merged, date, 'x')).toThrow(/date-time/);
  });

  it('a typed scalar still adds nothing to an object, a map or an array', () => {
    const object = { kind: 'object', props: { a: SCALAR } } as const;
    expect(merge(typedScalar(['string']), object, 'x')).toBe(object);
    expect(merge(map, typedScalar(['string']), 'x')).toBe(map);
  });

  it('other kinds must agree', () => {
    expect(() => merge(map, date, 'x')).toThrow(/mixes map and date/);
  });
});
