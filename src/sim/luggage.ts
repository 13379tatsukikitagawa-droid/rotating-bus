// 真ん中の荷物おき場。荷物を本のように立てて、輪の長い方向に並べる。
import { LUGGAGE, RING, RINGS } from '../config';
import { ringCenterZ, straightLength } from './ring';

export interface Slot {
  /** 1から始まる番号 */
  number: number;
  x: number;
  z: number;
  /** その場所の、左右の広さの半分（はしは丸いので少しせまい） */
  halfWidth: number;
}

export function luggageSlots(ring: number): Slot[] {
  const { zStart, wellR } = RINGS[ring];
  const cz = ringCenterZ(zStart);
  return Array.from({ length: LUGGAGE.slots }, (_, i) => {
    const dz = (i - (LUGGAGE.slots - 1) / 2) * LUGGAGE.pitch;
    const over = Math.max(0, Math.abs(dz) + LUGGAGE.bag.depth / 2 - straightLength / 2);
    return {
      number: i + 1,
      x: RING.centerX,
      z: cz + dz,
      halfWidth: Math.sqrt(Math.max(0, wellR ** 2 - over ** 2)),
    };
  });
}
