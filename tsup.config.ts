// SPDX-License-Identifier: MIT
// Copyright (c) 2026 re@ch

import { defineConfig } from 'tsup';

export default defineConfig({
  entry: ['src/index.ts'],
  format: ['esm', 'cjs'],
  dts: true,
  target: 'es2022',
  platform: 'neutral',
  sourcemap: false,
  clean: true,
  splitting: false,
  treeshake: true,
});
