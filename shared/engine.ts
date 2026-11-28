/**
 * Roulette rules engine: bet definitions, validation, payouts and settlement.
 * Pure and deterministic. Shared by the server, the solo-mode room and the UI.
 *
 * Board layout (European, single zero): number n sits in row r (0..11) and
 * column c (0..2) where n = r * 3 + c + 1.
 */

export const WHEEL_ORDER = [
  0, 32, 15, 19, 4, 21, 2, 25, 17, 34, 6, 27, 13, 36, 11, 30, 8, 23, 10, 5, 24, 16, 33, 1, 20, 14, 31, 9, 22,
  18, 29, 7, 28, 12, 35, 3, 26,
] as const;

export const POCKETS = 37;

const RED = new Set([1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36]);

export type Color = 'red' | 'black' | 'green';

export function colorOf(n: number): Color {
  if (n === 0) return 'green';
  return RED.has(n) ? 'red' : 'black';
}

export const INSIDE_TYPES = ['straight', 'split', 'street', 'corner', 'sixline'] as const;
export const OUTSIDE_TYPES = ['dozen', 'column', 'red', 'black', 'odd', 'even', 'low', 'high'] as const;
export const BET_TYPES = [...INSIDE_TYPES, ...OUTSIDE_TYPES] as const;

export type InsideType = (typeof INSIDE_TYPES)[number];
export type OutsideType = (typeof OUTSIDE_TYPES)[number];
export type BetType = (typeof BET_TYPES)[number];

/** What a client asks for. Inside bets list numbers; dozens/columns give an index 1..3. */
export interface BetInput {
  type: BetType;
  numbers?: number[];
  index?: number;
}

/** A validated bet target. `key` uniquely identifies a spot on the table. */
export interface BetSpot {
  type: BetType;
  numbers: number[];
  key: string;
  index?: number;
}

/** Profit multiplier ("x to 1") per bet type. `null` disables that bet type. */
export type Payouts = Record<BetType, number | null>;

export type PayoutPreset = 'house' | 'classic' | 'custom';

export const PAYOUT_PRESETS: Record<Exclude<PayoutPreset, 'custom'>, Payouts> = {
  /** The original Tara rules: a single number returns 3x, even-money bets return 2x. */
  house: {
    straight: 2,
    split: null,
    street: null,
    corner: null,
    sixline: null,
    dozen: null,
    column: null,
    red: 1,
    black: 1,
    odd: 1,
    even: 1,
    low: 1,
    high: 1,
  },
  /** Standard European casino payouts. */
  classic: {
    straight: 35,
    split: 17,
    street: 11,
    corner: 8,
    sixline: 5,
    dozen: 2,
    column: 2,
    red: 1,
    black: 1,
    odd: 1,
    even: 1,
    low: 1,
    high: 1,
  },
};

export const BET_LABELS: Record<BetType, string> = {
  straight: 'Straight',
  split: 'Split',
  street: 'Street',
  corner: 'Corner',
  sixline: 'Six line',
  dozen: 'Dozen',
  column: 'Column',
  red: 'Red',
  black: 'Black',
  odd: 'Odd',
  even: 'Even',
  low: '1–18',
  high: '19–36',
};

const range = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);

const OUTSIDE_NUMBERS: Record<Exclude<OutsideType, 'dozen' | 'column'>, number[]> = {
  red: range(1, 36).filter((n) => RED.has(n)),
  black: range(1, 36).filter((n) => !RED.has(n)),
  odd: range(1, 36).filter((n) => n % 2 === 1),
  even: range(1, 36).filter((n) => n % 2 === 0),
  low: range(1, 18),
  high: range(19, 36),
};

export function dozenNumbers(index: number): number[] {
  return range((index - 1) * 12 + 1, index * 12);
}

export function columnNumbers(index: number): number[] {
  return range(1, 36).filter((n) => (n - 1) % 3 === index - 1);
}

const numKey = (nums: number[]) => nums.join('-');

/** Every legal inside-bet combination, keyed by type. */
const LEGAL_INSIDE: Record<InsideType, Set<string>> = (() => {
  const sets: Record<InsideType, Set<string>> = {
    straight: new Set(),
    split: new Set(),
    street: new Set(),
    corner: new Set(),
    sixline: new Set(),
  };
  for (let n = 0; n <= 36; n++) sets.straight.add(String(n));
  for (let r = 0; r < 12; r++) {
    for (let c = 0; c < 3; c++) {
      const n = r * 3 + c + 1;
      if (c < 2) sets.split.add(numKey([n, n + 1]));
      if (r < 11) sets.split.add(numKey([n, n + 3]));
      if (c < 2 && r < 11) sets.corner.add(numKey([n, n + 1, n + 3, n + 4]));
    }
    const first = r * 3 + 1;
    sets.street.add(numKey([first, first + 1, first + 2]));
    if (r < 11) sets.sixline.add(numKey(range(first, first + 5)));
  }
  // Bets touching zero.
  [1, 2, 3].forEach((n) => sets.split.add(numKey([0, n])));
  sets.street.add(numKey([0, 1, 2]));
  sets.street.add(numKey([0, 2, 3]));
  sets.corner.add(numKey([0, 1, 2, 3])); // "first four"
  return sets;
})();

export function isInside(type: BetType): type is InsideType {
  return (INSIDE_TYPES as readonly string[]).includes(type);
}

export function isBetType(v: unknown): v is BetType {
  return typeof v === 'string' && (BET_TYPES as readonly string[]).includes(v);
}

/** Validate and canonicalise a bet request. Returns null when it is not a legal bet. */
export function resolveBet(input: BetInput): BetSpot | null {
  if (!input || !isBetType(input.type)) return null;
  const { type } = input;
  if (isInside(type)) {
    if (!Array.isArray(input.numbers) || input.numbers.length === 0 || input.numbers.length > 6) return null;
    if (!input.numbers.every((n) => Number.isInteger(n) && n >= 0 && n <= 36)) return null;
    const numbers = [...new Set(input.numbers)].sort((a, b) => a - b);
    if (numbers.length !== input.numbers.length) return null;
    const k = numKey(numbers);
    if (!LEGAL_INSIDE[type].has(k)) return null;
    return { type, numbers, key: `${type}:${k}` };
  }
  if (type === 'dozen' || type === 'column') {
    const index = input.index;
    if (index !== 1 && index !== 2 && index !== 3) return null;
    const numbers = type === 'dozen' ? dozenNumbers(index) : columnNumbers(index);
    return { type, numbers, key: `${type}:${index}`, index };
  }
  return { type, numbers: OUTSIDE_NUMBERS[type], key: type };
}

/** Recreate the request that produces a spot (used for "repeat last bets"). */
export function spotToInput(spot: Pick<BetSpot, 'type' | 'numbers' | 'index'>): BetInput {
  if (isInside(spot.type)) return { type: spot.type, numbers: [...spot.numbers] };
  if (spot.type === 'dozen' || spot.type === 'column') return { type: spot.type, index: spot.index };
  return { type: spot.type };
}

export function describeSpot(spot: Pick<BetSpot, 'type' | 'numbers' | 'index'>): string {
  switch (spot.type) {
    case 'straight':
      return `#${spot.numbers[0]}`;
    case 'split':
    case 'street':
    case 'corner':
    case 'sixline':
      return `${BET_LABELS[spot.type]} ${spot.numbers.join('/')}`;
    case 'dozen':
      return ['1st 12', '2nd 12', '3rd 12'][(spot.index ?? 1) - 1];
    case 'column':
      return `Column ${spot.index}`;
    default:
      return BET_LABELS[spot.type];
  }
}

export interface StakedBet {
  type: BetType;
  numbers: number[];
  amount: number;
}

export function betWins(bet: Pick<StakedBet, 'numbers'>, n: number): boolean {
  return bet.numbers.includes(n);
}

/** Total returned to the player for a bet (stake + profit), or 0 when it loses. */
export function betReturn(bet: StakedBet, n: number, payouts: Payouts): number {
  if (!betWins(bet, n)) return 0;
  const mult = payouts[bet.type];
  if (mult == null) return bet.amount; // disabled after placement: refund only
  return bet.amount + bet.amount * mult;
}

export interface Settlement {
  staked: number;
  returned: number;
  /** returned - staked */
  net: number;
}

export function settle(bets: StakedBet[], n: number, payouts: Payouts): Settlement {
  let staked = 0;
  let returned = 0;
  for (const b of bets) {
    staked += b.amount;
    returned += betReturn(b, n, payouts);
  }
  return { staked, returned, net: returned - staked };
}

/** House result (positive = house wins) for every possible outcome 0..36. */
export function houseExposure(bets: StakedBet[], payouts: Payouts): number[] {
  const out: number[] = [];
  for (let n = 0; n < POCKETS; n++) out.push(-settle(bets, n, payouts).net);
  return out;
}

/** Expected house edge (fraction of stake) for one unit on a bet type under given payouts. */
export function houseEdge(type: BetType, payouts: Payouts): number | null {
  const mult = payouts[type];
  if (mult == null) return null;
  const covered: Record<BetType, number> = {
    straight: 1,
    split: 2,
    street: 3,
    corner: 4,
    sixline: 6,
    dozen: 12,
    column: 12,
    red: 18,
    black: 18,
    odd: 18,
    even: 18,
    low: 18,
    high: 18,
  };
  const p = covered[type] / POCKETS;
  return 1 - p * (mult + 1);
}
