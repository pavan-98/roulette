/**
 * Roulette wheel maths and rendering.
 *
 * Angles are canvas radians (0 = 3 o'clock, positive = clockwise). Pocket i of
 * WHEEL_ORDER is centred at local angle -π/2 + i·slice, so with wheel rotation
 * θ it sits at the top (where the marker is) when θ ≡ -i·slice.
 */
import { WHEEL_ORDER, colorOf } from '../../shared/engine';

export const SLICE = (Math.PI * 2) / WHEEL_ORDER.length;
const TAU = Math.PI * 2;
const mod = (a: number, m: number) => ((a % m) + m) % m;

export const pocketIndex = (n: number) => WHEEL_ORDER.indexOf(n as (typeof WHEEL_ORDER)[number]);
export const localAngle = (idx: number) => -Math.PI / 2 + idx * SLICE;
export const restAngleFor = (n: number) => mod(-pocketIndex(n) * SLICE, TAU);

export interface SpinPlan {
  number: number;
  idx: number;
  from: number;
  to: number;
  startedAt: number;
  endsAt: number;
}

const WHEEL_TURNS = 3;
const BALL_TURNS = 7;
const DROP_START = 0.55;
const SETTLE_AT = 0.8;

export const RADII = {
  rimOuter: 1,
  rimInner: 0.93,
  trackInner: 0.81,
  numbersInner: 0.69,
  pocketsInner: 0.585,
  ballTrack: 0.87,
  ballPocket: 0.635,
  ball: 0.038,
};

export function planSpin(current: number, number: number, startedAt: number, endsAt: number): SpinPlan {
  const target = restAngleFor(number);
  const to = current + WHEEL_TURNS * TAU + mod(target - current, TAU);
  return { number, idx: pocketIndex(number), from: current, to, startedAt, endsAt };
}

const easeOutCubic = (p: number) => 1 - (1 - p) ** 3;
const easeOutQuad = (p: number) => 1 - (1 - p) ** 2;

export interface Frame {
  wheel: number;
  ballAngle: number;
  /** Ball distance from centre as a fraction of the wheel radius. */
  ballRadius: number;
  done: boolean;
}

export function frameAt(plan: SpinPlan, now: number): Frame {
  const span = Math.max(1, plan.endsAt - plan.startedAt);
  const p = Math.min(1, Math.max(0, (now - plan.startedAt) / span));
  const wheel = plan.from + (plan.to - plan.from) * easeOutCubic(p);
  const g = easeOutQuad(Math.min(1, p / SETTLE_AT));
  const ballAngle = wheel + localAngle(plan.idx) + BALL_TURNS * TAU * (1 - g);
  let ballRadius = RADII.ballTrack;
  if (p >= SETTLE_AT) ballRadius = RADII.ballPocket;
  else if (p > DROP_START) {
    const q = (p - DROP_START) / (SETTLE_AT - DROP_START);
    ballRadius =
      RADII.ballTrack + (RADII.ballPocket - RADII.ballTrack) * q + 0.045 * Math.sin(q * Math.PI * 3) * (1 - q);
  }
  return { wheel, ballAngle, ballRadius, done: p >= 1 };
}

/** Ball resting in the pocket of `number` when the wheel is at angle `wheel`. */
export function restingBall(number: number, wheel: number) {
  return { ballAngle: wheel + localAngle(pocketIndex(number)), ballRadius: RADII.ballPocket };
}

// ------------------------------------------------------------------ rendering

const POCKET_COLORS = { red: '#b3202a', black: '#16181d', green: '#0f7a43' };

function ring(ctx: CanvasRenderingContext2D, r0: number, r1: number) {
  ctx.beginPath();
  ctx.arc(0, 0, r1, 0, TAU);
  ctx.arc(0, 0, r0, 0, TAU, true);
  ctx.closePath();
}

/** Static bowl: wooden rim and ball track (does not rotate). */
export function renderBowl(size: number, dpr: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = c.height = Math.round(size * dpr);
  const ctx = c.getContext('2d')!;
  const R = size / 2;
  ctx.scale(dpr, dpr);
  ctx.translate(R, R);

  const wood = ctx.createRadialGradient(0, 0, R * 0.8, 0, 0, R);
  wood.addColorStop(0, '#3a2312');
  wood.addColorStop(0.55, '#6b4423');
  wood.addColorStop(1, '#2a180b');
  ring(ctx, R * RADII.rimInner, R * RADII.rimOuter);
  ctx.fillStyle = wood;
  ctx.fill();

  ring(ctx, R * RADII.rimInner - 1, R * RADII.rimInner + 1);
  ctx.fillStyle = '#d4af37';
  ctx.fill();

  const track = ctx.createRadialGradient(0, 0, R * RADII.trackInner, 0, 0, R * RADII.rimInner);
  track.addColorStop(0, '#0b0a09');
  track.addColorStop(0.6, '#2b2520');
  track.addColorStop(1, '#14110e');
  ring(ctx, R * RADII.trackInner, R * RADII.rimInner);
  ctx.fillStyle = track;
  ctx.fill();

  // diamonds (ball deflectors)
  ctx.fillStyle = '#e8d08a';
  for (let i = 0; i < 8; i++) {
    ctx.save();
    ctx.rotate((i / 8) * TAU + TAU / 16);
    ctx.beginPath();
    const r = R * 0.875;
    ctx.moveTo(r - R * 0.03, 0);
    ctx.lineTo(r, -R * 0.012);
    ctx.lineTo(r + R * 0.03, 0);
    ctx.lineTo(r, R * 0.012);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }
  return c;
}

/** Rotating wheel head: numbered pockets, frets, cone and turret. */
export function renderHead(size: number, dpr: number, fontFamily: string): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = c.height = Math.round(size * dpr);
  const ctx = c.getContext('2d')!;
  const R = size / 2;
  ctx.scale(dpr, dpr);
  ctx.translate(R, R);

  const rOut = R * RADII.trackInner;
  const rNum = R * RADII.numbersInner;
  const rPocket = R * RADII.pocketsInner;

  WHEEL_ORDER.forEach((n, i) => {
    const a = localAngle(i);
    const col = POCKET_COLORS[colorOf(n)];
    ctx.beginPath();
    ctx.arc(0, 0, rOut, a - SLICE / 2, a + SLICE / 2);
    ctx.arc(0, 0, rPocket, a + SLICE / 2, a - SLICE / 2, true);
    ctx.closePath();
    ctx.fillStyle = col;
    ctx.fill();

    // pocket floor slightly darker
    ctx.beginPath();
    ctx.arc(0, 0, rNum, a - SLICE / 2, a + SLICE / 2);
    ctx.arc(0, 0, rPocket, a + SLICE / 2, a - SLICE / 2, true);
    ctx.closePath();
    ctx.fillStyle = 'rgba(0,0,0,0.28)';
    ctx.fill();

    ctx.save();
    ctx.rotate(a + Math.PI / 2);
    ctx.fillStyle = '#f7f1e1';
    ctx.font = `600 ${Math.max(7, R * 0.075)}px ${fontFamily}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(n), 0, -(rOut + rNum) / 2);
    ctx.restore();
  });

  // frets
  ctx.strokeStyle = '#c9a646';
  ctx.lineWidth = Math.max(0.6, R * 0.006);
  for (let i = 0; i < WHEEL_ORDER.length; i++) {
    const a = localAngle(i) - SLICE / 2;
    ctx.beginPath();
    ctx.moveTo(Math.cos(a) * rPocket, Math.sin(a) * rPocket);
    ctx.lineTo(Math.cos(a) * rOut, Math.sin(a) * rOut);
    ctx.stroke();
  }
  ring(ctx, rNum - 0.5, rNum + 0.5);
  ctx.fillStyle = '#c9a646';
  ctx.fill();

  // cone
  const cone = ctx.createRadialGradient(-R * 0.1, -R * 0.12, R * 0.05, 0, 0, rPocket);
  cone.addColorStop(0, '#8a5a2b');
  cone.addColorStop(0.5, '#5a3818');
  cone.addColorStop(1, '#2a180b');
  ctx.beginPath();
  ctx.arc(0, 0, rPocket, 0, TAU);
  ctx.fillStyle = cone;
  ctx.fill();
  ring(ctx, rPocket - 1, rPocket + 0.5);
  ctx.fillStyle = '#d4af37';
  ctx.fill();

  // turret
  const gold = ctx.createRadialGradient(-R * 0.03, -R * 0.03, 1, 0, 0, R * 0.12);
  gold.addColorStop(0, '#fff3c4');
  gold.addColorStop(0.5, '#d4af37');
  gold.addColorStop(1, '#7a5d12');
  ctx.fillStyle = gold;
  for (let i = 0; i < 4; i++) {
    ctx.save();
    ctx.rotate((i * TAU) / 4);
    ctx.beginPath();
    ctx.roundRect(-R * 0.018, -R * 0.3, R * 0.036, R * 0.3, R * 0.018);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(0, -R * 0.3, R * 0.03, 0, TAU);
    ctx.fill();
    ctx.restore();
  }
  ctx.beginPath();
  ctx.arc(0, 0, R * 0.08, 0, TAU);
  ctx.fill();
  return c;
}

export function drawFrame(
  ctx: CanvasRenderingContext2D,
  size: number,
  bowl: HTMLCanvasElement,
  head: HTMLCanvasElement,
  wheel: number,
  ball: { ballAngle: number; ballRadius: number } | null,
) {
  const R = size / 2;
  ctx.clearRect(0, 0, size, size);
  ctx.drawImage(bowl, 0, 0, size, size);
  ctx.save();
  ctx.translate(R, R);
  ctx.rotate(wheel);
  ctx.drawImage(head, -R, -R, size, size);
  ctx.restore();

  // marker at the top
  ctx.save();
  ctx.translate(R, R);
  ctx.fillStyle = '#f5d36b';
  ctx.beginPath();
  ctx.moveTo(0, -R * RADII.trackInner + R * 0.01);
  ctx.lineTo(-R * 0.035, -R * RADII.rimInner);
  ctx.lineTo(R * 0.035, -R * RADII.rimInner);
  ctx.closePath();
  ctx.shadowColor = 'rgba(0,0,0,0.5)';
  ctx.shadowBlur = 4;
  ctx.fill();
  ctx.restore();

  if (ball) {
    const x = R + Math.cos(ball.ballAngle) * R * ball.ballRadius;
    const y = R + Math.sin(ball.ballAngle) * R * ball.ballRadius;
    const br = Math.max(3, R * RADII.ball);
    const g = ctx.createRadialGradient(x - br * 0.35, y - br * 0.35, br * 0.1, x, y, br);
    g.addColorStop(0, '#ffffff');
    g.addColorStop(0.6, '#e4e4e4');
    g.addColorStop(1, '#9a9a9a');
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.6)';
    ctx.shadowBlur = br;
    ctx.shadowOffsetY = br * 0.3;
    ctx.beginPath();
    ctx.arc(x, y, br, 0, TAU);
    ctx.fillStyle = g;
    ctx.fill();
    ctx.restore();
  }
}
