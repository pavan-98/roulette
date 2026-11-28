import { useEffect, useMemo, useState } from 'preact/hooks';
import { GameClient, type JoinRole } from '../state/client';
import { ClientContext } from '../state/context';
import { clearLastSession, setLastSession } from '../state/session';
import { useStore } from '../state/store';
import { DealerTable } from './DealerTable';
import { PlayerTable } from './PlayerTable';
import { SpectatorView } from './SpectatorView';
import { Summary } from './Summary';

const FATAL_HELP: Record<string, string> = {
  kicked: 'The dealer removed you from this table.',
  ended: 'This game has ended.',
  full: 'Every seat at this table is taken.',
  locked: 'The dealer has locked this table to new players.',
  auth: 'This device does not have the dealer key for this table.',
  version: 'The app was updated. Reload to continue.',
  not_found: 'Table not found.',
};

export function TableScreen({ roomId, role, onLeave }: { roomId: string; role: JoinRole; onLeave: () => void }) {
  const client = useMemo(() => new GameClient(roomId, role), [roomId, role]);
  const state = useStore(client.store);
  const [summaryOpen, setSummaryOpen] = useState(false);

  useEffect(() => {
    client.start();
    return () => client.stop();
  }, [client]);

  useEffect(() => {
    if (state.you && (role === 'dealer' || role === 'player')) setLastSession({ roomId, role, at: Date.now() });
  }, [!!state.you]);

  useEffect(() => {
    if (state.room?.ended) setSummaryOpen(true);
  }, [state.room?.ended]);

  // Warn before closing the tab mid-round.
  useEffect(() => {
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      const r = client.store.get().room;
      if (r && role !== 'spectator' && (r.round.phase === 'spinning' || r.bets.length > 0)) e.preventDefault();
    };
    addEventListener('beforeunload', onBeforeUnload);
    return () => removeEventListener('beforeunload', onBeforeUnload);
  }, [client]);

  const leave = () => {
    if (state.room?.ended || state.fatal) clearLastSession();
    onLeave();
  };

  if (state.fatal) {
    return (
      <div class="screen center-screen">
        <div class="card">
          <h1 class="title">Can't join</h1>
          <p>{FATAL_HELP[state.fatal.code] ?? state.fatal.message}</p>
          <div class="row">
            {state.fatal.code === 'version' ? (
              <button class="btn btn-gold" onClick={() => location.reload()}>
                Reload
              </button>
            ) : (
              <button class="btn btn-gold" onClick={leave}>
                Back to lobby
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  if (!state.room || !state.you) {
    return (
      <div class="screen center-screen">
        <div class="card">
          <div class="spinner" aria-hidden="true" />
          <p>{state.status === 'reconnecting' ? 'Reconnecting…' : state.status === 'offline' ? 'You are offline' : 'Joining table…'}</p>
          <p class="muted small">{roomId !== 'SOLO00' && `Table ${roomId}`}</p>
          <button class="btn btn-ghost" onClick={leave}>
            Cancel
          </button>
        </div>
      </div>
    );
  }

  const you = state.you;
  return (
    <ClientContext.Provider value={client}>
      {you.role === 'dealer' ? (
        <DealerTable onLeave={leave} />
      ) : you.role === 'spectator' ? (
        <SpectatorView onLeave={leave} />
      ) : (
        <PlayerTable onLeave={leave} />
      )}
      {summaryOpen && state.room.ended && (
        <Summary
          room={state.room}
          meId={you.playerId}
          isDealer={you.role === 'dealer'}
          onClose={() => setSummaryOpen(false)}
          onLeave={leave}
        />
      )}
    </ClientContext.Provider>
  );
}
