# Changelog

## [0.1.0](https://github.com/ReachTechnologies-inside/reatch-node/compare/v0.1.0...v0.1.0) (2026-12-12)


### ⚠ BREAKING CHANGES

* publish the SDK as @reatch/sdk

### Features

* client core (config, retries, idempotency, errors, conversion, pagination) ([6f62066](https://github.com/ReachTechnologies-inside/reatch-node/commit/6f620662840c7a78898946918bc7ef7cc62c925d))
* client.request() sends a wire-form request through the HTTP core ([ce0f9eb](https://github.com/ReachTechnologies-inside/reatch-node/commit/ce0f9eb37564acbe8e529bbff881762972bcaa00))
* resources, webhook verification, React Email and conformance harness ([942e574](https://github.com/ReachTechnologies-inside/reatch-node/commit/942e57470d3b4d34c26dc9defddb9202becee4dd))
* **webhooks:** verify and delivery payloads return WebhookEvent | UnknownWebhookEvent, add isKnownEvent ([6046729](https://github.com/ReachTechnologies-inside/reatch-node/commit/6046729b8b8c516f1e6d1614064cd3548db662a7))


### Bug Fixes

* models only for exposed operations; verify ArrayBuffer and joined signature lines ([e5874ca](https://github.com/ReachTechnologies-inside/reatch-node/commit/e5874cadb37cb3d4d012bcc58a7805d400282c6b))
* **package:** add repository, homepage, bugs and keywords, and assert repository.url before publish ([7f8ec3c](https://github.com/ReachTechnologies-inside/reatch-node/commit/7f8ec3cfc104b1b0d5b57004c41405cb6a75795e))
* request() checks the key first, matches JSON media types exactly, refuses a GET/DELETE body ([d0a5f72](https://github.com/ReachTechnologies-inside/reatch-node/commit/d0a5f72fe64a5920c4a90d21f007b0bd4f0f058b))
* retry only rate_limited/send_rate_restricted 429s; always append /v1 ([233a2c7](https://github.com/ReachTechnologies-inside/reatch-node/commit/233a2c7ed9ec3cf3300f8dac9e243124d69e3e1f))


### Code Refactoring

* publish the SDK as @reatch/sdk ([531f7b4](https://github.com/ReachTechnologies-inside/reatch-node/commit/531f7b4845fc571fe66708fd640825c8813bda01))
