// 寸法の線と数字。数字は必ず config.ts から作る。
import * as THREE from 'three';
import { AISLE, BUS, COLORS, DOORS, DRIVER, PLAIN, RING, STANDING, WHEELCHAIR } from '../config';
import { endWall, sideWall } from '../sim/layout';

type V = [number, number, number];

function textSprite(text: string, height: number): THREE.Sprite {
  const px = 64;
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d')!;
  const font = `700 ${px}px "Hiragino Sans","Yu Gothic UI","Noto Sans JP","Noto Sans CJK JP",sans-serif`;
  ctx.font = font;
  canvas.width = Math.ceil(ctx.measureText(text).width) + 40;
  canvas.height = px + 32;
  ctx.font = font;
  ctx.fillStyle = '#fff';
  ctx.beginPath();
  ctx.roundRect(0, 0, canvas.width, canvas.height, 14);
  ctx.fill();
  ctx.fillStyle = '#111417';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 20, canvas.height / 2 + 4);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map, transparent: true }));
  sprite.scale.set((height * canvas.width) / canvas.height, height, 1);
  return sprite;
}

const darkLine = new THREE.LineBasicMaterial({ color: COLORS.measure });
const lightLine = new THREE.LineBasicMaterial({ color: 0xffffff });

function measure(group: THREE.Group, name: string, a: V, b: V, textHeight: number, at = 0.5, lift: V = [0, 0, 0], dark = false) {
  const A = new THREE.Vector3(...a);
  const B = new THREE.Vector3(...b);
  const dir = B.clone().sub(A).normalize();
  // はしの短い線
  const tick = (Math.abs(dir.y) > 0.5 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(-dir.z, 0, dir.x)).multiplyScalar(0.05);
  const pts = [A, B];
  for (const p of [A, B]) pts.push(p.clone().add(tick), p.clone().sub(tick));
  group.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(pts), dark ? darkLine : lightLine));
  const label = textSprite(`${name} ${A.distanceTo(B).toFixed(2)}`, textHeight);
  label.position.copy(A).lerp(B, at).add(new THREE.Vector3(...lift));
  group.add(label);
}

/** 車内で見る寸法 */
export function insideMeasures(plain = false): THREE.Group {
  const g = new THREE.Group();
  const m = (n: string, a: V, b: V, at?: number, lift: V = [0, 0.07, 0]) =>
    measure(g, n, a, b, 0.085, at, lift, /^(立つ|車内)/.test(n)); // 明るい床や壁の前では黒い線
  const y = 0.03;
  if (plain) for (const z of [7.3, 8.9]) m('通路の幅', [PLAIN.double, y, z], [BUS.width - PLAIN.double, y, z]);
  else for (const z of [7.15, 3.0]) m('通路の幅', [AISLE.xStart, y, z], [AISLE.xEnd, y, z]);
  m('乗り口', [0.04, y, DOORS.board.zStart], [0.04, y, DOORS.board.zEnd], 0.5, [0.2, 0.07, 0]);
  m('降り口', [0.04, y, DOORS.exit.zStart], [0.04, y, DOORS.exit.zEnd], 0.5, [0.2, 0.07, 0]);
  if (!plain) m('立つ場所の幅', [STANDING.xStart, y, 5.3], [STANDING.xEnd, y, 5.3]);
  if (!plain) m('立つ場所の奥ゆき', [1.2, y, STANDING.zStart], [1.2, y, STANDING.zEnd], 0.6);
  m('車内の高さ', [0.86, 0, STANDING.zStart + 0.06], [0.86, BUS.height, STANDING.zStart + 0.06], 0.62, [0.3, 0, 0]);
  m('車内の幅', [0, 2.05, STANDING.zStart + 0.06], [BUS.width, 2.05, STANDING.zStart + 0.06], 0.6, [0, 0.07, 0]);
  m('段差', [-0.4, -BUS.floorAboveGround, DOORS.exit.zEnd], [-0.4, 0, DOORS.exit.zEnd], 0.5, [0, 0.2, 0]);
  return g;
}

/** 上から見るときの寸法 */
export function topMeasures(plain = false): THREE.Group {
  const g = new THREE.Group();
  const y = 2.6;
  const m = (n: string, a: V, b: V, lift: V = [0, 0, 0], at?: number) => measure(g, n, a, b, 0.2, at, lift, n === '車いす');
  const left = -sideWall;
  const right = BUS.width + sideWall;
  m('全長', [right + 0.75, y, -endWall], [right + 0.75, y, BUS.zEnd + endWall]);
  m('運転席', [right + 0.3, y, 0], [right + 0.3, y, DRIVER.zEnd]);
  if (!plain) {
    m('前の座席', [right + 0.3, y, RING.frontZ], [right + 0.3, y, RING.frontZ + RING.length]);
    m('立つ場所', [right + 0.3, y, STANDING.zStart], [right + 0.3, y, STANDING.zEnd]);
    m('後ろの座席', [right + 0.3, y, RING.rearZ], [right + 0.3, y, RING.rearZ + RING.length]);
  }
  m('乗り口', [left - 0.25, y, DOORS.board.zStart], [left - 0.25, y, DOORS.board.zEnd], [-0.22, 0, -0.3]);
  m('降り口', [left - 0.25, y, DOORS.exit.zStart], [left - 0.25, y, DOORS.exit.zEnd], [-0.22, 0, 0.3]);
  if (plain) m('通路', [PLAIN.double, y, 8.6], [BUS.width - PLAIN.double, y, 8.6]);
  else for (const z of [3.4, 8.6]) m('通路', [AISLE.xStart, y, z], [AISLE.xEnd, y, z]);
  m('外の幅', [left, y, BUS.zEnd + endWall + 0.3], [right, y, BUS.zEnd + endWall + 0.3]);
  if (plain) return g;
  const wz = (STANDING.zStart + STANDING.zEnd) / 2;
  const wx = BUS.width - WHEELCHAIR.width / 2;
  m('車いす', [wx, y, wz - WHEELCHAIR.length / 2], [wx, y, wz + WHEELCHAIR.length / 2], [-0.15, 0, 0]);
  return g;
}
