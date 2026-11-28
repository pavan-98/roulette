/**
 * The authoritative roulette table.
 *
 * Transport agnostic: a host (Cloudflare Durable Object, Node WebSocket server,
 * or the in-browser solo transport) feeds it connection events and raw
 * messages, and it answers through the `RoomIO` callbacks. Time-based
 * transitions are driven by `tick()`; the host should call it at
 * `nextDeadline()`.
 *
 * Round lifecycle: betting → (closed) → spinning → result → betting …
 */
import {
  PAYOUT_PRESETS,
  colorOf,
  resolveBet,
  settle,
  spotToInput,
  type BetInput,
  type Payouts,
} from './engine';
import { randomHex, safeEqual, sha256Hex } from './crypto';
import { commitOf, newSeed, numberFromSeed } from './fair';
import {
  PROTOCOL_VERSION,
  parseClientMessage,
  sanitizeName,
  type ClientMessage,
  type FatalCode,
  type HistoryEntry,
  type LedgerEntry,
  type LedgerKind,
  type PlacedBet,
  type PublicPlayer,
  type Role,
  type RoomMode,
  type RoomSettings,
  type RoomSnapshot,
  type RoundInfo,
  type ServerMessage,
  type You,
} from './protocol';

export const TIMING = {
  spinMs: 7000,
  resultMs: 5000,
  autoSpinDelayMs: 1500,
  /** Rooms with no activity for this long may be deleted by the host. */
  idleExpiryMs: 1000 * 60 * 60 * 48,
};

export const LIMITS = {
  betsPerPlayerPerRound: 80,
  historyStored: 150,
  historySent: 60,
  ledgerStored: 1500,
  ledgerSentDealer: 400,
  ledgerSentPlayer: 100,
  maxAmount: 10_000_000,
  rateCapacity: 20,
  ratePerSecond: 10,
  abuseStrikes: 200,
  spectators: 20,
  /** Hosts refuse new sockets beyond this many per room. */
  connections: 80,
  /** Hosts close sockets that have not said hello within this time. */
  helloTimeoutMs: 10_000,
};

export const DEFAULT_SETTINGS: RoomSettings = {
  minBet: 10,
  maxBet: 5000,
  maxStakePerRound: 0,
  preset: 'house',
  payouts: { ...PAYOUT_PRESETS.house },
  roundTimer: 0,
  maxPlayers: 10,
  startingBalance: 0,
  locked: false,
};

export const SOLO_SETTINGS: RoomSettings = {
  ...DEFAULT_SETTINGS,
  startingBalance: 1000,
  maxPlayers: 1,
};

export const SOLO_REBUY = 1000;

interface PlayerState {
  id: string;
  tokenHash: string;
  name: string;
  balance: number;
  deposits: number;
  withdrawals: number;
  kicked: boolean;
  joinedAt: number;
  lastRoundBets: { bet: BetInput; amount: number }[];
}

interface RoundState extends RoundInfo {
  seed: string;
}

export interface RoomData {
  version: 1;
  id: string;
  mode: RoomMode;
  createdAt: number;
  dealerKeyHash: string;
  dealerName: string;
  settings: RoomSettings;
  round: RoundState;
  players: PlayerState[];
  bets: PlacedBet[];
  history: HistoryEntry[];
  ledger: LedgerEntry[];
  ledgerSeq: number;
  betSeq: number;
  houseNet: number;
  spins: number;
  ended: boolean;
  lastActivity: number;
  rev: number;
}

export interface ConnAttachment {
  role: Role;
  playerId: string | null;
}

interface Conn {
  id: string;
  role: Role | null;
  playerId: string | null;
  tokens: number;
  refilledAt: number;
  strikes: number;
}

export interface RoomIO {
  send(connId: string, msg: ServerMessage): void;
  close(connId: string, code: number, reason: string): void;
  /** State changed: persist and reschedule `tick()` for `nextDeadline()`. */
  changed(): void;
}

export interface CreateRoomOptions {
  id: string;
  mode: RoomMode;
  dealerKeyHash: string;
  settings?: Partial<RoomSettings>;
  dealerName?: string;
  now?: () => number;
}

export interface RoomInfo {
  id: string;
  mode: RoomMode;
  dealerName: string;
  ended: boolean;
  locked: boolean;
  players: number;
  maxPlayers: number;
}

class RoomError extends Error {}
const fail = (msg: string): never => {
  throw new RoomError(msg);
};

function validAmount(n: number) {
  return Number.isSafeInteger(n) && n > 0 && n <= LIMITS.maxAmount;
}

export class Room {
  private data: RoomData;
  private conns = new Map<string, Conn>();
  private dirty = false;
  private readonly now: () => number;

  private constructor(
    data: RoomData,
    private readonly io: RoomIO,
    now?: () => number,
  ) {
    this.data = data;
    this.now = now ?? Date.now;
  }

  static create(opts: CreateRoomOptions, io: RoomIO): Room {
    const now = opts.now ?? Date.now;
    const t = now();
    const base = opts.mode === 'solo' ? SOLO_SETTINGS : DEFAULT_SETTINGS;
    const settings: RoomSettings = { ...base, ...opts.settings, payouts: { ...base.payouts, ...opts.settings?.payouts } };
    const seed = newSeed();
    const data: RoomData = {
      version: 1,
      id: opts.id,
      mode: opts.mode,
      createdAt: t,
      dealerKeyHash: opts.dealerKeyHash,
      dealerName: sanitizeName(opts.dealerName) || 'Dealer',
      settings,
      round: {
        no: 1,
        phase: 'betting',
        closesAt: null,
        spinAt: null,
        commit: commitOf(seed),
        seed,
        spin: null,
        resultUntil: null,
      },
      players: [],
      bets: [],
      history: [],
      ledger: [],
      ledgerSeq: 0,
      betSeq: 0,
      houseNet: 0,
      spins: 0,
      ended: false,
      lastActivity: t,
      rev: 0,
    };
    return new Room(data, io, now);
  }

  static restore(data: RoomData, io: RoomIO, now?: () => number): Room {
    return new Room(structuredClone(data), io, now);
  }

  get id() {
    return this.data.id;
  }

  get lastActivity() {
    return this.data.lastActivity;
  }

  info(): RoomInfo {
    const d = this.data;
    return {
      id: d.id,
      mode: d.mode,
      dealerName: d.dealerName,
      ended: d.ended,
      locked: d.settings.locked,
      players: d.players.filter((p) => !p.kicked).length,
      maxPlayers: d.settings.maxPlayers,
    };
  }

  serialize(): RoomData {
    return structuredClone(this.data);
  }

  // ------------------------------------------------------------ connections

  connect(connId: string) {
    this.conns.set(connId, {
      id: connId,
      role: null,
      playerId: null,
      tokens: LIMITS.rateCapacity,
      refilledAt: this.now(),
      strikes: 0,
    });
  }

  /** Re-register a connection that survived a host restart (hibernation). */
  restoreConn(connId: string, att: ConnAttachment) {
    this.connect(connId);
    const c = this.conns.get(connId)!;
    c.role = att.role;
    c.playerId = att.playerId;
  }

  attachment(connId: string): ConnAttachment | null {
    const c = this.conns.get(connId);
    return c?.role ? { role: c.role, playerId: c.playerId } : null;
  }

  disconnect(connId: string) {
    const c = this.conns.get(connId);
    if (!c) return;
    this.conns.delete(connId);
    if (c.role === 'player' && c.playerId && !this.isPlayerConnected(c.playerId)) {
      const p = this.player(c.playerId);
      if (p && !p.kicked && this.data.mode === 'table') this.dealerEvent('info', `${p.name} disconnected · seat kept`);
    }
    if (c.role) this.markDirty();
    this.flush();
  }

  handle(connId: string, raw: unknown) {
    const c = this.conns.get(connId);
    if (!c) return;
    if (!this.takeToken(c)) {
      c.strikes++;
      if (c.strikes > LIMITS.abuseStrikes) this.fatal(connId, 'abuse', 'Too many messages');
      return;
    }
    const msg = parseClientMessage(raw);
    if (!msg) {
      c.strikes++;
      return;
    }
    if (msg.t === 'hello') {
      this.hello(c, msg);
    } else if (!c.role) {
      this.fatal(connId, 'bad_hello', 'Say hello first');
      return;
    } else if (msg.t === 'ping') {
      this.io.send(connId, { t: 'pong', at: msg.at, serverTime: this.now() });
    } else {
      try {
        this.command(c, msg);
        this.data.lastActivity = this.now();
        // Deliver the new state before the ack so clients never see a gap between the two.
        this.flush();
        this.io.send(connId, { t: 'ack', seq: msg.seq, ok: true });
      } catch (e) {
        if (!(e instanceof RoomError)) throw e;
        this.io.send(connId, { t: 'ack', seq: msg.seq, ok: false, error: e.message });
      }
    }
    this.flush();
  }

  // ------------------------------------------------------------ time

  nextDeadline(): number | null {
    const r = this.data.round;
    if (this.data.ended) return null;
    switch (r.phase) {
      case 'betting':
        return r.closesAt;
      case 'closed':
        return r.spinAt;
      case 'spinning':
        return r.spin?.endsAt ?? null;
      case 'result':
        return r.resultUntil;
    }
  }

  tick() {
    const now = this.now();
    // Loop so a long sleep (hibernation) catches up through several phases.
    for (let guard = 0; guard < 5; guard++) {
      const due = this.nextDeadline();
      if (due == null || due > now) break;
      const r = this.data.round;
      // Transitions are timed from the deadline they were due at, not "now".
      if (r.phase === 'betting') {
        r.phase = 'closed';
        r.closesAt = null;
        r.spinAt = due + TIMING.autoSpinDelayMs;
      } else if (r.phase === 'closed') {
        this.startSpin(due);
      } else if (r.phase === 'spinning') {
        this.finishSpin(due);
      } else if (r.phase === 'result') {
        this.openRound();
      }
      this.markDirty();
    }
    this.flush();
  }

  // ------------------------------------------------------------ handshake

  private hello(c: Conn, msg: Extract<ClientMessage, { t: 'hello' }>) {
    if (c.role) return; // ignore repeated hello
    if (msg.v !== PROTOCOL_VERSION) return this.fatal(c.id, 'version', 'Please reload the page to update the app');
    const d = this.data;

    if (msg.role === 'dealer') {
      if (d.mode !== 'table' || !msg.key || !safeEqual(sha256Hex(msg.key), d.dealerKeyHash)) {
        return this.fatal(c.id, 'auth', 'Dealer key not recognised');
      }
      c.role = 'dealer';
      const name = sanitizeName(msg.name);
      if (name) d.dealerName = name;
    } else if (msg.role === 'spectator') {
      let spectators = 0;
      for (const conn of this.conns.values()) if (conn.role === 'spectator') spectators++;
      if (spectators >= LIMITS.spectators) return this.fatal(c.id, 'full', 'Too many screens are watching this table');
      c.role = 'spectator';
    } else {
      if (!msg.token) return this.fatal(c.id, 'bad_hello', 'Missing player token');
      const tokenHash = sha256Hex(msg.token);
      let p = d.players.find((x) => safeEqual(x.tokenHash, tokenHash));
      if (p?.kicked) return this.fatal(c.id, 'kicked', 'The dealer removed you from this table');
      if (!p) {
        if (d.ended) return this.fatal(c.id, 'ended', 'This game has ended');
        if (d.settings.locked) return this.fatal(c.id, 'locked', 'The dealer has locked this table');
        if (d.players.filter((x) => !x.kicked).length >= d.settings.maxPlayers) {
          return this.fatal(c.id, 'full', 'This table is full');
        }
        const name = this.uniqueName(sanitizeName(msg.name) || `Player ${d.players.length + 1}`);
        p = {
          id: randomHex(6),
          tokenHash,
          name,
          balance: d.settings.startingBalance,
          deposits: d.settings.startingBalance,
          withdrawals: 0,
          kicked: false,
          joinedAt: this.now(),
          lastRoundBets: [],
        };
        d.players.push(p);
        this.ledger(p, 'join', d.settings.startingBalance, 'Joined the table');
        if (d.mode === 'table') this.broadcastEvent('success', `${p.name} joined the table`);
      } else if (d.mode === 'table' && !this.isPlayerConnected(p.id)) {
        this.dealerEvent('success', `${p.name} is back`);
      }
      c.role = 'player';
      c.playerId = p.id;
    }
    this.data.lastActivity = this.now();
    this.markDirty();
    this.io.send(c.id, {
      t: 'welcome',
      v: PROTOCOL_VERSION,
      you: this.youFor(c),
      serverTime: this.now(),
      state: this.snapshotFor(c),
    });
  }

  private uniqueName(name: string): string {
    const taken = new Set(this.data.players.map((p) => p.name.toLowerCase()));
    if (!taken.has(name.toLowerCase())) return name;
    for (let i = 2; ; i++) {
      const candidate = `${name.slice(0, 13)} ${i}`;
      if (!taken.has(candidate.toLowerCase())) return candidate;
    }
  }

  // ------------------------------------------------------------ commands

  private command(c: Conn, msg: Exclude<ClientMessage, { t: 'hello' } | { t: 'ping' }>) {
    const d = this.data;
    const canDeal = c.role === 'dealer' || (d.mode === 'solo' && c.role === 'player');
    const needPlayer = () => {
      if (c.role !== 'player' || !c.playerId) fail('Only players can bet');
      const p = this.player(c.playerId!);
      if (!p || p.kicked) fail('You are not seated at this table');
      return p!;
    };
    const needDealer = () => {
      if (!canDeal) fail('Only the dealer can do that');
    };

    switch (msg.t) {
      case 'bet': {
        const p = needPlayer();
        this.placeBets(p, [{ bet: msg.bet, amount: msg.amount }]);
        break;
      }
      case 'undo': {
        const p = needPlayer();
        this.requireBetting();
        const idx = d.bets.map((b) => b.playerId).lastIndexOf(p.id);
        if (idx === -1) fail('Nothing to undo');
        const [b] = d.bets.splice(idx, 1);
        p.balance += b.amount;
        break;
      }
      case 'clear': {
        const p = needPlayer();
        this.requireBetting();
        this.refundBets(p);
        break;
      }
      case 'repeat': {
        const p = needPlayer();
        if (!p.lastRoundBets.length) fail('No previous bets to repeat');
        this.placeBets(p, p.lastRoundBets);
        break;
      }
      case 'double': {
        const p = needPlayer();
        const mine = d.bets.filter((b) => b.playerId === p.id);
        if (!mine.length) fail('Place a bet first');
        this.placeBets(
          p,
          mine.map((b) => ({ bet: spotToInput(b), amount: b.amount })),
        );
        break;
      }
      case 'rebuy': {
        const p = needPlayer();
        if (d.mode !== 'solo') fail('Ask the dealer for more chips');
        if (p.balance >= d.settings.minBet || d.bets.some((b) => b.playerId === p.id)) {
          fail('You still have chips to play');
        }
        p.balance += SOLO_REBUY;
        p.deposits += SOLO_REBUY;
        this.ledger(p, 'rebuy', SOLO_REBUY, 'Rebuy');
        break;
      }
      case 'close': {
        needDealer();
        this.requireBetting();
        d.round.phase = 'closed';
        d.round.closesAt = null;
        d.round.spinAt = null;
        break;
      }
      case 'spin': {
        needDealer();
        if (d.ended) fail('This game has ended');
        if (d.round.phase !== 'betting' && d.round.phase !== 'closed') fail('The wheel is already spinning');
        if (d.mode === 'solo' && !d.bets.length) fail('Place a bet first');
        this.startSpin(this.now());
        break;
      }
      case 'adjust': {
        needDealer();
        if (d.mode !== 'table') fail('Not available in solo play');
        const p = this.player(msg.playerId) ?? fail('Unknown player');
        if (!Number.isSafeInteger(msg.amount) || msg.amount === 0 || Math.abs(msg.amount) > LIMITS.maxAmount) {
          fail('Enter a whole amount');
        }
        if (p.balance + msg.amount < 0) fail(`${p.name} only has ₹${p.balance}`);
        p.balance += msg.amount;
        if (msg.amount > 0) p.deposits += msg.amount;
        else p.withdrawals += -msg.amount;
        const note = sanitizeName(msg.note ?? '', 60);
        this.ledger(p, msg.amount > 0 ? 'deposit' : 'withdraw', msg.amount, note);
        this.sendToPlayer(
          p.id,
          msg.amount > 0
            ? { t: 'event', kind: 'success', text: `Dealer added ₹${msg.amount} to your balance` }
            : { t: 'event', kind: 'info', text: `Dealer cashed out ₹${-msg.amount}` },
        );
        break;
      }
      case 'kick': {
        needDealer();
        const p = this.player(msg.playerId) ?? fail('Unknown player');
        if (p.kicked) fail('Already removed');
        if (d.round.phase === 'spinning') fail('Wait for the spin to finish');
        this.refundBets(p);
        p.kicked = true;
        this.ledger(p, 'kick', 0, 'Removed by dealer');
        for (const conn of this.conns.values()) {
          if (conn.playerId === p.id) this.fatal(conn.id, 'kicked', 'The dealer removed you from this table');
        }
        this.broadcastEvent('info', `${p.name} left the table`);
        break;
      }
      case 'settings': {
        needDealer();
        this.applySettings(msg.patch, c.role === 'dealer');
        break;
      }
      case 'end': {
        needDealer();
        if (d.ended) fail('Already ended');
        if (d.round.phase === 'spinning') fail('Wait for the spin to finish');
        for (const p of d.players) this.refundBets(p);
        d.ended = true;
        d.round.phase = 'betting';
        d.round.closesAt = null;
        d.round.spinAt = null;
        d.round.resultUntil = null;
        this.broadcastEvent('info', 'The dealer ended the game');
        break;
      }
    }
    this.markDirty();
  }

  private requireBetting() {
    if (this.data.ended) fail('This game has ended');
    if (this.data.round.phase !== 'betting') fail('No more bets');
  }

  /** Validate and place a batch of bets atomically. */
  private placeBets(p: PlayerState, items: { bet: BetInput; amount: number }[]) {
    const d = this.data;
    const s = d.settings;
    this.requireBetting();
    const mine = d.bets.filter((b) => b.playerId === p.id);
    if (mine.length + items.length > LIMITS.betsPerPlayerPerRound) fail('Too many bets this round');

    const spotTotals = new Map<string, number>();
    for (const b of mine) spotTotals.set(b.key, (spotTotals.get(b.key) ?? 0) + b.amount);
    let roundStake = mine.reduce((a, b) => a + b.amount, 0);
    let cost = 0;
    const placed: PlacedBet[] = [];

    for (const item of items) {
      const spot = resolveBet(item.bet) ?? fail('That is not a valid bet');
      if (!validAmount(item.amount)) fail('Invalid amount');
      if (s.payouts[spot.type] == null) fail('That bet is not offered at this table');
      if (item.amount < s.minBet) fail(`Minimum bet is ₹${s.minBet}`);
      const onSpot = (spotTotals.get(spot.key) ?? 0) + item.amount;
      if (onSpot > s.maxBet) fail(`Table limit is ₹${s.maxBet} per spot`);
      spotTotals.set(spot.key, onSpot);
      roundStake += item.amount;
      if (s.maxStakePerRound > 0 && roundStake > s.maxStakePerRound) {
        fail(`Round limit is ₹${s.maxStakePerRound}`);
      }
      cost += item.amount;
      placed.push({
        id: `b${++d.betSeq}`,
        playerId: p.id,
        type: spot.type,
        numbers: spot.numbers,
        ...(spot.index ? { index: spot.index } : {}),
        key: spot.key,
        amount: item.amount,
      });
    }
    if (cost > p.balance) fail('Insufficient balance');
    p.balance -= cost;
    d.bets.push(...placed);
    if (s.roundTimer > 0 && d.round.closesAt == null) {
      d.round.closesAt = this.now() + s.roundTimer * 1000;
    }
  }

  private refundBets(p: PlayerState) {
    const d = this.data;
    let refund = 0;
    d.bets = d.bets.filter((b) => {
      if (b.playerId !== p.id) return true;
      refund += b.amount;
      return false;
    });
    p.balance += refund;
  }

  private applySettings(patch: Partial<RoomSettings>, isDealer: boolean) {
    const d = this.data;
    const next: RoomSettings = { ...d.settings, ...patch, payouts: { ...d.settings.payouts } };
    const money = (n: number) => Number.isSafeInteger(n) && n >= 0 && n <= LIMITS.maxAmount;

    if (!money(next.minBet) || next.minBet < 1) fail('Minimum bet must be at least ₹1');
    if (!money(next.maxBet) || next.maxBet < next.minBet) fail('Maximum bet must be at least the minimum');
    if (!money(next.maxStakePerRound)) fail('Invalid round limit');
    if (next.maxStakePerRound > 0 && next.maxStakePerRound < next.minBet) fail('Round limit is below the minimum bet');
    if (!(next.roundTimer === 0 || (next.roundTimer >= 5 && next.roundTimer <= 300))) {
      fail('Round timer must be off or 5–300 seconds');
    }
    if (!Number.isSafeInteger(next.maxPlayers) || next.maxPlayers < 1 || next.maxPlayers > 50) {
      fail('Players must be between 1 and 50');
    }
    if (!money(next.startingBalance)) fail('Invalid starting balance');
    if (!isDealer && (patch.maxPlayers !== undefined || patch.locked !== undefined)) fail('Not available in solo play');

    let payouts: Payouts = d.settings.payouts;
    if (patch.preset && patch.preset !== 'custom') payouts = { ...PAYOUT_PRESETS[patch.preset] };
    else if (patch.payouts) payouts = { ...patch.payouts };
    for (const [type, m] of Object.entries(payouts)) {
      if (m !== null && (!Number.isSafeInteger(m) || m < 1 || m > 1000)) fail(`Payout for ${type} must be 1–1000 or off`);
    }
    if (!Object.values(payouts).some((m) => m !== null)) fail('Enable at least one bet type');
    const payoutsChanged = JSON.stringify(payouts) !== JSON.stringify(d.settings.payouts);
    const limitsChanged =
      next.minBet !== d.settings.minBet ||
      next.maxBet !== d.settings.maxBet ||
      next.maxStakePerRound !== d.settings.maxStakePerRound;
    if ((payoutsChanged || limitsChanged) && (d.bets.length > 0 || d.round.phase !== 'betting')) {
      fail('Change payouts and limits between rounds, before anyone bets');
    }
    next.payouts = payouts;
    if (patch.payouts && !patch.preset) next.preset = 'custom';
    if (next.roundTimer === 0) d.round.closesAt = null;
    else if (patch.roundTimer && d.round.phase === 'betting' && d.bets.length && d.round.closesAt == null) {
      d.round.closesAt = this.now() + next.roundTimer * 1000;
    }
    d.settings = next;
  }

  // ------------------------------------------------------------ rounds

  private startSpin(now: number) {
    const d = this.data;
    const r = d.round;
    const number = numberFromSeed(r.seed, d.id, r.no);
    r.phase = 'spinning';
    r.closesAt = null;
    r.spinAt = null;
    r.spin = { number, startedAt: now, endsAt: now + TIMING.spinMs };
    this.markDirty();
  }

  private finishSpin(at: number) {
    const d = this.data;
    const r = d.round;
    const number = r.spin!.number;
    const results: HistoryEntry['results'] = [];
    let totalStaked = 0;
    let houseNet = 0;
    for (const p of d.players) {
      const mine = d.bets.filter((b) => b.playerId === p.id);
      if (!mine.length) continue;
      const s = settle(mine, number, d.settings.payouts);
      p.balance += s.returned;
      totalStaked += s.staked;
      houseNet -= s.net;
      p.lastRoundBets = mine.map((b) => ({ bet: spotToInput(b), amount: b.amount }));
      results.push({ playerId: p.id, name: p.name, staked: s.staked, returned: s.returned, net: s.net });
      this.ledger(p, 'round', s.net, `Round ${r.no}: ${number} ${colorOf(number)}`);
    }
    d.houseNet += houseNet;
    d.spins++;
    d.history.unshift({
      round: r.no,
      number,
      color: colorOf(number),
      at,
      commit: r.commit,
      seed: r.seed,
      totalStaked,
      houseNet,
      results,
    });
    if (d.history.length > LIMITS.historyStored) d.history.length = LIMITS.historyStored;
    d.bets = [];
    r.phase = 'result';
    r.resultUntil = at + TIMING.resultMs;
    d.lastActivity = this.now();
  }

  private openRound() {
    const r = this.data.round;
    const seed = newSeed();
    Object.assign(r, {
      no: r.no + 1,
      phase: 'betting',
      closesAt: null,
      spinAt: null,
      seed,
      commit: commitOf(seed),
      spin: null,
      resultUntil: null,
    } satisfies Partial<RoundState>);
  }

  // ------------------------------------------------------------ output

  private player(id: string) {
    return this.data.players.find((p) => p.id === id);
  }

  private isPlayerConnected(playerId: string) {
    for (const c of this.conns.values()) if (c.playerId === playerId) return true;
    return false;
  }

  private ledger(p: PlayerState, kind: LedgerKind, amount: number, note: string) {
    const d = this.data;
    d.ledger.push({
      id: ++d.ledgerSeq,
      at: this.now(),
      playerId: p.id,
      name: p.name,
      kind,
      amount,
      balanceAfter: p.balance,
      note,
    });
    if (d.ledger.length > LIMITS.ledgerStored) d.ledger.splice(0, d.ledger.length - LIMITS.ledgerStored);
  }

  private youFor(c: Conn): You {
    return {
      role: c.role!,
      playerId: c.playerId,
      canDeal: c.role === 'dealer' || (this.data.mode === 'solo' && c.role === 'player'),
    };
  }

  /** Full ledger for the dealer only (exported for tests and the session summary). */
  fullLedger(): LedgerEntry[] {
    return structuredClone(this.data.ledger);
  }

  snapshotFor(c: Pick<Conn, 'role' | 'playerId'>): RoomSnapshot {
    const d = this.data;
    const staked = new Map<string, number>();
    for (const b of d.bets) staked.set(b.playerId, (staked.get(b.playerId) ?? 0) + b.amount);
    const players: PublicPlayer[] = d.players.map((p) => ({
      id: p.id,
      name: p.name,
      balance: p.balance,
      connected: this.isPlayerConnected(p.id),
      deposits: p.deposits,
      withdrawals: p.withdrawals,
      staked: staked.get(p.id) ?? 0,
      kicked: p.kicked,
      joinedAt: p.joinedAt,
    }));
    let ledger: LedgerEntry[] = [];
    if (c.role === 'dealer') ledger = d.ledger.slice(-LIMITS.ledgerSentDealer);
    else if (c.role === 'player') {
      ledger = d.ledger.filter((l) => l.playerId === c.playerId).slice(-LIMITS.ledgerSentPlayer);
    }
    const { seed: _secret, ...round } = d.round;
    let dealerConnected = false;
    let spectators = 0;
    for (const conn of this.conns.values()) {
      if (conn.role === 'dealer') dealerConnected = true;
      if (conn.role === 'spectator') spectators++;
    }
    return {
      rev: d.rev,
      id: d.id,
      mode: d.mode,
      createdAt: d.createdAt,
      dealerName: d.dealerName,
      dealerConnected: dealerConnected || d.mode === 'solo',
      ended: d.ended,
      settings: d.settings,
      round,
      players,
      bets: d.bets,
      history: d.history.slice(0, LIMITS.historySent),
      ledger,
      houseNet: d.houseNet,
      spins: d.spins,
      spectators,
    };
  }

  private markDirty() {
    this.dirty = true;
  }

  private flush() {
    if (!this.dirty) return;
    this.dirty = false;
    this.data.rev++;
    const serverTime = this.now();
    for (const c of this.conns.values()) {
      if (c.role) this.io.send(c.id, { t: 'state', serverTime, state: this.snapshotFor(c) });
    }
    this.io.changed();
  }

  private broadcastEvent(kind: 'info' | 'success' | 'error', text: string) {
    for (const c of this.conns.values()) if (c.role) this.io.send(c.id, { t: 'event', kind, text });
  }

  private dealerEvent(kind: 'info' | 'success' | 'error', text: string) {
    for (const c of this.conns.values()) if (c.role === 'dealer') this.io.send(c.id, { t: 'event', kind, text });
  }

  private sendToPlayer(playerId: string, msg: ServerMessage) {
    for (const c of this.conns.values()) if (c.playerId === playerId) this.io.send(c.id, msg);
  }

  private fatal(connId: string, code: FatalCode, message: string) {
    this.io.send(connId, { t: 'fatal', code, message });
    this.io.close(connId, 4000, code);
    const c = this.conns.get(connId);
    this.conns.delete(connId);
    if (c?.role) this.markDirty();
  }

  private takeToken(c: Conn) {
    const now = this.now();
    const elapsed = (now - c.refilledAt) / 1000;
    c.tokens = Math.min(LIMITS.rateCapacity, c.tokens + elapsed * LIMITS.ratePerSecond);
    c.refilledAt = now;
    if (c.tokens < 1) return false;
    c.tokens -= 1;
    return true;
  }
}
