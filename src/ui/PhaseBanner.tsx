import { colorOf } from '../../shared/engine';
import { useGame, useTicker } from '../state/context';
import { myStake } from '../state/derive';
import { money, signedMoney } from '../lib/format';

/** One line that always tells you what the table is doing and what you can do next. */
export function PhaseBanner({ dealer = false }: { dealer?: boolean }) {
  const { client, room, you } = useGame();
  const r = room.round;
  const now = client.serverNow();
  useTicker(r.closesAt != null || r.spinAt != null || r.phase === 'spinning');

  if (room.ended) return <div class="banner banner-ended">Game over · see the summary</div>;

  if (r.phase === 'betting') {
    if (!room.dealerConnected && !dealer && !r.closesAt) {
      return <div class="banner banner-wait">Place your bets · dealer is away</div>;
    }
    if (r.closesAt) {
      const total = room.settings.roundTimer * 1000;
      const left = Math.max(0, r.closesAt - now);
      const pct = Math.min(1, left / total);
      return (
        <div class={`banner banner-betting ${left < 5000 ? 'urgent' : ''}`}>
          <span class="timer-ring" style={{ '--pct': pct } as Record<string, number>} aria-hidden="true" />
          <span>
            {dealer ? 'Bets close in' : 'Place your bets'} · <strong>{Math.ceil(left / 1000)}s</strong>
          </span>
        </div>
      );
    }
    if (!dealer && you.role === 'player') {
      const me = room.players.find((p) => p.id === you.playerId);
      const stake = myStake(room, you.playerId);
      if (me && me.balance < room.settings.minBet && stake === 0) {
        return (
          <div class="banner banner-wait">
            {room.mode === 'solo' ? 'Out of chips · tap Rebuy' : 'No chips yet · ask the dealer to add some'}
          </div>
        );
      }
    }
    return (
      <div class="banner banner-betting">
        {dealer ? `Bets open · round ${r.no}` : you.canDeal ? 'Place your bets, then spin' : 'Place your bets'}
      </div>
    );
  }

  if (r.phase === 'closed') {
    return (
      <div class="banner banner-closed">
        No more bets{r.spinAt ? ` · spinning in ${Math.max(0, Math.ceil((r.spinAt - now) / 1000))}s` : ''}
      </div>
    );
  }

  if (r.phase === 'spinning') return <div class="banner banner-spinning">Spinning…</div>;

  // result
  const last = room.history[0];
  if (!last) return null;
  const mine = last.results.find((x) => x.playerId === you.playerId);
  let tail = '';
  let tone = '';
  if (dealer) {
    tail = last.totalStaked ? `House ${signedMoney(last.houseNet)}` : 'No bets';
    tone = last.houseNet >= 0 ? 'good' : 'bad';
  } else if (mine) {
    tail = mine.net > 0 ? `You won ${money(mine.returned)}` : mine.returned > 0 ? `Returned ${money(mine.returned)}` : 'No win this time';
    tone = mine.net > 0 ? 'good' : mine.net < 0 ? 'bad' : '';
  }
  return (
    <div class={`banner banner-result ${tone}`} aria-live="assertive">
      <span class={`result-num result-${colorOf(last.number)}`}>{last.number}</span>
      <span class="result-color">{colorOf(last.number).toUpperCase()}</span>
      {tail && <span class="result-tail">{tail}</span>}
    </div>
  );
}
