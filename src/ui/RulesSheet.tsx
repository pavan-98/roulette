import { BET_LABELS, BET_TYPES, houseEdge, type Payouts } from '../../shared/engine';
import type { RoomSettings } from '../../shared/protocol';
import { money } from '../lib/format';
import { Sheet } from './Sheet';

const COVERS: Record<string, string> = {
  straight: '1 number',
  split: '2 adjacent numbers (tap a line)',
  street: '3 numbers in a row (tap the row edge)',
  corner: '4 numbers (tap a corner)',
  sixline: '6 numbers, two rows (tap the row-edge corner)',
  dozen: '12 numbers',
  column: '12 numbers in a column',
  red: '18 red numbers',
  black: '18 black numbers',
  odd: '18 odd numbers',
  even: '18 even numbers',
  low: '1 to 18',
  high: '19 to 36',
};

export function PayoutTable({ payouts }: { payouts: Payouts }) {
  return (
    <table class="table">
      <thead>
        <tr>
          <th>Bet</th>
          <th>Pays</th>
          <th class="num">₹100 returns</th>
        </tr>
      </thead>
      <tbody>
        {BET_TYPES.filter((t) => payouts[t] != null).map((t) => (
          <tr key={t}>
            <td>
              <strong>{BET_LABELS[t]}</strong>
              <div class="muted small">{COVERS[t]}</div>
            </td>
            <td>{payouts[t]}:1</td>
            <td class="num">{money(100 * (payouts[t]! + 1))}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function RulesSheet({ settings, onClose }: { settings: RoomSettings; onClose: () => void }) {
  const edge = houseEdge('straight', settings.payouts);
  return (
    <Sheet title="How to play" onClose={onClose}>
      <ol class="steps">
        <li>Pick a chip, then tap the table to place it. Tap again to add more.</li>
        <li>Tap the centre of a number for a straight bet, or near a line or corner to cover several numbers.</li>
        <li>When betting closes the wheel spins. Winnings land in your balance automatically.</li>
        <li>Zero (green) loses every outside bet.</li>
      </ol>
      <h3>Payouts at this table</h3>
      <p class="muted small">
        {settings.preset === 'house' ? 'House rules' : settings.preset === 'classic' ? 'Classic casino payouts' : 'Custom payouts set by the dealer'}
        {edge != null && ` · house edge on a single number ${(edge * 100).toFixed(1)}%`}
      </p>
      <PayoutTable payouts={settings.payouts} />
      <h3>Limits</h3>
      <p class="small">
        Chips from {money(settings.minBet)} · up to {money(settings.maxBet)} per spot
        {settings.maxStakePerRound > 0 && ` · ${money(settings.maxStakePerRound)} per round`}
        {settings.roundTimer > 0 && ` · bets close ${settings.roundTimer}s after the first chip`}
      </p>
      <h3>Fair spins</h3>
      <p class="small">
        Before each round the table publishes a fingerprint (SHA-256) of a secret seed. The winning number comes from that seed,
        and the seed is revealed after the spin, so anyone can check the result was fixed before bets were placed. See
        Stats → Fairness.
      </p>
    </Sheet>
  );
}
