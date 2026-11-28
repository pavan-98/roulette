import type { RoomInfo } from '../../shared/room';
import type { CreateRoomResponse } from '../../server/http';

/** Where the room server lives. Same origin by default; set VITE_SERVER_URL when the app is hosted elsewhere. */
export function serverBase(): string {
  const configured = import.meta.env.VITE_SERVER_URL as string | undefined;
  return (configured || location.origin).replace(/\/$/, '');
}

export function wsUrl(roomId: string): string {
  return serverBase().replace(/^http/, 'ws') + `/ws/${roomId}`;
}

export function shareUrl(roomId: string): string {
  return `${location.origin}/r/${roomId}`;
}

export async function createRoom(dealerName: string): Promise<CreateRoomResponse> {
  const res = await fetch(`${serverBase()}/api/rooms`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ dealerName }),
  });
  if (!res.ok) throw new Error('Could not create a table. Check your connection and try again.');
  return (await res.json()) as CreateRoomResponse;
}

export async function fetchRoomInfo(roomId: string): Promise<RoomInfo | null> {
  const res = await fetch(`${serverBase()}/api/rooms/${roomId}`);
  if (res.status === 404) return null;
  if (!res.ok) throw new Error('Could not reach the game server.');
  return (await res.json()) as RoomInfo;
}
