// 第1幕：ふつうの満員バス。前へ進むと、自動で「すみません」と言い、人がどいていく。
// ICカードをタッチして、やっと降りられると思ったら……。
// 画面には関係しないので、テストで最後まで動かせる。
import { BUS, DOORS, DRIVE, MOB, PEOPLE, PLAIN, PLAYER } from '../config';
import { personBody, solve } from './bodies';
import { crowdObstacles } from './crowd';
import type { Cue } from './cues';
import { Drive } from './drive';
import { inDoorway, padOf, placeOf, shutDoors, wallsNow } from './layout';
import { AISLE_X, mySeat, plainObstacles, plainStanding, type Spot } from './plainLayout';
import { makeRandom } from './random';
import { Tap } from './tap';
import { walk, type Point } from './walk';
import { afterWords, mobWords, sorryWords, words, type ReactKind } from './words';

/** mob = 囲まれてボコボコ、thrown = 外へふき飛ぶ、floor = 歩道にすわりこんで、立ち上がる */
export type PlainPhase = 'seated' | 'rise' | 'walk' | 'tap' | 'mob' | 'thrown' | 'floor';
export type PlainAction = 'button' | 'rise' | 'tap';

export interface Rider extends Point {
  id: number;
  yaw: number;
  vx: number;
  vz: number;
  home: Spot;
  /** よける先。null なら、いつもの場所にいる */
  aside: Spot | null;
  asideAge: number;
  /** 声をかけられた回数と、気づくまでに必要な回数 */
  calls: number;
  needs: number;
  /** いらいらの強さ（0〜1） */
  anger: number;
  say: string;
  sayTime: number;
  /** 今している、大きな動き。side は、よろける向き */
  react: { kind: ReactKind; t: number; side: number } | null;
  /** 最後に、自分を囲むときの場所 */
  mob: Spot | null;
}

const turnOf = (from: number, to: number) => Math.atan2(Math.sin(to - from), Math.cos(to - from));
const smooth = (t: number) => t * t * (3 - 2 * t);
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const standZ = 9.22; // 席から立ったときの z

export class Plain {
  phase: PlainPhase = 'seated';
  pos: Point = { x: 0, z: 0 };
  eye: number = PLAYER.eyeSit;
  drive = new Drive();
  readonly rings: { offset: number }[] = [];
  readonly nextLeft = PLAIN.nextLeft;
  riders: Rider[] = [];
  pressed = false;
  /** 「すみません」と言った回数 */
  sorry = 0;
  /** 立ってから降りるまでの時間（秒）。「ポカッ」の場面は、大げさな作り話なので入れない */
  time = 0;
  /** まわりのいらいら（0〜1） */
  anger = 0;
  /** 自分が今言っていること */
  speech = '';
  /** これから鳴らす音 */
  extra: Cue[] = [];
  /** false なら、だれも乗っていないバスを歩ける */
  peopleOn = true;
  readonly tap = new Tap(padOf(PLAIN.exitReader));
  /** 自分を囲む人たちと、ボコボコが始まってからの時間 */
  mob: Rider[] = [];
  mobTime = 0;
  beaten = false;
  walked = 0;
  private from = { x: 0, z: 0, yaw: 0, pitch: 0 };
  private t = 0;
  private wait = 0;
  private speechTime = 0;
  private bubble = 0;
  private rand = makeRandom(1);

  constructor(readonly look = { yaw: 0, pitch: 0 }) {
    this.reset();
  }

  reset() {
    this.phase = 'seated';
    this.pos = { x: mySeat.x, z: mySeat.z };
    this.eye = PLAYER.eyeSit;
    Object.assign(this.look, { yaw: 0, pitch: -0.05 });
    this.pressed = this.beaten = false;
    this.sorry = this.time = this.anger = this.t = this.wait = this.walked = this.speechTime = this.bubble = this.mobTime = 0;
    this.speech = '';
    this.mob = [];
    this.tap.reset();
    this.extra.length = 0;
    this.rand = makeRandom(77);
    this.riders = plainStanding.map((s, id) => ({
      id, ...s, vx: 0, vz: 0, home: s, aside: null, asideAge: 0, calls: 0,
      needs: (PLAIN.phones as readonly number[]).includes(id) ? 2 : 1, anger: 0, say: '', sayTime: 0, react: null, mob: null,
    }));
    this.drive.reset();
    while (this.drive.state !== 'moving' || this.drive.timeLeft > PLAIN.startLeft) this.drive.update(1 / 60, true, false);
  }

  get outside() {
    return placeOf(this.pos) === 'outside';
  }
  get busGone() {
    return this.outside && this.drive.state === 'moving' && this.drive.passed > DRIVE.hideAfter;
  }
  get inAisle() {
    return this.pos.z > PLAIN.rearZ;
  }

  /** 歩いている向きの先で、行く手をふさいでいる、いちばん近い人 */
  blocker(move: Point): Rider | null {
    const len = Math.hypot(move.x, move.z);
    if (!this.peopleOn || len < 0.2) return null;
    let u = { x: move.x / len, z: move.z / len };
    if (this.inAisle) {
      if (u.z > -0.3) return null;
      u = { x: 0, z: -1 };
    }
    let best: Rider | null = null;
    let near: number = PLAIN.reach;
    for (const r of this.riders) {
      const rx = r.x - this.pos.x;
      const rz = r.z - this.pos.z;
      const d = Math.hypot(rx, rz);
      const lat = Math.abs(rx * u.z - rz * u.x);
      if (d >= near || rx * u.x + rz * u.z < 0.05 || lat > (this.inAisle ? 0.35 : 0.42)) continue;
      // もうよけた人でも、まだ道をふさいでいたら、もう一度たのむ
      if (r.aside && (r.asideAge < PLAIN.asideAgain || lat > 0.27 || this.inAisle)) continue;
      best = r;
      near = d;
    }
    return best;
  }

  /** 降り口の前にいて、ICカードをタッチできる */
  get atReader() {
    const { x, z0, z1 } = PLAIN.tapZone;
    return this.pos.x > 0 && this.pos.x < x && this.pos.z > z0 && this.pos.z < z1 && this.tap.near(this.pos);
  }

  action(): PlainAction | null {
    if (this.phase === 'seated') return this.drive.exitOpen ? 'rise' : !this.pressed && this.drive.state === 'moving' ? 'button' : null;
    return this.phase === 'walk' && !this.tap.paid && this.atReader ? 'tap' : null;
  }

  do() {
    const a = this.action();
    if (a === 'button') this.pressed = true;
    else if (a === 'rise') {
      this.phase = 'rise';
      this.t = 0;
    } else if (a === 'tap') {
      this.phase = 'tap';
      this.tap.start(this.look, PLAIN.tapSpot, this.eye);
    }
  }

  private saySorry(r: Rider, u: Point) {
    this.speak(sorryWords[Math.min(sorryWords.length - 1, Math.floor(this.sorry / 2))], 1.2);
    this.sorry++;
    this.wait = PLAIN.sorryTime;
    this.extra.push('sorry');
    r.calls++;
    if (r.calls < r.needs) return this.talk(r, '（スマホに夢中）');
    this.moveAside(r, u);
    this.talk(r, ...this.word());
    // ぎゅうぎゅうなので、となりの人まで、ドミノのようによろける
    for (const q of this.riders) {
      const d = Math.hypot(q.x - r.x, q.z - r.z);
      if (q !== r && !q.react && d < 0.75 && this.anger > 0.12) q.react = { kind: 'stagger', t: -d * 0.35, side: this.rand() < 0.5 ? -1 : 1 };
    }
  }

  private moveAside(r: Rider, u: Point) {
    r.asideAge = 0;
    if (r.z > PLAIN.rearZ - 0.1) {
      // 通路：体を横にして、右の席のほうへ寄る。顔は自分のほうを向く
      r.aside = { x: AISLE_X.x1 - 0.126, z: r.z, yaw: -Math.PI / 2 };
      return;
    }
    const rx = r.x - this.pos.x;
    const rz = r.z - this.pos.z;
    const lat = rx * u.z - rz * u.x;
    const side = Math.abs(lat) < 0.06 ? -1 : Math.sign(lat);
    const n = { x: u.z * side, z: -u.x * side };
    const x = Math.min(BUS.width - 0.2, Math.max(0.2, r.x + n.x * PLAIN.asideStep));
    const z = r.z + n.z * PLAIN.asideStep;
    r.aside = { x, z, yaw: Math.atan2(-n.x, -n.z) };
  }

  private word(): [string, ReactKind] {
    const list = words[Math.min(words.length - 1, Math.floor(this.anger * words.length))];
    return list[Math.floor(this.rand() * list.length)];
  }
  private talk(r: Rider, text: string, react?: ReactKind, time: number = PLAIN.bubbleTime) {
    r.say = text;
    r.sayTime = time;
    if (react) r.react = { kind: react, t: 0, side: this.rand() < 0.5 ? -1 : 1 };
    if (text === 'チッ') this.extra.push('tut');
  }
  private speak(text: string, time: number) {
    this.speech = text;
    this.speechTime = time;
  }

  update(dt: number, move: Point) {
    if (this.busGone) return;
    this.t += dt;
    this.wait = Math.max(0, this.wait - dt);
    if ((this.speechTime -= dt) <= 0) this.speech = '';
    // 自分が押し忘れても、ほかの人が押す
    if (this.drive.state === 'moving' && !this.outside && this.drive.timeLeft < 3) this.pressed = true;
    this.drive.update(dt, this.outside, this.phase === 'walk' && inDoorway(this.pos));
    if (this.outside && this.drive.state === 'moving') this.pos = { x: this.pos.x, z: this.pos.z + this.drive.speed * dt };

    if (!this.beaten && !this.outside && this.phase !== 'seated') this.time += dt;

    if (this.phase === 'rise') {
      const k = smooth(Math.min(1, this.t / PLAYER.sitTime));
      this.eye = mix(PLAYER.eyeSit, PLAYER.eyeStand, k);
      this.pos = { x: mySeat.x, z: mix(mySeat.z, standZ, k) };
      if (k >= 1) this.phase = 'walk';
    }
    if (this.phase === 'walk') {
      const b = this.wait > 0 || this.outside || this.tap.paid ? null : this.blocker(move);
      if (b) {
        const len = Math.hypot(move.x, move.z);
        this.saySorry(b, this.inAisle ? { x: 0, z: -1 } : { x: move.x / len, z: move.z / len });
      }
      this.step(dt, move);
    } else if (this.phase === 'tap') {
      // 機械の面が見える所まで、体をずらす
      const [sx, sz] = [PLAIN.tapSpot.x - this.pos.x, PLAIN.tapSpot.z - this.pos.z];
      const go = Math.min(1, (0.6 * dt) / (Math.hypot(sx, sz) || 1));
      this.pos = { x: this.pos.x + sx * go, z: this.pos.z + sz * go };
      const now = this.tap.update(dt, this.look);
      if (now === 'beep') this.extra.push('tap');
      else if (now === 'done') {
        this.phase = 'walk';
        if (this.peopleOn) this.gather();
      }
    } else if (this.phase === 'mob') this.beat(dt);
    else if (this.phase === 'thrown' || this.phase === 'floor') this.fall();
    this.feel(dt);
    this.moveRiders(dt);
  }

  private step(dt: number, move: Point) {
    const near = this.peopleOn && this.riders.some((r) => Math.hypot(r.x - this.pos.x, r.z - this.pos.z) < 0.55);
    const speed = PLAYER.walkSpeed * (near && !this.outside ? PLAIN.slow : 1) * dt;
    let [dx, dz] = [move.x * speed, move.z * speed];
    if (!move.x && !move.z) {
      // ドアの所で止まったら、じゃまにならない所へそっと進む
      const go = (this.outside && this.pos.x > PLAYER.clearOfDoor) || (this.tap.paid && inDoorway(this.pos));
      if (!go) return;
      dx = -PEOPLE.nudgeSpeed * dt;
    } else if (this.inAisle && this.riders.some((r) => r.aside && Math.abs(r.z - this.pos.z) < 0.8)) {
      // 人がよけてくれた、左がわの細いすき間へ、体を寄せる
      const lane = AISLE_X.x0 + PLAIN.bodyRadius + 0.02;
      dx += Math.max(-0.4 * dt, Math.min(0.4 * dt, lane - this.pos.x));
    }
    const people = crowdObstacles(this.riders.filter((r) => this.peopleOn && Math.abs(r.z - this.pos.z) < 1.5).map((r) => ({ ...r, seated: false })), 0.012);
    const next = walk(this.pos, dx, dz, PLAIN.bodyRadius, [...wallsNow(this.pos, this.drive, plainObstacles), ...(this.tap.paid ? [] : shutDoors), ...people]);
    this.walked += Math.hypot(next.x - this.pos.x, next.z - this.pos.z);
    this.pos = next;
  }

  /** まわりの人のいらいらと、ふき出し */
  private feel(dt: number) {
    const up = this.sorry > 0 && !this.outside;
    this.anger = up ? Math.min(1, this.sorry * PLAIN.angerPerSorry + this.time * PLAIN.angerPerSecond) : this.anger;
    for (const r of this.riders) {
      const d = Math.hypot(r.x - this.pos.x, r.z - this.pos.z);
      let goal = up ? this.anger * Math.min(1, Math.max(0, 1.5 - d / 2.2)) : 0;
      if (this.beaten) goal = this.phase === 'mob' ? (r.mob || d < 1.6 ? 1 : 0.6) : 0; // 最後は、すっきりする
      r.anger += (goal - r.anger) * Math.min(1, dt * (this.beaten ? 5 : 2.5));
      if ((r.sayTime -= dt) <= 0) r.say = '';
      if (r.react && (r.react.t += dt) > PLAIN.reactTime) r.react = null;
    }
    if (!up || this.beaten || this.phase === 'tap') return;
    this.bubble += dt;
    if (this.bubble < PLAIN.bubbleEvery || this.riders.filter((r) => r.say).length >= PLAIN.bubbles) return;
    this.bubble = 0;
    // 見える所にいる人だけが話す
    const u = { x: -Math.sin(this.look.yaw), z: -Math.cos(this.look.yaw) };
    const seen = this.riders.filter((r) => {
      const rx = r.x - this.pos.x;
      const rz = r.z - this.pos.z;
      const d = Math.hypot(rx, rz);
      return !r.say && d > 0.5 && d < 2.4 && (rx * u.x + rz * u.z) / d > 0.75;
    });
    if (seen.length) this.talk(seen[Math.floor(this.rand() * seen.length)], ...this.word());
  }

  /** 自分を囲む人を選ぶ：降り口の近くから順に、前に3人、後ろに2人 */
  private gather() {
    const { corner, near, far } = MOB;
    this.phase = 'mob';
    this.mobTime = 0;
    this.beaten = true;
    this.from = { ...this.pos, ...this.look };
    const left = [...this.riders].sort((a, b) => Math.hypot(a.x - corner.x, a.z - corner.z) - Math.hypot(b.x - corner.x, b.z - corner.z)).slice(0, MOB.people);
    this.mob = [];
    // まん中の人から、いちばん近い人を当てはめる
    for (const [angle, d] of [[-0.06, near], [-0.86, near], [0.62, near], [-0.46, far], [0.3, far]]) {
      const x = corner.x + Math.cos(angle) * d;
      const z = corner.z + Math.sin(angle) * d;
      left.sort((a, b) => Math.hypot(a.x - x, a.z - z) - Math.hypot(b.x - x, b.z - z));
      const r = left.shift()!;
      r.mob = { x, z, yaw: Math.atan2(corner.x - x, corner.z - z) };
      this.mob.push(r);
    }
    this.riders.forEach((r) => ((r.say = ''), (r.react = null), (r.aside = null)));
    this.speak('ふう、やっと降りられる…', MOB.calm);
  }

  /** 外へ飛ばされてからの時間 */
  get sinceFall() {
    return this.t;
  }
  /** n 回目に、たたかれる時刻 */
  static blowAt = (n: number) => MOB.calm + MOB.windUp + n * MOB.gap;

  /** 囲まれて、ボコボコにされる。けがはしない、まんがの表現 */
  private beat(dt: number) {
    const was = this.mobTime;
    this.mobTime += dt;
    const passed = (t: number) => was < t && this.mobTime >= t;
    // ドアを背にして、みんなのほうを向く
    const k = smooth(Math.min(1, this.mobTime / (MOB.calm + 0.5)));
    this.pos = { x: mix(this.from.x, MOB.corner.x, k), z: mix(this.from.z, MOB.corner.z, k) };
    this.look.yaw = this.from.yaw + turnOf(this.from.yaw, -Math.PI / 2) * k;
    this.look.pitch = mix(this.from.pitch, 0, k);
    if (passed(MOB.calm * 0.55)) this.talk(this.mob[0], '……おい', undefined, 0.9);
    if (passed(MOB.calm)) {
      this.extra.push('grumble');
      this.mob.forEach((r, i) => i < 3 && this.talk(r, mobWords[(i + this.sorry) % mobWords.length], undefined, MOB.windUp));
    }
    if (passed(MOB.calm + 0.45)) this.speak('え……', MOB.windUp - 0.5);
    for (let i = 0; i < MOB.blows; i++) if (passed(Plain.blowAt(i))) this.extra.push(i === MOB.blows - 1 ? 'bonk' : 'hit');
    if (this.mobTime >= Plain.blowAt(MOB.blows - 1)) {
      this.phase = 'thrown';
      this.t = 0;
      this.from = { ...this.pos, ...this.look };
    }
  }

  /** ドアの外へふき飛んで、歩道にすわりこみ、立ち上がる */
  private fall() {
    if (this.phase === 'thrown') {
      const k = Math.min(1, this.t / MOB.fly);
      const out = 1 - (1 - k) ** 2;
      this.pos = { x: mix(this.from.x, MOB.landX, out), z: mix(this.from.z, MOB.corner.z, out) };
      this.eye = mix(PLAYER.eyeStand, MOB.eyeFloor, k * k) + Math.sin(Math.PI * k) * 0.22;
      this.look.pitch = mix(this.from.pitch, 0.14, smooth(k));
      if (k < 1) return;
      this.phase = 'floor';
      this.t = 0;
      this.extra.push('thud');
      this.mob.slice(1, 3).forEach((r, i) => this.talk(r, afterWords[i], undefined, MOB.floor)); // 左右の2人
      return;
    }
    const k = smooth(Math.min(1, Math.max(0, (this.t - MOB.floor) / MOB.up)));
    this.eye = mix(MOB.eyeFloor, PLAYER.eyeStand, k);
    this.look.pitch = mix(0.14, 0, k);
    if (k < 1) return;
    this.phase = 'walk';
    this.mob.forEach((r) => (r.mob = null));
  }

  private moveRiders(dt: number) {
    const was = this.riders.map((r) => ({ x: r.x, z: r.z }));
    for (const r of this.riders) {
      const d = Math.hypot(r.x - this.pos.x, r.z - this.pos.z);
      const facing = (yaw: number, speed: number) => (r.yaw += Math.max(-speed * dt, Math.min(speed * dt, turnOf(r.yaw, yaw))));
      const toMe = Math.atan2(this.pos.x - r.x, this.pos.z - r.z);
      if (this.phase === 'mob' && r.mob) {
        // 「おい」と言ってから、いっせいに近づいてくる
        const [gx, gz] = [r.mob.x - r.x, r.mob.z - r.z];
        const g = Math.hypot(gx, gz);
        const v = this.mobTime < MOB.calm * 0.55 || g < 0.01 ? 0 : Math.min(1.1, g * 5) * dt;
        r.x += (gx / (g || 1)) * v;
        r.z += (gz / (g || 1)) * v;
        facing(toMe, 5);
        continue;
      }
      if (r.mob) {
        facing(toMe, 4); // 飛ばしたあと、こちらを見ている
        continue;
      }
      if (this.phase === 'mob' && d < 2.2 && this.mobTime > MOB.calm * 0.55) {
        facing(toMe, 4);
        continue;
      }
      if (r.react?.kind === 'shout' && !r.aside && d < 1.6) {
        facing(toMe, 5); // こちらを向いて、どなる
        continue;
      }
      if (r.aside) {
        r.asideAge += dt;
        // 自分が通りすぎたら、元の場所へもどる
        const behind = r.home.z > PLAIN.rearZ ? this.pos.z < r.z - 0.6 : this.outside;
        if (behind && d > 0.75) r.aside = null;
      }
      const to = r.aside ?? r.home;
      if (r.aside && r.asideAge < PLAIN.asideTime) continue;
      const gx = to.x - r.x;
      const gz = to.z - r.z;
      const g = Math.hypot(gx, gz);
      if (g > 0.01) {
        const v = Math.min(r.aside ? PLAIN.asideSpeed : PEOPLE.returnSpeed, g * 4) * dt;
        r.x += (gx / g) * v;
        r.z += (gz / g) * v;
      }
      facing(to.yaw, 3);
    }
    const bodies = this.riders.map((r) => personBody(r, r.aside ? 0.6 : 1));
    // 自分の体は、歩くときより少し細く考える。だまって歩くだけでは、人を押しのけられない
    const me = this.phase === 'seated' || this.outside || !this.peopleOn ? [] : [{ x: this.pos.x, z: this.pos.z, yaw: 0, ease: 0, half: 0, r: PLAIN.bodyRadius - 0.03 }];
    solve([...bodies, ...me], [...plainObstacles, ...closed]);
    this.riders.forEach((r, i) => {
      Object.assign(r, { x: bodies[i].x, z: bodies[i].z, yaw: bodies[i].yaw });
      const k = Math.min(1, dt * 12);
      r.vx += ((r.x - was[i].x) / dt - r.vx) * k;
      r.vz += ((r.z - was[i].z) / dt - r.vz) * k;
    });
  }
}
/** 立っている人は、ドアが開いていても、外へ押し出されない */
const closed = [{ kind: 'box' as const, x0: -0.2, x1: 0, z0: DOORS.board.zStart - 0.1, z1: DOORS.exit.zEnd + 0.1 }];
