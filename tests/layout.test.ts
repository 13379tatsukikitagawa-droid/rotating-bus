import { describe, expect, it } from 'vitest';
import { AISLE, BUS, DOORS, DRIVER, PLAYER, RING, STANDING, WHEELCHAIR } from '../src/config';
import { obstacles, partitions, placeOf, ringBodies } from '../src/sim/layout';
import { distanceTo, freeWidth, walk, type Point } from '../src/sim/walk';

/** 目的地へまっすぐ歩き続ける。着いたら場所を、着けなければ null を返す */
function walkTo(from: Point, to: Point, seconds = 20): Point | null {
  let p = from;
  for (let t = 0; t < seconds; t += 1 / 60) {
    const dx = to.x - p.x;
    const dz = to.z - p.z;
    const d = Math.hypot(dx, dz);
    if (d < 0.03) return p;
    const step = Math.min(d, PLAYER.walkSpeed / 60);
    p = walk(p, (dx / d) * step, (dz / d) * step, PLAYER.radius, obstacles);
  }
  return null;
}

describe('バスの寸法', () => {
  it('前から後ろまで、すき間も重なりもなく並ぶ', () => {
    expect(RING.frontZ).toBeCloseTo(DRIVER.zEnd);
    expect(RING.frontZ + RING.length).toBeCloseTo(STANDING.zStart);
    expect(STANDING.zEnd).toBeCloseTo(RING.rearZ);
    expect(RING.rearZ + RING.length).toBeCloseTo(BUS.zEnd);
  });
  it('通路と座席の幅をたすと、車内の幅になる', () => {
    expect(AISLE.xEnd - AISLE.xStart + RING.width).toBeCloseTo(BUS.width);
    expect(AISLE.xEnd - AISLE.xStart).toBeGreaterThanOrEqual(0.8);
  });
  it('ドアはどちらも幅1.0以上で、立つ場所の前にある', () => {
    for (const d of [DOORS.board, DOORS.exit]) {
      expect(d.zEnd - d.zStart).toBeGreaterThanOrEqual(1 - 1e-9);
      expect(d.zStart).toBeGreaterThanOrEqual(STANDING.zStart);
      expect(d.zEnd).toBeLessThanOrEqual(STANDING.zEnd);
    }
  });
  it('車いすの場所が、立つ場所に入る', () => {
    expect(WHEELCHAIR.width).toBeLessThanOrEqual(STANDING.xEnd - STANDING.xStart);
    expect(WHEELCHAIR.length).toBeLessThanOrEqual(STANDING.zEnd - STANDING.zStart - 0.06);
  });
  it('回る座席の足元が、壁・仕切り・通路に当たらない', () => {
    for (const r of ringBodies) {
      expect(r.x + r.r).toBeLessThan(BUS.width);
      expect(r.x - r.r).toBeGreaterThanOrEqual(AISLE.xEnd);
      expect(r.z1 + r.r).toBeLessThan(BUS.zEnd);
      for (const p of partitions) {
        const overlap = r.z0 - r.r < p.z1 && r.z1 + r.r > p.z0;
        expect(overlap).toBe(false);
      }
    }
  });
});

describe('歩く', () => {
  it('いちばん後ろから、降り口を通って外へ出られる', () => {
    const exitZ = (DOORS.exit.zStart + DOORS.exit.zEnd) / 2;
    const a = walkTo(PLAYER.start, { x: 0.4, z: exitZ });
    expect(a).not.toBeNull();
    const b = walkTo(a!, { x: -1, z: exitZ });
    expect(b).not.toBeNull();
    expect(placeOf(b!)).toBe('outside');
  });
  it('外から乗り口を通って、立つ場所へ入れる', () => {
    const p = walkTo({ x: -1, z: 5.45 }, { x: 1.5, z: 5.45 });
    expect(p && placeOf(p)).toBe('standing');
  });
  it('通路のいちばん前まで行ける', () => {
    expect(walkTo({ x: 0.4, z: 9.7 }, { x: 0.4, z: 0.5 })).not.toBeNull();
  });
  it('ドア以外の壁と座席は、通りぬけられない', () => {
    expect(walkTo({ x: 0.4, z: 9 }, { x: -1, z: 9 })).toBeNull();
    expect(walkTo({ x: 0.4, z: 8.6 }, { x: 2, z: 8.6 })).toBeNull();
    expect(walkTo({ x: 1.5, z: 6 }, { x: 1.5, z: 8.6 })).toBeNull();
  });
  it('でたらめに歩いても、大きく動いても、めりこまない', () => {
    let seed = 7;
    const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    let p: Point = PLAYER.start;
    for (let i = 0; i < 20000; i++) {
      const a = rand() * Math.PI * 2;
      const d = rand() * (i % 50 === 0 ? 3 : 0.1);
      p = walk(p, Math.cos(a) * d, Math.sin(a) * d, PLAYER.radius, obstacles);
      const gap = Math.min(...obstacles.map((o) => distanceTo(p, o)));
      expect(gap).toBeGreaterThan(PLAYER.radius - 2e-3);
    }
  });
  it('通路の広さを正しく測る', () => {
    expect(freeWidth({ x: 0.4, z: 8.6 }, obstacles)).toBeCloseTo(0.8 + RING.clearance, 2);
    expect(freeWidth({ x: 0.4, z: STANDING.zStart + 0.01 }, obstacles)).toBeCloseTo(0.8, 2);
  });
});
