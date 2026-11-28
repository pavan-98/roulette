import { createContext } from 'preact';
import { useContext, useEffect, useState } from 'preact/hooks';
import type { GameClient } from './client';
import { useStore } from './store';

export const ClientContext = createContext<GameClient | null>(null);

/** The table's client and its latest state. Only used below <TableScreen>, once a snapshot exists. */
export function useGame() {
  const client = useContext(ClientContext);
  if (!client) throw new Error('useGame outside a table');
  const state = useStore(client.store);
  return { client, state, room: state.room!, you: state.you! };
}

/** Re-render every `interval` ms while `active` (for countdowns). */
export function useTicker(active: boolean, interval = 250) {
  const [, setTick] = useState(0);
  useEffect(() => {
    if (!active) return;
    const id = setInterval(() => setTick((n) => n + 1), interval);
    return () => clearInterval(id);
  }, [active, interval]);
}
