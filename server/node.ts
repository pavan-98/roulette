/**
 * Node host for Tara Roulette: same API as the Cloudflare Worker, backed by
 * the same `Room` class. Used for local development and end-to-end tests, and
 * works as a small self-hosted server (`npm start`).
 *
 * Env: PORT (default 8787), HOST (default 0.0.0.0), DATA_DIR (optional, JSON
 * snapshots so rooms survive restarts), STATIC_DIR (default ./dist when built).
 */
import { createReadStream, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { extname, join, normalize, resolve } from 'node:path';
import { WebSocketServer, type WebSocket } from 'ws';
import { randomHex, randomInt, sha256Hex } from '../shared/crypto';
import { MAX_MESSAGE_BYTES, generateRoomId, isRoomId, sanitizeName, type ServerMessage } from '../shared/protocol';
import { LIMITS, Room, TIMING, type RoomData } from '../shared/room';
import { HEARTBEAT, type CreateRoomBody } from './http';

const PORT = Number(process.env.PORT ?? 8787);
const HOST = process.env.HOST ?? '0.0.0.0';
const DATA_DIR = process.env.DATA_DIR ? resolve(process.env.DATA_DIR) : null;
const STATIC_DIR = resolve(process.env.STATIC_DIR ?? 'dist');
const SERVE_STATIC = existsSync(join(STATIC_DIR, 'index.html'));

interface Host {
  room: Room;
  sockets: Map<string, WebSocket>;
  timer: NodeJS.Timeout | null;
  saveTimer: NodeJS.Timeout | null;
}

const rooms = new Map<string, Host>();

function makeHost(create: (io: Parameters<typeof Room.create>[1]) => Room): Host {
  const host = { sockets: new Map(), timer: null, saveTimer: null } as unknown as Host;
  host.room = create({
    send(connId: string, msg: ServerMessage) {
      const ws = host.sockets.get(connId);
      if (ws && ws.readyState === ws.OPEN) ws.send(JSON.stringify(msg));
    },
    close(connId: string, code: number, reason: string) {
      const ws = host.sockets.get(connId);
      host.sockets.delete(connId);
      ws?.close(code, reason);
    },
    changed() {
      schedule(host);
      save(host);
    },
  });
  return host;
}

function schedule(host: Host) {
  if (host.timer) clearTimeout(host.timer);
  host.timer = null;
  const next = host.room.nextDeadline();
  if (next == null) return;
  host.timer = setTimeout(() => host.room.tick(), Math.max(0, next - Date.now()) + 5);
}

function save(host: Host) {
  if (!DATA_DIR || host.saveTimer) return;
  host.saveTimer = setTimeout(() => {
    host.saveTimer = null;
    writeFileSync(join(DATA_DIR, `${host.room.id}.json`), JSON.stringify(host.room.serialize()));
  }, 250);
}

function loadRooms() {
  if (!DATA_DIR) return;
  mkdirSync(DATA_DIR, { recursive: true });
  for (const file of readdirSync(DATA_DIR)) {
    if (!file.endsWith('.json')) continue;
    try {
      const data = JSON.parse(readFileSync(join(DATA_DIR, file), 'utf8')) as RoomData;
      const host = makeHost((io) => Room.restore(data, io));
      rooms.set(data.id, host);
      host.room.tick();
      schedule(host);
    } catch (e) {
      console.warn('Skipping unreadable room file', file, e);
    }
  }
  console.log(`Loaded ${rooms.size} room(s) from ${DATA_DIR}`);
}

// Drop rooms nobody has touched for a long time.
setInterval(() => {
  for (const [id, host] of rooms) {
    if (host.sockets.size === 0 && Date.now() - host.room.lastActivity > TIMING.idleExpiryMs) {
      if (host.timer) clearTimeout(host.timer);
      rooms.delete(id);
      if (DATA_DIR) rmSync(join(DATA_DIR, `${id}.json`), { force: true });
    }
  }
}, 60_000).unref();

// ------------------------------------------------------------------ HTTP

/** At most 20 new tables per address per hour. */
const creations = new Map<string, number[]>();
function allowCreate(ip: string) {
  const now = Date.now();
  const recent = (creations.get(ip) ?? []).filter((t) => now - t < 3_600_000);
  if (recent.length >= 20) return false;
  recent.push(now);
  creations.set(ip, recent);
  return true;
}

function send(res: ServerResponse, status: number, body: unknown) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
  });
  res.end(JSON.stringify(body));
}

async function readBody(req: IncomingMessage): Promise<unknown> {
  let size = 0;
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > 4096) throw new Error('too large');
    chunks.push(chunk as Buffer);
  }
  const text = Buffer.concat(chunks).toString('utf8');
  return text ? JSON.parse(text) : {};
}

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webmanifest': 'application/manifest+json',
  '.json': 'application/json',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};

function serveStatic(req: IncomingMessage, res: ServerResponse) {
  const urlPath = decodeURIComponent(new URL(req.url ?? '/', 'http://x').pathname);
  let file = normalize(join(STATIC_DIR, urlPath));
  if (!file.startsWith(STATIC_DIR)) {
    res.writeHead(403).end();
    return;
  }
  if (!existsSync(file) || statSync(file).isDirectory()) file = join(STATIC_DIR, 'index.html');
  const immutable = file.includes(`${STATIC_DIR}/assets/`);
  res.writeHead(200, {
    'Content-Type': MIME[extname(file)] ?? 'application/octet-stream',
    'Cache-Control': immutable ? 'public, max-age=31536000, immutable' : 'no-cache',
  });
  createReadStream(file).pipe(res);
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', 'http://x');
  const path = url.pathname;
  try {
    if (req.method === 'OPTIONS') return send(res, 204, null);
    if (path === '/api/health') return send(res, 200, { ok: true, rooms: rooms.size });

    if (path === '/api/rooms' && req.method === 'POST') {
      if (!allowCreate(req.socket.remoteAddress ?? '?')) return send(res, 429, { error: 'Too many tables, try again later' });
      const body = (await readBody(req)) as CreateRoomBody;
      let roomId = generateRoomId(randomInt);
      while (rooms.has(roomId)) roomId = generateRoomId(randomInt);
      const dealerKey = randomHex(32);
      const host = makeHost((io) =>
        Room.create(
          { id: roomId, mode: 'table', dealerKeyHash: sha256Hex(dealerKey), dealerName: sanitizeName(body?.dealerName) },
          io,
        ),
      );
      rooms.set(roomId, host);
      save(host);
      return send(res, 201, { roomId, dealerKey });
    }

    const info = path.match(/^\/api\/rooms\/([A-Z0-9]{6})$/);
    if (info && req.method === 'GET') {
      const host = rooms.get(info[1]);
      return host ? send(res, 200, host.room.info()) : send(res, 404, { error: 'not_found' });
    }

    if (path.startsWith('/api/')) return send(res, 404, { error: 'not_found' });
    if (SERVE_STATIC) return serveStatic(req, res);
    send(res, 404, { error: 'not_found' });
  } catch {
    send(res, 400, { error: 'bad_request' });
  }
});

const wss = new WebSocketServer({ noServer: true, maxPayload: MAX_MESSAGE_BYTES });

server.on('upgrade', (req, socket, head) => {
  const match = new URL(req.url ?? '/', 'http://x').pathname.match(/^\/ws\/([A-Z0-9]{6})$/);
  const host = match && isRoomId(match[1]) ? rooms.get(match[1]) : undefined;
  if (!host) {
    socket.write('HTTP/1.1 404 Not Found\r\n\r\n');
    socket.destroy();
    return;
  }
  if (host.sockets.size >= LIMITS.connections) {
    socket.write('HTTP/1.1 503 Service Unavailable\r\n\r\n');
    socket.destroy();
    return;
  }
  wss.handleUpgrade(req, socket, head, (ws) => {
    const connId = randomHex(8);
    host.sockets.set(connId, ws);
    host.room.connect(connId);
    const helloTimer = setTimeout(() => {
      if (!host.room.attachment(connId)) ws.close(4000, 'bad_hello');
    }, LIMITS.helloTimeoutMs);
    let alive = true;
    ws.on('pong', () => (alive = true));
    const beat = setInterval(() => {
      if (!alive) return ws.terminate();
      alive = false;
      ws.ping();
    }, 30_000);
    ws.on('message', (data, isBinary) => {
      if (isBinary) return;
      const text = data.toString();
      if (text === HEARTBEAT) return ws.send(HEARTBEAT);
      host.room.handle(connId, text);
    });
    ws.on('close', () => {
      clearInterval(beat);
      clearTimeout(helloTimer);
      host.sockets.delete(connId);
      host.room.disconnect(connId);
    });
  });
});

loadRooms();
server.listen(PORT, HOST, () => {
  console.log(`Tara Roulette server on http://${HOST === '0.0.0.0' ? 'localhost' : HOST}:${PORT}`);
  if (SERVE_STATIC) console.log(`Serving app from ${STATIC_DIR}`);
});
