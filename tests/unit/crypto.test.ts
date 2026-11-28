import { createHash, createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { fromHex, hmacSha256, randomInt, sha256, toHex, utf8 } from '../../shared/crypto';
import { commitOf, newSeed, numberFromSeed, verifySpin } from '../../shared/fair';

describe('sha256', () => {
  it('matches known vectors', () => {
    expect(toHex(sha256(utf8('')))).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
    expect(toHex(sha256(utf8('abc')))).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  });
  it('matches node for many lengths', () => {
    for (let len = 0; len < 200; len += 7) {
      const s = 'x'.repeat(len);
      expect(toHex(sha256(utf8(s)))).toBe(createHash('sha256').update(s).digest('hex'));
    }
  });
  it('hmac matches node', () => {
    const key = fromHex('0b'.repeat(20));
    expect(toHex(hmacSha256(key, utf8('Hi There')))).toBe(
      createHmac('sha256', Buffer.from(key)).update('Hi There').digest('hex'),
    );
    const longKey = utf8('k'.repeat(100));
    expect(toHex(hmacSha256(longKey, utf8('msg')))).toBe(
      createHmac('sha256', Buffer.from(longKey)).update('msg').digest('hex'),
    );
  });
});

describe('fairness', () => {
  it('verifies a genuine spin and rejects tampering', () => {
    const seed = newSeed();
    const commit = commitOf(seed);
    const number = numberFromSeed(seed, 'ABCDEF', 3);
    expect(verifySpin({ roomId: 'ABCDEF', round: 3, commit, seed, number })).toBe(true);
    expect(verifySpin({ roomId: 'ABCDEF', round: 3, commit, seed, number: (number + 1) % 37 })).toBe(false);
    expect(verifySpin({ roomId: 'ABCDEF', round: 4, commit, seed, number: numberFromSeed(seed, 'ABCDEF', 4) })).toBe(true);
    expect(verifySpin({ roomId: 'ABCDEF', round: 3, commit: commitOf(newSeed()), seed, number })).toBe(false);
  });

  it('is roughly uniform', () => {
    const counts = new Array(37).fill(0);
    const seed = newSeed();
    const N = 37 * 400;
    for (let i = 0; i < N; i++) counts[numberFromSeed(seed, 'ROOM', i)]++;
    // chi-squared with 36 dof; 99.9th percentile ≈ 67.98
    const expected = N / 37;
    const chi = counts.reduce((a, c) => a + (c - expected) ** 2 / expected, 0);
    expect(chi).toBeLessThan(68);
  });

  it('randomInt stays in range', () => {
    for (let i = 0; i < 1000; i++) {
      const v = randomInt(37);
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(37);
    }
  });
});
