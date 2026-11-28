import { useMemo, useRef, useState } from 'preact/hooks';
import { colorOf, describeSpot, resolveBet, type BetInput, type BetSpot } from '../../shared/engine';
import type { RoomSnapshot } from '../../shared/protocol';
import { COLS, ROWS, hitTest, numberAt, spotAnchor } from '../lib/board';
import { chipTone, compact, money } from '../lib/format';
import { exposure, spotTotals, type SpotTotal } from '../state/derive';
import type { PendingBet } from '../state/client';

export type BoardMode = 'player' | 'dealer' | 'spectator';

interface Props {
  room: RoomSnapshot;
  mode: BoardMode;
  playerId: string | null;
  pending?: PendingBet[];
  /** Present when the viewer may bet right now. */
  onBet?: (input: BetInput, spot: BetSpot) => void;
}

const EVEN_MONEY: { type: BetInput['type']; label: string; cls?: string }[] = [
  { type: 'low', label: '1–18' },
  { type: 'even', label: 'EVEN' },
  { type: 'red', label: 'RED', cls: 'swatch-red' },
  { type: 'black', label: 'BLACK', cls: 'swatch-black' },
  { type: 'odd', label: 'ODD' },
  { type: 'high', label: '19–36' },
];

export function Board({ room, mode, playerId, pending = [], onBet }: Props) {
  const payouts = room.settings.payouts;
  const showDozens = payouts.dozen != null;
  const showColumns = payouts.column != null;
  const totals = useMemo(() => spotTotals(room.bets, playerId, pending), [room.bets, playerId, pending]);
  const heat = useMemo(() => (mode === 'dealer' ? heatmap(room) : null), [mode, room.bets, payouts]);
  const winner = room.round.phase === 'result' ? (room.history[0]?.number ?? null) : null;
  const [preview, setPreview] = useState<number[] | null>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const down = useRef<{ x: number; y: number } | null>(null);
  const interactive = !!onBet;

  const betAt = (clientX: number, clientY: number): BetInput | null => {
    const el = gridRef.current;
    if (!el) return null;
    const rect = el.getBoundingClientRect();
    const gx = ((clientX - rect.left) / rect.width) * COLS;
    const gy = ((clientY - rect.top) / rect.height) * ROWS;
    if (gx < 0 || gy < 0 || gx >= COLS || gy >= ROWS) return null;
    const c = Math.floor(gx);
    const r = Math.floor(gy);
    return hitTest(r, c, gx - c, gy - r, payouts);
  };

  const place = (input: BetInput) => {
    const spot = resolveBet(input);
    if (spot && onBet) onBet(input, spot);
  };

  const gridHandlers = interactive
    ? {
        onPointerMove: (e: PointerEvent) => {
          if (e.pointerType === 'mouse' || down.current) setPreview(betAt(e.clientX, e.clientY)?.numbers ?? null);
        },
        onPointerLeave: () => setPreview(null),
        onPointerDown: (e: PointerEvent) => {
          down.current = { x: e.clientX, y: e.clientY };
          setPreview(betAt(e.clientX, e.clientY)?.numbers ?? null);
        },
        onPointerCancel: () => {
          down.current = null;
          setPreview(null);
        },
        onPointerUp: (e: PointerEvent) => {
          const start = down.current;
          down.current = null;
          if (!start || Math.hypot(e.clientX - start.x, e.clientY - start.y) > 12) {
            setPreview(null);
            return;
          }
          const input = betAt(e.clientX, e.clientY);
          if (input) place(input);
          if (e.pointerType !== 'mouse') setTimeout(() => setPreview(null), 220);
        },
      }
    : {};

  const insideChips = [...totals.values()].filter((t) => spotAnchor(t.type, t.numbers));
  const chipFor = (key: string) => totals.get(key);
  const hl = new Set(preview ?? []);

  return (
    <div
      class={`board board-${mode} ${interactive ? 'is-live' : 'is-locked'} ${showDozens ? '' : 'no-dozens'} ${showColumns ? '' : 'no-columns'}`}
      aria-label="Betting table"
    >
      {/* zero */}
      <button
        class={`cell zero ${hl.has(0) ? 'hl' : ''} ${winner === 0 ? 'win' : ''}`}
        style={heatStyle(heat, 0)}
        disabled={!interactive}
        onClick={() => place({ type: 'straight', numbers: [0] })}
        aria-label="Zero"
      >
        <span>0</span>
        <ChipStack total={chipFor('straight:0')} mode={mode} />
      </button>

      {/* even-money strip */}
      {EVEN_MONEY.map((b, i) => (
        <OutsideCell
          key={b.type}
          cls={`even-money em-${i} ${b.cls ?? ''}`}
          label={b.label}
          input={{ type: b.type }}
          room={room}
          winner={winner}
          total={chipFor(b.type)}
          mode={mode}
          onPick={interactive ? place : undefined}
        />
      ))}

      {/* dozens */}
      {showDozens &&
        [1, 2, 3].map((d) => (
          <OutsideCell
            key={`d${d}`}
            cls={`dozen dz-${d}`}
            label={['1st 12', '2nd 12', '3rd 12'][d - 1]}
            input={{ type: 'dozen', index: d }}
            room={room}
            winner={winner}
            total={chipFor(`dozen:${d}`)}
            mode={mode}
            onPick={interactive ? place : undefined}
          />
        ))}

      {/* numbers */}
      <div class="numbers" ref={gridRef} {...gridHandlers} role="grid" aria-label="Numbers 1 to 36">
        {Array.from({ length: ROWS }, (_, r) =>
          Array.from({ length: COLS }, (_, c) => {
            const n = numberAt(r, c);
            return (
              <div
                key={n}
                role="gridcell"
                class={`cell num num-${colorOf(n)} ${hl.has(n) ? 'hl' : ''} ${winner === n ? 'win' : ''}`}
                style={heatStyle(heat, n)}
                aria-label={`${n} ${colorOf(n)}`}
                tabIndex={interactive ? 0 : -1}
                onKeyDown={(e) => {
                  if (interactive && (e.key === 'Enter' || e.key === ' ')) {
                    e.preventDefault();
                    place({ type: 'straight', numbers: [n] });
                  }
                }}
              >
                <span>{n}</span>
              </div>
            );
          }),
        )}
        {insideChips.map((t) => {
          if (t.type === 'straight' && t.numbers[0] === 0) return null;
          const a = spotAnchor(t.type, t.numbers)!;
          return (
            <div
              key={t.key}
              class="chip-anchor"
              style={{ left: `${(a.x / COLS) * 100}%`, top: `${(a.y / ROWS) * 100}%` }}
              title={describeSpot(t)}
            >
              <ChipStack total={t} mode={mode} />
            </div>
          );
        })}
      </div>

      {/* columns */}
      {showColumns &&
        [1, 2, 3].map((col) => (
          <OutsideCell
            key={`c${col}`}
            cls={`column col-${col}`}
            label="2:1"
            input={{ type: 'column', index: col }}
            room={room}
            winner={winner}
            total={chipFor(`column:${col}`)}
            mode={mode}
            onPick={interactive ? place : undefined}
          />
        ))}
    </div>
  );
}

function OutsideCell({
  cls,
  label,
  input,
  room,
  winner,
  total,
  mode,
  onPick,
}: {
  cls: string;
  label: string;
  input: BetInput;
  room: RoomSnapshot;
  winner: number | null;
  total?: SpotTotal;
  mode: BoardMode;
  onPick?: (input: BetInput) => void;
}) {
  const spot = resolveBet(input)!;
  const off = room.settings.payouts[spot.type] == null;
  const wins = winner != null && spot.numbers.includes(winner);
  return (
    <button
      class={`cell outside ${cls} ${off ? 'off' : ''} ${wins ? 'win' : ''}`}
      disabled={!onPick || off}
      onClick={() => onPick?.(input)}
      aria-label={`${describeSpot(spot)}${off ? ' (not offered)' : ''}`}
    >
      <span class="outside-label">{label}</span>
      <ChipStack total={total} mode={mode} />
    </button>
  );
}

function ChipStack({ total, mode }: { total?: SpotTotal; mode: BoardMode }) {
  if (!total) return null;
  if (mode !== 'player') {
    const sum = total.mine + total.others;
    if (!sum) return null;
    return (
      <span class={`chip ${chipTone(sum)}`} title={`${money(sum)} from ${total.othersCount} player(s)`}>
        {compact(sum)}
        {total.othersCount > 1 && <span class="chip-badge">{total.othersCount}</span>}
      </span>
    );
  }
  const mine = total.mine + total.pending;
  if (mine > 0) {
    return (
      <span class={`chip ${chipTone(mine)} ${total.mine === 0 ? 'ghost' : ''}`} title={`Your bet: ${money(mine)}`}>
        {compact(mine)}
        {total.othersCount > 0 && <span class="chip-badge">+{total.othersCount}</span>}
      </span>
    );
  }
  if (total.others > 0) {
    return <span class="chip chip-others" title={`${total.othersCount} other player(s): ${money(total.others)}`} />;
  }
  return null;
}

function heatmap(room: RoomSnapshot): number[] | null {
  if (!room.bets.length) return null;
  const { perNumber } = exposure(room);
  const losses = perNumber.map((net) => Math.max(0, -net));
  const max = Math.max(...losses);
  return max > 0 ? losses.map((l) => l / max) : null;
}

function heatStyle(heat: number[] | null, n: number) {
  if (!heat || heat[n] <= 0) return undefined;
  return { '--heat': heat[n].toFixed(3) } as Record<string, string>;
}
