import { describe, expect, it } from 'vitest';
import { PAYOUT_PRESETS, resolveBet } from '../../shared/engine';
import { COLS, ROWS, hitTest, spotAnchor } from '../../src/lib/board';

describe('board hit testing', () => {
  it('every tap position yields a legal bet whose chip sits near the tap', () => {
    const steps = [0.05, 0.2, 0.5, 0.8, 0.95];
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        for (const fx of steps) {
          for (const fy of steps) {
            const bet = hitTest(r, c, fx, fy, PAYOUT_PRESETS.classic);
            const spot = resolveBet(bet);
            expect(spot, `r${r} c${c} ${fx},${fy} → ${JSON.stringify(bet)}`).not.toBeNull();
            const anchor = spotAnchor(spot!.type, spot!.numbers);
            expect(anchor).not.toBeNull();
            const dx = Math.abs(anchor!.x - (c + fx));
            const dy = Math.abs(anchor!.y - (r + fy));
            expect(Math.max(dx, dy)).toBeLessThanOrEqual(0.5);
          }
        }
      }
    }
  });

  it('centre is straight, edges and corners give inside bets', () => {
    expect(hitTest(0, 0, 0.5, 0.5)).toEqual({ type: 'straight', numbers: [1] });
    expect(hitTest(0, 0, 0.9, 0.5)).toEqual({ type: 'split', numbers: [1, 2] });
    expect(hitTest(0, 0, 0.5, 0.9)).toEqual({ type: 'split', numbers: [1, 4] });
    expect(hitTest(0, 0, 0.1, 0.5)).toEqual({ type: 'street', numbers: [1, 2, 3] });
    expect(hitTest(0, 0, 0.9, 0.9)).toEqual({ type: 'corner', numbers: [1, 2, 4, 5] });
    expect(hitTest(0, 0, 0.1, 0.9).type).toBe('sixline');
    expect(hitTest(0, 1, 0.5, 0.1)).toEqual({ type: 'split', numbers: [0, 2] });
    expect(hitTest(0, 0, 0.1, 0.1)).toEqual({ type: 'corner', numbers: [0, 1, 2, 3] });
    expect(hitTest(11, 2, 0.5, 0.95)).toEqual({ type: 'straight', numbers: [36] });
  });

  it('falls back to straight bets when a type is not offered', () => {
    expect(hitTest(0, 0, 0.9, 0.5, PAYOUT_PRESETS.house)).toEqual({ type: 'straight', numbers: [1] });
  });
});
