// いつ、どの音を鳴らし、何を放送するかを決める。音そのものは作らない（画面なしでテストできる）。
// 放送はかならず字幕になる。音が聞こえなくても、同じ内容がわかる。
import { SOUND, STOPS } from '../config';
import type { Drive, DriveState } from './drive';

export type Cue = 'doorOpen' | 'doorClose' | 'press' | 'chime' | 'stop' | 'tut' | 'grumble' | 'bonk' | 'hit' | 'thud' | 'sorry' | 'tap';
/** 音と放送を決めるのに必要な、バスのようす。どちらのバスでも使う */
export interface Ride {
  drive: Drive;
  rings: { offset: number }[];
  pressed: boolean;
  outside: boolean;
  /** 着くこの秒数前に「次は」を言う。なければ、発車してすぐ */
  nextLeft?: number;
  /** そのバスだけの音。鳴らしたら空にする */
  extra?: Cue[];
}
export interface Notice {
  text: string;
  chime: boolean;
}

export class Cues {
  /** 今出している放送。1つずつ出す */
  now: Notice | null = null;
  /** このコマで鳴らす音 */
  sounds: Cue[] = [];
  /** このコマで始まった放送（声で読む） */
  started: Notice | null = null;
  /** 輪が回っている速さ（0〜1）。回る音の大きさに使う */
  turning = [0, 0];
  private queue: { notice: Notice; age: number }[] = [];
  private t = 0;
  private state: DriveState = 'open';
  private pressed = false;
  private left = Infinity;
  private offsets: number[] = [];

  reset() {
    this.now = this.started = null;
    this.sounds = [];
    this.queue = [];
    this.t = 0;
    this.state = 'open';
    this.pressed = false;
    this.left = Infinity;
    this.offsets = [];
    this.turning = [0, 0];
  }

  private say(text: string, chime = false) {
    this.queue.push({ notice: { text, chime }, age: 0 });
  }

  /** speaking = 声がまだ読んでいる途中 */
  update(dt: number, game: Ride, speaking = false) {
    const { drive } = game;
    this.sounds = game.extra?.splice(0) ?? [];
    this.started = null;
    this.turning = game.rings.map((r, i) => Math.min(1, Math.abs(r.offset - (this.offsets[i] ?? r.offset)) / dt / SOUND.fullTurn));
    this.offsets = game.rings.map((r) => r.offset);

    const name = STOPS[(drive.stop + 1) % STOPS.length];
    if (drive.state !== this.state) {
      this.state = drive.state;
      if (drive.state === 'closing') {
        this.sounds.push('doorClose');
        this.say('ドアが閉まります');
      } else if (drive.state === 'ready') this.say('発車します');
      else if (drive.state === 'stopped') this.sounds.push('stop');
      else if (drive.state === 'opening') {
        this.sounds.push('doorOpen');
        this.say('ドアが開きます');
      } else if (drive.state === 'moving') this.left = Infinity;
    }
    if (drive.state === 'moving') {
      const crossed = (at: number) => this.left > at && drive.timeLeft <= at;
      if (this.left === Infinity) this.left = drive.timeLeft + dt;
      if (crossed(game.nextLeft ?? drive.legTime - SOUND.nextAfter)) this.say(`次は、${name}`, true);
      if (crossed(SOUND.soonBefore)) this.say(`まもなく、${name}`, true);
      this.left = drive.timeLeft;
    }
    if (game.pressed && !this.pressed) {
      this.sounds.push('press');
      if (drive.state === 'moving') this.say('次、止まります');
    }
    this.pressed = game.pressed;

    // 降りたあと、走り去るバスの放送は聞こえない
    if (game.outside && drive.state === 'moving') {
      this.queue = [];
      this.now = null;
      return;
    }
    this.t += dt;
    for (const q of this.queue) q.age += dt;
    this.queue = this.queue.filter((q) => q.age < SOUND.dropAfter); // 古くなった放送は、もう言わない
    if (this.now) {
      const shown = SOUND.captionBase + this.now.text.length * SOUND.captionPerLetter + (this.now.chime ? SOUND.chimeTime : 0);
      if (this.t < shown || (speaking && this.t < SOUND.captionMax)) return;
      this.now = null;
    }
    const next = this.queue.shift();
    if (!next) return;
    this.now = this.started = next.notice;
    this.t = 0;
    if (next.notice.chime) this.sounds.push('chime');
  }
}
