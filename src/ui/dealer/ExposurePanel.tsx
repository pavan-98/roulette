import { colorOf, describeSpot } from '../../../shared/engine';
import type { RoomSnapshot } from '../../../shared/protocol';
import { money, signedMoney } from '../../lib/format';
import { exposure, tableStake } from '../../state/derive';

/** What the house wins or loses on each possible number, plus who bet what. */
export function ExposurePanel({ room }: { room: RoomSnapshot }) {
  const total = tableStake(room);
  if (!total) return <p class="muted small panel-empty">No bets on the table yet.</p>;
  const { perNumber, worst, best } = exposure(room);
  const max = Math.max(1, ...perNumber.map(Math.abs));
  const byPlayer = new Map<string, { name: string; items: string[]; total: number }>();
  for (const b of room.bets) {
    const p = room.players.find((x) => x.id === b.playerId);
    const entry = byPlayer.get(b.playerId) ?? { name: p?.name ?? '?', items: [], total: 0 };
    entry.items.push(`${describeSpot(b)} ${money(b.amount)}`);
    entry.total += b.amount;
    byPlayer.set(b.playerId, entry);
  }
  return (
    <div class="stack">
      <div class="kpis">
        <div class="kpi">
          <span class="muted small">On table</span>
          <strong>{money(total)}</strong>
        </div>
        <div class="kpi">
          <span class="muted small">Worst case</span>
          <strong class={worst.net < 0 ? 'bad' : 'ok'}>
            {signedMoney(worst.net)} <span class="muted small">on {worst.number}</span>
          </strong>
        </div>
        <div class="kpi">
          <span class="muted small">Best case</span>
          <strong class={best.net < 0 ? 'bad' : 'ok'}>
            {signedMoney(best.net)} <span class="muted small">on {best.number}</span>
          </strong>
        </div>
      </div>
      <figure class="exposure">
        <svg viewBox="0 0 370 100" preserveAspectRatio="none" role="img" aria-label="House result for each number">
          <line x1="0" x2="370" y1="50" y2="50" class="axis" />
          {perNumber.map((net, n) => {
            const h = (Math.abs(net) / max) * 48;
            return (
              <rect
                key={n}
                x={n * 10 + 1}
                width={8}
                y={net >= 0 ? 50 - h : 50}
                height={Math.max(0.5, h)}
                class={net >= 0 ? 'bar-good' : 'bar-bad'}
              >
                <title>
                  {n} {colorOf(n)}: house {signedMoney(net)}
                </title>
              </rect>
            );
          })}
        </svg>
        <figcaption class="muted small">House result if each number 0–36 hits (above the line = house wins)</figcaption>
      </figure>
      <ul class="list">
        {[...byPlayer.values()].map((p) => (
          <li key={p.name} class="list-row">
            <div class="grow">
              <strong>{p.name}</strong>
              <div class="muted small">{p.items.join(' · ')}</div>
            </div>
            <span class="num">{money(p.total)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
