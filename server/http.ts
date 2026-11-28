/** Helpers shared by the Cloudflare Worker and the Node server. */

/** Raw heartbeat frame; answered by the host without waking the room logic. */
export const HEARTBEAT = '{"t":"hb"}';

export interface CreateRoomBody {
  dealerName?: string;
}

export interface CreateRoomResponse {
  roomId: string;
  dealerKey: string;
}

export function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'Access-Control-Allow-Origin': '*',
    },
  });
}
