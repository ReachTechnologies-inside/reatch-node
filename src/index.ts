// SPDX-License-Identifier: MIT
// Copyright (c) 2026 re@ch
//
// The public entry point of `reatch`.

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
  ReatchError,
  SendRateRestrictedError,
  TimeoutError,
  WebhookVerificationError,
} from './errors.ts';
export { VERSION } from './version.ts';
