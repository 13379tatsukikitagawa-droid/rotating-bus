import { describe, expect, it } from 'vitest';
import { DOORS, PLAYER, RING, RINGS } from '../src/config';
import { Game, type Action } from '../src/sim/game';
import { obstacles, placeOf } from '../src/sim/layout';
import { People } from '../src/sim/people';
import { seatPlace } from '../src/sim/seats';
import { distanceTo } from '../src/sim/walk';

const dt = 1 / 60;

function wait(g: Game, done: () => boolean, max = 60) {
  let t = 0;
  while (!done()) {
    const before = { ...g.pos, yaw: g.look.yaw, eye: g.eye };
    g.update(dt, { x: 0, z: 0 });
    // 視界や体が、とつぜん飛ばない
    expect(Math.hypot(g.pos.x - before.x, g.pos.z - before.z)).toBeLessThan(0.06);
    expect(Math.abs(g.look.yaw - before.yaw)).toBeLessThan(0.095);
    expect(Math.abs(g.eye - before.eye)).toBeLessThan(0.03);
    if ((t += dt) > max) throw new Error(`終わらない：${g.phase} ${g.action()}`);
  }
  return t;
}
function walkUntil(g: Game, x: number, z: number, done: () => boolean) {
  for (let i = 0; i < 60 * 30 && !done(); i++) g.update(dt, { x, z });
  expect(done()).toBe(true);
}
function act(g: Game, a: Action) {
  expect(g.action()).toBe(a);
  g.do();
}

/** 発車して pressAfter 秒たってから、降車ボタンを押す */
function ride(ring: number, pressAfter: number) {
  const g = new Game();
  const near = RINGS[ring].zStart + RING.length / 2 + 0.2;
  walkUntil(g, 0, -1, () => g.action() === 'putBag' && g.pos.z < near);
  act(g, 'putBag');
  wait(g, () => g.phase === 'walk');
  act(g, 'sit');
  wait(g, () => g.phase === 'seated');
  expect(g.eye).toBeCloseTo(PLAYER.eyeSit);
  const start = g.rings[ring].offset;
  if (g.drive.state !== 'moving') expect(g.action()).toBeNull(); // 発車するまで、ボタンは押さない
  wait(g, () => g.action() === 'button');
  for (let t = 0; t < pressAfter; t += dt) g.update(dt, { x: 1, z: 1 });
  act(g, 'button');
  const left = g.drive.timeLeft;
  let early = false;
  wait(g, () => {
    // 走っている間は、席が着いていても立てない
    if (g.drive.door < 1) expect(g.action()).toBeNull();
    if (g.drive.state === 'moving' && g.lamp(ring) === 'wait') early = true;
    return g.action() === 'rise';
  }, 120);
  expect([g.drive.state, g.drive.door, g.drive.speed]).toEqual(['open', 1, 0]);
  g.do();
  wait(g, () => g.phase === 'walk');
  expect(g.eye).toBeCloseTo(PLAYER.eyeStand);
  const gap = Math.min(...obstacles.map((o) => distanceTo(g.pos, o)));
  expect(gap).toBeGreaterThan(PLAYER.radius - 0.02); // 立ったとき、何にもめりこまない
  act(g, 'takeBag');
  wait(g, () => g.phase === 'walk');
  const exit = (DOORS.exit.zStart + DOORS.exit.zEnd) / 2;
  walkUntil(g, 0, ring ? -1 : 1, () => (ring ? g.pos.z <= exit : g.pos.z >= exit));
  // ICカードをタッチするまで、降りられない
  for (let i = 0; i < 120; i++) g.update(dt, { x: -1, z: 0 });
  expect(placeOf(g.pos)).toBe('aisle');
  act(g, 'tap');
  wait(g, () => g.phase === 'walk');
  expect(g.extra).toEqual(['tap']);
  walkUntil(g, -1, 0, () => placeOf(g.pos) === 'outside');
  // 降りたあと、立ち止まっていても、バスはドアを閉めて走り去る
  wait2(g, () => g.busGone);
  return { early, left, turned: g.rings[ring].offset - start };
}
const wait2 = (g: Game, done: () => boolean, max = 200) => {
  let t = 0;
  while (!done()) {
    g.update(dt, { x: 0, z: 0 });
    if ((t += dt) > max) throw new Error(`終わらない：${g.drive.state} ${g.drive.stop} ${g.pos.x} ${g.pos.z}`);
  }
};

describe('最初から最後まで', () => {
  it.each([[1, 15], [1, 8], [1, 22], [0, 15], [0, 6]])('輪 %i：発車して %f 秒後にボタンを押すと、着く前に通路側へ運ばれる', (ring, sec) => {
    const { early, left, turned } = ride(ring, sec);
    expect(left).toBeGreaterThan(27);
    expect(early).toBe(true);
    expect(turned).toBeGreaterThan(4); // 窓側を回って、もどってくる
  });
  it('ボタンがおそいときは、止まってから回り終えて、立てる', () => {
    expect(ride(1, 48).early).toBe(false);
  });
  it('走っている間は、ドアから外へ出られない', () => {
    const g = new Game();
    walkUntil(g, 0, -1, () => g.pos.z < 7.6);
    wait2(g, () => g.drive.state === 'moving');
    for (let i = 0; i < 60 * 20; i++) {
      g.update(dt, { x: -1, z: i % 600 < 300 ? -0.3 : 0.3 });
      expect(g.pos.x).toBeGreaterThan(PLAYER.radius - 0.01);
    }
  });
  it('やり直すと、最初の状態に戻る', () => {
    const g = new Game();
    walkUntil(g, 0, -1, () => g.action() === 'putBag');
    g.do();
    g.reset();
    expect(g.bag).toBeNull();
    expect(g.phase).toBe('walk');
    expect(g.pos).toEqual({ x: PLAYER.start.x, z: PLAYER.start.z });
  });
});

describe('ほかの乗客が動く中で、最初から最後まで', () => {
  // [輪, 動き出すまでの秒, すわってからボタンまでの秒]
  it.each([[1, 0, 1], [1, 0, 15], [1, 5, 40], [1, 30, 10], [0, 0, 2], [0, 12, 20], [0, 0, 60], [1, 90, 20], [0, 90, 5]])('輪 %i、%f 秒待ってから歩き、ボタンが出て %f 秒後に押す', (ring, late, press) => {
    const g = new Game(new People());
    const stay = (sec: number) => {
      for (let t = 0; t < sec; t += dt) g.update(dt, { x: 0, z: 0 });
    };
    stay(late);
    const seatAt = () => {
      const s = g.emptySeats().find((e) => e.ring === ring);
      return s ? seatPlace(ring, s.seat, g.rings[ring].offset) : null;
    };
    // 席の前まで歩く。人がいたら、左右へ動いてよける
    let last = g.pos.z;
    for (let i = 0; i < 60 * 120 && g.action() !== 'putBag'; i++) {
      const s = seatAt()!;
      const goal = s.x < 1.55 ? s.z : RINGS[ring].zStart + 1.5;
      const stuck = Math.abs(g.pos.z - last) < 0.002;
      last = g.pos.z;
      g.update(dt, { x: stuck ? Math.sin(i / 40) : g.pos.x > 0.3 ? -0.3 : 0, z: Math.sign(goal - g.pos.z) * (Math.abs(goal - g.pos.z) > 0.1 ? 1 : 0) });
    }
    act(g, 'putBag');
    wait(g, () => g.phase === 'walk');
    wait(g, () => g.action() === 'sit', 60);
    g.do();
    wait(g, () => g.phase === 'seated');
    wait(g, () => g.action() === 'button', 120);
    stay(press);
    act(g, 'button');
    wait(g, () => g.action() === 'rise', 120);
    g.do();
    wait(g, () => g.phase === 'walk');
    act(g, 'takeBag');
    wait(g, () => g.phase === 'walk');
    const exit = (DOORS.exit.zStart + DOORS.exit.zEnd) / 2;
    for (let i = 0; i < 60 * 60 && placeOf(g.pos) !== 'outside'; i++) {
      if (g.action() === 'tap') g.do();
      const dz = exit - g.pos.z;
      g.update(dt, Math.abs(dz) > 0.15 ? { x: g.pos.x > 0.35 ? -0.4 : Math.sin(i / 50) * 0.3, z: Math.sign(dz) } : { x: -1, z: 0 });
    }
    expect(placeOf(g.pos)).toBe('outside');
    // 自分が降りたあとも、ほかの人は止まらずに乗り降りし、バスは走り去る
    wait2(g, () => g.busGone);
    const seats = g.people!.list.filter((p) => p.state === 'sit').map((p) => p.ring * 10 + p.seat);
    expect(new Set(seats).size).toBe(seats.length);
  }, 60000);
});
