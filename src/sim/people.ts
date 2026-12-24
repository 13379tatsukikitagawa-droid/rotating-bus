// 乗客の動き：降りる、乗る、よける、席をゆずる。画面には関係しない。
//
// 順番のきまり
//  0. ドアが開いている間だけ乗り降りする。席をゆずるのは走っている間、降りる人の席を回すのは着く前
//  1. 降りる人が先。乗る人は、通路とドアが空くまで外で待つ
//  2. 空いた席は、先にゆずる人 → 長く立っている人 の順にすわる
//  3. 自分（プレイヤー）がすわるまで、2つの輪のどちらかには、いつもすわれる席を通路側に残す
//  4. 立ち上がる人・すわる人がいる間は、その輪を回さない
import { CROWD, DOORS, DRIVE, FARE, PEOPLE, PLAYER, RINGS } from '../config';
import { personBody, solve, type Body } from './bodies';
import { placeCrowd } from './crowd';
import type { Drive } from './drive';
import { busObstacles, sideWall } from './layout';
import { luggageSlots } from './luggage';
import { bestStop, canAlight, isAtAisle, seatPlace } from './seats';
import type { Point } from './walk';

export type State =
  | 'sit' // すわっている
  | 'rise' // 立ち上がる
  | 'take' // 荷物を取る
  | 'walk' // 歩く
  | 'tap' // ICカードをタッチする
  | 'put' // 荷物を置く
  | 'turn' // 席に背を向ける
  | 'lower' // 腰をおろす
  | 'stand' // 立っている（近くを人が通るときは、よける）
  | 'queue' // 外で待つ
  | 'gone'; // 歩いて行ってしまった

type Goal = 'exitTap' | 'boardTap' | 'leave' | 'home' | 'seat';
export interface Home extends Point {
  yaw: number;
  /** この場所で使うつり革の番号など。見た目のための印 */
  id: number;
}

export interface Person extends Point {
  id: number;
  yaw: number;
  state: State;
  /** 0 = 立っている、1 = すわっている */
  sit: number;
  ring: number;
  seat: number;
  home: Home | null;
  /** 次の停留所（止まっているときは、今の停留所）で降りる */
  off: boolean;
  wantsSeat: boolean;
  priority: boolean;
  /** 荷物の場所（輪×10＋番号）。null なら持っている、または荷物なし */
  slot: number | null;
  /** 荷物が手から棚へ動いた割合（0 = 手、1 = 棚） */
  bagMove: number;
  /** ICカードへ手をのばす割合 */
  reach: number;
  /** 実際に動いた速さ（歩く足の動きに使う） */
  vx: number;
  vz: number;
  /** 立ち始めてからの時間 */
  waited: number;
  t: number;
  path: Point[];
  goal: Goal;
  tapped: boolean;
  stuck: number;
  wiggle: number;
  bothered: number;
}

export interface RingMove {
  offset: number;
  move: { from: number; distance: number; t: number } | null;
}

/** 自分（プレイヤー）について、乗客が知っていること */
export interface PlayerInfo extends Point {
  /** 立って歩ける状態か */
  onFoot: boolean;
  /** すわっている（またはすわる・立つ途中の）席 */
  seat: { ring: number; seat: number } | null;
  /** 降車ボタンを押した */
  pressed: boolean;
  /** 自分の席が、もう立って降りられる所にある */
  placed: boolean;
  /** 自分の席が窓側へ行く番で、まだ着いていない */
  toWindow: boolean;
  /** この輪は、自分のために回さないでほしい */
  hold: number | null;
  rode: boolean;
}

export interface Log {
  t: number;
  id: number;
  what: 'rise' | 'off' | 'on' | 'sit';
}

const smooth = (t: number) => t * t * (3 - 2 * t);
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const turnOf = (from: number, to: number) => Math.atan2(Math.sin(to - from), Math.cos(to - from));
const FACE_AISLE = -Math.PI / 2;
const FACE_RING = Math.PI / 2;
const exitZ = (DOORS.exit.zStart + DOORS.exit.zEnd) / 2;
const boardZ = (DOORS.board.zStart + DOORS.board.zEnd) / 2;
const TAP = {
  exit: { x: 0.54, z: 6.68 },
  board: { x: 0.54, z: 5.33 },
};
export const readerSpot = {
  exit: { x: FARE.exitReader.x0, z: (FARE.exitReader.z0 + FARE.exitReader.z1) / 2 },
  board: { x: FARE.boardReader.x0, z: (FARE.boardReader.z0 + FARE.boardReader.z1) / 2 },
};
const queueSpot = (i: number): Point => ({ x: -0.72 - (i % 2) * 0.05, z: 5.2 - i * 0.52 });
const inside = (p: Point) => p.x > -sideWall - 0.25;

export class People {
  list: Person[] = [];
  /** 荷物おき場。だれの荷物か（−1 = 自分）。null は空き */
  bags: (number | null)[] = [];
  /** 自分のために取ってある席（輪×10＋番号）。輪ごとに1つ */
  reserved: number[] = [];
  log: Log[] = [];
  time = 0;
  /** 次の停留所で待っている人 */
  private next: Person[] = [];
  /** 席にすわる姿の人形がある人（席をゆずってもらえる人） */
  private canSit = new Set<number>();
  private lastStop = 0;
  private onRoad = false;
  /** 自分が席の前にいて、降りる人が立てない時間（秒） */
  blockedByMe = 0;
  /** 自分が道をふさいでいるとき、よけるとよい向き（長さ1）。ふさいでいなければ null */
  makeWay: Point | null = null;
  private lastWay: Point | null = null;
  private wayTime = 0;
  private freeHomes: Home[] = [];
  private rest = 0;

  constructor() {
    this.reset();
  }

  reset() {
    const placed = placeCrowd();
    this.lastWay = null;
    this.wayTime = 0;
    this.time = this.rest = this.blockedByMe = this.lastStop = 0;
    this.log = [];
    this.freeHomes = [];
    this.reserved = [...CROWD.emptySeats];
    this.bags = Array(20).fill(null);
    this.list = placed.map((p, id) => this.make(id, p, p.seated ? 'sit' : 'stand', p.ring ?? -1, p.seat ?? -1));
    for (const p of this.list) if (p.state === 'stand') p.home = { x: p.x, z: p.z, yaw: p.yaw, id: p.id };

    // すわっている人の荷物：近い場所から順に入れる
    RINGS.forEach((_, ring) => {
      const slots = luggageSlots(ring).map((s, i) => ({ z: s.z, n: ring * 10 + i })).filter((s) => !this.myslots.includes(s.n));
      const people = this.list.filter((p) => p.ring === ring);
      // 降りる人から先に、いちばん近い場所を選ぶ
      people.sort((a, b) => Number(this.isOff(b)) - Number(this.isOff(a)));
      for (const p of people) {
        slots.sort((a, b) => Math.abs(a.z - p.z) - Math.abs(b.z - p.z));
        const s = slots.shift()!;
        this.bags[s.n] = p.id;
        Object.assign(p, { slot: s.n, bagMove: 1, off: this.isOff(p) });
      }
    });

    // 立っている人：奥、まん中、手前から1人ずつ降りる
    const standing = this.list.filter((p) => p.state === 'stand').sort((a, b) => b.x - a.x);
    for (let i = 0; i < PEOPLE.offStanding; i++)
      standing[Math.round((i * (standing.length - 1)) / Math.max(1, PEOPLE.offStanding - 1))].off = true;
    const stay = standing.filter((p) => !p.off);
    for (let i = 0; i < PEOPLE.wantSeat; i++) {
      const p = stay[Math.floor(((i + 0.5) * stay.length) / PEOPLE.wantSeat)];
      p.wantsSeat = true;
      p.priority = i % 3 === 1 && i / 3 < PEOPLE.priority;
      p.waited = 60 - i * 5;
    }
    // 始まりの停留所で乗る人：立つ場所が決まっている。奥の人から乗る
    const early = stay.filter((p) => !p.wantsSeat).filter((_, i) => i % 2 === 0).slice(0, PEOPLE.boarding);
    early.forEach((p, i) => Object.assign(p, { ...queueSpot(i), yaw: FACE_RING, state: 'queue' }));
    // 次の停留所で乗る人
    this.next = [];
    // 乗れるのは、立っていた人が降りて空く場所のぶんだけ
    for (let i = 0; i < Math.min(PEOPLE.boarding, PEOPLE.offStanding); i++) {
      const p = this.make(this.list.length, { ...queueSpot(i), yaw: FACE_RING }, 'gone', -1, -1);
      this.list.push(p);
      this.next.push(p);
    }
    this.canSit = new Set(this.list.filter((p) => p.wantsSeat || (p.off && p.state === 'sit')).map((p) => p.id));
  }

  private readonly myslots = [5, 15];
  private isOff = (p: Person) => (PEOPLE.offSeats as readonly number[]).includes(p.ring * 10 + p.seat);

  private make(id: number, at: Point & { yaw: number }, state: State, ring: number, seat: number): Person {
    return {
      id, x: at.x, z: at.z, yaw: at.yaw, state, sit: state === 'sit' ? 1 : 0, ring, seat, home: null,
      off: false, wantsSeat: false, priority: false, slot: null, bagMove: 0, reach: 0, vx: 0, vz: 0, waited: 0, t: 0,
      path: [], goal: 'home', tapped: false, stuck: 0, wiggle: 0, bothered: 0,
    };
  }

  // ---------- 今の様子 ----------

  /** 降りる途中で、まだ車内かドアにいる人 */
  leaving = () => this.list.filter((p) => p.off && p.state !== 'sit' && p.state !== 'gone' && p.state !== 'stand' && inside(p));
  /** 席へ向かっている人 */
  private seating = () => this.list.filter((p) => p.goal === 'seat' && ['walk', 'put', 'turn', 'lower'].includes(p.state));
  /** 乗り降りが終わって、ドアを閉めてよいか */
  boarded(drive: Drive): boolean {
    if (this.time < PEOPLE.startWait || this.leaving().length) return false;
    if (drive.stop > 0 && this.list.some((p) => p.off && p.state !== 'gone')) return false;
    return !this.list.some((p) => p.state === 'queue' || (p.goal === 'boardTap' && (p.state === 'walk' || p.state === 'tap')));
  }

  taken(ring: number, seat: number): boolean {
    return this.list.some((p) => p.ring === ring && p.seat === seat);
  }

  /** この輪を、今は回してはいけない（立ち上がる人・すわる人がいる） */
  locked(ring: number): boolean {
    return this.list.some((p) => p.ring === ring && p.state !== 'sit');
  }

  /** この輪を、次に降りる人のために回すか */
  wanted(ring: number, drive: Drive): boolean {
    return drive.arriving && this.list.some((p) => p.ring === ring && p.off && p.state === 'sit');
  }

  /** 席 (ring, seat) の前に、立てる広さがあるか */
  private frontClear(z: number, me: PlayerInfo, self?: Person): boolean {
    if (me.onFoot && Math.abs(me.z - z) < 0.44 && me.x > 0.21 && me.x < 1) {
      this.blockedByMe += 1 / 60;
      return false;
    }
    return !this.list.some(
      (p) => p !== self && !['sit', 'gone', 'queue'].includes(p.state) && Math.abs(p.z - z) < (p.state === 'walk' ? 0.4 : 0.43) && p.x > 0.35 && p.x < 0.9,
    );
  }

  // ---------- 進行 ----------

  update(dt: number, rings: RingMove[], me: PlayerInfo, drive: Drive) {
    this.rest += dt;
    const step = 1 / 60;
    while (this.rest >= step - 1e-9) {
      this.rest -= step;
      this.step(step, rings, me, drive);
    }
  }

  private step(dt: number, rings: RingMove[], me: PlayerInfo, drive: Drive) {
    this.time += dt;
    if (me.seat) this.reserved = this.reserved.filter((n) => n === me.seat!.ring * 10 + me.seat!.seat);
    else if (me.rode) this.reserved = [];
    this.makeWay = null;
    const before = this.blockedByMe;
    if (this.time > PEOPLE.startWait) this.direct(rings, me, drive);
    if (this.blockedByMe === before) this.blockedByMe = 0;
    if (this.blockedByMe > 1) this.makeWay = { x: -1, z: 0 };

    this.street(dt, drive);

    const was = this.list.map((p) => ({ x: p.x, z: p.z }));
    for (const p of this.list) this.act(p, dt, rings, me);
    // よけ始めたら、しばらく続ける（行ったり来たりしないように）
    if (this.makeWay) [this.lastWay, this.wayTime] = [this.makeWay, 0.8];
    else if ((this.wayTime -= dt) > 0) this.makeWay = this.lastWay;
    this.keepApart(me);
    this.list.forEach((p, i) => {
      // 足の動きがぶれないよう、速さはなめらかにする
      const k = Math.min(1, dt * 12);
      const moving = p.state !== 'sit' && p.state !== 'rise' && p.state !== 'lower';
      p.vx += ((moving ? (p.x - was[i].x) / dt : 0) - p.vx) * k;
      p.vz += ((moving ? (p.z - was[i].z) / dt : 0) - p.vz) * k;
    });
  }

  /** 外にいる人は、バスが走ると町といっしょに後ろへ流れる */
  private street(dt: number, drive: Drive) {
    this.onRoad = drive.state === 'moving';
    if (drive.state === 'moving') {
      if (this.lastStop !== drive.stop) {
        // 前の停留所を出た：次に降りる人と、待つ人を決める
        this.lastStop = drive.stop;
        this.plan();
      }
      const shift = drive.speed * dt;
      for (const p of this.list)
        if (p.state === 'walk' && p.goal === 'leave' && p.x < -0.3) {
          p.z += shift;
          for (const q of p.path) q.z += shift;
        }
    }
    // 近づいてきた停留所で、待っている人が見え始める
    if (this.next.length && (drive.state === 'moving' ? drive.remaining < 85 : this.lastStop !== drive.stop)) {
      for (const p of this.next) p.state = 'queue';
      this.next = [];
    }
    if (drive.state === 'moving') {
      this.waiting().forEach((p, i) => {
        const q = queueSpot(i);
        Object.assign(p, { x: q.x, z: q.z - drive.remaining, yaw: FACE_RING });
      });
    }
  }
  private waiting = () => this.list.filter((p) => p.state === 'queue');

  /** その先の停留所で降りる人と、乗る人。降りた人の人形を、別の乗客としてもう一度使う */
  private plan() {
    const away = this.list.filter((p) => p.state === 'gone');
    const sitters = this.list.filter((p) => p.state === 'sit' && this.canSit.has(p.id)).slice(0, 3);
    const standers = this.list.filter((p) => p.state === 'stand' && !p.wantsSeat).sort((a, b) => b.waited - a.waited);
    for (const p of [...sitters, ...standers.slice(0, PEOPLE.offStanding)]) p.off = true;
    const room = this.freeHomes.length + Math.min(PEOPLE.offStanding, standers.length);
    this.next = away.slice(0, Math.min(PEOPLE.boarding, room));
    this.next.forEach((p, i) => {
      const fresh = this.make(p.id, { ...queueSpot(i), yaw: FACE_RING }, 'gone', -1, -1);
      Object.assign(p, fresh, { wantsSeat: this.canSit.has(p.id) });
    });
  }

  /** だれが次に動くか、輪をどう回すかを決める */
  private direct(rings: RingMove[], me: PlayerInfo, drive: Drive) {
    // 立っていて降りる人
    for (const p of this.list)
      if (drive.exitOpen && p.off && p.state === 'stand') {
        this.freeHomes.push(p.home!);
        p.home = null;
        this.go(p, 'exitTap', [{ x: PEOPLE.aisleX, z: Math.min(6.7, Math.max(5.3, p.z)) }, TAP.exit]);
      }

    rings.forEach((r, ring) => this.keepSeat(ring, r, me));
    rings.forEach((r, ring) => {
      if (r.move || this.locked(ring) || me.hold === ring) return;
      const mine = me.seat?.ring === ring && me.pressed; // 自分が降りるまで、この輪は回さない
      if (mine && !me.placed) return;
      const riders = drive.arriving ? this.list.filter((p) => p.ring === ring && p.off && p.state === 'sit') : [];
      if (riders.length) {
        const info = riders.map((p) => ({ seat: p.seat, bagZ: this.bagZ(p) }));
        const ready = riders.filter((_, i) => canAlight(ring, info[i], r.offset));
        if (!drive.exitOpen) {
          // 着く前：いちばん多くの人が降りられる向きにしておく
          if (!mine && this.mayTurn(ring, rings, me)) this.turn(r, bestStop(ring, r.offset, info));
          return;
        }
        // 乗ってきた人が通路にいる間は、立たずに待つ（せまい所で向き合わないように）
        const coming = this.list.some((p) => (p.goal === 'home' || p.goal === 'boardTap') && ['walk', 'tap'].includes(p.state) && p.x < 0.75);
        for (const p of coming ? [] : ready) {
          if (!this.frontClear(p.z, me)) continue;
          p.state = 'rise';
          p.t = 0;
          this.log.push({ t: this.time, id: p.id, what: 'rise' });
        }
        if (!ready.length && !mine && this.mayTurn(ring, rings, me)) this.turn(r, bestStop(ring, r.offset, info));
        return;
      }
      if (mine || (me.seat?.ring === ring && me.toWindow)) return; // 自分が窓側へ行く番
      this.offerSeat(ring, r, me, this.mayTurn(ring, rings, me), drive.timeLeft > DRIVE.offerUntil);
    });
    if (drive.state === 'open') this.board();
  }

  /** 自分用の席が窓側へ行ってしまったら、今、通路側で空いている席に取りかえる */
  private keepSeat(ring: number, r: RingMove, me: PlayerInfo) {
    const i = this.reserved.findIndex((n) => Math.floor(n / 10) === ring);
    if (i < 0 || r.move || me.seat || isAtAisle(ring, this.reserved[i] % 10, r.offset)) return;
    for (let s = 0; s < RINGS[ring].seats; s++)
      if (!this.taken(ring, s) && isAtAisle(ring, s, r.offset)) return void (this.reserved[i] = ring * 10 + s);
  }

  /** 自分が今すぐ、この輪にすわれるか */
  private seatReady(ring: number, r: RingMove): boolean {
    return !r.move && !this.locked(ring) && this.reserved.some((n) => Math.floor(n / 10) === ring && isAtAisle(ring, n % 10, r.offset));
  }

  /** 輪を回してよいか。自分がまだすわっていないなら、もう片方にすわれるときだけ */
  private mayTurn(ring: number, rings: RingMove[], me: PlayerInfo): boolean {
    if (me.seat || me.rode) return true;
    return !this.reserved.some((n) => Math.floor(n / 10) === ring && isAtAisle(ring, n % 10, rings[ring].offset)) || this.seatReady(1 - ring, rings[1 - ring]);
  }

  private turn(r: RingMove, distance: number | null) {
    if (distance !== null && distance > 0.005) r.move = { from: r.offset, distance, t: 0 };
  }

  private bagZ(p: Person): number | null {
    return p.slot === null ? null : luggageSlots(Math.floor(p.slot / 10))[p.slot % 10].z;
  }

  /** 空いた席を、立っている人にゆずる */
  private offerSeat(ring: number, r: RingMove, me: PlayerInfo, mayTurn: boolean, offer: boolean) {
    const free = Array.from({ length: RINGS[ring].seats }, (_, i) => i).filter((i) => !this.taken(ring, i));
    const open = free.filter((i) => !this.reserved.includes(ring * 10 + i) && !(me.seat?.ring === ring && me.seat.seat === i));
    const kept = free.filter((i) => this.reserved.includes(ring * 10 + i) && !me.seat);
    const next = this.list
      .filter((p) => p.wantsSeat && p.state === 'stand')
      .sort((a, b) => Number(b.priority) - Number(a.priority) || b.waited - a.waited)[0];
    if (offer && open.length && next) {
      if (this.leaving().length || this.seating().some((p) => p.ring === ring) || this.seating().length > 1) return;
      // もう片方の輪に自分がすわれるなら、自分用の席とも取りかえてよい
      const near = (mayTurn ? [...open, ...kept] : open).filter((i) => isAtAisle(ring, i, r.offset));
      if (!near.length) return mayTurn ? this.turn(r, untilAisle(ring, open, r.offset)) : undefined;
      const z = (i: number) => seatPlace(ring, i, r.offset).z;
      near.sort((a, b) => Math.abs(z(a) - next.z) - Math.abs(z(b) - next.z));
      const seat = near.find((i) => this.frontClear(z(i), me, next));
      if (seat === undefined) return;
      if (kept.includes(seat)) this.reserved = this.reserved.map((n) => (n === ring * 10 + seat ? ring * 10 + open[0] : n));
      this.freeHomes.push(next.home!);
      Object.assign(next, { ring, seat, home: null });
      const side = z(seat) > next.z ? 6.75 : 5.25;
      this.go(next, 'seat', [
        { x: PEOPLE.aisleX, z: Math.min(6.75, Math.max(5.25, mix(next.z, side, 0.4))) },
        { x: PEOPLE.aisleX, z: z(seat) },
        { x: PEOPLE.frontX, z: z(seat) },
      ]);
      return;
    }
    // 自分のために取ってある席が、通路側にもどるように回す
    if (kept.length && !me.rode && !kept.some((i) => isAtAisle(ring, i, r.offset))) this.turn(r, untilAisle(ring, kept, r.offset));
  }

  /** 外の人が、1人ずつ乗る */
  private board() {
    const queue = this.waiting();
    if (!queue.length || (!queue[0].home && !this.freeHomes.length)) return;
    // 降りる人が先。席へ向かう人がいる間も、通路をふさがない
    if (this.leaving().length || this.seating().length) return;
    if (this.list.some((p) => p.goal === 'boardTap' && p.state !== 'stand')) return;
    // 奥の場所から入ってもらう
    this.freeHomes.sort((a, b) => b.x - a.x);
    const p = queue[0];
    p.home ??= this.freeHomes.shift()!;
    this.go(p, 'boardTap', [{ x: -0.62, z: boardZ - 0.05 }, { x: 0.1, z: boardZ - 0.05 }, TAP.board]);
  }

  private go(p: Person, goal: Goal, path: Point[]) {
    Object.assign(p, { state: 'walk', goal, path: path.map((q) => ({ ...q })), t: 0, stuck: 0, wiggle: 0 });
  }

  // ---------- 1人ずつの動き ----------

  private act(p: Person, dt: number, rings: RingMove[], me: PlayerInfo) {
    p.t += dt;
    if (p.state === 'stand') p.waited += dt;
    if (p.state === 'gone') return;
    if (p.ring >= 0 && ['sit', 'rise', 'lower'].includes(p.state)) {
      const s = seatPlace(p.ring, p.seat, rings[p.ring].offset);
      if (p.state === 'sit') return void Object.assign(p, { x: s.x, z: s.z, yaw: s.yaw });
      const k = Math.min(1, p.t / PEOPLE.riseTime);
      p.sit = p.state === 'rise' ? 1 - smooth(k) : smooth(k);
      const back = p.sit ** 1.35;
      p.x = mix(PEOPLE.frontX, s.x, back);
      p.z = s.z;
      p.yaw = FACE_AISLE + turnOf(FACE_AISLE, s.yaw) * back;
      if (k < 1) return;
      if (p.state === 'rise') Object.assign(p, { state: 'take', t: 0, sit: 0 });
      else {
        Object.assign(p, { state: 'sit', sit: 1, wantsSeat: false });
        this.log.push({ t: this.time, id: p.id, what: 'sit' });
      }
      return;
    }
    if (p.state === 'take' || p.state === 'put') {
      this.face(p, FACE_RING, dt);
      const facing = Math.abs(turnOf(p.yaw, FACE_RING)) < 0.5;
      if (!facing) p.t = 0;
      const k = Math.min(1, p.t / PEOPLE.bagTime);
      p.bagMove = p.state === 'put' ? smooth(k) : 1 - smooth(k);
      if (p.state === 'put' && p.slot === null) {
        // 席の後ろの、いちばん近い空き
        const slots = luggageSlots(p.ring)
          .map((s, i) => ({ z: s.z, n: p.ring * 10 + i }))
          .filter((s) => this.bags[s.n] === null && (me.rode || me.seat || !this.myslots.includes(s.n)))
          .sort((a, b) => Math.abs(a.z - p.z) - Math.abs(b.z - p.z));
        if (slots.length) this.bags[(p.slot = slots[0].n)] = p.id;
      }
      if (k < 1) return;
      if (p.state === 'put') return void Object.assign(p, { state: 'turn', t: 0 });
      if (p.slot !== null) this.bags[p.slot] = null;
      Object.assign(p, { slot: null, ring: -1, seat: -1 });
      this.go(p, 'exitTap', [{ x: PEOPLE.aisleX, z: mix(p.z, TAP.exit.z, 0.12) }, TAP.exit]);
      return;
    }
    if (p.state === 'turn') {
      this.face(p, FACE_AISLE, dt);
      if (Math.abs(turnOf(p.yaw, FACE_AISLE)) < 0.03) Object.assign(p, { state: 'lower', t: 0 });
      return;
    }
    if (p.state === 'tap') {
      const spot = p.goal === 'exitTap' ? readerSpot.exit : readerSpot.board;
      this.face(p, Math.atan2(spot.x - p.x, spot.z - p.z), dt);
      const k = p.t / PEOPLE.tapTime;
      p.reach = Math.sin(Math.PI * Math.min(1, k));
      if (k < 1) return;
      p.reach = 0;
      p.tapped = true;
      if (p.goal === 'exitTap') {
        const lane = -0.95 - (p.id % 4) * 0.16;
        this.go(p, 'leave', [{ x: 0.1, z: exitZ + 0.05 }, { x: -0.6, z: exitZ + 0.1 }, { x: lane, z: 7.6 }, { x: lane, z: 18 }]);
      } else this.go(p, 'home', [{ x: PEOPLE.aisleX, z: Math.min(6.7, Math.max(5.3, p.home!.z)) }, p.home!]);
      return;
    }
    if (p.state === 'queue') {
      if (this.onRoad) return; // まだ先の停留所にいる
      const i = this.list.filter((q) => q.state === 'queue').indexOf(p);
      const q = queueSpot(i);
      const d = Math.hypot(q.x - p.x, q.z - p.z);
      if (d > 0.03 && !this.list.some((w) => w.goal === 'boardTap' && w.state === 'walk' && Math.hypot(w.x - q.x, w.z - q.z) < 0.5)) {
        const v = Math.min(0.6, d * 3) * dt;
        p.x += ((q.x - p.x) / d) * v;
        p.z += ((q.z - p.z) / d) * v;
        this.face(p, d > 0.15 ? Math.atan2(q.x - p.x, q.z - p.z) : FACE_RING, dt);
      } else this.face(p, FACE_RING, dt);
      return;
    }
    if (p.state === 'walk') return this.walk(p, dt, me);
    this.giveWay(p, dt, me);
  }

  private face(p: Person, yaw: number, dt: number) {
    const d = turnOf(p.yaw, yaw);
    p.yaw += Math.sign(d) * Math.min(Math.abs(d), PEOPLE.turnSpeed * dt);
  }

  private walk(p: Person, dt: number, me: PlayerInfo) {
    let to = p.path[0];
    const last = p.path.length === 1;
    // ドアの点は、もう外側へ通りすぎていたら次へ
    const passed = p.goal === 'leave' && !last && p.x < to.x + 0.08 && to.x > -0.7;
    if (passed || Math.hypot(to.x - p.x, to.z - p.z) < (last ? (p.goal === 'seat' ? 0.04 : p.goal === 'home' ? 0.05 : 0.14) : 0.18)) {
      p.path.shift();
      if (!p.path.length) return this.arrive(p);
      to = p.path[0];
    }
    const dist = Math.hypot(to.x - p.x, to.z - p.z);
    const dx = (to.x - p.x) / dist;
    const dz = (to.z - p.z) / dist;
    let speed: number = p.x < -0.5 ? PEOPLE.walkSpeed * 1.3 : PEOPLE.walkSpeed;
    let side = 0; // 進む向きの右へどれだけずれるか
    let tight = false;
    const others: { x: number; z: number; person?: Person }[] = this.list
      .filter((q) => q !== p && q.state !== 'sit' && q.state !== 'gone')
      .map((q) => ({ x: q.x, z: q.z, person: q }));
    if (me.onFoot) others.push({ x: me.x, z: me.z });
    for (const o of others) {
      const rx = o.x - p.x;
      const rz = o.z - p.z;
      const ahead = rx * dx + rz * dz;
      const lat = rx * dz - rz * dx;
      if (ahead < -0.25 || ahead > 0.75 || Math.abs(lat) > 0.52) continue;
      const w = o.person;
      const sameWay = w && w.state === 'walk' && w.path[0] && (w.path[0].x - w.x) * dx + (w.path[0].z - w.z) * dz > 0;
      const using = w && w.state === 'tap';
      // 同じ所へ向かう2人は、近いほうが先に行く
      const first = using || (sameWay && Math.hypot(to.x - o.x, to.z - o.z) < dist - 0.01);
      if (first && ahead > 0 && Math.abs(lat) < 0.34) {
        // 前の人について行く
        speed = Math.min(speed, PEOPLE.walkSpeed * Math.max(0, Math.min(1, (ahead - 0.34) / 0.3)));
        continue;
      }
      if (ahead < 0.6 && !(sameWay && ahead < 0)) tight = true;
      if (ahead > 0 && Math.abs(lat) < 0.4) side -= (Math.sign(lat) || 1) * (0.4 - Math.abs(lat));
    }
    if (tight) speed *= 0.7;
    // カードの機械は1人ずつ。次の人は、少し手前で待つ
    if (p.goal === 'exitTap' && last && dist < 0.62 && this.tapTurn() !== p) speed = 0;
    speed = Math.min(speed, Math.max(0.12, dist * 3));

    // 進めないときは、左右に少しずれてみる
    p.stuck = Math.hypot(p.vx, p.vz) < 0.08 && speed > 0.1 ? p.stuck + dt : Math.max(0, p.stuck - dt * 2);
    if (p.stuck > 0.8) {
      p.wiggle = (Math.floor(p.stuck / 0.7) % 2 ? 1 : -1) * 0.5;
      if (p.stuck > 5) p.stuck = 0.8;
    } else p.wiggle = 0;
    side += p.wiggle;
    if (me.onFoot && p.stuck > 0.6) {
      const rx = me.x - p.x;
      const rz = me.z - p.z;
      const next = p.path[1];
      if (next && me.x < 0.8 && Math.hypot(me.x - to.x, me.z - to.z) < 0.5 && Math.hypot(rx, rz) < 0.8) {
        // 通路の曲がり角に自分がいる：相手がこれから行くほうと、反対側へ下がる
        this.makeWay ??= { x: -0.6, z: next.z > to.z ? -0.8 : 0.8 };
      } else if (Math.hypot(rx, rz) < 0.6 && rx * dx + rz * dz > -0.1) {
        // 通り道から、横へ外れる向き。通路では、いつも左の壁へ寄る
        const s = rx * dz - rz * dx >= 0 ? 1 : -1;
        this.makeWay ??= Math.abs(dz) > 0.6 && me.x < 0.8 ? { x: -1, z: 0 } : { x: dz * s, z: -dx * s };
      }
    }
    const vx = dx * speed + dz * side * speed;
    const vz = dz * speed - dx * side * speed;
    p.x += vx * dt;
    p.z += vz * dt;

    // せまい所では体を横にする
    const ahead = Math.atan2(dx, dz);
    const sides = [ahead + Math.PI / 2, ahead - Math.PI / 2];
    const across = Math.abs(turnOf(p.yaw, sides[0])) < Math.abs(turnOf(p.yaw, sides[1])) ? sides[0] : sides[1];
    this.face(p, tight ? across : ahead, dt);
  }

  /** 降り口の機械を使う番の人 */
  private tapTurn(): Person | undefined {
    const near = (p: Person) => Math.hypot(p.x - TAP.exit.x, p.z - TAP.exit.z);
    const using = this.list.find((p) => p.goal === 'exitTap' && p.state === 'tap') ?? this.list.find((p) => p.goal === 'leave' && p.state === 'walk' && p.x > 0.25);
    if (using) return using;
    const next = this.list.filter((p) => p.goal === 'exitTap' && p.state === 'walk' && p.path.length === 1);
    return next.sort((a, b) => near(a) - near(b))[0];
  }

  private arrive(p: Person) {
    p.t = 0;
    if (p.goal === 'exitTap' || p.goal === 'boardTap') p.state = 'tap';
    else if (p.goal === 'leave') {
      p.state = 'gone';
      this.log.push({ t: this.time, id: p.id, what: 'off' });
    } else if (p.goal === 'seat') p.state = 'put';
    else {
      p.state = 'stand';
      this.log.push({ t: this.time, id: p.id, what: 'on' });
    }
  }

  /** 立っている人：近くを通る人がいたら横へよけ、いなくなったら元の場所へもどる */
  private giveWay(p: Person, dt: number, me: PlayerInfo) {
    let vx = 0;
    let vz = 0;
    let along: number | null = null;
    const movers: { x: number; z: number; dx: number; dz: number }[] = [];
    for (const w of this.list)
      if (w.state === 'walk' && w.path[0]) {
        const d = Math.hypot(w.path[0].x - w.x, w.path[0].z - w.z) || 1;
        movers.push({ x: w.x, z: w.z, dx: (w.path[0].x - w.x) / d, dz: (w.path[0].z - w.z) / d });
      }
    for (const w of movers) {
      const rx = p.x - w.x;
      const rz = p.z - w.z;
      if (Math.hypot(rx, rz) > PEOPLE.yieldReach) continue;
      const ahead = rx * w.dx + rz * w.dz;
      const lat = rx * w.dz - rz * w.dx;
      if (ahead < -0.15 || Math.abs(lat) > 0.42) continue;
      const push = (Math.sign(lat) || (p.id % 2 ? 1 : -1)) * (1 - Math.abs(lat) / 0.42);
      vx += w.dz * push;
      vz += -w.dx * push;
      along = Math.atan2(w.dx, w.dz) + Math.PI / 2;
    }
    if (me.onFoot && Math.hypot(p.x - me.x, p.z - me.z) < 0.5) {
      const d = Math.hypot(p.x - me.x, p.z - me.z) || 1;
      vx += (p.x - me.x) / d;
      vz += (p.z - me.z) / d;
      along ??= p.yaw;
    }
    if (along !== null) {
      p.bothered = 0.6;
      const len = Math.max(1, Math.hypot(vx, vz));
      p.x += (vx / len) * PEOPLE.yieldSpeed * dt;
      p.z += (vz / len) * PEOPLE.yieldSpeed * dt;
      const other = along + Math.PI;
      this.face(p, Math.abs(turnOf(p.yaw, along)) < Math.abs(turnOf(p.yaw, other)) ? along : other, dt * 0.5);
      return;
    }
    p.bothered = Math.max(0, p.bothered - dt);
    if (p.bothered > 0 || !p.home) return;
    const d = Math.hypot(p.home.x - p.x, p.home.z - p.z);
    if (d > 0.015) {
      const v = Math.min(PEOPLE.returnSpeed, d * 2) * dt;
      p.x += ((p.home.x - p.x) / d) * v;
      p.z += ((p.home.z - p.z) / d) * v;
    }
    this.face(p, p.home.yaw, dt * 0.4);
  }

  /** 体の重なりを直す */
  private keepApart(me: PlayerInfo) {
    const active = this.list.filter((p) => p.state !== 'sit' && p.state !== 'gone' && Math.abs(p.z - 5) < 14);
    const ease = (p: Person) => (p.state === 'stand' ? 1 : p.state === 'walk' ? 0.55 : p.state === 'queue' ? 0.4 : 0);
    const bodies = active.map((p) => {
      const b = personBody(p, ease(p));
      // 立ち上がる・すわる途中の人は、席の前の場所を使う
      if (p.state === 'rise' || p.state === 'lower') b.x = Math.min(p.x, PEOPLE.frontX);
      return b;
    });
    const all: Body[] = me.onFoot ? [...bodies, { x: me.x, z: me.z, yaw: 0, ease: 0, half: 0, r: PLAYER.radius + 0.006 }] : bodies;
    solve(all, busObstacles);
    active.forEach((p, i) => {
      if (ease(p)) Object.assign(p, { x: bodies[i].x, z: bodies[i].z, yaw: bodies[i].yaw });
    });
  }

  /** 輪のランプ */
  lamp(ring: number, drive: Drive): 'idle' | 'moving' | 'stand' | null {
    if (this.list.some((p) => p.ring === ring && p.off && (p.state === 'rise' || p.state === 'take'))) return 'stand';
    return this.wanted(ring, drive) ? 'moving' : null;
  }
}

/** どれかの席が、通路側に来るまで回す長さ */
export function untilAisle(ring: number, seats: number[], offset: number): number | null {
  for (let d = 0; d < 6; d += 0.02) if (seats.some((i) => isAtAisle(ring, i, offset + d) && isAtAisle(ring, i, offset + d - 0.2))) return d;
  return null;
}
