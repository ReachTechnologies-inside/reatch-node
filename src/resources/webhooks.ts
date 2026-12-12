// SPDX-License-Identifier: MIT
// Copyright (c) 2026 re@ch

import type { APIPromise, HttpClient, RequestOptions } from '../http.ts';
import type {
  CreateWebhookBody,
  ListWebhookDeliveriesParams,
  ListWebhookDeliveryAttemptsParams,
  ListWebhooksParams,
  UpdateWebhookBody,
  Webhook,
  WebhookAttemptList,
  WebhookCreated,
  WebhookDeleted,
  WebhookDelivery,
  WebhookDeliveryList,
  WebhookEvent,
  WebhookList,
  WebhookSecretRotated,
} from '../generated/models.ts';
import type { PagePromise } from '../pagination.ts';
import { verifyWebhook, type UnknownWebhookEvent, type VerifyWebhookParams } from '../webhooks.ts';
import { APIResource, call, page, type Item } from './resource.ts';

/** `reatch.webhooks.deliveries.attempts` */
export class WebhookDeliveryAttempts extends APIResource {
  /** The HTTP attempts of one delivery. */
  list(id: string, deliveryId: string, params?: ListWebhookDeliveryAttemptsParams, options?: RequestOptions): PagePromise<Item<WebhookAttemptList>> {
    return page(this, 'listWebhookDeliveryAttempts', { path: { id, delivery_id: deliveryId }, query: params, options });
  }
}

/** `reatch.webhooks.deliveries` */
export class WebhookDeliveries extends APIResource {
  readonly attempts: WebhookDeliveryAttempts;

  constructor(http: HttpClient) {
    super(http);
    this.attempts = new WebhookDeliveryAttempts(http);
  }

  list(id: string, params?: ListWebhookDeliveriesParams, options?: RequestOptions): PagePromise<Item<WebhookDeliveryList>> {
    return page(this, 'listWebhookDeliveries', { path: { id }, query: params, options });
  }

  get(id: string, deliveryId: string, options?: RequestOptions): APIPromise<WebhookDelivery> {
    return call(this, 'getWebhookDelivery', { path: { id, delivery_id: deliveryId }, options });
  }

  /** Sends the delivery's event again. */
  replay(id: string, deliveryId: string, options?: RequestOptions): APIPromise<WebhookDelivery> {
    return call(this, 'replayWebhookDelivery', { path: { id, delivery_id: deliveryId }, options });
  }
}

/** `reatch.webhooks` */
export class Webhooks extends APIResource {
  readonly deliveries: WebhookDeliveries;

  constructor(http: HttpClient) {
    super(http);
    this.deliveries = new WebhookDeliveries(http);
  }

  /** Creates an endpoint; its signing secret is in the result, once. */
  create(params: CreateWebhookBody, options?: RequestOptions): APIPromise<WebhookCreated> {
    return call(this, 'createWebhook', { body: params, options });
  }

  list(params?: ListWebhooksParams, options?: RequestOptions): PagePromise<Item<WebhookList>> {
    return page(this, 'listWebhooks', { query: params, options });
  }

  get(id: string, options?: RequestOptions): APIPromise<Webhook> {
    return call(this, 'getWebhook', { path: { id }, options });
  }

  update(id: string, params: UpdateWebhookBody, options?: RequestOptions): APIPromise<Webhook> {
    return call(this, 'updateWebhook', { path: { id }, body: params, options });
  }

  delete(id: string, options?: RequestOptions): APIPromise<WebhookDeleted> {
    return call(this, 'deleteWebhook', { path: { id }, options });
  }

  /** Issues a new signing secret; the old one keeps signing alongside it for a while (rotation). */
  rotateSecret(id: string, options?: RequestOptions): APIPromise<WebhookSecretRotated> {
    return call(this, 'rotateWebhookSecret', { path: { id }, options });
  }

  /** Sends a `webhook.test` event to the endpoint. */
  test(id: string, options?: RequestOptions): APIPromise<WebhookDelivery> {
    return call(this, 'testWebhook', { path: { id }, options });
  }

  /**
   * Verifies a webhook request locally (Standard Webhooks signature, 5-minute tolerance) and returns
   * its event; throws `WebhookVerificationError`. No API key or request is needed.
   *
   * ```ts
   * const event = reatch.webhooks.verify({ payload: rawBody, headers: request.headers, secret: process.env.REATCH_WEBHOOK_SECRET! });
   * if (isKnownEvent(event)) {
   *   switch (event.type) {
   *     case 'email.bounced': console.log(event.data.bounce.type); break;
   *   }
   * } // else an event type newer than this SDK: it is returned, not refused
   * ```
   */
  verify(params: VerifyWebhookParams): WebhookEvent | UnknownWebhookEvent {
    return verifyWebhook(params);
  }
}
