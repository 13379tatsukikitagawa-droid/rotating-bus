// 乗客の位置を決める計算。体は、上から見て「横長の丸」（肩はばのほうが長い）と考える。
import { CROWD, FARE, RINGS, STANDING, PARTITION } from '../config';
import { makeRandom } from './random';
import { seatPlace } from './seats';
import { distanceTo, type Box, type Capsule, type Point } from './walk';

export interface Placed extends Point {
  /** 向き。前は (sin yaw, cos yaw) */
  yaw: number;
  seated: boolean;
  /** すわっている人の、輪と席の番号 */
  ring?: number;
  seat?: number;
}

/** 肩の左右の点 */
export function shoulders(p: Placed): [Point, Point] {
  const dx = Math.cos(p.yaw) * CROWD.shoulderHalf;
  const dz = -Math.sin(p.yaw) * CROWD.shoulderHalf;
  return [{ x: p.x + dx, z: p.z + dz }, { x: p.x - dx, z: p.z - dz }];
}

function pointToSegment(p: Point, a: Point, b: Point): number {
  const vx = b.x - a.x;
  const vz = b.z - a.z;
  const t = Math.min(1, Math.max(0, ((p.x - a.x) * vx + (p.z - a.z) * vz) / (vx * vx + vz * vz)));
  return Math.hypot(p.x - a.x - vx * t, p.z - a.z - vz * t);
}

/** 2人の体のすき間。重なっていたらマイナス。 */
export function bodyGap(p: Placed, q: Placed): number {
  const [a, b] = shoulders(p);
  const [c, d] = shoulders(q);
  const cross = (o: Point, u: Point, v: Point) => (u.x - o.x) * (v.z - o.z) - (u.z - o.z) * (v.x - o.x);
  const crossing = cross(a, b, c) * cross(a, b, d) < 0 && cross(c, d, a) * cross(c, d, b) < 0;
  const line = crossing
    ? 0
    : Math.min(pointToSegment(a, c, d), pointToSegment(b, c, d), pointToSegment(c, a, b), pointToSegment(d, a, b));
  return line - 2 * CROWD.bodyRadius;
}

const area = {
  x0: STANDING.xStart,
  x1: STANDING.xEnd,
  z0: STANDING.zStart + PARTITION.thickness,
  z1: STANDING.zEnd - PARTITION.thickness,
};
const machines: Box[] = [FARE.boardReader, FARE.exitReader].map((f) => ({ kind: 'box', x0: f.x0, x1: f.x1, z0: f.z0, z1: f.z1 }));

/** 壁・仕切り・機械とのすき間。通路にもはみ出さない。 */
export function wallGap(p: Placed): number {
  let gap = Infinity;
  const [a, b] = shoulders(p);
  for (const s of [a, b, p]) {
    gap = Math.min(gap, s.x - area.x0, area.x1 - s.x, s.z - area.z0, area.z1 - s.z);
    for (const m of machines) gap = Math.min(gap, distanceTo(s, m));
  }
  return gap - CROWD.bodyRadius;
}

/** 立つ場所に n 人を置く。重なりがなくなるまで、少しずつ動かす。 */
function placeStanding(n: number): Placed[] {
  const rand = makeRandom(CROWD.seed);
  const cols = 4;
  const rows = 5;
  const people: Placed[] = [];
  for (let i = 0; i < cols * rows && people.length < n; i++) {
    const c = i % cols;
    const r = Math.floor(i / cols);
    people.push({
      x: area.x0 + 0.17 + (c * (area.x1 - area.x0 - 0.34)) / (cols - 1),
      z: area.z0 + 0.24 + (r * (area.z1 - area.z0 - 0.48)) / (rows - 1),
      yaw: (rand() < 0.5 ? 1 : -1) * (Math.PI / 2) + (rand() - 0.5) * 1.2,
      seated: false,
    });
  }
  const badness = (p: Placed, i: number) => {
    let e = Math.min(0, wallGap(p)) ** 2 * 4;
    people.forEach((q, j) => {
      if (i !== j) e += Math.min(0, bodyGap(p, q) - CROWD.gap) ** 2;
    });
    return e;
  };
  for (let round = 0; round < 4000; round++) {
    let total = 0;
    people.forEach((p, i) => {
      const now = badness(p, i);
      if (now === 0) return;
      total += now;
      const size = 0.12 * (1 - round / 4000);
      const q = {
        ...p,
        x: p.x + (rand() - 0.5) * size,
        z: p.z + (rand() - 0.5) * size,
        yaw: p.yaw + (rand() - 0.5) * size * 4,
      };
      if (badness(q, i) <= now) people[i] = q;
    });
    if (total === 0) break;
  }
  return people;
}

/** 自分以外の、すわっている人。空いている席はとばす。 */
export function seatedPeople(): Placed[] {
  return RINGS.flatMap((r, ring) =>
    Array.from({ length: r.seats }, (_, seat) => ({ ...seatPlace(ring, seat, 0), seated: true, ring, seat })),
  ).filter((p) => !(CROWD.emptySeats as readonly number[]).includes(p.ring * 10 + p.seat));
}

/** 自分以外の乗客全員。残りは立つ場所。 */
export function placeCrowd(): Placed[] {
  const seats = seatedPeople();
  return [...seats, ...placeStanding(CROWD.total - 1 - seats.length)];
}

/** 立っている人を、ぶつかる物（丸2つ）にする */
export function crowdObstacles(people: Placed[], slack = 0): Capsule[] {
  return people
    .filter((p) => !p.seated)
    .flatMap((p) => shoulders(p).map((s): Capsule => ({ kind: 'capsule', x: s.x, z0: s.z, z1: s.z, r: CROWD.bodyRadius - slack })));
}
