// 自分（プレイヤー）の動き：歩く、荷物を置く、すわる、運ばれる、立つ、降りる。
// 画面には関係しないので、テストで最後まで動かせる。
import { CROWD, DRIVE, FARE, LUGGAGE, PEOPLE, PLAYER, RING, RINGS, TAP } from '../config';
import { luggageSlots } from './luggage';
import { crowdObstacles } from './crowd';
import { Drive } from './drive';
import type { Cue } from './cues';
import { busObstacles, inDoorway, padOf, placeOf, shutDoors, wallsNow } from './layout';
import type { People, PlayerInfo } from './people';
import { distanceToBag, distanceToWindow, isAtAisle, seatPlace, turnProgress, turnTime } from './seats';
import { Tap } from './tap';
import { walk, type Obstacle, type Point } from './walk';

export type Phase = 'walk' | 'putBag' | 'turn' | 'sit' | 'seated' | 'rise' | 'takeBag' | 'tap';
export type Action = 'putBag' | 'sit' | 'button' | 'rise' | 'takeBag' | 'tap';
/** wait = 席は通路側に着いたが、バスがまだ止まっていない */
export type Lamp = 'idle' | 'moving' | 'wait' | 'stand';

export interface RingState {
  offset: number;
  move: { from: number; distance: number; t: number } | null;
}
export interface SeatRef {
  ring: number;
  seat: number;
}
export interface BagSlot {
  ring: number;
  slot: number;
  x: number;
  z: number;
}

const FRONT_X = 0.6; // 席の前に立つときの x
const smooth = (t: number) => t * t * t * (t * (6 * t - 15) + 10);
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const turnOf = (from: number, to: number) => Math.atan2(Math.sin(to - from), Math.cos(to - from));

export class Game {
  phase: Phase = 'walk';
  pos: Point = { x: 0, z: 0 };
  eye: number = PLAYER.eyeStand;
  /** 見ている向き。入力（マウスなど）と共有する */
  rings: RingState[] = [];
  /** バスの運転とドア */
  drive = new Drive();
  seat: SeatRef | null = null;
  /** 荷物の置き場所。null なら手に持っている */
  bag: BagSlot | null = null;
  /** 荷物を動かしている途中（0〜1） */
  bagMove = 0;
  pressed = false;
  rode = false;
  walked = 0;
  /** 降りるときの、ICカードのタッチ */
  readonly tap = new Tap(padOf(FARE.exitReader));
  /** これから鳴らす音 */
  extra: Cue[] = [];

  private t = 0;
  private wait = 0;
  private clock = 0;
  private from = { x: 0, z: 0, eye: 0, yaw: 0, pitch: 0 };
  private hold = 0;
  /** すわったあと、まだ窓側へ行っていない */
  private toWindow = false;
  private slots: (number | null)[] = [];

  /** people を入れないと、ほかの乗客は動かない（席と荷物の場所だけが、うまっている） */
  constructor(public people: People | null = null, readonly look = { yaw: 0, pitch: 0 }) {
    this.reset();
  }

  reset() {
    this.phase = 'walk';
    this.pos = { x: PLAYER.start.x, z: PLAYER.start.z };
    this.eye = PLAYER.eyeStand;
    Object.assign(this.look, { yaw: PLAYER.start.yaw, pitch: -0.12 });
    this.rings = RINGS.map(() => ({ offset: 0, move: null }));
    this.seat = null;
    this.bag = null;
    this.bagMove = 0;
    this.pressed = this.rode = false;
    this.walked = this.t = this.clock = this.wait = this.hold = 0;
    this.toWindow = false;
    this.tap.reset();
    this.extra.length = 0;
    this.drive.reset();
    this.lastFacing = null;
    this.slots = Array.from({ length: 20 }, (_, i) => ((LUGGAGE.emptySlots as readonly number[]).includes(i) ? null : 0));
    this.people?.reset();
  }

  /** 空いている席 */
  emptySeats(): SeatRef[] {
    return (this.people?.reserved ?? CROWD.emptySeats).map((n) => ({ ring: Math.floor(n / 10), seat: n % 10 }));
  }

  private get bags() {
    return this.people?.bags ?? this.slots;
  }

  /** 立って、体がぶつかる物 */
  private solid(): Obstacle[] {
    // 席から立った人は、ICカードをタッチしてから降りる
    const fixed = [...wallsNow(this.pos, this.drive, busObstacles), ...(this.unpaid ? shutDoors : [])];
    if (!this.people) return fixed;
    const up = this.people.list.filter((p) => p.state !== 'sit' && p.state !== 'gone' && Math.abs(p.z - this.pos.z) < 3);
    return [...fixed, ...crowdObstacles(up.map((p) => ({ ...p, seated: false })), 0.012)];
  }

  /** 降り口の近くにいて、ICカードをタッチできる */
  get atReader() {
    const { x, z } = this.pos;
    return x > 0 && z > TAP.zone.z0 && z < TAP.zone.z1 && this.tap.near(this.pos);
  }
  private get unpaid() {
    return this.rode && !this.tap.paid && !this.outside;
  }

  /** 席の前（立つ場所）に、ほかの人がいないか */
  private frontFree(): boolean {
    const { ring, seat } = this.seat!;
    const z = seatPlace(ring, seat, this.rings[ring].offset).z;
    return !this.people?.list.some((p) => p.state !== 'sit' && p.state !== 'gone' && Math.abs(p.z - z) < 0.42 && p.x > 0.1 && p.x < 1);
  }

  private info(): PlayerInfo {
    const { phase } = this;
    const busy = phase === 'putBag' || phase === 'takeBag' || (phase === 'walk' && !!this.bag && !this.rode && this.hold > 0);
    const moving = phase === 'turn' || phase === 'sit' || phase === 'rise';
    return {
      ...this.pos,
      onFoot: phase !== 'seated' && !(moving && this.pos.x > FRONT_X + 0.05),
      seat: this.seat,
      pressed: this.pressed && phase === 'seated',
      placed: this.phase === 'seated' && this.arrived(),
      toWindow: this.toWindow && !this.pressed,
      hold: moving ? this.seat!.ring : busy ? this.bag!.ring : null,
      rode: this.rode,
    };
  }

  /** 手がとどく、空いている席 */
  private nearSeat(): SeatRef | null {
    if (placeOf(this.pos) !== 'aisle') return null;
    let best: SeatRef | null = null;
    let near: number = PLAYER.reach;
    for (const s of this.emptySeats()) {
      const r = this.rings[s.ring];
      if (r.move || this.people?.locked(s.ring) || !isAtAisle(s.ring, s.seat, r.offset)) continue;
      const d = Math.abs(seatPlace(s.ring, s.seat, r.offset).z - this.pos.z);
      if (d < near) [best, near] = [s, d];
    }
    return best;
  }

  /** 今できること。いつも1つだけ。 */
  action(): Action | null {
    if (this.phase === 'seated') {
      // 始まりの停留所では、発車するまで押さない
      if (!this.pressed) return this.drive.stop === 0 && this.drive.state !== 'moving' ? null : 'button';
      return this.lamp(this.seat!.ring) === 'stand' && this.frontFree() ? 'rise' : null;
    }
    if (this.phase !== 'walk') return null;
    if (this.rode) {
      if (this.bag && Math.hypot(this.bag.x - this.pos.x, this.bag.z - this.pos.z) < 1.35) return 'takeBag';
      return this.unpaid && this.atReader ? 'tap' : null;
    }
    if (this.bag) {
      // 荷物を置いた輪の席だけに、すわる
      const s = this.nearSeat();
      return s && s.ring === this.bag.ring ? 'sit' : null;
    }
    return this.nearSeat() ? 'putBag' : null;
  }

  /** 輪についているランプの色。ほかの人のためのお知らせも入る */
  ringLamp(ring: number): Lamp {
    const mine = this.lamp(ring);
    return mine === 'idle' ? (this.people?.lamp(ring, this.drive) ?? mine) : mine;
  }

  /** 自分の席のランプ。白＝待機、オレンジ＝動く、緑＝立ってよい */
  lamp(ring: number): Lamp {
    const r = this.rings[ring];
    if (r.move) return 'moving';
    if (this.seat?.ring === ring && this.phase === 'seated') {
      if (this.pressed) return !this.arrived() ? 'moving' : this.drive.exitOpen ? 'stand' : 'wait';
      if (this.toWindow) return 'moving';
    }
    if (this.seat?.ring === ring && this.phase === 'rise') return 'stand';
    return 'idle';
  }

  private arrived(): boolean {
    const s = this.seat!;
    return !this.rings[s.ring].move && distanceToBag(s.ring, s.seat, this.rings[s.ring].offset, this.bag!.z) < 0.01;
  }

  do() {
    const a = this.action();
    if (!a) return;
    this.t = 0;
    this.from = { x: this.pos.x, z: this.pos.z, eye: this.eye, ...this.look };
    if (a === 'putBag') {
      const s = this.nearSeat()!;
      const z = seatPlace(s.ring, s.seat, this.rings[s.ring].offset).z;
      const free = luggageSlots(s.ring)
        .map((slot, i) => ({ ring: s.ring, slot: i, x: slot.x, z: slot.z }))
        .filter((b) => this.bags[b.ring * 10 + b.slot] === null)
        .sort((p, q) => Math.abs(p.z - z) - Math.abs(q.z - z));
      this.bag = free[0];
      this.bags[free[0].ring * 10 + free[0].slot] = -1;
      this.phase = 'putBag';
    } else if (a === 'sit') {
      this.seat = this.nearSeat();
      this.phase = 'turn';
    } else if (a === 'button') {
      this.pressed = true;
      this.goToBag();
    } else if (a === 'rise') this.phase = 'rise';
    else if (a === 'tap') {
      this.phase = 'tap';
      this.tap.start(this.look, this.pos, this.eye);
    } else this.phase = 'takeBag';
  }

  /** 降車ボタン：自分の荷物の前まで回す */
  private goToBag() {
    const { ring, seat } = this.seat!;
    const r = this.rings[ring];
    if (this.people?.locked(ring)) return; // 立ち上がる人・すわる人を待つ
    if (!r.move) {
      const distance = distanceToBag(ring, seat, r.offset, this.bag!.z);
      if (distance > 0) r.move = { from: r.offset, distance, t: 0 };
    } else if (r.move.t < turnTime(r.move.distance) - RING.ramp && r.move.distance >= RING.speed * RING.ramp) {
      // 回っている途中なら、止まらずにそのまま先まで回す
      const end = r.move.from + r.move.distance;
      r.move.distance += distanceToBag(ring, seat, end, this.bag!.z);
    }
    // 止まりかけなら、止まってから update() が続きを回す
  }

  /** ドアが閉まるときに、じゃまになる所に立っている */
  get atDoor(): boolean {
    return this.phase === 'walk' && inDoorway(this.pos);
  }
  get outside(): boolean {
    return placeOf(this.pos) === 'outside';
  }
  /** 自分が外にいて、バスはもう見えない所まで行った */
  get busGone(): boolean {
    return this.outside && this.drive.state === 'moving' && this.drive.passed > DRIVE.hideAfter;
  }

  private runBus(dt: number) {
    const others = this.people ? this.people.boarded(this.drive) : this.clock > PEOPLE.startWait;
    // 降車ボタンを押した自分が降りるまで、バスは待つ
    const ready = others && !(this.pressed && !this.outside);
    this.drive.update(dt, ready, this.atDoor);
    // 外にいる自分は、町といっしょに後ろへ流れる（＝バスが走り去る）
    if (this.outside && this.drive.state === 'moving') this.pos = { x: this.pos.x, z: this.pos.z + this.drive.speed * dt };
  }

  update(dt: number, move: Point) {
    this.t += dt;
    this.clock += dt;
    if (!this.busGone) this.runBus(dt);
    this.rings.forEach((r) => {
      if (!r.move) return;
      r.move.t += dt;
      const { from, distance, t } = r.move;
      r.offset = from + turnProgress(distance, t);
      if (t >= turnTime(distance)) r.move = null;
    });

    this.hold = Math.max(0, this.hold - dt);
    if (this.people && !this.busGone) {
      this.people.update(dt, this.rings, this.info(), this.drive);
      // 通る人の道をふさいでいたら、そっと横へ寄る
      const way = this.people.makeWay;
      if (way && this.phase === 'walk') {
        const k = PEOPLE.nudgeSpeed * dt;
        this.pos = walk(this.pos, way.x * k, way.z * k, PLAYER.radius, this.solid());
      }
    }

    if (this.phase === 'walk') {
      if (!move.x && !move.z) {
        // ドアの所で止まったら、じゃまにならない所へそっと進む（降りた人は歩道の奥へ、乗っている人は通路へ）
        const out = this.outside || (this.atDoor && this.tap.paid);
        const dir = out && this.pos.x > PLAYER.clearOfDoor ? -1 : this.atDoor ? 1 : 0;
        if (dir) this.pos = walk(this.pos, dir * PEOPLE.nudgeSpeed * dt, 0, PLAYER.radius, this.solid());
        return;
      }
      const step = PLAYER.walkSpeed * dt;
      const next = walk(this.pos, move.x * step, move.z * step, PLAYER.radius, this.solid());
      this.walked += Math.hypot(next.x - this.pos.x, next.z - this.pos.z);
      this.pos = next;
      return;
    }
    if (this.phase === 'tap') {
      const now = this.tap.update(dt, this.look);
      if (now === 'beep') this.extra.push('tap');
      else if (now === 'done') this.phase = 'walk';
      return;
    }
    if (this.phase === 'putBag' || this.phase === 'takeBag') {
      // 荷物おき場のほうを向いて、手をのばす
      const t = Math.min(1, this.t / PLAYER.bagTime);
      const b = this.bag!;
      const aim = Math.atan2(-(b.x - this.pos.x), -(b.z - this.pos.z));
      const k = smooth(Math.min(1, t * 1.5));
      this.look.yaw = this.from.yaw + turnOf(this.from.yaw, aim) * k;
      this.look.pitch = mix(this.from.pitch, -0.5, k);
      this.bagMove = this.phase === 'putBag' ? smooth(t) : 1 - smooth(t);
      if (t >= 1) {
        if (this.phase === 'takeBag') {
          this.bags[b.ring * 10 + b.slot] = null;
          this.bag = null;
        } else this.hold = RING.holdAfterBag;
        this.phase = 'walk';
      }
      return;
    }

    const { ring, seat } = this.seat!;
    const place = seatPlace(ring, seat, this.rings[ring].offset);
    const facing = place.yaw + Math.PI; // カメラの向きに直す
    const head = { x: place.x + Math.sin(place.yaw) * 0.05, z: place.z + Math.cos(place.yaw) * 0.05 };
    const front = { x: FRONT_X, z: place.z };

    if (this.phase === 'turn') {
      const k = smooth(Math.min(1, this.t / PLAYER.turnTime));
      this.pos = { x: mix(this.from.x, front.x, k), z: mix(this.from.z, front.z, k) };
      this.look.yaw = this.from.yaw + turnOf(this.from.yaw, facing) * k;
      this.look.pitch = mix(this.from.pitch, -0.08, k);
      if (this.t >= PLAYER.turnTime) [this.phase, this.t] = ['sit', 0];
    } else if (this.phase === 'sit' || this.phase === 'rise') {
      const p = Math.min(1, this.t / PLAYER.sitTime);
      const q = this.phase === 'sit' ? p : 1 - p;
      // 先に腰を落とし、それから後ろへ。少しだけ下を向く。
      this.eye = mix(PLAYER.eyeStand, PLAYER.eyeSit, smooth(q));
      const back = smooth(q ** 1.35);
      this.pos = { x: mix(front.x, head.x, back), z: mix(front.z, head.z, back) };
      const base = this.phase === 'sit' ? -0.08 : this.from.pitch;
      this.look.pitch = base - 0.16 * Math.sin(Math.PI * p);
      if (p >= 1) {
        if (this.phase === 'sit') {
          [this.phase, this.wait] = ['seated', RING.waitBeforeTurn];
          this.toWindow = true;
        }
        else {
          this.phase = 'walk';
          this.rode = true;
          this.seat = null;
        }
      }
    } else if (this.phase === 'seated') {
      const r = this.rings[ring];
      if (this.pressed) {
        if (!r.move && !this.arrived()) this.goToBag();
      } else if (this.toWindow) {
        this.wait -= dt;
        const far = distanceToWindow(ring, seat, r.offset);
        if (this.wait > 0 || r.move || this.people?.locked(ring)) {
          // 待つ
        } else if (Math.sin(place.yaw) > 0.99) this.toWindow = false; // 窓側に着いた
        else if (!this.drive.arriving) r.move = { from: r.offset, distance: far, t: 0 };
      }
      this.pos = head;
      // 席が回ったぶんだけ、視界もいっしょに回す
      if (this.lastFacing !== null) this.look.yaw += turnOf(this.lastFacing, facing);
      this.lastFacing = facing;
      return;
    }
    this.lastFacing = facing;
  }
  private lastFacing: number | null = null;
}
