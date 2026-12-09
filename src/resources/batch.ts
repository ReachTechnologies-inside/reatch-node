// SPDX-License-Identifier: MIT
// Copyright (c) 2026 re@ch

import type { APIPromise, RequestOptions } from '../http.ts';
import type { BatchCreated, BatchEmail, SendBatchBody } from '../generated/models.ts';
import { renderEmails, type ReactEmailField } from '../react.ts';
import { APIResource, callWith } from './resource.ts';

/** `batch.send`: up to 100 emails; each may carry `react` (a React Email element) instead of `html`. */
export type SendBatchParams = Omit<SendBatchBody, 'emails'> & { emails: (BatchEmail & ReactEmailField)[] };

/** `reatch.batch` */
export class Batch extends APIResource {
  /** Sends up to 100 emails in one call. The result lists one entry per email, in order (not paged). */
  send(params: SendBatchParams, options?: RequestOptions): APIPromise<BatchCreated> {
    const body = renderEmails(params.emails, 'batch.send').then((emails) => ({ ...params, emails }));
    return callWith(this, 'sendBatch', body, options);
  }
}
