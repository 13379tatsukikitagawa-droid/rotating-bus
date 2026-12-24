import { describe, expect, it } from 'vitest';
import { AISLE, CROWD, DOORS, LUGGAGE, PLAYER, RINGS } from '../src/config';
import { bodyGap, crowdObstacles, placeCrowd, wallGap } from '../src/sim/crowd';
import { luggageSlots } from '../src/sim/luggage';
import { obstacles } from '../src/sim/layout';
import { walk, type Point } from '../src/sim/walk';

const people = placeCrowd();
const standing = people.filter((p) => !p.seated);

describe('乗客の置き方', () => {
  it('自分を入れて、決めた人数になる', () => {
    expect(people.length + 1).toBe(CROWD.total);
    expect(people.filter((p) => p.seated).length).toBe(20 - CROWD.emptySeats.length);
  });
  it('立っている人どうしが重ならない', () => {
    standing.forEach((p, i) => {
      for (const q of standing.slice(i + 1)) expect(bodyGap(p, q)).toBeGreaterThanOrEqual(0);
    });
  });
  it('壁・仕切り・運賃の機械に重ならず、通路にもはみ出さない', () => {
    for (const p of standing) {
      expect(wallGap(p)).toBeGreaterThanOrEqual(-1e-3);
      expect(p.x).toBeGreaterThan(AISLE.xEnd);
    }
  });
  it('何度作っても、同じ置き方になる', () => {
    expect(placeCrowd()).toEqual(people);
  });
  it('満員でも、通路を歩いて降り口から出られる', () => {
    const all = [...obstacles, ...crowdObstacles(people)];
    let p: Point = { x: PLAYER.start.x, z: PLAYER.start.z };
    const exitZ = (DOORS.exit.zStart + DOORS.exit.zEnd) / 2;
    while (p.z > exitZ) {
      const next = walk(p, 0, -0.018, PLAYER.radius, all);
      expect(next.z).toBeLessThan(p.z);
      p = next;
    }
    for (let i = 0; i < 100; i++) p = walk(p, -0.018, 0, PLAYER.radius, all);
    expect(p.x).toBeLessThan(-1);
  });
});

describe('荷物おき場', () => {
  it('荷物は1人に1つ入り、背もたれに当たらない', () => {
    RINGS.forEach((r, ring) => {
      const slots = luggageSlots(ring);
      expect(slots.length).toBe(r.seats);
      for (const s of slots) expect(s.halfWidth * 2).toBeGreaterThan(0.23);
    });
    expect(LUGGAGE.bag.depth).toBeLessThan(LUGGAGE.pitch);
  });
});
