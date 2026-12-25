// 人形を1体作る。身長1.7mの体を作ってから、身長に合わせて大きさを変える。
// 向き：+z が前、+y が上、+x がその人の左手がわ。顔の細かい部分は作らない。
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RINGS, SOFA } from '../config';
import { cut } from './quality';

type P = [number, number, number];
type R = number | [number, number];

export type Top = 'coat' | 'down' | 'blazer' | 'suit' | 'hoodie' | 'knit' | 'uniform';
export type Hair = 'short' | 'bob' | 'long' | 'bun' | 'pony' | 'knitCap' | 'cap' | 'thin';
export type Bag = 'none' | 'tote' | 'brief' | 'backpack' | 'lap' | 'shoulder';
export type Arm = 'hang' | 'phone' | 'hold' | 'lap' | 'wheel';

export interface Look {
  height: number;
  /** 体の太さ。1がふつう */
  build: number;
  top: Top;
  topColor: number;
  inner: number;
  bottom: 'pants' | 'skirt';
  bottomColor: number;
  hair: Hair;
  hairColor: number;
  skin: number;
  bag: Bag;
  bagColor: number;
  shoes: number;
  scarf?: number;
  mask: boolean;
  left: Arm;
  right: Arm;
  /** つり革などをつかむ場所（人形から見た位置、メートル） */
  grip?: P;
  /** 頭のかたむき。スマホを見る人は下を向く */
  nod: number;
  turn: number;
  /** ひざをそろえる（1がふつう） */
  legs?: number;
  /** 自分の体を見下ろすとき用に、頭と首を作らない */
  headless?: boolean;
}

export const HIP = 0.88; // 身長1.7のときの、足のつけねの高さ

/** 骨の番号。x が＋のほうが左。 */
export const BONE = { body: 0, head: 1, thigh: [2, 5], shin: [3, 6], foot: [4, 7], upper: [8, 10], fore: [9, 11], item: [12, 13] } as const;
export const KNEE = 0.48;
export const ANKLE = 0.08;
export const ARM = [0.27, 0.24] as const;
export const shoulderAt = (look: Look, s: number): P => [
  s * (0.155 * look.build + (look.top === 'down' ? 0.011 : look.top === 'coat' || look.top === 'hoodie' ? 0.005 : 0)),
  HIP + 0.465,
  -0.004,
];
/** 頂点ごとの [骨, 重み] */
type Skin = (x: number, y: number, z: number) => [number, number][];
const step = (a: number, b: number, v: number) => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

const mix = (a: number, b: number, t: number) => a + (b - a) * t;

class Builder {
  parts: THREE.BufferGeometry[] = [];
  /** 骨組みを入れるとき、今作っている部分がどの骨につくか */
  skin: Skin | null = null;
  /** 最後に作った管の、輪切りの一覧（服のかざりを表面にそわせるため） */
  slices: { y: number; z: number; rx: number; rz: number }[] = [];

  add(geo: THREE.BufferGeometry, color: number, smooth = false) {
    // smooth = 肌や髪。布のざらざらをつけない
    if (smooth) (geo.getAttribute('uv').array as Float32Array).fill(0);
    if (!geo.index) geo.setIndex(Array.from({ length: geo.getAttribute('position').count }, (_, i) => i));
    const n = geo.getAttribute('position').count;
    const c = new THREE.Color(color);
    const data = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) c.toArray(data, i * 3);
    geo.setAttribute('color', new THREE.BufferAttribute(data, 3));
    if (this.skin) {
      const p = geo.getAttribute('position');
      const bones = new Uint16Array(n * 4);
      const weights = new Float32Array(n * 4);
      for (let i = 0; i < n; i++)
        this.skin(p.getX(i), p.getY(i), p.getZ(i)).forEach(([bone, w], j) => {
          bones[i * 4 + j] = bone;
          weights[i * 4 + j] = w;
        });
      geo.setAttribute('skinIndex', new THREE.BufferAttribute(bones, 4));
      geo.setAttribute('skinWeight', new THREE.BufferAttribute(weights, 4));
    }
    this.parts.push(geo);
    return geo;
  }

  /** 点をなめらかにつないだ、太さの変わる管。はしは丸く閉じる。 */
  tube(points: P[], radii: R[], color: number, rings = 10, seg = 12, ripple = 0, smooth = false) {
    const bumps = rings / 4; // もこもこの数は、分け方をへらしても変えない
    rings = cut(rings, ripple ? 0.75 : 0.55, 3);
    seg = cut(seg, 0.6, 6);
    const curve = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)), false, 'centripetal');
    const rad = (t: number): [number, number] => {
      const f = t * (radii.length - 1);
      const i = Math.min(radii.length - 2, Math.floor(f));
      const get = (r: R): [number, number] => (typeof r === 'number' ? [r, r] : r);
      const a = get(radii[i]);
      const b = get(radii[i + 1]);
      const k = f - i;
      const s = k * k * (3 - 2 * k);
      return [mix(a[0], b[0], s), mix(a[1], b[1], s)];
    };
    interface Ring { c: THREE.Vector3; t: THREE.Vector3; r: [number, number] }
    const list: Ring[] = [];
    const at = (t: number) => curve.getPoint(t);
    const dir = (t: number) => curve.getTangent(t).normalize();
    const cap = (t: number, sign: number): Ring[] =>
      (cut(3, 0.7, 2) === 3 ? [1, 0.75, 0.4] : [1, 0.6]).map((k) => {
        const r = rad(t);
        const depth = Math.min(r[0], r[1]) * 0.7;
        const d = dir(t);
        const s = Math.sqrt(1 - k * k * 0.999);
        return { c: at(t).addScaledVector(d, sign * depth * k), t: d, r: [r[0] * s, r[1] * s] };
      });
    list.push(...cap(0, -1));
    for (let i = 0; i <= rings; i++) {
      const t = i / rings;
      const r = rad(t);
      const w = ripple ? 1 + ripple * Math.abs(Math.sin(t * Math.PI * bumps)) - ripple * 0.5 : 1;
      list.push({ c: at(t), t: dir(t), r: [r[0] * w, r[1] * w] });
    }
    list.push(...cap(1, 1).reverse());

    this.slices = list.map((r) => ({ y: r.c.y, z: r.c.z, rx: r.r[0], rz: r.r[1] }));

    const pos: number[] = [];
    const uv: number[] = [];
    const idx: number[] = [];
    let along = 0;
    list.forEach((ring, i) => {
      if (i) along += ring.c.distanceTo(list[i - 1].c);
      const u = new THREE.Vector3(1, 0, 0).addScaledVector(ring.t, -ring.t.x);
      if (u.lengthSq() < 0.05) u.set(0, 1, 0).addScaledVector(ring.t, -ring.t.y);
      u.normalize();
      const v = u.clone().cross(ring.t);
      for (let a = 0; a <= seg; a++) {
        const th = (a / seg) * Math.PI * 2;
        const q = ring.c.clone().addScaledVector(u, Math.cos(th) * ring.r[0]).addScaledVector(v, Math.sin(th) * ring.r[1]);
        pos.push(q.x, q.y, q.z);
        uv.push((a / seg) * 4, along * 8);
      }
      if (i)
        for (let a = 0; a < seg; a++) {
          const n = seg + 1;
          const p0 = (i - 1) * n + a;
          idx.push(p0, p0 + n, p0 + 1, p0 + 1, p0 + n, p0 + n + 1);
        }
    });
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    // 管のつなぎ目が見えないように、両はしの向きをそろえる
    const nrm = geo.getAttribute('normal');
    const v1 = new THREE.Vector3();
    const v2 = new THREE.Vector3();
    for (let i = 0; i < list.length; i++) {
      const a = i * (seg + 1);
      v1.fromBufferAttribute(nrm, a).add(v2.fromBufferAttribute(nrm, a + seg)).normalize();
      nrm.setXYZ(a, v1.x, v1.y, v1.z);
      nrm.setXYZ(a + seg, v1.x, v1.y, v1.z);
    }
    return this.add(geo, color, smooth);
  }

  /** 胴の前の面にぴったりそう、うすい布。rows は [高さ, 左はし, 右はし] */
  patch(slices: Builder['slices'], rows: [number, number, number][], color: number, off = 0.003, cols = 4) {
    const pos: number[] = [];
    const uv: number[] = [];
    const idx: number[] = [];
    const n = cut(18, 0.5, 6);
    for (let i = 0; i <= n; i++) {
      const f = (i / n) * (rows.length - 1);
      const j = Math.min(rows.length - 2, Math.floor(f));
      const [y, x0, x1] = [0, 1, 2].map((q) => mix(rows[j][q], rows[j + 1][q], f - j));
      let s = 0;
      while (s < slices.length - 2 && slices[s + 1].y < y) s++;
      const [a, b] = [slices[s], slices[s + 1]];
      const t = Math.min(1, Math.max(0, (y - a.y) / (b.y - a.y || 1)));
      for (let c = 0; c <= cols; c++) {
        const x = mix(x0, x1, c / cols);
        const e = Math.sqrt(Math.max(0, 1 - (x / mix(a.rx, b.rx, t)) ** 2));
        pos.push(x, y, mix(a.z, b.z, t) + mix(a.rz, b.rz, t) * e + off);
        uv.push(x * 8, y * 8);
        if (i && c) {
          const q = i * (cols + 1) + c;
          const up = q - cols - 1;
          idx.push(up, q, up - 1, up - 1, q, q - 1);
        }
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    return this.add(geo, color);
  }

  box(w: number, h: number, d: number, at: P, color: number, round = 0.02, rot: P = [0, 0, 0]) {
    const geo = new RoundedBoxGeometry(w, h, d, cut(2, 0.5, 1), Math.min(round, w / 2.1, h / 2.1, d / 2.1));
    geo.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(...rot)));
    geo.translate(...at);
    return this.add(geo, color);
  }
}

/** ひじの位置：肩と手の位置から計算する */
export function elbow(shoulder: THREE.Vector3, hand: THREE.Vector3, hint: THREE.Vector3, L1 = 0.27, L2 = 0.24) {
  const d = hand.clone().sub(shoulder);
  const len = Math.min(d.length(), L1 + L2 - 0.004);
  d.normalize();
  hand.copy(shoulder).addScaledVector(d, len);
  const a = (L1 * L1 - L2 * L2 + len * len) / (2 * len);
  const h = Math.sqrt(Math.max(0, L1 * L1 - a * a));
  const side = hint.clone().addScaledVector(d, -hint.dot(d)).normalize();
  return shoulder.clone().addScaledVector(d, a).addScaledVector(side, h);
}

function head(b: Builder, look: Look, neckY: number, leanZ: number) {
  const before = b.parts.length;
  const cy = 0.135; // 首の上から、頭の中心まで
  // 頭：あごへ向かって細くする
  const skull = new THREE.SphereGeometry(1, cut(24, 0.7, 8), cut(18, 0.7, 8));
  const p = skull.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    const [x, y, z] = [p.getX(i), p.getY(i), p.getZ(i)];
    const t = Math.max(0, -y);
    const jaw = 1 - 0.3 * t * t;
    // 鼻のふくらみ
    const nose = Math.exp(-((x * 5.5) ** 2) - ((y + 0.12) * 5) ** 2) * (z > 0 ? 0.16 : 0);
    p.setXYZ(i, x * 0.077 * jaw, y * 0.114, (z * (1 - 0.12 * t) + nose) * 0.093 + t * 0.008);
  }
  skull.translate(0, cy, 0.005);
  skull.computeVertexNormals();
  b.add(skull, look.skin, true);
  // 目だけの、かんたんな顔
  for (const s of [-1, 1]) {
    const dot = new THREE.SphereGeometry(1, cut(10, 0.7, 6), cut(8, 0.7, 5));
    dot.scale(0.0072, 0.0095, 0.004);
    dot.rotateY(s * 0.33);
    dot.translate(s * 0.029, cy + 0.004, 0.0925);
    b.add(dot, 0x2a211d, true);
    b.box(0.021, 0.0042, 0.005, [s * 0.03, cy + 0.026, 0.0905], look.hair === 'thin' ? 0x7d7872 : look.hairColor, 0.002, [0, s * 0.35, s * -0.08]);
  }
  for (const s of [-1, 1]) {
    const ear = new THREE.SphereGeometry(1, 8, 8);
    ear.scale(0.012, 0.03, 0.019);
    ear.translate(s * 0.078, cy - 0.012, -0.004);
    b.add(ear, look.skin, true);
  }
  if (look.mask) {
    const mask = new THREE.SphereGeometry(1, 16, 8, Math.PI * 0.13, Math.PI * 0.74, Math.PI * 0.5, Math.PI * 0.32);
    const q = mask.getAttribute('position');
    for (let i = 0; i < q.count; i++) {
      const y = q.getY(i);
      const t = Math.max(0, -y);
      const mid = Math.max(0, 1 - Math.abs(q.getX(i)) * 1.8);
      q.setXYZ(i, q.getX(i) * 0.082 * (1 - 0.28 * t * t), y * 0.114, (q.getZ(i) * (1 - 0.1 * t) + mid * 0.09 * (1 - t * 0.8)) * 0.098 + t * 0.008);
    }
    mask.translate(0, cy - 0.004, 0.005);
    mask.computeVertexNormals();
    b.add(mask, 0xf2f3f4, true);
  }

  // 髪：頭より少し大きい球の、顔の部分だけをへこませる
  const capHair = (size: number, front: number, back: number, color: number, y = 0.012) => {
    const g = new THREE.SphereGeometry(1, cut(32, 0.65, 8), cut(24, 0.65, 8));
    const q = g.getAttribute('position');
    const step = (a: number, c: number, v: number) => {
      const t = Math.min(1, Math.max(0, (v - a) / (c - a)));
      return t * t * (3 - 2 * t);
    };
    for (let i = 0; i < q.count; i++) {
      const [x, yy, z] = [q.getX(i), q.getY(i), q.getZ(i)];
      // 生えぎわ：前は高く、横は耳の上、後ろは首まで
      const line = mix(back, front, step(-0.35, 0.55, z)) - (z > 0.1 && Math.abs(x) > 0.62 ? 0.28 : 0);
      const k = mix(0.82, 1, step(line - 0.09, line + 0.09, yy)) * size;
      q.setXYZ(i, x * 0.084 * k, yy * 0.119 * k, z * 0.101 * k);
    }
    g.translate(0, cy + y, -0.002);
    g.computeVertexNormals();
    b.add(g, color, true);
  };
  const h = look.hair;
  const hc = look.hairColor;
  if (h === 'thin') capHair(1.0, 0.72, -0.35, hc, 0.004);
  else capHair(h === 'short' || h === 'cap' || h === 'knitCap' ? 1.05 : 1.08, 0.42, h === 'short' ? -0.62 : -0.8, hc);
  if (h === 'bob') b.tube([[0, cy + 0.02, -0.03], [0, cy - 0.06, -0.032], [0, cy - 0.125, -0.026]], [[0.09, 0.076], [0.097, 0.08], [0.088, 0.066]], hc, 8, 18, 0, true);
  if (h === 'long') b.tube([[0, cy + 0.02, -0.03], [0, cy - 0.1, -0.05], [0, cy - 0.22, -0.082], [0, cy - 0.33, -0.095]], [[0.088, 0.072], [0.092, 0.06], [0.09, 0.034], [0.07, 0.018]], hc, 10, 18, 0, true);
  if (h === 'bun') b.tube([[0, cy + 0.075, -0.1], [0, cy + 0.078, -0.115]], [0.036, 0.034], hc, 3, 14, 0, true);
  if (h === 'pony') b.tube([[0, cy + 0.045, -0.095], [0, cy + 0.02, -0.145], [0, cy - 0.08, -0.15], [0, cy - 0.17, -0.135]], [0.02, 0.032, 0.028, 0.01], hc, 9, 12, 0, true);
  if (h === 'knitCap') {
    capHair(1.17, 0.3, 0.02, look.scarf ?? 0x5b5e63, 0.02);
    b.tube([[0, cy + 0.03, -0.002], [0, cy + 0.062, -0.004]], [[0.096, 0.113], [0.094, 0.111]], look.scarf ?? 0x5b5e63, 3, 28);
  }
  if (h === 'cap') {
    capHair(1.14, 0.4, 0.3, 0x23262b, 0.02);
    b.tube([[0, cy + 0.052, -0.002], [0, cy + 0.072, -0.004]], [[0.091, 0.108], [0.091, 0.108]], 0x15171a, 2, 28);
    b.box(0.13, 0.008, 0.07, [0, cy + 0.045, 0.115], 0x15171a, 0.004, [0.25, 0, 0]);
  }
  // 頭ごと、うつむく・横を向く
  const m = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(look.nod, look.turn, 0, 'YXZ'));
  m.setPosition(0, neckY, leanZ);
  for (const g of b.parts.slice(before)) g.applyMatrix4(m);
}

/** 頭と首だけ。首のつけねが中心。すわっている人の顔を、こちらへ向けるために使う */
export function buildHead(look: Look): THREE.BufferGeometry {
  const b = new Builder();
  b.tube([[0, -0.065, -0.008], [0, 0.035, 0]], [0.05, 0.047], look.skin, 4, 14, 0, true);
  head(b, { ...look, nod: 0, turn: 0 }, 0, 0);
  const geo = mergeGeometries(b.parts)!;
  const k = look.height / 1.7;
  geo.scale(k, k, k);
  return geo;
}
/** すわっている人の、首のつけねの高さ */
export const seatedNeck = (look: Look) => SOFA.height + 0.085 + (0.585 * look.height) / 1.7;

/** 座った人のひざや足の位置。座席の寸法（輪の中心線からの距離）に合わせる。 */
const sitR = RINGS[1].rail; // 腰の中心
const sitKnee = 0.655 - sitR;
const sitHeel = 0.545 - sitR;

export function buildPerson(look: Look, seated: boolean, wheel = false, rig = false): THREE.BufferGeometry {
  const b = new Builder();
  const only = (bone: number): Skin => () => [[bone, 1]];
  const use = (skin: Skin) => (b.skin = rig ? skin : null);
  /** すその布は、左右のももにゆるくついて行く */
  const hem: Skin = (x, y) => {
    const w = step(0, -0.3, y - HIP) * 0.85;
    const left = step(-0.07, 0.07, x);
    return [[BONE.body, 1 - w], [BONE.thigh[0], w * left], [BONE.thigh[1], w * (1 - left)]];
  };
  const k = look.height / 1.7;
  const w = look.build;
  // 座ると、腰の高さは座席で決まる（大きさを変えたあとに合うよう、kで割る）
  const hip = seated ? (SOFA.height + 0.085) / k : HIP;
  const Y = (v: number) => hip + v;
  const { topColor, bottomColor } = look;
  const hemLong = look.top === 'coat' && !seated;

  // 足
  for (const s of [-1, 1]) {
    const i = s > 0 ? 0 : 1;
    const x = s * 0.083 * w * (look.legs ?? 1);
    const legColor = look.bottom === 'skirt' ? 0x2a2a30 : bottomColor;
    const thick = look.bottom === 'skirt' ? 0.8 : 1;
    if (seated) {
      const knee: P = [x * 1.15, (SOFA.height + 0.065) / k, (wheel ? 0.44 : sitKnee) / k];
      const foot: P = [x * 1.15, 0.1 / k, (wheel ? 0.46 : sitHeel) / k];
      b.tube([[x, hip, 0], [mix(x, knee[0], 0.6), mix(hip, knee[1], 0.6), knee[2] * 0.55], [knee[0], knee[1], knee[2] - 0.035]], [0.08 * w, 0.074 * w, 0.054 * w].map((r) => r * thick), legColor, 7);
      b.tube([[knee[0], knee[1] - 0.012, knee[2] - 0.03], [knee[0], mix(knee[1], foot[1], 0.4), mix(knee[2], foot[2], 0.4)], foot], [0.055 * w, 0.056 * w, 0.05].map((r) => r * thick), legColor, 7);
      b.tube([[foot[0], 0.058 / k, foot[2] - 0.03], [foot[0], 0.056 / k, foot[2] + 0.05], [foot[0], 0.05 / k, foot[2] + 0.13]], [[0.036, 0.034], [0.042, 0.032], [0.036, 0.022]], look.shoes, 6);
    } else {
      use((_, y) => {
        const t = step(KNEE + 0.06, KNEE - 0.06, y);
        return [[BONE.thigh[i], 1 - t], [BONE.shin[i], t]];
      });
      b.tube([[x, hip + 0.02, 0], [x * 1.05, 0.48, 0.012], [x * 1.1, 0.1, -0.012]], [0.088 * w, 0.066 * w, 0.056].map((r) => r * thick), legColor, 10);
      use(only(BONE.foot[i]));
      b.tube([[x * 1.15, 0.045, -0.055], [x * 1.25, 0.042, 0.06], [x * 1.35, 0.032, 0.155]], [[0.038, 0.042], [0.044, 0.038], [0.038, 0.026]], look.shoes, 7);
    }
  }
  use(hem);
  if (look.bottom === 'skirt') {
    if (seated)
      b.tube([[0, hip + 0.02, -0.02], [0, hip, 0.13 / k], [0, hip - 0.015, 0.3 / k]], [[0.155 * w, 0.09], [0.17 * w, 0.085], [0.165 * w, 0.075]], bottomColor, 8, 18);
    else {
      // コートの下では、細くして、すそだけ見せる
      const c = look.top === 'coat' ? 0.8 : 1;
      b.tube([[0, Y(0.05), 0], [0, Y(-0.09), 0], [0, Y(-0.22), 0.002], [0, Y(c < 1 ? -0.42 : -0.38), 0.005]], [[0.12 * w * c, 0.09 * w * c], [0.138 * w * c, 0.102 * w * c], [0.18 * w * c, 0.138 * w * c], [0.2 * w * c, 0.155 * w * c]], bottomColor, 8, 20);
    }
  }

  // 胴
  const puff = look.top === 'down' ? 0.022 : look.top === 'coat' || look.top === 'hoodie' ? 0.01 : 0;
  const body: P[] = [];
  const size: R[] = [];
  const sec = (y: number, rx: number, rz: number, z = 0) => {
    body.push([0, Y(y), z]);
    size.push([rx * w + puff, rz * w + puff]);
  };
  if (hemLong) {
    sec(-0.34, 0.178, 0.135, 0.004);
    sec(-0.15, 0.172, 0.128);
  } else sec(seated ? -0.03 : -0.07, 0.158, 0.118, seated ? 0.01 : 0);
  sec(0.06, 0.15, 0.112);
  sec(0.17, 0.142, 0.104);
  sec(0.32, 0.163, 0.114, 0.004);
  sec(0.44, 0.168, 0.105);
  sec(0.505, 0.135, 0.086, -0.004);
  sec(0.535, 0.08, 0.07, -0.004);
  b.tube(body, size, topColor, look.top === 'down' ? 34 : 18, 22, look.top === 'down' ? 0.07 : 0);
  const chest = b.slices;
  if (!hemLong) use(only(BONE.body));
  // 首と、えり
  if (!look.headless) b.tube([[0, Y(0.52), -0.004], [0, Y(0.62), 0.004]], [0.05, 0.047], look.skin, 4, 14, 0, true);
  const shirt = look.top === 'suit' || look.top === 'blazer' || look.top === 'uniform' || look.top === 'coat';
  b.tube([[0, Y(0.52), -0.004], [0, Y(0.578), -0.001]], [[0.083, 0.077], [0.058, 0.057]], shirt ? look.inner : topColor, 4, 22, 0, true);

  // 前の合わせ、ボタン
  const front = (y: number) => {
    const i = Math.max(1, chest.findIndex((c) => c.y >= Y(y)));
    return chest[i].z + Math.max(chest[i].rz, chest[i - 1].rz) + 0.002;
  };
  if (shirt) {
    // Vの形に、中のシャツを見せる
    b.patch(chest, [[Y(0.32), -0.004, 0.004], [Y(0.44), -0.036, 0.036], [Y(0.535), -0.05, 0.05]], look.inner, 0.005);
    if (look.top !== 'coat') b.patch(chest, [[Y(0.325), -0.004, 0.004], [Y(0.36), -0.017, 0.017], [Y(0.5), -0.011, 0.011], [Y(0.525), -0.014, 0.014]], look.top === 'blazer' ? 0x7a2330 : 0x3a3f4c, 0.0085);
    const lapel = new THREE.Color(topColor).multiplyScalar(0.78).getHex();
    b.patch(chest, [[Y(0.31), 0.0, 0.012], [Y(0.43), 0.03, 0.082], [Y(0.53), 0.046, 0.074]], lapel, 0.0105);
    b.patch(chest, [[Y(0.31), -0.012, 0.0], [Y(0.43), -0.082, -0.03], [Y(0.53), -0.074, -0.046]], lapel, 0.0105);
    b.patch(chest, [[Y(hemLong ? -0.33 : -0.06), 0.0, 0.003], [Y(0.31), 0.0, 0.003]], lapel, 0.002, 1);
    for (const y of [0.26, 0.16]) b.box(0.014, 0.014, 0.008, [0.016, Y(y), front(y)], 0x1b1c1f, 0.004);
  }
  if (look.top === 'down' || look.top === 'hoodie') {
    const zip = new THREE.Color(topColor).multiplyScalar(0.55).getHex();
    b.patch(chest, [[Y(-0.05), -0.005, 0.005], [Y(0.5), -0.005, 0.005]], zip, 0.007, 1);
    b.tube([[0, Y(0.505), -0.006], [0, Y(0.565), -0.004]], [[0.088, 0.085], [0.074, 0.076]], topColor, 4, 18);
    if (look.top === 'hoodie') b.tube([[-0.09, Y(0.52), -0.05], [0, Y(0.5), -0.115], [0.09, Y(0.52), -0.05]], [0.03, 0.05, 0.03], topColor, 8, 12);
  }
  if (look.scarf !== undefined) {
    b.tube([[0, Y(0.525), 0.002], [0, Y(0.575), 0.004]], [[0.088, 0.09], [0.08, 0.082]], look.scarf, 4, 20);
    b.tube([[0.035, Y(0.54), 0.088], [0.042, Y(0.44), front(0.44) + 0.012], [0.04, Y(0.31), front(0.31) + 0.012]], [[0.026, 0.02], [0.03, 0.01], [0.032, 0.008]], look.scarf, 6);
  }

  // うで
  use(only(BONE.body));
  const sleeve = 0.047 * mix(1, w, 0.6) + puff * 0.6;
  for (const s of [-1, 1]) {
    const mode = s > 0 ? look.left : look.right;
    const i = s > 0 ? 0 : 1;
    const shoulder = new THREE.Vector3(s * (0.155 * w + puff * 0.5), Y(0.465), -0.004);
    let hand: THREE.Vector3;
    let hint = new THREE.Vector3(s * 0.5, -0.6, -0.5);
    if (mode === 'hold' && look.grip) {
      hand = new THREE.Vector3(...look.grip).divideScalar(k);
      hint = new THREE.Vector3(s * 0.2, -0.3, 0.9); // ひじは横に張らず、前に出す
    }
    else if (mode === 'phone') hand = new THREE.Vector3(s * 0.05, Y(seated ? 0.2 : 0.3), seated ? 0.24 : 0.25);
    else if (mode === 'lap') {
      hand = new THREE.Vector3(s * 0.06, Y(look.bag === 'lap' ? 0.2 : 0.1), look.bag === 'lap' ? 0.27 : 0.2);
      hint = seated ? new THREE.Vector3(s, -0.3, -0.6) : new THREE.Vector3(s * 0.3, -0.4, -0.8);
    } else if (mode === 'wheel') hand = new THREE.Vector3(s * 0.17, Y(0.22), 0.36);
    else {
      hand = new THREE.Vector3(s * (0.195 * w + puff), Y(-0.025), 0.03);
      hint = new THREE.Vector3(s * 0.3, 0, -1);
    }
    if (rig) {
      // まっすぐ下げた形で作り、あとで骨で動かす
      shoulder.set(...shoulderAt(look, s));
      hand = shoulder.clone().add(new THREE.Vector3(0, -ARM[0] - ARM[1], 0));
      hint = new THREE.Vector3(0, 0, -1);
      const bend = shoulder.y - ARM[0];
      use((_, y) => {
        const t = step(bend + 0.045, bend - 0.045, y);
        return [[BONE.upper[i], 1 - t], [BONE.fore[i], t]];
      });
    }
    const e = rig ? shoulder.clone().add(new THREE.Vector3(0, -ARM[0], 0)) : elbow(shoulder, hand, hint);
    const wrist = hand.clone().lerp(e, 0.1);
    b.tube([shoulder.toArray(), e.toArray(), wrist.toArray()] as P[], [sleeve * 1.12, sleeve * 0.95, sleeve * 0.74], topColor, look.top === 'down' ? 16 : 10, 12, look.top === 'down' ? 0.08 : 0);
    const d = hand.clone().sub(e).normalize();
    const tip = hand.clone().addScaledVector(d, 0.055);
    b.tube([wrist.toArray(), hand.clone().addScaledVector(d, 0.02).toArray(), tip.toArray()] as P[], [[0.024, 0.024], [0.034, 0.026], [0.022, 0.018]], look.skin, 5, 10, 0, true);
    use(only(BONE.item[i]));
    if (mode === 'phone') {
      b.box(0.072, 0.145, 0.009, [hand.x, hand.y + 0.075, hand.z + 0.035], 0x17191d, 0.008, [-0.55, 0, 0]);
      b.box(0.064, 0.132, 0.004, [hand.x, hand.y + 0.0775, hand.z + 0.0305], 0xbfd4ea, 0.004, [-0.55, 0, 0]);
    }
    // 手に持つかばん
    if (s > 0 && mode === 'hang' && (look.bag === 'tote' || look.bag === 'brief')) {
      const tote = look.bag === 'tote';
      const bh = tote ? 0.3 : 0.27;
      const top = hand.y - 0.12;
      b.box(0.1, bh, tote ? 0.32 : 0.38, [hand.x + 0.03, top - bh / 2, hand.z], look.bagColor, 0.025);
      for (const dx of [-0.025, 0.025])
        b.tube([[hand.x + 0.03 + dx, top - 0.02, hand.z - 0.09], [hand.x + 0.01, hand.y - 0.012, hand.z], [hand.x + 0.03 + dx, top - 0.02, hand.z + 0.09]], [0.007, 0.007, 0.007], new THREE.Color(look.bagColor).multiplyScalar(0.7).getHex(), 10, 6);
    }
  }
  use(only(BONE.body));
  if (look.bag === 'lap') {
    const z = 0.21;
    b.box(0.3, 0.24, 0.13, [0, Y(0.19), z], look.bagColor, 0.035, [-0.12, 0, 0]);
    b.box(0.22, 0.1, 0.03, [0, Y(0.14), z + 0.075], new THREE.Color(look.bagColor).multiplyScalar(0.8).getHex(), 0.012, [-0.12, 0, 0]);
  }
  if (look.bag === 'backpack') {
    // 混んでいるので、前にかかえる
    const z = 0.18 + puff;
    b.box(0.27, 0.38, 0.13, [0, Y(0.25), z], look.bagColor, 0.045);
    b.box(0.21, 0.16, 0.04, [0, Y(0.16), z + 0.075], new THREE.Color(look.bagColor).multiplyScalar(0.82).getHex(), 0.018);
    for (const s of [-1, 1])
      b.tube([[s * 0.085, Y(0.4), z - 0.05], [s * 0.1, Y(0.525), 0.03], [s * 0.1, Y(0.49), -0.07]], [[0.018, 0.008], [0.02, 0.008], [0.018, 0.008]], 0x1e2024, 8, 8);
  }
  if (look.bag === 'shoulder') {
    const x = -(0.2 * w + puff);
    b.box(0.085, 0.19, 0.25, [x, Y(-0.02), 0.03], look.bagColor, 0.03);
    b.tube([[x, Y(0.06), 0.03], [-0.09, Y(0.3), 0.128 * w + puff], [0.09, Y(0.515), 0.05], [0.1, Y(0.5), -0.05], [-0.06, Y(0.3), -0.12 * w - puff], [x, Y(0.06), 0.02]], [0.008, 0.008, 0.008, 0.008, 0.008, 0.008], 0x2a221d, 20, 6);
  }

  use(only(BONE.head));
  if (!look.headless) head(b, rig ? { ...look, nod: 0, turn: 0 } : look, Y(0.585), 0.004);
  const geo = mergeGeometries(b.parts)!;
  geo.scale(k, k, k);
  return geo;
}
