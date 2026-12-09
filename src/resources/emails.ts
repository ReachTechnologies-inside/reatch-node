// SPDX-License-Identifier: MIT
// Copyright (c) 2026 re@ch

import type { APIPromise, RequestOptions } from '../http.ts';
import type {
  Attachment,
  AttachmentList,
  Email,
  EmailCreated,
  EmailEventList,
  EmailList,
  EmailRecipientList,
  ListEmailEventsParams,
  ListEmailRecipientsParams,
  ListEmailsParams,
  RescheduleEmailBody,
  SearchEmailsBody,
  SendEmailBody,
} from '../generated/models.ts';
import type { HttpClient } from '../http.ts';
import type { PagePromise } from '../pagination.ts';
import { renderEmails, type ReactEmailField } from '../react.ts';
import { APIResource, call, callWith, page, type Item } from './resource.ts';

/** `emails.send`: an email; `react` (a React Email element) may stand in for `html`. */
export type SendEmailParams = SendEmailBody & ReactEmailField;

/** `reatch.emails.attachments` */
export class EmailAttachments extends APIResource {
  /** The attachments of an email (all of them: not paged). */
  list(id: string, options?: RequestOptions): APIPromise<AttachmentList> {
    return call(this, 'listEmailAttachments', { path: { id }, options });
  }

  /** One attachment, with a short-lived download URL. */
  get(id: string, attachmentId: string, options?: RequestOptions): APIPromise<Attachment> {
    return call(this, 'getEmailAttachment', { path: { id, attachment_id: attachmentId }, options });
  }
}

/** `reatch.emails.recipients` */
export class EmailRecipients extends APIResource {
  /** The recipients of an email and their delivery status. */
  list(id: string, params?: ListEmailRecipientsParams, options?: RequestOptions): PagePromise<Item<EmailRecipientList>> {
    return page(this, 'listEmailRecipients', { path: { id }, query: params, options });
  }
}

/** `reatch.emails.events` */
export class EmailEvents extends APIResource {
  /** The events of an email (sent, delivered, bounced, …). */
  list(id: string, params?: ListEmailEventsParams, options?: RequestOptions): PagePromise<Item<EmailEventList>> {
    return page(this, 'listEmailEvents', { path: { id }, query: params, options });
  }
}

/** `reatch.emails` */
export class Emails extends APIResource {
  readonly attachments: EmailAttachments;
  readonly recipients: EmailRecipients;
  readonly events: EmailEvents;

  constructor(http: HttpClient) {
    super(http);
    this.attachments = new EmailAttachments(http);
    this.recipients = new EmailRecipients(http);
    this.events = new EmailEvents(http);
  }

  /** Sends (or schedules) an email. */
  send(params: SendEmailParams, options?: RequestOptions): APIPromise<EmailCreated> {
    const body = renderEmails([params], 'emails.send').then(([email]) => email!);
    return callWith(this, 'sendEmail', body, options);
  }

  /** Lists emails, newest first; iterate the result to walk every page. */
  list(params?: ListEmailsParams, options?: RequestOptions): PagePromise<Item<EmailList>> {
    return page(this, 'listEmails', { query: params, options });
  }

  get(id: string, options?: RequestOptions): APIPromise<Email> {
    return call(this, 'getEmail', { path: { id }, options });
  }

  /** Reschedules a scheduled email. */
  update(id: string, params: RescheduleEmailBody, options?: RequestOptions): APIPromise<Email> {
    return call(this, 'updateEmail', { path: { id }, body: params, options });
  }

  /** Cancels a scheduled email. */
  cancel(id: string, options?: RequestOptions): APIPromise<Email> {
    return call(this, 'cancelEmail', { path: { id }, options });
  }

  /** Finds the emails sent to a recipient; iterate the result to walk every page. */
  search(params: SearchEmailsBody, options?: RequestOptions): PagePromise<Item<EmailList>> {
    return page(this, 'searchEmails', { body: params, options });
  }
}
