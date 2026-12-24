// 乗客と運転手。だれが、どんな服で、どんなしせいかを決めて並べる。
import * as THREE from 'three';
import { AISLE, BUS, CROWD, LUGGAGE, RING } from '../config';
import { makeRandom } from '../sim/random';
import type { People, Person } from '../sim/people';
import { readerSpot } from '../sim/people';
import { groundHeight } from '../sim/layout';
import { luggageSlots } from '../sim/luggage';
import { seatPlace } from '../sim/seats';
import type { RingsView } from './ringsView';
import { Rig } from './rigView';
import { S } from './materials';
import { pipe } from './parts';
import { buildPerson, HIP, type Bag, type Hair, type Look, type Top } from './personView';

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
const gray = [0x9b9994, 0xb9b7b2, 0x74726e];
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
function clothMaterial() {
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

const RAIL_X = [1.08, 1.95]; // つり革の棒の位置
const RAIL_Y = 1.95;
export const STRAP_DROP = 0.3; // 棒から、輪の下まで

/** 窓や通路に、何メートルはみ出しているか */
export function sideOverflow(mesh: THREE.Mesh): number {
  mesh.updateMatrixWorld();
  const b = new THREE.Box3().setFromObject(mesh, true);
  return Math.max(b.max.x - BUS.width, AISLE.xEnd - 0.05 - b.min.x, 0);
}

export interface CrowdView {
  people: THREE.Group;
  /** 計算の結果に合わせて、全員を動かす。だれかが動いていたら true */
  update(people: People, offsets: number[], dt: number): boolean;
  driver: THREE.Mesh;
  /** 自分の体（すわって下を見たときに見える） */
  me: THREE.Mesh;
  /** つり革と棒（天井がわ） */
  straps: THREE.Group;
}

/** 1人ぶんの見た目 */
interface Actor {
  /** 立つ・歩く・すわる途中の人形 */
  rig: Rig | null;
  /** すわっているときの人形 */
  seat: THREE.Mesh | null;
  bag: THREE.Object3D | null;
}

export function buildCrowd(model: People, rings: RingsView): CrowdView {
  const placed = model.list;
  const rand = makeRandom(CROWD.seed + 1);
  const pick = <T,>(a: readonly T[]) => a[Math.floor(rand() * a.length)];
  const range = ([a, b]: [number, number]) => a + (b - a) * rand();
  const cloth = clothMaterial();
  const people = new THREE.Group();
  const actors: Actor[] = [];
  const grips = new Map<number, THREE.Vector3>(); // 立つ場所ごとの、つり革をにぎる所
  const straps = new THREE.Group();
  const strapZ: number[][] = RAIL_X.map(() => []);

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

  placed.forEach((p, i) => {
    const sitting = p.state === 'sit';
    const boards = p.state === 'queue' || p.state === 'gone'; // 停留所から乗ってくる人
    // 先にゆずる人は、お年寄りの姿にする
    const look = makeLook(i, p.priority ? kinds.length - 1 : undefined);
    if (p.priority) Object.assign(look, { hair: look.hair === 'short' ? 'thin' : look.hair, hairColor: gray[i % 2] });
    if (boards) {
      Object.assign(look, { left: 'hang', right: 'hold', nod: 0.05 });
      if (look.bag === 'backpack') look.bag = 'none';
    } else if (sitting) {
      // 荷物は真ん中の荷物おき場へ。手もひざも空く。
      look.bag = 'none';
      const phone = rand() < 0.45;
      look.right = phone ? 'phone' : 'lap';
      look.left = 'lap';
      if (phone) Object.assign(look, { nod: 0.42, turn: 0 });
      else if (rand() < 0.3) Object.assign(look, { nod: 0.5, turn: 0.1 }); // 居ねむり
      look.build = Math.min(look.build, 1.02);
      if (p.ring === 0 || p.off) look.legs = 0.8; // 2人がけでは、ひざをそろえる
      look.height = Math.min(look.height, 1.74);
      if (p.off) Object.assign(look, { left: 'lap', right: 'lap', nod: 0.1, turn: 0 }); // 降りるしたく
    } else {
      // 片手でつり革。とどく棒があれば、そこにつり革を下げる。
      const k = look.height / 1.7;
      const s = -1; // 右手
      const sx = p.x + s * 0.155 * k * Math.cos(p.yaw);
      const sz = p.z - s * 0.155 * k * Math.sin(p.yaw);
      const r = Math.abs(sx - RAIL_X[0]) < Math.abs(sx - RAIL_X[1]) ? 0 : 1;
      const gy = RAIL_Y - STRAP_DROP;
      const gz = sz + Math.cos(p.yaw) * 0.1;
      const reach = Math.hypot(RAIL_X[r] - sx, gy - (HIP + 0.465) * k, gz - sz);
      const free = strapZ[r].every((z) => Math.abs(z - gz) > 0.12);
      const elbowRoom = sx < BUS.width - 0.2; // 窓ぎわの手は上げない（ひじが当たるため）
      if (reach < 0.46 * k && free && elbowRoom) {
        strapZ[r].push(gz);
        const dx = RAIL_X[r] - p.x;
        const dz = gz - p.z;
        // 車内の位置を、人形から見た位置に直す
        look.grip = [dx * Math.cos(p.yaw) - dz * Math.sin(p.yaw), gy, dx * Math.sin(p.yaw) + dz * Math.cos(p.yaw)];
        look.right = 'hold';
        if (look.bag === 'none' || look.bag === 'shoulder') look.left = rand() < 0.6 ? 'phone' : 'hang';
      } else {
        look.right = 'phone';
        if (look.bag === 'backpack') look.right = 'hang';
      }
      if (look.bag === 'backpack') {
        // 前にかかえる荷物が、前の人に当たるときは持たない
        const fx = p.x + Math.sin(p.yaw) * 0.3;
        const fz = p.z + Math.cos(p.yaw) * 0.3;
        const blocked = fx > BUS.width - 0.06 || fx < 0.92 || placed.some((q) => q !== p && q.state === 'stand' && Math.hypot(q.x - fx, q.z - fz) < 0.24);
        if (blocked) look.bag = 'none';
      }
      // 手さげが通路や窓にはみ出すなら、持たない
      const hx = p.x + 0.25 * k * Math.cos(p.yaw);
      if ((look.bag === 'tote' || look.bag === 'brief') && (hx < 1.0 || hx > BUS.width - 0.18)) look.bag = 'none';
      if (look.left === 'phone' || look.right === 'phone') {
        look.nod = 0.38;
        look.turn = 0;
        if (look.bag === 'backpack') look.bag = 'none';
      }
    }
    // これから席にすわる人は、荷物を左手に持つ
    if (p.wantsSeat) Object.assign(look, { bag: 'none', left: 'hang', legs: 0.8, build: Math.min(look.build, 1.02), height: Math.min(look.height, 1.74) });

    const actor: Actor = { rig: null, seat: null, bag: null };
    if (!sitting && !boards) {
      // 腕や荷物が窓や通路に出ないか、形を作って調べる
      const test = new THREE.Mesh(buildPerson(look, false), cloth);
      test.position.set(p.x, 0, p.z);
      test.rotation.y = p.yaw;
      if (sideOverflow(test) > 0) {
        Object.assign(look, { left: 'lap', right: 'lap', bag: 'none' });
        test.geometry.dispose();
        test.geometry = buildPerson(look, false);
        // 組んだ手も出る人は、両手を横におろす。厚い上着もやめる
        if (sideOverflow(test) > 0) Object.assign(look, { left: 'hang', right: 'hang', build: 0.9, scarf: undefined, top: look.top === 'down' ? 'coat' : look.top });
      }
      test.geometry.dispose();
      if (look.right === 'hold' && look.grip) grips.set(i, new THREE.Vector3(...look.grip).applyAxisAngle(new THREE.Vector3(0, 1, 0), p.yaw).add(new THREE.Vector3(p.x, 0, p.z)));
    }
    if (sitting || p.wantsSeat) {
      const pose: Look = sitting ? look : { ...look, left: 'lap', right: 'lap', nod: 0.12, turn: 0 };
      actor.seat = new THREE.Mesh(buildPerson(pose, true), cloth);
      actor.seat.castShadow = actor.seat.receiveShadow = true;
      people.add(actor.seat);
    }
    if (!sitting || p.off) {
      actor.rig = new Rig(sitting ? { ...look, left: 'hang', right: 'hang' } : look, cloth);
      people.add(actor.rig.mesh);
    }
    if (sitting && p.off) actor.bag = rings.ownBags.get(p.slot!) ?? null;
    if (p.wantsSeat) actor.bag = rings.newBag(i);
    if (actor.bag) people.add(actor.bag);
    actors.push(actor);
  });

  const hold = new THREE.Vector3();
  const update: CrowdView['update'] = (now, offsets, dt) => {
    let busy = false;
    now.list.forEach((p, i) => {
      const { rig, seat, bag } = actors[i];
      const gone = p.state === 'gone';
      const sat = p.state === 'sit';
      if (!gone && !sat && (Math.hypot(p.vx, p.vz) > 0.03 || (p.state !== 'stand' && p.state !== 'queue'))) busy = true;
      if (seat) {
        seat.visible = sat;
        seat.position.set(p.x, 0.02, p.z);
        seat.rotation.y = p.yaw;
      }
      if (rig) {
        rig.mesh.visible = !gone && !sat;
        if (rig.mesh.visible) {
          const place = p.ring >= 0 && p.sit > 0 ? seatPlace(p.ring, p.seat, offsets[p.ring]) : null;
          const spot = p.goal === 'boardTap' ? readerSpot.board : readerSpot.exit;
          rig.update(p, dt, groundHeight(p.x), {
            grip: (p.home && grips.get(p.home.id)) ?? null,
            reader: p.state === 'tap' ? new THREE.Vector3(spot.x, 1.12, spot.z) : null,
            bagAt: p.state === 'take' || p.state === 'put' ? new THREE.Vector3(1.05, 1.02, p.z) : null,
            carrying: !!bag && p.bagMove < 0.5,
            seatHip: place && { ...place, y: 0.515 },
          });
        }
      }
      if (bag) placeBag(bag, p, rig!);
    });
    return busy;
  };
  /** 荷物：手から棚へ、背もたれをこえて動かす */
  const placeBag = (bag: THREE.Object3D, p: Person, rig: Rig) => {
    bag.visible = p.state !== 'gone';
    const k = p.slot === null ? 0 : p.bagMove;
    bag.userData.height ??= new THREE.Box3().setFromObject(bag).max.y - bag.position.y;
    hold.copy(rig.hand).setY(rig.hand.y - bag.userData.height + 0.01);
    const angle = p.yaw + Math.PI / 2;
    if (k === 0) {
      bag.position.copy(hold);
      bag.rotation.y = angle;
      return;
    }
    const s = luggageSlots(Math.floor(p.slot! / 10))[p.slot! % 10];
    bag.position.set(
      THREE.MathUtils.lerp(hold.x, RING.centerX, k),
      THREE.MathUtils.lerp(hold.y, LUGGAGE.floorY, k) + Math.sin(Math.PI * k) * 0.45,
      THREE.MathUtils.lerp(hold.z, s.z, k),
    );
    bag.rotation.y = Math.atan2(Math.sin(angle), Math.cos(angle)) * (1 - k);
  };

  // 運転手：前（-z）を向いて、ハンドルをにぎる
  const driverLook: Look = {
    ...makeLook(1), height: 1.7, build: 1.02, top: 'uniform', topColor: 0x3a3e45, inner: 0xf0f0ee, bottom: 'pants',
    bottomColor: 0x2b2d32, hair: 'cap', hairColor: 0x201a16, bag: 'none', scarf: undefined, mask: false,
    left: 'wheel', right: 'wheel', nod: 0, turn: 0, shoes: 0x17181a,
  };
  const driver = new THREE.Mesh(buildPerson(driverLook, true, true), cloth);
  driver.rotation.y = Math.PI;
  driver.castShadow = driver.receiveShadow = true;

  // つり革。だれも持っていない所にも、ほぼ同じ間かくで下げる。
  RAIL_X.forEach((x, r) => {
    straps.add(pipe([[x, RAIL_Y, 4.94], [x, RAIL_Y, 7.06]], 0.015));
    for (const z of [4.98, 6, 7.02]) straps.add(pipe([[x, RAIL_Y, z], [x, BUS.height, z]], 0.012));
    const zs = [...strapZ[r]];
    for (let z = 5.1; z < 7; z += 0.24) if (zs.every((q) => Math.abs(q - z) > 0.13)) zs.push(z);
    for (const z of zs) {
      const strap = new THREE.Group();
      const belt = new THREE.Mesh(new THREE.BoxGeometry(0.004, STRAP_DROP - 0.09, 0.024), S.belt.material);
      belt.position.y = -(STRAP_DROP - 0.09) / 2;
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.045, 0.009, 10, 28), S.strap.material);
      ring.position.y = -STRAP_DROP + 0.045;
      ring.rotation.y = Math.PI / 2;
      const slider = new THREE.Mesh(new THREE.CylinderGeometry(0.021, 0.021, 0.034, 14), S.strap.material);
      slider.rotation.x = Math.PI / 2;
      strap.add(belt, ring, slider);
      strap.position.set(x, RAIL_Y, z);
      straps.add(strap);
    }
  });
  const me = new THREE.Mesh(
    buildPerson({
      ...makeLook(2), height: 1.66, build: 0.95, top: 'knit', topColor: 0x4b5a55, inner: 0xe9e4da, bottom: 'pants', bottomColor: 0x3a3d44,
      bag: 'none', scarf: undefined, left: 'lap', right: 'lap', shoes: 0x3b2a20, headless: true, legs: 0.85,
    }, true),
    cloth,
  );
  me.castShadow = me.receiveShadow = true;
  me.visible = false;
  return { people, update, driver, me, straps };
}
