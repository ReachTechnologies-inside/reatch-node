// SPDX-License-Identifier: MIT
// Copyright (c) 2026 re@ch

import type { APIPromise, HttpClient, RequestOptions } from '../http.ts';
import type {
  CloudflareSetupBody,
  CreateDomainBody,
  DnsSetup,
  Domain,
  DomainDeleted,
  DomainList,
  DomainVerifyAccepted,
  ListDomainsParams,
  UpdateDomainBody,
} from '../generated/models.ts';
import type { PagePromise } from '../pagination.ts';
import { APIResource, call, page, type Item } from './resource.ts';

/** `reatch.domains.dnsSetup`: automatic DNS set-up at the customer's DNS host. */
export class DomainDnsSetup extends APIResource {
  /** Creates the domain's DNS records in a Cloudflare zone with the customer's API token. */
  cloudflare(id: string, params: CloudflareSetupBody, options?: RequestOptions): APIPromise<DnsSetup> {
    return call(this, 'setUpDomainDnsCloudflare', { path: { id }, body: params, options });
  }
}

/** `reatch.domains` */
export class Domains extends APIResource {
  readonly dnsSetup: DomainDnsSetup;

  constructor(http: HttpClient) {
    super(http);
    this.dnsSetup = new DomainDnsSetup(http);
  }

  create(params: CreateDomainBody, options?: RequestOptions): APIPromise<Domain> {
    return call(this, 'createDomain', { body: params, options });
  }

  list(params?: ListDomainsParams, options?: RequestOptions): PagePromise<Item<DomainList>> {
    return page(this, 'listDomains', { query: params, options });
  }

  get(id: string, options?: RequestOptions): APIPromise<Domain> {
    return call(this, 'getDomain', { path: { id }, options });
  }

  update(id: string, params: UpdateDomainBody, options?: RequestOptions): APIPromise<Domain> {
    return call(this, 'updateDomain', { path: { id }, body: params, options });
  }

  delete(id: string, options?: RequestOptions): APIPromise<DomainDeleted> {
    return call(this, 'deleteDomain', { path: { id }, options });
  }

  /** Starts a verification of the domain's DNS records now. */
  verify(id: string, options?: RequestOptions): APIPromise<DomainVerifyAccepted> {
    return call(this, 'verifyDomain', { path: { id }, options });
  }
}
