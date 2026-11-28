import { colorOf } from '../../shared/engine';
import { money } from '../lib/format';
import { shareUrl } from '../state/api';
import { useGame } from '../state/context';
import { tableStake } from '../state/derive';
import { Board } from './Board';
import { Leaderboard } from './Leaderboard';
import { PhaseBanner } from './PhaseBanner';
import { ResultBall } from './ResultsStrip';
import { QrCode } from './ShareSheet';
import { Icon } from './Icon';
import { Wheel } from './Wheel';

/** Read-only "big screen" view for a TV or laptop at the party. */
export function SpectatorView({ onLeave }: { onLeave: () => void }) {
  const { room } = useGame();
  const last = room.history[0];
  return (
    <div class="screen spectator">
      <button class="icon-btn spectator-exit" onClick={onLeave} aria-label="Leave">
        <Icon name="back" />
      </button>
      <section class="spec-main">
        <Wheel />
        <PhaseBanner />
        {last && room.round.phase === 'result' && (
          <div class={`spec-last result-${colorOf(last.number)}`}>
            {last.results
              .filter((r) => r.net > 0)
              .sort((a, b) => b.net - a.net)
              .slice(0, 3)
              .map((r) => (
                <span key={r.playerId}>
                  🎉 {r.name} +{money(r.net)}
                </span>
              ))}
          </div>
        )}
      </section>
      <aside class="spec-side">
        <div class="panel">
          <div class="row between">
            <h3>Join the table</h3>
            <span class="room-code-big small-code">{room.id}</span>
          </div>
          <div class="row">
            <QrCode text={shareUrl(room.id)} size={120} />
            <p class="small muted">
              Scan or open <strong>{location.host}</strong> and enter the code.
            </p>
          </div>
        </div>
        <div class="panel">
          <h3>Last results</h3>
          <div class="ball-row">
            {room.history.slice(0, 12).map((h) => (
              <ResultBall key={h.round} n={h.number} size="md" />
            ))}
          </div>
        </div>
        <div class="panel">
          <h3>
            Players <span class="muted small">· {money(tableStake(room))} on the table</span>
          </h3>
          <Leaderboard room={room} compact />
        </div>
        <div class="panel spec-board">
          <Board room={room} mode="spectator" playerId={null} />
        </div>
      </aside>
    </div>
  );
}
