import type { RoomSnapshot } from '../../shared/protocol';
import { downloadCsv } from '../lib/csv';
import { money, signedMoney } from '../lib/format';
import { playerNet } from '../state/derive';
import { Icon } from './Icon';
import { Sheet } from './Sheet';

/** Settle-up: what each player bought in for, took out, still holds, and their result. */
export function Summary({ room, meId, isDealer, onClose, onLeave }: {
  room: RoomSnapshot;
  meId: string | null;
  isDealer: boolean;
  onClose: () => void;
  onLeave: () => void;
}) {
  const rows = [...room.players].sort((a, b) => playerNet(b) - playerNet(a));
  const owed = rows.reduce((a, p) => a + p.balance, 0);
  const exportCsv = () =>
    downloadCsv(`tara-${room.id}-summary.csv`, [
      ['Player', 'Bought in', 'Cashed out', 'Final balance', 'Result'],
      ...rows.map((p) => [p.name, p.deposits, p.withdrawals, p.balance, playerNet(p)]),
      [],
      ['House result', '', '', '', room.houseNet],
      ['Spins', room.spins],
    ]);
  return (
    <Sheet
      title={room.ended ? 'Game over' : 'Session summary'}
      onClose={onClose}
      wide
      footer={
        <div class="row">
          <button class="btn btn-ghost" onClick={exportCsv}>
            <Icon name="download" size={18} /> Export CSV
          </button>
          <button class="btn btn-gold" onClick={onLeave}>
            Back to lobby
          </button>
        </div>
      }
    >
      <div class="kpis">
        <div class="kpi">
          <span class="muted small">Spins</span>
          <strong>{room.spins}</strong>
        </div>
        <div class="kpi">
          <span class="muted small">House result</span>
          <strong class={room.houseNet >= 0 ? 'ok' : 'bad'}>{signedMoney(room.houseNet)}</strong>
        </div>
        <div class="kpi">
          <span class="muted small">Chips to cash out</span>
          <strong>{money(owed)}</strong>
        </div>
      </div>
      <table class="table summary-table">
        <thead>
          <tr>
            <th>Player</th>
            <th class="num">Bought in</th>
            <th class="num">Cashed out</th>
            <th class="num">Holds</th>
            <th class="num">Result</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((p) => (
            <tr key={p.id} class={p.id === meId ? 'me' : ''}>
              <td>
                {p.name}
                {p.kicked && <span class="muted small"> (removed)</span>}
              </td>
              <td class="num">{money(p.deposits)}</td>
              <td class="num">{money(p.withdrawals)}</td>
              <td class="num">{money(p.balance)}</td>
              <td class={`num ${playerNet(p) >= 0 ? 'ok' : 'bad'}`}>{signedMoney(playerNet(p))}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p class="small muted">
        {isDealer
          ? 'To settle up, pay each player the amount they hold (or record it with Cash out in Players).'
          : 'The dealer pays out what you hold. Result = what you hold + cashed out − bought in.'}
      </p>
    </Sheet>
  );
}
