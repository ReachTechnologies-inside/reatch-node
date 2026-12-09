// SPDX-License-Identifier: MIT
// Copyright (c) 2026 re@ch
//
// Types of shape-merge.mjs, for its test. A shape here is gen.mjs's internal form of src/generated/shapes.ts.

export type GenShape =
  | { readonly kind: 'scalar'; readonly types?: readonly string[] }
  | { readonly kind: 'date' }
  | { readonly kind: 'map' }
  | { readonly kind: 'array'; readonly items: GenShape }
  | { readonly kind: 'object'; readonly props: Readonly<Record<string, GenShape>> };

export const SCALAR: GenShape;
export function typedScalar(types: readonly string[]): GenShape;
export function merge(a: GenShape, b: GenShape, where: string): GenShape;
