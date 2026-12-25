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
import { pipe } from './parts';
import { STRAP_DROP, buildDriver, buildMe, buildStrap, clothMaterial, elderKind, gray, lookMaker } from './lookView';
import { buildPerson, HIP, type Look } from './personView';

const RAIL_X = [1.08, 1.95]; // つり革の棒の位置
const RAIL_Y = 1.95;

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
  const cloth = clothMaterial();
  const people = new THREE.Group();
  const actors: Actor[] = [];
  const grips = new Map<number, THREE.Vector3>(); // 立つ場所ごとの、つり革をにぎる所
  const straps = new THREE.Group();
  const strapZ: number[][] = RAIL_X.map(() => []);

  const makeLook = lookMaker(rand);

  placed.forEach((p, i) => {
    const sitting = p.state === 'sit';
    const boards = p.state === 'queue' || p.state === 'gone'; // 停留所から乗ってくる人
    // 先にゆずる人は、お年寄りの姿にする
    const look = makeLook(i, p.priority ? elderKind : undefined);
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

  const driver = buildDriver(makeLook(1), cloth);

  // つり革。だれも持っていない所にも、ほぼ同じ間かくで下げる。
  RAIL_X.forEach((x, r) => {
    straps.add(pipe([[x, RAIL_Y, 4.94], [x, RAIL_Y, 7.06]], 0.015));
    for (const z of [4.98, 6, 7.02]) straps.add(pipe([[x, RAIL_Y, z], [x, BUS.height, z]], 0.012));
    const zs = [...strapZ[r]];
    for (let z = 5.1; z < 7; z += 0.24) if (zs.every((q) => Math.abs(q - z) > 0.13)) zs.push(z);
    for (const z of zs) {
      const strap = buildStrap();
      strap.position.set(x, RAIL_Y, z);
      straps.add(strap);
    }
  });
  const me = buildMe(makeLook(2), cloth);
  return { people, update, driver, me, straps };
}
