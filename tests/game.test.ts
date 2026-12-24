import { describe, expect, it } from 'vitest';
import { DOORS, PLAYER, RING, RINGS } from '../src/config';
import { crowdObstacles, placeCrowd } from '../src/sim/crowd';
import { Game, type Action } from '../src/sim/game';
import { obstacles, placeOf } from '../src/sim/layout';
import { distanceTo } from '../src/sim/walk';

const all = [...obstacles, ...crowdObstacles(placeCrowd())];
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

/** pressAfter 秒すわってから、降車ボタンを押す */
function ride(ring: number, pressAfter: number) {
  const g = new Game();
  g.obstacles = all;
  const near = RINGS[ring].zStart + RING.length / 2 + 0.2;
  walkUntil(g, 0, -1, () => g.action() === 'putBag' && g.pos.z < near);
  act(g, 'putBag');
  wait(g, () => g.phase === 'walk');
  act(g, 'sit');
  wait(g, () => g.phase === 'seated');
  expect(g.eye).toBeCloseTo(PLAYER.eyeSit);
  const start = g.rings[ring].offset;
  for (let t = 0; t < pressAfter; t += dt) g.update(dt, { x: 1, z: 1 });
  act(g, 'button');
  const back = wait(g, () => g.action() === 'rise');
  g.do();
  wait(g, () => g.phase === 'walk');
  expect(g.eye).toBeCloseTo(PLAYER.eyeStand);
  const gap = Math.min(...all.map((o) => distanceTo(g.pos, o)));
  expect(gap).toBeGreaterThan(PLAYER.radius - 0.02); // 立ったとき、何にもめりこまない
  act(g, 'takeBag');
  wait(g, () => g.phase === 'walk');
  expect(g.bag).toBeNull();
  const exit = (DOORS.exit.zStart + DOORS.exit.zEnd) / 2;
  walkUntil(g, 0, ring ? -1 : 1, () => (ring ? g.pos.z <= exit : g.pos.z >= exit));
  walkUntil(g, -1, 0, () => placeOf(g.pos) === 'outside');
  return { back, turned: g.rings[ring].offset - start };
}

describe('最初から最後まで', () => {
  it.each([[1, 20], [1, 8], [1, 14.2], [0, 20], [0, 6]])('輪 %i：%f 秒後にボタンを押しても、運ばれて降りられる', (ring, sec) => {
    const { back, turned } = ride(ring, sec);
    expect(back).toBeLessThan(30);
    expect(turned).toBeGreaterThan(4); // 窓側を回って、もどってくる
  });
  it('すわってすぐ押したら、回らずに立てる', () => {
    expect(ride(1, 0.1).turned).toBeLessThan(0.3);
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
