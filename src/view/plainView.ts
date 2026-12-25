// ふつうのバスの席と、乗客。怒った顔、こぶしも、ここで作る。
import * as THREE from 'three';
import { BUS, CROWD, MOB, PLAIN, SOFA } from '../config';
import { Plain } from '../sim/plain';
import { benches, mySeat, plainSeats, plainStanding } from '../sim/plainLayout';
import { makeRandom } from '../sim/random';
import { STRAP_DROP, buildDriver, buildMe, buildStrap, clothMaterial, elderKind, lookMaker } from './lookView';
import { gestureOf } from './gesture';
import { S } from './materials';
import { box, mergeStatic, pipe } from './parts';
import { HIP, buildHead, buildPerson, seatedNeck, type Look } from './personView';
import { Rig, type Pose } from './rigView';

const W = BUS.width;
const RAIL_X = [0.9, 1.4]; // つり革の棒の位置
const RAIL_Y = 1.95;
const RAIL_Z = [2.1, 9.3] as const;

/** 前を向いた席と、手すり */
export function buildPlainSeats(): THREE.Group {
  const g = new THREE.Group();
  const add = (...m: THREE.Object3D[]) => g.add(...m);
  const h = SOFA.height;
  for (const { x0, x1, z, people } of benches) {
    const [a, b] = [x0 + 0.01, x1 - 0.01];
    const n = Math.max(1, people);
    const w = (b - a) / n;
    for (let i = 0; i < n; i++) {
      const [l, r] = [a + w * i + 0.004, a + w * (i + 1) - 0.004];
      add(box(l, r, h - 0.1, h, z - 0.28, z + 0.13, S.seatPlain, 0.035));
      add(box(l, r, h - 0.02, h + 0.5, z + 0.11, z + 0.18, S.seatPlain, 0.03));
    }
    add(box(a, b, h - 0.13, h - 0.09, z - 0.25, z + 0.18, S.plastic));
    add(box(a, b, h - 0.05, h + 0.47, z + 0.175, z + 0.195, S.plastic));
    if (people === 5) {
      add(box(a, b, 0, h - 0.12, z - 0.12, z + 0.15, S.plastic));
      continue;
    }
    // 足と、通路がわのつかみ手
    const left = x0 === 0;
    const side = left ? b - 0.05 : a + 0.05;
    add(box(side - 0.02, side + 0.02, 0, h - 0.12, z - 0.16, z + 0.12, S.steel));
    const top = h + 0.5;
    const s = left ? -1 : 1;
    add(pipe([[side + 0.03 * -s, h + 0.3, z + 0.17], [side + 0.03 * -s, top + 0.09, z + 0.17], [side + 0.15 * s, top + 0.09, z + 0.17], [side + 0.15 * s, top - 0.03, z + 0.17]], 0.014, S.line));
  }
  // 床から天井までの棒。席の角にそわせて、通路をせまくしない
  const poles: [number, number][] = [[PLAIN.single - 0.02, 4.78], [W - PLAIN.single + 0.02, 4.78], [PLAIN.double - 0.02, 7.13], [W - PLAIN.double + 0.02, 7.13], [PLAIN.double - 0.02, 8.65], [W - PLAIN.double + 0.02, 8.65]];
  for (const [x, z] of poles) add(pipe([[x, 0, z], [x, BUS.height, z]], 0.016));
  return g;
}

/** 怒りのマーク（まんがの表現） */
const angerMap = () => {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  g.lineCap = 'round';
  g.translate(64, 64);
  for (const [color, width] of [['#fff', 30], ['#c8202c', 16]] as const) {
    g.strokeStyle = color;
    g.lineWidth = width;
    for (let i = 0; i < 4; i++) {
      g.beginPath();
      g.moveTo(14, 46);
      g.quadraticCurveTo(14, 14, 46, 14);
      g.stroke();
      g.rotate(Math.PI / 2);
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
};

/** つり上がったまゆ毛、大きく開いた口、怒りのマーク */
class Mood {
  private brows: THREE.Mesh;
  private mark: THREE.Sprite;
  private mouth: THREE.Mesh | null = null;
  private open = 0;
  private static mouthGeo = new THREE.SphereGeometry(1, 14, 10);
  private static mouthMat = new THREE.MeshStandardMaterial({ color: 0x5a1518, roughness: 0.6 });
  private static browGeo: THREE.BufferGeometry;
  private static browMat = new THREE.MeshStandardMaterial({ color: 0x1b1512, roughness: 0.9 });
  private static markMat: THREE.SpriteMaterial;
  constructor(parent: THREE.Object3D, private k: number, mask = true) {
    Mood.browGeo ??= (() => {
      const g = new THREE.Group();
      for (const s of [-1, 1]) {
        const b = new THREE.Mesh(new THREE.BoxGeometry(0.042, 0.0125, 0.008), Mood.browMat);
        b.position.set(s * 0.0295, 0.1595, 0.0935);
        b.rotation.set(0, s * 0.33, s * 0.5);
        g.add(b);
      }
      return (mergeStatic(g).children[0] as THREE.Mesh).geometry;
    })();
    Mood.markMat ??= new THREE.SpriteMaterial({ map: angerMap(), transparent: true, depthWrite: false, toneMapped: false });
    this.brows = new THREE.Mesh(Mood.browGeo, Mood.browMat);
    this.brows.scale.setScalar(k);
    this.mark = new THREE.Sprite(Mood.markMat);
    this.mark.renderOrder = 3; // ガラスよりあとに描く
    parent.add(this.brows, this.mark);
    if (mask) return; // マスクの人は、口が見えない
    this.mouth = new THREE.Mesh(Mood.mouthGeo, Mood.mouthMat);
    this.mouth.position.set(0, 0.07 * k, 0.082 * k);
    this.mouth.rotation.x = 0.22;
    parent.add(this.mouth);
  }
  /** mouth = 口の開きぐあい（0〜1） */
  set(anger: number, time: number, mouth = 0) {
    this.open += (mouth * (0.72 + 0.28 * Math.sin(time * 19)) - this.open) * 0.35;
    if (this.mouth) {
      this.mouth.visible = this.open > 0.04;
      this.mouth.scale.set(0.015 + 0.007 * this.open, Math.max(0.002, 0.021 * this.open), 0.007).multiplyScalar(this.k);
    }
    this.brows.visible = anger > 0.22;
    this.mark.visible = anger > 0.5;
    const size = (0.08 + anger * 0.075) * (1 + Math.sin(time * 9) * 0.1);
    this.mark.scale.setScalar(size);
    this.mark.position.set(0.085 * this.k, 0.25 * this.k, 0.06);
  }
}

export interface PlainCrowdView {
  people: THREE.Group;
  driver: THREE.Mesh;
  me: THREE.Mesh;
  straps: THREE.Group;
  /** 計算の結果に合わせて動かす。eye = 自分の目、front = そのすぐ前。だれかが動いていたら true */
  update(game: Plain, eye: THREE.Vector3, front: THREE.Vector3, dt: number): boolean;
  /** その人の頭の上（ふき出しを出す所） */
  headTop(id: number, out: THREE.Vector3): THREE.Vector3;
}

export function buildPlainCrowd(): PlainCrowdView {
  const rand = makeRandom(CROWD.seed + 1);
  const cloth = clothMaterial();
  const makeLook = lookMaker(rand);
  const people = new THREE.Group();

  // ---------- すわっている人 ----------
  const bodies = new THREE.Group();
  const heads: { mesh: THREE.Mesh; nod: number; turn: number; mood: Mood }[] = [];
  plainSeats.forEach((p, i) => {
    if (p === mySeat) return;
    const look = makeLook(i, i === 1 || i === 4 ? elderKind : undefined);
    const phone = rand() < 0.5;
    Object.assign(look, {
      left: 'lap', right: phone ? 'phone' : 'lap', bag: rand() < 0.6 && !phone ? 'lap' : 'none', scarf: undefined,
      nod: phone ? 0.42 : rand() < 0.35 ? 0.5 : 0.08, turn: 0, legs: 0.8, build: Math.min(look.build, 0.98), height: Math.min(look.height, 1.72),
    } satisfies Partial<Look>);
    const body = new THREE.Mesh(buildPerson({ ...look, headless: true }, true), cloth);
    body.position.set(p.x, 0.02, p.z);
    body.rotation.y = Math.PI;
    body.castShadow = body.receiveShadow = true;
    bodies.add(body);
    const head = new THREE.Mesh(buildHead(look), cloth);
    head.position.set(p.x, 0.02 + seatedNeck(look), p.z - 0.004);
    head.rotation.order = 'YXZ';
    head.castShadow = true;
    bodies.add(head);
    heads.push({ mesh: head, nod: look.nod, turn: Math.PI + look.turn, mood: new Mood(head, look.height / 1.7, look.mask) });
  });
  people.add(bodies);

  // ---------- 立っている人 ----------
  const strapSpots: THREE.Vector3[][] = RAIL_X.map(() => []);
  const riders = plainStanding.map((p, i) => {
    const look = makeLook(i);
    const phone = (PLAIN.phones as readonly number[]).includes(i);
    Object.assign(look, { bag: look.bag === 'shoulder' ? 'shoulder' : 'none', left: phone ? 'phone' : 'hang', right: phone ? 'phone' : 'hang', scarf: undefined, build: Math.min(look.build, 1), nod: phone ? 0.42 : 0.08 } satisfies Partial<Look>);
    // 右手がとどく棒があれば、つり革をにぎる
    let grip: THREE.Vector3 | null = null;
    if (!phone) {
      const k = look.height / 1.7;
      const sx = p.x - 0.155 * k * Math.cos(p.yaw);
      const sz = p.z + 0.155 * k * Math.sin(p.yaw) + Math.cos(p.yaw) * 0.1;
      const r = Math.abs(sx - RAIL_X[0]) < Math.abs(sx - RAIL_X[1]) ? 0 : 1;
      const g = new THREE.Vector3(RAIL_X[r], RAIL_Y - STRAP_DROP, sz);
      if (Math.hypot(g.x - sx, g.y - (HIP + 0.465) * k) < 0.44 * k && strapSpots[r].every((q) => Math.abs(q.z - g.z) > 0.12)) {
        strapSpots[r].push(g);
        grip = g;
        look.right = 'hold';
        look.grip = [0, 1.65, 0.1];
      }
    }
    const rig = new Rig(look, cloth);
    people.add(rig.mesh);
    return { rig, grip, look, mood: new Mood(rig.headBone, look.height / 1.7, look.mask) };
  });

  // ---------- まんがの、のびるうでと大きなこぶし（囲む人の数だけ） ----------
  const ball = new THREE.SphereGeometry(1, 18, 14);
  const arms = Array.from({ length: MOB.people }, () => {
    const skin = new THREE.MeshStandardMaterial({ roughness: 0.6 });
    const cloth = new THREE.MeshStandardMaterial({ roughness: 0.9 });
    const fist = new THREE.Group();
    const part = (x: number, y: number, z: number, rx: number, ry: number, rz: number, turn = 0) => {
      const m = new THREE.Mesh(ball, skin);
      m.scale.set(rx, ry, rz);
      m.position.set(x, y, z);
      m.rotation.z = turn;
      fist.add(m);
    };
    part(0, 0, -0.012, 0.05, 0.043, 0.046); // 手のこう
    for (let i = 0; i < 4; i++) {
      const x = -0.034 + i * 0.0225;
      part(x, 0.018, 0.026, 0.0138, 0.021, 0.023); // 曲げた指
      part(x, -0.012, 0.022, 0.0132, 0.019, 0.021);
    }
    part(-0.012, -0.027, 0.036, 0.034, 0.0135, 0.0155, -0.22); // 親指
    const sleeve = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 1, 14).rotateX(Math.PI / 2), cloth);
    const arm = new THREE.Group().add(fist, sleeve);
    arm.visible = false;
    people.add(arm);
    return { arm, fist, sleeve, skin, cloth };
  });
  const up = new THREE.Vector3();
  const goal = new THREE.Vector3();
  const side = new THREE.Vector3();
  const upAxis = new THREE.Vector3(0, 1, 0);

  /** こぶしが、どこまでのびているか。順番に、代わる代わるのびてくる */
  const reachOf = (n: number, t: number) => {
    let out = 0;
    for (let i = n; i < MOB.blows; i += MOB.people) {
      const d = t - Plain.blowAt(i);
      out = Math.max(out, d < 0 ? 1 + d / 0.12 : 1 - d / 0.3);
    }
    return Math.max(0, out);
  };
  const placeArms = (game: Plain, eye: THREE.Vector3, front: THREE.Vector3) => {
    const t = game.mobTime;
    const on = game.phase === 'mob' && t > MOB.calm;
    side.copy(front).sub(eye).cross(upAxis).normalize();
    arms.forEach(({ arm, fist, sleeve, skin, cloth }, n) => {
      arm.visible = on;
      if (!on) return;
      const { rig, look } = riders[game.mob[n].id];
      const from = rig.rightHand;
      const out = reachOf(n, t);
      const grow = Math.min(1, (t - MOB.calm) / MOB.windUp);
      // 1発ごとに、当たる所を左右上下に変える
      goal.copy(front).addScaledVector(side, Math.sin(n * 2.4 + 0.6) * 0.1);
      goal.y += Math.cos(n * 3.1) * 0.05;
      goal.lerpVectors(from, goal, out);
      fist.position.copy(goal);
      fist.lookAt(eye);
      fist.scale.setScalar(1.15 + grow * 0.6 + out * 0.35 + (out ? 0 : Math.sin(t * 45 + n) * 0.05));
      const long = from.distanceTo(goal);
      sleeve.visible = long > 0.02;
      sleeve.position.copy(from).lerp(goal, 0.5);
      sleeve.lookAt(goal);
      sleeve.scale.set(1, 1, Math.max(0.01, long));
      cloth.color.setHex(look.topColor);
      skin.color.setHex(look.skin);
    });
  };

  let speedWas = 0;
  const sway = { x: 0, z: 0 };
  let time = 0;
  const near = (x: number, z: number, g: Plain) => Math.hypot(x - g.pos.x, z - g.pos.z);
  const update: PlainCrowdView['update'] = (game, eye, front, dt) => {
    time += dt;
    let busy = game.phase === 'mob';
    const ease = Math.min(1, dt * 5);
    const noticed = (game.sorry > 0 || game.beaten) && !(game.outside && game.phase === 'walk');
    // バスがブレーキをかけると、みんな前へかたむく。走っている間は、小さくゆれる
    const push = THREE.MathUtils.clamp((game.drive.speed - speedWas) / Math.max(dt, 1e-3), -2, 2);
    speedWas = game.drive.speed;
    const rough = Math.min(1, game.drive.speed / 4);
    sway.z += ((game.outside ? 0 : push * 0.1) + Math.sin(time * 1.9) * 0.012 * rough - sway.z) * Math.min(1, dt * 3);
    sway.x = Math.sin(time * 1.35) * 0.03 * rough;
    for (const h of heads) {
      const m = h.mesh;
      const watch = noticed && near(m.position.x, m.position.z, game) < 3.2;
      const to = watch ? Math.PI + THREE.MathUtils.clamp(angle(Math.atan2(eye.x - m.position.x, eye.z - m.position.z) - Math.PI), -1.35, 1.35) : h.turn;
      // いらいらしてくると、首を小さくふる
      const no = watch && game.anger > 0.45 ? Math.sin(time * 6 + m.position.z * 5) * 0.12 : 0;
      m.rotation.y += (to + no - m.rotation.y) * ease;
      m.rotation.x += ((watch ? 0 : h.nod) - m.rotation.x) * ease;
      h.mood.set(watch ? game.anger * 0.85 : 0, time, watch && (game.phase === 'mob' || Math.sin(time * 0.9 + m.position.z * 7) > 0.75) ? game.anger * 0.7 : 0);
    }
    game.riders.forEach((r, i) => {
      const { rig, grip, mood } = riders[i];
      const moving = Math.hypot(r.vx, r.vz) > 0.03;
      if (moving) busy = true;
      const watch = (r.aside || r.anger > 0.12 || game.phase === 'mob' || game.phase === 'thrown' || game.phase === 'floor') && !(game.outside && game.phase === 'walk');
      if (r.react) busy = true;
      const pose: Pose = { x: r.x, z: r.z, yaw: r.yaw, vx: r.vx, vz: r.vz, sit: 0, state: 'stand', reach: 0, t: 0, bothered: watch ? 1 : 0 };
      const raise = game.phase === 'mob' && !!r.mob && game.mobTime > MOB.calm;
      if (raise) up.set(-0.27, 1.66, -0.04).applyAxisAngle(upAxis, r.yaw).add(new THREE.Vector3(r.x, 0, r.z));
      rig.update(pose, dt, 0, { grip: r.aside || r.mob ? null : grip, reader: null, bagAt: null, carrying: false, seatHip: null, watch: watch ? eye : null, fist: raise ? up : null, gesture: raise ? null : gestureOf(r, near(r.x, r.z, game)), sway });
      const loud = r.react?.kind === 'shout' || raise ? 1 : r.react?.kind === 'startle' || r.react?.kind === 'stagger' ? 0.7 : 0.35;
      mood.set(r.anger, time, r.say && !r.say.startsWith('（') && !r.say.startsWith('…') ? loud : raise ? 0.9 : 0);
    });
    placeArms(game, eye, front);
    return busy;
  };
  const headTop = (id: number, out: THREE.Vector3) => riders[id].rig.headBone.getWorldPosition(out).add(new THREE.Vector3(0, 0.3, 0));

  // ---------- つり革 ----------
  const straps = new THREE.Group();
  RAIL_X.forEach((x, r) => {
    straps.add(pipe([[x, RAIL_Y, RAIL_Z[0]], [x, RAIL_Y, RAIL_Z[1]]], 0.015));
    for (let z = RAIL_Z[0] + 0.1; z < RAIL_Z[1]; z += 1.75) straps.add(pipe([[x, RAIL_Y, z], [x, BUS.height, z]], 0.012));
    const zs = strapSpots[r].map((g) => g.z);
    for (let z = RAIL_Z[0] + 0.25; z < RAIL_Z[1]; z += 0.36) if (zs.every((q) => Math.abs(q - z) > 0.13)) zs.push(z);
    for (const z of zs) {
      const strap = buildStrap();
      strap.position.set(x, RAIL_Y, z);
      straps.add(strap);
    }
  });
  return { people, driver: buildDriver(makeLook(1), cloth), me: buildMe(makeLook(2), cloth), straps, update, headTop };
}
const angle = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
