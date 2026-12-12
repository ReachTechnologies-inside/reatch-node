// SPDX-License-Identifier: MIT
// Copyright (c) 2026 re@ch
import { readFileSync } from 'node:fs';
import { describe, expect, expectTypeOf, it } from 'vitest';
import { operations, type OperationDef } from '../src/generated/operations.ts';
import { shapes } from '../src/generated/shapes.ts';
import type { components } from '../src/generated/types.ts';

const all: OperationDef[] = Object.values(operations);
const doc = JSON.parse(readFileSync(new URL('../openapi/openapi.json', import.meta.url), 'utf8'));
const pinned = readFileSync(new URL('../openapi/PINNED', import.meta.url), 'utf8');

describe('generated operations', () => {
  it('has one OperationDef per operationId of the pinned document', () => {
    const ids = Object.values(doc.paths as Record<string, Record<string, { operationId: string }>>).flatMap((item) =>
      Object.values(item).map((op) => op.operationId),
    );
    expect(Object.keys(operations).sort()).toEqual(ids.sort());
  });

  it('records the SDK method; only downloadAttachment and the operations not in the SDK yet have none', () => {
    expect(operations.sendEmail).toMatchObject({ method: 'POST', path: '/emails', sdkMethod: 'emails.send', requestShape: 'SendEmailBody', responseShape: 'EmailCreated' });
    expect(all.filter((op) => op.sdkMethod === null).map((op) => op.operationId).sort()).toEqual([
      'downloadAttachment',
      'getLog',
      'getMetrics',
      'getRetentionPreview',
      'listLogs',
    ]);
    expect(operations.setUpDomainDnsCloudflare.sdkMethod).toBe('domains.dnsSetup.cloudflare');
  });

  it('marks the four unpaged lists, and the paged ones with their cursor location', () => {
    expect(all.filter((op) => op.list === 'unpaged').map((op) => op.operationId).sort()).toEqual([
      'addSuppressions',
      'listEmailAttachments',
      'removeSuppressions',
      'sendBatch',
    ]);
    const paged = all.filter((op) => op.list === 'paged');
    // listLogs is paged but not in the SDK yet (sdkMethod null).
    expect(paged.map((op) => op.sdkMethod).filter((m) => m !== null).sort()).toEqual([
      'apiKeys.list',
      'domains.list',
      'emails.events.list',
      'emails.list',
      'emails.recipients.list',
      'emails.search',
      'privacy.purges.list',
      'privacy.requests.list',
      'suppressions.list',
      'webhooks.deliveries.attempts.list',
      'webhooks.deliveries.list',
      'webhooks.list',
    ]);
    expect(operations.searchEmails.cursorIn).toBe('body');
    expect(paged.filter((op) => op.cursorIn === 'query')).toHaveLength(12);
  });

  it('sends an Idempotency-Key on every POST and on nothing else', () => {
    for (const op of all) expect(op.idempotent, op.operationId).toBe(op.method === 'POST');
  });

  it('lists path parameters in path order and query styles', () => {
    expect(operations.listWebhookDeliveryAttempts.pathParams).toEqual(['id', 'delivery_id']);
    expect(operations.listEmails.query).toMatchObject({ tag: 'deepObject', limit: 'form', cursor: 'form' });
  });

  it('marks file downloads as binary', () => {
    expect(all.filter((op) => op.responseType === 'binary').map((op) => op.operationId).sort()).toEqual(['downloadAttachment', 'downloadPrivacyExport']);
  });

  it('names a shape for every request, response and query it refers to', () => {
    for (const op of all) {
      for (const id of [op.queryShape, op.requestShape, op.responseShape]) {
        if (id !== null) expect(shapes[id], `${op.operationId} → ${id}`).toBeDefined();
      }
    }
  });

  it('carries the pinned document hash in its header', () => {
    const sha = /sha256=([0-9a-f]{64})/.exec(pinned)![1];
    for (const file of ['operations.ts', 'shapes.ts', 'types.ts']) {
      expect(readFileSync(new URL(`../src/generated/${file}`, import.meta.url), 'utf8')).toContain(`sha256=${sha}`);
    }
  });
});

describe('generated shapes', () => {
  it('treats additionalProperties-only schemas as maps', () => {
    expect(shapes.SendEmailBody).toMatchObject({ kind: 'object', props: { tags: { kind: 'map' }, headers: { kind: 'map' }, scheduled_at: { kind: 'date' } } });
    expect(shapes['listEmails:query']).toMatchObject({ props: { tag: { kind: 'map' }, created_after: { kind: 'date' } } });
  });

  it('merges the props of every webhook event type into WebhookEvent', () => {
    const event = shapes.WebhookEvent!;
    expect(event.kind).toBe('object');
    const data = (event as { props: Record<string, { kind: string; props?: Record<string, unknown> }> }).props.data!;
    expect(Object.keys(data.props!)).toEqual(expect.arrayContaining(['email_id', 'bounce', 'delay', 'failure', 'tags', 'webhook_id', 'completed_at']));
    expect(data.props!.tags).toEqual({ kind: 'map' });
  });

  it('types the 17 webhook event types as a union discriminated on type', () => {
    const types = Object.keys(doc.components.schemas.WebhookEvent.discriminator.mapping);
    expect(types).toHaveLength(17);
    expectTypeOf<components['schemas']['WebhookEvent']['type']>().toEqualTypeOf<
      | 'email.scheduled'
      | 'email.sent'
      | 'email.delivered'
      | 'email.delivery_delayed'
      | 'email.bounced'
      | 'email.complained'
      | 'email.failed'
      | 'email.suppressed'
      | 'email.canceled'
      | 'domain.created'
      | 'domain.updated'
      | 'domain.deleted'
      | 'suppression.added'
      | 'suppression.removed'
      | 'account.usage_threshold'
      | 'privacy.request.completed'
      | 'webhook.test'
    >();
  });
});

describe('generated models', () => {
  const models = readFileSync(new URL('../src/generated/models.ts', import.meta.url), 'utf8');

  it('exports query parameter types only for operations the SDK exposes (phase ≤ 1, with a method)', () => {
    const exported = [...models.matchAll(/^export type (\w+Params) =/gm)].map((m) => m[1]);
    const expected = all
      .filter((op) => op.queryShape !== null && op.sdkMethod !== null && op.phase !== null && op.phase <= 1)
      .map((op) => `${op.operationId[0]!.toUpperCase()}${op.operationId.slice(1)}Params`);
    expect(exported.sort()).toEqual(expected.sort());
    expect(exported).not.toContain('DownloadAttachmentParams');
  });
});
