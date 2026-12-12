// SPDX-License-Identifier: MIT
// Copyright (c) 2026 re@ch
//
// Webhook verification (docs/11 §2.8): Standard Webhooks, HMAC-SHA256 over
// `{webhook-id}.{webhook-timestamp}.{raw body}` with the base64-decoded part of the `whsec_` secret.
// Every `v1,` signature of the header is tried (secret rotation) and compared in constant time as the
// whole `v1,<base64>` string, so trailing data after a valid signature is refused. The timestamp
// must be within the tolerance of the clock (`Date.now()`), either way. The verified payload is
// converted to SDK form but never validated: the platform may truncate oversized fields, and an
// event type this SDK does not know yet is returned, not refused. Nothing is sent anywhere.

import { fromWire } from './convert.ts';
import { WebhookVerificationError } from './errors.ts';
import { WEBHOOK_EVENT_TYPES, type WebhookEvent } from './generated/models.ts';
import { shapes } from './generated/shapes.ts';
import { hmacSha256 } from './hmac.ts';

/** The request headers: a Fetch `Headers`, or a plain object with names in any case (Node's `req.headers`). */
export type WebhookHeaders = Headers | Record<string, string | readonly string[] | undefined>;

export interface VerifyWebhookParams {
  /**
   * The raw request body exactly as received: a string, or its bytes (`Buffer`, `Uint8Array`, or the
   * `ArrayBuffer` of `await request.arrayBuffer()`). Never re-serialised JSON.
   */
  payload: string | Uint8Array | ArrayBuffer;
  /** Reads `webhook-id`, `webhook-timestamp` and `webhook-signature`. */
  headers: WebhookHeaders;
  /** The endpoint's signing secret, `whsec_…`. */
  secret: string;
  /** How far `webhook-timestamp` may be from now, either way. Default 300 (5 minutes). */
  toleranceSeconds?: number;
}

/**
 * An event of a type this SDK version does not know yet (a newer API release). `verify` returns it
 * as received in SDK form; its `type` is not one of `WebhookEvent`'s. Narrow with `isKnownEvent`.
 */
export interface UnknownWebhookEvent {
  id: string;
  object: 'event';
  type: string;
  apiVersion: string;
  livemode: boolean;
  createdAt: Date;
  data: unknown;
}

/**
 * True when this version of the SDK knows the event's `type`, which narrows `event` to `WebhookEvent`
 * (and `event.data` with it, in a `switch (event.type)`). False for a newer type, and for a value with
 * no string `type`; never throws.
 */
export function isKnownEvent(event: WebhookEvent | UnknownWebhookEvent): event is WebhookEvent {
  const type = (event as { type?: unknown } | null | undefined)?.type;
  return typeof type === 'string' && WEBHOOK_EVENT_TYPES.has(type);
}

export const DEFAULT_WEBHOOK_TOLERANCE_SECONDS = 300;

const SECRET_PREFIX = 'whsec_';
const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;

function isHeaders(headers: WebhookHeaders): headers is Headers {
  return typeof (headers as Headers).get === 'function';
}

/** A header value by name, case-insensitively; several values are joined with a space. */
function header(headers: WebhookHeaders, name: string): string | null {
  if (isHeaders(headers)) return headers.get(name);
  const values: string[] = [];
  for (const [key, value] of Object.entries(headers)) {
    if (key.toLowerCase() !== name || value === undefined) continue;
    if (typeof value === 'string') values.push(value);
    else values.push(...value);
  }
  return values.length === 0 ? null : values.join(' ');
}

function required(headers: WebhookHeaders, name: string): string {
  const value = header(headers, name)?.trim();
  if (!value) throw new WebhookVerificationError(`The ${name} header is missing.`);
  return value;
}

/** The HMAC key of a signing secret: the base64 part after `whsec_` (the prefix may be left out). */
function secretKey(secret: unknown): Uint8Array {
  if (typeof secret !== 'string') throw new TypeError('webhooks.verify: secret must be the endpoint signing secret, a whsec_… string.');
  const encoded = secret.startsWith(SECRET_PREFIX) ? secret.slice(SECRET_PREFIX.length) : secret;
  if (encoded.length === 0 || encoded.length % 4 !== 0 || !BASE64.test(encoded)) {
    throw new TypeError('webhooks.verify: secret is not a valid signing secret (whsec_ followed by base64).');
  }
  return Uint8Array.from(atob(encoded), (c) => c.charCodeAt(0));
}

function payloadBytes(payload: unknown): Uint8Array {
  if (typeof payload === 'string') return new TextEncoder().encode(payload);
  if (payload instanceof Uint8Array) return payload; // also a Buffer
  if (payload instanceof ArrayBuffer) return new Uint8Array(payload);
  throw new TypeError('webhooks.verify: payload must be the raw body as a string, Buffer, Uint8Array or ArrayBuffer, never parsed and re-serialised JSON.');
}

function base64(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

/** Compares two strings in time that depends only on their lengths. */
function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** Verifies a webhook and returns its event (see `VerifyWebhookParams`); throws WebhookVerificationError. */
export function verifyWebhook(params: VerifyWebhookParams): WebhookEvent | UnknownWebhookEvent {
  const { headers } = params;
  const tolerance = params.toleranceSeconds ?? DEFAULT_WEBHOOK_TOLERANCE_SECONDS;
  if (typeof tolerance !== 'number' || !Number.isFinite(tolerance) || tolerance < 0) {
    throw new TypeError(`webhooks.verify: toleranceSeconds must be a finite number of at least 0, got ${String(tolerance)}.`);
  }
  const key = secretKey(params.secret);
  const body = payloadBytes(params.payload);
  if (typeof headers !== 'object' || headers === null) throw new TypeError('webhooks.verify: headers must be a Headers object or a plain object.');

  const id = required(headers, 'webhook-id');
  const timestamp = required(headers, 'webhook-timestamp');
  const signatures = required(headers, 'webhook-signature');
  if (!/^\d+$/.test(timestamp) || !Number.isSafeInteger(Number(timestamp))) {
    throw new WebhookVerificationError('The webhook-timestamp header is not a Unix time in seconds.');
  }
  const now = Math.floor(Date.now() / 1000);
  if (Math.abs(now - Number(timestamp)) > tolerance) {
    throw new WebhookVerificationError(`The webhook-timestamp is more than ${tolerance} seconds from now: a delayed or replayed message, or a wrong clock.`);
  }

  const expected = `v1,${base64(hmacSha256(key, [new TextEncoder().encode(`${id}.${timestamp}.`), body]))}`;
  let matched = false;
  // Signatures are space-separated; repeated header lines arrive joined with ", " (Fetch `Headers`), so a
  // comma also separates before a `v<n>,` token. A comma followed by anything else stays in the candidate,
  // so `v1,<valid>,extra` is refused. Every candidate is compared (no early exit), so the time taken does
  // not tell which one matched.
  for (const candidate of signatures.split(/\s+|,\s*(?=v\d+,)/)) {
    if (constantTimeEqual(candidate, expected)) matched = true;
  }
  if (!matched) throw new WebhookVerificationError('No webhook-signature matches the payload: check the secret, and pass the raw body.');

  let event: unknown;
  try {
    event = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(body));
  } catch (cause) {
    throw new WebhookVerificationError('The signed payload is not UTF-8 JSON.', { cause });
  }
  if (typeof event !== 'object' || event === null || Array.isArray(event)) {
    throw new WebhookVerificationError('The signed payload is not a JSON object.');
  }
  return fromWire(event, shapes.WebhookEvent) as WebhookEvent | UnknownWebhookEvent;
}
