// SPDX-License-Identifier: MIT
// Copyright (c) 2026 re@ch

import type { APIPromise, RequestOptions } from '../http.ts';
import type { Usage as UsageResult } from '../generated/models.ts';
import { APIResource, call } from './resource.ts';

/** `reatch.usage` */
export class Usage extends APIResource {
  /** Usage of the current periods against the plan's limits. */
  get(options?: RequestOptions): APIPromise<UsageResult> {
    return call(this, 'getUsage', { options });
  }
}
