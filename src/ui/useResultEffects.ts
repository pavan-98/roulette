import { useEffect, useRef } from 'preact/hooks';
import type { RoomSnapshot } from '../../shared/protocol';
import { confetti } from '../lib/confetti';
import { haptic, sfx } from '../lib/sound';

/** Sound, vibration and confetti when a round this viewer played in settles. */
export function useResultEffects(room: RoomSnapshot, playerId: string | null) {
  const seen = useRef(room.history[0]?.round ?? 0);
  const phase = useRef(room.round.phase);
  useEffect(() => {
    if (room.round.phase === 'closed' && phase.current === 'betting') sfx.close();
    phase.current = room.round.phase;
    const last = room.history[0];
    if (!last || last.round === seen.current) return;
    seen.current = last.round;
    const mine = last.results.find((r) => r.playerId === playerId);
    if (!mine) return;
    if (mine.net > 0) {
      sfx.win();
      haptic([30, 60, 30]);
      if (mine.net >= mine.staked * 5) confetti();
    } else if (mine.net < 0) sfx.lose();
  }, [room.history[0]?.round, room.round.phase]);
}
