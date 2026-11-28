import { houseExposure, type BetType } from '../../shared/engine';
import type { PlacedBet, RoomSnapshot } from '../../shared/protocol';
import type { PendingBet } from './client';

export interface SpotTotal {
  key: string;
  type: BetType;
  numbers: number[];
  index?: number;
  mine: number;
  others: number;
  othersCount: number;
  pending: number;
}

/** Group the round's bets by table spot, splitting this player's chips from everyone else's. */
export function spotTotals(bets: PlacedBet[], playerId: string | null, pending: PendingBet[] = []): Map<string, SpotTotal> {
  const out = new Map<string, SpotTotal>();
  const players = new Map<string, Set<string>>();
  for (const b of bets) {
    let s = out.get(b.key);
    if (!s) {
      s = { key: b.key, type: b.type, numbers: b.numbers, index: b.index, mine: 0, others: 0, othersCount: 0, pending: 0 };
      out.set(b.key, s);
    }
    if (b.playerId === playerId) s.mine += b.amount;
    else {
      s.others += b.amount;
      if (!players.has(b.key)) players.set(b.key, new Set());
      players.get(b.key)!.add(b.playerId);
    }
  }
  for (const [key, set] of players) out.get(key)!.othersCount = set.size;
  for (const p of pending) {
    let s = out.get(p.spot.key);
    if (!s) {
      const { key, type, numbers, index } = p.spot;
      s = { key, type, numbers, index, mine: 0, others: 0, othersCount: 0, pending: 0 };
      out.set(key, s);
    }
    s.pending += p.amount;
  }
  return out;
}

export function myStake(room: RoomSnapshot, playerId: string | null) {
  return room.bets.filter((b) => b.playerId === playerId).reduce((a, b) => a + b.amount, 0);
}

export function tableStake(room: RoomSnapshot) {
  return room.bets.reduce((a, b) => a + b.amount, 0);
}

export interface ExposureSummary {
  perNumber: number[];
  worst: { number: number; net: number };
  best: { number: number; net: number };
}

export function exposure(room: RoomSnapshot): ExposureSummary {
  const perNumber = houseExposure(room.bets, room.settings.payouts);
  let worst = { number: 0, net: Infinity };
  let best = { number: 0, net: -Infinity };
  perNumber.forEach((net, number) => {
    if (net < worst.net) worst = { number, net };
    if (net > best.net) best = { number, net };
  });
  return { perNumber, worst, best };
}

/** Player profit/loss for the session: what they hold plus what they took out, minus what they paid in. */
export const playerNet = (p: { balance: number; deposits: number; withdrawals: number }) =>
  p.balance + p.withdrawals - p.deposits;

export interface NumberStats {
  counts: number[];
  hot: number[];
  cold: number[];
  red: number;
  black: number;
  zero: number;
  odd: number;
  even: number;
  total: number;
}

export function numberStats(room: RoomSnapshot): NumberStats {
  const counts = new Array(37).fill(0) as number[];
  let red = 0;
  let black = 0;
  let zero = 0;
  let odd = 0;
  let even = 0;
  for (const h of room.history) {
    counts[h.number]++;
    if (h.color === 'red') red++;
    else if (h.color === 'black') black++;
    else zero++;
    if (h.number !== 0) {
      if (h.number % 2) odd++;
      else even++;
    }
  }
  const order = counts.map((c, n) => ({ c, n }));
  const hot = [...order].sort((a, b) => b.c - a.c || a.n - b.n).filter((x) => x.c > 0).slice(0, 5).map((x) => x.n);
  const cold = [...order].sort((a, b) => a.c - b.c || a.n - b.n).slice(0, 5).map((x) => x.n);
  return { counts, hot, cold, red, black, zero, odd, even, total: room.history.length };
}
