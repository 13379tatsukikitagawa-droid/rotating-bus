// 外の景色。冬の夕方の、架空の町。
import * as THREE from 'three';
import { BUS, STOP_NAME } from '../config';
import { sideWall } from '../sim/layout';
import { makeRandom } from '../sim/random';
import { FONT, S, fitText, sign } from './materials';
import { box, pipe } from './parts';

/** 夕方の空。上は深い青、地平線は少しだけ赤い。 */
export function makeSky(): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = 8;
  c.height = 512;
  const g = c.getContext('2d')!;
  const grad = g.createLinearGradient(0, 0, 0, 512);
  grad.addColorStop(0, '#141b33');
  grad.addColorStop(0.3, '#2c3a60');
  grad.addColorStop(0.43, '#6d6484');
  grad.addColorStop(0.49, '#c98f7c');
  grad.addColorStop(0.505, '#8d6d6c');
  grad.addColorStop(1, '#2a2a30');
  g.fillStyle = grad;
  g.fillRect(0, 0, 8, 512);
  const t = new THREE.CanvasTexture(c);
  t.mapping = THREE.EquirectangularReflectionMapping;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** 窓に明かりがついたビルの壁 */
function windows(seed: number): THREE.CanvasTexture {
  const rand = makeRandom(seed);
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const g = c.getContext('2d')!;
  g.fillStyle = '#23262f';
  g.fillRect(0, 0, 256, 256);
  for (let y = 0; y < 8; y++)
    for (let x = 0; x < 8; x++) {
      const r = rand();
      g.fillStyle = r < 0.2 ? '#f0c27e' : r < 0.28 ? '#d9cdb8' : r < 0.32 ? '#a9bccf' : '#2c313b';
      g.fillRect(x * 32 + 8, y * 32 + 10, 16, 12);
    }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

export function buildOutside(): THREE.Group {
  const g = new THREE.Group();
  const rand = makeRandom(77);
  const y = -BUS.floorAboveGround;
  const curb = -sideWall - 0.12;

  g.add(box(-6, curb, y - 0.2, y, -40, 50, S.sidewalk, 0, false));
  g.add(box(curb, curb + 0.02, y - 0.16, y, -40, 50, S.wallLow, 0, false));
  g.add(box(curb, 60, y - 0.18, y - 0.15, -40, 50, S.road, 0, false));
  g.add(box(-60, -6, y - 0.18, y - 0.02, -40, 50, S.road, 0, false));
  // 点字ブロック
  g.add(box(-1.0, -0.7, y, y + 0.004, 2, 10, S.tactile, 0, false));
  // 車線の線
  for (let z = -30; z < 40; z += 5) g.add(box(3.6, 3.72, y - 0.15, y - 0.146, z, z + 2.5, S.line, 0, false));

  // ビル
  const maps = [1, 2, 3].map((s) => new THREE.MeshBasicMaterial({ map: windows(s), fog: true }));
  for (const side of [-1, 1])
    for (let row = 0; row < 2; row++)
      for (let z = -44; z < 56; ) {
        const w = 5 + rand() * 6;
        const h = (row ? 7 : 3.5) + rand() * (row ? 9 : 4.5);
        const d = 6;
        const geo = new THREE.BoxGeometry(d, h, w - 0.6);
        const uv = geo.getAttribute('uv');
        for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * Math.round(w / 6 + 0.4), uv.getY(i) * Math.round(h / 8 + 0.4));
        const m = new THREE.Mesh(geo, maps[Math.floor(rand() * maps.length)]);
        const x = side < 0 ? -9.5 - row * 9 : 13 + row * 10;
        m.position.set(x + side * (d / 2 + rand()), y + h / 2, z + w / 2);
        g.add(m);
        z += w;
      }
  // 街灯
  const glow = new THREE.MeshBasicMaterial({ color: 0xffdba6 });
  for (const x of [-5.4, 9.5])
    for (let z = -26; z < 40; z += 11) {
      g.add(pipe([[x, y, z], [x, 4.6, z], [x + (x < 0 ? 0.9 : -0.9), 4.75, z]], 0.05, S.plastic, 0.3));
      const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.06, 0.18), glow);
      lamp.position.set(x + (x < 0 ? 1.1 : -1.1), 4.72, z);
      g.add(lamp);
    }

  // バス停の柱
  const px = -2.15;
  const pz = 4.3;
  g.add(pipe([[px, y, pz], [px, 2.1, pz]], 0.03));
  g.add(box(px - 0.16, px + 0.16, y, y + 0.08, pz - 0.16, pz + 0.16, S.plastic, 0.02));
  for (const ry of [0, Math.PI]) {
    const board = sign(0.52, 0.74, (c, w, h) => {
      c.fillStyle = '#f4f2ec';
      c.fillRect(0, 0, w, h);
      c.fillStyle = '#2b2e34';
      c.fillRect(0, 0, w, h * 0.3);
      c.fillStyle = '#fff';
      fitText(c, 'バスのりば', w / 2, h * 0.16, h * 0.13, w * 0.9);
      c.fillStyle = '#1c1f24';
      fitText(c, STOP_NAME, w / 2, h * 0.42, h * 0.115, w * 0.9);
      c.fillRect(w * 0.1, h * 0.52, w * 0.8, h * 0.006);
      c.font = `500 ${h * 0.055}px ${FONT}`;
      ['16  05 17 29 41 53', '17  02 12 22 32 42 52', '18  02 14 26 38 50', '19  05 20 40'].forEach((t, i) =>
        c.fillText(t, w / 2, h * (0.6 + i * 0.09)),
      );
    });
    board.position.set(px, 1.55, pz + (ry ? -0.024 : 0.024));
    board.rotation.y = ry;
    g.add(board);
  }
  g.add(box(px - 0.275, px + 0.275, 1.165, 1.935, pz - 0.022, pz + 0.022, S.steel, 0.01));
  return g;
}
