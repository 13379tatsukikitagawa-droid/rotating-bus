import { describe, expect, it } from 'vitest';
import { CROWD, PLAIN, PLAYER } from '../src/config';
import { bodyGap } from '../src/sim/crowd';
import { Plain } from '../src/sim/plain';
import { benches, mySeat, plainObstacles, plainSeats, plainStanding } from '../src/sim/plainLayout';
import { distanceTo } from '../src/sim/walk';

const dt = 1 / 60;
interface Options {
  slow?: number; // 押すまでにためらう秒数
  yaw?: number; // 見ている向き
  silent?: boolean; // 「すみません」と言わない
  each?: (g: Plain, t: number) => void;
}
/** 最後まで動かす。通路は前へ、広い所では降り口へ歩く */
function ride({ slow = 0.5, yaw, silent, each }: Options = {}, limit = 160) {
  const g = new Plain();
  let t = 0;
  let idle = 0;
  while (!g.busGone && t < limit) {
    if (yaw !== undefined) g.look.yaw = yaw;
    const a = g.action();
    idle = a ? idle + dt : 0;
    if (a && idle > slow && !(silent && a === 'sorry')) {
      g.do();
      idle = 0;
    }
    let m = { x: 0, z: 0 };
    if (g.phase === 'walk' && !g.outside) {
      const v = g.pos.z > 7 ? { x: 0, z: -1 } : { x: -0.92, z: (6.55 - g.pos.z) * 2 };
      const l = Math.max(1, Math.hypot(v.x, v.z));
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
    expect(g.time).toBeGreaterThan(10);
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
  it('「すみません」と言わないと、通れない', () => {
    const { g } = ride({ silent: true }, 60);
    expect(g.outside).toBe(false);
    expect(g.pos.z).toBeGreaterThan(8);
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
    }
    expect(g.outside).toBe(true);
    expect(g.sorry).toBe(0);
  });
});

describe('怒りと「ポカッ」', () => {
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
  it.each([undefined, 0, 0.7, 1.4])('どこを見ていても1回だけ起きて、時間には入らない（向き %s）', (yaw) => {
    let punches = 0;
    let was = '';
    let kept = 0;
    let bonk = 0;
    const { g } = ride({
      yaw,
      each: (g) => {
        if (g.phase === 'punch' && was !== 'punch') {
          punches++;
          kept = g.time;
        }
        if (g.phase === 'punch') expect(g.time - kept).toBeLessThan(0.02);
        bonk += g.extra.splice(0).filter((c) => c === 'bonk').length;
        was = g.phase;
      },
    });
    expect([punches, bonk]).toEqual([1, 1]);
    expect(g.outside).toBe(true);
  });
  it('視界を勝手に動かさない', () => {
    const { g } = ride({ yaw: 0.3 });
    expect(g.look.yaw).toBe(0.3);
    expect(g.look.pitch).toBeCloseTo(-0.05);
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
  expect([g.phase, g.sorry, g.time, g.anger, g.punched, g.pos.x]).toEqual(['seated', 0, 0, 0, false, mySeat.x]);
  expect(g.riders.map((r) => [r.x, r.z])).toEqual(plainStanding.map((p) => [p.x, p.z]));
});
