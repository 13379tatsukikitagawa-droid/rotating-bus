// 乗客の服、髪、体つきを決める。どちらのバスでも、同じ人たちが乗る。
import * as THREE from 'three';
import { S } from './materials';
import { buildPerson, type Bag, type Hair, type Look, type Top } from './personView';

type Kind = Pick<Look, 'top' | 'bottom'> & {
  height: [number, number];
  build: [number, number];
  colors: number[];
  bottoms: number[];
  hair: Hair[];
  hairColors: number[];
  bags: Bag[];
  inner: number;
  scarf: number;
};

const black = [0x17130f, 0x1d1713, 0x241a14];
const brown = [0x2b1c13, 0x3a2618, 0x4c3220, 0x17130f];
export const gray = [0x9b9994, 0xb9b7b2, 0x74726e];
const dark = [0x23262c, 0x2f3238, 0x1c1e22, 0x3a3733];

// 冬の夕方の路線バスに乗っていそうな人たち。
// 青は座席だけに使うので、服はおちついた色にする。
const kinds: Kind[] = [
  { top: 'coat', bottom: 'pants', height: [1.66, 1.8], build: [0.98, 1.12], colors: [0x2b2d33, 0x4a4138, 0x5a4a39, 0x3d4046], bottoms: dark, hair: ['short', 'short', 'thin'], hairColors: [...black, 0x55524d], bags: ['brief', 'brief', 'shoulder'], inner: 0xe8e8e6, scarf: 0.4 },
  { top: 'coat', bottom: 'skirt', height: [1.53, 1.65], build: [0.86, 0.96], colors: [0xb99b78, 0xc9bba7, 0x7d3b3f, 0x6b6257], bottoms: [0x3a3438, 0x4d443d], hair: ['bob', 'long', 'bun'], hairColors: brown, bags: ['tote', 'shoulder', 'tote'], inner: 0xe9dfd2, scarf: 0.5 },
  { top: 'down', bottom: 'pants', height: [1.55, 1.78], build: [0.92, 1.05], colors: [0x5c6549, 0x34363b, 0x86503f, 0xa89f90, 0x6f6078, 0x8c8f92], bottoms: [0x3a4048, 0x2f3238, 0x6d6353], hair: ['short', 'pony', 'bob', 'knitCap'], hairColors: brown, bags: ['backpack', 'shoulder', 'none'], inner: 0xd8d4cc, scarf: 0.15 },
  { top: 'blazer', bottom: 'skirt', height: [1.52, 1.62], build: [0.84, 0.92], colors: [0x2c2f3a, 0x33353b], bottoms: [0x4b4f59, 0x5d4a45], hair: ['bob', 'pony', 'long'], hairColors: black, bags: ['backpack', 'shoulder'], inner: 0xf1f1ef, scarf: 0.4 },
  { top: 'blazer', bottom: 'pants', height: [1.62, 1.76], build: [0.88, 0.98], colors: [0x2c2f3a, 0x33353b], bottoms: [0x4b4e55, 0x3a3c42], hair: ['short'], hairColors: black, bags: ['backpack', 'backpack', 'shoulder'], inner: 0xf1f1ef, scarf: 0.2 },
  { top: 'suit', bottom: 'pants', height: [1.65, 1.8], build: [0.98, 1.14], colors: [0x33363d, 0x464a50, 0x2a2b30], bottoms: [0x33363d, 0x2a2b30], hair: ['short', 'thin'], hairColors: [...black, 0x6c6964], bags: ['brief'], inner: 0xf0f0ee, scarf: 0.1 },
  { top: 'hoodie', bottom: 'pants', height: [1.6, 1.8], build: [0.92, 1.04], colors: [0x8b8d8f, 0x6f3036, 0x3f4a42, 0xc2b8a6], bottoms: [0x4a4d54, 0x5c5346], hair: ['short', 'pony', 'knitCap'], hairColors: brown, bags: ['backpack', 'none'], inner: 0xe4e4e0, scarf: 0 },
  { top: 'knit', bottom: 'pants', height: [1.46, 1.6], build: [0.95, 1.1], colors: [0x8a6f86, 0x9c7a5a, 0x7c8271, 0x8b8178], bottoms: [0x55504b, 0x6a625a], hair: ['bob', 'bun', 'thin', 'short'], hairColors: gray, bags: ['tote', 'shoulder'], inner: 0xe5dccd, scarf: 0.5 },
];
const skins = [0xecc9ae, 0xe2ba9c, 0xf1d3bd, 0xd6ab8a];
const bagColors = [0x2a2622, 0x5d4430, 0x3d4138, 0x74343a, 0x8d816f, 0x1f2125];
const scarves = [0x8c3a3f, 0xc7b89b, 0x5f6661, 0x8d8f92, 0xb07a3c];

/** 布のざらざら。全員で同じ素材を使い、色は人形ごとにつける。 */
export function clothMaterial() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 64;
  const c = canvas.getContext('2d')!;
  for (let y = 0; y < 64; y++)
    for (let x = 0; x < 64; x++) {
      const v = 120 + (((x >> 1) + (y >> 1)) % 2) * 60 + ((x * 7 + y * 13) % 5) * 10;
      c.fillStyle = `rgb(${v},${v},${v})`;
      c.fillRect(x, y, 1, 1);
    }
  const bump = new THREE.CanvasTexture(canvas);
  bump.wrapS = bump.wrapT = THREE.RepeatWrapping;
  bump.repeat.set(3, 3);
  return new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.86, bumpMap: bump, bumpScale: 0.25 });
}

/** となりの人と同じ服が続かないように、1人ずつ服を決める */
export function lookMaker(rand: () => number) {
  const pick = <T,>(a: readonly T[]) => a[Math.floor(rand() * a.length)];
  const range = ([a, b]: [number, number]) => a + (b - a) * rand();
  let last = -1;
  const used = kinds.map(() => 0); // 同じ色が続かないように、順番に使う
  const makeLook = (i: number, kind?: number): Look => {
    // となりの人と同じ服の種類が続かないようにする
    let n = Math.floor(rand() * kinds.length);
    if (n === last) n = (n + 1 + Math.floor(rand() * (kinds.length - 1))) % kinds.length;
    if (kind !== undefined) n = kind;
    last = n;
    const kd = kinds[n];
    const wearsScarf = rand() < kd.scarf;
    return {
      height: range(kd.height), build: range(kd.build),
      top: kd.top as Top, topColor: kd.colors[used[n]++ % kd.colors.length], inner: kd.inner,
      bottom: kd.bottom, bottomColor: pick(kd.bottoms),
      hair: pick(kd.hair), hairColor: pick(kd.hairColors), skin: pick(skins),
      bag: pick(kd.bags), bagColor: pick(bagColors), shoes: pick([0x1a1a1c, 0x3b2a20, 0x6a655e, 0x2a2c30, 0x4a3a30]),
      scarf: wearsScarf ? pick(scarves) : undefined,
      mask: i % 3 === 0,
      left: 'hang', right: 'hang',
      nod: 0.05 + rand() * 0.12, turn: (rand() - 0.5) * 0.7,
    };
  };
  return makeLook;
}
/** お年寄りの服の番号 */
export const elderKind = kinds.length - 1;

/** 運転手：前（-z）を向いて、ハンドルをにぎる */
export function buildDriver(base: Look, cloth: THREE.Material): THREE.Mesh {
  const driverLook: Look = {
    ...base, height: 1.7, build: 1.02, top: 'uniform', topColor: 0x3a3e45, inner: 0xf0f0ee, bottom: 'pants',
    bottomColor: 0x2b2d32, hair: 'cap', hairColor: 0x201a16, bag: 'none', scarf: undefined, mask: false,
    left: 'wheel', right: 'wheel', nod: 0, turn: 0, shoes: 0x17181a,
  };
  const driver = new THREE.Mesh(buildPerson(driverLook, true, true), cloth);
  driver.rotation.y = Math.PI;
  driver.castShadow = driver.receiveShadow = true;
  return driver;
}

export const STRAP_DROP = 0.3; // 棒から、輪の下まで
/** つり革を1つ。向きは、輪が通路の前後を向く */
export function buildStrap(): THREE.Group {
  const strap = new THREE.Group();
  const belt = new THREE.Mesh(new THREE.BoxGeometry(0.004, STRAP_DROP - 0.09, 0.024), S.belt.material);
  belt.position.y = -(STRAP_DROP - 0.09) / 2;
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.045, 0.009, 10, 28), S.strap.material);
  ring.position.y = -STRAP_DROP + 0.045;
  ring.rotation.y = Math.PI / 2;
  const slider = new THREE.Mesh(new THREE.CylinderGeometry(0.021, 0.021, 0.034, 14), S.strap.material);
  slider.rotation.x = Math.PI / 2;
  strap.add(belt, ring, slider);
  return strap;
}

/** 自分の体（すわって下を見たときに見える） */
export function buildMe(base: Look, cloth: THREE.Material): THREE.Mesh {
  const me = new THREE.Mesh(
    buildPerson({
      ...base, height: 1.66, build: 0.95, top: 'knit', topColor: 0x4b5a55, inner: 0xe9e4da, bottom: 'pants', bottomColor: 0x3a3d44,
      bag: 'none', scarf: undefined, left: 'lap', right: 'lap', shoes: 0x3b2a20, headless: true, legs: 0.85,
    }, true),
    cloth,
  );
  me.castShadow = me.receiveShadow = true;
  me.visible = false;
  return me;
}
