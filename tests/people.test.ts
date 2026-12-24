import { describe, expect, it } from 'vitest';
import { CROWD, PEOPLE, RINGS } from '../src/config';
import { personBody, solve } from '../src/sim/bodies';
import { bodyGap, crowdObstacles, shoulders } from '../src/sim/crowd';
import { busObstacles } from '../src/sim/layout';
import { Drive } from '../src/sim/drive';
import { People, type Person, type PlayerInfo, type RingMove } from '../src/sim/people';
import { bestStop, canAlight, isAtAisle, turnProgress, turnTime } from '../src/sim/seats';
import { distanceTo, walk } from '../src/sim/walk';

const nobody: PlayerInfo = { x: 0.3, z: 9.7, onFoot: false, seat: null, pressed: false, placed: false, toWindow: false, hold: null, rode: false };
const asPlaced = (p: Person) => ({ ...p, seated: false });

/** 始まりの停留所から、次の停留所を出て、しばらく走るまで */
function run(me: PlayerInfo, max = 300) {
  const drive = new Drive();
  const people = new People();
  const rings: RingMove[] = RINGS.map(() => ({ offset: 0, move: null }));
  const r = { people, rings, minGap: 9, wall: 9, jump: 0, order: [] as string[], movedWhileStanding: 0, waitForOff: true, me: 9, simultaneous: 0, noSeat: 0, drive, doorHit: false, stopTime: 0, wrongTime: 0 };
  let none = 0;
  while (people.time < max && !(drive.stop === 1 && drive.state === 'moving' && drive.timeLeft < 34)) {
    drive.update(1 / 60, people.boarded(drive), false);
    if (drive.stop === 1 && drive.state === 'open') r.stopTime += 1 / 60;
    const was = people.list.map((p) => ({ x: p.x, z: p.z }));
    for (const s of rings)
      if (s.move) {
        s.move.t += 1 / 60;
        s.offset = s.move.from + turnProgress(s.move.distance, s.move.t);
        if (s.move.t >= turnTime(s.move.distance)) s.move = null;
      }
    people.update(1 / 60, rings, me, drive);
    const near = people.list.filter((p) => p.state !== 'gone' && p.x > -0.35 && p.x < 0.08);
    if (drive.door < 0.98 && near.length) r.doorHit = true;
    if (!drive.exitOpen && people.list.some((p) => ['rise', 'take'].includes(p.state))) r.wrongTime++;
    if (me.onFoot && people.makeWay) {
      const k = PEOPLE.nudgeSpeed / 60;
      const solid = [...busObstacles, ...crowdObstacles(people.list.filter((p) => !['sit', 'gone'].includes(p.state)).map(asPlaced), 0.01)];
      Object.assign(me, walk(me, people.makeWay.x * k, people.makeWay.z * k, 0.2, solid));
    }
    const up = people.list.filter((p) => !['sit', 'rise', 'lower', 'gone'].includes(p.state) && Math.abs(p.z - 5) < 14);
    up.forEach((p, i) => {
      for (const q of up.slice(i + 1)) if (Math.abs(p.x - q.x) + Math.abs(p.z - q.z) < 0.8) {
        const g = bodyGap(asPlaced(p), asPlaced(q));
        r.minGap = Math.min(r.minGap, g);
      }
      for (const s of shoulders(asPlaced(p))) for (const o of busObstacles) r.wall = Math.min(r.wall, distanceTo(s, o) - CROWD.bodyRadius);
      if (me.onFoot) for (const s of shoulders(asPlaced(p))) r.me = Math.min(r.me, Math.hypot(s.x - me.x, s.z - me.z) - CROWD.bodyRadius - 0.2);
    });
    if (drive.state !== 'moving') people.list.forEach((p, i) => (r.jump = Math.max(r.jump, Math.hypot(p.x - was[i].x, p.z - was[i].z))));
    rings.forEach((s, ring) => s.move && people.locked(ring) && r.movedWhileStanding++);
    const ready = people.reserved.some((n) => {
      const ring = Math.floor(n / 10);
      return !rings[ring].move && !people.locked(ring) && isAtAisle(ring, n % 10, rings[ring].offset);
    });
    none = ready ? 0 : none + 1 / 60;
    r.noSeat = Math.max(r.noSeat, none);
    r.simultaneous = Math.max(r.simultaneous, people.list.filter((p) => p.state === 'rise').length);
    const boarding = people.list.filter((p) => p.goal === 'boardTap' && p.state === 'walk' && p.x < 0 && p.x > -0.4);
    if (boarding.length && people.leaving().some((p) => p.z > 4.6 && p.z < 7.2)) r.waitForOff = false;
  }
  return r;
}

describe('体の重なりを直す計算', () => {
  it('重なった2人が、はなれる', () => {
    const a = personBody({ x: 1.5, z: 6, yaw: 0.3 }, 1);
    const b = personBody({ x: 1.55, z: 6.05, yaw: 1.2 }, 1);
    solve([a, b], [], 40);
    expect(bodyGap({ ...a, seated: false }, { ...b, seated: false })).toBeGreaterThan(-0.001);
  });
  it('動かない人は、動かない', () => {
    const a = personBody({ x: 1.5, z: 6, yaw: 0 }, 0);
    const b = personBody({ x: 1.52, z: 6.1, yaw: 0 }, 1);
    solve([a, b], [], 40);
    expect([a.x, a.z, a.yaw]).toEqual([1.5, 6, 0]);
  });
});

describe('いっしょに降りる', () => {
  it('いちばん多くの人が降りられる所で止まる', () => {
    for (const ring of [0, 1])
      for (let k = 0; k < 20; k++) {
        const riders = [k % 10, (k * 3 + 1) % 10, (k * 7 + 4) % 10].map((seat) => ({ seat, bagZ: null }));
        const d = bestStop(ring, k * 0.31, riders)!;
        const count = (x: number) => riders.filter((r) => canAlight(ring, r, k * 0.31 + x)).length;
        for (let x = 0; x < 4.8; x += 0.06) expect(count(x)).toBeLessThanOrEqual(count(d));
      }
  });
});

describe('停留所での動き', () => {
  const r = run(nobody);
  const { list, log } = r.people;
  it('全員が乗り降りして、次へ発車できる', () => {
    expect([r.drive.stop, r.drive.state]).toEqual([1, 'moving']);
    expect(log.filter((l) => l.what === 'off').length).toBe(PEOPLE.offSeats.length + PEOPLE.offStanding);
    expect(log.filter((l) => l.what === 'on').length).toBe(PEOPLE.boarding + Math.min(PEOPLE.boarding, PEOPLE.offStanding));
    expect(r.stopTime).toBeLessThan(60);
  });
  it('ドアが動くとき、ドアの所に人がいない', () => expect(r.doorHit).toBe(false));
  it('降りる人は、止まってドアが開くまで立ち上がらない', () => expect(r.wrongTime).toBe(0));
  it('人どうしが通り抜けない', () => expect(r.minGap).toBeGreaterThan(-0.005));
  it('壁や席を通り抜けない', () => expect(r.wall).toBeGreaterThan(-0.01));
  it('とつぜん飛ばない', () => expect(r.jump).toBeLessThan(0.05));
  it('乗る人は、降りる人を待つ', () => expect(r.waitForOff).toBe(true));
  it('立ち上がる人・すわる人がいる間は、席が回らない', () => expect(r.movedWhileStanding).toBe(0));
  it('2人以上が、同時に立ち上がれる', () => expect(r.simultaneous).toBeGreaterThan(1));
  it('先にゆずる人が、先にすわる', () => {
    const sat = log.filter((l) => l.what === 'sit').map((l) => list[l.id].priority);
    expect(sat.length).toBeGreaterThanOrEqual(PEOPLE.priority);
    expect(sat.slice(0, PEOPLE.priority)).toEqual(Array(PEOPLE.priority).fill(true));
  });
  it('同じ席や同じ荷物の場所を、2人で使わない', () => {
    const seats = list.filter((p) => p.state === 'sit').map((p) => p.ring * 10 + p.seat);
    expect(new Set(seats).size).toBe(seats.length);
    const slots = list.filter((p) => p.slot !== null).map((p) => p.slot);
    expect(new Set(slots).size).toBe(slots.length);
  });
  it('自分のための席は、最後まで空いている', () => {
    expect(r.people.reserved.length).toBe(CROWD.emptySeats.length);
    for (const n of r.people.reserved) expect(r.people.taken(Math.floor(n / 10), n % 10)).toBe(false);
  });
  it('自分は、どんなときも10秒以上待たずにすわれる', () => expect(r.noSeat).toBeLessThan(10));
});

describe('自分が通路に立っているとき', () => {
  it.each([[0.4, 9.7], [0.4, 7.6], [0.4, 6.3], [0.4, 5.3], [0.6, 3.2], [0.32, 5.72], [0.6, 6.2]])('通路のまん中 (%f, %f) にいても、少し横へ寄るだけで全員が通れる', (x, z) => {
    const r = run({ ...nobody, x, z, onFoot: true });
    expect([r.drive.stop, r.drive.state]).toEqual([1, 'moving']);
    expect(r.me).toBeGreaterThan(-0.025); // 向きを変えるとき、肩が少しふれるくらいまで
    expect(r.minGap).toBeGreaterThan(-0.008);
  });
});

describe('何度も停車する', () => {
  it('4つの停留所を回っても、乗り降りが続き、席や荷物が重ならない', () => {
    const people = new People();
    const drive = new Drive();
    const rings: RingMove[] = RINGS.map(() => ({ offset: 0, move: null }));
    while (drive.stop < 4 && people.time < 600) {
      drive.update(1 / 60, people.boarded(drive), false);
      for (const s of rings)
        if (s.move) {
          s.move.t += 1 / 60;
          s.offset = s.move.from + turnProgress(s.move.distance, s.move.t);
          if (s.move.t >= turnTime(s.move.distance)) s.move = null;
        }
      people.update(1 / 60, rings, nobody, drive);
    }
    expect(drive.stop).toBe(4);
    const seats = people.list.filter((p) => p.ring >= 0).map((p) => p.ring * 10 + p.seat);
    expect(new Set(seats).size).toBe(seats.length);
    const slots = people.list.filter((p) => p.slot !== null).map((p) => p.slot);
    expect(new Set(slots).size).toBe(slots.length);
  }, 30000);
});
