// config.ts の寸法から、ぶつかる物の一覧と、場所の名前を作る。
import { AISLE, BUS, DOORS, DRIVER, FARE, OUTSIDE, PARTITION, RING, STANDING } from '../config';
import { outerRadius, ringCenterZ, straightLength } from './ring';
import type { Box, Capsule, Obstacle, Point } from './walk';

export const sideWall = (BUS.outerWidth - BUS.width) / 2;
export const endWall = (BUS.outerLength - BUS.zEnd) / 2;

const box = (x0: number, x1: number, z0: number, z1: number): Box => ({ kind: 'box', x0, x1, z0, z1 });

/** 左の壁の、ドア以外の部分 [始まり, 終わり] */
export const leftWallParts: [number, number][] = [
  [-endWall, DOORS.board.zStart],
  [DOORS.board.zEnd, DOORS.exit.zStart],
  [DOORS.exit.zEnd, BUS.zEnd + endWall],
];

export const partitions: Box[] = [
  box(DRIVER.xStart, BUS.width, DRIVER.zEnd - PARTITION.thickness, DRIVER.zEnd),
  box(STANDING.xStart, STANDING.xEnd, STANDING.zStart, STANDING.zStart + PARTITION.thickness),
  box(STANDING.xStart, STANDING.xEnd, STANDING.zEnd - PARTITION.thickness, STANDING.zEnd),
];

export const ringBodies: Capsule[] = [RING.frontZ, RING.rearZ].map((zStart) => {
  const cz = ringCenterZ(zStart);
  return {
    kind: 'capsule',
    x: RING.centerX,
    z0: cz - straightLength / 2,
    z1: cz + straightLength / 2,
    r: outerRadius,
  };
});

/** 車体、運転席、運賃箱。2つのバスで同じ */
export const shell: Box[] = [
  ...leftWallParts.map(([a, b]) => box(-sideWall, 0, a, b)),
  box(BUS.width, BUS.width + sideWall, -endWall, BUS.zEnd + endWall),
  box(0, BUS.width, -endWall, 0),
  box(0, BUS.width, BUS.zEnd, BUS.zEnd + endWall),
  box(DRIVER.xStart, BUS.width, 0, DRIVER.zEnd - PARTITION.thickness),
  partitions[0],
  box(FARE.box.x0, FARE.box.x1, FARE.box.z0, FARE.box.z1),
];
/** 車体と車内の物。乗客は歩道の先まで歩いて行くので、こちらを使う。 */
export const busObstacles: Obstacle[] = [
  ...shell,
  ...partitions.slice(1),
  ...[FARE.boardReader, FARE.exitReader].map((f) => box(f.x0, f.x1, f.z0, f.z1)),
  ...ringBodies,
];

/** 自分が歩ける、外の歩道のはし */
const sidewalkEdges: Box[] = [
  box(OUTSIDE.xMin - 1, OUTSIDE.xMin, OUTSIDE.zMin, OUTSIDE.zMax),
  box(OUTSIDE.xMin - 1, -sideWall, OUTSIDE.zMin - 1, OUTSIDE.zMin),
  box(OUTSIDE.xMin - 1, -sideWall, OUTSIDE.zMax, OUTSIDE.zMax + 1),
];
export const obstacles: Obstacle[] = [...busObstacles, ...sidewalkEdges];

/** ドアの場所も壁と考えた一覧。車内の広さを測るときに使う。 */
export const obstaclesDoorsShut: Obstacle[] = [...obstacles, box(-sideWall, 0, -endWall, BUS.zEnd + endWall)];

export const shutDoors: Box[] = [DOORS.board, DOORS.exit].map((d) => box(-sideWall, 0, d.zStart, d.zEnd));

/** 今、ぶつかる壁。ドアの開きぐあいと、バスが走っているかで変わる。inside = 車内の物 */
export function wallsNow(p: Point, drive: { door: number; state: string; passed: number }, inside: Obstacle[]): Obstacle[] {
  const shut = drive.door < 0.98 ? shutDoors : [];
  if (drive.state !== 'moving') return [...inside, ...sidewalkEdges, ...shut];
  if (p.x >= -sideWall) return [...inside, ...shut];
  // 走っている間：外の歩道のはしは、町といっしょに流れる
  const z = drive.passed;
  return [box(-sideWall, 60, -1e4, 1e4), box(-60, OUTSIDE.xMin, -1e4, 1e4), box(-60, 60, -1e4, OUTSIDE.zMin + z), box(-60, 60, OUTSIDE.zMax + z, 1e4)];
}

/** ドアが閉まるときに、じゃまになる所 */
export const inDoorway = ({ x, z }: Point) => x > -0.37 && x < 0.17 && z > DOORS.board.zStart - 0.2 && z < DOORS.exit.zEnd + 0.2;

export type Place = 'outside' | 'door' | 'driver' | 'aisle' | 'standing' | 'ring';

export function placeOf(p: Point): Place {
  if (p.x < -sideWall) return 'outside';
  if (p.x < 0) return 'door';
  if (p.z < DRIVER.zEnd) return 'driver';
  if (p.x <= AISLE.xEnd) return 'aisle';
  if (p.z >= STANDING.zStart && p.z <= STANDING.zEnd) return 'standing';
  return 'ring';
}

/** 足元の高さ。車内は0、歩道は1段下。 */
export function groundHeight(x: number): number {
  const t = Math.min(1, Math.max(0, -x / 0.35));
  return -BUS.floorAboveGround * t;
}

/** ICカードをかざす所 */
export const padOf = (f: { x0: number; z0: number; z1: number }) => ({ x: f.x0 + 0.018, y: FARE.padY, z: (f.z0 + f.z1) / 2 });
