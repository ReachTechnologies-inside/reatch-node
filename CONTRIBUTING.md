# Contributing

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
