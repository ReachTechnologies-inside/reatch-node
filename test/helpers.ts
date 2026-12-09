// SPDX-License-Identifier: MIT
// Copyright (c) 2026 re@ch
//
// A scripted fake `fetch`: each call plays the next step and is recorded. No network.

export interface RecordedRequest {
  method: string;
  url: string;
  path: string;
  query: URLSearchParams;
  headers: Headers;
  body: string | null;
  json: unknown;
}

export type Step =
  | { status: number; body?: unknown; headers?: Record<string, string> }
  | { networkError: true }
  /** Never answers; rejects with the signal's reason when the request is aborted. */
  | { hang: true }
  /** Answers with a body stream that errors while it is read. */
  | { status: number; brokenBody: true };

export function jsonResponse(status: number, body: unknown, headers: Record<string, string> = {}): Response {
  return new Response(typeof body === 'string' ? body : JSON.stringify(body), {
    status,
    headers: { 'content-type': typeof body === 'string' ? 'text/html' : 'application/json', ...headers },
  });
}

export function fakeFetch(steps: Step[]) {
  const requests: RecordedRequest[] = [];
  let next = 0;
  const fetch = async (input: string | URL | Request, init: RequestInit = {}): Promise<Response> => {
    const url = new URL(String(input));
    const body = typeof init.body === 'string' ? init.body : null;
    requests.push({
      method: init.method ?? 'GET',
      url: url.toString(),
      path: url.pathname,
      query: url.searchParams,
      headers: new Headers(init.headers),
      body,
      json: body === null ? undefined : JSON.parse(body),
    });
    const step = steps[next++];
    if (!step) throw new Error(`unexpected request ${init.method} ${url}`);
    const signal = init.signal;
    if (signal?.aborted) throw signal.reason;
    if ('networkError' in step) throw new TypeError('fetch failed');
    if ('hang' in step) {
      return new Promise<Response>((_, reject) => {
        signal?.addEventListener('abort', () => reject(signal.reason), { once: true });
      });
    }
    if ('brokenBody' in step) {
      const stream = new ReadableStream({
        start(controller) {
          controller.enqueue(new TextEncoder().encode('{"object":'));
          controller.error(new TypeError('terminated'));
        },
      });
      return new Response(stream, { status: step.status, headers: { 'content-type': 'application/json' } });
    }
    return jsonResponse(step.status, step.body ?? {}, step.headers);
  };
  return { fetch: fetch as typeof globalThis.fetch, requests };
}

export function apiError(type: string, code: string, extra: Record<string, unknown> = {}) {
  return {
    error: {
      type,
      code,
      message: `${code} happened.`,
      param: null,
      details: [],
      request_id: 'req_01jfzb00000000000000000001',
      docs_url: `https://docs.reatch.eu/errors/${code}`,
      ...extra,
    },
  };
}

export const EMAIL_CREATED = {
  object: 'email',
  id: '4f0c6a52-1d1e-4b8e-9a51-0d6c1f0b7e21',
  status: 'queued',
  scheduled_at: null,
  created_at: '2026-12-09T10:00:00Z',
};

export const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

/** Records the delays the HTTP core asks for instead of waiting. */
export function recordingSleep() {
  const delays: number[] = [];
  const sleep = async (ms: number) => {
    delays.push(ms);
  };
  return { sleep, delays };
}
