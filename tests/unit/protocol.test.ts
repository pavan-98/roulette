import { describe, expect, it } from 'vitest';
import { generateRoomId, isRoomId, normalizeRoomId, parseClientMessage, sanitizeName } from '../../shared/protocol';
import { randomInt } from '../../shared/crypto';

describe('parseClientMessage', () => {
  it('parses valid messages', () => {
    expect(parseClientMessage('{"t":"bet","seq":1,"bet":{"type":"red"},"amount":10}')).toEqual({
      t: 'bet',
      seq: 1,
      bet: { type: 'red' },
      amount: 10,
    });
    expect(parseClientMessage({ t: 'spin', seq: 4 })).toEqual({ t: 'spin', seq: 4 });
  });

  it('drops malformed input', () => {
    const bad: unknown[] = [
      'not json',
      '[]',
      null,
      { t: 'bet', seq: 1, bet: { type: 'red' }, amount: '10' },
      { t: 'bet', seq: 1, bet: { type: 'red' }, amount: 1.5 },
      { t: 'bet', seq: -1, bet: { type: 'red' }, amount: 1 },
      { t: 'bet', seq: 1, bet: { type: 'jackpot' }, amount: 1 },
      { t: 'bet', seq: 1, bet: { type: 'straight', numbers: [1, 2, 3, 4, 5, 6, 7] }, amount: 1 },
      { t: 'hello', v: 2, role: 'admin' },
      { t: 'hello', v: 2, role: 'player', token: 'not-hex' },
      { t: 'settings', seq: 1, patch: { evil: true } },
      { t: 'settings', seq: 1, patch: { minBet: '5' } },
      { t: 'settings', seq: 1, patch: { payouts: { straight: 35 } } },
      { t: 'whatever', seq: 1 },
      'x'.repeat(5000),
    ];
    for (const b of bad) expect(parseClientMessage(b)).toBeNull();
  });
});

describe('names', () => {
  it('sanitizes', () => {
    expect(sanitizeName('  <img src=x onerror=alert(1)>  ')).toBe('img src=x onerro');
    expect(sanitizeName('A‮B​C\n D')).toBe('ABC D');
    expect(sanitizeName(42)).toBe('');
    expect(sanitizeName('a'.repeat(40))).toHaveLength(16);
  });
});

describe('room ids', () => {
  it('generates valid ids', () => {
    for (let i = 0; i < 100; i++) expect(isRoomId(generateRoomId(randomInt))).toBe(true);
    expect(isRoomId('ABC12O')).toBe(false);
    expect(normalizeRoomId(' ab-c2 de ')).toBe('ABC2DE');
  });
});
