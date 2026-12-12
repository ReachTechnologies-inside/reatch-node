// SPDX-License-Identifier: MIT
// Copyright (c) 2026 re@ch
//
// The published package: what `npm pack` would ship, and the README examples typed against the built
// declarations (what a customer's editor sees). Builds dist/ first, so it runs on a fresh checkout.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';

beforeAll(() => {
  execFileSync(npm, ['run', 'build'], { cwd: root, stdio: 'pipe' });
}, 60_000);

describe('package contents', () => {
  it('package contents are only dist, README, LICENSE, package.json', () => {
    const [pack] = JSON.parse(execFileSync(npm, ['pack', '--dry-run', '--json'], { cwd: root, encoding: 'utf8' })) as [{ files: { path: string }[] }];
    const files = pack.files.map((file) => file.path).sort();
    expect(files.filter((path) => !path.startsWith('dist/') && !['README.md', 'LICENSE', 'package.json'].includes(path))).toEqual([]);
    expect(files).toEqual(
      expect.arrayContaining(['README.md', 'LICENSE', 'package.json', 'dist/index.js', 'dist/index.cjs', 'dist/index.d.ts', 'dist/index.d.cts']),
    );
  });
});

describe('package.json', () => {
  it('has the repository, homepage and bugs fields that npm provenance needs', () => {
    const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as {
      repository?: { url?: string };
      homepage?: string;
      bugs?: { url?: string };
    };
    expect(pkg.repository?.url).toMatch(/^git\+https:\/\/github\.com\/.+\.git$/);
    expect(pkg.homepage).toBeTruthy();
    expect(pkg.bugs?.url).toBeTruthy();
  });
});

describe('README', () => {
  const work = mkdtempSync(join(tmpdir(), 'reatch-readme-'));
  afterAll(() => rmSync(work, { recursive: true, force: true }));

  it('README examples typecheck', () => {
    const readme = readFileSync(join(root, 'README.md'), 'utf8');
    const blocks = [...readme.matchAll(/^```ts\n([\s\S]*?)^```$/gm)].map((match) => match[1]!);
    expect(blocks.length).toBeGreaterThanOrEqual(8);

    // Names the examples use without defining them: a web framework's request, the customer's own files.
    writeFileSync(
      join(work, 'context.d.ts'),
      [
        'declare const request: Request;',
        'declare const rawBody: string;',
        'declare function queueForLater(email: unknown, delaySeconds: number): Promise<void>;',
        '',
      ].join('\n'),
    );
    const files = blocks.map((code, i) => {
      const file = `example-${String(i + 1).padStart(2, '0')}.mts`;
      writeFileSync(join(work, file), `${code}\nexport {};\n`);
      return file;
    });
    writeFileSync(
      join(work, 'tsconfig.json'),
      JSON.stringify({
        compilerOptions: {
          target: 'ES2022',
          module: 'NodeNext',
          moduleResolution: 'NodeNext',
          lib: ['ES2023'],
          strict: true,
          noEmit: true,
          skipLibCheck: false,
          typeRoots: [join(root, 'node_modules/@types')],
          types: ['node'],
          paths: { '@reatch/sdk': [join(root, 'dist/index.d.ts')] },
        },
        files: ['context.d.ts', ...files],
      }),
    );
    expect(existsSync(join(root, 'dist/index.d.ts'))).toBe(true);
    let output = '';
    try {
      execFileSync(process.execPath, [join(root, 'node_modules/typescript/bin/tsc'), '-p', work], { encoding: 'utf8', stdio: 'pipe' });
    } catch (error) {
      const failed = error as { stdout?: string; stderr?: string };
      output = `${failed.stdout ?? ''}${failed.stderr ?? ''}`;
    }
    expect(output).toBe('');
  }, 60_000);
});
