import type { RoomSnapshot } from '../../../shared/protocol';
import { money, signedMoney, time } from '../../lib/format';
import { ResultBall } from '../ResultsStrip';

export function HistoryPanel({ room }: { room: RoomSnapshot }) {
  if (!room.history.length) return <p class="muted small panel-empty">No spins yet.</p>;
  return (
    <div class="stack">
      <div class="kpis">
        <div class="kpi">
          <span class="muted small">House result</span>
          <strong class={room.houseNet >= 0 ? 'ok' : 'bad'}>{signedMoney(room.houseNet)}</strong>
        </div>
        <div class="kpi">
          <span class="muted small">Spins</span>
          <strong>{room.spins}</strong>
        </div>
      </div>
      <ul class="list">
        {room.history.map((h) => (
          <li key={h.round}>
            <details>
              <summary class="list-row">
                <ResultBall n={h.number} size="sm" />
                <span class="grow">
                  Round {h.round} <span class="muted small">· {time(h.at)}</span>
                </span>
                <span class="muted small">{money(h.totalStaked)}</span>
                <span class={`num ${h.houseNet >= 0 ? 'ok' : 'bad'}`}>{signedMoney(h.houseNet)}</span>
              </summary>
              {h.results.length ? (
                <ul class="list nested">
                  {h.results.map((r) => (
                    <li key={r.playerId} class="list-row small">
                      <span class="grow">{r.name}</span>
                      <span class="muted">bet {money(r.staked)}</span>
                      <span class={r.net >= 0 ? 'ok' : 'bad'}>{signedMoney(r.net)}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p class="muted small">No bets this round.</p>
              )}
            </details>
          </li>
        ))}
      </ul>
    </div>
  );
}
