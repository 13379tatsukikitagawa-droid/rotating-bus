// 回る席：前は2人がけの席、後ろは長丸のソファー。真ん中は荷物おき場。
import * as THREE from 'three';
import { BENCH, BUS, CROWD, LUGGAGE, RING, RINGS, SOFA } from '../config';
import type { Lamp } from '../sim/game';
import { luggageSlots } from '../sim/luggage';
import { makeRandom } from '../sim/random';
import { lapLength, outerRadius, ringCenterZ, seatPose, straightLength } from '../sim/ring';
import { seatRail } from '../sim/seats';
import { S, fitText, sign, surface, FONT } from './materials';
import { cut } from './quality';
import { box, extrudeUp, mergeStatic, pipe } from './parts';

const lampColors: Record<Lamp, number> = { idle: 0xf4f6ff, wait: 0xf4f6ff, moving: 0xff8a1f, stand: 0x35d07a };

function ringShape(z: number, r: number) {
  const h = straightLength / 2;
  const s = new THREE.Shape();
  s.absarc(RING.centerX, z + h, r, 0, Math.PI, false);
  s.absarc(RING.centerX, z - h, r, Math.PI, Math.PI * 2, false);
  s.closePath();
  return s;
}
function band(z: number, outer: number, inner: number) {
  const s = ringShape(z, outer);
  s.holes.push(new THREE.Path(ringShape(z, inner).getPoints(40)));
  return s;
}

// ---------- 後ろ：つながった長丸のソファー ----------

/** 断面 [中心線からの距離, 高さ, ふくらみ]。荷物おき場の内側から、足元まで。 */
function profile(wellR: number, backR: number): [number, number, number][] {
  const { frontR, footR, height: h, backTop: t } = SOFA;
  return [
    [wellR, 0.4, 0], [wellR, t - 0.05, 0], [wellR + 0.006, t - 0.015, 0], [(wellR + backR) / 2, t, 0.2],
    [backR - 0.004, t - 0.015, 0.6], [backR + 0.004, t - 0.06, 1], [backR + 0.006, t - 0.18, 1], [backR + 0.004, h + 0.12, 1],
    [backR + 0.004, h + 0.03, 0.6], [backR + 0.02, h + 0.004, 0.4], [backR + 0.1, h, 0.9], [(backR + frontR) / 2 + 0.04, h + 0.002, 1],
    [frontR - 0.05, h - 0.002, 0.9], [frontR - 0.012, h - 0.018, 0.6], [frontR, h - 0.05, 0.6], [frontR - 0.008, h - 0.1, 0.5],
    [frontR - 0.035, h - 0.13, 0], [footR, h - 0.14, 0],
  ];
}

const fabric = S.seat.material.clone();
fabric.vertexColors = true;
fabric.side = THREE.DoubleSide;

/** 1つながりのソファー。じゃばらのように曲がりながら回る。 */
class Sofa {
  group = new THREE.Group();
  private line: [number, number, number][];
  private mesh: THREE.Mesh;
  private seams: THREE.InstancedMesh;
  private per = cut(20, 0.6, 12); // 1人ぶんの細かさ
  private cz: number;
  private pitch: number;

  constructor(private ring: number) {
    const r = RINGS[ring];
    this.cz = ringCenterZ(r.zStart);
    this.pitch = lapLength(r.rail) / r.seats;
    this.line = profile(r.wellR, r.backR);
    const cols = this.line.length;
    const uv: number[] = [];
    const col: number[] = [];
    const idx: number[] = [];
    let v = 0;
    const vs = this.line.map((p, i) => (v += i ? Math.hypot(p[0] - this.line[i - 1][0], p[1] - this.line[i - 1][1]) : 0));
    for (let seat = 0; seat < r.seats; seat++)
      for (let k = 0; k <= this.per; k++)
        for (let j = 0; j < cols; j++) {
          uv.push((seat + k / this.per) * 1.6, vs[j] * 2.8);
          const shade = seat % 2 ? 0.72 : 1; // 1人ぶんごとに、色の濃さを変える
          col.push(shade, shade, shade);
          if (k && j) {
            const q = (seat * (this.per + 1) + k) * cols + j;
            idx.push(q, q - 1, q - cols, q - 1, q - cols - 1, q - cols);
          }
        }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(uv.length * 1.5), 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    geo.setIndex(idx);
    this.mesh = new THREE.Mesh(geo, fabric);
    this.mesh.castShadow = this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false;

    // となりの人との間の、ぬい目のひも
    const pts = this.line.slice(3, 16).map(([a, y]) => new THREE.Vector3(0, y, a));
    this.seams = new THREE.InstancedMesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), cut(40, 0.6, 16), 0.005, cut(6, 0.7, 4)), S.piping.material, r.seats);
    this.seams.frustumCulled = false;
    this.group.add(this.mesh, this.seams);
    this.update(0);
  }

  update(offset: number) {
    const { rail, seats } = RINGS[this.ring];
    const pos = this.mesh.geometry.getAttribute('position');
    const m = new THREE.Matrix4();
    let n = 0;
    for (let seat = 0; seat < seats; seat++) {
      const s0 = seatRail(this.ring, seat, offset) - this.pitch / 2;
      const e = seatPose(s0, this.cz, rail);
      m.makeRotationY(Math.atan2(e.nx, e.nz)).setPosition(e.x, 0, e.z);
      this.seams.setMatrixAt(seat, m);
      for (let k = 0; k <= this.per; k++) {
        const p = seatPose(s0 + (k / this.per) * this.pitch, this.cz, rail);
        // 1人ぶんの中に、たて3本のふくらみ
        const puff = 0.011 * Math.abs(Math.sin((k / this.per) * Math.PI * 3)) ** 0.6;
        this.line.forEach(([r, y, bulge], j) => {
          const a = this.line[Math.max(0, j - 1)];
          const b = this.line[Math.min(this.line.length - 1, j + 1)];
          const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
          const rr = r - ((b[1] - a[1]) / len) * puff * bulge;
          pos.setXYZ(n++, p.x + p.nx * rr, y + ((b[0] - a[0]) / len) * puff * bulge, p.z + p.nz * rr);
        });
      }
    }
    pos.needsUpdate = true;
    this.mesh.geometry.computeVertexNormals();
    this.seams.instanceMatrix.needsUpdate = true;
  }
}

// ---------- 前：2人がけの席 ----------

/** 角の丸い四角（x は左右、y は外向き）。外がわの角を大きく丸める。 */
function padShape(x0: number, x1: number, y0: number, y1: number, cx0: number, cx1: number) {
  const s = new THREE.Shape();
  const i = 0.012;
  s.moveTo(x0 + i, y0);
  s.lineTo(x1 - i, y0);
  s.quadraticCurveTo(x1, y0, x1, y0 + i);
  s.lineTo(x1, y1 - cx1);
  s.quadraticCurveTo(x1, y1, x1 - cx1, y1);
  s.lineTo(x0 + cx0, y1);
  s.quadraticCurveTo(x0, y1, x0, y1 - cx0);
  s.lineTo(x0, y0 + i);
  s.quadraticCurveTo(x0, y0, x0 + i, y0);
  return s;
}

function makeBench(lamp: THREE.Material): THREE.Group {
  const g = new THREE.Group();
  const { half: H, innerR, frontR, backTop } = BENCH;
  const { height: h } = SOFA;
  const backR = RINGS[0].backR;
  // 背中の板と、足もと
  g.add(extrudeUp(padShape(-H, H, innerR, innerR + 0.022, 0.006, 0.006), 0.3, backTop - 0.015, S.shell, 0.006));
  g.add(extrudeUp(padShape(-H + 0.01, H - 0.01, innerR + 0.01, frontR - 0.02, 0.08, 0.08), h - 0.105, h - 0.07, S.shell, 0.008));
  g.add(extrudeUp(padShape(-H + 0.1, H - 0.1, 0.17, 0.42, 0.05, 0.05), 0.02, h - 0.1, S.plastic, 0.01));
  for (const s of [-1, 1]) {
    const [a, b] = s < 0 ? [-H, -0.004] : [0.004, H];
    const round: [number, number] = s < 0 ? [0.1, 0.035] : [0.035, 0.1];
    // すわる面、背もたれ、頭のほうの白い帯
    g.add(extrudeUp(padShape(a, b, backR - 0.02, frontR, ...round), h - 0.085, h, S.seat, 0.028));
    g.add(extrudeUp(padShape(a, b, innerR + 0.018, backR, 0.012, 0.012), h - 0.04, backTop, S.seat, 0.02));
    g.add(box(a + 0.05, b - 0.05, backTop - 0.012, backTop + 0.004, innerR + 0.004, backR - 0.012, S.shell, 0.006));
    // 外がわのひじかけ
    const x = s * (H - 0.016);
    g.add(pipe([[x, h - 0.08, innerR + 0.05], [x, h + 0.2, innerR + 0.06], [x, h + 0.2, 0.42], [x, h - 0.07, 0.45]], 0.013, S.steel, 0.045));
  }
  const strip = box(-H + 0.1, H - 0.1, h - 0.1, h - 0.082, frontR - 0.018, frontR - 0.008, S.line, 0.003, false);
  strip.material = lamp;
  g.add(strip);
  return mergeStatic(g);
}

// ---------- 荷物 ----------

export function makeBag(id: number, skin: ReturnType<typeof surface>, halfWidth: number, rand: () => number): THREE.Group {
  const g = new THREE.Group();
  const h = LUGGAGE.bag.height * (0.78 + rand() * 0.22);
  const d = LUGGAGE.bag.depth * (0.82 + rand() * 0.18);
  const w = Math.min(LUGGAGE.bag.width * (0.88 + rand() * 0.12), halfWidth * 2 - 0.02);
  const tote = id % 3 === 1;
  g.add(box(-w / 2, w / 2, 0, h, -d / 2, d / 2, skin, tote ? 0.018 : 0.045));
  if (!tote) g.add(box(-w * 0.36, w * 0.36, 0.04, h * 0.5, d / 2 - 0.02, d / 2 + 0.008, skin, 0.012));
  const hw = tote ? 0.07 : 0.035;
  const top = h + (tote ? 0.075 : 0.045);
  g.add(pipe([[-hw, h - 0.012, 0], [-hw, top, 0], [hw, top, 0], [hw, h - 0.012, 0]], 0.0065, S.belt, 0.025));
  return g;
}

/** かばんの絵 */
function bagIcon(c: CanvasRenderingContext2D, x: number, y: number, s: number) {
  c.beginPath();
  c.roundRect(x - s * 0.4, y - s * 0.22, s * 0.8, s * 0.62, s * 0.1);
  c.fill();
  c.lineWidth = s * 0.1;
  c.beginPath();
  c.arc(x, y - s * 0.2, s * 0.2, Math.PI, 0);
  c.stroke();
}

export interface RingsView {
  /** 動かない台、荷物おき場、手すり */
  base: THREE.Group;
  /** 動く席 */
  moving: THREE.Group;
  /** ほかの人の荷物（動かないもの） */
  bags: THREE.Group;
  /** 降りる人の荷物。棚の番号から引く */
  ownBags: Map<number, THREE.Object3D>;
  /** これから荷物を置く人のための、新しい荷物 */
  newBag(i: number): THREE.Object3D;
  /** 自分の荷物 */
  myBag: THREE.Group;
  setOffset(ring: number, offset: number): void;
  setLamp(ring: number, lamp: Lamp): void;
}

export function buildRings(movingSlots: Set<number>): RingsView {
  const base = new THREE.Group();
  const moving = new THREE.Group();
  const bags = new THREE.Group();
  const ownBags = new Map<number, THREE.Object3D>();
  const rand = makeRandom(CROWD.seed + 9);
  const lamps = RINGS.map(() => new THREE.MeshBasicMaterial({ color: lampColors.idle, toneMapped: false }));
  const cloth = (c: number) => surface(c, 0.82, { bumpMap: S.wallLow.material.bumpMap, bumpScale: 0.5 }, 4);
  const colors = [0x2b2d31, 0x6a4c36, 0x47503c, 0x7a383d, 0x9a8c76, 0x5d6066, 0xb4a184].map(cloth);

  RINGS.forEach(({ zStart, wellR, kind }, ring) => {
    const cz = ringCenterZ(zStart);
    base.add(extrudeUp(ringShape(cz, outerRadius), 0, 0.014, S.steel, 0, 40)); // 銀色のふち
    base.add(extrudeUp(ringShape(cz, outerRadius - 0.012), 0, 0.02, S.footPlate, 0, 40));
    if (kind === 'sofa') {
      base.add(extrudeUp(ringShape(cz, SOFA.footR), 0.02, SOFA.height - 0.12, S.plastic, 0, 40));
      const strip = extrudeUp(band(cz, SOFA.frontR - 0.03, SOFA.frontR - 0.045), SOFA.height - 0.152, SOFA.height - 0.132, S.line, 0, 40);
      strip.material = lamps[ring];
      strip.castShadow = false;
      base.add(strip);
    } else {
      // 2人がけのほうは、荷物おき場に自分の壁をつける
      base.add(extrudeUp(band(cz, wellR, wellR - 0.008), 0.02, 0.8, S.wall, 0, 40));
    }
    // 荷物をおく台と、しきり
    base.add(extrudeUp(ringShape(cz, wellR - 0.004), LUGGAGE.floorY - 0.02, LUGGAGE.floorY, S.wall, 0, 40));
    const slots = luggageSlots(ring);
    for (const s of slots.slice(1)) {
      const w = wellR - 0.008;
      const z = s.z - LUGGAGE.pitch / 2;
      base.add(box(s.x - w, s.x + w, LUGGAGE.floorY, 0.74, z - 0.003, z + 0.003, S.shell, 0.002));
    }

    // 荷物の上の、動かない手すり。番号の札をつける。
    const e = straightLength / 2 + 0.06;
    const y = 1.62;
    const x = RING.centerX;
    base.add(pipe([[x, BUS.height, cz - e], [x, y, cz - e], [x, y, cz + e], [x, BUS.height, cz + e]], 0.016, S.steel, 0.09));
    const length = LUGGAGE.slots * LUGGAGE.pitch;
    base.add(box(x - 0.006, x + 0.006, y + 0.03, y + 0.17, cz - length / 2, cz + length / 2, S.plastic, 0.004));
    for (const side of [-1, 1]) {
      const strip = sign(length, 0.136, (c, w, h) => {
        c.fillStyle = '#25282c';
        c.fillRect(0, 0, w, h);
        c.fillStyle = c.strokeStyle = '#f4f2ec';
        bagIcon(c, w / 2 - h * 1.12, h * 0.23, h * 0.34);
        fitText(c, '荷物おき場', w / 2 + h * 0.1, h * 0.24, h * 0.3, w * 0.4);
        slots.forEach((_, i) => {
          // 通路側から見ると、左が前。窓側から見ると、左が後ろ。
          const n = side < 0 ? i + 1 : LUGGAGE.slots - i;
          const cx = ((i + 0.5) * w) / LUGGAGE.slots;
          c.fillStyle = '#f4f2ec';
          c.beginPath();
          c.arc(cx, h * 0.69, h * 0.23, 0, Math.PI * 2);
          c.fill();
          c.fillStyle = '#1c1f24';
          c.font = `700 ${h * 0.3}px ${FONT}`;
          c.fillText(String(n), cx, h * 0.715);
        });
      });
      strip.rotation.y = (side * Math.PI) / 2;
      strip.position.set(x + side * 0.0075, y + 0.1, cz);
      base.add(strip);
    }

    slots.forEach((s, i) => {
      const id = ring * 10 + i;
      if ((LUGGAGE.emptySlots as readonly number[]).includes(id)) return;
      const bag = makeBag(id, colors[(id * 3 + ring) % colors.length], s.halfWidth, rand);
      if (movingSlots.has(id)) return void ownBags.set(id, mergeStatic(bag));
      bag.position.set(s.x, LUGGAGE.floorY, s.z);
      bag.rotation.z = (rand() - 0.5) * 0.05;
      bags.add(bag);
    });
  });

  const sofa = new Sofa(1);
  moving.add(sofa.group);
  const benches = Array.from({ length: BENCH.count }, () => makeBench(lamps[0]));
  moving.add(...benches);
  const setOffset = (ring: number, offset: number) => {
    if (RINGS[ring].kind === 'sofa') return sofa.update(offset);
    benches.forEach((b, j) => {
      const p = seatPose(seatRail(0, j * 2, offset), ringCenterZ(RINGS[0].zStart), RINGS[0].rail);
      b.position.set(p.x, 0, p.z);
      b.rotation.y = Math.atan2(p.nx, p.nz);
    });
  };
  setOffset(0, 0);

  // 自分の荷物は、すぐ見分けられる明るい色にする（目立つ色は席の青だけ）
  const myBag = mergeStatic(makeBag(0, cloth(0xd8c9a8), 0.13, () => 0.6));
  return {
    base: mergeStatic(base),
    moving,
    bags: mergeStatic(bags),
    ownBags,
    newBag: (i) => mergeStatic(makeBag(i, colors[(i * 2 + 1) % colors.length], 0.12, rand)),
    myBag,
    setOffset,
    setLamp: (ring, lamp) => lamps[ring].color.setHex(lampColors[lamp]),
  };
}
