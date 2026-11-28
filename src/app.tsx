import { useEffect, useState } from 'preact/hooks';
import { isRoomId } from '../shared/protocol';
import { dealerKeyFor, getProfile } from './state/session';
import { Lobby } from './ui/Lobby';
import { TableScreen } from './ui/TableScreen';
import { Toasts } from './ui/Toasts';

type Route = { view: 'lobby'; join?: string } | { view: 'solo' } | { view: 'room'; id: string; watch: boolean };

function parse(): Route {
  const path = location.pathname.replace(/\/+$/, '');
  const params = new URLSearchParams(location.search);
  // legacy share links: /?room=ABC123
  const legacy = params.get('room')?.toUpperCase();
  if (legacy && isRoomId(legacy)) return { view: 'lobby', join: legacy };
  if (path === '/solo') return { view: 'solo' };
  const m = path.match(/^\/r\/([A-Za-z0-9]{6})$/);
  if (m && isRoomId(m[1].toUpperCase())) return { view: 'room', id: m[1].toUpperCase(), watch: params.has('watch') };
  return { view: 'lobby' };
}

export function App() {
  const [route, setRoute] = useState<Route>(parse);
  useEffect(() => {
    const onPop = () => setRoute(parse());
    addEventListener('popstate', onPop);
    return () => removeEventListener('popstate', onPop);
  }, []);

  const go = (path: string, replace = false) => {
    if (replace) history.replaceState(null, '', path);
    else history.pushState(null, '', path);
    setRoute(parse());
  };
  const toLobby = () => go('/', true);

  let screen;
  if (route.view === 'solo') screen = <TableScreen key="solo" roomId="SOLO00" role="solo" onLeave={toLobby} />;
  else if (route.view === 'room') {
    const isDealer = !!dealerKeyFor(route.id);
    const role = route.watch ? 'spectator' : isDealer ? 'dealer' : 'player';
    // Shared links open the lobby first so new players can enter a name.
    if (role === 'player' && !getProfile().name) screen = <Lobby go={go} joinCode={route.id} />;
    else screen = <TableScreen key={`${route.id}-${role}`} roomId={route.id} role={role} onLeave={toLobby} />;
  } else screen = <Lobby go={go} joinCode={route.join} />;

  return (
    <>
      {screen}
      <Toasts />
    </>
  );
}
