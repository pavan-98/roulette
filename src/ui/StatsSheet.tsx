import { useMemo, useState } from 'preact/hooks';
import { verifySpin } from '../../shared/fair';
import type { RoomSnapshot } from '../../shared/protocol';
import { signedMoney, time } from '../lib/format';
import { numberStats } from '../state/derive';
import { ResultBall } from './ResultsStrip';
import { Sheet } from './Sheet';

export function StatsSheet({ room, onClose }: { room: RoomSnapshot; onClose: () => void }) {
  const [tab, setTab] = useState<'stats' | 'fair'>('stats');
  const stats = useMemo(() => numberStats(room), [room.history]);
  const pct = (n: number) => (stats.total ? `${Math.round((n / stats.total) * 100)}%` : '–');
  return (
    <Sheet title="Results" onClose={onClose} wide>
      <div class="tabs" role="tablist">
        <button role="tab" aria-selected={tab === 'stats'} class={tab === 'stats' ? 'on' : ''} onClick={() => setTab('stats')}>
          Stats
        </button>
        <button role="tab" aria-selected={tab === 'fair'} class={tab === 'fair' ? 'on' : ''} onClick={() => setTab('fair')}>
          Fairness
        </button>
      </div>
      {tab === 'stats' ? (
        stats.total === 0 ? (
          <p class="muted">No spins yet.</p>
        ) : (
          <div class="stack">
            <p class="muted small">Last {stats.total} spins</p>
            <div class="split-bar" aria-label="Red, zero and black share">
              <span class="seg seg-red" style={{ flex: stats.red || 0.001 }}>{pct(stats.red)}</span>
              <span class="seg seg-green" style={{ flex: stats.zero || 0.001 }}>{stats.zero ? pct(stats.zero) : ''}</span>
              <span class="seg seg-black" style={{ flex: stats.black || 0.001 }}>{pct(stats.black)}</span>
            </div>
            <div class="kv">
              <span>Odd</span>
              <strong>{pct(stats.odd)}</strong>
              <span>Even</span>
              <strong>{pct(stats.even)}</strong>
            </div>
            <div>
              <h3>Hot</h3>
              <div class="ball-row">
                {stats.hot.map((n) => (
                  <span key={n} class="ball-count">
                    <ResultBall n={n} /> ×{stats.counts[n]}
                  </span>
                ))}
              </div>
            </div>
            <div>
              <h3>Cold</h3>
              <div class="ball-row">
                {stats.cold.map((n) => (
                  <span key={n} class="ball-count">
                    <ResultBall n={n} /> ×{stats.counts[n]}
                  </span>
                ))}
              </div>
            </div>
            <p class="muted small">Every spin is independent: past results never change the odds.</p>
          </div>
        )
      ) : (
        <FairnessList room={room} />
      )}
    </Sheet>
  );
}

function FairnessList({ room }: { room: RoomSnapshot }) {
  const rows = useMemo(
    () =>
      room.history.slice(0, 30).map((h) => ({
        h,
        ok: verifySpin({ roomId: room.id, round: h.round, commit: h.commit, seed: h.seed, number: h.number }),
      })),
    [room.history],
  );
  return (
    <div class="stack">
      <p class="small">
        Current round {room.round.no} is committed to <code class="hash">{room.round.commit.slice(0, 16)}…</code>. Each row below
        was re-checked on this device.
      </p>
      <ul class="list">
        {rows.map(({ h, ok }) => (
          <li key={h.round} class="list-row">
            <ResultBall n={h.number} size="sm" />
            <div class="grow">
              <div>
                Round {h.round} · {time(h.at)}
                {room.mode === 'table' && h.totalStaked > 0 && <span class="muted"> · house {signedMoney(h.houseNet)}</span>}
              </div>
              <code class="hash">seed {h.seed.slice(0, 20)}…</code>
            </div>
            <span class={ok ? 'ok' : 'bad'}>{ok ? '✓ verified' : '✗ mismatch'}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
