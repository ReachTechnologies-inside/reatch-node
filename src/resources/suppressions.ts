// SPDX-License-Identifier: MIT
// Copyright (c) 2026 re@ch

import type { APIPromise, RequestOptions } from '../http.ts';
import type {
  AddSuppressionsBody,
  ListSuppressionsParams,
  LookupSuppressionBody,
  RemoveSuppressionsBody,
  Suppression,
  SuppressionAdded,
  SuppressionDeleted,
  SuppressionList,
  SuppressionsRemoved,
} from '../generated/models.ts';
import type { PagePromise } from '../pagination.ts';
import { APIResource, call, page, type Item } from './resource.ts';

/** `reatch.suppressions` */
export class Suppressions extends APIResource {
  /** Suppresses addresses; the result lists the suppressions (not paged). */
  add(params: AddSuppressionsBody, options?: RequestOptions): APIPromise<SuppressionAdded> {
    return call(this, 'addSuppressions', { body: params, options });
  }

  list(params?: ListSuppressionsParams, options?: RequestOptions): PagePromise<Item<SuppressionList>> {
    return page(this, 'listSuppressions', { query: params, options });
  }

  get(id: string, options?: RequestOptions): APIPromise<Suppression> {
    return call(this, 'getSuppression', { path: { id }, options });
  }

  delete(id: string, options?: RequestOptions): APIPromise<SuppressionDeleted> {
    return call(this, 'deleteSuppression', { path: { id }, options });
  }

  /** Looks up the suppression of one address. */
  lookup(params: LookupSuppressionBody, options?: RequestOptions): APIPromise<Suppression> {
    return call(this, 'lookUpSuppression', { body: params, options });
  }

  /** Removes suppressions by address or id; the result lists what was removed (not paged). */
  remove(params: RemoveSuppressionsBody, options?: RequestOptions): APIPromise<SuppressionsRemoved> {
    return call(this, 'removeSuppressions', { body: params, options });
  }
}
