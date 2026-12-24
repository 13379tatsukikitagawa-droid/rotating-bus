// 席の場所と、輪の動き。画面には関係しない。
import { BENCH, PEOPLE, RING, RINGS } from '../config';
import { lapLength, ringCenterZ, seatPose, straightLength } from './ring';

export interface SeatPlace {
  x: number;
  z: number;
  /** 向き。前は (sin yaw, cos yaw) */
  yaw: number;
}

const mod = (a: number, n: number) => ((a % n) + n) % n;

/** 席 i の、レールの上の位置（offset = 輪が回った長さ） */
export function seatRail(ring: number, i: number, offset: number): number {
  const r = RINGS[ring];
  const lap = lapLength(r.rail);
  if (r.kind === 'bench') return mod(straightLength / 2 + (Math.floor(i / 2) - 1) * (lap / BENCH.count) + offset, lap);
  // 通路側のまっすぐな部分に、3人がきれいに並ぶ位置から始める
  return mod(straightLength / 2 + (i - 1) * (lap / r.seats) + offset, lap);
}

/** 席 i にすわった人の、腰の位置と向き */
export function seatPlace(ring: number, i: number, offset: number): SeatPlace {
  const r = RINGS[ring];
  const p = seatPose(seatRail(ring, i, offset), ringCenterZ(r.zStart), r.rail);
  const x = p.x + p.nx * r.rail;
  const z = p.z + p.nz * r.rail;
  const yaw = Math.atan2(p.nx, p.nz);
  if (r.kind === 'sofa') return { x, z, yaw };
  // 2人がけ：席のまん中から、左右にずらす
  const side = i % 2 ? 1 : -1;
  return {
    x: x + p.nz * side * BENCH.personOffset,
    z: z - p.nx * side * BENCH.personOffset,
    yaw: yaw - side * BENCH.toeIn,
  };
}

/** 通路側の、まっすぐな部分にいるか（ここなら、立って降りられる） */
export function isAtAisle(ring: number, i: number, offset: number): boolean {
  const s = seatRail(ring, i, offset);
  const margin = RINGS[ring].kind === 'bench' ? 0.3 : 0.15;
  return s >= margin && s <= straightLength - margin;
}

/** 席 i が、自分の荷物（z = bagZ）のすぐ前に来るまでに、回す長さ */
export function distanceToBag(ring: number, i: number, offset: number, bagZ: number): number {
  const r = RINGS[ring];
  const bench = r.kind === 'bench';
  const shift = bench ? (i % 2 ? 1 : -1) * BENCH.personOffset : 0; // 通路側では、+1 の人が後ろ
  const edge = bench ? 0.44 : 0.25;
  const want = bagZ - (ringCenterZ(r.zStart) - straightLength / 2) - shift;
  const target = Math.min(straightLength - edge, Math.max(edge, want));
  const lap = lapLength(r.rail);
  const d = mod(target - seatRail(ring, i, offset), lap);
  return lap - d < 0.01 ? 0 : d;
}

/** 席 i が、窓側のまん中へ行くまでに、回す長さ */
export function distanceToWindow(ring: number, i: number, offset: number): number {
  const { rail } = RINGS[ring];
  return mod(straightLength * 1.5 + Math.PI * rail - seatRail(ring, i, offset), lapLength(rail));
}

/** 回す長さから、かかる時間を計算する */
export function turnTime(distance: number): number {
  if (distance <= 0) return 0;
  const { speed, ramp } = RING;
  return distance >= speed * ramp ? distance / speed + ramp : 2 * ramp * Math.sqrt(distance / (speed * ramp));
}

/** 動き始めて t 秒後までに進む長さ。始めと終わりはゆっくり。 */
export function turnProgress(distance: number, t: number): number {
  const T = turnTime(distance);
  if (t <= 0 || T === 0) return 0;
  if (t >= T) return distance;
  const ramp = Math.min(RING.ramp, T / 2);
  const top = distance / (T - ramp); // いちばん速いとき
  const up = (u: number) => (top / 2) * (u - (ramp / Math.PI) * Math.sin((Math.PI * u) / ramp));
  if (t < ramp) return up(t);
  if (t > T - ramp) return distance - up(T - t);
  return (top * ramp) / 2 + top * (t - ramp);
}

export interface Rider {
  seat: number;
  /** 荷物がある z。荷物がなければ null */
  bagZ: number | null;
}

/** その席の人が、今ここで立って降りられるか（通路側にいて、荷物に手がとどく） */
export function canAlight(ring: number, rider: Rider, offset: number): boolean {
  if (!isAtAisle(ring, rider.seat, offset)) return false;
  return rider.bagZ === null || Math.abs(seatPlace(ring, rider.seat, offset).z - rider.bagZ) <= PEOPLE.bagReach;
}

/** いちばん多くの人が同時に降りられる所まで、回す長さ。同じ人数なら、近いほう。だれも降りられなければ null */
export function bestStop(ring: number, offset: number, riders: Rider[]): number | null {
  const lap = lapLength(RINGS[ring].rail);
  let best: number | null = null;
  let most = 0;
  for (let d = 0; d < lap; d += 0.02) {
    const n = riders.filter((r) => canAlight(ring, r, offset + d)).length;
    if (n > most) [best, most] = [d, n];
  }
  return best;
}
