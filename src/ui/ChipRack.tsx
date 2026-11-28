import { useState } from 'preact/hooks';
import { CHIP_VALUES, chipTone, compact, money } from '../lib/format';
import { haptic, sfx } from '../lib/sound';
import { useGame } from '../state/context';
import { myStake } from '../state/derive';
import { updateProfile } from '../state/session';
import { Icon } from './Icon';
import { Sheet } from './Sheet';

export function allowedChips(minBet: number, maxBet: number): number[] {
  const list = CHIP_VALUES.filter((v) => v >= minBet && v <= maxBet);
  if (!list.includes(minBet)) list.unshift(minBet);
  return list.slice(0, 6);
}

export function ChipRack({ chip, setChip }: { chip: number; setChip: (v: number) => void }) {
  const { client, state, room, you } = useGame();
  const [custom, setCustom] = useState(false);
  const s = room.settings;
  const chips = allowedChips(s.minBet, s.maxBet);
  const betting = room.round.phase === 'betting' && !room.ended && state.status === 'open';
  const stake = myStake(room, you.playerId) + state.pendingBets.reduce((a, p) => a + p.amount, 0);
  const me = room.players.find((p) => p.id === you.playerId);
  const broke = !!me && me.balance < s.minBet && stake === 0;

  const pick = (v: number) => {
    setChip(v);
    updateProfile({ chip: v });
    haptic(5);
  };

  const run = async (fn: () => Promise<{ ok: boolean }>, sound = true) => {
    const res = await fn();
    if (res.ok && sound) sfx.chip();
  };

  return (
    <div class="rack">
      <div class="rack-chips" role="radiogroup" aria-label="Chip value">
        {chips.map((v) => (
          <button
            key={v}
            role="radio"
            aria-checked={chip === v}
            class={`chip chip-lg ${chipTone(v)} ${chip === v ? 'selected' : ''}`}
            onClick={() => pick(v)}
          >
            {compact(v)}
          </button>
        ))}
        <button
          role="radio"
          aria-checked={!chips.includes(chip)}
          class={`chip chip-lg chip-custom ${!chips.includes(chip) ? 'selected ' + chipTone(chip) : ''}`}
          onClick={() => setCustom(true)}
          aria-label="Custom chip value"
        >
          {chips.includes(chip) ? <Icon name="plus" size={18} /> : compact(chip)}
        </button>
      </div>

      <div class="rack-actions">
        <div class="rack-stake">
          <span class="muted small">On table</span>
          <strong>{money(stake)}</strong>
        </div>
        <button class="act" disabled={!betting || stake === 0} onClick={() => run(client.undo)} aria-label="Undo last bet">
          <Icon name="undo" />
          <span>Undo</span>
        </button>
        <button class="act" disabled={!betting || stake === 0} onClick={() => run(client.clear, false)} aria-label="Clear bets">
          <Icon name="clear" />
          <span>Clear</span>
        </button>
        {stake === 0 ? (
          <button class="act" disabled={!betting} onClick={() => run(client.repeat)} aria-label="Repeat last round's bets">
            <Icon name="repeat" />
            <span>Repeat</span>
          </button>
        ) : (
          <button class="act" disabled={!betting} onClick={() => run(client.double)} aria-label="Double all bets">
            <span class="act-x2">×2</span>
            <span>Double</span>
          </button>
        )}
        {you.canDeal &&
          (broke && room.mode === 'solo' ? (
            <button class="btn btn-gold spin-btn" onClick={() => client.rebuy()}>
              Rebuy
            </button>
          ) : (
            <button
              class="btn btn-gold spin-btn"
              disabled={!(room.round.phase === 'betting' || room.round.phase === 'closed') || stake === 0}
              onClick={() => client.spin()}
            >
              Spin
            </button>
          ))}
      </div>

      {custom && (
        <CustomChip
          min={s.minBet}
          max={s.maxBet}
          initial={chip}
          onClose={() => setCustom(false)}
          onPick={(v) => {
            pick(v);
            setCustom(false);
          }}
        />
      )}
    </div>
  );
}

function CustomChip({
  min,
  max,
  initial,
  onPick,
  onClose,
}: {
  min: number;
  max: number;
  initial: number;
  onPick: (v: number) => void;
  onClose: () => void;
}) {
  const [value, setValue] = useState(String(initial));
  const n = Number(value);
  const valid = Number.isInteger(n) && n >= min && n <= max;
  return (
    <Sheet title="Custom chip" onClose={onClose}>
      <form
        class="stack"
        onSubmit={(e) => {
          e.preventDefault();
          if (valid) onPick(n);
        }}
      >
        <label class="field">
          <span>Amount (₹{min}–₹{max})</span>
          <input
            type="number"
            inputMode="numeric"
            min={min}
            max={max}
            step={1}
            value={value}
            onInput={(e) => setValue((e.target as HTMLInputElement).value)}
            autoFocus
          />
        </label>
        <button class="btn btn-gold" disabled={!valid}>
          Use {valid ? money(n) : 'chip'}
        </button>
      </form>
    </Sheet>
  );
}
