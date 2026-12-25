// 素材（布、床、金属、ガラスなど）。もようは全部コードで描く。
import * as THREE from 'three';
import { COLORS } from '../config';
import { makeRandom } from '../sim/random';

type Draw = (c: CanvasRenderingContext2D, w: number, h: number, rand: () => number) => void;

function canvasTexture(w: number, h: number, draw: Draw, color = true): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  draw(canvas.getContext('2d')!, w, h, makeRandom(w * 31 + h));
  const t = new THREE.CanvasTexture(canvas);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  if (color) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** 白地に、明るい点と暗い点をまく。素材の色とかけ合わせて使う。 */
const speckle = (size: number, count: number, depth: number, dot: number) =>
  canvasTexture(size, size, (c, w, h, rand) => {
    c.fillStyle = '#e4e4e4';
    c.fillRect(0, 0, w, h);
    for (let i = 0; i < count; i++) {
      const v = Math.round(228 + (rand() - 0.6) * depth);
      c.fillStyle = `rgb(${v},${v},${v})`;
      const s = 0.6 + rand() * dot;
      c.fillRect(rand() * w, rand() * h, s, s);
    }
  });

/** バスの座席の布（モケット）。細かい織り目と、短い線のもよう。 */
const moquette = canvasTexture(512, 512, (c, w, h, rand) => {
  c.fillStyle = '#c9c9c9';
  c.fillRect(0, 0, w, h);
  for (let y = 0; y < h; y += 2)
    for (let x = 0; x < w; x += 2) {
      const v = 178 + Math.round(rand() * 60);
      c.fillStyle = `rgb(${v},${v},${v})`;
      c.fillRect(x, y, 2, 2);
    }
  // もよう：さくらの花びらを、向きを変えて並べる（「さくら公園前」を通るバスなので）
  const petal = (x: number, y: number, size: number, angle: number, color: string) => {
    c.save();
    c.translate(x, y);
    c.rotate(angle);
    c.fillStyle = color;
    c.beginPath();
    c.moveTo(0, size);
    c.bezierCurveTo(-size * 0.95, size * 0.3, -size * 0.7, -size * 0.8, -size * 0.2, -size);
    c.lineTo(0, -size * 0.68); // 花びらの先の切れこみ
    c.lineTo(size * 0.2, -size);
    c.bezierCurveTo(size * 0.7, -size * 0.8, size * 0.95, size * 0.3, 0, size);
    c.fill();
    c.restore();
  };
  for (let i = 0; i < 4; i++)
    for (let j = 0; j < 4; j++) {
      const x = i * 128 + (j % 2) * 64 + 32;
      const y = j * 128 + 64;
      const turn = ((i * 3 + j * 5) % 8) * (Math.PI / 4) + 0.3;
      petal(x, y, 25, turn, 'rgba(255,255,255,0.62)');
      petal(x + 52, y + 44, 13, turn + 2, 'rgba(14,20,46,0.42)');
    }
});

const ribs = canvasTexture(128, 128, (c, w, h) => {
  c.fillStyle = '#dcdcdc';
  c.fillRect(0, 0, w, h);
  for (let x = 0; x < w; x += 16) {
    c.fillStyle = '#a2a2a2';
    c.fillRect(x, 0, 5, h);
    c.fillStyle = '#f4f4f4';
    c.fillRect(x + 5, 0, 2, h);
  }
});

const brushed = canvasTexture(
  256,
  256,
  (c, w, h, rand) => {
    c.fillStyle = '#9a9a9a';
    c.fillRect(0, 0, w, h);
    for (let i = 0; i < 1500; i++) {
      const v = 110 + Math.round(rand() * 110);
      c.fillStyle = `rgba(${v},${v},${v},0.5)`;
      c.fillRect(0, rand() * h, w, 1);
    }
  },
  false,
);

const tiles = canvasTexture(256, 256, (c, w, h, rand) => {
  for (let y = 0; y < 4; y++)
    for (let x = 0; x < 4; x++) {
      const v = 205 + Math.round(rand() * 40);
      c.fillStyle = `rgb(${v},${v},${v})`;
      c.fillRect(x * 64, y * 64, 64, 64);
    }
  c.strokeStyle = '#777';
  c.lineWidth = 2;
  for (let i = 0; i <= 4; i++) {
    c.strokeRect(i * 64, -4, 0.1, h + 8);
    c.strokeRect(-4, i * 64, w + 8, 0.1);
  }
});

const fine = speckle(256, 9000, 40, 1.2);
const terrazzo = speckle(512, 9000, 150, 2.6);

/** 1メートルの中で、もようを何回くり返すか */
export interface Surface {
  material: THREE.MeshStandardMaterial;
  repeat: number;
}
export const surface = (
  color: number,
  roughness: number,
  extra: THREE.MeshStandardMaterialParameters = {},
  repeat = 1,
): Surface => ({ material: new THREE.MeshStandardMaterial({ color, roughness, metalness: 0, ...extra }), repeat });

export const S = {
  floor: surface(COLORS.floor, 0.5, { map: terrazzo }, 2),
  standing: surface(COLORS.standing, 0.5, { map: terrazzo }, 2),
  wheelchair: surface(COLORS.wheelchair, 0.5, { map: terrazzo }, 2),
  aisle: surface(COLORS.aisle, 0.62, { map: ribs, bumpMap: ribs, bumpScale: 0.6 }, 5),
  line: surface(COLORS.line, 0.55),
  wall: surface(COLORS.wall, 0.55, { map: fine, bumpMap: fine, bumpScale: 0.15 }, 3),
  wallLow: surface(COLORS.wallLow, 0.6, { map: fine, bumpMap: fine, bumpScale: 0.3 }, 3),
  ceiling: surface(COLORS.ceiling, 0.7, { emissive: 0xfff3e4, emissiveIntensity: 0.3 }),
  partition: surface(COLORS.partition, 0.45, { map: fine }, 3),
  plastic: surface(COLORS.plastic, 0.42),
  shell: surface(COLORS.shell, 0.5, { map: fine, bumpMap: fine, bumpScale: 0.2 }, 3),
  seat: surface(COLORS.seat, 0.95, { map: moquette, bumpMap: moquette, bumpScale: 0.8 }, 3.2),
  seatPlain: surface(0x7d766c, 0.95, { map: moquette, bumpMap: moquette, bumpScale: 0.8 }, 3.2), // ふつうのバスの席。青は、回る席だけに使う
  piping: surface(0x123c80, 0.8),
  footPlate: surface(COLORS.footPlate, 0.6, { map: terrazzo }, 3),
  steel: surface(COLORS.steel, 0.5, { metalness: 1, roughnessMap: brushed }, 2),
  rubber: surface(COLORS.rubber, 0.75),
  fareBox: surface(COLORS.fareBox, 0.4, { metalness: 0.35, map: fine }, 3),
  glass: surface(COLORS.glass, 0.04, { transparent: true, opacity: 0.16, envMapIntensity: 1.6, depthWrite: false }),
  darkGlass: surface(0x0c0f13, 0.08, { envMapIntensity: 1.2 }),
  body: surface(0xf3f3f1, 0.3, { envMapIntensity: 0.8 }),
  bodyLow: surface(0x8c9196, 0.35, { envMapIntensity: 0.8 }),
  sidewalk: surface(COLORS.sidewalk, 0.9, { map: tiles }, 0.8),
  road: surface(COLORS.road, 0.95, { map: terrazzo }, 0.7),
  tactile: surface(0x80672a, 0.8),
  lamp: surface(0xffffff, 0.5, { emissive: 0xffe6c4, emissiveIntensity: 1.5 }),
  tyre: surface(0x25262a, 0.9),
  tailLamp: surface(0xb3202a, 0.4, { emissive: 0xd8202c, emissiveIntensity: 0.9 }),
  strap: surface(0xe9e7e0, 0.45),
  belt: surface(0x55585c, 0.8),
  redPlastic: surface(0x8d1722, 0.35, { emissive: 0x8d1722, emissiveIntensity: 0.35 }),
} as const;

/** 同じ大きさのもようが並ぶように、位置から貼り方を決める */
export function worldUV(geo: THREE.BufferGeometry, repeat: number): THREE.BufferGeometry {
  const p = geo.getAttribute('position');
  const n = geo.getAttribute('normal');
  const uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) {
    const ax = Math.abs(n.getX(i));
    const ay = Math.abs(n.getY(i));
    const az = Math.abs(n.getZ(i));
    const [u, v] =
      ay >= ax && ay >= az ? [p.getX(i), p.getZ(i)] : ax >= az ? [p.getZ(i), p.getY(i)] : [p.getX(i), p.getY(i)];
    uv[i * 2] = u * repeat;
    uv[i * 2 + 1] = v * repeat;
  }
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return geo;
}

export const FONT = '"Hiragino Sans","Yu Gothic UI","Noto Sans JP","Noto Sans CJK JP",sans-serif';

/** 文字や絵を描いた板。light = 自分で光る画面。 */
export function sign(w: number, h: number, draw: (c: CanvasRenderingContext2D, W: number, H: number) => void, light = false) {
  const px = Math.min(1024, Math.round(900 * Math.max(w, 0.3)));
  const map = canvasTexture(px, Math.round((px * h) / w), (c, W, H) => {
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    draw(c, W, H);
  });
  const material = light
    ? new THREE.MeshBasicMaterial({ map, toneMapped: false })
    : new THREE.MeshStandardMaterial({ map, roughness: 0.5 });
  return new THREE.Mesh(new THREE.PlaneGeometry(w, h), material);
}

/** 決めた幅に入るように、文字を小さくして描く */
export function fitText(c: CanvasRenderingContext2D, text: string, x: number, y: number, size: number, maxWidth: number) {
  c.font = `700 ${size}px ${FONT}`;
  const w = c.measureText(text).width;
  if (w > maxWidth) c.font = `700 ${(size * maxWidth) / w}px ${FONT}`;
  c.fillText(text, x, y);
}

/** 金属やガラスに映りこむ景色。暖かい天井の明かりと、夕方の窓。 */
export function makeReflections(renderer: THREE.WebGLRenderer): THREE.Texture {
  const s = new THREE.Scene();
  const add = (x: number, y: number, z: number, w: number, h: number, d: number, color: number, power = 1) => {
    const m = new THREE.Mesh(
      new THREE.BoxGeometry(w, h, d),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(power), side: THREE.DoubleSide }),
    );
    m.position.set(x, y, z);
    s.add(m);
  };
  add(0, 0, 0, 6, 3, 14, 0x96928c, 0.9);
  add(0, -1.45, 0, 6, 0.05, 14, 0x55534f, 0.7);
  for (const x of [-1, 1]) add(x, 1.4, 0, 0.3, 0.05, 11, 0xfff0da, 9);
  for (const x of [-2.9, 2.9]) add(x, 0.4, 0, 0.05, 1.1, 12, 0x55688f, 1.1);
  const pmrem = new THREE.PMREMGenerator(renderer);
  const t = pmrem.fromScene(s, 0.03).texture;
  pmrem.dispose();
  return t;
}
