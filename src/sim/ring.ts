// 回る座席の「形」の計算。画面には関係しない。
import { RING } from '../config';

export interface Pose {
  /** 輪の中心線の上の点 */
  x: number;
  z: number;
  /** 座席が向いている方向（外向き、長さ1） */
  nx: number;
  nz: number;
}

/** まっすぐな部分の長さ */
export const straightLength = RING.length - RING.width;

/** 腰の位置で測った、1周の長さ */
export const lapLength = (rail: number) => 2 * straightLength + 2 * Math.PI * rail;

/** 足元の床の、はしの半径 */
export const outerRadius = RING.width / 2 - RING.clearance;

export function ringCenterZ(zStart: number): number {
  return zStart + RING.length / 2;
}

/**
 * レールを s メートル進んだ場所の、座席の位置と向き。
 * s = 0 は通路側の前のはし。上から見て反時計回りに進む
 * （通路側は後ろへ、窓側は前へ動く）。
 */
export function seatPose(s: number, centerZ: number, rail: number): Pose {
  const L = straightLength;
  const curve = Math.PI * rail;
  const x = RING.centerX;
  const lap = lapLength(rail);
  s = ((s % lap) + lap) % lap;

  if (s < L) return { x, z: centerZ - L / 2 + s, nx: -1, nz: 0 };
  s -= L;
  if (s < curve) {
    const a = s / rail;
    return { x, z: centerZ + L / 2, nx: -Math.cos(a), nz: Math.sin(a) };
  }
  s -= curve;
  if (s < L) return { x, z: centerZ + L / 2 - s, nx: 1, nz: 0 };
  s -= L;
  const a = s / rail;
  return { x, z: centerZ - L / 2, nx: Math.cos(a), nz: -Math.sin(a) };
}
