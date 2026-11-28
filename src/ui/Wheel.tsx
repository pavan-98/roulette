import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { useGame } from '../state/context';
import { prefersReducedMotion, sfx } from '../lib/sound';
import { SLICE, drawFrame, frameAt, planSpin, renderBowl, renderHead, restAngleFor, restingBall, type SpinPlan } from '../lib/wheel';

/**
 * Canvas wheel. Spins are driven by the room's spin info and the server clock,
 * so every screen — including late joiners — shows the ball landing together.
 */
export function Wheel({ label }: { label?: string }) {
  const { client, room } = useGame();
  const wrap = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState(0);
  const [fontsReady, setFontsReady] = useState(false);
  const lastNumber = room.history[0]?.number ?? null;

  const angle = useRef(lastNumber == null ? 0 : restAngleFor(lastNumber));
  const resting = useRef<number | null>(lastNumber);
  const plan = useRef<SpinPlan | null>(null);
  const raf = useRef(0);

  useEffect(() => {
    document.fonts?.ready.then(() => setFontsReady(true));
  }, []);

  useLayoutEffect(() => {
    const el = wrap.current!;
    const ro = new ResizeObserver(() => {
      const r = el.getBoundingClientRect();
      setSize(Math.floor(Math.min(r.width, r.height)));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const dpr = Math.min(3, window.devicePixelRatio || 1);
  // Render the wheel art in size steps and scale it, so growing/shrinking the wheel stays cheap.
  const artSize = size < 20 ? 0 : Math.ceil(size / 120) * 120;
  const layers = useMemo(() => {
    if (!artSize) return null;
    return { bowl: renderBowl(artSize, dpr), head: renderHead(artSize, dpr, 'Outfit, system-ui, sans-serif') };
  }, [artSize, dpr, fontsReady]);

  // The animation loop outlives renders, so it reads the latest canvas size and art through a ref.
  const live = useRef({ size, layers });
  live.current = { size, layers };

  const draw = (now: number) => {
    const c = canvas.current;
    const { size, layers } = live.current;
    if (!c || !layers) return false;
    const ctx = c.getContext('2d')!;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const p = plan.current;
    if (p) {
      if (prefersReducedMotion() && now < p.endsAt) {
        drawFrame(ctx, size, layers.bowl, layers.head, p.from, null);
        return true;
      }
      const f = frameAt(p, now);
      drawFrame(ctx, size, layers.bowl, layers.head, f.wheel, f);
      if (f.done) {
        angle.current = p.to;
        resting.current = p.number;
        plan.current = null;
        return false;
      }
      return true;
    }
    const ball = resting.current == null ? null : restingBall(resting.current, angle.current);
    drawFrame(ctx, size, layers.bowl, layers.head, angle.current, ball);
    return false;
  };

  // Start a new animation whenever the room starts a spin.
  const spin = room.round.phase === 'spinning' ? room.round.spin : null;
  useEffect(() => {
    if (!spin) return;
    if (plan.current?.startedAt === spin.startedAt) return;
    plan.current = planSpin(angle.current, spin.number, spin.startedAt, spin.endsAt);
    resting.current = null;
    let lastPocket = Math.floor(angle.current / SLICE);
    const loop = () => {
      const now = client.serverNow();
      const active = draw(now);
      if (plan.current && !prefersReducedMotion()) {
        const pocket = Math.floor(frameAt(plan.current, now).wheel / SLICE);
        if (pocket !== lastPocket) {
          lastPocket = pocket;
          sfx.tick();
        }
      }
      if (active) raf.current = requestAnimationFrame(loop);
    };
    cancelAnimationFrame(raf.current);
    raf.current = requestAnimationFrame(loop);
  }, [spin?.startedAt, !!layers]);

  // If we join after a spin finished, snap to the last result.
  useEffect(() => {
    if (!plan.current && lastNumber != null && resting.current !== lastNumber) {
      angle.current = restAngleFor(lastNumber);
      resting.current = lastNumber;
    }
    if (!plan.current) draw(client.serverNow());
  }, [lastNumber, layers, size]);

  useEffect(() => () => cancelAnimationFrame(raf.current), []);

  return (
    <div class="wheel-wrap" ref={wrap}>
      <canvas
        ref={canvas}
        width={Math.round(size * dpr)}
        height={Math.round(size * dpr)}
        style={{ width: `${size}px`, height: `${size}px` }}
        role="img"
        aria-label={label ?? (lastNumber == null ? 'Roulette wheel' : `Roulette wheel, last result ${lastNumber}`)}
      />
    </div>
  );
}
