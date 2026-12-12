# Changelog

## [0.1.0](https://github.com/ReachTechnologies-inside/reatch-node/releases/tag/v0.1.0) (2026-12-12)

First public release of `@reatch/sdk`, the official Node.js and TypeScript library for the re@ch email API, generated from API document `api-v1.2`.

### Features

* Resources for the re@ch API v1: emails (single and batch), domains, API keys, webhooks and deliveries, suppressions, privacy and usage, plus `request()` for calling any operation directly.
* Retries with backoff, an idempotency key on every POST, per-attempt timeouts, typed errors and auto-pagination.
* Webhook verification: `webhooks.verify()` returns `WebhookEvent | UnknownWebhookEvent`, and `isKnownEvent()` narrows it to the event types this version knows.
* React Email support for `react` content.
* Zero runtime dependencies; ESM and CommonJS with types; tested on Node.js 22+, Bun and Deno.
