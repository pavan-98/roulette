import type { BetInput, BetSpot } from '../../shared/engine';
import { PROTOCOL_VERSION, type FatalCode, type RoomSettings, type RoomSnapshot, type You } from '../../shared/protocol';
import { LocalTransport } from '../net/local';
import type { ConnStatus, Transport } from '../net/transport';
import { WsTransport } from '../net/ws';
import { wsUrl } from './api';
import { dealerKeyFor, getProfile } from './session';
import { createStore } from './store';
import { toast } from './toasts';

export type JoinRole = 'dealer' | 'player' | 'spectator' | 'solo';

export interface PendingBet {
  seq: number;
  spot: BetSpot;
  amount: number;
}

export interface GameState {
  status: ConnStatus;
  you: You | null;
  room: RoomSnapshot | null;
  /** serverTime - Date.now() */
  clockOffset: number;
  pendingBets: PendingBet[];
  fatal: { code: FatalCode; message: string } | null;
}

export interface AckResult {
  ok: boolean;
  error?: string;
}

type Command = Parameters<Transport['send']>[0];
type WithoutSeq<T> = T extends { seq: number } ? Omit<T, 'seq'> : never;

/**
 * Connects to a room and mirrors its authoritative state. The UI never does
 * money maths of its own: it shows the room snapshot plus "pending" ghosts for
 * bets awaiting an ack.
 */
export class GameClient {
  readonly store = createStore<GameState>({
    status: 'connecting',
    you: null,
    room: null,
    clockOffset: 0,
    pendingBets: [],
    fatal: null,
  });
  private transport: Transport;
  private seq = 0;
  private waiting = new Map<number, (r: AckResult) => void>();
  private bestRtt = Infinity;

  constructor(
    readonly roomId: string,
    readonly role: JoinRole,
  ) {
    const hello = () => {
      const profile = getProfile();
      if (role === 'dealer') {
        return { t: 'hello', v: PROTOCOL_VERSION, role: 'dealer', key: dealerKeyFor(roomId) ?? '', name: profile.name } as const;
      }
      if (role === 'spectator') return { t: 'hello', v: PROTOCOL_VERSION, role: 'spectator' } as const;
      return { t: 'hello', v: PROTOCOL_VERSION, role: 'player', token: profile.token, name: profile.name } as const;
    };
    this.transport = role === 'solo' ? new LocalTransport(hello) : new WsTransport(wsUrl(roomId), hello);
    this.transport.onStatus = (status) => {
      this.patch({ status });
      if (status === 'reconnecting' || status === 'offline' || status === 'closed') this.failPending('Connection lost');
    };
    this.transport.onMessage = (msg) => {
      switch (msg.t) {
        case 'welcome':
          this.patch({
            you: msg.you,
            room: msg.state,
            clockOffset: Number.isFinite(this.bestRtt) ? this.store.get().clockOffset : msg.serverTime - Date.now(),
          });
          break;
        case 'state':
          this.patch({ room: msg.state });
          break;
        case 'pong': {
          const now = Date.now();
          const rtt = now - msg.at;
          if (rtt <= this.bestRtt * 1.5 || rtt < 150) {
            this.bestRtt = Math.min(this.bestRtt, rtt);
            this.patch({ clockOffset: msg.serverTime - (msg.at + rtt / 2) });
          }
          break;
        }
        case 'ack': {
          const done = this.waiting.get(msg.seq);
          this.waiting.delete(msg.seq);
          this.patch({ pendingBets: this.store.get().pendingBets.filter((p) => p.seq !== msg.seq) });
          done?.({ ok: msg.ok, error: msg.error });
          break;
        }
        case 'event':
          toast(msg.text, msg.kind);
          break;
        case 'fatal':
          this.patch({ fatal: { code: msg.code, message: msg.message } });
          break;
      }
    };
  }

  start() {
    this.transport.start();
  }

  stop() {
    this.transport.stop();
    this.failPending('Left the table');
  }

  /** Current time on the room's clock. */
  serverNow() {
    return Date.now() + this.store.get().clockOffset;
  }

  // ---------------------------------------------------------------- commands

  bet(bet: BetInput, amount: number, spot: BetSpot) {
    const seq = this.nextSeq();
    this.patch({ pendingBets: [...this.store.get().pendingBets, { seq, spot, amount }] });
    return this.dispatch({ t: 'bet', seq, bet, amount });
  }

  undo = () => this.cmd({ t: 'undo' });
  clear = () => this.cmd({ t: 'clear' });
  repeat = () => this.cmd({ t: 'repeat' });
  double = () => this.cmd({ t: 'double' });
  rebuy = () => this.cmd({ t: 'rebuy' });
  closeBets = () => this.cmd({ t: 'close' });
  spin = () => this.cmd({ t: 'spin' });
  end = () => this.cmd({ t: 'end' });
  adjust = (playerId: string, amount: number, note?: string) => this.cmd({ t: 'adjust', playerId, amount, note });
  kick = (playerId: string) => this.cmd({ t: 'kick', playerId });
  settings = (patch: Partial<RoomSettings>) => this.cmd({ t: 'settings', patch });

  /** Send a command; shows a toast when the room rejects it. */
  private async cmd(msg: WithoutSeq<Command>, quiet = false): Promise<AckResult> {
    const res = await this.dispatch({ ...msg, seq: this.nextSeq() } as Command);
    if (!res.ok && !quiet) toast(res.error ?? 'Something went wrong', 'error');
    return res;
  }

  private dispatch(msg: Command): Promise<AckResult> {
    const seq = (msg as { seq: number }).seq;
    if (this.store.get().status !== 'open') {
      this.patch({ pendingBets: this.store.get().pendingBets.filter((p) => p.seq !== seq) });
      return Promise.resolve({ ok: false, error: 'Not connected to the table yet' });
    }
    return new Promise((resolve) => {
      this.waiting.set(seq, resolve);
      this.transport.send(msg);
      setTimeout(() => {
        if (!this.waiting.has(seq)) return;
        this.waiting.delete(seq);
        this.patch({ pendingBets: this.store.get().pendingBets.filter((p) => p.seq !== seq) });
        resolve({ ok: false, error: 'The table did not respond' });
      }, 10_000);
    });
  }

  private nextSeq() {
    return ++this.seq;
  }

  private failPending(error: string) {
    for (const [seq, done] of this.waiting) {
      done({ ok: false, error });
      this.waiting.delete(seq);
    }
    if (this.store.get().pendingBets.length) this.patch({ pendingBets: [] });
  }

  private patch(p: Partial<GameState>) {
    this.store.set({ ...this.store.get(), ...p });
  }
}
