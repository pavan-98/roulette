import type { ComponentChildren } from 'preact';
import { useGame } from '../state/context';
import { Icon } from './Icon';

const STATUS_LABEL = {
  connecting: 'Connecting',
  open: 'Connected',
  reconnecting: 'Reconnecting',
  offline: 'Offline',
  closed: 'Disconnected',
} as const;

export function TopBar({
  onBack,
  onShare,
  onMenu,
  right,
}: {
  onBack: () => void;
  onShare?: () => void;
  onMenu: () => void;
  right: ComponentChildren;
}) {
  const { state, room } = useGame();
  return (
    <header class="topbar">
      <button class="icon-btn" onClick={onBack} aria-label="Leave table">
        <Icon name="back" />
      </button>
      {room.mode === 'solo' ? (
        <span class="room-chip solo">Solo</span>
      ) : (
        <button class="room-chip" onClick={onShare} aria-label={`Room ${room.id}. Invite players`}>
          <span class={`dot dot-${state.status}`} title={STATUS_LABEL[state.status]} />
          <span class="code">{room.id}</span>
          <Icon name="share" size={14} />
        </button>
      )}
      <div class="topbar-right">{right}</div>
      <button class="icon-btn" onClick={onMenu} aria-label="Menu">
        <Icon name="menu" />
      </button>
    </header>
  );
}

export function ConnectionNotice() {
  const { state } = useGame();
  if (state.status === 'open' || state.status === 'connecting') return null;
  return (
    <div class="conn-notice" role="alert">
      {state.status === 'offline' ? 'You are offline · will reconnect automatically' : 'Reconnecting to the table…'}
    </div>
  );
}
