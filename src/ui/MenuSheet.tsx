import { useState } from 'preact/hooks';
import { getProfile, updateProfile } from '../state/session';
import { Icon, type IconName } from './Icon';
import { Sheet } from './Sheet';

export type MenuAction = 'rules' | 'stats' | 'players' | 'share' | 'leave';

export function MenuSheet({ onPick, onClose, items }: { onPick: (a: MenuAction) => void; onClose: () => void; items: MenuAction[] }) {
  const [profile, setProfile] = useState(getProfile());
  const toggle = (k: 'sound' | 'haptics') => setProfile(updateProfile({ [k]: !profile[k] }));
  const LABELS: Record<MenuAction, [IconName, string]> = {
    rules: ['book', 'How to play & payouts'],
    stats: ['chart', 'Results, stats & fairness'],
    players: ['users', 'Players'],
    share: ['share', 'Invite players'],
    leave: ['logout', 'Leave table'],
  };
  return (
    <Sheet title="Menu" onClose={onClose}>
      <ul class="menu">
        {items.map((a) => (
          <li key={a}>
            <button class={a === 'leave' ? 'danger' : ''} onClick={() => onPick(a)}>
              <Icon name={LABELS[a][0]} /> {LABELS[a][1]}
            </button>
          </li>
        ))}
        <li>
          <button role="switch" aria-checked={profile.sound} onClick={() => toggle('sound')}>
            <Icon name={profile.sound ? 'sound' : 'mute'} /> Sound <span class="switch-state">{profile.sound ? 'On' : 'Off'}</span>
          </button>
        </li>
        {'vibrate' in navigator && (
          <li>
            <button role="switch" aria-checked={profile.haptics} onClick={() => toggle('haptics')}>
              <Icon name="vibrate" /> Vibration <span class="switch-state">{profile.haptics ? 'On' : 'Off'}</span>
            </button>
          </li>
        )}
      </ul>
    </Sheet>
  );
}
