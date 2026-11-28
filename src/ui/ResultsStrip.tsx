import { colorOf } from '../../shared/engine';
import { useGame } from '../state/context';

export function ResultBall({ n, size = 'md' }: { n: number; size?: 'sm' | 'md' | 'lg' }) {
  const color = colorOf(n);
  return <span class={`ball ball-${color} ball-${size}`}>{n}</span>;
}

/** Most recent results, newest first. Hidden while the wheel is still spinning for the newest one. */
export function ResultsStrip({ onOpen, max = 14 }: { onOpen?: () => void; max?: number }) {
  const { room } = useGame();
  const items = room.history.slice(0, max);
  return (
    <button class="results-strip" onClick={onOpen} aria-label="Recent results and statistics" disabled={!onOpen}>
      {items.length === 0 ? (
        <span class="muted small">No spins yet</span>
      ) : (
        items.map((h, i) => (
          <span key={h.round} class={i === 0 ? 'latest' : ''}>
            <ResultBall n={h.number} size={i === 0 ? 'md' : 'sm'} />
          </span>
        ))
      )}
    </button>
  );
}
