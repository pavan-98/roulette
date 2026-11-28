import { describe, expect, it } from 'vitest';
import {
  PAYOUT_PRESETS,
  WHEEL_ORDER,
  colorOf,
  columnNumbers,
  dozenNumbers,
  houseEdge,
  houseExposure,
  resolveBet,
  settle,
  spotToInput,
  type BetInput,
} from '../../shared/engine';

const classic = PAYOUT_PRESETS.classic;
const house = PAYOUT_PRESETS.house;

describe('wheel', () => {
  it('has 37 unique pockets', () => {
    expect(new Set(WHEEL_ORDER).size).toBe(37);
  });
  it('colours', () => {
    expect(colorOf(0)).toBe('green');
    expect(colorOf(1)).toBe('red');
    expect(colorOf(2)).toBe('black');
    expect(colorOf(36)).toBe('red');
    // red/black alternate around the wheel
    for (let i = 1; i < WHEEL_ORDER.length - 1; i++) {
      expect(colorOf(WHEEL_ORDER[i])).not.toBe(colorOf(WHEEL_ORDER[i + 1]));
    }
  });
});

describe('resolveBet', () => {
  it('accepts legal inside bets and canonicalises order', () => {
    expect(resolveBet({ type: 'straight', numbers: [0] })?.key).toBe('straight:0');
    expect(resolveBet({ type: 'split', numbers: [2, 1] })?.key).toBe('split:1-2');
    expect(resolveBet({ type: 'split', numbers: [1, 4] })?.key).toBe('split:1-4');
    expect(resolveBet({ type: 'split', numbers: [0, 3] })).not.toBeNull();
    expect(resolveBet({ type: 'street', numbers: [34, 35, 36] })).not.toBeNull();
    expect(resolveBet({ type: 'street', numbers: [0, 2, 3] })).not.toBeNull();
    expect(resolveBet({ type: 'corner', numbers: [1, 2, 4, 5] })).not.toBeNull();
    expect(resolveBet({ type: 'corner', numbers: [0, 1, 2, 3] })).not.toBeNull();
    expect(resolveBet({ type: 'sixline', numbers: [31, 32, 33, 34, 35, 36] })).not.toBeNull();
  });

  it('rejects illegal combinations', () => {
    expect(resolveBet({ type: 'split', numbers: [3, 4] })).toBeNull(); // not adjacent on the layout
    expect(resolveBet({ type: 'split', numbers: [1, 1] })).toBeNull();
    expect(resolveBet({ type: 'straight', numbers: [37] })).toBeNull();
    expect(resolveBet({ type: 'straight', numbers: [-1] })).toBeNull();
    expect(resolveBet({ type: 'straight', numbers: [1.5] })).toBeNull();
    expect(resolveBet({ type: 'corner', numbers: [2, 3, 4, 5] })).toBeNull();
    expect(resolveBet({ type: 'street', numbers: [2, 3, 4] })).toBeNull();
    expect(resolveBet({ type: 'sixline', numbers: [34, 35, 36, 37, 38, 39] })).toBeNull();
    expect(resolveBet({ type: 'dozen', index: 4 })).toBeNull();
    expect(resolveBet({ type: 'column' })).toBeNull();
    expect(resolveBet({ type: 'nope' as never })).toBeNull();
  });

  it('counts the right number of combinations', () => {
    const count = (type: 'split' | 'street' | 'corner' | 'sixline', size: number) => {
      let n = 0;
      const nums = Array.from({ length: 37 }, (_, i) => i);
      const rec = (start: number, acc: number[]) => {
        if (acc.length === size) {
          if (resolveBet({ type, numbers: acc })) n++;
          return;
        }
        for (let i = start; i < nums.length; i++) rec(i + 1, [...acc, nums[i]]);
      };
      rec(0, []);
      return n;
    };
    expect(count('split', 2)).toBe(57 + 3); // 57 on the grid + 3 with zero
    expect(count('street', 3)).toBe(12 + 2); // 12 rows + 2 trios
    expect(count('corner', 4)).toBe(22 + 1); // 22 + first four
  });

  it('outside bets cover the right numbers', () => {
    expect(dozenNumbers(2)).toEqual([13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24]);
    expect(columnNumbers(1)).toEqual([1, 4, 7, 10, 13, 16, 19, 22, 25, 28, 31, 34]);
    expect(resolveBet({ type: 'red' })?.numbers).toHaveLength(18);
    expect(resolveBet({ type: 'odd' })?.numbers.includes(0)).toBe(false);
  });

  it('round-trips through spotToInput', () => {
    const inputs: BetInput[] = [{ type: 'corner', numbers: [1, 2, 4, 5] }, { type: 'dozen', index: 3 }, { type: 'black' }];
    for (const input of inputs) {
      const spot = resolveBet(input)!;
      expect(resolveBet(spotToInput(spot))?.key).toBe(spot.key);
    }
  });
});

describe('settle', () => {
  const bet = (input: Parameters<typeof resolveBet>[0], amount: number) => ({ ...resolveBet(input)!, amount });

  it('house rules: number returns 3x, even money returns 2x', () => {
    expect(settle([bet({ type: 'straight', numbers: [7] }, 100)], 7, house)).toEqual({ staked: 100, returned: 300, net: 200 });
    expect(settle([bet({ type: 'red' }, 100)], 7, house).returned).toBe(200);
    expect(settle([bet({ type: 'red' }, 100)], 0, house).returned).toBe(0);
  });

  it('classic payouts', () => {
    expect(settle([bet({ type: 'straight', numbers: [7] }, 10)], 7, classic).returned).toBe(360);
    expect(settle([bet({ type: 'split', numbers: [7, 8] }, 10)], 8, classic).returned).toBe(180);
    expect(settle([bet({ type: 'corner', numbers: [7, 8, 10, 11] }, 10)], 11, classic).returned).toBe(90);
    expect(settle([bet({ type: 'dozen', index: 1 }, 10)], 12, classic).returned).toBe(30);
    expect(settle([bet({ type: 'column', index: 3 }, 10)], 36, classic).returned).toBe(30);
  });

  it('mixed bets net correctly', () => {
    const bets = [bet({ type: 'red' }, 100), bet({ type: 'straight', numbers: [2] }, 100)];
    // 7 is red: red wins (200 back), straight loses
    expect(settle(bets, 7, house)).toEqual({ staked: 200, returned: 200, net: 0 });
  });

  it('classic payouts give the standard 1/37 house edge', () => {
    for (const t of ['straight', 'split', 'street', 'corner', 'sixline', 'dozen', 'red'] as const) {
      expect(houseEdge(t, classic)).toBeCloseTo(1 / 37, 10);
    }
  });

  it('exposure is the negative of the player net per outcome', () => {
    const bets = [bet({ type: 'straight', numbers: [17] }, 50)];
    const exp = houseExposure(bets, classic);
    expect(exp).toHaveLength(37);
    expect(exp[17]).toBe(-1750);
    expect(exp[3]).toBe(50);
  });
});
