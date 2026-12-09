// SPDX-License-Identifier: MIT
// Copyright (c) 2026 re@ch
//
// Cursor pagination (docs/11 §2.7). A paged list returns `{ object: 'list', data, has_more,
// next_cursor, prev_cursor }`; the SDK returns a Page with `nextPage()`, and the call is
// async-iterable across pages. Unpaged lists (`{ object: 'list', data }`, marked `list: 'unpaged'`
// in operations.ts) are plain results, not pages.

import type { OperationDef } from './generated/operations.ts';
import { APIPromise, type HttpClient, type RequestArgs, type WithResponse } from './http.ts';

/** One page of a list. Envelope fields of a newer API release are kept too, under their wire names. */
export interface Page<T> {
  object: 'list';
  data: T[];
  hasMore: boolean;
  /** Pass back unchanged to get the next (older) page; null on the last page. */
  nextCursor: string | null;
  prevCursor: string | null;
  /** The next page, or null when `hasMore` is false. */
  nextPage(): Promise<Page<T> | null>;
}

/** A list call: a Promise of the first page, async-iterable over every item of every page. */
export class PagePromise<T> extends APIPromise<Page<T>> implements AsyncIterable<T> {
  async *[Symbol.asyncIterator](): AsyncIterator<T> {
    let page: Page<T> | null = await this;
    while (page !== null) {
      yield* page.data;
      page = await page.nextPage();
    }
  }
}

interface ListBody<T> {
  object?: 'list';
  data?: T[];
  hasMore?: boolean;
  nextCursor?: string | null;
  prevCursor?: string | null;
}

/** The arguments of the page after `cursor`: the same filters, the cursor added, a new logical call. */
function argsAfter(op: OperationDef, args: RequestArgs, cursor: string): RequestArgs {
  // A caller's Idempotency-Key named the first call only; reusing it with another body would be refused.
  const { idempotencyKey: _first, ...options } = args.options ?? {};
  if (op.cursorIn === 'body') {
    return { ...args, body: { ...(args.body as object | undefined), cursor }, options };
  }
  return { ...args, query: { ...args.query, cursor }, options };
}

/** Calls a paged list operation. */
export function requestPage<T>(http: HttpClient, op: OperationDef, args: RequestArgs = {}): PagePromise<T> {
  if (op.list !== 'paged') throw new TypeError(`${op.operationId} is not a paged list operation`);
  const response = http.requestWithResponse<ListBody<T>>(op, args).then(({ data, response }): WithResponse<Page<T>> => {
    const hasMore = data?.hasMore === true;
    const nextCursor = data?.nextCursor ?? null;
    const page: Page<T> = {
      ...data,
      object: 'list',
      data: data?.data ?? [],
      hasMore,
      nextCursor,
      prevCursor: data?.prevCursor ?? null,
      nextPage: () => (hasMore && nextCursor !== null ? requestPage<T>(http, op, argsAfter(op, args, nextCursor)) : Promise.resolve(null)),
    };
    return { data: page, response };
  });
  return new PagePromise<T>(response);
}
