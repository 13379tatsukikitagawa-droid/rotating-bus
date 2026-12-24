import { describe, expect, it } from 'vitest';
import { RING } from '../src/config';
import { railLength, seatPitch, seatPose } from '../src/sim/ring';

describe('回る座席の形', () => {
  it('1周すると、同じ場所に戻る', () => {
    const a = seatPose(0.3, 0);
    const b = seatPose(0.3 + railLength, 0);
    expect(b.z).toBeCloseTo(a.z);
    expect(b.nx).toBeCloseTo(a.nx);
  });
  it('とぎれずに、なめらかに進む', () => {
    let prev = seatPose(0, 0);
    for (let s = 0.001; s <= railLength; s += 0.001) {
      const p = seatPose(s, 0);
      expect(Math.hypot(p.z - prev.z, p.nx - prev.nx, p.nz - prev.nz)).toBeLessThan(0.01);
      expect(Math.hypot(p.nx, p.nz)).toBeCloseTo(1);
      prev = p;
    }
  });
  it('上から見て反時計回り：通路側は後ろへ、窓側は前へ進む', () => {
    const a = seatPose(0.2, 0);
    expect(a.nx).toBe(-1);
    expect(seatPose(0.3, 0).z).toBeGreaterThan(a.z);
    const w = seatPose(railLength / 2 + 0.2, 0);
    expect(w.nx).toBe(1);
    expect(seatPose(railLength / 2 + 0.3, 0).z).toBeLessThan(w.z);
  });
  it('8席が同じ間かくで並ぶ', () => {
    expect(seatPitch * RING.seats).toBeCloseTo(railLength);
    expect(seatPitch).toBeGreaterThan(0.45);
  });
});
