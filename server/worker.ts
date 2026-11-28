/**
 * Cloudflare Worker + Durable Object host for Tara Roulette.
 *
 *   POST /api/rooms        create a table → { roomId, dealerKey }
 *   GET  /api/rooms/:id    public info used by the join screen
 *   GET  /ws/:id           WebSocket upgrade into the room
 *   *                      static assets (the built app)
 *
 * One Durable Object instance per room holds the authoritative `Room`. It uses
 * the WebSocket Hibernation API so idle tables cost nothing, alarms for round
 * timers, and chunked storage so large histories stay under value limits.
 */
import { DurableObject } from 'cloudflare:workers';
import { randomHex, randomInt, sha256Hex } from '../shared/crypto';
import { MAX_MESSAGE_BYTES, generateRoomId, isRoomId, sanitizeName, type ServerMessage } from '../shared/protocol';
import { LIMITS, Room, TIMING, type ConnAttachment, type RoomData } from '../shared/room';
import { HEARTBEAT, json, type CreateRoomBody } from './http';

export interface Env {
  ROOMS: DurableObjectNamespace<RoomDurableObject>;
  ASSETS: Fetcher;
}

const CHUNK_CHARS = 30_000; // keeps every value well under the 128 KiB limit even for multi-byte names

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    const path = url.pathname;

    if (req.method === 'OPTIONS' && (path.startsWith('/api/') || path.startsWith('/ws/'))) {
      return new Response(null, { status: 204, headers: corsHeaders() });
    }

    if (path === '/api/health') return json({ ok: true });

    if (path === '/api/rooms' && req.method === 'POST') {
      let body: CreateRoomBody = {};
      try {
        body = (await req.json()) as CreateRoomBody;
      } catch {
        /* empty body is fine */
      }
      for (let attempt = 0; attempt < 6; attempt++) {
        const roomId = generateRoomId(randomInt);
        const dealerKey = randomHex(32);
        const stub = env.ROOMS.get(env.ROOMS.idFromName(roomId));
        const res = await stub.init(roomId, sha256Hex(dealerKey), sanitizeName(body.dealerName));
        if (res === 'created') return json({ roomId, dealerKey }, 201);
      }
      return json({ error: 'Could not allocate a room, try again' }, 503);
    }

    const info = path.match(/^\/api\/rooms\/([A-Z0-9]{6})$/);
    if (info && req.method === 'GET') {
      if (!isRoomId(info[1])) return json({ error: 'not_found' }, 404);
      const stub = env.ROOMS.get(env.ROOMS.idFromName(info[1]));
      const data = await stub.info();
      return data ? json(data) : json({ error: 'not_found' }, 404);
    }

    const ws = path.match(/^\/ws\/([A-Z0-9]{6})$/);
    if (ws) {
      if (req.headers.get('Upgrade') !== 'websocket') return new Response('Expected WebSocket', { status: 426 });
      if (!isRoomId(ws[1])) return new Response('Not found', { status: 404 });
      return env.ROOMS.get(env.ROOMS.idFromName(ws[1])).fetch(req);
    }

    if (path.startsWith('/api/')) return json({ error: 'not_found' }, 404);
    return env.ASSETS.fetch(req);
  },
} satisfies ExportedHandler<Env>;

function corsHeaders(): HeadersInit {
  return {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
  };
}

interface SocketAttachment extends Partial<ConnAttachment> {
  connId: string;
  /** When the socket opened (for the hello timeout). */
  at?: number;
}

export class RoomDurableObject extends DurableObject<Env> {
  private room: Room | null = null;
  private sockets = new Map<string, WebSocket>();
  private persistQueued = false;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair(HEARTBEAT, HEARTBEAT));
    ctx.blockConcurrencyWhile(async () => {
      const data = await this.load();
      if (!data) return;
      this.room = Room.restore(data, this.io());
      // Re-attach sockets that survived hibernation.
      for (const ws of ctx.getWebSockets()) {
        const att = ws.deserializeAttachment() as SocketAttachment | null;
        if (!att?.connId) continue;
        this.sockets.set(att.connId, ws);
        if (att.role) this.room.restoreConn(att.connId, { role: att.role, playerId: att.playerId ?? null });
        else this.room.connect(att.connId);
      }
    });
  }

  // ---------------------------------------------------------------- RPC

  async init(roomId: string, dealerKeyHash: string, dealerName: string): Promise<'created' | 'exists'> {
    if (this.room) return 'exists';
    this.room = Room.create({ id: roomId, mode: 'table', dealerKeyHash, dealerName }, this.io());
    await this.persist();
    await this.schedule();
    return 'created';
  }

  async info() {
    return this.room ? this.room.info() : null;
  }

  // ---------------------------------------------------------------- WebSockets

  async fetch(req: Request): Promise<Response> {
    if (!this.room) return new Response('Room not found', { status: 404 });
    if (req.headers.get('Upgrade') !== 'websocket') return new Response('Expected WebSocket', { status: 426 });
    const open = this.ctx.getWebSockets();
    // Drop sockets that never said hello, then refuse if the room is still saturated.
    for (const ws of open) {
      const att = ws.deserializeAttachment() as SocketAttachment | null;
      if (att && !att.role && Date.now() - (att.at ?? 0) > LIMITS.helloTimeoutMs) {
        this.sockets.delete(att.connId);
        this.room.disconnect(att.connId);
        ws.close(4000, 'bad_hello');
      }
    }
    if (this.ctx.getWebSockets().length >= LIMITS.connections) return new Response('Room is busy', { status: 503 });
    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    const connId = randomHex(8);
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({ connId, at: Date.now() } satisfies SocketAttachment);
    this.sockets.set(connId, server);
    this.room.connect(connId);
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer) {
    const att = ws.deserializeAttachment() as SocketAttachment | null;
    if (!att || !this.room) return;
    if (typeof message !== 'string' || message.length > MAX_MESSAGE_BYTES) return;
    if (!this.sockets.has(att.connId)) this.sockets.set(att.connId, ws);
    const hadRole = !!att.role;
    this.room.handle(att.connId, message);
    if (!hadRole) {
      const next = this.room.attachment(att.connId);
      if (next) ws.serializeAttachment({ connId: att.connId, ...next } satisfies SocketAttachment);
    }
  }

  async webSocketClose(ws: WebSocket) {
    this.dropSocket(ws);
  }

  async webSocketError(ws: WebSocket) {
    this.dropSocket(ws);
  }

  private dropSocket(ws: WebSocket) {
    const att = ws.deserializeAttachment() as SocketAttachment | null;
    if (!att) return;
    this.sockets.delete(att.connId);
    this.room?.disconnect(att.connId);
  }

  // ---------------------------------------------------------------- timers

  async alarm() {
    if (!this.room) return;
    if (Date.now() - this.room.lastActivity > TIMING.idleExpiryMs && this.sockets.size === 0) {
      await this.ctx.storage.deleteAll();
      this.room = null;
      return;
    }
    this.room.tick();
    await this.schedule();
  }

  private async schedule() {
    if (!this.room) return;
    const next = this.room.nextDeadline();
    const expiry = this.room.lastActivity + TIMING.idleExpiryMs;
    await this.ctx.storage.setAlarm(next != null ? Math.min(next, expiry) : expiry);
  }

  // ---------------------------------------------------------------- storage

  private io() {
    return {
      send: (connId: string, msg: ServerMessage) => {
        const ws = this.sockets.get(connId);
        if (!ws) return;
        try {
          ws.send(JSON.stringify(msg));
        } catch {
          /* socket already gone */
        }
      },
      close: (connId: string, code: number, reason: string) => {
        const ws = this.sockets.get(connId);
        this.sockets.delete(connId);
        try {
          ws?.close(code, reason);
        } catch {
          /* ignore */
        }
      },
      changed: () => {
        if (this.persistQueued) return;
        this.persistQueued = true;
        queueMicrotask(() => {
          this.persistQueued = false;
          void this.persist().then(() => this.schedule());
        });
      },
    };
  }

  private async load(): Promise<RoomData | null> {
    const count = await this.ctx.storage.get<number>('chunks');
    if (!count) return null;
    const keys = Array.from({ length: count }, (_, i) => `c${i}`);
    const parts = await this.ctx.storage.get<string>(keys);
    return JSON.parse(keys.map((k) => parts.get(k) ?? '').join('')) as RoomData;
  }

  private async persist() {
    if (!this.room) return;
    const text = JSON.stringify(this.room.serialize());
    const chunks: Record<string, string> = {};
    let n = 0;
    for (let i = 0; i < text.length; i += CHUNK_CHARS) chunks[`c${n++}`] = text.slice(i, i + CHUNK_CHARS);
    const previous = (await this.ctx.storage.get<number>('chunks')) ?? 0;
    await this.ctx.storage.put({ ...chunks, chunks: n });
    if (previous > n) {
      await this.ctx.storage.delete(Array.from({ length: previous - n }, (_, i) => `c${n + i}`));
    }
  }
}
