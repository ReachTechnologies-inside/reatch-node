// SPDX-License-Identifier: MIT
// Copyright (c) 2026 re@ch
import { createHmac } from 'node:crypto';
import { afterEach, describe, expect, expectTypeOf, it, vi } from 'vitest';
import { Reatch, WebhookVerificationError, type WebhookEvent } from '../src/index.ts';

const SECRET = 'whsec_tL2gV8g7w/Hk9Ch4Dob6vUsbHrXKvaF5dNVPyI7WRM0=';
const OTHER_SECRET = 'whsec_MfKQ9r8GKYqrTwjUPD8ILPZIo2LaLaSw';
const NOW = 1_796_810_400;

const EVENT = {
  id: 'evt_1',
  object: 'event',
  type: 'email.bounced',
  api_version: 'v1',
  livemode: false,
  created_at: '2026-12-09T09:59:58.412Z',
  data: {
    email_id: 'e1',
    recipient: 'bounced@test.reatch.eu',
    subject: 'Bestätigung ✓ 🥐',
    tags: { order_ref: 'A-1042', userId: '42' },
    occurred_at: '2026-12-09T09:59:57.903Z',
    bounce: { type: 'permanent', sub_type: 'general', smtp_status: '550 5.1.1' },
  },
};
const BODY = JSON.stringify(EVENT);

/** Signs like the platform (packages/core webhookSign.ts), independently of the SDK. */
function sign(body: string, secret = SECRET, id = 'evt_1', timestamp = NOW): string {
  const key = Buffer.from(secret.slice('whsec_'.length), 'base64');
  return `v1,${createHmac('sha256', key).update(`${id}.${timestamp}.`).update(body).digest('base64')}`;
}

function headers(signature = sign(BODY), timestamp = NOW, id = 'evt_1'): Record<string, string> {
  return { 'webhook-id': id, 'webhook-timestamp': String(timestamp), 'webhook-signature': signature };
}

const reatch = new Reatch('rch_test_key');

function at(seconds: number) {
  vi.spyOn(Date, 'now').mockReturnValue(seconds * 1000);
}

afterEach(() => {
  vi.restoreAllMocks();
});

function rejection(run: () => unknown): unknown {
  try {
    run();
  } catch (error) {
    return error;
  }
  throw new Error('expected verify to throw');
}

describe('webhooks.verify', () => {
  it('verifies a valid signature and returns the event in SDK form, map keys untouched', () => {
    at(NOW + 3);
    const event = reatch.webhooks.verify({ payload: BODY, headers: headers(), secret: SECRET });
    expect(event).toMatchObject({
      id: 'evt_1',
      type: 'email.bounced',
      apiVersion: 'v1',
      data: { emailId: 'e1', subject: 'Bestätigung ✓ 🥐', tags: { order_ref: 'A-1042', userId: '42' }, bounce: { subType: 'general', smtpStatus: '550 5.1.1' } },
    });
    expect((event as { createdAt: Date }).createdAt).toEqual(new Date('2026-12-09T09:59:58.412Z'));
    if (event.type === 'email.bounced') expect(event.data.bounce.type).toBe('permanent');
  });

  it('verifies the Standard Webhooks known-answer vector', () => {
    at(1_614_265_330);
    const event = reatch.webhooks.verify({
      payload: '{"test": 2432232314}',
      headers: { 'webhook-id': 'msg_p5jXN8AQM9LWM0D4loKWxJek', 'webhook-timestamp': '1614265330', 'webhook-signature': 'v1,g0hM9SsE+OTPJTGt/tmIKtSyZlE3uFJELVlNIOLJ1OE=' },
      secret: OTHER_SECRET,
    });
    expect(event).toEqual({ test: 2432232314 });
  });

  it('tries every v1 signature (secret rotation), in any position', () => {
    at(NOW);
    for (const signature of [`${sign(BODY, OTHER_SECRET)} ${sign(BODY)}`, `${sign(BODY)} ${sign(BODY, OTHER_SECRET)}`, `v2,abc  ${sign(BODY)}`]) {
      expect(reatch.webhooks.verify({ payload: BODY, headers: headers(signature), secret: SECRET })).toMatchObject({ id: 'evt_1' });
    }
    expect(rejection(() => reatch.webhooks.verify({ payload: BODY, headers: headers(sign(BODY, OTHER_SECRET)), secret: SECRET }))).toBeInstanceOf(WebhookVerificationError);
  });

  it('rejects a stale or future timestamp beyond 5 minutes, and accepts one inside', () => {
    at(NOW + 300);
    expect(reatch.webhooks.verify({ payload: BODY, headers: headers(), secret: SECRET })).toMatchObject({ id: 'evt_1' });
    at(NOW - 300);
    expect(reatch.webhooks.verify({ payload: BODY, headers: headers(), secret: SECRET })).toMatchObject({ id: 'evt_1' });
    at(NOW + 301);
    expect(rejection(() => reatch.webhooks.verify({ payload: BODY, headers: headers(), secret: SECRET }))).toMatchObject({ constructor: WebhookVerificationError, message: expect.stringContaining('timestamp') });
    at(NOW - 301);
    expect(rejection(() => reatch.webhooks.verify({ payload: BODY, headers: headers(), secret: SECRET }))).toBeInstanceOf(WebhookVerificationError);
  });

  it('takes a configurable tolerance', () => {
    at(NOW + 1000);
    expect(reatch.webhooks.verify({ payload: BODY, headers: headers(), secret: SECRET, toleranceSeconds: 1000 })).toMatchObject({ id: 'evt_1' });
    at(NOW + 61);
    expect(rejection(() => reatch.webhooks.verify({ payload: BODY, headers: headers(), secret: SECRET, toleranceSeconds: 60 }))).toBeInstanceOf(WebhookVerificationError);
    for (const toleranceSeconds of [Number.NaN, -1, Number.POSITIVE_INFINITY]) {
      expect(rejection(() => reatch.webhooks.verify({ payload: BODY, headers: headers(), secret: SECRET, toleranceSeconds }))).toBeInstanceOf(TypeError);
    }
  });

  it('rejects a tampered body, a re-serialised body and a tampered id or timestamp', () => {
    at(NOW);
    const tampered = BODY.replace('A-1042', 'A-1043');
    expect(rejection(() => reatch.webhooks.verify({ payload: tampered, headers: headers(), secret: SECRET }))).toBeInstanceOf(WebhookVerificationError);
    const reserialised = JSON.stringify(EVENT, null, 2);
    expect(rejection(() => reatch.webhooks.verify({ payload: reserialised, headers: headers(), secret: SECRET }))).toBeInstanceOf(WebhookVerificationError);
    expect(rejection(() => reatch.webhooks.verify({ payload: BODY, headers: headers(sign(BODY), NOW, 'evt_2'), secret: SECRET }))).toBeInstanceOf(WebhookVerificationError);
    expect(rejection(() => reatch.webhooks.verify({ payload: BODY, headers: headers(sign(BODY), NOW + 1), secret: SECRET }))).toBeInstanceOf(WebhookVerificationError);
  });

  it('rejects malformed signatures: trailing data, a partial signature, another version only', () => {
    at(NOW);
    const valid = sign(BODY);
    for (const signature of [`${valid},extra`, valid.slice(0, -4), valid.replace('v1,', 'v2,'), valid.slice(3), `${valid}=`, '']) {
      expect(rejection(() => reatch.webhooks.verify({ payload: BODY, headers: headers(signature), secret: SECRET })), signature).toBeInstanceOf(WebhookVerificationError);
    }
  });

  it('rejects a missing or malformed header', () => {
    at(NOW);
    for (const name of ['webhook-id', 'webhook-timestamp', 'webhook-signature']) {
      const partial = headers();
      delete partial[name];
      expect(rejection(() => reatch.webhooks.verify({ payload: BODY, headers: partial, secret: SECRET })), name).toMatchObject({
        constructor: WebhookVerificationError,
        message: expect.stringContaining(name),
      });
    }
    expect(rejection(() => reatch.webhooks.verify({ payload: BODY, headers: { ...headers(), 'webhook-timestamp': '1796810400.5' }, secret: SECRET }))).toBeInstanceOf(WebhookVerificationError);
  });

  it('verifies the same with the body as a Buffer', () => {
    at(NOW);
    const event = reatch.webhooks.verify({ payload: Buffer.from(BODY, 'utf8'), headers: headers(), secret: SECRET });
    expect(event).toMatchObject({ id: 'evt_1', data: { subject: 'Bestätigung ✓ 🥐' } });
  });

  it('verifies the same with the body as a plain Uint8Array', () => {
    at(NOW);
    const bytes = new TextEncoder().encode(BODY);
    expect(Buffer.isBuffer(bytes)).toBe(false);
    const event = reatch.webhooks.verify({ payload: bytes, headers: headers(), secret: SECRET });
    expect(event).toMatchObject({ id: 'evt_1', data: { subject: 'Bestätigung ✓ 🥐' } });
    // A view into a larger buffer verifies only its own bytes.
    const padded = new Uint8Array(bytes.length + 8);
    padded.set(bytes, 4);
    expect(reatch.webhooks.verify({ payload: padded.subarray(4, 4 + bytes.length), headers: headers(), secret: SECRET })).toMatchObject({ id: 'evt_1' });
  });

  it('verifies the same with the body as an ArrayBuffer (await request.arrayBuffer())', () => {
    at(NOW);
    const bytes = new TextEncoder().encode(BODY);
    const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
    expect(buffer).toBeInstanceOf(ArrayBuffer);
    expect(reatch.webhooks.verify({ payload: buffer, headers: headers(), secret: SECRET })).toMatchObject({ id: 'evt_1', data: { subject: 'Bestätigung ✓ 🥐' } });
  });

  it('splits webhook-signature lines joined with ", " (repeated header lines), without accepting trailing data', () => {
    at(NOW);
    const repeated = new Headers({ 'webhook-id': 'evt_1', 'webhook-timestamp': String(NOW) });
    repeated.append('webhook-signature', sign(BODY, OTHER_SECRET));
    repeated.append('webhook-signature', sign(BODY));
    expect(repeated.get('webhook-signature')).toContain(', v1,');
    expect(reatch.webhooks.verify({ payload: BODY, headers: repeated, secret: SECRET })).toMatchObject({ id: 'evt_1' });
    for (const signature of [`${sign(BODY, OTHER_SECRET)},${sign(BODY)}`, `${sign(BODY)}, ${sign(BODY, OTHER_SECRET)}`, `v2,abc, ${sign(BODY)}`]) {
      expect(reatch.webhooks.verify({ payload: BODY, headers: headers(signature), secret: SECRET }), signature).toMatchObject({ id: 'evt_1' });
    }
    for (const signature of [`${sign(BODY)},extra`, `${sign(BODY)}, extra`, `${sign(BODY, OTHER_SECRET)}, ${sign(BODY)},extra`]) {
      expect(rejection(() => reatch.webhooks.verify({ payload: BODY, headers: headers(signature), secret: SECRET })), signature).toBeInstanceOf(WebhookVerificationError);
    }
  });

  it('reads headers from a Headers instance and from a plain object with mixed-case names (Review Focus 5)', () => {
    at(NOW);
    const mixed = { 'Webhook-Id': 'evt_1', 'WEBHOOK-TIMESTAMP': String(NOW), 'Webhook-Signature': sign(BODY), 'Content-Type': 'application/json' };
    expect(reatch.webhooks.verify({ payload: BODY, headers: mixed, secret: SECRET })).toMatchObject({ id: 'evt_1' });
    expect(reatch.webhooks.verify({ payload: BODY, headers: new Headers(mixed), secret: SECRET })).toMatchObject({ id: 'evt_1' });
    // Node's IncomingHttpHeaders: undefined and string[] values.
    const node: Record<string, string | string[] | undefined> = { ...headers(), 'webhook-signature': [sign(BODY, OTHER_SECRET), sign(BODY)], 'x-absent': undefined };
    expect(reatch.webhooks.verify({ payload: BODY, headers: node, secret: SECRET })).toMatchObject({ id: 'evt_1' });
  });

  it('returns an event of an unknown type instead of throwing, its unknown fields untouched', () => {
    at(NOW);
    const body = JSON.stringify({ ...EVENT, type: 'email.brand_new_event', data: { email_id: 'e1', brand_new_detail: { someKey: 1 } } });
    const event = reatch.webhooks.verify({ payload: body, headers: headers(sign(body)), secret: SECRET });
    expect(event).toMatchObject({ id: 'evt_1', type: 'email.brand_new_event', apiVersion: 'v1', data: { brand_new_detail: { someKey: 1 } } });
  });

  it('does not validate the payload against the schema (truncated fields pass)', () => {
    at(NOW);
    const body = JSON.stringify({ ...EVENT, data: { email_id: 'e1' } });
    expect(reatch.webhooks.verify({ payload: body, headers: headers(sign(body)), secret: SECRET })).toMatchObject({ data: { emailId: 'e1' } });
  });

  it('accepts the secret without the whsec_ prefix; refuses an invalid secret or a parsed body as a usage error', () => {
    at(NOW);
    expect(reatch.webhooks.verify({ payload: BODY, headers: headers(), secret: SECRET.slice('whsec_'.length) })).toMatchObject({ id: 'evt_1' });
    for (const secret of ['', 'whsec_', 'whsec_not base64!']) {
      expect(rejection(() => reatch.webhooks.verify({ payload: BODY, headers: headers(), secret })), secret).toBeInstanceOf(TypeError);
    }
    expect(rejection(() => reatch.webhooks.verify({ payload: EVENT as never, headers: headers(), secret: SECRET }))).toMatchObject({
      constructor: TypeError,
      message: expect.stringContaining('raw body'),
    });
  });

  it('a verified body that is not a JSON object is refused', () => {
    at(NOW);
    for (const body of ['not json', '42', '[1]']) {
      expect(rejection(() => reatch.webhooks.verify({ payload: body, headers: headers(sign(body)), secret: SECRET })), body).toBeInstanceOf(WebhookVerificationError);
    }
  });

  it('needs no API key and sends nothing', () => {
    at(NOW);
    const fetch = vi.fn();
    const keyless = new Reatch(undefined, { fetch: fetch as never });
    expect(keyless.webhooks.verify({ payload: BODY, headers: headers(), secret: SECRET })).toMatchObject({ id: 'evt_1' });
    expect(fetch).not.toHaveBeenCalled();
  });

  it('types: a discriminated union on type', () => {
    expectTypeOf(reatch.webhooks.verify).returns.toEqualTypeOf<WebhookEvent>();
    expectTypeOf<Extract<WebhookEvent, { type: 'email.bounced' }>['data']['bounce']['type']>().toEqualTypeOf<'permanent' | 'transient' | 'undetermined'>();
    expectTypeOf<Extract<WebhookEvent, { type: 'email.bounced' }>['createdAt']>().toEqualTypeOf<Date>();
  });
});
