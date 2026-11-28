import { useEffect, useState } from 'preact/hooks';
import { normalizeRoomId, isRoomId } from '../../shared/protocol';
import type { RoomInfo } from '../../shared/room';
import { LocalTransport } from '../net/local';
import { createRoom, fetchRoomInfo } from '../state/api';
import { dealerKeyFor, getLastSession, getProfile, saveDealerKey, updateProfile, type LastSession } from '../state/session';
import { toast } from '../state/toasts';
import { unlockAudio } from '../lib/sound';
import { Icon } from './Icon';
import { RulesSheet } from './RulesSheet';
import { DEFAULT_SETTINGS } from '../../shared/room';

export function Lobby({ go, joinCode }: { go: (path: string) => void; joinCode?: string }) {
  const [name, setName] = useState(getProfile().name);
  const [code, setCode] = useState(joinCode ?? '');
  const [busy, setBusy] = useState<'host' | 'join' | null>(null);
  const [rules, setRules] = useState(false);
  const [last, setLast] = useState<(LastSession & { info: RoomInfo }) | null>(null);

  useEffect(() => {
    const l = getLastSession();
    if (!l || Date.now() - l.at > 1000 * 60 * 60 * 24) return;
    fetchRoomInfo(l.roomId)
      .then((info) => info && !info.ended && setLast({ ...l, info }))
      .catch(() => {});
  }, []);

  const saveName = () => {
    const clean = name.trim().slice(0, 16);
    updateProfile({ name: clean });
    return clean;
  };

  const host = async () => {
    unlockAudio();
    const n = saveName();
    if (!n) return toast('Enter your name first', 'error');
    setBusy('host');
    try {
      const { roomId, dealerKey } = await createRoom(n);
      saveDealerKey(roomId, dealerKey);
      go(`/r/${roomId}`);
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setBusy(null);
    }
  };

  const join = async (watch = false) => {
    unlockAudio();
    const id = normalizeRoomId(code);
    if (!isRoomId(id)) return toast('Enter the 6-character table code', 'error');
    const n = saveName();
    if (!n && !watch) return toast('Enter your name first', 'error');
    setBusy('join');
    try {
      const info = await fetchRoomInfo(id);
      if (!info) return toast('No table with that code', 'error');
      if (info.ended) return toast('That game has ended', 'error');
      go(`/r/${id}${watch ? '?watch' : ''}`);
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setBusy(null);
    }
  };

  const solo = () => {
    unlockAudio();
    saveName();
    go('/solo');
  };

  return (
    <div class="screen lobby">
      <div class="lobby-inner">
        <header class="brand">
          <div class="emblem" aria-hidden="true">
            <span />
          </div>
          <h1 class="logo">Tara Roulette</h1>
          <p class="tagline">Casino night with friends. One host, everyone on their phone.</p>
        </header>

        {last && (
          <button class="card rejoin" onClick={() => go(`/r/${last.roomId}`)}>
            <div>
              <div class="small muted">{last.role === 'dealer' && dealerKeyFor(last.roomId) ? 'Your table' : 'Continue playing'}</div>
              <strong>
                {last.roomId} · {last.info.dealerName}
              </strong>
              <div class="small muted">{last.info.players} player(s)</div>
            </div>
            <span class="btn btn-gold btn-sm">Rejoin</span>
          </button>
        )}

        <form
          class="card stack"
          onSubmit={(e) => {
            e.preventDefault();
            void join();
          }}
        >
          <label class="field">
            <span>Your name</span>
            <input
              value={name}
              maxLength={16}
              autoComplete="nickname"
              placeholder="e.g. Ravi"
              onInput={(e) => setName((e.target as HTMLInputElement).value)}
              data-testid="name"
            />
          </label>
          <label class="field">
            <span>Table code</span>
            <div class="join-row">
              <input
                class="code-input"
                value={code}
                maxLength={7}
                placeholder="ABC123"
                autoCapitalize="characters"
                autoComplete="off"
                spellcheck={false}
                onInput={(e) => setCode(normalizeRoomId((e.target as HTMLInputElement).value))}
                data-testid="code"
                autoFocus={!!joinCode}
              />
              <button class="btn btn-gold" disabled={busy !== null} data-testid="join">
                {busy === 'join' ? 'Joining…' : 'Join'}
              </button>
            </div>
          </label>
          <button type="button" class="link-btn small" onClick={() => join(true)} disabled={busy !== null}>
            <Icon name="eye" size={16} /> Watch on a big screen instead
          </button>
        </form>

        <div class="lobby-actions">
          <button class="btn btn-outline btn-lg" onClick={host} disabled={busy !== null} data-testid="host">
            {busy === 'host' ? 'Opening table…' : 'Host a table'}
            <span class="btn-sub">You're the dealer: hand out chips and spin</span>
          </button>
          <button class="btn btn-ghost btn-lg" onClick={solo} data-testid="solo">
            Play solo
            <span class="btn-sub">Practice with ₹1,000, works offline</span>
          </button>
        </div>

        <footer class="lobby-foot">
          <button class="link-btn small" onClick={() => setRules(true)}>
            <Icon name="book" size={16} /> How to play
          </button>
          <button
            class="link-btn small"
            onClick={() => {
              LocalTransport.reset();
              toast('Solo progress reset', 'success');
            }}
          >
            Reset solo chips
          </button>
        </footer>
        <p class="disclaimer">For fun among friends. No real-money gambling happens in the app.</p>
      </div>
      {rules && <RulesSheet settings={DEFAULT_SETTINGS} onClose={() => setRules(false)} />}
    </div>
  );
}
