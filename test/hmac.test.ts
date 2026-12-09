// SPDX-License-Identifier: MIT
// Copyright (c) 2026 re@ch
import { createHash, createHmac, randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { hmacSha256, sha256 } from '../src/hmac.ts';

// Lengths around the SHA-256 block (64) and padding (55/56) boundaries, and a large body.
const LENGTHS = [0, 1, 3, 55, 56, 57, 63, 64, 65, 119, 120, 127, 128, 129, 1000, 262_144];

describe('sha256 / hmacSha256 (portable, no node:crypto)', () => {
  it('matches node:crypto SHA-256 for every length', () => {
    for (const length of LENGTHS) {
      const data = randomBytes(length);
      expect(Buffer.from(sha256(new Uint8Array(data))).toString('hex'), String(length)).toBe(createHash('sha256').update(data).digest('hex'));
    }
  });

  it('matches the FIPS 180-2 "abc" test vector', () => {
    expect(Buffer.from(sha256(new TextEncoder().encode('abc'))).toString('hex')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  });

  it('matches node:crypto HMAC-SHA256 for short, block-sized and long keys', () => {
    for (const keyLength of [0, 16, 32, 64, 65, 200]) {
      for (const length of LENGTHS) {
        const key = randomBytes(keyLength);
        const data = randomBytes(length);
        expect(Buffer.from(hmacSha256(new Uint8Array(key), [new Uint8Array(data)])).toString('hex'), `${keyLength}/${length}`).toBe(
          createHmac('sha256', key).update(data).digest('hex'),
        );
      }
    }
  });

  it('hashes several parts as their concatenation', () => {
    const key = randomBytes(32);
    const parts = [randomBytes(10), randomBytes(70), randomBytes(0), randomBytes(5)];
    expect(Buffer.from(hmacSha256(new Uint8Array(key), parts.map((p) => new Uint8Array(p)))).toString('hex')).toBe(
      createHmac('sha256', key).update(Buffer.concat(parts)).digest('hex'),
    );
  });
});
