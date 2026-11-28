import { useState } from 'preact/hooks';
import type { PublicPlayer } from '../../../shared/protocol';
import { money, signedMoney } from '../../lib/format';
import { useGame } from '../../state/context';
import { playerNet } from '../../state/derive';
import { toast } from '../../state/toasts';
import { Icon } from '../Icon';
import { Sheet } from '../Sheet';

export function PlayersPanel({ onInvite }: { onInvite: () => void }) {
  const { client, room } = useGame();
  const [editing, setEditing] = useState<string | null>(null);
  const active = room.players.filter((p) => !p.kicked);
  const removed = room.players.filter((p) => p.kicked);
  const editingPlayer = room.players.find((p) => p.id === editing);

  const quick = async (p: PublicPlayer, amount: number) => {
    const res = await client.adjust(p.id, amount, 'Quick add');
    if (res.ok) toast(`Added ${money(amount)} for ${p.name}`, 'success');
  };

  return (
    <div class="stack">
      <div class="row between">
        <span class="muted small">
          {active.filter((p) => p.connected).length} online · {active.length}/{room.settings.maxPlayers} seats
          {room.spectators > 0 && ` · ${room.spectators} watching`}
        </span>
        <div class="row">
          <button
            class={`btn btn-sm ${room.settings.locked ? 'btn-gold' : 'btn-ghost'}`}
            onClick={() => client.settings({ locked: !room.settings.locked })}
            aria-pressed={room.settings.locked}
          >
            <Icon name="lock" size={16} /> {room.settings.locked ? 'Locked' : 'Lock'}
          </button>
          <button class="btn btn-sm btn-ghost" onClick={onInvite}>
            <Icon name="share" size={16} /> Invite
          </button>
        </div>
      </div>
      {active.length === 0 && (
        <div class="empty">
          <p>No players yet.</p>
          <button class="btn btn-gold" onClick={onInvite}>
            Show invite code
          </button>
        </div>
      )}
      <ul class="player-cards">
        {active.map((p) => (
          <li key={p.id} class="player-card" data-testid={`player-${p.name}`}>
            <div class="row between">
              <div class="row">
                <span class={`dot ${p.connected ? 'dot-open' : 'dot-closed'}`} title={p.connected ? 'Online' : 'Away'} />
                <strong>{p.name}</strong>
              </div>
              <strong class="num" data-testid="player-balance">
                {money(p.balance)}
              </strong>
            </div>
            <div class="row between muted small">
              <span>
                In play {money(p.staked)} · bought {money(p.deposits)}
                {p.withdrawals > 0 && ` · cashed ${money(p.withdrawals)}`}
              </span>
              <span class={playerNet(p) >= 0 ? 'ok' : 'bad'}>{signedMoney(playerNet(p))}</span>
            </div>
            <div class="row wrap">
              {[100, 500, 1000].map((v) => (
                <button key={v} class="btn btn-sm btn-ghost" onClick={() => quick(p, v)}>
                  +{money(v)}
                </button>
              ))}
              <button class="btn btn-sm btn-gold" onClick={() => setEditing(p.id)}>
                Manage
              </button>
            </div>
          </li>
        ))}
      </ul>
      {removed.length > 0 && (
        <details>
          <summary class="muted small">Removed players ({removed.length})</summary>
          <ul class="list">
            {removed.map((p) => (
              <li key={p.id} class="list-row">
                <span class="grow">{p.name}</span>
                <span class="num">{money(p.balance)}</span>
                {p.balance > 0 && (
                  <button class="btn btn-sm btn-ghost" onClick={() => client.adjust(p.id, -p.balance, 'Cashed out after removal')}>
                    Cash out
                  </button>
                )}
              </li>
            ))}
          </ul>
        </details>
      )}
      {editingPlayer && <ManagePlayer player={editingPlayer} onClose={() => setEditing(null)} />}
    </div>
  );
}

function ManagePlayer({ player, onClose }: { player: PublicPlayer; onClose: () => void }) {
  const { client } = useGame();
  const [mode, setMode] = useState<'add' | 'cash'>('add');
  const [value, setValue] = useState('');
  const [note, setNote] = useState('');
  const [confirmKick, setConfirmKick] = useState(false);
  const n = Number(value);
  const valid = Number.isInteger(n) && n > 0 && (mode === 'add' || n <= player.balance);

  const submit = async (e: Event) => {
    e.preventDefault();
    if (!valid) return;
    const res = await client.adjust(player.id, mode === 'add' ? n : -n, note || undefined);
    if (res.ok) {
      toast(mode === 'add' ? `Added ${money(n)} for ${player.name}` : `Cashed out ${money(n)} for ${player.name}`, 'success');
      onClose();
    }
  };

  return (
    <Sheet title={player.name} onClose={onClose}>
      <p class="muted small">
        Balance {money(player.balance)} · in play {money(player.staked)}
      </p>
      <div class="segmented" role="tablist">
        <button class={mode === 'add' ? 'on' : ''} onClick={() => setMode('add')} role="tab" aria-selected={mode === 'add'}>
          Add chips
        </button>
        <button class={mode === 'cash' ? 'on' : ''} onClick={() => setMode('cash')} role="tab" aria-selected={mode === 'cash'}>
          Cash out
        </button>
      </div>
      <form class="stack" onSubmit={submit}>
        <label class="field">
          <span>Amount</span>
          <input
            type="number"
            inputMode="numeric"
            min={1}
            step={1}
            value={value}
            onInput={(e) => setValue((e.target as HTMLInputElement).value)}
            placeholder="₹"
            autoFocus
          />
        </label>
        <div class="row wrap">
          {(mode === 'add' ? [100, 500, 1000, 5000] : [100, 500]).map((v) => (
            <button type="button" key={v} class="btn btn-sm btn-ghost" onClick={() => setValue(String(v))}>
              {money(v)}
            </button>
          ))}
          {mode === 'cash' && player.balance > 0 && (
            <button type="button" class="btn btn-sm btn-ghost" onClick={() => setValue(String(player.balance))}>
              All ({money(player.balance)})
            </button>
          )}
        </div>
        <label class="field">
          <span>Note (optional)</span>
          <input type="text" maxLength={60} value={note} onInput={(e) => setNote((e.target as HTMLInputElement).value)} placeholder="e.g. paid cash" />
        </label>
        <button class="btn btn-gold" disabled={!valid}>
          {mode === 'add' ? `Add ${valid ? money(n) : ''}` : `Cash out ${valid ? money(n) : ''}`}
        </button>
      </form>
      <hr />
      {confirmKick ? (
        <div class="stack">
          <p class="small">
            Remove {player.name}? Their open bets are refunded and their balance ({money(player.balance)}) stays in the ledger for
            settling up.
          </p>
          <div class="row">
            <button class="btn btn-ghost" onClick={() => setConfirmKick(false)}>
              Keep
            </button>
            <button
              class="btn btn-danger"
              onClick={async () => {
                const res = await client.kick(player.id);
                if (res.ok) onClose();
              }}
            >
              Remove player
            </button>
          </div>
        </div>
      ) : (
        <button class="btn btn-ghost danger-text" onClick={() => setConfirmKick(true)}>
          Remove from table…
        </button>
      )}
    </Sheet>
  );
}
