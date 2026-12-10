// SPDX-License-Identifier: MIT
// Copyright (c) 2026 re@ch
import { describe, expect, expectTypeOf, it } from 'vitest';
import { camelCase, fromWire, toWire, type Sdk, type SdkInput } from '../src/convert.ts';
import { shapes, type Shape } from '../src/generated/shapes.ts';
import type { components } from '../src/generated/types.ts';

const S = (id: string): Shape => {
  const shape = shapes[id];
  if (!shape) throw new Error(`no shape ${id}`);
  return shape;
};

describe('camelCase', () => {
  it('converts wire names', () => {
    expect(camelCase('reply_to')).toBe('replyTo');
    expect(camelCase('recipient_counts')).toBe('recipientCounts');
    expect(camelCase('smtp_status')).toBe('smtpStatus');
    expect(camelCase('from')).toBe('from');
  });
});

describe('toWire', () => {
  it('converts declared fields to snake_case at every depth', () => {
    const wire = toWire(
      {
        from: 'Acme <orders@acme.test>',
        to: ['a@example.test'],
        subject: 'Invoice',
        replyTo: ['billing@acme.test'],
        attachments: [{ filename: 'a.pdf', content: 'JVBE', contentType: 'application/pdf' }],
        privacy: { storeContent: false },
      },
      S('SendEmailBody'),
    );
    expect(wire).toEqual({
      from: 'Acme <orders@acme.test>',
      to: ['a@example.test'],
      subject: 'Invoice',
      reply_to: ['billing@acme.test'],
      attachments: [{ filename: 'a.pdf', content: 'JVBE', content_type: 'application/pdf' }],
      privacy: { store_content: false },
    });
  });

  it('leaves map keys untouched (Review Focus 2), also inside list items', () => {
    const tags = { userId: '1', order_ref: 'x' };
    const headers = { 'X-Entity-Ref-ID': 'a' };
    const wire = toWire({ from: 'a', to: 'b', subject: 'c', tags, headers }, S('SendEmailBody')) as Record<string, unknown>;
    expect(JSON.stringify(wire.tags)).toBe(JSON.stringify(tags));
    expect(JSON.stringify(wire.headers)).toBe(JSON.stringify(headers));

    const batch = toWire({ emails: [{ subject: 'One', tags: { userId: '1' }, replyTo: 'r' }], validation: 'permissive' }, S('SendBatchBody'));
    expect(batch).toEqual({ emails: [{ subject: 'One', tags: { userId: '1' }, reply_to: 'r' }], validation: 'permissive' });
  });

  it('never converts inside a map, at any depth', () => {
    const shape: Shape = { kind: 'object', props: { meta_data: { kind: 'map' } } };
    const nested = { someKey: { innerKey: [{ deepKey: new Date(0) }] } };
    const wire = toWire({ metaData: nested }, shape) as { meta_data: unknown };
    expect(wire.meta_data).toBe(nested);
  });

  it('serialises dates as RFC 3339 in UTC and keeps strings as given', () => {
    const shape = S('SendEmailBody');
    expect(toWire({ scheduledAt: new Date('2026-12-10T09:00:00+01:00') }, shape)).toEqual({ scheduled_at: '2026-12-10T08:00:00.000Z' });
    expect(toWire({ scheduledAt: '2026-12-10T09:00:00+01:00' }, shape)).toEqual({ scheduled_at: '2026-12-10T09:00:00+01:00' });
    expect(toWire({ scheduledAt: null }, shape)).toEqual({ scheduled_at: null });
  });

  it('passes unknown fields through unconverted and drops undefined values', () => {
    expect(toWire({ subject: 'x', brandNew: { innerKey: 1 }, text: undefined }, S('SendEmailBody'))).toEqual({
      subject: 'x',
      brandNew: { innerKey: 1 },
    });
  });

  it('accepts a declared field given in wire form', () => {
    expect(toWire({ reply_to: 'a@example.test' }, S('SendEmailBody'))).toEqual({ reply_to: 'a@example.test' });
  });

  it('leaves values of an unexpected kind alone', () => {
    expect(toWire({ to: 'one@example.test', attachments: null }, S('SendEmailBody'))).toEqual({ to: 'one@example.test', attachments: null });
    expect(toWire('text', S('SendEmailBody'))).toBe('text');
    expect(toWire(undefined, S('SendEmailBody'))).toBeUndefined();
  });
});

describe('fromWire', () => {
  const email = {
    object: 'email',
    id: '4f0c6a52-1d1e-4b8e-9a51-0d6c1f0b7e21',
    reply_to: ['support@test.reatch.eu'],
    tags: { userId: '1', order_ref: 'x' },
    headers: { 'X-Entity-Ref-ID': 'a' },
    created_at: '2026-12-09T10:00:00Z',
    scheduled_at: null,
    recipient_counts: { total: 1, brand_new_count: 3 },
    recipients: [{ address: 'a@example.test', kind: 'to', status: 'delivered', failure_reason: null }],
    brand_new_field: { someKey: 1, nested_list: [{ innerKey: true }] },
    status: 'brand_new_status',
  };

  it('converts declared fields to camelCase at every depth', () => {
    const sdk = fromWire(email, S('Email')) as Record<string, unknown>;
    expect(sdk.replyTo).toEqual(['support@test.reatch.eu']);
    expect(sdk.recipients).toEqual([{ address: 'a@example.test', kind: 'to', status: 'delivered', failureReason: null }]);
    expect(sdk).not.toHaveProperty('reply_to');
  });

  it('leaves map keys untouched (Review Focus 2)', () => {
    const sdk = fromWire(email, S('Email')) as Record<string, unknown>;
    expect(JSON.stringify(sdk.tags)).toBe(JSON.stringify(email.tags));
    expect(JSON.stringify(sdk.headers)).toBe(JSON.stringify(email.headers));
  });

  it('parses failing_since, cutoff and residual until to Date', () => {
    const webhook = fromWire({ failing_since: '2026-12-09T11:30:00Z', last_success_at: null }, S('Webhook')) as Record<string, unknown>;
    expect(webhook.failingSince).toEqual(new Date('2026-12-09T11:30:00Z'));
    expect((fromWire({ failing_since: null }, S('Webhook')) as Record<string, unknown>).failingSince).toBeNull();
    expect((fromWire({ cutoff: '2026-12-02T00:00:00Z' }, S('PurgeRecord')) as Record<string, unknown>).cutoff).toEqual(new Date('2026-12-02T00:00:00Z'));
    const receipt = fromWire({ residual: [{ where: 'platform_backups', until: '2027-01-08T10:02:00Z' }] }, S('ErasureReceipt')) as { residual: Array<{ until: unknown }> };
    expect(receipt.residual[0]!.until).toEqual(new Date('2027-01-08T10:02:00Z'));
  });

  it('parses dates to Date', () => {
    const sdk = fromWire(email, S('Email')) as Record<string, unknown>;
    expect(sdk.createdAt).toBeInstanceOf(Date);
    expect((sdk.createdAt as Date).toISOString()).toBe('2026-12-09T10:00:00.000Z');
    expect(sdk.scheduledAt).toBeNull();
    // A string that is not a date is kept as it came, never thrown.
    expect((fromWire({ created_at: 'not a date' }, S('Email')) as Record<string, unknown>).createdAt).toBe('not a date');
  });

  it('keeps unknown fields under their wire names, unconverted at any depth; unknown enum values pass', () => {
    const sdk = fromWire(email, S('Email')) as Record<string, unknown>;
    expect(sdk.brand_new_field).toEqual({ someKey: 1, nested_list: [{ innerKey: true }] });
    expect(sdk.recipientCounts).toEqual({ total: 1, brand_new_count: 3 });
    expect(sdk.status).toBe('brand_new_status');
  });

  it('converts webhook events of every type through the merged union shape', () => {
    const event = {
      id: 'evt_1',
      object: 'event',
      type: 'email.bounced',
      api_version: 'v1',
      livemode: false,
      created_at: '2026-12-09T10:00:06.120Z',
      data: {
        email_id: 'e1',
        occurred_at: '2026-12-09T10:00:05.903Z',
        bounce: { type: 'permanent', sub_type: 'general', smtp_status: '550 5.1.1' },
        tags: { order_ref: 'x' },
      },
    };
    const sdk = fromWire(event, S('WebhookEvent')) as { createdAt: Date; data: Record<string, unknown> };
    expect(sdk.createdAt).toBeInstanceOf(Date);
    expect(sdk.data).toMatchObject({ emailId: 'e1', bounce: { type: 'permanent', subType: 'general', smtpStatus: '550 5.1.1' }, tags: { order_ref: 'x' } });
    expect(sdk.data.occurredAt).toBeInstanceOf(Date);
    // An event type this SDK does not know keeps whatever it does not declare.
    const unknown = fromWire({ ...event, type: 'brand.new', data: { brand_new: { innerKey: 1 } } }, S('WebhookEvent'));
    expect(unknown).toMatchObject({ type: 'brand.new', data: { brand_new: { innerKey: 1 } } });
  });

  it('round-trips through toWire', () => {
    const wire = { from: 'a', to: ['b'], subject: 'c', reply_to: ['d'], tags: { userId: '1' }, scheduled_at: '2026-12-10T08:00:00.000Z' };
    expect(toWire(fromWire(wire, S('SendEmailBody')), S('SendEmailBody'))).toEqual(wire);
  });
});

describe('type-level conversion', () => {
  it('Sdk<W> camelCases declared fields, makes date-times Date and leaves maps alone', () => {
    type Email = Sdk<components['schemas']['Email']>;
    expectTypeOf<Email['replyTo']>().toEqualTypeOf<string[]>();
    expectTypeOf<Email['createdAt']>().toEqualTypeOf<Date>();
    expectTypeOf<Email['scheduledAt']>().toEqualTypeOf<Date | null>();
    expectTypeOf<Email['tags']>().toEqualTypeOf<{ [key: string]: string }>();
    expectTypeOf<Email['recipients'][number]['failureReason']>().toEqualTypeOf<string | null>();
    expectTypeOf<Email>().not.toHaveProperty('reply_to');
  });

  it('types every server instant as Date: failingSince, cutoff and residual until too', () => {
    expectTypeOf<Sdk<components['schemas']['Webhook']>['failingSince']>().toEqualTypeOf<Date | null>();
    expectTypeOf<Sdk<components['schemas']['WebhookCreated']>['failingSince']>().toEqualTypeOf<Date | null>();
    expectTypeOf<Sdk<components['schemas']['PurgeRecord']>['cutoff']>().toEqualTypeOf<Date>();
    expectTypeOf<Sdk<components['schemas']['ErasureReceipt']>['residual'][number]['until']>().toEqualTypeOf<Date>();
  });

  it('SdkInput<W> accepts Date or string for date-times and keeps optional fields optional', () => {
    type Send = SdkInput<components['schemas']['SendEmailBody']>;
    expectTypeOf<Send['scheduledAt']>().toEqualTypeOf<Date | string | null | undefined>();
    expectTypeOf<{ from: string; to: string; subject: string }>().toMatchTypeOf<Send>();
    expectTypeOf<Send['privacy']>().toEqualTypeOf<{ storeContent?: boolean; tracking?: unknown; trackingConsent?: unknown } | undefined>();
  });
});
