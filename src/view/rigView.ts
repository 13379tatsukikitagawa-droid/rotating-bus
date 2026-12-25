// 骨組みの入った人形。足は床につく位置から、手はさわる物の位置から、ひざやひじの曲げを計算する。
import * as THREE from 'three';
import { PEOPLE } from '../config';
import type { Person } from '../sim/people';
import type { Gesture } from './gesture';
import { ANKLE, ARM, BONE, HIP, KNEE, buildPerson, elbow, shoulderAt, type Arm, type Look } from './personView';

const DOWN = new THREE.Vector3(0, -1, 0);
const mix = THREE.MathUtils.lerp;
const LEG = [HIP + 0.02 - KNEE, KNEE - ANKLE] as const;

/** 手や足を目標へ届かせる。もとの向きは真下。 */
function aim(bone: THREE.Object3D, from: THREE.Vector3, to: THREE.Vector3) {
  bone.position.copy(from);
  bone.quaternion.setFromUnitVectors(DOWN, to.clone().sub(from).normalize());
}

/** 人形を動かすのに必要な値 */
export type Pose = Pick<Person, 'x' | 'z' | 'yaw' | 'vx' | 'vz' | 'sit' | 'state' | 'reach' | 't' | 'bothered'>;

export interface Extra {
  /** つり革をにぎる場所（車内の位置） */
  grip: THREE.Vector3 | null;
  /** ICカードの機械（車内の位置） */
  reader: THREE.Vector3 | null;
  /** 荷物を置く・取る場所（車内の位置） */
  bagAt: THREE.Vector3 | null;
  /** 荷物を左手に持っている */
  carrying: boolean;
  /** 席にすわっているときの、席の位置 */
  seatHip: { x: number; z: number; yaw: number; y: number } | null;
  /** 顔を向ける相手（車内の位置） */
  watch?: THREE.Vector3 | null;
  /** 右のこぶしをふり上げる場所（車内の位置） */
  fist?: THREE.Vector3 | null;
  /** 大きな動き（びっくり、よろける、どなる など） */
  gesture?: Gesture | null;
  /** バスがゆれたときの、体のかたむき（車内の向き） */
  sway?: { x: number; z: number };
}

export class Rig {
  mesh: THREE.SkinnedMesh;
  /** 頭の骨。怒った顔などをつける */
  get headBone() {
    return this.bones[BONE.head];
  }
  /** 左手の位置（車内）。荷物を持たせるのに使う */
  hand = new THREE.Vector3();
  /** 右手の位置（車内） */
  rightHand = new THREE.Vector3();
  private bones: THREE.Bone[];
  private phase = Math.random() * 6;
  private hands: [THREE.Vector3, THREE.Vector3];
  private feet = [new THREE.Vector3(), new THREE.Vector3()];
  private nod: number;
  private turn: number;
  private k: number;
  private stride = 0;
  private leanNow = 0;
  private tiltNow = 0;

  constructor(private look: Look, material: THREE.Material) {
    const k = (this.k = look.height / 1.7);
    const geo = buildPerson(look, false, false, true);
    this.mesh = new THREE.SkinnedMesh(geo, material);
    const rest: [number, number, number][] = Array.from({ length: 14 }, () => [0, 0, 0]);
    const legX = 0.083 * look.build * (look.legs ?? 1);
    rest[BONE.body] = [0, HIP, 0];
    rest[BONE.head] = [0, HIP + 0.585, 0.004];
    [1, -1].forEach((s, i) => {
      rest[BONE.thigh[i]] = [s * legX, HIP + 0.02, 0];
      rest[BONE.shin[i]] = [s * legX * 1.05, KNEE, 0.006];
      rest[BONE.foot[i]] = [s * legX * 1.1, ANKLE, -0.006];
      const [x, y, z] = shoulderAt(look, s);
      rest[BONE.upper[i]] = [x, y, z];
      rest[BONE.fore[i]] = [x, y - ARM[0], z];
      rest[BONE.item[i]] = [x, y - ARM[0] - ARM[1], z];
    });
    this.bones = rest.map(([x, y, z]) => {
      const b = new THREE.Bone();
      b.position.set(x * k, y * k, z * k);
      return b;
    });
    this.mesh.add(...this.bones);
    this.mesh.updateMatrixWorld(true);
    this.mesh.bind(new THREE.Skeleton(this.bones), new THREE.Matrix4());
    this.mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.95, 0.1), 1.25);
    this.mesh.castShadow = this.mesh.receiveShadow = true;
    this.nod = look.nod;
    this.turn = look.turn;
    this.hands = [this.idleHand(1, look.left, false), this.idleHand(-1, look.right, false)];
  }

  private idleHand(s: number, mode: Arm, sit: boolean): THREE.Vector3 {
    const { look, k } = this;
    const hip = sit ? 0 : 0; // 腰からの高さで決める
    const v =
      mode === 'phone' ? new THREE.Vector3(s * 0.05, HIP + hip + 0.3, 0.25)
      : mode === 'lap' ? new THREE.Vector3(s * 0.06, HIP + 0.1, 0.2)
      : new THREE.Vector3(s * (0.195 * look.build + 0.012), HIP - 0.025, 0.03);
    return v.multiplyScalar(k);
  }

  /** 1コマぶん動かす。floor は足元の高さ */
  update(p: Pose, dt: number, floor: number, extra: Extra) {
    const { look, k, bones, mesh } = this;
    const sit = p.sit;
    const g = extra.gesture;
    mesh.position.set(p.x, floor + (g?.hop ?? 0), p.z);
    mesh.rotation.y = p.yaw;
    mesh.updateMatrixWorld();
    const local = (v: THREE.Vector3) => mesh.worldToLocal(v.clone());

    // ---------- 歩く足 ----------
    const cos = Math.cos(p.yaw);
    const sin = Math.sin(p.yaw);
    const lx = p.vx * cos - p.vz * sin; // 体から見た速さ
    const lz = p.vx * sin + p.vz * cos;
    const v = Math.hypot(lx, lz);
    const reach = Math.min(0.5, 0.2 + v * 0.42) * k; // 1歩の長さ
    if (v > 0.03) this.phase += (v * dt * Math.PI) / reach;
    this.stride = mix(this.stride, v > 0.03 ? 1 : 0, Math.min(1, dt * 7));
    const dirX = v > 0.03 ? lx / v : 0;
    const dirZ = v > 0.03 ? lz / v : 0;
    const legX = 0.083 * look.build * (look.legs ?? 1) * k;
    let hipY = HIP * k;
    [1, -1].forEach((s, i) => {
      const a = this.phase + (s > 0 ? 0 : Math.PI);
      const along = Math.cos(a) * (reach / 2) * this.stride;
      const lift = Math.max(0, -Math.sin(a)) * 0.055 * this.stride * Math.min(1, v * 3);
      const f = this.feet[i];
      f.set(s * legX * 1.1 + dirX * along * 0.7, ANKLE * k + lift, -0.006 + dirZ * along);
      if (sit > 0 && extra.seatHip) {
        // 立ち上がる・すわる：足は1歩だけ動かして、ほぼその場に置く
        const front = local(new THREE.Vector3(PEOPLE.frontX, floor, extra.seatHip.z)).z;
        const mine = Math.min(1, Math.max(0, sit * 1.6 - (s > 0 ? 0 : 0.6)));
        f.set(s * legX * 1.12, ANKLE * k + 0.02 + Math.sin(Math.PI * mine) * 0.05, mix(front, 0.23, mine));
      }
      if (sit === 0) {
        const flat = Math.hypot(f.x - s * legX, f.z);
        const L = (LEG[0] + LEG[1]) * k - 0.004;
        hipY = Math.min(hipY, f.y - lift + Math.sqrt(Math.max(0, L * L - flat * flat)) - 0.02 * k);
      }
    });
    if (sit > 0) hipY = mix(hipY - 0.02, 0.515, sit);

    // ---------- 胴と頭 ----------
    // 急に大きく変わらないように、少しおくれてついて行く
    const quick = Math.min(1, dt * 14);
    const sway = extra.sway ?? { x: 0, z: 0 };
    this.leanNow = mix(this.leanNow, (g?.lean ?? 0) + sway.x * sin + sway.z * cos, quick);
    this.tiltNow = mix(this.tiltNow, (g?.tilt ?? 0) - (sway.x * cos - sway.z * sin), quick);
    const lean = Math.sin(Math.PI * sit) * 0.42 + (p.reach + this.bend(p)) * 0.12 + this.leanNow;
    const body = bones[BONE.body];
    body.position.set(0, hipY, 0);
    body.rotation.set(lean, 0, this.tiltNow);
    const onBody = (x: number, y: number, z: number) => new THREE.Vector3(x, y - HIP, z).multiplyScalar(k).applyEuler(body.rotation).add(body.position);
    const head = bones[BONE.head];
    head.position.copy(onBody(0, HIP + 0.585, 0.004));
    const alert = p.state !== 'stand' || p.bothered > 0; // 人が通るときは顔を上げる
    const ease = Math.min(1, dt * 5);
    this.nod = mix(this.nod, alert ? 0.1 : look.nod, ease);
    let turn = alert ? 0 : look.turn;
    if (extra.watch) {
      const w = local(extra.watch);
      turn = THREE.MathUtils.clamp(Math.atan2(w.x, w.z), -1.25, 1.25);
    }
    this.turn = mix(this.turn, turn, ease);
    head.rotation.set(this.nod + lean * 0.3 + (g?.nod ?? 0), this.turn + (g?.shake ?? 0), this.tiltNow * 0.5, 'YXZ');

    // ---------- 足の骨 ----------
    [1, -1].forEach((s, i) => {
      const hip = new THREE.Vector3(s * legX, hipY + 0.02 * k, 0);
      const foot = this.feet[i].clone();
      const knee = elbow(hip, foot, new THREE.Vector3(0, 0.15, 1), LEG[0] * k, LEG[1] * k);
      aim(bones[BONE.thigh[i]], hip, knee);
      aim(bones[BONE.shin[i]], knee, foot);
      bones[BONE.foot[i]].position.copy(foot);
    });

    // ---------- 手 ----------
    const walking = this.stride > 0.3 && (p.state === 'walk' || p.state === 'queue');
    [1, -1].forEach((s, i) => {
      const shoulder = onBody(...shoulderAt(look, s));
      const mode = s > 0 ? look.left : look.right;
      let target = this.idleHand(s, extra.carrying && s > 0 ? 'hang' : walking && mode !== 'phone' ? 'hang' : mode === 'hold' ? 'hang' : mode, false);
      let hint = mode === 'phone' || mode === 'lap' ? new THREE.Vector3(s * 0.4, -0.6, -0.5) : new THREE.Vector3(s * 0.3, 0, -1);
      if (walking && mode !== 'phone') target.z += Math.cos(this.phase + (s > 0 ? Math.PI : 0)) * 0.09 * dirZ * this.stride * (extra.carrying && s > 0 ? 0.3 : 1);
      target.y += hipY - HIP * k;
      if (sit > 0) target.lerp(new THREE.Vector3(s * 0.06 * k, hipY + 0.1 * k, 0.2 * k), sit);
      // つり革：手がとどく間だけにぎる
      if (s < 0 && mode === 'hold' && extra.grip && p.state === 'stand') {
        const g = local(extra.grip);
        if (g.distanceTo(shoulder) < (ARM[0] + ARM[1]) * k - 0.005) {
          target = g;
          hint = new THREE.Vector3(s * 0.2, -0.3, 0.9);
        }
      }
      if (s < 0 && p.reach > 0 && extra.reader) target.lerp(local(extra.reader), p.reach);
      const b = this.bend(p);
      if (s > 0 && b > 0 && extra.bagAt) target.lerp(local(extra.bagAt), b);
      const wave = g?.hands[i];
      if (wave) {
        target = wave.clone().multiplyScalar(k);
        target.z += lean * 0.45 * k;
        target.x -= this.tiltNow * 0.45 * k;
        hint = new THREE.Vector3(s * 0.7, -0.6, -0.4);
      }
      if (s < 0 && extra.fist) {
        target = local(extra.fist);
        hint = new THREE.Vector3(-0.8, -0.5, -0.5);
      }
      this.hands[i].lerp(target, Math.min(1, dt * (wave || extra.fist ? 15 : 9)));
      const hand = this.hands[i].clone();
      const e = elbow(shoulder, hand, hint, ARM[0] * k, ARM[1] * k);
      aim(bones[BONE.upper[i]], shoulder, e);
      aim(bones[BONE.fore[i]], e, hand);
      bones[BONE.item[i]].position.copy(hand);
      (s > 0 ? this.hand : this.rightHand).copy(hand).applyMatrix4(mesh.matrixWorld);
    });
  }

  /** 荷物へ手をのばす割合：取る・置くときに、のばしてもどす */
  private bend(p: Pose): number {
    if (p.state !== 'take' && p.state !== 'put') return 0;
    return Math.sin(Math.PI * Math.min(1, p.t / PEOPLE.bagTime));
  }
}
