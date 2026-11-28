import { describe, expect, it } from 'vitest';
import { WHEEL_ORDER } from '../../shared/engine';
import { RADII, frameAt, localAngle, planSpin, pocketIndex } from '../../src/lib/wheel';

const TAU = Math.PI * 2;
const norm = (a: number) => ((a % TAU) + TAU) % TAU;

describe('wheel spin plan', () => {
  it('lands every number under the top marker with the ball in its pocket', () => {
    let current = 1.234;
    for (const n of WHEEL_ORDER) {
      const plan = planSpin(current, n, 0, 7000);
      const end = frameAt(plan, 7000);
      expect(end.done).toBe(true);
      const pocketWorld = norm(end.wheel + localAngle(pocketIndex(n)));
      expect(Math.abs(pocketWorld - norm(-Math.PI / 2))).toBeLessThan(1e-9);
      expect(Math.abs(norm(end.ballAngle) - pocketWorld)).toBeLessThan(1e-9);
      expect(end.ballRadius).toBe(RADII.ballPocket);
      // no visible jump at the start and the wheel always turns forward
      expect(frameAt(plan, 0).wheel).toBeCloseTo(current, 9);
      expect(plan.to - plan.from).toBeGreaterThan(3 * TAU - 1e-9);
      current = end.wheel;
    }
  });

  it('late joiners see the same final position', () => {
    const a = planSpin(0, 17, 1000, 8000);
    const b = planSpin(2.5, 17, 1000, 8000);
    expect(norm(frameAt(a, 8000).wheel)).toBeCloseTo(norm(frameAt(b, 8000).wheel), 9);
  });
});
