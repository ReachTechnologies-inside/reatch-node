# Releasing

Releases are off until a maintainer enables them. `.github/workflows/release.yml` has two switches:

| Switch | Turns on |
|---|---|
| Repository variable `RELEASE_ENABLED=true` | **release-please** on every push to `main`: it opens or updates a release pull request from the conventional commits (the version in `package.json` and `src/version.ts`, `CHANGELOG.md`), and creates the tag and GitHub release when that pull request is merged. |
| Repository variable `PUBLISH_ENABLED=true` | **npm publish** of a version that has a GitHub release and is not on npm yet, in two jobs. **build** (read-only permissions) runs the drift check, typecheck, tests, coverage, build and the full conformance suite on the released commit (the tag `v<version>` release-please created, never the newer `main`), then `npm pack`s the tarball as a workflow artifact. **publish** (`id-token: write`) checks out nothing and runs no project code: it downloads that tarball, checks its `package.json` (name, version, not `private`) and runs `npm publish <tarball> --provenance --access public`. Needs `RELEASE_ENABLED`, and the `CONFORMANCE_READ_TOKEN` secret: without it the build job fails instead of publishing. |

- **Token.** Opening release pull requests needs a `RELEASE_PLEASE_TOKEN` secret with permission to create pull requests (a fine-grained token for this repository with contents, pull requests and issues write access).
- **npm.** Publishing authenticates with npm trusted publishing (OIDC, the publish job's `id-token: write`): on npmjs.com, add this repository and the `release.yml` workflow as the trusted publisher of `@reatch/sdk`. No npm token is stored.
- **To release, a maintainer** sets `RELEASE_PLEASE_TOKEN`, configures the trusted publisher, then sets `RELEASE_ENABLED` and `PUBLISH_ENABLED` to `true`. The first release is pinned to 0.1.0 by `release-as` in `release-please-config.json`; remove that line in the commit right after the 0.1.0 release is tagged, or every later release pull request proposes 0.1.0 again. `package.json` must not be `"private": true` (npm refuses to publish a private package); it is not.
