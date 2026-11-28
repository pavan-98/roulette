/**
 * Provably fair spins (commit–reveal).
 *
 * When a round opens the server picks a secret seed and publishes
 * commit = SHA-256(seed). The winning pocket is derived from
 * HMAC-SHA256(seed, "<roomId>:<round>:<counter>") with rejection sampling, so
 * it is fixed before any bet is placed. After the spin the seed is revealed and
 * anyone can recompute both the commit and the number.
 */
import { POCKETS } from './engine';
import { fromHex, hmacSha256, randomHex, sha256, toHex, utf8 } from './crypto';

export const newSeed = () => randomHex(32);

export const commitOf = (seedHex: string) => toHex(sha256(fromHex(seedHex)));

export function numberFromSeed(seedHex: string, roomId: string, round: number): number {
  const key = fromHex(seedHex);
  const limit = Math.floor(0x100000000 / POCKETS) * POCKETS;
  for (let counter = 0; ; counter++) {
    const mac = hmacSha256(key, utf8(`${roomId}:${round}:${counter}`));
    for (let i = 0; i + 4 <= mac.length; i += 4) {
      const v = ((mac[i] << 24) | (mac[i + 1] << 16) | (mac[i + 2] << 8) | mac[i + 3]) >>> 0;
      if (v < limit) return v % POCKETS;
    }
  }
}

export interface FairnessProof {
  roomId: string;
  round: number;
  commit: string;
  seed: string;
  number: number;
}

export function verifySpin(p: FairnessProof): boolean {
  try {
    return commitOf(p.seed) === p.commit && numberFromSeed(p.seed, p.roomId, p.round) === p.number;
  } catch {
    return false;
  }
}
