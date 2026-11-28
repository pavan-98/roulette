import type { LedgerKind, RoomSnapshot } from '../../../shared/protocol';
import { downloadCsv } from '../../lib/csv';
import { signedMoney, money, time } from '../../lib/format';
import { Icon } from '../Icon';

const KIND: Record<LedgerKind, string> = {
  join: 'Joined',
  deposit: 'Chips added',
  withdraw: 'Cashed out',
  round: 'Round',
  kick: 'Removed',
  rebuy: 'Rebuy',
};

export function exportLedger(room: RoomSnapshot) {
  downloadCsv(`tara-${room.id}-ledger.csv`, [
    ['Time', 'Player', 'Type', 'Amount', 'Balance after', 'Note'],
    ...room.ledger.map((l) => [new Date(l.at).toISOString(), l.name, KIND[l.kind], l.amount, l.balanceAfter, l.note]),
  ]);
}

export function LedgerPanel({ room }: { room: RoomSnapshot }) {
  const entries = [...room.ledger].reverse();
  return (
    <div class="stack">
      <div class="row between">
        <span class="muted small">Every chip movement, newest first</span>
        <button class="btn btn-sm btn-ghost" onClick={() => exportLedger(room)} disabled={!entries.length}>
          <Icon name="download" size={16} /> CSV
        </button>
      </div>
      {entries.length === 0 ? (
        <p class="muted small panel-empty">Nothing yet.</p>
      ) : (
        <ul class="list">
          {entries.map((l) => (
            <li key={l.id} class="list-row small">
              <span class="muted">{time(l.at)}</span>
              <span class="grow">
                <strong>{l.name}</strong> · {KIND[l.kind]}
                {l.note && <span class="muted"> · {l.note}</span>}
              </span>
              {l.kind !== 'kick' && <span class={l.amount >= 0 ? 'ok' : 'bad'}>{signedMoney(l.amount)}</span>}
              <span class="muted num">{money(l.balanceAfter)}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
