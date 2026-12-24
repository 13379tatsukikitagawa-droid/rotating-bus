// 灰色の箱でバスを組み立てる。寸法は config.ts と layout.ts から受け取る。
import * as THREE from 'three';
import { AISLE, BUS, COLORS, DOORS, DRIVER, OUTSIDE, PARTITION, RING, SEAT, STANDING, WHEELCHAIR } from '../config';
import { endWall, leftWallParts, partitions, sideWall } from '../sim/layout';
import { outerRadius, ringCenterZ, seatPitch, seatPose, straightLength } from '../sim/ring';

const materials = new Map<number, THREE.Material>();
function mat(color: number): THREE.Material {
  let m = materials.get(color);
  if (!m) materials.set(color, (m = new THREE.MeshLambertMaterial({ color })));
  return m;
}
const edgeMat = new THREE.LineBasicMaterial({ color: COLORS.edge, transparent: true, opacity: 0.45 });

function solid(geo: THREE.BufferGeometry, color: number, edges = true): THREE.Mesh {
  const mesh = new THREE.Mesh(geo, mat(color));
  if (edges) mesh.add(new THREE.LineSegments(new THREE.EdgesGeometry(geo, 30), edgeMat));
  return mesh;
}

/** はしの位置で箱を作る */
function box(x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, color: number, edges = true) {
  const mesh = solid(new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0), color, edges);
  mesh.position.set((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
  return mesh;
}

function pole(x: number, z: number, y0: number, y1: number) {
  const mesh = solid(new THREE.CylinderGeometry(0.016, 0.016, y1 - y0, 12), COLORS.pole, false);
  mesh.position.set(x, (y0 + y1) / 2, z);
  return mesh;
}

function rail(x0: number, x1: number, y: number, z: number) {
  const mesh = solid(new THREE.CylinderGeometry(0.016, 0.016, x1 - x0, 12), COLORS.pole, false);
  mesh.rotation.z = Math.PI / 2;
  mesh.position.set((x0 + x1) / 2, y, z);
  return mesh;
}

/** 上から見た形 [横, 外向き] を、高さ y0〜y1 の立体にする */
function extrude(points: [number, number][], y0: number, y1: number, color: number) {
  const shape = new THREE.Shape(points.map(([a, r]) => new THREE.Vector2(a, r)));
  const geo = new THREE.ExtrudeGeometry(shape, { depth: y1 - y0, bevelEnabled: false });
  // 形の (横, 外向き, 高さ) を、(x, z, y) に置きかえる
  geo.rotateX(Math.PI / 2);
  geo.translate(0, y1, 0);
  return solid(geo, color);
}

/** 座席1つ。原点が輪の中心線、+z が外向き。 */
function makeSeat() {
  const seat = new THREE.Group();
  const half = (r: number) =>
    r >= SEAT.fullWidthR
      ? SEAT.width / 2
      : SEAT.innerHalf +
        ((SEAT.width / 2 - SEAT.innerHalf) * (r - SEAT.innerR)) / (SEAT.fullWidthR - SEAT.innerR);
  const fan = (radii: number[]): [number, number][] => [
    ...radii.map((r): [number, number] => [-half(r), r]),
    ...[...radii].reverse().map((r): [number, number] => [half(r), r]),
  ];
  seat.add(extrude(fan([SEAT.innerR, SEAT.backR]), 0.02, SEAT.backTop, COLORS.seatBack));
  seat.add(extrude(fan([SEAT.backR, SEAT.fullWidthR, SEAT.frontR]), SEAT.height - 0.08, SEAT.height, COLORS.seat));
  seat.add(extrude(fan([SEAT.backR, SEAT.fullWidthR, 0.34]), 0.02, SEAT.height - 0.08, COLORS.seatBack));
  return seat;
}

function makeRing(zStart: number) {
  const group = new THREE.Group();
  const cz = ringCenterZ(zStart);
  // 足をのせる床（長丸）
  const h = straightLength / 2;
  const s = new THREE.Shape();
  s.absarc(RING.centerX, cz + h, outerRadius, 0, Math.PI, false);
  s.absarc(RING.centerX, cz - h, outerRadius, Math.PI, Math.PI * 2, false);
  s.closePath();
  const geo = new THREE.ExtrudeGeometry(s, { depth: 0.02, bevelEnabled: false, curveSegments: 32 });
  geo.rotateX(Math.PI / 2);
  geo.translate(0, 0.02, 0);
  group.add(solid(geo, COLORS.footPlate));

  for (let i = 0; i < RING.seats; i++) {
    // 通路側のまっすぐな部分に、2席がきれいに並ぶ位置から始める
    const p = seatPose(straightLength / 2 + (i - 0.5) * seatPitch, cz);
    const seat = makeSeat();
    seat.position.set(p.x, 0, p.z);
    seat.rotation.y = Math.atan2(p.nx, p.nz);
    group.add(seat);
  }
  return group;
}

export interface BusView {
  group: THREE.Group;
  /** 上から見るときに消す物（天井など） */
  roof: THREE.Group;
}

export function buildBus(): BusView {
  const group = new THREE.Group();
  const roof = new THREE.Group();
  const add = (...m: THREE.Object3D[]) => group.add(...m);
  const { width: W, height: H, zEnd: Z } = BUS;

  // 床。色で場所を分ける。
  const ground = -BUS.floorAboveGround;
  add(box(0, W, -0.1, -0.002, 0, Z, COLORS.floor, false));
  const mark = (x0: number, x1: number, z0: number, z1: number, y: number, color: number) =>
    add(box(x0, x1, y - 0.002, y, z0, z1, color, false));
  mark(AISLE.xStart, AISLE.xEnd, AISLE.zStart, AISLE.zEnd, 0, COLORS.aisle);
  mark(STANDING.xStart, STANDING.xEnd, STANDING.zStart, STANDING.zEnd, 0, COLORS.standing);
  const wz = (STANDING.zStart + STANDING.zEnd) / 2;
  mark(W - WHEELCHAIR.width, W, wz - WHEELCHAIR.length / 2, wz + WHEELCHAIR.length / 2, 0.003, COLORS.wheelchair);

  // 壁。下の板、窓の柱、上の板。
  const sill = 0.8;
  const top = 1.95;
  const wall = (x0: number, x1: number, z0: number, z1: number) => {
    add(box(x0, x1, ground + 0.02, sill, z0, z1, COLORS.wall));
    roof.add(box(x0, x1, top, H, z0, z1, COLORS.wall));
  };
  const posts = (x0: number, x1: number, z0: number, z1: number) => {
    const n = Math.max(1, Math.round((z1 - z0) / 1.5));
    const w = 0.08;
    if (z1 - z0 < 2 * w) {
      add(box(x0, x1, sill, top, z0, z1, COLORS.wall));
      return;
    }
    for (let i = 0; i <= n; i++) {
      const c = z0 + w / 2 + ((z1 - z0 - w) * i) / n;
      add(box(x0, x1, sill, top, c - w / 2, c + w / 2, COLORS.wall));
    }
  };
  for (const [a, b] of leftWallParts) {
    wall(-sideWall, 0, a, b);
    posts(-sideWall, 0, a, b);
  }
  wall(W, W + sideWall, -endWall, Z + endWall);
  posts(W, W + sideWall, -endWall, Z + endWall);
  for (const [a, b] of [[-endWall, 0], [Z, Z + endWall]]) {
    wall(0, W, a, b);
    for (const x of [0, W - 0.08]) add(box(x, x + 0.08, sill, top, a, b, COLORS.wall));
  }
  // ドアの上と、床のはし
  for (const d of [DOORS.board, DOORS.exit]) {
    roof.add(box(-sideWall, 0, DOORS.height, H, d.zStart, d.zEnd, COLORS.wall));
    add(box(-sideWall, 0, ground + 0.02, 0, d.zStart, d.zEnd, COLORS.pole));
  }
  roof.add(box(-sideWall, W + sideWall, H, H + 0.08, -endWall, Z + endWall, COLORS.ceiling, false));

  // 運転席まわり
  add(box(DRIVER.xStart, W, 0, 1.0, 0, 0.55, COLORS.driver));
  add(box(1.5, 1.98, 0.1, 0.5, 0.95, 1.4, COLORS.seat));
  add(box(1.5, 1.98, 0.5, 1.15, 1.4, 1.5, COLORS.seatBack));

  // 仕切りと手すり
  partitions.forEach((p, i) => {
    add(box(p.x0, p.x1, 0, i === 0 ? 1.3 : PARTITION.height, p.z0, p.z1, COLORS.partition));
    const z = (p.z0 + p.z1) / 2;
    add(pole(p.x0 + 0.016, z, 0, H));
    if (i > 0) add(rail(p.x0, p.x1, PARTITION.height + 0.05, z));
  });

  add(makeRing(RING.frontZ), makeRing(RING.rearZ));

  // 外の歩道と道
  add(box(OUTSIDE.xMin - 3, -sideWall - 0.03, ground - 0.15, ground, -30, 40, COLORS.sidewalk, false));
  add(box(-sideWall - 0.03, 30, ground - 0.17, ground - 0.15, -30, 40, COLORS.road, false));

  group.add(roof);
  return { group, roof };
}
