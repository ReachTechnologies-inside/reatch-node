// SPDX-License-Identifier: MIT
// Copyright (c) 2026 re@ch

import type { APIPromise, RequestOptions } from '../http.ts';
import type { ApiKey, ApiKeyCreated, ApiKeyDeleted, ApiKeyList, CreateApiKeyBody, ListApiKeysParams, UpdateApiKeyBody } from '../generated/models.ts';
import type { PagePromise } from '../pagination.ts';
import { APIResource, call, page, type Item } from './resource.ts';

/** `reatch.apiKeys` */
export class ApiKeys extends APIResource {
  /** Creates a key; its secret is in the result, once. */
  create(params: CreateApiKeyBody, options?: RequestOptions): APIPromise<ApiKeyCreated> {
    return call(this, 'createApiKey', { body: params, options });
  }

  list(params?: ListApiKeysParams, options?: RequestOptions): PagePromise<Item<ApiKeyList>> {
    return page(this, 'listApiKeys', { query: params, options });
  }

  get(id: string, options?: RequestOptions): APIPromise<ApiKey> {
    return call(this, 'getApiKey', { path: { id }, options });
  }

  update(id: string, params: UpdateApiKeyBody, options?: RequestOptions): APIPromise<ApiKey> {
    return call(this, 'updateApiKey', { path: { id }, body: params, options });
  }

  /** Revokes a key. */
  delete(id: string, options?: RequestOptions): APIPromise<ApiKeyDeleted> {
    return call(this, 'deleteApiKey', { path: { id }, options });
  }
}
