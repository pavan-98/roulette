import { randomHex, sha256Hex } from '../../shared/crypto';
import type { ServerMessage } from '../../shared/protocol';
import { Room, type RoomData } from '../../shared/room';
import { storage } from '../lib/storage';
import type { ConnStatus, Hello, Transport } from './transport';

const KEY = 'tara.solo.v2';
const CONN = 'local';

/** Solo play: runs the same authoritative Room in the browser, saved to localStorage. */
export class LocalTransport implements Transport {
  onMessage: (msg: ServerMessage) => void = () => {};
  onStatus: (status: ConnStatus, detail?: string) => void = () => {};
  private room: Room | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private saveTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(private readonly hello: () => Hello) {}

  static reset() {
    storage.remove(KEY);
  }

  start() {
    const io = {
      send: (_: string, msg: ServerMessage) => queueMicrotask(() => this.onMessage(structuredClone(msg))),
      close: () => {},
      changed: () => {
        this.schedule();
        this.save();
      },
    };
    const saved = storage.get<RoomData>(KEY);
    this.room = saved?.version === 1 ? Room.restore(saved, io) : null;
    if (!this.room) {
      this.room = Room.create({ id: 'SOLO00', mode: 'solo', dealerKeyHash: sha256Hex(randomHex(32)) }, io);
    }
    this.room.connect(CONN);
    this.onStatus('open');
    this.room.handle(CONN, this.hello());
    this.room.tick();
    this.schedule();
  }

  stop() {
    if (this.timer) clearTimeout(this.timer);
    this.flushSave();
    this.room?.disconnect(CONN);
    this.room = null;
  }

  send(msg: Parameters<Transport['send']>[0]) {
    queueMicrotask(() => this.room?.handle(CONN, msg));
  }

  private schedule() {
    if (this.timer) clearTimeout(this.timer);
    const next = this.room?.nextDeadline();
    if (next == null) return;
    this.timer = setTimeout(() => this.room?.tick(), Math.max(0, next - Date.now()) + 5);
  }

  private save() {
    if (this.saveTimer) return;
    this.saveTimer = setTimeout(() => this.flushSave(), 300);
  }

  private flushSave() {
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.saveTimer = null;
    if (this.room) storage.set(KEY, this.room.serialize());
  }
}
