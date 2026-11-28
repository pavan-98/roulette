import type { ServerMessage } from '../../shared/protocol';
import type { ConnStatus, Hello, Transport } from './transport';

const HEARTBEAT = '{"t":"hb"}';
const HEARTBEAT_MS = 20_000;
const STALE_MS = 50_000;
const SYNC_MS = 120_000;

/**
 * WebSocket transport with automatic reconnection (exponential backoff with
 * jitter), heartbeats and stale-connection detection.
 */
export class WsTransport implements Transport {
  onMessage: (msg: ServerMessage) => void = () => {};
  onStatus: (status: ConnStatus, detail?: string) => void = () => {};

  private ws: WebSocket | null = null;
  private attempt = 0;
  private welcomed = false;
  private stopped = false;
  private lastSeen = 0;
  private timers: ReturnType<typeof setInterval>[] = [];
  private retryTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    private readonly url: string,
    private readonly hello: () => Hello,
  ) {}

  start() {
    this.stopped = false;
    window.addEventListener('online', this.wake);
    document.addEventListener('visibilitychange', this.wake);
    this.timers.push(
      setInterval(() => {
        if (this.ws?.readyState !== WebSocket.OPEN) return;
        if (Date.now() - this.lastSeen > STALE_MS) {
          this.ws.close(); // force a reconnect; onclose takes it from here
          return;
        }
        this.ws.send(HEARTBEAT);
      }, HEARTBEAT_MS),
      setInterval(() => this.welcomed && this.raw({ t: 'ping', at: Date.now() }), SYNC_MS),
    );
    this.open();
  }

  stop() {
    this.stopped = true;
    window.removeEventListener('online', this.wake);
    document.removeEventListener('visibilitychange', this.wake);
    this.timers.forEach(clearInterval);
    this.timers = [];
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.ws?.close(1000, 'bye');
    this.ws = null;
  }

  send(msg: Parameters<Transport['send']>[0]) {
    // Commands are only accepted once welcomed; the client refuses them earlier so nothing is silently queued.
    if (this.welcomed && this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(msg));
  }

  private raw(msg: object) {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(msg));
  }

  private wake = () => {
    if (this.stopped || document.visibilityState === 'hidden') return;
    if (!this.ws || this.ws.readyState === WebSocket.CLOSED) {
      if (this.retryTimer) clearTimeout(this.retryTimer);
      this.attempt = 0;
      this.open();
    }
  };

  private open() {
    if (this.stopped) return;
    this.onStatus(this.attempt === 0 ? 'connecting' : 'reconnecting');
    const ws = new WebSocket(this.url);
    this.ws = ws;
    this.welcomed = false;
    ws.onopen = () => {
      this.lastSeen = Date.now();
      ws.send(JSON.stringify(this.hello()));
      ws.send(JSON.stringify({ t: 'ping', at: Date.now() }));
    };
    ws.onmessage = (ev) => {
      this.lastSeen = Date.now();
      if (ev.data === HEARTBEAT) return;
      let msg: ServerMessage;
      try {
        msg = JSON.parse(ev.data as string) as ServerMessage;
      } catch {
        return;
      }
      if (msg.t === 'welcome') {
        this.welcomed = true;
        this.attempt = 0;
        this.onStatus('open');
        this.onMessage(msg);
        return;
      }
      if (msg.t === 'fatal') {
        this.stopped = true;
        this.onMessage(msg);
        this.onStatus('closed', msg.message);
        return;
      }
      this.onMessage(msg);
    };
    ws.onclose = () => {
      if (this.ws !== ws) return;
      this.ws = null;
      this.welcomed = false;
      if (this.stopped) return;
      if (!navigator.onLine) this.onStatus('offline');
      else this.onStatus('reconnecting');
      const delay = Math.min(10_000, 500 * 2 ** this.attempt) * (0.7 + Math.random() * 0.6);
      this.attempt++;
      this.retryTimer = setTimeout(() => this.open(), delay);
    };
  }
}
