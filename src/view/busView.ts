// バスの車体と車内。寸法は config.ts と layout.ts から受け取る。
import * as THREE from 'three';
import { AISLE, BUS, DOORS, DRIVER, FARE, PARTITION, PLAIN, SOFA, STANDING, STOPS, WHEELCHAIR } from '../config';
import { endWall, leftWallParts, partitions, sideWall } from '../sim/layout';
import { buildFare } from './fareView';
import { FONT, S, fitText, sign, type Surface } from './materials';
import { box, mergeStatic, pipe } from './parts';

const { width: W, height: H, zEnd: Z } = BUS;
const SILL = 0.82; // 窓の下
const TOP = 1.9; // 窓の上
const ground = -BUS.floorAboveGround;

/** 白い文字の札 */
const label = (w: number, h: number, text: string, bg: string, fg = '#fff', light = false) =>
  sign(w, h, (c, cw, ch) => {
    c.fillStyle = bg;
    c.fillRect(0, 0, cw, ch);
    c.fillStyle = fg;
    c.font = `700 ${Math.min(ch * 0.66, (cw / text.length) * 0.92)}px ${FONT}`;
    c.fillText(text, cw / 2, ch * 0.54);
  }, light);

// ---------- 小さな部品 ----------

/** 降車ボタン。nx, nz は向き。 */
function stopButton(x: number, y: number, z: number, nx: number, nz: number) {
  const g = new THREE.Group();
  g.add(box(-0.036, 0.036, -0.055, 0.055, 0, 0.022, S.fareBox, 0.01));
  const lens = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.027, 0.014, 24), S.redPlastic.material);
  lens.rotation.x = Math.PI / 2;
  lens.position.set(0, -0.012, 0.026);
  g.add(lens);
  const t = label(0.06, 0.018, '降車ボタン', '#c8cbcd', '#17191c');
  t.position.set(0, 0.035, 0.0232);
  g.add(t);
  g.position.set(x, y, z);
  g.rotation.y = Math.atan2(nx, nz);
  return g;
}

/** 床や壁ぎわの、うすい影。角に暗さがたまる感じを出す。 */
const shadeMap = (() => {
  const c = document.createElement('canvas');
  c.width = 4;
  c.height = 64;
  const g = c.getContext('2d')!;
  const grad = g.createLinearGradient(0, 0, 0, 64);
  grad.addColorStop(0, 'rgba(0,0,0,0)');
  grad.addColorStop(0.6, 'rgba(0,0,0,0.12)');
  grad.addColorStop(1, 'rgba(0,0,0,0.42)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 4, 64);
  return new THREE.CanvasTexture(c);
})();
const shadeMat = new THREE.MeshBasicMaterial({ map: shadeMap, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });

/** 床の上に、a から b への線にそって影をつける。影は side の向きへうすくなる。 */
function floorShade(ax: number, az: number, bx: number, bz: number, sx: number, sz: number, width = 0.28) {
  const geo = new THREE.BufferGeometry();
  const y = 0.004;
  geo.setAttribute('position', new THREE.Float32BufferAttribute([ax, y, az, bx, y, bz, ax + sx * width, y, az + sz * width, bx + sx * width, y, bz + sz * width], 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1, 1, 1], 2));
  // 表が上を向くようにならべる
  const up = (bx - ax) * sz - (bz - az) * sx;
  geo.setIndex(up < 0 ? [0, 1, 2, 2, 1, 3] : [0, 2, 1, 1, 2, 3]);
  const m = new THREE.Mesh(geo, shadeMat);
  m.renderOrder = 1;
  return m;
}

const TYRE = 0.44; // タイヤの半径（仮の値）

export interface BusView {
  group: THREE.Group;
  /** 上から見るときに消す物（天井など） */
  roof: THREE.Group;
  /** 走った長さに合わせて、タイヤを回す */
  roll(length: number): void;
  /** 動くドアとタイヤ */
  leaves: THREE.Group;
  /** 1 = 開いている、0 = 閉まっている */
  setDoors(open: number): void;
  /** 前の画面。次の停留所の名前が出る */
  screen: THREE.Group;
  setNext(stop: number): void;
}

/** plain = ふつうのバス。車体、ドア、運転席は同じで、車内の床の印と仕切りがちがう */
export function buildBus(plain = false): BusView {
  const group = new THREE.Group();
  const roof = new THREE.Group();
  const add = (...m: THREE.Object3D[]) => group.add(...m);
  const top = (...m: THREE.Object3D[]) => roof.add(...m);

  const wz = (STANDING.zStart + STANDING.zEnd) / 2;
  // ---------- 床 ----------
  add(box(0, W, -0.08, -0.002, 0, Z, S.floor, 0, false));
  const mark = (x0: number, x1: number, z0: number, z1: number, y: number, s: Surface) =>
    add(box(x0, x1, y - 0.002, y, z0, z1, s, 0, false));
  if (!plain) {
    mark(AISLE.xStart, AISLE.xEnd, AISLE.zStart, AISLE.zEnd, 0, S.aisle);
    mark(STANDING.xStart, STANDING.xEnd, STANDING.zStart, STANDING.zEnd, 0, S.standing);
    mark(W - WHEELCHAIR.width, W, wz - WHEELCHAIR.length / 2, wz + WHEELCHAIR.length / 2, 0.0015, S.wheelchair);
    mark(AISLE.xEnd - 0.03, AISLE.xEnd, AISLE.zStart, AISLE.zEnd, 0.002, S.line);
    for (const z of [4.6, 8.7]) {
      const t = sign(0.6, 0.2, (c, w, h) => {
        c.fillStyle = '#3d3e42';
        c.fillRect(0, 0, w, h);
        c.fillStyle = '#efece2';
        fitText(c, 'ここは通り道です', w / 2, h * 0.32, h * 0.3, w * 0.92);
        fitText(c, '立ち止まらないでください', w / 2, h * 0.72, h * 0.21, w * 0.92);
      });
      t.rotation.x = -Math.PI / 2;
      t.position.set(AISLE.xEnd / 2, 0.003, z);
      t.receiveShadow = true;
      add(t);
    }
  }

  // ---------- 壁と窓 ----------
  const wall = (x0: number, x1: number, z0: number, z1: number, inner: 1 | -1) => {
    // 外がわは白い車体、内がわはうすいグレーの板
    const mid = inner > 0 ? x1 - 0.02 : x0 + 0.02;
    const [oa, ob, ia, ib] = inner > 0 ? [x0, mid, mid, x1] : [mid, x1, x0, mid];
    add(box(oa, ob, ground + 0.02, 0.35, z0, z1, S.bodyLow), box(oa, ob, 0.35, SILL, z0, z1, S.body));
    add(box(ia, ib, 0, SILL, z0, z1, S.wallLow));
    top(box(oa, ob, TOP, H + 0.05, z0, z1, S.body, 0, false), box(ia, ib, TOP, H, z0, z1, S.wall, 0, false));
    // 窓の柱、ゴムのふち、ガラス
    const n = z1 - z0 < 0.3 ? 0 : Math.max(1, Math.round((z1 - z0) / 1.5));
    const pw = 0.07;
    const xs = [x0 + 0.006, x1 - 0.006] as const;
    if (n === 0) {
      add(box(xs[0], xs[1], SILL, TOP, z0, z1, S.wall));
      return;
    }
    const centers = Array.from({ length: n + 1 }, (_, i) => z0 + pw / 2 + ((z1 - z0 - pw) * i) / n);
    centers.forEach((c, i) => {
      add(box(xs[0], xs[1], SILL, TOP, c - pw / 2, c + pw / 2, S.wall, 0.006));
      if (i === n) return;
      const [a, b] = [c + pw / 2, centers[i + 1] - pw / 2];
      const gx = inner > 0 ? x0 + 0.03 : x1 - 0.03;
      const r = 0.018;
      add(
        box(gx - 0.012, gx + 0.012, SILL, SILL + r, a, b, S.rubber, 0, false),
        box(gx - 0.012, gx + 0.012, TOP - r, TOP, a, b, S.rubber, 0, false),
        box(gx - 0.012, gx + 0.012, SILL, TOP, a, a + r, S.rubber, 0, false),
        box(gx - 0.012, gx + 0.012, SILL, TOP, b - r, b, S.rubber, 0, false),
        box(gx - 0.003, gx + 0.003, SILL, TOP, a, b, S.glass, 0, false),
      );
      // 上のほうだけ開く窓の、銀色のさん
      add(box(gx - 0.01, gx + 0.01, TOP - 0.32, TOP - 0.295, a, b, S.steel, 0, false));
    });
    // 窓の下のふち
    add(box(ia - (inner > 0 ? 0 : 0.015), ib + (inner > 0 ? 0.015 : 0), SILL - 0.02, SILL + 0.005, z0, z1, S.shell, 0.005));
  };
  for (const [a, b] of leftWallParts) wall(-sideWall, 0, a, b, 1);
  wall(W, W + sideWall, -endWall, Z + endWall, -1);

  // 前と後ろ。前の窓は大きい。
  const endPanel = (z0: number, z1: number, sill: number, inner: 1 | -1) => {
    const mid = inner > 0 ? z1 - 0.03 : z0 + 0.03;
    const [oa, ob, ia, ib] = inner > 0 ? [z0, mid, mid, z1] : [mid, z1, z0, mid];
    add(box(0, W, ground + 0.02, sill, oa, ob, S.body), box(0, W, 0, sill, ia, ib, S.wallLow));
    top(box(0, W, 2.0, H + 0.05, oa, ob, S.body, 0, false), box(0, W, 2.0, H, ia, ib, S.wall, 0, false));
    const gz = (z0 + z1) / 2;
    add(box(0, W, sill, 2.0, gz - 0.003, gz + 0.003, S.glass, 0, false));
    for (const x of [0, W - 0.06]) add(box(x, x + 0.06, sill, 2.0, z0, z1, S.rubber, 0, false));
  };
  endPanel(-endWall, 0, 0.72, 1);
  endPanel(Z, Z + endWall, 1.0, -1);

  // ---------- 天井 ----------
  top(box(-sideWall, W + sideWall, H + 0.02, H + 0.12, -endWall, Z + endWall, S.body, 0.03, false));
  top(box(0, W, H, H + 0.02, 0, Z, S.ceiling, 0, false));
  for (const x of [0.36, W - 0.36]) {
    top(box(x - 0.09, x + 0.09, H - 0.022, H, 0.6, Z - 0.3, S.wall, 0.008, false));
    top(box(x - 0.055, x + 0.055, H - 0.028, H - 0.018, 0.7, Z - 0.4, S.lamp, 0, false));
  }
  // エアコンのふき出し口
  for (const z of [2.6, 4.2, 6, 7.8, 9.4]) {
    top(box(W / 2 - 0.13, W / 2 + 0.13, H - 0.014, H, z - 0.2, z + 0.2, S.shell, 0.005, false));
    for (let i = -3; i <= 3; i++) top(box(W / 2 - 0.1, W / 2 + 0.1, H - 0.017, H - 0.012, z + i * 0.048 - 0.012, z + i * 0.048 + 0.012, S.rubber, 0, false));
  }

  // ---------- ドア ----------
  const leaves = new THREE.Group();
  const slides: { leaf: THREE.Group; way: number }[] = [];
  const doors: [{ zStart: number; zEnd: number }, string, number][] = [
    [DOORS.board, '乗り口', DOORS.board.zStart - 1.0],
    [DOORS.exit, '降り口', DOORS.exit.zEnd],
  ];
  for (const [d, name, leafZ] of doors) {
    top(box(-sideWall, 0, DOORS.height, H + 0.05, d.zStart, d.zEnd, S.wall, 0, false));
    add(box(-sideWall, 0, ground + 0.02, 0, d.zStart, d.zEnd, S.bodyLow));
    add(box(-sideWall, -sideWall + 0.05, 0, 0.004, d.zStart, d.zEnd, S.tactile)); // 足元の黄色い線
    const t = label(0.42, 0.13, name, name === '降り口' ? '#1c1f24' : '#e8e6df', name === '降り口' ? '#fff' : '#1c1f24', name === '降り口');
    t.rotation.y = Math.PI / 2;
    t.position.set(0.004, (DOORS.height + H) / 2, (d.zStart + d.zEnd) / 2);
    top(t);
    // ガラスのドア。閉まるときは、横へすべってから、車体のみぞに入る
    const x = -sideWall - 0.045;
    const [a, b] = [leafZ + 0.01, leafZ + 0.99];
    const f = 0.05;
    const leaf = new THREE.Group();
    leaf.add(
      box(x - 0.015, x + 0.015, -0.03, 0.06, a, b, S.plastic),
      box(x - 0.015, x + 0.015, DOORS.height - f, DOORS.height, a, b, S.plastic),
      box(x - 0.015, x + 0.015, 0.06, DOORS.height - f, a, a + f, S.plastic),
      box(x - 0.015, x + 0.015, 0.06, DOORS.height - f, b - f, b, S.plastic),
      box(x - 0.004, x + 0.004, 0.06, DOORS.height - f, a + f, b - f, S.glass, 0, false),
    );
    const moved = mergeStatic(leaf);
    leaves.add(moved);
    slides.push({ leaf: moved, way: d.zStart - leafZ });
    // ドアの横の手すり
    for (const z of [d.zStart - 0.03, d.zEnd + 0.03])
      if (Math.abs(z - 6) > 0.2) add(pipe([[0, 0.75, z], [0.05, 0.75, z], [0.05, 1.5, z], [0, 1.5, z]], 0.014, S.steel, 0.025));
  }

  // ---------- タイヤと車体の下 ----------
  // タイヤの箱がない未来の車体なので、タイヤは車体の外がわだけに見せる
  const wheels: THREE.Group[] = [];
  const road = ground - 0.15;
  const axleY = road + TYRE;
  add(box(0.15, W - 0.15, ground - 0.06, ground + 0.03, -endWall + 0.15, Z + endWall - 0.15, S.rubber, 0, false));
  for (const side of [-1, 1])
    for (const z of [2.6, 8.1]) {
      const face = side < 0 ? -sideWall : W + sideWall;
      const turn = (geo: THREE.BufferGeometry) => geo.rotateZ((-side * Math.PI) / 2);
      // 車体の、丸くくりぬいた所（黒い丸）
      const low = Math.asin((ground + 0.02 - axleY) / (TYRE + 0.07));
      const arch = new THREE.Mesh(new THREE.CircleGeometry(TYRE + 0.07, 32, low, Math.PI - 2 * low), S.rubber.material);
      arch.rotation.y = (side * Math.PI) / 2;
      arch.position.set(face + side * 0.004, axleY, z);
      add(arch, box(side < 0 ? face + 0.02 : face - 0.25, side < 0 ? face + 0.25 : face - 0.02, road + 0.005, ground + 0.02, z - 0.27, z + 0.27, S.rubber, 0, false));
      const w = new THREE.Group();
      w.add(new THREE.Mesh(turn(new THREE.CylinderGeometry(TYRE, TYRE, 0.03, 36)), S.tyre.material));
      w.add(new THREE.Mesh(turn(new THREE.CylinderGeometry(0.24, 0.27, 0.036, 28)), S.shell.material));
      w.add(new THREE.Mesh(turn(new THREE.CylinderGeometry(0.08, 0.1, 0.05, 20)), S.plastic.material));
      for (let i = 0; i < 8; i++) {
        const nut = new THREE.Mesh(turn(new THREE.CylinderGeometry(0.018, 0.018, 0.05, 8)), S.plastic.material);
        nut.position.set(0, Math.sin((i * Math.PI) / 4) * 0.165, Math.cos((i * Math.PI) / 4) * 0.165);
        w.add(nut);
      }
      const wheelAt = mergeStatic(w);
      wheelAt.position.set(face + side * 0.018, axleY, z);
      wheels.push(wheelAt);
      leaves.add(wheelAt);
    }
  // 後ろの赤いランプ
  for (const x of [0.02, W - 0.16]) add(box(x, x + 0.14, 0.5, 0.82, Z + endWall - 0.01, Z + endWall + 0.012, S.tailLamp, 0.01, false));
  const roll = (length: number) => wheels.forEach((w) => (w.rotation.x = -(length / TYRE) % (Math.PI * 2)));

  // ---------- 運転席 ----------
  add(box(DRIVER.xStart, W, 0, 0.72, 0.02, 0.42, S.plastic, 0.04));
  add(box(DRIVER.xStart + 0.1, W - 0.05, 0.7, 0.86, 0.06, 0.34, S.plastic, 0.05));
  const seatX = 1.74;
  const meter = sign(0.5, 0.13, (c, w, h) => {
    c.fillStyle = '#07090c';
    c.fillRect(0, 0, w, h);
    c.strokeStyle = '#dfe6ee';
    c.lineWidth = h * 0.03;
    for (const x of [0.25, 0.75]) {
      c.beginPath();
      c.arc(w * x, h * 0.56, h * 0.36, Math.PI * 0.8, Math.PI * 2.2);
      c.stroke();
    }
    c.fillStyle = '#fff';
    fitText(c, '0', w * 0.25, h * 0.6, h * 0.3, w * 0.22);
    c.fillText('68%', w * 0.75, h * 0.6);
  }, true);
  meter.position.set(seatX, 0.84, 0.36);
  meter.rotation.x = -0.5;
  add(meter);
  const wheel = new THREE.Group();
  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.21, 0.014, 12, 48), S.rubber.material);
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.06, 0.03, 24), S.plastic.material);
  hub.rotation.x = Math.PI / 2;
  wheel.add(rim, hub);
  for (const a of [0, 2.1, 4.2]) {
    const spoke = box(-0.012, 0.012, 0.04, 0.205, -0.008, 0.008, S.plastic, 0.004);
    spoke.rotation.z = a + Math.PI;
    wheel.add(spoke);
  }
  wheel.position.set(seatX, 0.82, 0.6);
  wheel.rotation.x = -0.95;
  add(wheel, pipe([[seatX, 0.3, 0.38], [seatX, 0.8, 0.585]], 0.022, S.plastic));
  add(box(seatX - 0.24, seatX + 0.24, 0.34, SOFA.height + 0.02, 0.88, 1.36, S.plastic, 0.04));
  add(box(seatX - 0.23, seatX + 0.23, SOFA.height, 1.12, 1.27, 1.38, S.plastic, 0.05));
  add(box(seatX - 0.13, seatX + 0.13, 1.14, 1.32, 1.29, 1.37, S.plastic, 0.04));
  add(box(seatX - 0.1, seatX + 0.1, 0, 0.34, 1.0, 1.25, S.plastic));
  // 運転席と通路のあいだの、低いとびらと透明な板
  add(box(DRIVER.xStart, DRIVER.xStart + 0.025, 0.05, 0.95, 1.25, DRIVER.zEnd - 0.03, S.partition, 0.008));
  // 次のバス停を出す画面と、運賃の表
  const nextSigns = STOPS.map((name) => sign(0.62, 0.22, (c, w, h) => {
    c.fillStyle = '#0d1a2b';
    c.fillRect(0, 0, w, h);
    c.fillStyle = '#ffd98a';
    fitText(c, '次は', w * 0.13, h * 0.3, h * 0.24, w * 0.22);
    c.fillStyle = '#fff';
    fitText(c, name, w / 2, h * 0.64, h * 0.4, w * 0.92);
  }, true));
  const screen = new THREE.Group();
  screen.add(...nextSigns);
  screen.position.set(0.5, 2.1, 0.372);
  const table = sign(0.42, 0.22, (c, w, h) => {
    c.fillStyle = '#101317';
    c.fillRect(0, 0, w, h);
    for (let i = 0; i < 8; i++) {
      const x = ((i % 4) + 0.5) * (w / 4);
      const y = i < 4 ? 0 : h / 2;
      c.fillStyle = '#8fb7e8';
      c.font = `700 ${h * 0.15}px ${FONT}`;
      c.fillText(String(i + 1), x, y + h * 0.13);
      c.fillStyle = '#fff';
      c.font = `700 ${h * 0.23}px ${FONT}`;
      c.fillText(String(Math.max(150, FARE.price + 90 - i * 30)), x, y + h * 0.34);
    }
  }, true);
  table.position.set(1.06, 2.1, 0.372);
  top(box(0.17, 0.83, 1.97, 2.23, 0.3, 0.37, S.plastic, 0.012), box(0.83, 1.29, 1.97, 2.23, 0.3, 0.37, S.plastic, 0.012), table);
  for (const x of [0.3, 0.7, 1.06]) top(pipe([[x, 2.2, 0.33], [x, H, 0.33]], 0.012));

  // ---------- 仕切りと手すり ----------
  partitions.forEach((p, i) => {
    if (i > 0 && plain) return; // 立つ場所の仕切りは、回転バスだけ
    const h = i === 0 ? 1.15 : PARTITION.height;
    add(box(p.x0, p.x1, 0.03, h, p.z0, p.z1, S.partition, 0.01));
    const z = (p.z0 + p.z1) / 2;
    if (i === 0) {
      add(box(p.x0 + 0.03, p.x1, h, 1.85, z - 0.004, z + 0.004, S.glass, 0, false));
      add(pipe([[p.x0 + 0.02, 0, z], [p.x0 + 0.02, H, z]], 0.016));
      return;
    }
    add(pipe([[p.x0 + 0.02, 0, z], [p.x0 + 0.02, H, z]], 0.017));
    add(pipe([[p.x0 + 0.02, h + 0.09, z], [p.x1 - 0.05, h + 0.09, z], [p.x1 - 0.05, h - 0.02, z]], 0.015));
    add(stopButton(p.x0 + 0.002, 1.52, z, -1, 0));
  });
  if (!plain) {
    // 右の壁の手すりと、降車ボタン
    for (const [a, b] of [[2.1, 4.7], [5.1, 6.9], [7.3, 9.9]] as const)
      add(pipe([[W, SILL + 0.1, a], [W - 0.045, SILL + 0.1, a], [W - 0.045, SILL + 0.1, b], [W, SILL + 0.1, b]], 0.013, S.steel, 0.02));
    for (const z of [2.0, 3.4, 4.8, 6, 7.2, 8.6, 10]) add(stopButton(W - 0.001, 0.72, z, -1, 0));
    for (const z of [2.6, 4.2, 7.6, 9.2]) add(stopButton(0.001, 0.72, z, 1, 0));
    // 通路の、左の壁の手すり
    for (const [a, b] of [[2.0, 4.7], [7.35, 9.9]] as const)
      add(pipe([[0, SILL + 0.1, a], [0.045, SILL + 0.1, a], [0.045, SILL + 0.1, b], [0, SILL + 0.1, b]], 0.013, S.steel, 0.02));
  } else {
    for (const z of [2.7, 4.2, 7.6, 9.1]) add(stopButton(0.001, 0.74, z, 1, 0), stopButton(W - 0.001, 0.74, z, -1, 0));
  }

  // ---------- 表示 ----------
  const priority = sign(0.5, 0.15, (c, w, h) => {
    c.fillStyle = '#f4f2ec';
    c.fillRect(0, 0, w, h);
    c.fillStyle = '#1c1f24';
    fitText(c, '優先席', w / 2, h * 0.36, h * 0.42, w * 0.92);
    fitText(c, '必要な方に席をおゆずりください', w / 2, h * 0.78, h * 0.2, w * 0.92);
  });
  priority.rotation.y = -Math.PI / 2;
  priority.position.set(W - 0.004, 2.1, 3.9);
  top(priority);
  const wheelchair = label(0.46, 0.1, '車いすの方の場所', '#f4f2ec', '#1c1f24');
  wheelchair.rotation.y = -Math.PI / 2;
  wheelchair.position.set(W - 0.004, 2.1, wz);
  if (!plain) top(wheelchair);

  // ---------- 運賃の機械、角の影 ----------
  add(buildFare(plain ? PLAIN : FARE));
  add(
    floorShade(0, DRIVER.zEnd, 0, DOORS.board.zStart, 1, 0),
    floorShade(0, DOORS.exit.zEnd, 0, Z, 1, 0),
    floorShade(0, 0, 0, DRIVER.zEnd, 1, 0),
    floorShade(W, STANDING.zStart, W, STANDING.zEnd, -1, 0),
    ...(plain ? [] : [floorShade(STANDING.xStart, partitions[1].z1, W, partitions[1].z1, 0, 1), floorShade(STANDING.xStart, partitions[2].z0, W, partitions[2].z0, 0, -1)]),
    floorShade(0, Z, W, Z, 0, -1),
  );

  group.add(roof);
  const setDoors = (open: number) => {
    const k = 1 - open;
    const slide = Math.min(1, k / 0.85);
    const smooth = slide * slide * (3 - 2 * slide);
    for (const { leaf, way } of slides) leaf.position.set(Math.max(0, (k - 0.85) / 0.15) * 0.05, 0, smooth * way);
  };
  const setNext = (stop: number) => nextSigns.forEach((m, i) => (m.visible = i === stop % STOPS.length));
  return { group, roof, leaves, roll, setDoors, screen, setNext };
}
