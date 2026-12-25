// ふつうのバスの席と、立っている人の場所。今ある路線バスと同じように、席は前を向く。
import { BUS, PLAIN } from '../config';
import { solve, personBody } from './bodies';
import { shell } from './layout';
import type { Box, Obstacle, Point } from './walk';

export interface PlainSeat extends Point {
  /** 席の列のはし（背もたれの幅を決める） */
  x0: number;
  x1: number;
}
const W = BUS.width;
const { single, double, pitch, lastHip } = PLAIN;
const rows = (from: number, n: number, step: number) => Array.from({ length: n }, (_, i) => from + i * step);

/** 2人がけ・1人がけ・いちばん後ろの5人がけ。z は腰の場所 */
export const benches: { x0: number; x1: number; z: number; people: number }[] = [
  ...rows(PLAIN.frontHip.left, 3, pitch).map((z) => ({ x0: 0, x1: single, z, people: 1 })),
  ...rows(PLAIN.frontHip.right, 4, pitch).map((z) => ({ x0: W - single, x1: W, z, people: 1 })),
  ...rows(lastHip - pitch * 3, 3, pitch).flatMap((z) => [
    { x0: 0, x1: double, z, people: 2 },
    { x0: W - double, x1: W, z, people: 2 },
  ]),
  { x0: 0, x1: W, z: lastHip, people: 5 },
];
export const plainSeats: PlainSeat[] = benches.flatMap((b) =>
  Array.from({ length: b.people }, (_, i) => ({ x: b.x0 + ((b.x1 - b.x0) * (i + 0.5)) / b.people, z: b.z, x0: b.x0, x1: b.x1 })),
);
/** 自分の席：いちばん後ろの真ん中。となりの人をまたがなくても、通路に出られる */
export const mySeat = plainSeats[plainSeats.length - 3];
export const AISLE_X = { x0: double, x1: W - double } as const;

const box = (x0: number, x1: number, z0: number, z1: number): Box => ({ kind: 'box', x0, x1, z0, z1 });
const back = 0.2; // 腰から、背もたれの後ろまで
const toe = 0.39; // 腰から、ひざや足の先まで
const readers = [PLAIN.boardReader, PLAIN.exitReader].map((r) => box(r.x0, r.x1, r.z0, r.z1));
export const plainObstacles: Obstacle[] = [
  ...shell,
  box(0, single, PLAIN.frontHip.left - toe, PLAIN.frontHip.left + pitch * 2 + back),
  box(W - single, W, PLAIN.frontHip.right - toe, PLAIN.frontHip.right + pitch * 3 + back),
  box(0, double, PLAIN.rearZ, lastHip - pitch + back),
  box(W - double, W, PLAIN.rearZ, lastHip - pitch + back),
  box(0, W, lastHip - toe, BUS.zEnd),
  ...readers,
];

/** 立っている人。後ろの通路に4人、真ん中に9人、前に3人。降り口の近くがいちばん混む */
const spots: [number, number, number][] = [
  [1.16, 8.78, 0.1], [1.13, 8.26, 2.9], [1.17, 7.76, 0.3], [1.14, 7.28, 3.0],
  [0.8, 6.62, 1.2], [0.32, 6.3, 0.6], [0.3, 6.78, 1.4], [1.3, 6.72, -2.2], [1.85, 6.5, -1.3],
  [1.08, 6.08, 2.4], [1.62, 5.9, 0.4], [0.5, 5.62, 2.0], [1.3, 5.42, -0.5],
  [1.0, 4.55, 0.4], [1.3, 3.75, 2.8], [1.05, 2.9, 0.2],
];
export interface Spot extends Point {
  yaw: number;
}
export const plainStanding: Spot[] = (() => {
  const bodies = spots.map(([x, z, yaw]) => personBody({ x, z, yaw }, 1));
  for (let i = 0; i < 60; i++) solve(bodies, plainObstacles);
  return bodies.map(({ x, z, yaw }) => ({ x, z, yaw }));
})();
/** 降り口の前に立っている人 */
export const doorPeople = [4, 5, 6];
