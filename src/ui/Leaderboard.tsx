import type { RoomSnapshot } from '../../shared/protocol';
import { money, signedMoney } from '../lib/format';
import { playerNet } from '../state/derive';

export function Leaderboard({ room, meId, compact = false }: { room: RoomSnapshot; meId?: string | null; compact?: boolean }) {
  const players = room.players.filter((p) => !p.kicked).sort((a, b) => b.balance + b.staked - (a.balance + a.staked));
  if (!players.length) return <p class="muted small">No players yet.</p>;
  return (
    <ol class={`leaderboard ${compact ? 'compact' : ''}`}>
      {players.map((p, i) => (
        <li key={p.id} class={p.id === meId ? 'me' : ''}>
          <span class="rank">{i + 1}</span>
          <span class={`dot ${p.connected ? 'dot-open' : 'dot-closed'}`} title={p.connected ? 'Online' : 'Away'} />
          <span class="grow name">
            {p.name}
            {p.id === meId && <span class="muted"> (you)</span>}
          </span>
          {p.staked > 0 && <span class="muted small">{money(p.staked)} in play</span>}
          <span class="num">{money(p.balance)}</span>
          {!compact && <span class={`num small ${playerNet(p) >= 0 ? 'ok' : 'bad'}`}>{signedMoney(playerNet(p))}</span>}
        </li>
      ))}
    </ol>
  );
}
