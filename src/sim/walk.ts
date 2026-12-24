// 歩く計算。体を円、じゃまな物を「箱」と「長丸」として、上から見た2Dで考える。

export interface Point {
  x: number;
  z: number;
}
export interface Box {
  kind: 'box';
  x0: number;
  x1: number;
  z0: number;
  z1: number;
}
export interface Capsule {
  kind: 'capsule';
  x: number;
  z0: number;
  z1: number;
  r: number;
}
export type Obstacle = Box | Capsule;

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

/** 物の表面までの距離。中に入っていたらマイナス。 */
export function distanceTo(p: Point, o: Obstacle): number {
  if (o.kind === 'capsule') {
    return Math.hypot(p.x - o.x, p.z - clamp(p.z, o.z0, o.z1)) - o.r;
  }
  const dx = Math.max(o.x0 - p.x, p.x - o.x1);
  const dz = Math.max(o.z0 - p.z, p.z - o.z1);
  if (dx <= 0 && dz <= 0) return Math.max(dx, dz);
  return Math.hypot(Math.max(dx, 0), Math.max(dz, 0));
}

function pushOut(p: Point, radius: number, o: Obstacle): void {
  if (o.kind === 'box') {
    const cx = clamp(p.x, o.x0, o.x1);
    const cz = clamp(p.z, o.z0, o.z1);
    const dx = p.x - cx;
    const dz = p.z - cz;
    const d = Math.hypot(dx, dz);
    if (d >= radius) return;
    if (d > 1e-9) {
      p.x = cx + (dx / d) * radius;
      p.z = cz + (dz / d) * radius;
      return;
    }
    // 中心が箱の中：いちばん近い面へ出す
    const exits = [p.x - o.x0, o.x1 - p.x, p.z - o.z0, o.z1 - p.z];
    const i = exits.indexOf(Math.min(...exits));
    if (i === 0) p.x = o.x0 - radius;
    else if (i === 1) p.x = o.x1 + radius;
    else if (i === 2) p.z = o.z0 - radius;
    else p.z = o.z1 + radius;
    return;
  }
  const cz = clamp(p.z, o.z0, o.z1);
  const dx = p.x - o.x;
  const dz = p.z - cz;
  const d = Math.hypot(dx, dz);
  const min = o.r + radius;
  if (d >= min) return;
  if (d < 1e-9) p.x = o.x - min;
  else {
    p.x = o.x + (dx / d) * min;
    p.z = cz + (dz / d) * min;
  }
}

/** 円の体を動かす。壁に当たったら、壁にそってすべる。 */
export function walk(from: Point, dx: number, dz: number, radius: number, obstacles: Obstacle[]): Point {
  const p = { x: from.x, z: from.z };
  // 一気に動くと薄い壁を飛びこえるので、細かく分ける
  const steps = Math.max(1, Math.ceil(Math.hypot(dx, dz) / (radius / 4)));
  for (let i = 0; i < steps; i++) {
    const before = { x: p.x, z: p.z };
    p.x += dx / steps;
    p.z += dz / steps;
    for (let k = 0; k < 6; k++) for (const o of obstacles) pushOut(p, radius, o);
    // せまい角で押し合って、まだめりこんでいたら、動く前に戻す。
    // ただし、動く前からめりこんでいて（人に押されたときなど）、今より深くならないなら動いてよい
    const gap = (q: Point) => Math.min(...obstacles.map((o) => distanceTo(q, o)));
    const now = gap(p);
    if (now < radius - 1e-3 && now <= gap(before)) return before;
  }
  return p;
}

/** 今いる場所の、左右の広さ（壁や座席にぶつかるまで） */
export function freeWidth(p: Point, obstacles: Obstacle[], max = 4): number {
  const reach = (dir: number) => {
    let d = 0;
    while (d < max) {
      const q = { x: p.x + dir * d, z: p.z };
      const gap = Math.min(...obstacles.map((o) => distanceTo(q, o)));
      if (gap < 1e-4) return d;
      d += gap;
    }
    return max;
  };
  return reach(-1) + reach(1);
}
