# @reatch/sdk

The official Node.js and TypeScript library for the [re@ch](https://reatch.eu) email API.

```ts
import { Reatch } from '@reatch/sdk';
const reatch = new Reatch(process.env.REATCH_API_KEY);
await reatch.emails.send({ from: 'Lena <lena@acme.eu>', to: 'jonas@example.de', subject: 'Your invoice', html: '<p>Thanks for your order.</p>' });
```

- Zero runtime dependencies. ESM and CommonJS, with TypeScript types for every request, response and webhook event.
- Retries with backoff, an idempotency key on every POST, per-attempt timeouts, typed errors, auto-pagination and webhook verification are built in.
- Runs on Node.js 22 or later, Bun and Deno (all three are tested in CI). Other runtimes with a global `fetch`, such as edge workers, are supported when you pass the key explicitly (not tested in CI yet).
- No telemetry: the library sends nothing anywhere except the API you configure.

Documentation: [Quickstart for TypeScript](https://docs.reatch.eu/quickstart/typescript). Moving from another provider? See the [migration guide](https://docs.reatch.eu/migrate/resend).

## Install

```sh
npm install @reatch/sdk
```

## Configuration

```ts
import { Reatch } from '@reatch/sdk';

// The key: the argument, else REATCH_API_KEY.
const reatch = new Reatch(process.env.REATCH_API_KEY);

// Every option, with its default.
const custom = new Reatch('rch_test_…', {
  baseUrl: 'https://api.reatch.eu', // else REATCH_BASE_URL, else https://api.reatch.eu
  timeout: 30_000,                  // milliseconds per attempt
  maxRetries: 2,                    // retries after the first attempt (3 attempts in total); 0 disables them
  fetch: globalThis.fetch,          // your own fetch (a proxy agent, tests)
});

console.log(reatch.mode, custom.mode); // 'live' for rch_live_ keys, 'test' for rch_test_ keys
```

| Setting | Argument | Environment | Default |
|---|---|---|---|
| API key | `new Reatch(key)` | `REATCH_API_KEY` | none: the first call throws `ConfigurationError`, naming the variable, before anything is sent |
| Base URL | `baseUrl` | `REATCH_BASE_URL` | `https://api.reatch.eu` |
| Timeout | `timeout` | | 30 000 ms per attempt |
| Retries | `maxRetries` | | 2 |

- The base URL is the API **origin**, optionally with a path prefix, **without the version**. The library always appends `/v1`, once. Trailing slashes are removed first, so `https://proxy.internal/reatch/` sends to `https://proxy.internal/reatch/v1/emails`. A base URL that already ends in `/v1` still gets `/v1` appended (`…/v1/v1/emails`), so leave the version out.
- The two environment variables are read when the client is created, not when the module is imported. No other variable is read.
- The mode (live or test) comes from the key prefix and changes no behaviour.

## Sending

```ts
import { Reatch } from '@reatch/sdk';

const reatch = new Reatch();

const sent = await reatch.emails.send(
  {
    from: 'Lena <lena@acme.eu>',
    to: ['jonas@example.de'],
    subject: 'Your invoice',
    html: '<p>Thanks for your order.</p>',
    tags: { category: 'invoice', order_ref: 'A-1042' },
    scheduledAt: new Date(Date.now() + 3_600_000),
    privacy: { storeContent: false },
  },
  { idempotencyKey: 'invoice-1042' },
);
console.log(sent.id);

const batch = await reatch.batch.send({
  emails: [
    { from: 'Lena <lena@acme.eu>', to: 'jonas@example.de', subject: 'Your invoice', html: '<p>Order 1042</p>' },
    { from: 'Lena <lena@acme.eu>', to: 'mia@example.at', subject: 'Your invoice', html: '<p>Order 1043</p>' },
  ],
  validation: 'permissive', // the valid emails are created; each invalid one gets its error in its place
});
console.log(batch.data.length);
```

Fields are `camelCase` (`replyTo`, `scheduledAt`) and converted to the API's `snake_case`. The keys of maps (`tags`, `headers`) are sent exactly as you wrote them. Date-times are returned as `Date`; you may pass a `Date` or an RFC 3339 string.

Each resource group of the API is a property of the client: `emails` (with `attachments`, `recipients`, `events`), `batch`, `domains` (with `dnsSetup`), `apiKeys`, `webhooks` (with `deliveries`), `suppressions`, `privacy` and `usage`. A method takes the path parameters first, then the body or query object, then the request options:

```ts
import { Reatch } from '@reatch/sdk';

const reatch = new Reatch();

const domain = await reatch.domains.create({ name: 'mail.acme.eu' });
await reatch.domains.verify(domain.id);

const email = await reatch.emails.get('0b5c9f9e-6b0a-4c1e-9a43-0d4cbbd1f9a7', { timeout: 5_000 });
console.log(email.status, email.createdAt.toISOString());
```

Every request, response and event type is exported: `import type { Email, Domain, WebhookEvent } from '@reatch/sdk'`.

## Calling any operation

`reatch.request()` calls any path with a request in wire form (snake_case names, dates as strings) and gives the answer back untouched, with no name or date conversion in either direction:

```ts
import { Reatch } from '@reatch/sdk';

const reatch = new Reatch();

const failed = await reatch.request('GET', '/emails', { query: { status: 'failed' } });
const sent = await reatch.request('POST', '/emails', { body: { from: 'lena@acme.eu', to: ['jonas@example.de'], subject: 'Hi', text: 'Hi' } });
```

The path starts with `/` and sits below the base URL; encode path segments yourself. In `query`, arrays are repeated (`to=a&to=b`) and plain objects are sent as `tag[k]=v`, and `Date` values are sent as ISO 8601 UTC (the only conversion). The result is the parsed JSON, `null` for an empty body, or a `Uint8Array` for a body that is not JSON. Retries, the automatic `Idempotency-Key` on POST, timeouts, typed errors and `.withResponse()` work as for the other methods.

## Errors

Every method throws on failure, so a forgotten error check cannot look like a successful send. Every error extends `ReatchError`.

| Class | When |
|---|---|
| `InvalidRequestError` | `invalid_request_error`: the request was refused as sent (400, 413, 422, …) |
| `AuthenticationError` | `authentication_error`: the key is missing, invalid or revoked |
| `PermissionDeniedError` | `permission_error`: the key may not do this |
| `NotFoundError` | `not_found_error` |
| `ConflictError` | `conflict_error` |
| `RateLimitError` | `rate_limit_error`, with `retryAfter` (seconds, or `null`) |
| `SendRateRestrictedError` | a `RateLimitError` with code `send_rate_restricted`, with `tier`, `window` and `limit` |
| `QuotaExceededError` | a `RateLimitError` with code `daily_quota_exceeded` or `monthly_quota_exceeded`, with `period` (`daily` or `monthly`) |
| `ApiError` | `api_error`, and a response that is not JSON (code `invalid_response`) |
| `ConnectionError` | the network failed on every attempt |
| `TimeoutError` | the last attempt timed out |
| `ConfigurationError` | a missing key or an invalid option, before anything is sent |
| `WebhookVerificationError` | `webhooks.verify` refused the message |
| `ReactRenderError` | a `react` email could not be rendered (see [React Email](#react-email)) |
| `ReatchError` | an error `type` newer than this version of the library |

API errors carry `status`, `type`, `code`, `message`, `param`, `details`, `requestId`, `docsUrl` and the response `headers`. Branch on `code`:

```ts
import { InvalidRequestError, RateLimitError, Reatch, SendRateRestrictedError } from '@reatch/sdk';

const reatch = new Reatch();
const email = { from: 'Lena <lena@acme.eu>', to: 'jonas@example.de', subject: 'Your invoice', html: '<p>Order 1042</p>' };

try {
  await reatch.emails.send(email);
} catch (error) {
  if (error instanceof SendRateRestrictedError) {
    // A limit of your sending tier: frees up later, often in minutes or hours.
    await queueForLater(email, error.retryAfter ?? 3600);
  } else if (error instanceof RateLimitError) {
    console.error(`rate limited (${error.code}), retry after ${error.retryAfter} s`);
  } else if (error instanceof InvalidRequestError && error.code === 'parameter_invalid') {
    console.error(`invalid ${error.param}: ${error.message} (request ${error.requestId})`);
  } else {
    throw error;
  }
}
```

## Retries

A failed attempt is retried up to `maxRetries` times (default 2) with exponential backoff and full jitter: a random wait between 0 and `min(8 s, 0.5 s × 2^attempt)`.

| Retried | Not retried |
|---|---|
| Network errors and per-attempt timeouts | Any other 4xx |
| `408` | `429 daily_quota_exceeded` and `monthly_quota_exceeded`: never, because waiting does not help |
| `409` with code `idempotency_request_in_progress` or `resource_locked` | `429 rate_limited` and `send_rate_restricted` with a `Retry-After` over 60 s: thrown at once, with `retryAfter` set |
| `429 rate_limited` and `429 send_rate_restricted`, only with a `Retry-After` of 60 s or less, or with none (then the backoff applies) | A `429` with any other code |
| `500`, `502`, `503`, `504` | Errors raised before sending (a missing key, an invalid option, React rendering) |

- When a retried response carries a `Retry-After` of 60 seconds or less (in seconds or as an HTTP date), the library waits that long instead of the backoff.
- The 60-second ceiling matters for `send_rate_restricted`: a sending-tier limit often frees up only minutes or hours later, and waiting that long would hang your own request. You get the typed error and decide (queue the email, show a message).
- `maxRetries` and `timeout` can also be set per request. A call takes at most `(maxRetries + 1) × timeout` plus the waits between attempts.

## Idempotency

Every POST carries an `Idempotency-Key`. The library generates one (a UUIDv4) per call and sends the same key on every retry of that call, so a network failure after the API accepted an email never sends it twice.

Pass your own key, for example a business id, to deduplicate across processes and restarts; it is sent verbatim. When the API answers with the stored response of an earlier call with the same key, `idempotentReplayed` is `true` in the response metadata:

```ts
import { Reatch } from '@reatch/sdk';

const reatch = new Reatch();

const { data, response } = await reatch.emails
  .send({ from: 'Lena <lena@acme.eu>', to: 'jonas@example.de', subject: 'Your invoice', html: '<p>Order 1042</p>' }, { idempotencyKey: 'invoice-1042' })
  .withResponse();
console.log(data.id, response.status, response.requestId, response.idempotentReplayed);
console.log(response.headers.get('RateLimit-Remaining'));
```

`.withResponse()` works on every method. It gives the HTTP status, the request id (quote it to support), the replay flag and every response header, including the rate-limit and quota headers.

## Timeouts and cancellation

The timeout applies to each attempt (default 30 s); an attempt that times out is retried like a network error. Pass an `AbortSignal` to cancel a call: it rejects with the signal's reason and is not retried.

```ts
import { Reatch } from '@reatch/sdk';

const reatch = new Reatch(undefined, { timeout: 10_000 });

const domains = await reatch.domains.list({ limit: 10 }, { signal: AbortSignal.timeout(2_000), timeout: 5_000, maxRetries: 0 });
console.log(domains.data.length);
```

## Pagination

A list method returns its first page (`data`, `hasMore`, `nextCursor`, `prevCursor`, `nextPage()`). Iterate it with `for await` to walk every item of every page:

```ts
import { Reatch, type Page, type Suppression } from '@reatch/sdk';

const reatch = new Reatch();

for await (const email of reatch.emails.list({ lastEvent: 'bounced', limit: 100 })) {
  console.log(email.id, email.to);
}

let page: Page<Suppression> | null = await reatch.suppressions.list({ limit: 50 });
while (page) {
  console.log(page.data.map((suppression) => suppression.reason));
  page = await page.nextPage(); // null after the last page
}
```

Each next page is requested with the cursor the API returned, unchanged, and the same filters.

## Webhooks

`reatch.webhooks.verify` checks a webhook request locally, with no API call and no key: the [Standard Webhooks](https://www.standardwebhooks.com/) signature (HMAC-SHA256, compared in constant time; every `v1,` signature in the header is tried, so a secret rotation works) and the timestamp (within 5 minutes by default; `toleranceSeconds` changes it). It returns the typed event, or throws `WebhookVerificationError`.

Pass the **raw body** exactly as received (a string, `Buffer`, `Uint8Array` or `ArrayBuffer`), never JSON that was parsed and serialised again. `headers` may be a Fetch `Headers` or a plain object such as Node's `req.headers`.

```ts
import { Reatch, WebhookVerificationError } from '@reatch/sdk';

const reatch = new Reatch();

export async function handleWebhook(request: Request): Promise<Response> {
  const payload = await request.text(); // the raw body
  let event;
  try {
    event = reatch.webhooks.verify({ payload, headers: request.headers, secret: process.env.REATCH_WEBHOOK_SECRET! });
  } catch (error) {
    if (error instanceof WebhookVerificationError) return new Response('invalid signature', { status: 400 });
    throw error;
  }

  switch (event.type) {
    case 'email.bounced':
      console.log(event.data.recipient, event.data.bounce.type); // typed for this event
      break;
    case 'email.delivered':
      console.log(event.data.emailId);
      break;
    default:
      // Keep a default branch, even in an exhaustive switch: an event type newer than this version
      // of the library is returned (typed as UnknownWebhookEvent in the docs), not refused.
      console.log('unhandled event', event.type);
  }
  return new Response(null, { status: 204 });
}
```

The returned type is the union of the event types this version knows, so `event.data` narrows on `event.type`. An event of a newer type still verifies and is returned with the same envelope; `UnknownWebhookEvent` describes it. The payload is not validated against a schema, and fields the library does not know are kept under their wire names.

`REATCH_WEBHOOK_SECRET` is your own variable; the library does not read it.

## React Email

An email may carry `react`, a [React Email](https://react.email) element, instead of `html`. The library renders it before sending with `@react-email/render`, an optional peer dependency that is loaded only when `react` is used:

```sh
npm install @react-email/render
```

```tsx
import { Reatch } from '@reatch/sdk';
import { InvoiceEmail } from './emails/invoice';

const reatch = new Reatch();

await reatch.emails.send({
  from: 'Lena <lena@acme.eu>',
  to: 'jonas@example.de',
  subject: 'Your invoice',
  react: <InvoiceEmail number={1042} />,
});
```

- The library sets `html`, and also `text` (the plain-text render) unless you gave `text`. The API never receives `react`.
- `emails.send` and each email of `batch.send` accept `react`.
- `react` together with `html` throws `ReactRenderError` before any request. So does a missing `@react-email/render` (the message has the install command) or a component that throws (with `cause`).
- Rendering happens once per call, so a retry sends the same body under the same idempotency key.

## Development

```sh
npm ci
npm run gen:check   # src/generated matches the pinned OpenAPI document (openapi/openapi.json)
npm run typecheck
npm test            # unit tests, package contents, README examples
npm run build       # dist/: ESM, CommonJS and types
npm run coverage    # every API operation has its method, and every method an operation
```

`npm run pin-openapi -- --from <api-v1.N tag or a platform openapi.json>` pins a new API document; then `npm run gen` regenerates the types.

The conformance suite (`reatch-sdk-conformance`) drives `conformance/harness.ts` through the scenarios that every re@ch SDK must pass. With both repositories side by side:

```sh
cd ../reatch-sdk-conformance && npm ci
npx reatch-conformance run --harness "node --experimental-strip-types ../reatch-node/conformance/harness.ts"
npx reatch-conformance run --harness "bun ../reatch-node/conformance/harness.ts"
npx reatch-conformance run --harness "deno run -A ../reatch-node/conformance/harness.ts"
```

CI (`.github/workflows/ci.yml`) runs all of this on Node 22 and 24, and the conformance suite on Bun and Deno. The conformance repository is checked out with the `CONFORMANCE_READ_TOKEN` secret (read access to it); without the secret the conformance steps are skipped with a notice. The Bun and Deno jobs do not fail the build until the repository variable `RUNTIMES_BLOCKING` is `true`.

## Releasing

Releases are off until a maintainer enables them. `.github/workflows/release.yml` has two switches:

| Switch | Turns on |
|---|---|
| Repository variable `RELEASE_ENABLED=true` | **release-please** on every push to `main`: it opens or updates a release pull request from the conventional commits (the version in `package.json` and `src/version.ts`, `CHANGELOG.md`), and creates the tag and GitHub release when that pull request is merged. |
| Repository variable `PUBLISH_ENABLED=true` | **npm publish** of a version that has a GitHub release and is not on npm yet, in two jobs. **build** (read-only permissions) runs the drift check, typecheck, tests, coverage, build and the full conformance suite on the released commit (the tag `v<version>` release-please created, never the newer `main`), then `npm pack`s the tarball as a workflow artifact. **publish** (`id-token: write`) checks out nothing and runs no project code: it downloads that tarball, checks its `package.json` (name, version, not `private`) and runs `npm publish <tarball> --provenance --access public`. Needs `RELEASE_ENABLED`, and the `CONFORMANCE_READ_TOKEN` secret: without it the build job fails instead of publishing. |

- **Token.** Opening release pull requests needs a `RELEASE_PLEASE_TOKEN` secret with permission to create pull requests (a fine-grained token for this repository with contents, pull requests and issues write access).
- **npm.** Publishing authenticates with npm trusted publishing (OIDC, the publish job's `id-token: write`): on npmjs.com, add this repository and the `release.yml` workflow as the trusted publisher of `@reatch/sdk`. No npm token is stored.
- **To release, a maintainer** sets `RELEASE_PLEASE_TOKEN`, configures the trusted publisher, then sets `RELEASE_ENABLED` and `PUBLISH_ENABLED` to `true`. The first release is pinned to 0.1.0 by `release-as` in `release-please-config.json`; remove that line in the commit right after the 0.1.0 release is tagged, or every later release pull request proposes 0.1.0 again. `package.json` must not be `"private": true` (npm refuses to publish a private package); it is not.

## Licence

MIT, see [LICENSE](LICENSE).
