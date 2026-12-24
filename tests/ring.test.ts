import { describe, expect, it } from 'vitest';
import { BENCH, CROWD, RING, RINGS } from '../src/config';
import { bodyGap, type Placed } from '../src/sim/crowd';
import { luggageSlots } from '../src/sim/luggage';
import { lapLength, ringCenterZ, seatPose, straightLength } from '../src/sim/ring';
import { distanceToBag, distanceToWindow, isAtAisle, seatPlace, seatRail, turnProgress, turnTime } from '../src/sim/seats';

const sitting = (ring: number, offset: number): Placed[] =>
  Array.from({ length: RINGS[ring].seats }, (_, i) => ({ ...seatPlace(ring, i, offset), seated: true }));

/** 輪の中心線からの距離 */
const reach = (ring: number, x: number, z: number) =>
  Math.hypot(x - RING.centerX, Math.max(0, Math.abs(z - ringCenterZ(RINGS[ring].zStart)) - straightLength / 2));

describe.each([0, 1])('輪 %i の動き', (ring) => {
  const { rail, seats } = RINGS[ring];
  const lap = lapLength(rail);

  it('1周すると、同じ場所に戻る', () => {
    const a = seatPlace(ring, 0, 0.3);
    const b = seatPlace(ring, 0, 0.3 + lap);
    expect(b.x).toBeCloseTo(a.x);
    expect(b.z).toBeCloseTo(a.z);
  });
  it('とぎれずに、なめらかに進む', () => {
    let prev = seatPose(0, 0, rail);
    for (let s = 0.002; s <= lap; s += 0.002) {
      const p = seatPose(s, 0, rail);
      expect(Math.hypot(p.z - prev.z, p.nx - prev.nx, p.nz - prev.nz)).toBeLessThan(0.02);
      prev = p;
    }
  });
  it('上から見て反時計回り：通路側は後ろへ、窓側は前へ進む', () => {
    expect(seatPose(0.3, 0, rail).z).toBeGreaterThan(seatPose(0.2, 0, rail).z);
    expect(seatPose(0.2, 0, rail).nx).toBe(-1);
    expect(seatPose(lap / 2 + 0.3, 0, rail).z).toBeLessThan(seatPose(lap / 2 + 0.2, 0, rail).z);
  });
  it('回っている間ずっと、すわった人どうしがぶつからない', () => {
    for (let k = 0; k < 100; k++) {
      const people = sitting(ring, (lap * k) / 100);
      people.forEach((p, i) => {
        for (const q of people.slice(i + 1)) expect(bodyGap(p, q)).toBeGreaterThan(0);
      });
    }
  });
  it('回っている間ずっと、ひざが壁・仕切り・通路に出ない', () => {
    const limit = RING.width / 2;
    const narrow = ring === 0 ? 0.077 : 0.095; // 2人がけでは、ひざをそろえる
    for (let k = 0; k < 100; k++)
      for (const p of sitting(ring, (lap * k) / 100))
        for (const side of [-1, 1]) {
          const f = 0.335; // 腰からひざのまん中まで
          const x = p.x + Math.sin(p.yaw) * f + Math.cos(p.yaw) * side * narrow;
          const z = p.z + Math.cos(p.yaw) * f - Math.sin(p.yaw) * side * narrow;
          expect(reach(ring, x, z) + 0.055).toBeLessThanOrEqual(limit);
        }
  });
  it('どの席からでも、自分の荷物の前まで運ばれて降りられる', () => {
    const slots = luggageSlots(ring);
    for (let i = 0; i < seats; i++)
      for (const slot of slots)
        for (const offset of [0, 1.1, 3.7]) {
          const d = distanceToBag(ring, i, offset, slot.z);
          expect(d).toBeGreaterThanOrEqual(0);
          expect(d).toBeLessThan(lap);
          expect(isAtAisle(ring, i, offset + d)).toBe(true);
          // 荷物は、手のとどく0.5メートル以内
          expect(Math.abs(seatPlace(ring, i, offset + d).z - slot.z)).toBeLessThan(0.67);
        }
  });
  it('窓側へ行くと、窓を向く', () => {
    for (let i = 0; i < seats; i++) {
      const p = seatPlace(ring, i, distanceToWindow(ring, i, 0));
      expect(p.x).toBeGreaterThan(RING.centerX);
      expect(Math.sin(p.yaw)).toBeGreaterThan(0.99);
    }
  });
  it('空いている席は、はじめに通路側にある', () => {
    const empty = CROWD.emptySeats.filter((n) => Math.floor(n / 10) === ring);
    expect(empty.length).toBe(1);
    expect(isAtAisle(ring, empty[0] % 10, 0)).toBe(true);
  });
  it('席の位置は、レールの上にある', () => {
    expect(seatRail(ring, 0, 0)).toBeGreaterThanOrEqual(0);
    expect(seatRail(ring, seats - 1, 0)).toBeLessThan(lap);
  });
});

describe('回る速さ', () => {
  it('決めた長さで、ぴったり止まる', () => {
    for (const d of [0.05, 0.3, 1, 4.9]) {
      expect(turnProgress(d, turnTime(d))).toBeCloseTo(d);
      expect(turnProgress(d, turnTime(d) / 2)).toBeCloseTo(d / 2);
    }
  });
  it('決めた速さをこえず、急に動いたり止まったりしない', () => {
    for (const d of [0.05, 0.3, 1, 4.9]) {
      const dt = 0.01;
      let lastSpeed = 0;
      for (let t = dt; t <= turnTime(d) + dt; t += dt) {
        const v = (turnProgress(d, t) - turnProgress(d, t - dt)) / dt;
        expect(v).toBeLessThan(RING.speed * 1.001);
        expect(v).toBeGreaterThanOrEqual(-1e-9);
        expect(Math.abs(v - lastSpeed) / dt).toBeLessThan(0.25);
        lastSpeed = v;
      }
    }
  });
  it('1周にかかる時間は30秒より短い', () => {
    for (const r of RINGS) expect(turnTime(lapLength(r.rail))).toBeLessThan(30);
  });
  it('2人がけの席の数と人数が合っている', () => {
    expect(BENCH.count * 2).toBe(RINGS[0].seats);
  });
});
