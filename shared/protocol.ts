/**
 * Wire protocol between clients and the room authority (Durable Object, Node
 * server or the in-browser solo room). Every client message is parsed with
 * `parseClientMessage`; anything malformed is dropped.
 */
import { BET_TYPES, isBetType, type BetInput, type BetType, type Color, type PayoutPreset, type Payouts } from './engine';

export const PROTOCOL_VERSION = 2;
export const MAX_MESSAGE_BYTES = 4096;

export type Role = 'dealer' | 'player' | 'spectator';
export type RoomMode = 'table' | 'solo';
export type Phase = 'betting' | 'closed' | 'spinning' | 'result';

export interface RoomSettings {
  /** Smallest chip accepted. */
  minBet: number;
  /** Largest total on a single spot. */
  maxBet: number;
  /** Largest total stake per player per round (0 = no limit). */
  maxStakePerRound: number;
  preset: PayoutPreset;
  payouts: Payouts;
  /** Seconds of betting after the first chip lands; then bets close and the wheel spins. 0 = dealer spins manually. */
  roundTimer: number;
  maxPlayers: number;
  /** Balance given to players when they first join. */
  startingBalance: number;
  /** When locked no new players may join (existing players can still reconnect). */
  locked: boolean;
}

export interface PublicPlayer {
  id: string;
  name: string;
  balance: number;
  connected: boolean;
  deposits: number;
  withdrawals: number;
  /** Total staked in the current round. */
  staked: number;
  kicked: boolean;
  joinedAt: number;
}

export interface PlacedBet {
  id: string;
  playerId: string;
  type: BetType;
  numbers: number[];
  index?: number;
  key: string;
  amount: number;
}

export interface SpinInfo {
  number: number;
  startedAt: number;
  endsAt: number;
}

export interface RoundInfo {
  no: number;
  phase: Phase;
  /** Betting closes at this time (server clock) when a round timer is running. */
  closesAt: number | null;
  /** Wheel spins automatically at this time (after bets close). */
  spinAt: number | null;
  /** SHA-256 commitment of this round's secret seed. */
  commit: string;
  spin: SpinInfo | null;
  /** Next round opens at this time while in the result phase. */
  resultUntil: number | null;
}

export interface RoundPlayerResult {
  playerId: string;
  name: string;
  staked: number;
  returned: number;
  net: number;
}

export interface HistoryEntry {
  round: number;
  number: number;
  color: Color;
  at: number;
  commit: string;
  seed: string;
  totalStaked: number;
  houseNet: number;
  results: RoundPlayerResult[];
}

export type LedgerKind = 'join' | 'deposit' | 'withdraw' | 'round' | 'kick' | 'rebuy';

export interface LedgerEntry {
  id: number;
  at: number;
  playerId: string;
  name: string;
  kind: LedgerKind;
  amount: number;
  balanceAfter: number;
  note: string;
}

export interface RoomSnapshot {
  rev: number;
  id: string;
  mode: RoomMode;
  createdAt: number;
  dealerName: string;
  dealerConnected: boolean;
  ended: boolean;
  settings: RoomSettings;
  round: RoundInfo;
  players: PublicPlayer[];
  bets: PlacedBet[];
  history: HistoryEntry[];
  /** Dealer sees the full ledger; players only see their own entries. */
  ledger: LedgerEntry[];
  houseNet: number;
  spins: number;
  spectators: number;
}

export interface You {
  role: Role;
  playerId: string | null;
  /** Solo players act as their own dealer. */
  canDeal: boolean;
}

// ---------------------------------------------------------------- client → server

export type ClientMessage =
  | { t: 'hello'; v: number; role: Role; name?: string; token?: string; key?: string }
  | { t: 'ping'; at: number }
  | { t: 'bet'; seq: number; bet: BetInput; amount: number }
  | { t: 'undo'; seq: number }
  | { t: 'clear'; seq: number }
  | { t: 'repeat'; seq: number }
  | { t: 'double'; seq: number }
  | { t: 'rebuy'; seq: number }
  | { t: 'close'; seq: number }
  | { t: 'spin'; seq: number }
  | { t: 'adjust'; seq: number; playerId: string; amount: number; note?: string }
  | { t: 'kick'; seq: number; playerId: string }
  | { t: 'settings'; seq: number; patch: Partial<RoomSettings> }
  | { t: 'end'; seq: number };

export type ClientMessageType = ClientMessage['t'];

// ---------------------------------------------------------------- server → client

export type ServerMessage =
  | { t: 'welcome'; v: number; you: You; serverTime: number; state: RoomSnapshot }
  | { t: 'state'; serverTime: number; state: RoomSnapshot }
  | { t: 'ack'; seq: number; ok: true }
  | { t: 'ack'; seq: number; ok: false; error: string }
  | { t: 'pong'; at: number; serverTime: number }
  | { t: 'event'; kind: 'info' | 'success' | 'error'; text: string }
  | { t: 'fatal'; code: FatalCode; message: string };

export type FatalCode =
  | 'bad_hello'
  | 'version'
  | 'not_found'
  | 'auth'
  | 'full'
  | 'locked'
  | 'kicked'
  | 'ended'
  | 'abuse';

// ---------------------------------------------------------------- parsing

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isInt = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v);
const isStr = (v: unknown, max: number): v is string => typeof v === 'string' && v.length <= max;
const isSeq = (v: unknown): v is number => isInt(v) && v >= 0;

function parseBetInput(v: unknown): BetInput | null {
  if (!isObj(v) || !isBetType(v.type)) return null;
  const out: BetInput = { type: v.type };
  if (v.numbers !== undefined) {
    if (!Array.isArray(v.numbers) || v.numbers.length > 6 || !v.numbers.every(isInt)) return null;
    out.numbers = v.numbers as number[];
  }
  if (v.index !== undefined) {
    if (!isInt(v.index)) return null;
    out.index = v.index;
  }
  return out;
}

const SETTINGS_KEYS: (keyof RoomSettings)[] = [
  'minBet',
  'maxBet',
  'maxStakePerRound',
  'preset',
  'payouts',
  'roundTimer',
  'maxPlayers',
  'startingBalance',
  'locked',
];

function parseSettingsPatch(v: unknown): Partial<RoomSettings> | null {
  if (!isObj(v)) return null;
  const out: Partial<RoomSettings> = {};
  for (const [k, val] of Object.entries(v)) {
    if (!SETTINGS_KEYS.includes(k as keyof RoomSettings)) return null;
    if (k === 'locked') {
      if (typeof val !== 'boolean') return null;
      out.locked = val;
    } else if (k === 'preset') {
      if (val !== 'house' && val !== 'classic' && val !== 'custom') return null;
      out.preset = val;
    } else if (k === 'payouts') {
      if (!isObj(val)) return null;
      const p = {} as Payouts;
      for (const t of BET_TYPES) {
        const m = val[t];
        if (m !== null && !isInt(m)) return null;
        p[t] = m as number | null;
      }
      if (Object.keys(val).length !== BET_TYPES.length) return null;
      out.payouts = p;
    } else {
      if (!isInt(val)) return null;
      (out as Record<string, number>)[k] = val;
    }
  }
  return out;
}

export function parseClientMessage(raw: unknown): ClientMessage | null {
  let v: unknown = raw;
  if (typeof raw === 'string') {
    if (raw.length > MAX_MESSAGE_BYTES) return null;
    try {
      v = JSON.parse(raw);
    } catch {
      return null;
    }
  }
  if (!isObj(v) || typeof v.t !== 'string') return null;
  switch (v.t) {
    case 'hello': {
      if (!isInt(v.v)) return null;
      if (v.role !== 'dealer' && v.role !== 'player' && v.role !== 'spectator') return null;
      if (v.name !== undefined && !isStr(v.name, 64)) return null;
      if (v.token !== undefined && !(isStr(v.token, 128) && /^[0-9a-f]{32,128}$/.test(v.token))) return null;
      if (v.key !== undefined && !(isStr(v.key, 128) && /^[0-9a-f]{32,128}$/.test(v.key))) return null;
      return { t: 'hello', v: v.v, role: v.role, name: v.name, token: v.token, key: v.key };
    }
    case 'ping':
      return isInt(v.at) ? { t: 'ping', at: v.at } : null;
    case 'bet': {
      if (!isSeq(v.seq) || !isInt(v.amount)) return null;
      const bet = parseBetInput(v.bet);
      return bet ? { t: 'bet', seq: v.seq, bet, amount: v.amount } : null;
    }
    case 'undo':
    case 'clear':
    case 'repeat':
    case 'double':
    case 'rebuy':
    case 'close':
    case 'spin':
    case 'end':
      return isSeq(v.seq) ? ({ t: v.t, seq: v.seq } as ClientMessage) : null;
    case 'adjust':
      if (!isSeq(v.seq) || !isStr(v.playerId, 64) || !isInt(v.amount)) return null;
      if (v.note !== undefined && !isStr(v.note, 120)) return null;
      return { t: 'adjust', seq: v.seq, playerId: v.playerId, amount: v.amount, note: v.note };
    case 'kick':
      if (!isSeq(v.seq) || !isStr(v.playerId, 64)) return null;
      return { t: 'kick', seq: v.seq, playerId: v.playerId };
    case 'settings': {
      if (!isSeq(v.seq)) return null;
      const patch = parseSettingsPatch(v.patch);
      return patch ? { t: 'settings', seq: v.seq, patch } : null;
    }
    default:
      return null;
  }
}

/** Strip control/invisible characters, collapse whitespace and cap the length. */
export function sanitizeName(raw: unknown, max = 16): string {
  if (typeof raw !== 'string') return '';
  const cleaned = raw
    .normalize('NFC')
    // control chars, zero-width and bidi overrides
    .replace(/[\u0000-\u001f\u007f-\u009f​-‏‪-‮⁠-⁩﻿]/g, '')
    .replace(/[<>]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return Array.from(cleaned).slice(0, max).join('').trim();
}

const ROOM_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function isRoomId(v: unknown): v is string {
  return typeof v === 'string' && /^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{6}$/.test(v);
}

export function normalizeRoomId(v: string): string {
  // Room codes never contain 0/O/1/I, so there is no ambiguity to resolve here.
  return v
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 6);
}

export function generateRoomId(randomInt: (max: number) => number): string {
  let s = '';
  for (let i = 0; i < 6; i++) s += ROOM_ALPHABET[randomInt(ROOM_ALPHABET.length)];
  return s;
}
