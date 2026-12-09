// SPDX-License-Identifier: MIT
// Copyright (c) 2026 re@ch

import type { APIPromise, HttpClient, RequestOptions } from '../http.ts';
import type {
  CreateErasureBody,
  CreateExportBody,
  CreateObjectionBody,
  CreateRestrictionBody,
  ListPrivacyPurgesParams,
  ListPrivacyRequestsParams,
  PrivacyErasure,
  PrivacyExport,
  PrivacyObjection,
  PrivacyRequest,
  PrivacyRequestList,
  PurgeRecordList,
  Restriction,
  RetentionPolicy,
  SubjectSearch,
  SubjectSearchBody,
  UpdateRetentionBody,
} from '../generated/models.ts';
import type { PagePromise } from '../pagination.ts';
import { APIResource, call, download, page, type Item } from './resource.ts';

/** `reatch.privacy.erasures` */
export class PrivacyErasures extends APIResource {
  create(params: CreateErasureBody, options?: RequestOptions): APIPromise<PrivacyRequest> {
    return call(this, 'createPrivacyErasure', { body: params, options });
  }

  get(id: string, options?: RequestOptions): APIPromise<PrivacyErasure> {
    return call(this, 'getPrivacyErasure', { path: { id }, options });
  }
}

/** `reatch.privacy.exports` */
export class PrivacyExports extends APIResource {
  create(params: CreateExportBody, options?: RequestOptions): APIPromise<PrivacyRequest> {
    return call(this, 'createPrivacyExport', { body: params, options });
  }

  get(id: string, options?: RequestOptions): APIPromise<PrivacyExport> {
    return call(this, 'getPrivacyExport', { path: { id }, options });
  }

  /** The export file (JSON or CSV, as requested), as bytes: `new TextDecoder().decode(file)` for the text. */
  download(id: string, options?: RequestOptions): APIPromise<Uint8Array> {
    return download(this, 'downloadPrivacyExport', { path: { id }, options });
  }
}

/** `reatch.privacy.objections` */
export class PrivacyObjections extends APIResource {
  create(params: CreateObjectionBody, options?: RequestOptions): APIPromise<PrivacyObjection> {
    return call(this, 'createPrivacyObjection', { body: params, options });
  }
}

/** `reatch.privacy.purges` */
export class PrivacyPurges extends APIResource {
  list(params?: ListPrivacyPurgesParams, options?: RequestOptions): PagePromise<Item<PurgeRecordList>> {
    return page(this, 'listPrivacyPurges', { query: params, options });
  }
}

/** `reatch.privacy.requests` */
export class PrivacyRequests extends APIResource {
  list(params?: ListPrivacyRequestsParams, options?: RequestOptions): PagePromise<Item<PrivacyRequestList>> {
    return page(this, 'listPrivacyRequests', { query: params, options });
  }
}

/** `reatch.privacy.restrictions` */
export class PrivacyRestrictions extends APIResource {
  create(params: CreateRestrictionBody, options?: RequestOptions): APIPromise<Restriction> {
    return call(this, 'createPrivacyRestriction', { body: params, options });
  }

  /** Lifts a restriction. */
  delete(id: string, options?: RequestOptions): APIPromise<Restriction> {
    return call(this, 'deletePrivacyRestriction', { path: { id }, options });
  }
}

/** `reatch.privacy.retention` */
export class PrivacyRetention extends APIResource {
  get(options?: RequestOptions): APIPromise<RetentionPolicy> {
    return call(this, 'getRetentionPolicy', { options });
  }

  update(params: UpdateRetentionBody, options?: RequestOptions): APIPromise<RetentionPolicy> {
    return call(this, 'updateRetentionPolicy', { body: params, options });
  }
}

/** `reatch.privacy.subjects` */
export class PrivacySubjects extends APIResource {
  /** Finds what the account holds about one data subject. */
  search(params: SubjectSearchBody, options?: RequestOptions): APIPromise<SubjectSearch> {
    return call(this, 'searchPrivacySubjects', { body: params, options });
  }
}

/** `reatch.privacy`: data-subject requests and retention. */
export class Privacy extends APIResource {
  readonly erasures: PrivacyErasures;
  readonly exports: PrivacyExports;
  readonly objections: PrivacyObjections;
  readonly purges: PrivacyPurges;
  readonly requests: PrivacyRequests;
  readonly restrictions: PrivacyRestrictions;
  readonly retention: PrivacyRetention;
  readonly subjects: PrivacySubjects;

  constructor(http: HttpClient) {
    super(http);
    this.erasures = new PrivacyErasures(http);
    this.exports = new PrivacyExports(http);
    this.objections = new PrivacyObjections(http);
    this.purges = new PrivacyPurges(http);
    this.requests = new PrivacyRequests(http);
    this.restrictions = new PrivacyRestrictions(http);
    this.retention = new PrivacyRetention(http);
    this.subjects = new PrivacySubjects(http);
  }
}
