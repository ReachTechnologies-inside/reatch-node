#!/usr/bin/env node
// SPDX-License-Identifier: MIT
// Copyright (c) 2026 re@ch
//
// Pins the OpenAPI document the SDK is generated from (scripts/gen.mjs reads it).
//
//   node scripts/pin-openapi.mjs --from <path-or-release-tag> [--tag <tag>] [--out-dir <dir>]
//
// --from a file path copies that file byte for byte (tag `unreleased` unless --tag is given).
// --from a release tag (api-v1.<n>) downloads the `openapi.json` asset of that platform release with
// `gh release download`, authenticated by PLATFORM_READ_TOKEN when it is set.
// Writes <out-dir>/openapi.json and <out-dir>/PINNED (`tag=…` and `sha256=…` lines). Default out-dir: openapi/.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const PLATFORM_REPO = process.env.PLATFORM_REPO ?? 'ReachTechnologies-inside/reatch-platform';
const RELEASE_TAG = /^api-v\d+\.\d+(\.\d+)?$/;

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i += 1) {
    const name = argv[i];
    if (!['--from', '--tag', '--out-dir'].includes(name) || argv[i + 1] === undefined) {
      throw new Error(`usage: pin-openapi.mjs --from <path-or-release-tag> [--tag <tag>] [--out-dir <dir>] (bad argument ${name})`);
    }
    args[name.slice(2)] = argv[i + 1];
    i += 1;
  }
  if (!args.from) throw new Error('usage: pin-openapi.mjs --from <path-or-release-tag> [--tag <tag>] [--out-dir <dir>]');
  return args;
}

function download(tag) {
  const dir = mkdtempSync(join(tmpdir(), 'reatch-pin-'));
  try {
    const env = { ...process.env };
    if (process.env.PLATFORM_READ_TOKEN) env.GH_TOKEN = process.env.PLATFORM_READ_TOKEN;
    execFileSync('gh', ['release', 'download', tag, '--repo', PLATFORM_REPO, '--pattern', 'openapi.json', '--dir', dir], {
      env,
      stdio: ['ignore', 'inherit', 'inherit'],
    });
    return readFileSync(join(dir, 'openapi.json'));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  let bytes;
  let tag;
  if (existsSync(args.from)) {
    bytes = readFileSync(args.from);
    tag = args.tag ?? 'unreleased';
  } else if (RELEASE_TAG.test(args.from)) {
    bytes = download(args.from);
    tag = args.tag ?? args.from;
  } else {
    throw new Error(`--from ${args.from}: no such file and not a release tag (api-v1.<n>)`);
  }

  const doc = JSON.parse(bytes.toString('utf8'));
  if (typeof doc.openapi !== 'string' || !doc.openapi.startsWith('3.1')) {
    throw new Error(`--from ${args.from}: not an OpenAPI 3.1 document (openapi: ${doc.openapi})`);
  }

  const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
  const outDir = resolve(args['out-dir'] ?? join(root, 'openapi'));
  mkdirSync(outDir, { recursive: true });
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  writeFileSync(join(outDir, 'openapi.json'), bytes);
  writeFileSync(join(outDir, 'PINNED'), `tag=${tag}\nsha256=${sha256}\n`);
  console.log(`pinned ${tag} (sha256 ${sha256}) to ${outDir}`);
}

try {
  main();
} catch (err) {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
}
