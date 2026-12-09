// SPDX-License-Identifier: MIT
// Copyright (c) 2026 re@ch
//
// What every resource shares: the client's HTTP core (kept private, so a resource's public surface is
// its methods) and the typed call helpers. The helpers are typed by operationId from the generated
// wire types, so a resource method whose declared parameter or result type does not match the API
// document fails to compile.

import type { Sdk, SdkInput } from '../convert.ts';
import { APIPromise, type HttpClient, type RequestOptions } from '../http.ts';
import { operations, type OperationId } from '../generated/operations.ts';
import type { operations as WireOperations } from '../generated/types.ts';
import { requestPage, type PagePromise } from '../pagination.ts';

type JsonOf<R> = R extends { content: { 'application/json': infer J } } ? J : never;
type Responses<Id extends OperationId> = WireOperations[Id]['responses'];

/** The SDK form of an operation's 2xx JSON body. */
export type Result<Id extends OperationId> = Sdk<JsonOf<Responses<Id>[Extract<keyof Responses<Id>, 200 | 201 | 202>]>>;
/** The SDK form of an operation's JSON request body. */
export type Body<Id extends OperationId> = SdkInput<JsonOf<NonNullable<WireOperations[Id]['requestBody']>>>;
/** The SDK form of an operation's query parameters. */
export type Query<Id extends OperationId> = SdkInput<NonNullable<WireOperations[Id]['parameters']['query']>>;
/** The item type of a list. */
export type Item<List> = List extends { data: readonly (infer I)[] } ? I : never;

interface CallArgs<Id extends OperationId> {
  path?: Record<string, string>;
  query?: Query<Id>;
  body?: Body<Id>;
  options?: RequestOptions | undefined;
}

let httpOfResource: (resource: APIResource) => HttpClient;

/** A group of API methods (`reatch.emails`, `reatch.webhooks.deliveries`, …). */
export class APIResource {
  readonly #http: HttpClient;

  static {
    httpOfResource = (resource) => resource.#http;
  }

  constructor(http: HttpClient) {
    this.#http = http;
  }
}

/** Calls an operation that returns one JSON result. */
export function call<Id extends OperationId>(resource: APIResource, id: Id, args: CallArgs<Id> = {}): APIPromise<Result<Id>> {
  return httpOfResource(resource).request<Result<Id>>(operations[id], args);
}

/** Calls an operation whose JSON body is only known once `body` (e.g. React rendering) resolves. */
export function callWith<Id extends OperationId>(resource: APIResource, id: Id, body: Promise<Body<Id>>, options: RequestOptions | undefined): APIPromise<Result<Id>> {
  const http = httpOfResource(resource);
  return new APIPromise<Result<Id>>(body.then((resolved) => http.requestWithResponse<Result<Id>>(operations[id], { body: resolved, options })));
}

/** Calls an operation that returns a file. */
export function download(resource: APIResource, id: OperationId, args: { path?: Record<string, string>; options?: RequestOptions | undefined }): APIPromise<Uint8Array> {
  const op = operations[id];
  if (op.responseType !== 'binary') throw new TypeError(`${id} does not return a file`);
  return httpOfResource(resource).request<Uint8Array>(op, args);
}

/** Calls a paged list operation. */
export function page<Id extends OperationId>(resource: APIResource, id: Id, args: CallArgs<Id> = {}): PagePromise<Item<Result<Id>>> {
  return requestPage<Item<Result<Id>>>(httpOfResource(resource), operations[id], args);
}
