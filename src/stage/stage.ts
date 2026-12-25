// 「ふつうのバス」と「回転バス」を、同じやり方で動かすための約束。
import * as THREE from 'three';
import { DOORS } from '../config';
import type { Ride } from '../sim/cues';
import type { Lamp } from '../sim/game';
import type { Place } from '../sim/layout';
import type { Point } from '../sim/walk';
import type { BusView } from '../view/busView';
import { mergeStatic } from '../view/parts';

export interface Hint {
  text: string;
  action: boolean;
}
export interface Shared {
  look: { yaw: number; pitch: number };
  /** 自分の目 */
  eye: THREE.PerspectiveCamera;
  touch: MediaQueryList;
  looked(): boolean;
  /** その向きへ、なめらかに視界を回す */
  face(yaw: number): void;
  /** もう1つのバスへ移る */
  change(): void;
}
export interface Stage {
  name: 'plain' | 'ring';
  group: THREE.Group;
  roof: THREE.Group;
  bus: BusView;
  inside: THREE.Group;
  above: THREE.Group;
  game: Ride & { pos: Point; eye: number; phase: string; busGone: boolean; update(dt: number, move: Point): void; reset(): void };
  /** 見回せる場面か */
  readonly canLook: boolean;
  readonly canWalk: boolean;
  act(): void;
  /** 次に行く所。スマホで前へ進むと、そちらをゆっくり向く。なければ null */
  guide(): Point | null;
  /** たたかれたり、ぶつかったりしたときの、画面のゆれ（ラジアン） */
  jolt?(): { pitch: number; yaw: number; roll: number };
  setPeople(on: boolean): void;
  /** 物や人を動かす。影を計算し直すなら true */
  frame(dt: number, topView: boolean): boolean;
  hint(place: Place): Hint;
  lamp(): Lamp | '';
  /** 左上に出す一言 */
  info(place: Place): string;
}

export const placeNames: Record<Place, string> = { outside: '外の歩道', door: 'ドア', driver: '運転席の横', aisle: '通路', standing: '立つ場所', ring: '座席' };

/** そこを見るための、視界の向き */
export const yawTo = (from: Point, to: Point) => Math.atan2(from.x - to.x, from.z - to.z);
/** 今見ている向きから、どれだけずれているか（ラジアン） */
export function offBy(from: Point, to: Point, yaw: number) {
  const d = yawTo(from, to) - yaw;
  return Math.abs(Math.atan2(Math.sin(d), Math.cos(d)));
}

/** 降り口は、今見ている向きから見てどちらか */
export function exitSide(pos: Point, yaw: number): string {
  const dx = -0.3 - pos.x;
  const dz = (DOORS.exit.zStart + DOORS.exit.zEnd) / 2 - pos.z;
  const front = -Math.sin(yaw) * dx - Math.cos(yaw) * dz;
  const right = Math.cos(yaw) * dx - Math.sin(yaw) * dz;
  const angle = Math.atan2(right, front);
  if (Math.abs(angle) < 0.6) return '前';
  if (Math.abs(angle) > 2.2) return '後ろ';
  return angle > 0 ? '右' : '左';
}

/** 車体をまとめて軽くし、天井を別にする（上から見るときに消すため） */
export function assemble(bus: BusView, straps: THREE.Group) {
  bus.roof.add(straps);
  bus.group.remove(bus.roof);
  return { body: mergeStatic(bus.group), roof: new THREE.Group().add(mergeStatic(bus.roof), bus.screen) };
}
