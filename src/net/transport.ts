import type { ClientMessage, ServerMessage } from '../../shared/protocol';

export type ConnStatus = 'connecting' | 'open' | 'reconnecting' | 'offline' | 'closed';

/** Anything that can carry the room protocol: a WebSocket or the in-browser solo room. */
export interface Transport {
  start(): void;
  stop(): void;
  /** Only valid once the room has welcomed us. */
  send(msg: Exclude<ClientMessage, { t: 'hello' }>): void;
  onMessage: (msg: ServerMessage) => void;
  onStatus: (status: ConnStatus, detail?: string) => void;
}

export type Hello = Extract<ClientMessage, { t: 'hello' }>;
