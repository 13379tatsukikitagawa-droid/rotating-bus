// 満員バスの人の、大きな動き。ことばの種類ごとに、体のかたむき、手、首ふりを決める。
import * as THREE from 'three';
import { PLAIN } from '../config';
import type { Rider } from '../sim/plain';

export interface Gesture {
  /** 前へのかたむき、横へのかたむき（ラジアン） */
  lean: number;
  tilt: number;
  /** とび上がる高さ（メートル） */
  hop: number;
  /** 首を横にふる角度 */
  shake: number;
  nod: number;
  /** 手の場所（体から見た位置、身長1.7mのとき）。[左手, 右手] */
  hands: [THREE.Vector3 | null, THREE.Vector3 | null];
}
const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
/** 0 → 1 → 0。始めはすばやく、終わりはゆっくり */
const swell = (t: number, up: number, end: number) => {
  if (t <= 0 || t >= end) return 0;
  return t < up ? Math.sin((t / up) * (Math.PI / 2)) : Math.cos(((t - up) / (end - up)) * (Math.PI / 2)) ** 0.8;
};

/** near = 自分までの距離。近い人は、顔が画面に入りこまないよう、前へかたむけない */
export function gestureOf(r: Rider, near: number): Gesture | null {
  const { react } = r;
  if (!react || react.t < 0) return null;
  const { t, side, kind } = react;
  const end = PLAIN.reactTime;
  const room = Math.min(1, Math.max(0, (near - 0.42) / 0.4));
  if (kind === 'startle') {
    // びくっとして、両手を上げ、のけぞる
    const k = swell(t, 0.12, 1);
    return { lean: -0.2 * k, tilt: 0.06 * side * k, hop: 0.055 * Math.max(0, Math.sin(Math.min(1, t / 0.28) * Math.PI)), shake: 0, nod: -0.12 * k, hands: k > 0.15 ? [v(0.25, 1.36, 0.2), v(-0.25, 1.36, 0.2)] : [null, null] };
  }
  if (kind === 'stagger') {
    // 横へ大きくよろけて、手でバランスをとる
    const k = swell(t, 0.18, end);
    const s = Math.sin(t * 7.5) * side;
    return { lean: 0.1 * k * Math.sin(t * 5) * room, tilt: 0.34 * s * k, hop: 0, shake: 0, nod: 0.05 * k, hands: k > 0.2 ? [v(0.42, 1.18 + 0.2 * s, 0.14), v(-0.42, 1.18 - 0.2 * s, 0.14)] : [null, null] };
  }
  if (kind === 'sigh') {
    // 肩を落として、首をゆっくりふる
    const k = swell(t, 0.35, end);
    return { lean: 0.17 * k * room, tilt: 0, hop: 0, shake: 0.42 * Math.sin(t * 9) * k, nod: 0.24 * k, hands: k > 0.2 ? [v(0.33, 1.04, 0.2), v(-0.33, 1.04, 0.2)] : [null, null] };
  }
  // 身を乗り出して、こぶしをふり、どなる
  const k = swell(t, 0.16, end);
  const beat = Math.abs(Math.sin(t * 10));
  return { lean: (0.13 + 0.11 * beat) * k * room, tilt: 0.05 * side * k, hop: 0.02 * beat * k, shake: 0.1 * Math.sin(t * 17) * k, nod: 0.06 * k, hands: k > 0.15 ? [v(0.22, 0.98, 0.06), v(-0.24, 1.4 + 0.16 * beat, 0.22)] : [null, null] };
}
