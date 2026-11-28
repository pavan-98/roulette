import { randomHex } from '../../shared/crypto';
import { storage } from '../lib/storage';

export interface Profile {
  name: string;
  /** Secret that identifies this device's seat at any table. Never shown, never sent anywhere but the room. */
  token: string;
  sound: boolean;
  haptics: boolean;
  chip: number;
}

const PROFILE = 'tara.profile.v2';
const DEALER_KEYS = 'tara.dealerKeys.v2';
const LAST = 'tara.last.v2';

export function getProfile(): Profile {
  const saved = storage.get<Partial<Profile>>(PROFILE) ?? {};
  const profile: Profile = {
    name: typeof saved.name === 'string' ? saved.name : '',
    token: typeof saved.token === 'string' && /^[0-9a-f]{32}$/.test(saved.token) ? saved.token : randomHex(16),
    sound: saved.sound ?? true,
    haptics: saved.haptics ?? true,
    chip: typeof saved.chip === 'number' ? saved.chip : 100,
  };
  if (profile.token !== saved.token) storage.set(PROFILE, profile);
  return profile;
}

export function updateProfile(patch: Partial<Profile>): Profile {
  const next = { ...getProfile(), ...patch };
  storage.set(PROFILE, next);
  return next;
}

type DealerKeys = Record<string, { key: string; at: number }>;

export function dealerKeyFor(roomId: string): string | null {
  return storage.get<DealerKeys>(DEALER_KEYS)?.[roomId]?.key ?? null;
}

export function saveDealerKey(roomId: string, key: string) {
  const all = storage.get<DealerKeys>(DEALER_KEYS) ?? {};
  all[roomId] = { key, at: Date.now() };
  // keep the 20 most recent tables
  const trimmed = Object.fromEntries(
    Object.entries(all)
      .sort((a, b) => b[1].at - a[1].at)
      .slice(0, 20),
  );
  storage.set(DEALER_KEYS, trimmed);
}

export interface LastSession {
  roomId: string;
  role: 'dealer' | 'player';
  at: number;
}

export const getLastSession = () => storage.get<LastSession>(LAST);
export const setLastSession = (s: LastSession) => storage.set(LAST, s);
export const clearLastSession = () => storage.remove(LAST);
