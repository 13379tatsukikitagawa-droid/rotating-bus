import { describe, expect, it } from 'vitest';
import { CROWD, MOB, PLAIN, PLAYER } from '../src/config';
import { bodyGap } from '../src/sim/crowd';
import { Plain } from '../src/sim/plain';
import { benches, mySeat, plainObstacles, plainSeats, plainStanding } from '../src/sim/plainLayout';
import { distanceTo } from '../src/sim/walk';

const dt = 1 / 60;
interface Options {
  slow?: number; // 押すまでにためらう秒数
  yaw?: number; // 歩いている間、見ている向き
  still?: boolean; // 立ってから、歩かない
  each?: (g: Plain, t: number) => void;
}
/** 最後まで動かす。通路は前へ、広い所では降り口へ歩く。「すみません」は自動 */
function ride({ slow = 0.5, yaw, still, each }: Options = {}, limit = 160) {
  const g = new Plain();
  let t = 0;
  let idle = 0;
  while (!g.busGone && t < limit) {
    if (yaw !== undefined && g.phase === 'walk') g.look.yaw = yaw;
    idle = g.action() ? idle + dt : 0;
    if (idle > slow) {
      g.do();
      idle = 0;
    }
    let m = { x: 0, z: 0 };
    if (g.phase === 'walk' && !g.outside && !still) {
      const v = g.pos.z > 6.95 ? { x: 0, z: -1 } : { x: 0.25 - g.pos.x, z: (6.6 - g.pos.z) * 1.2 };
      const l = Math.max(0.3, Math.hypot(v.x, v.z));
      m = { x: v.x / l, z: v.z / l };
    }
    g.update(dt, m);
    t += dt;
    each?.(g, t);
  }
  return { g, t };
}
const stand = (p: { x: number; z: number; yaw: number }) => ({ ...p, seated: false });

describe('ふつうのバスの席', () => {
  it('回転バスと同じ40人（自分を入れて席24＋立つ人16）', () => {
    expect(plainSeats.length).toBe(24);
    expect(plainStanding.length).toBe(PLAIN.standing);
    expect(plainSeats.length + plainStanding.length).toBe(CROWD.total + CROWD.emptySeats.length);
  });
  it('席は前後に重ならず、真ん中に通路がある', () => {
    for (const side of [0, 1]) {
      const row = benches.filter((b) => (side ? b.x1 > 2 : b.x0 === 0)).sort((a, b) => a.z - b.z);
      row.slice(1).forEach((b, i) => expect(b.z - row[i].z).toBeGreaterThanOrEqual(PLAIN.pitch - 1e-9));
    }
    expect(2.3 - PLAIN.double * 2).toBeCloseTo(0.6);
  });
  it('立っている人は、始めから重なっていない', () => {
    plainStanding.forEach((p, i) => {
      for (const q of plainStanding.slice(i + 1)) expect(bodyGap(stand(p), stand(q))).toBeGreaterThan(0);
      for (const o of plainObstacles) expect(distanceTo(p, o)).toBeGreaterThan(CROWD.bodyRadius - 0.001);
    });
  });
});

describe('降りるまで', () => {
  it.each([0, 0.5, 1.5, 4])('%s秒ためらっても、かならず降りられて、バスが走り去る', (slow) => {
    const { g } = ride({ slow });
    expect(g.busGone).toBe(true);
    expect(g.sorry).toBeGreaterThanOrEqual(6);
    expect(g.time).toBeGreaterThan(8);
  });
  it('人どうしも、自分も、すり抜けない', () => {
    ride({
      each: (g, t) => {
        if (Math.round(t * 60) % 6) return;
        g.riders.forEach((p, i) => {
          for (const q of g.riders.slice(i + 1)) if (Math.abs(p.z - q.z) < 0.6) expect(bodyGap(stand(p), stand(q))).toBeGreaterThan(-0.005);
          if (g.phase === 'walk' && !g.outside) expect(Math.hypot(p.x - g.pos.x, p.z - g.pos.z)).toBeGreaterThan(0.2);
        });
      },
    });
  });
  it('立ち止まっている間は、「すみません」と言わない', () => {
    const { g } = ride({ still: true }, 60);
    expect([g.sorry, g.outside]).toEqual([0, false]);
  });
  it('前へ進むだけで「すみません」が出て、人がよける。ボタンはいらない', () => {
    const asked = new Set<number>();
    const { g } = ride({ each: (g) => g.riders.forEach((r) => r.aside && asked.add(r.id)) });
    expect(asked.size).toBeGreaterThanOrEqual(5);
    expect(g.sorry).toBeGreaterThanOrEqual(asked.size);
  });
  it('スマホの人は、2回目で気づく', () => {
    const { g } = ride();
    expect(g.riders[2].calls).toBeGreaterThanOrEqual(2);
  });
  it('乗客を消すと、「すみません」なしで降りられる', () => {
    const g = new Plain();
    g.peopleOn = false;
    for (let t = 0; t < 60 && !g.outside; t += dt) {
      if (g.action()) g.do();
      g.update(dt, g.phase !== 'walk' ? { x: 0, z: 0 } : g.pos.z > 6.6 ? { x: 0, z: -1 } : { x: -1, z: 0 });
      expect(g.phase).not.toBe('mob');
    }
    expect(g.outside).toBe(true);
    expect(g.sorry).toBe(0);
  });
});

describe('ICカード', () => {
  it('タッチするまで、ドアから出られない。タッチすると「ピッ」と1回鳴る', () => {
    const g = new Plain();
    g.peopleOn = false;
    let beeps = 0;
    const go = (sec: number, m: { x: number; z: number }) => {
      for (let t = 0; t < sec; t += dt) {
        g.update(dt, g.phase === 'walk' ? m : { x: 0, z: 0 });
        beeps += g.extra.splice(0).filter((c) => c === 'tap').length;
      }
    };
    while (g.action() !== 'rise') g.update(dt, { x: 0, z: 0 });
    g.do();
    for (let i = 0; i < 1200 && g.pos.z > 6.6; i++) go(dt, { x: 0, z: -1 });
    go(8, { x: -1, z: 0 });
    expect([g.outside, g.action(), beeps]).toEqual([false, 'tap', 0]);
    g.do();
    go(6, { x: -1, z: 0 });
    expect([g.outside, g.tap.paid, beeps]).toEqual([true, true, 1]);
  });
});

it('どこから、どちらを向いてタッチしても、視界が飛ばない', () => {
  for (const x of [0.2, 0.45, 0.7])
    for (const z of [6, 6.5, 6.9])
      for (let yaw = -3; yaw <= 3; yaw += 0.75) {
        const g = new Plain();
        g.peopleOn = false;
        g.phase = 'walk';
        Object.assign(g.pos, { x, z });
        g.look.yaw = yaw;
        expect(g.action()).toBe('tap');
        g.do();
        for (let i = 0; i < 300 && !(g.tap.paid && g.phase === 'walk'); i++) {
          const was = g.look.yaw;
          g.update(dt, { x: 0, z: 0 });
          expect(Math.abs(g.look.yaw - was)).toBeLessThan(0.09);
        }
        expect([g.phase, g.tap.paid]).toEqual(['walk', true]);
      }
});

describe('怒りと、最後のボコボコ', () => {
  it('「すみません」のたびに、いらいらが強くなる', () => {
    let last = 0;
    ride({
      each: (g) => {
        if (g.outside) return;
        expect(g.anger).toBeGreaterThanOrEqual(last);
        last = g.anger;
      },
    });
    expect(last).toBeGreaterThan(0.7);
  });
  it.each([0, 1.5])('ICカードをタッチしたあとに1回だけ起きて、ドアの外へ飛ばされる。時間には入らない（ためらい %s 秒）', (slow) => {
    const phases: string[] = [];
    const cues: string[] = [];
    let kept = 0;
    let was = { yaw: 0, eye: 0, x: 0, phase: '' };
    const { g } = ride({
      slow,
      each: (g) => {
        if (g.phase !== phases.at(-1)) phases.push(g.phase);
        if (g.phase === 'mob' && was.phase !== 'mob') {
          kept = g.time;
          expect(g.tap.paid).toBe(true);
        }
        // 視界や体が、とつぜん飛ばない
        if (['tap', 'mob', 'thrown', 'floor'].includes(was.phase)) {
          expect(Math.abs(g.look.yaw - was.yaw)).toBeLessThan(0.1);
          expect(Math.abs(g.eye - was.eye)).toBeLessThan(0.06);
          expect(Math.abs(g.pos.x - was.x)).toBeLessThan(0.08);
        }
        was = { yaw: g.look.yaw, eye: g.eye, x: g.pos.x, phase: g.phase };
        cues.push(...g.extra.splice(0));
      },
    });
    expect(phases).toEqual(['seated', 'rise', 'walk', 'tap', 'mob', 'thrown', 'floor', 'walk']);
    expect(cues.filter((c) => c === 'hit').length).toBe(MOB.blows - 1);
    expect(cues.filter((c) => c === 'bonk').length).toBe(1);
    expect(g.time - kept).toBeLessThan(0.02);
  });
  it('たたかれる速さは、1秒に3回より少ない（まぶしくならないように）', () => {
    expect(1 / MOB.gap).toBeLessThan(3);
  });
  it('歩いている間は、視界を勝手に動かさない', () => {
    let last = 0.3;
    ride({ yaw: 0.3, each: (g) => g.phase === 'walk' && !g.tap.paid && (last = g.look.yaw) });
    expect(last).toBe(0.3);
  });
});

it('降車ボタンを押し忘れても、ほかの人が押してくれる', () => {
  const g = new Plain();
  for (let t = 0; t < 40; t += dt) g.update(dt, { x: 0, z: 0 });
  expect(g.pressed).toBe(true);
  expect(g.drive.exitOpen).toBe(true);
  expect(g.eye).toBe(PLAYER.eyeSit);
});
it('最初からにすると、すべて元にもどる', () => {
  const { g } = ride();
  g.reset();
  expect([g.phase, g.sorry, g.time, g.anger, g.beaten, g.tap.paid, g.pos.x]).toEqual(['seated', 0, 0, 0, false, false, mySeat.x]);
  expect(g.riders.map((r) => [r.x, r.z])).toEqual(plainStanding.map((p) => [p.x, p.z]));
});
