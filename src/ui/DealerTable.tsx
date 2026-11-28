import { useState } from 'preact/hooks';
import { signedMoney, money } from '../lib/format';
import { unlockAudio } from '../lib/sound';
import { useGame, useTicker } from '../state/context';
import { tableStake } from '../state/derive';
import { Board } from './Board';
import { ExposurePanel } from './dealer/ExposurePanel';
import { HistoryPanel } from './dealer/HistoryPanel';
import { LedgerPanel } from './dealer/LedgerPanel';
import { PlayersPanel } from './dealer/PlayersPanel';
import { SettingsPanel } from './dealer/SettingsPanel';
import { Icon, type IconName } from './Icon';
import { MenuSheet, type MenuAction } from './MenuSheet';
import { PhaseBanner } from './PhaseBanner';
import { ResultsStrip } from './ResultsStrip';
import { RulesSheet } from './RulesSheet';
import { ShareSheet } from './ShareSheet';
import { Sheet } from './Sheet';
import { StatsSheet } from './StatsSheet';
import { ConnectionNotice, TopBar } from './TopBar';
import { Wheel } from './Wheel';

type Tab = 'table' | 'players' | 'history' | 'ledger' | 'settings';
const TABS: [Tab, IconName, string][] = [
  ['table', 'table', 'Table'],
  ['players', 'users', 'Players'],
  ['history', 'history', 'History'],
  ['ledger', 'ledger', 'Ledger'],
  ['settings', 'settings', 'Settings'],
];

export function DealerTable({ onLeave }: { onLeave: () => void }) {
  const { client, room, state } = useGame();
  const [tab, setTab] = useState<Tab>(room.players.length ? 'table' : 'players');
  const [sheet, setSheet] = useState<MenuAction | 'menu' | 'end' | null>(null);
  const r = room.round;
  useTicker(r.phase === 'result');
  const online = state.status === 'open';
  const stake = tableStake(room);
  const nextIn = r.resultUntil ? Math.max(0, Math.ceil((r.resultUntil - client.serverNow()) / 1000)) : 0;

  return (
    <div class={`screen table-screen dealer ${r.phase === 'spinning' || r.phase === 'result' ? 'is-spinning' : ''}`} onPointerDown={unlockAudio}>
      <TopBar
        onBack={onLeave}
        onShare={() => setSheet('share')}
        onMenu={() => setSheet('menu')}
        right={
          <div class="balance">
            <span class="muted small">House</span>
            <strong class={room.houseNet >= 0 ? 'ok' : 'bad'} data-testid="house-net">
              {signedMoney(room.houseNet)}
            </strong>
          </div>
        }
      />
      <ConnectionNotice />
      <div class="table-layout">
        <section class="stage">
          <Wheel />
          <div class="stage-side">
            <ResultsStrip onOpen={() => setSheet('stats')} />
            <div class="dealer-controls">
              <PhaseBanner dealer />
              <div class="row">
                {r.phase === 'betting' && (
                  <button class="btn btn-ghost" disabled={!online || room.ended} onClick={() => client.closeBets()}>
                    No more bets
                  </button>
                )}
                <button
                  class="btn btn-gold btn-lg grow"
                  data-testid="dealer-spin"
                  disabled={!online || room.ended || !(r.phase === 'betting' || r.phase === 'closed')}
                  onClick={() => client.spin()}
                >
                  {r.phase === 'spinning' ? 'Spinning…' : r.phase === 'result' ? `Next round in ${nextIn}s` : `Spin · ${money(stake)}`}
                </button>
              </div>
            </div>
          </div>
        </section>

        <section class="play dealer-play">
          <nav class="tabs dealer-tabs" role="tablist">
            {TABS.map(([id, icon, label]) => (
              <button key={id} role="tab" aria-selected={tab === id} class={tab === id ? 'on' : ''} onClick={() => setTab(id)}>
                <Icon name={icon} size={18} />
                <span>{label}</span>
                {id === 'players' && <span class="tab-count">{room.players.filter((p) => !p.kicked).length}</span>}
              </button>
            ))}
          </nav>
          <div class="tab-panel" role="tabpanel">
            {tab === 'table' && (
              <div class="stack">
                <div class="board-scroll">
                  <Board room={room} mode="dealer" playerId={null} />
                </div>
                <ExposurePanel room={room} />
              </div>
            )}
            {tab === 'players' && <PlayersPanel onInvite={() => setSheet('share')} />}
            {tab === 'history' && <HistoryPanel room={room} />}
            {tab === 'ledger' && <LedgerPanel room={room} />}
            {tab === 'settings' && <SettingsPanel onEnd={() => setSheet('end')} />}
          </div>
        </section>
      </div>

      {sheet === 'menu' && (
        <MenuSheet
          items={['share', 'rules', 'stats', 'leave']}
          onClose={() => setSheet(null)}
          onPick={(a) => (a === 'leave' ? onLeave() : setSheet(a))}
        />
      )}
      {sheet === 'share' && <ShareSheet roomId={room.id} onClose={() => setSheet(null)} />}
      {sheet === 'rules' && <RulesSheet settings={room.settings} onClose={() => setSheet(null)} />}
      {sheet === 'stats' && <StatsSheet room={room} onClose={() => setSheet(null)} />}
      {sheet === 'end' && (
        <Sheet title="End the game?" onClose={() => setSheet(null)}>
          <p>
            Open bets are refunded and nobody can bet again at this table. Everyone sees the settle-up summary with each player's
            final balance.
          </p>
          <div class="row">
            <button class="btn btn-ghost" onClick={() => setSheet(null)}>
              Keep playing
            </button>
            <button
              class="btn btn-danger"
              onClick={async () => {
                const res = await client.end();
                if (res.ok) setSheet(null);
              }}
            >
              End game
            </button>
          </div>
        </Sheet>
      )}
    </div>
  );
}
