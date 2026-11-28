/**
 * Geometry of the vertical (phone) betting layout: 0 on top, 12 rows of 3
 * numbers below. Tapping near a cell's edge or corner places a split, street,
 * corner or six-line bet, the same as dropping a chip on a line of a felt table.
 */
import type { BetInput, BetType, Payouts } from '../../shared/engine';

export const ROWS = 12;
export const COLS = 3;
export const EDGE = 0.28;

export const numberAt = (r: number, c: number) => r * 3 + c + 1;
export const rowOf = (n: number) => Math.floor((n - 1) / 3);
export const colOf = (n: number) => (n - 1) % 3;

const seq = (from: number, count: number) => Array.from({ length: count }, (_, i) => from + i);

/** Which bet a tap at fractional position (fx, fy) inside cell (r, c) means. */
export function hitTest(r: number, c: number, fx: number, fy: number, payouts?: Payouts): BetInput {
  const left = fx < EDGE;
  const right = fx > 1 - EDGE;
  const top = fy < EDGE;
  const bottom = fy > 1 - EDGE && r < ROWS - 1;
  const n = numberAt(r, c);
  let bet: BetInput = { type: 'straight', numbers: [n] };

  if ((top || bottom) && (left || right)) {
    if (top && r === 0) {
      if (c === 0 && left) bet = { type: 'corner', numbers: [0, 1, 2, 3] };
      else {
        const colLeft = left ? c - 1 : c;
        if (colLeft === 0) bet = { type: 'street', numbers: [0, 1, 2] };
        else if (colLeft === 1) bet = { type: 'street', numbers: [0, 2, 3] };
        else bet = { type: 'split', numbers: [0, 3] };
      }
    } else {
      const upper = top ? r - 1 : r;
      if (left && c === 0) bet = { type: 'sixline', numbers: seq(upper * 3 + 1, 6) };
      else if (right && c === COLS - 1) {
        const a = numberAt(upper, c);
        bet = { type: 'split', numbers: [a, a + 3] };
      } else {
        const a = numberAt(upper, left ? c - 1 : c);
        bet = { type: 'corner', numbers: [a, a + 1, a + 3, a + 4] };
      }
    }
  } else if (left || right) {
    if (left && c === 0) bet = { type: 'street', numbers: seq(r * 3 + 1, 3) };
    else if (!(right && c === COLS - 1)) {
      const a = numberAt(r, left ? c - 1 : c);
      bet = { type: 'split', numbers: [a, a + 1] };
    }
  } else if (top || bottom) {
    if (top && r === 0) bet = { type: 'split', numbers: [0, n] };
    else {
      const a = numberAt(top ? r - 1 : r, c);
      bet = { type: 'split', numbers: [a, a + 3] };
    }
  }

  if (payouts && payouts[bet.type] == null) return { type: 'straight', numbers: [n] };
  return bet;
}

/** Where a chip for an inside bet sits, in grid units (x: 0..3, y: 0..12). Null for straight-up zero. */
export function spotAnchor(type: BetType, numbers: number[]): { x: number; y: number } | null {
  const [a, b] = numbers;
  switch (type) {
    case 'straight':
      return a === 0 ? null : { x: colOf(a) + 0.5, y: rowOf(a) + 0.5 };
    case 'split':
      if (a === 0) return { x: colOf(b) + 0.5, y: 0 };
      return b - a === 1 ? { x: colOf(a) + 1, y: rowOf(a) + 0.5 } : { x: colOf(a) + 0.5, y: rowOf(a) + 1 };
    case 'street':
      if (a === 0) return { x: numbers.includes(1) ? 1 : 2, y: 0 };
      return { x: 0, y: rowOf(a) + 0.5 };
    case 'corner':
      if (a === 0) return { x: 0, y: 0 };
      return { x: colOf(a) + 1, y: rowOf(a) + 1 };
    case 'sixline':
      return { x: 0, y: rowOf(a) + 1 };
    default:
      return null;
  }
}
