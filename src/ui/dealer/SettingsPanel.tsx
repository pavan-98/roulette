import { useEffect, useState } from 'preact/hooks';
import { BET_LABELS, BET_TYPES, PAYOUT_PRESETS, houseEdge, type Payouts, type PayoutPreset } from '../../../shared/engine';
import type { RoomSettings } from '../../../shared/protocol';
import { useGame } from '../../state/context';
import { toast } from '../../state/toasts';

type Draft = Omit<RoomSettings, 'payouts' | 'locked'> & { payouts: Payouts };

const toDraft = (s: RoomSettings): Draft => ({
  minBet: s.minBet,
  maxBet: s.maxBet,
  maxStakePerRound: s.maxStakePerRound,
  preset: s.preset,
  payouts: { ...s.payouts },
  roundTimer: s.roundTimer,
  maxPlayers: s.maxPlayers,
  startingBalance: s.startingBalance,
});

export function SettingsPanel({ onEnd }: { onEnd: () => void }) {
  const { client, room } = useGame();
  const [draft, setDraft] = useState<Draft>(() => toDraft(room.settings));
  const [saving, setSaving] = useState(false);
  const live = toDraft(room.settings);
  const dirty = JSON.stringify(draft) !== JSON.stringify(live);
  const locked = room.bets.length > 0 || room.round.phase !== 'betting';

  // follow changes made elsewhere when there is nothing unsaved here
  useEffect(() => {
    if (!dirty) setDraft(toDraft(room.settings));
  }, [JSON.stringify(room.settings)]);

  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setDraft({ ...draft, [k]: v });
  const setPreset = (preset: PayoutPreset) =>
    setDraft({ ...draft, preset, payouts: preset === 'custom' ? draft.payouts : { ...PAYOUT_PRESETS[preset] } });

  const save = async (e: Event) => {
    e.preventDefault();
    const patch: Partial<RoomSettings> = {};
    for (const k of Object.keys(draft) as (keyof Draft)[]) {
      if (JSON.stringify(draft[k]) !== JSON.stringify(live[k])) (patch as Record<string, unknown>)[k] = draft[k];
    }
    if (patch.payouts && draft.preset !== 'custom') delete patch.payouts;
    if (patch.preset === 'custom') patch.payouts = draft.payouts;
    setSaving(true);
    const res = await client.settings(patch);
    setSaving(false);
    if (res.ok) toast('Table settings saved', 'success');
  };

  return (
    <form class="stack settings" onSubmit={save}>
      <fieldset>
        <legend>Payouts</legend>
        {locked && <p class="notice small">Payouts and limits can be changed between rounds, before anyone bets.</p>}
        <div class="segmented" role="radiogroup" aria-label="Payout preset">
          {(['house', 'classic', 'custom'] as const).map((p) => (
            <button
              type="button"
              key={p}
              role="radio"
              aria-checked={draft.preset === p}
              class={draft.preset === p ? 'on' : ''}
              onClick={() => setPreset(p)}
            >
              {p === 'house' ? 'House rules' : p === 'classic' ? 'Classic' : 'Custom'}
            </button>
          ))}
        </div>
        <p class="muted small">
          {draft.preset === 'house' && 'Original Tara rules: a number pays 3×, red/black, odd/even and halves pay 2×.'}
          {draft.preset === 'classic' && 'Standard European payouts (35:1 down to 1:1) with every bet type on the felt.'}
          {draft.preset === 'custom' && 'Set each payout yourself. Leave a bet off to remove it from the table.'}
        </p>
        <table class="table payout-editor">
          <thead>
            <tr>
              <th>Bet</th>
              <th>Pays (x:1)</th>
              <th class="num">House edge</th>
            </tr>
          </thead>
          <tbody>
            {BET_TYPES.map((t) => {
              const m = draft.payouts[t];
              const edge = houseEdge(t, draft.payouts);
              return (
                <tr key={t} class={m == null ? 'off' : ''}>
                  <td>{BET_LABELS[t]}</td>
                  <td>
                    {draft.preset === 'custom' ? (
                      <span class="row">
                        <input
                          type="checkbox"
                          checked={m != null}
                          aria-label={`Offer ${BET_LABELS[t]}`}
                          onChange={(e) =>
                            set('payouts', {
                              ...draft.payouts,
                              [t]: (e.target as HTMLInputElement).checked ? (PAYOUT_PRESETS.classic[t] ?? 1) : null,
                            })
                          }
                        />
                        <input
                          type="number"
                          class="mini"
                          min={1}
                          max={1000}
                          disabled={m == null}
                          value={m ?? ''}
                          aria-label={`${BET_LABELS[t]} payout`}
                          onInput={(e) => set('payouts', { ...draft.payouts, [t]: Number((e.target as HTMLInputElement).value) || 1 })}
                        />
                      </span>
                    ) : m == null ? (
                      <span class="muted">off</span>
                    ) : (
                      `${m}:1`
                    )}
                  </td>
                  <td class={`num small ${edge != null && edge < 0 ? 'bad' : ''}`}>
                    {edge == null ? '–' : `${(edge * 100).toFixed(1)}%`}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <p class="muted small">A negative house edge means players are favoured on that bet.</p>
      </fieldset>

      <fieldset>
        <legend>Limits</legend>
        <div class="grid2">
          <NumberField label="Smallest chip (₹)" value={draft.minBet} min={1} onChange={(v) => set('minBet', v)} />
          <NumberField label="Max per spot (₹)" value={draft.maxBet} min={1} onChange={(v) => set('maxBet', v)} />
          <NumberField
            label="Max per round (₹, 0 = none)"
            value={draft.maxStakePerRound}
            min={0}
            onChange={(v) => set('maxStakePerRound', v)}
          />
          <NumberField
            label="Starting chips for new players (₹)"
            value={draft.startingBalance}
            min={0}
            onChange={(v) => set('startingBalance', v)}
          />
        </div>
      </fieldset>

      <fieldset>
        <legend>Table</legend>
        <div class="grid2">
          <label class="field">
            <span>Round timer</span>
            <select value={String(draft.roundTimer)} onChange={(e) => set('roundTimer', Number((e.target as HTMLSelectElement).value))}>
              <option value="0">Off · I spin manually</option>
              {[15, 20, 30, 45, 60, 90].map((s) => (
                <option key={s} value={String(s)}>
                  {s}s after first bet, then auto-spin
                </option>
              ))}
            </select>
          </label>
          <NumberField label="Seats" value={draft.maxPlayers} min={1} max={50} onChange={(v) => set('maxPlayers', v)} />
        </div>
      </fieldset>

      <div class="row sticky-save">
        <button type="button" class="btn btn-ghost" disabled={!dirty} onClick={() => setDraft(toDraft(room.settings))}>
          Reset
        </button>
        <button class="btn btn-gold" disabled={!dirty || saving}>
          Save settings
        </button>
      </div>

      <fieldset class="danger-zone">
        <legend>End of the night</legend>
        <p class="small muted">Ending the game refunds open bets, stops play and shows everyone the settle-up summary.</p>
        <button type="button" class="btn btn-danger" onClick={onEnd} disabled={room.ended}>
          End game…
        </button>
      </fieldset>
    </form>
  );
}

function NumberField({
  label,
  value,
  min,
  max,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max?: number;
  onChange: (v: number) => void;
}) {
  const [text, setText] = useState(String(value));
  useEffect(() => setText(String(value)), [value]);
  const commit = (raw: string) => {
    const n = Math.floor(Number(raw));
    const clamped = Number.isFinite(n) ? Math.min(max ?? Infinity, Math.max(min, n)) : min;
    setText(String(clamped));
    onChange(clamped);
  };
  return (
    <label class="field">
      <span>{label}</span>
      <input
        type="number"
        inputMode="numeric"
        min={min}
        max={max}
        step={1}
        value={text}
        onInput={(e) => {
          const raw = (e.target as HTMLInputElement).value;
          setText(raw);
          if (raw !== '' && Number(raw) >= min && (max == null || Number(raw) <= max)) onChange(Math.floor(Number(raw)));
        }}
        onBlur={(e) => commit((e.target as HTMLInputElement).value)}
      />
    </label>
  );
}
