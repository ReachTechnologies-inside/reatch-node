// SPDX-License-Identifier: MIT
// Copyright (c) 2026 re@ch
//
// The public entry point of `@reatch/sdk`.

export { Reatch } from './client.ts';
export type { ClientOptions, Mode } from './config.ts';
export type { APIPromise, RequestOptions, ResponseMeta, WithResponse } from './http.ts';
export type { Page, PagePromise } from './pagination.ts';
export {
  ApiError,
  AuthenticationError,
  ConfigurationError,
  ConflictError,
  ConnectionError,
  InvalidRequestError,
  NotFoundError,
  PermissionDeniedError,
  QuotaExceededError,
  RateLimitError,
  ReactRenderError,
  ReatchError,
  SendRateRestrictedError,
  TimeoutError,
  WebhookVerificationError,
} from './errors.ts';
export type { ReactEmailField, ReactEmailNode } from './react.ts';
export { isKnownEvent } from './webhooks.ts';
export type { UnknownWebhookEvent, VerifyWebhookParams, WebhookHeaders } from './webhooks.ts';
export type { SendEmailParams } from './resources/emails.ts';
export type { SendBatchParams } from './resources/batch.ts';
export type * from './generated/models.ts';
export { VERSION } from './version.ts';
