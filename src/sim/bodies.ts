// 人の体どうしが重ならないように、少しずつ押しもどす計算。
// 体は上から見て「横長の丸」。押されると、位置だけでなく向きも変わる（体を横にして通す動きになる）。
import { CROWD } from '../config';
import type { Obstacle, Point } from './walk';

export interface Body extends Point {
  yaw: number;
  /** 動きやすさ。0 は押されても動かない */
  ease: number;
  /** 肩の丸の中心までの長さ。0 ならただの円 */
  half: number;
  r: number;
}

const TURN = 45; // 向きの変わりやすさ
const MARGIN = 0.01; // 体と体の間に残したいすき間
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

export const personBody = (p: Point & { yaw: number }, ease: number): Body => ({
  x: p.x, z: p.z, yaw: p.yaw, ease, half: CROWD.shoulderHalf, r: CROWD.bodyRadius,
});

/** 2本の線分（肩から肩）の、いちばん近い所。s, t は中心からの長さ */
function closest(a: Body, b: Body): { s: number; t: number } {
  const ux = Math.cos(a.yaw), uz = -Math.sin(a.yaw);
  const vx = Math.cos(b.yaw), vz = -Math.sin(b.yaw);
  const wx = a.x - b.x, wz = a.z - b.z;
  const uv = ux * vx + uz * vz;
  const wu = wx * ux + wz * uz;
  const wv = wx * vx + wz * vz;
  const den = 1 - uv * uv;
  let s = den > 1e-6 ? clamp((uv * wv - wu) / den, -a.half, a.half) : 0;
  let t = clamp(wv + s * uv, -b.half, b.half);
  s = clamp(t * uv - wu, -a.half, a.half);
  t = clamp(wv + s * uv, -b.half, b.half);
  return { s, t };
}

/** 体の1点を (nx, nz) の向きへ押す。返り値は、その点の動きやすさ */
const lever = (b: Body, s: number, nx: number, nz: number) => s * (-Math.sin(b.yaw) * nx - Math.cos(b.yaw) * nz);
function push(b: Body, s: number, nx: number, nz: number, amount: number) {
  const j = lever(b, s, nx, nz);
  b.x += nx * amount * b.ease;
  b.z += nz * amount * b.ease;
  b.yaw += j * amount * b.ease * TURN;
}

function separate(a: Body, b: Body) {
  const reach = a.half + a.r + b.half + b.r + MARGIN;
  if (Math.abs(a.x - b.x) > reach || Math.abs(a.z - b.z) > reach) return;
  const { s, t } = closest(a, b);
  let dx = a.x + Math.cos(a.yaw) * s - (b.x + Math.cos(b.yaw) * t);
  let dz = a.z - Math.sin(a.yaw) * s - (b.z - Math.sin(b.yaw) * t);
  let d = Math.hypot(dx, dz);
  const over = a.r + b.r + MARGIN - d;
  if (over <= 0) return;
  if (d < 1e-6) {
    dx = a.x - b.x || 1e-3;
    dz = a.z - b.z;
    d = Math.hypot(dx, dz);
  }
  const nx = dx / d;
  const nz = dz / d;
  const w = a.ease * (1 + TURN * lever(a, s, nx, nz) ** 2) + b.ease * (1 + TURN * lever(b, t, nx, nz) ** 2);
  if (w <= 0) return;
  push(a, s, nx, nz, over / w);
  push(b, t, -nx, -nz, over / w);
}

/** 物の表面から出る向きと距離 */
function away(x: number, z: number, o: Obstacle): { d: number; nx: number; nz: number } {
  if (o.kind === 'capsule') {
    const dx = x - o.x;
    const dz = z - clamp(z, o.z0, o.z1);
    const d = Math.hypot(dx, dz) || 1e-6;
    return { d: d - o.r, nx: dx / d, nz: dz / d };
  }
  const dx = x - clamp(x, o.x0, o.x1);
  const dz = z - clamp(z, o.z0, o.z1);
  const d = Math.hypot(dx, dz);
  if (d > 1e-9) return { d, nx: dx / d, nz: dz / d };
  const exits = [x - o.x0, o.x1 - x, z - o.z0, o.z1 - z];
  const i = exits.indexOf(Math.min(...exits));
  return { d: -exits[i], nx: [-1, 1, 0, 0][i], nz: [0, 0, -1, 1][i] };
}

function leaveWalls(b: Body, obstacles: Obstacle[]) {
  if (b.ease <= 0) return;
  for (const o of obstacles)
    for (const s of b.half ? [-b.half, 0, b.half] : [0]) {
      const { d, nx, nz } = away(b.x + Math.cos(b.yaw) * s, b.z - Math.sin(b.yaw) * s, o);
      const over = b.r + 0.004 - d;
      if (over > 0) push(b, s, nx, nz, over / (b.ease * (1 + TURN * lever(b, s, nx, nz) ** 2)));
    }
}

/** 重なりがなくなるまで、くり返し直す */
export function solve(bodies: Body[], obstacles: Obstacle[], rounds = 12) {
  // 近くにいる組だけを調べる（軽くするため）
  const pairs: [Body, Body][] = [];
  bodies.forEach((a, i) => {
    for (const b of bodies.slice(i + 1)) {
      const reach = a.half + a.r + b.half + b.r + 0.1;
      if ((a.ease || b.ease) && Math.abs(a.x - b.x) < reach && Math.abs(a.z - b.z) < reach) pairs.push([a, b]);
    }
  });
  const near = bodies.map((b) => obstacles.filter((o) => away(b.x, b.z, o).d < b.half + b.r + 0.1));
  for (let k = 0; k < rounds; k++) {
    for (const [a, b] of pairs) separate(a, b);
    bodies.forEach((b, i) => leaveWalls(b, near[i]));
  }
}
