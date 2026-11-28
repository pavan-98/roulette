import { useState } from 'preact/hooks';
import type { BetInput, BetSpot } from '../../shared/engine';
import { money } from '../lib/format';
import { haptic, sfx, unlockAudio } from '../lib/sound';
import { useGame } from '../state/context';
import { getProfile } from '../state/session';
import { toast } from '../state/toasts';
import { Board } from './Board';
import { ChipRack, allowedChips } from './ChipRack';
import { Leaderboard } from './Leaderboard';
import { MenuSheet, type MenuAction } from './MenuSheet';
import { PhaseBanner } from './PhaseBanner';
import { ResultsStrip } from './ResultsStrip';
import { RulesSheet } from './RulesSheet';
import { ShareSheet } from './ShareSheet';
import { Sheet } from './Sheet';
import { StatsSheet } from './StatsSheet';
import { ConnectionNotice, TopBar } from './TopBar';
import { Wheel } from './Wheel';
import { useResultEffects } from './useResultEffects';

type SheetName = MenuAction | 'menu' | null;

/** Table for players (and solo play, where the player also spins). */
export function PlayerTable({ onLeave }: { onLeave: () => void }) {
  const { client, state, room, you } = useGame();
  const [sheet, setSheet] = useState<SheetName>(null);
  const [chip, setChipState] = useState(() => {
    const saved = getProfile().chip;
    const allowed = allowedChips(room.settings.minBet, room.settings.maxBet);
    return saved >= room.settings.minBet && saved <= room.settings.maxBet ? saved : allowed[Math.min(2, allowed.length - 1)];
  });
  useResultEffects(room, you.playerId);

  const me = room.players.find((p) => p.id === you.playerId);
  const pendingTotal = state.pendingBets.reduce((a, p) => a + p.amount, 0);
  const canBet = room.round.phase === 'betting' && !room.ended && state.status === 'open' && you.role === 'player';
  const spinning = room.round.phase === 'spinning' || room.round.phase === 'result';
  const amount = Math.min(Math.max(chip, room.settings.minBet), room.settings.maxBet);

  const onBet = (input: BetInput, spot: BetSpot) => {
    unlockAudio();
    if (!me) return;
    if (me.balance - pendingTotal < amount) {
      toast(me.balance - pendingTotal <= 0 ? 'No chips left' : 'Not enough balance for that chip', 'error');
      return;
    }
    sfx.chip();
    haptic(8);
    void client.bet(input, amount, spot.key).then((res) => {
      if (!res.ok) toast(res.error ?? 'Bet not accepted', 'error');
    });
  };

  const menuItems: MenuAction[] =
    room.mode === 'solo' ? ['rules', 'stats', 'leave'] : ['rules', 'stats', 'players', 'share', 'leave'];

  return (
    <div class={`screen table-screen ${spinning ? 'is-spinning' : ''}`} onPointerDown={unlockAudio}>
      <TopBar
        onBack={onLeave}
        onShare={() => setSheet('share')}
        onMenu={() => setSheet('menu')}
        right={
          <div class="balance" aria-live="polite">
            <span class="muted small">Balance</span>
            <strong data-testid="balance">{money(Math.max(0, (me?.balance ?? 0) - pendingTotal))}</strong>
          </div>
        }
      />
      <ConnectionNotice />
      <div class="table-layout">
        <section class="stage">
          <Wheel />
          <div class="stage-side">
            <ResultsStrip onOpen={() => setSheet('stats')} />
            {room.mode === 'table' && (
              <div class="desktop-only panel">
                <h3>Players</h3>
                <Leaderboard room={room} meId={you.playerId} compact />
              </div>
            )}
          </div>
        </section>
        <section class="play">
          <PhaseBanner />
          <div class="board-scroll">
            <Board
              room={room}
              mode={you.role === 'spectator' ? 'spectator' : 'player'}
              playerId={you.playerId}
              pending={state.pendingBets}
              onBet={canBet ? onBet : undefined}
            />
          </div>
          {you.role === 'player' && <ChipRack chip={amount} setChip={setChipState} />}
        </section>
      </div>

      {sheet === 'menu' && (
        <MenuSheet
          items={menuItems}
          onClose={() => setSheet(null)}
          onPick={(a) => (a === 'leave' ? onLeave() : setSheet(a))}
        />
      )}
      {sheet === 'rules' && <RulesSheet settings={room.settings} onClose={() => setSheet(null)} />}
      {sheet === 'stats' && <StatsSheet room={room} onClose={() => setSheet(null)} />}
      {sheet === 'share' && <ShareSheet roomId={room.id} onClose={() => setSheet(null)} />}
      {sheet === 'players' && (
        <Sheet title="Players" onClose={() => setSheet(null)}>
          <Leaderboard room={room} meId={you.playerId} />
          <p class="muted small">Dealer: {room.dealerName} {room.dealerConnected ? '· online' : '· away'}</p>
        </Sheet>
      )}
    </div>
  );
}

