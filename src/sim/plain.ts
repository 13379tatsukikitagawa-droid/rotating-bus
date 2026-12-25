// 第1幕：ふつうの満員バス。いちばん後ろの席から、「すみません」と言いながら降りる。
// 画面には関係しないので、テストで最後まで動かせる。
import { BUS, DOORS, DRIVE, PEOPLE, PLAIN, PLAYER } from '../config';
import { personBody, solve } from './bodies';
import { crowdObstacles } from './crowd';
import type { Cue } from './cues';
import { Drive } from './drive';
import { inDoorway, placeOf, wallsNow } from './layout';
import { AISLE_X, doorPeople, mySeat, plainObstacles, plainStanding, type Spot } from './plainLayout';
import { makeRandom } from './random';
import { walk, type Point } from './walk';

export type PlainPhase = 'seated' | 'rise' | 'walk' | 'punch';
export type PlainAction = 'button' | 'rise' | 'sorry';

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
}

const turnOf = (from: number, to: number) => Math.atan2(Math.sin(to - from), Math.cos(to - from));
const smooth = (t: number) => t * t * (3 - 2 * t);
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const standZ = 9.22; // 席から立ったときの z
const doorAt = { x: -0.2, z: (DOORS.exit.zStart + DOORS.exit.zEnd) / 2 };

/** いらいらの強さごとの、まわりの人のことば */
const words = [
  ['ん？', '…', 'えっ、降りるの？'],
  ['せまいなあ', 'いたっ', 'おさないで'],
  ['まだ？', 'チッ', '足、ふんだよ！'],
  ['はやくして！', 'いいかげんにして！', 'もう！'],
];
const sorryWords = ['すみません', 'すみません、降ります', 'すみません、通してください', 'ほんとうに、すみません'];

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
  /** なぐる人と、始まってからの時間 */
  puncher: Rider | null = null;
  punchTime = 0;
  punched = false;
  walked = 0;
  private asked: Rider | null = null;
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
    this.pressed = this.punched = false;
    this.sorry = this.time = this.anger = this.t = this.wait = this.walked = this.speechTime = this.bubble = this.punchTime = 0;
    this.speech = '';
    this.puncher = null;
    this.extra.length = 0;
    this.rand = makeRandom(77);
    this.riders = plainStanding.map((s, id) => ({
      id, ...s, vx: 0, vz: 0, home: s, aside: null, asideAge: 0, calls: 0,
      needs: (PLAIN.phones as readonly number[]).includes(id) ? 2 : 1, anger: 0, say: '', sayTime: 0,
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

  /** 進みたい向き：通路では前へ、広い所では降り口へ */
  private ahead(): Point {
    if (this.inAisle) return { x: 0, z: -1 };
    const dx = doorAt.x - this.pos.x;
    const dz = doorAt.z - this.pos.z;
    const d = Math.hypot(dx, dz) || 1;
    return { x: dx / d, z: dz / d };
  }

  /** 行く手をふさいでいる、いちばん近い人 */
  blocker(): Rider | null {
    if (!this.peopleOn) return null;
    const u = this.ahead();
    let best: Rider | null = null;
    let near: number = PLAIN.reach;
    for (const r of this.riders) {
      const rx = r.x - this.pos.x;
      const rz = r.z - this.pos.z;
      const d = Math.hypot(rx, rz);
      const lat = Math.abs(rx * u.z - rz * u.x);
      if (d >= near || rx * u.x + rz * u.z < 0.05 || lat > (this.inAisle ? 0.35 : 0.42)) continue;
      // もうよけた人でも、まだ道をふさいでいたら、もう一度たのめる
      if (r.aside && (r.asideAge < 2.2 || lat > 0.27 || this.inAisle)) continue;
      best = r;
      near = d;
    }
    return best;
  }

  action(): PlainAction | null {
    if (this.phase === 'seated') return this.drive.exitOpen ? 'rise' : !this.pressed && this.drive.state === 'moving' ? 'button' : null;
    if (this.phase !== 'walk' || this.outside || this.wait > 0) return null;
    return this.blocker() ? 'sorry' : null;
  }

  do() {
    const a = this.action();
    if (a === 'button') this.pressed = true;
    else if (a === 'rise') {
      this.phase = 'rise';
      this.t = 0;
    } else if (a === 'sorry') this.saySorry(this.blocker()!);
  }

  private saySorry(r: Rider) {
    this.speech = sorryWords[Math.min(sorryWords.length - 1, Math.floor(this.sorry / 2))];
    this.speechTime = 1.6;
    this.sorry++;
    this.wait = PLAIN.sorryTime;
    r.calls++;
    // 降り口の前で、とうとう怒りがばくはつする（1回だけの、まんがのような場面）
    if (!this.punched && doorPeople.includes(r.id)) {
      this.phase = 'punch';
      const asked = (this.asked = r);
      this.puncher = r = this.inView(r);
      if (r !== asked) {
        // 目の前の人は、すぐ横へよける（なぐる人が見えるように）
        this.moveAside(asked);
        asked.asideAge = PLAIN.asideTime;
      }
      this.punchTime = 0;
      this.punched = true;
      this.riders.forEach((q) => (q.say = ''));
      this.talk(r, 'もう、がまんできない！', PLAIN.windUp);
      this.extra.push('grumble');
      return;
    }
    if (r.calls < r.needs) return this.talk(r, '（スマホに夢中）');
    this.moveAside(r);
    this.talk(r, this.anger < 0.3 ? 'あ、はい' : this.word());
  }

  /** なぐる人は、今見えている人から選ぶ。視界を勝手に動かさないため */
  private inView(first: Rider): Rider {
    const u = { x: -Math.sin(this.look.yaw), z: -Math.cos(this.look.yaw) };
    const fit = (r: Rider) => {
      const d = Math.hypot(r.x - this.pos.x, r.z - this.pos.z);
      return r.needs < 2 && d > 0.4 && d < 1.7 && ((r.x - this.pos.x) * u.x + (r.z - this.pos.z) * u.z) / d > 0.93;
    };
    if (fit(first)) return first;
    const far = (r: Rider) => Math.hypot(r.x - this.pos.x, r.z - this.pos.z);
    return this.riders.filter(fit).sort((a, b) => far(a) - far(b))[0] ?? first;
  }

  private moveAside(r: Rider) {
    r.asideAge = 0;
    if (r.z > PLAIN.rearZ - 0.1) {
      // 通路：体を横にして、右の席のほうへ寄る。顔は自分のほうを向く
      r.aside = { x: AISLE_X.x1 - 0.126, z: r.z, yaw: -Math.PI / 2 };
      return;
    }
    const u = this.ahead();
    const rx = r.x - this.pos.x;
    const rz = r.z - this.pos.z;
    const lat = rx * u.z - rz * u.x;
    const side = Math.abs(lat) < 0.06 ? -1 : Math.sign(lat);
    const n = { x: u.z * side, z: -u.x * side };
    const x = Math.min(BUS.width - 0.2, Math.max(0.2, r.x + n.x * PLAIN.asideStep));
    const z = r.z + n.z * PLAIN.asideStep;
    r.aside = { x, z, yaw: Math.atan2(-n.x, -n.z) };
  }

  private word(): string {
    const list = words[Math.min(words.length - 1, Math.floor(this.anger * words.length))];
    return list[Math.floor(this.rand() * list.length)];
  }
  private talk(r: Rider, text: string, time: number = PLAIN.bubbleTime) {
    r.say = text;
    r.sayTime = time;
    if (text === 'チッ') this.extra.push('tut');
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

    if (this.phase === 'punch') this.punch(dt);
    else if ((this.phase === 'rise' || this.phase === 'walk') && !this.outside) this.time += dt;

    if (this.phase === 'rise') {
      const k = smooth(Math.min(1, this.t / PLAYER.sitTime));
      this.eye = mix(PLAYER.eyeSit, PLAYER.eyeStand, k);
      this.pos = { x: mySeat.x, z: mix(mySeat.z, standZ, k) };
      if (k >= 1) this.phase = 'walk';
    }
    if (this.phase === 'walk') this.step(dt, move);
    this.feel(dt);
    this.moveRiders(dt);
  }

  private step(dt: number, move: Point) {
    const near = this.peopleOn && this.riders.some((r) => Math.hypot(r.x - this.pos.x, r.z - this.pos.z) < 0.55);
    const speed = PLAYER.walkSpeed * (near && !this.outside ? PLAIN.slow : 1) * dt;
    let [dx, dz] = [move.x * speed, move.z * speed];
    if (!move.x && !move.z) {
      // ドアの所で止まったら、じゃまにならない所へそっと進む
      const go = (this.outside && this.pos.x > PLAYER.clearOfDoor) || inDoorway(this.pos);
      if (!go) return;
      dx = -PEOPLE.nudgeSpeed * dt;
    } else if (this.inAisle && this.riders.some((r) => r.aside && Math.abs(r.z - this.pos.z) < 0.8)) {
      // 人がよけてくれた、左がわの細いすき間へ、体を寄せる
      const lane = AISLE_X.x0 + PLAIN.bodyRadius + 0.02;
      dx += Math.max(-0.4 * dt, Math.min(0.4 * dt, lane - this.pos.x));
    }
    const people = crowdObstacles(this.riders.filter((r) => this.peopleOn && Math.abs(r.z - this.pos.z) < 1.5).map((r) => ({ ...r, seated: false })), 0.012);
    const next = walk(this.pos, dx, dz, PLAIN.bodyRadius, [...wallsNow(this.pos, this.drive, plainObstacles), ...people]);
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
      if (r === this.puncher) goal = this.punchTime < PLAIN.windUp + 0.5 ? 1 : 0; // すっきりする
      r.anger += (goal - r.anger) * Math.min(1, dt * 2);
      if ((r.sayTime -= dt) <= 0) r.say = '';
    }
    if (!up || this.phase === 'punch') return;
    this.bubble += dt;
    if (this.bubble < PLAIN.bubbleEvery || this.riders.filter((r) => r.say).length >= 2) return;
    this.bubble = 0;
    // 見える所にいる人だけが話す
    const u = { x: -Math.sin(this.look.yaw), z: -Math.cos(this.look.yaw) };
    const seen = this.riders.filter((r) => {
      const rx = r.x - this.pos.x;
      const rz = r.z - this.pos.z;
      const d = Math.hypot(rx, rz);
      return !r.say && d > 0.5 && d < 2.4 && (rx * u.x + rz * u.z) / d > 0.75;
    });
    if (seen.length) this.talk(seen[Math.floor(this.rand() * seen.length)], this.word());
  }

  /** こぶしをふり上げて「ポカッ」。けがはしない、まんがの表現 */
  private punch(dt: number) {
    const r = this.puncher!;
    const was = this.punchTime;
    this.punchTime += dt;
    const passed = (t: number) => was < t && this.punchTime >= t;
    if (passed(PLAIN.windUp - 0.12)) this.extra.push('swing');
    if (passed(PLAIN.windUp)) this.extra.push('bonk');
    if (passed(PLAIN.windUp + 1)) {
      this.talk(r, 'あ、ごめん…');
      if (this.asked === r) this.moveAside(r);
    }
    if (this.punchTime >= PLAIN.punchEnd) this.phase = 'walk';
  }

  private moveRiders(dt: number) {
    const was = this.riders.map((r) => ({ x: r.x, z: r.z }));
    for (const r of this.riders) {
      const d = Math.hypot(r.x - this.pos.x, r.z - this.pos.z);
      const facing = (yaw: number, speed: number) => (r.yaw += Math.max(-speed * dt, Math.min(speed * dt, turnOf(r.yaw, yaw))));
      if (r === this.puncher && this.phase === 'punch' && this.punchTime < PLAIN.windUp + 1) {
        facing(Math.atan2(this.pos.x - r.x, this.pos.z - r.z), 5);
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
