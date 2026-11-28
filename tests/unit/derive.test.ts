import { describe, expect, it } from 'vitest';
import { resolveBet } from '../../shared/engine';
import { spotTotals } from '../../src/state/derive';

describe('spotTotals', () => {
  it('shows pending chips on spots nobody has bet on yet', () => {
    const spot = resolveBet({ type: 'corner', numbers: [1, 2, 4, 5] })!;
    const totals = spotTotals([], 'me', [{ seq: 1, spot, amount: 50 }]);
    expect(totals.get(spot.key)).toMatchObject({ pending: 50, mine: 0, type: 'corner' });
  });

  it('separates my chips from other players', () => {
    const red = resolveBet({ type: 'red' })!;
    const bets = [
      { id: 'b1', playerId: 'me', ...red, amount: 10 },
      { id: 'b2', playerId: 'x', ...red, amount: 20 },
      { id: 'b3', playerId: 'y', ...red, amount: 30 },
    ];
    expect(spotTotals(bets, 'me').get('red')).toMatchObject({ mine: 10, others: 50, othersCount: 2 });
  });
});
