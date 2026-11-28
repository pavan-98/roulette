import { beforeEach, describe, expect, it } from 'vitest';
import { randomHex, sha256Hex } from '../../shared/crypto';
import { verifySpin } from '../../shared/fair';
import { PROTOCOL_VERSION, type RoomSnapshot, type ServerMessage } from '../../shared/protocol';
import { Room, TIMING, type RoomData } from '../../shared/room';

class Harness {
  t = 1_000_000;
  sent = new Map<string, ServerMessage[]>();
  closed = new Map<string, string>();
  changes = 0;
  dealerKey = randomHex(32);
  room: Room;
  private seq = 0;

  constructor(mode: 'table' | 'solo' = 'table', data?: RoomData) {
    const io = {
      send: (id: string, msg: ServerMessage) => {
        if (!this.sent.has(id)) this.sent.set(id, []);
        this.sent.get(id)!.push(structuredClone(msg));
      },
      close: (id: string, _code: number, reason: string) => {
        this.closed.set(id, reason);
      },
      changed: () => {
        this.changes++;
      },
    };
    this.room = data
      ? Room.restore(data, io, () => this.t)
      : Room.create({ id: 'ROOMAB', mode, dealerKeyHash: sha256Hex(this.dealerKey), now: () => this.t }, io);
  }

  msgs(id: string) {
    return this.sent.get(id) ?? [];
  }
  last<T extends ServerMessage['t']>(id: string, t: T) {
    return [...this.msgs(id)].reverse().find((m) => m.t === t) as Extract<ServerMessage, { t: T }> | undefined;
  }
  state(id: string): RoomSnapshot {
    const m = [...this.msgs(id)].reverse().find((x) => x.t === 'state' || x.t === 'welcome') as
      | Extract<ServerMessage, { t: 'state' | 'welcome' }>
      | undefined;
    return m!.state;
  }
  join(id: string, role: 'dealer' | 'player' | 'spectator', extra: Record<string, unknown> = {}) {
    this.room.connect(id);
    this.room.handle(id, { t: 'hello', v: PROTOCOL_VERSION, role, ...extra });
  }
  dealer(id = 'd') {
    this.join(id, 'dealer', { key: this.dealerKey, name: 'Host' });
  }
  player(id: string, name: string, token = randomHex(16)) {
    this.join(id, 'player', { name, token });
    return token;
  }
  send(id: string, msg: Record<string, unknown>) {
    const seq = ++this.seq;
    this.room.handle(id, { ...msg, seq });
    return [...this.msgs(id)].reverse().find((m) => m.t === 'ack' && m.seq === seq) as Extract<
      ServerMessage,
      { t: 'ack' }
    >;
  }
  advance(ms: number) {
    this.t += ms;
    this.room.tick();
  }
  me(id: string) {
    const s = this.state(id);
    const w = this.msgs(id).find((m) => m.t === 'welcome') as Extract<ServerMessage, { t: 'welcome' }>;
    return s.players.find((p) => p.id === w.you.playerId)!;
  }
  playerId(id: string) {
    const w = this.msgs(id).find((m) => m.t === 'welcome') as Extract<ServerMessage, { t: 'welcome' }>;
    return w.you.playerId!;
  }
  fund(playerConn: string, amount: number) {
    return this.send('d', { t: 'adjust', playerId: this.playerId(playerConn), amount });
  }
  spinToResult() {
    expect(this.send('d', { t: 'spin' }).ok).toBe(true);
    this.advance(TIMING.spinMs);
  }
}

let h: Harness;
beforeEach(() => {
  h = new Harness();
  h.dealer();
});

describe('handshake', () => {
  it('rejects a wrong dealer key', () => {
    h.join('x', 'dealer', { key: randomHex(32) });
    expect(h.last('x', 'fatal')?.code).toBe('auth');
    expect(h.closed.has('x')).toBe(true);
  });

  it('rejects other protocol versions', () => {
    h.room.connect('x');
    h.room.handle('x', { t: 'hello', v: 1, role: 'player', token: randomHex(16) });
    expect(h.last('x', 'fatal')?.code).toBe('version');
  });

  it('requires hello before commands', () => {
    h.room.connect('x');
    h.room.handle('x', { t: 'spin', seq: 1 });
    expect(h.last('x', 'fatal')?.code).toBe('bad_hello');
  });

  it('new players start at the starting balance and get unique names', () => {
    h.player('p1', 'Ravi');
    h.player('p2', 'ravi');
    expect(h.me('p1')).toMatchObject({ name: 'Ravi', balance: 0 });
    expect(h.me('p2').name).toBe('ravi 2');
  });

  it('a reload with the same token resumes the same seat and balance', () => {
    const token = h.player('p1', 'Ravi');
    h.fund('p1', 500);
    h.room.disconnect('p1');
    expect(h.state('d').players[0].connected).toBe(false);
    h.player('p1b', 'Someone else', token);
    expect(h.me('p1b')).toMatchObject({ name: 'Ravi', balance: 500, connected: true });
    expect(h.state('d').players).toHaveLength(1);
  });

  it('enforces max players and the lock', () => {
    h.send('d', { t: 'settings', patch: { maxPlayers: 1 } });
    h.player('p1', 'A');
    h.player('p2', 'B');
    expect(h.last('p2', 'fatal')?.code).toBe('full');
    h.send('d', { t: 'settings', patch: { maxPlayers: 5, locked: true } });
    h.player('p3', 'C');
    expect(h.last('p3', 'fatal')?.code).toBe('locked');
  });

  it('never leaks tokens, keys or the round seed', () => {
    h.player('p1', 'A');
    const json = JSON.stringify(h.msgs('p1')) + JSON.stringify(h.msgs('d'));
    expect(json).not.toContain(h.dealerKey);
    expect(json).not.toMatch(/tokenHash|dealerKeyHash|"seed":"[0-9a-f]{64}","spin"/);
    expect(h.state('p1').round).not.toHaveProperty('seed');
  });
});

describe('betting validation', () => {
  beforeEach(() => {
    h.player('p1', 'A');
    h.fund('p1', 1000);
  });

  it('accepts a valid bet and deducts the balance', () => {
    expect(h.send('p1', { t: 'bet', bet: { type: 'red' }, amount: 100 }).ok).toBe(true);
    expect(h.me('p1')).toMatchObject({ balance: 900, staked: 100 });
  });

  it('rejects forged, negative and zero amounts', () => {
    for (const amount of [-100, 0, 1.5, 1e300]) {
      expect(h.send('p1', { t: 'bet', bet: { type: 'red' }, amount })?.ok).toBeFalsy();
    }
    // the old protocol's split amount trick: extra fields are ignored
    h.send('p1', { t: 'bet', bet: { type: 'red', amount: 100000 }, amount: 10 });
    expect(h.state('d').bets.map((b) => b.amount)).toEqual([10]);
    expect(h.me('p1').balance).toBe(990);
  });

  it('rejects bets beyond balance, limits, or disabled types', () => {
    expect(h.send('p1', { t: 'bet', bet: { type: 'red' }, amount: 5 }).ok).toBe(false); // below min 10
    expect(h.send('p1', { t: 'bet', bet: { type: 'red' }, amount: 2000 }).ok).toBe(false); // balance
    expect(h.send('p1', { t: 'bet', bet: { type: 'dozen', index: 1 }, amount: 10 }).ok).toBe(false); // house preset
    expect(h.send('p1', { t: 'bet', bet: { type: 'split', numbers: [3, 4] }, amount: 10 }).ok).toBe(false);
    h.send('d', { t: 'settings', patch: { maxBet: 100 } });
    expect(h.send('p1', { t: 'bet', bet: { type: 'red' }, amount: 60 }).ok).toBe(true);
    expect(h.send('p1', { t: 'bet', bet: { type: 'red' }, amount: 60 }).error).toMatch(/per spot/);
  });

  it('dealers and spectators cannot bet', () => {
    expect(h.send('d', { t: 'bet', bet: { type: 'red' }, amount: 10 }).ok).toBe(false);
    h.join('s', 'spectator');
    expect(h.send('s', { t: 'bet', bet: { type: 'red' }, amount: 10 }).ok).toBe(false);
  });

  it('players cannot deal', () => {
    for (const t of ['spin', 'close', 'end']) expect(h.send('p1', { t }).ok).toBe(false);
    expect(h.send('p1', { t: 'adjust', playerId: h.playerId('p1'), amount: 1000 }).ok).toBe(false);
    expect(h.send('p1', { t: 'settings', patch: { minBet: 1 } }).ok).toBe(false);
  });

  it('no bets once closed or spinning', () => {
    h.send('d', { t: 'close' });
    expect(h.send('p1', { t: 'bet', bet: { type: 'red' }, amount: 10 }).error).toBe('No more bets');
    h.send('d', { t: 'spin' });
    expect(h.send('p1', { t: 'bet', bet: { type: 'red' }, amount: 10 }).error).toBe('No more bets');
    expect(h.send('p1', { t: 'undo' }).ok).toBe(false);
  });

  it('undo removes the last bet, clear refunds everything', () => {
    h.send('p1', { t: 'bet', bet: { type: 'red' }, amount: 10 });
    h.send('p1', { t: 'bet', bet: { type: 'straight', numbers: [5] }, amount: 50 });
    h.send('p1', { t: 'undo' });
    expect(h.state('d').bets.map((b) => b.key)).toEqual(['red']);
    expect(h.me('p1').balance).toBe(990);
    h.send('p1', { t: 'clear' });
    expect(h.me('p1').balance).toBe(1000);
    expect(h.send('p1', { t: 'undo' }).ok).toBe(false);
  });

  it('double and repeat are atomic', () => {
    h.send('p1', { t: 'bet', bet: { type: 'red' }, amount: 400 });
    expect(h.send('p1', { t: 'double' }).ok).toBe(true);
    expect(h.me('p1').balance).toBe(200);
    expect(h.send('p1', { t: 'double' }).ok).toBe(false); // would need 800
    expect(h.me('p1').balance).toBe(200);
    h.spinToResult();
    h.advance(TIMING.resultMs);
    const before = h.me('p1').balance;
    if (before >= 800) {
      expect(h.send('p1', { t: 'repeat' }).ok).toBe(true);
      expect(h.me('p1').balance).toBe(before - 800);
    } else {
      expect(h.send('p1', { t: 'repeat' }).error).toBe('Insufficient balance');
    }
  });

  it('rate limits floods', () => {
    let rejected = 0;
    for (let i = 0; i < 60; i++) {
      const before = h.msgs('p1').length;
      h.room.handle('p1', { t: 'ping', at: i });
      if (h.msgs('p1').length === before) rejected++;
    }
    expect(rejected).toBeGreaterThan(30);
  });
});

describe('rounds and settlement', () => {
  beforeEach(() => {
    h.player('p1', 'A');
    h.player('p2', 'B');
    h.fund('p1', 1000);
    h.fund('p2', 1000);
  });

  it('settles every player and records provable history', () => {
    // cover every number so the result is known to win for p1
    for (let n = 0; n <= 36; n++) {
      h.t += 200; // stay under the rate limit
      expect(h.send('p1', { t: 'bet', bet: { type: 'straight', numbers: [n] }, amount: 10 }).ok).toBe(true);
    }
    h.send('p2', { t: 'bet', bet: { type: 'red' }, amount: 100 });
    const commit = h.state('d').round.commit;
    h.send('d', { t: 'spin' });
    const spin = h.state('d').round.spin!;
    expect(h.state('d').round.phase).toBe('spinning');
    // balances do not move until the wheel stops
    expect(h.me('p1').balance).toBe(630);
    h.advance(TIMING.spinMs);
    const s = h.state('d');
    expect(s.round.phase).toBe('result');
    expect(h.me('p1').balance).toBe(630 + 30);
    const redWon = s.history[0].color === 'red';
    expect(h.me('p2').balance).toBe(redWon ? 1100 : 900);
    expect(s.houseNet).toBe(-(30 - 370) - (redWon ? 100 : -100));
    const entry = s.history[0];
    expect(entry.number).toBe(spin.number);
    expect(entry.commit).toBe(commit);
    expect(verifySpin({ roomId: 'ROOMAB', round: entry.round, commit, seed: entry.seed, number: entry.number })).toBe(true);
    expect(s.bets).toEqual([]);
    // next round opens with a fresh commitment
    h.advance(TIMING.resultMs);
    expect(h.state('d').round).toMatchObject({ no: 2, phase: 'betting' });
    expect(h.state('d').round.commit).not.toBe(commit);
  });

  it('round timer closes bets and spins automatically', () => {
    h.send('d', { t: 'settings', patch: { roundTimer: 10 } });
    expect(h.state('d').round.closesAt).toBeNull();
    h.send('p1', { t: 'bet', bet: { type: 'red' }, amount: 10 });
    expect(h.state('d').round.closesAt).toBe(h.t + 10_000);
    expect(h.room.nextDeadline()).toBe(h.t + 10_000);
    h.advance(10_000);
    expect(h.state('d').round.phase).toBe('closed');
    h.advance(TIMING.autoSpinDelayMs);
    expect(h.state('d').round.phase).toBe('spinning');
  });

  it('catches up after a long sleep', () => {
    h.send('p1', { t: 'bet', bet: { type: 'red' }, amount: 10 });
    h.send('d', { t: 'spin' });
    h.advance(TIMING.spinMs + TIMING.resultMs + 1000);
    expect(h.state('d').round).toMatchObject({ no: 2, phase: 'betting' });
    expect(h.state('d').history).toHaveLength(1);
  });

  it('payout/limit changes wait until no bets are on the table', () => {
    h.send('p1', { t: 'bet', bet: { type: 'red' }, amount: 10 });
    expect(h.send('d', { t: 'settings', patch: { preset: 'classic' } }).ok).toBe(false);
    expect(h.send('d', { t: 'settings', patch: { locked: true } }).ok).toBe(true);
    h.send('p1', { t: 'clear' });
    expect(h.send('d', { t: 'settings', patch: { preset: 'classic' } }).ok).toBe(true);
    expect(h.state('d').settings.payouts.split).toBe(17);
    expect(h.send('p1', { t: 'bet', bet: { type: 'split', numbers: [1, 2] }, amount: 10 }).ok).toBe(true);
  });

  it('custom payouts are validated', () => {
    const payouts = { ...h.state('d').settings.payouts, straight: 0 };
    expect(h.send('d', { t: 'settings', patch: { payouts } }).ok).toBe(false);
    payouts.straight = 30;
    expect(h.send('d', { t: 'settings', patch: { payouts } }).ok).toBe(true);
    expect(h.state('d').settings.preset).toBe('custom');
  });
});

describe('dealer tools', () => {
  beforeEach(() => {
    h.player('p1', 'A');
  });

  it('adjust tracks deposits/withdrawals and cannot go negative', () => {
    h.fund('p1', 500);
    expect(h.fund('p1', -200).ok).toBe(true);
    expect(h.fund('p1', -400).ok).toBe(false);
    expect(h.me('p1')).toMatchObject({ balance: 300, deposits: 500, withdrawals: 200 });
    const kinds = h.state('d').ledger.map((l) => l.kind);
    expect(kinds).toEqual(['join', 'deposit', 'withdraw']);
    expect(h.last('p1', 'event')?.text).toMatch(/cashed out/);
  });

  it('kick refunds bets, disconnects and blocks the token', () => {
    const token = h.player('p2', 'B');
    h.fund('p2', 100);
    h.send('p2', { t: 'bet', bet: { type: 'red' }, amount: 50 });
    expect(h.send('d', { t: 'kick', playerId: h.playerId('p2') }).ok).toBe(true);
    expect(h.closed.get('p2')).toBe('kicked');
    const p2 = h.state('d').players.find((p) => p.name === 'B')!;
    expect(p2).toMatchObject({ kicked: true, balance: 100, connected: false });
    h.player('p2b', 'B', token);
    expect(h.last('p2b', 'fatal')?.code).toBe('kicked');
  });

  it('ending the game refunds open bets and blocks new joins', () => {
    h.fund('p1', 100);
    h.send('p1', { t: 'bet', bet: { type: 'red' }, amount: 50 });
    expect(h.send('d', { t: 'end' }).ok).toBe(true);
    expect(h.me('p1').balance).toBe(100);
    expect(h.state('d').ended).toBe(true);
    expect(h.send('p1', { t: 'bet', bet: { type: 'red' }, amount: 50 }).ok).toBe(false);
    h.player('p9', 'Late');
    expect(h.last('p9', 'fatal')?.code).toBe('ended');
  });

  it('players only see their own ledger', () => {
    h.player('p2', 'B');
    h.fund('p1', 100);
    h.fund('p2', 100);
    expect(h.state('p1').ledger.every((l) => l.playerId === h.playerId('p1'))).toBe(true);
    expect(h.state('d').ledger.length).toBeGreaterThan(h.state('p1').ledger.length);
  });
});

describe('second pass', () => {
  it('sends the new state before the ack', () => {
    h.player('p1', 'A');
    h.fund('p1', 100);
    const before = h.msgs('p1').length;
    h.send('p1', { t: 'bet', bet: { type: 'red' }, amount: 10 });
    const after = h.msgs('p1').slice(before).map((m) => m.t);
    expect(after).toEqual(['state', 'ack']);
  });

  it('caps spectators', () => {
    for (let i = 0; i < 20; i++) h.join(`s${i}`, 'spectator');
    h.join('s20', 'spectator');
    expect(h.last('s20', 'fatal')?.code).toBe('full');
    expect(h.last('s19', 'fatal')).toBeUndefined();
  });

  it('only the dealer hears about reconnects', () => {
    const token = h.player('p1', 'A');
    h.player('p2', 'B');
    h.room.disconnect('p1');
    h.player('p1b', 'A', token);
    const texts = (id: string) => h.msgs(id).filter((m) => m.t === 'event').map((m) => (m as { text: string }).text);
    expect(texts('d')).toEqual(expect.arrayContaining(['A disconnected · seat kept', 'A is back']));
    expect(texts('p2').some((t) => /disconnected|is back/.test(t))).toBe(false);
  });
});

describe('persistence', () => {
  it('serialize/restore keeps balances, bets and the committed seed', () => {
    h.player('p1', 'A', 'ab'.repeat(16));
    h.fund('p1', 1000);
    h.send('p1', { t: 'bet', bet: { type: 'black' }, amount: 100 });
    const data = h.room.serialize();
    const h2 = new Harness('table', data);
    h2.dealerKey = h.dealerKey;
    h2.dealer();
    h2.player('p1', 'A', 'ab'.repeat(16));
    expect(h2.me('p1')).toMatchObject({ balance: 900, staked: 100 });
    expect(h2.state('d').round.commit).toBe(h.state('d').round.commit);
  });

  it('restored connections keep their role', () => {
    h.player('p1', 'A');
    const att = h.room.attachment('p1')!;
    const h2 = new Harness('table', h.room.serialize());
    h2.room.restoreConn('p1', att);
    h2.room.handle('p1', { t: 'ping', at: 1 });
    expect(h2.last('p1', 'pong')).toBeTruthy();
  });
});

describe('solo mode', () => {
  it('lets the lone player spin and rebuy', () => {
    const s = new Harness('solo');
    s.player('me', 'Me');
    expect(s.me('me').balance).toBe(1000);
    expect(s.send('me', { t: 'spin' }).error).toBe('Place a bet first');
    s.send('me', { t: 'bet', bet: { type: 'red' }, amount: 1000 });
    expect(s.send('me', { t: 'rebuy' }).ok).toBe(false);
    expect(s.send('me', { t: 'spin' }).ok).toBe(true);
    s.advance(TIMING.spinMs);
    if (s.me('me').balance === 0) {
      expect(s.send('me', { t: 'rebuy' }).ok).toBe(true);
      expect(s.me('me').balance).toBe(1000);
    }
    s.player('other', 'Other');
    expect(s.last('other', 'fatal')?.code).toBe('full');
  });
});
