// 降りるときに、ICカードをタッチする動き。2つのバスで同じものを使う。
import { TAP } from '../config';

export interface Pad {
  x: number;
  y: number;
  z: number;
}
const smooth = (t: number) => t * t * (3 - 2 * t);
const clamp = (v: number) => Math.min(1, Math.max(0, v));
const turnOf = (from: number, to: number) => Math.atan2(Math.sin(to - from), Math.cos(to - from));

export class Tap {
  /** タッチが終わって、降りてよい */
  paid = false;
  /** 手がどこまでのびているか（0 = 出していない、1 = 機械にふれている） */
  hand = 0;
  private t = 0;
  private turnTime = 0;
  private from = { yaw: 0, pitch: 0 };
  private turn = { yaw: 0, pitch: 0 };

  constructor(readonly pad: Pad) {}

  reset() {
    this.paid = false;
    this.hand = this.t = 0;
  }
  near(p: { x: number; z: number }) {
    return Math.hypot(this.pad.x - p.x, this.pad.z - p.z) < TAP.reach;
  }
  /** stand = タッチするときに立つ所。向く角度は、始めに1回だけ決める（途中で視界が飛ばないように） */
  start(look: { yaw: number; pitch: number }, stand: { x: number; z: number }, eye: number) {
    const [dx, dz] = [this.pad.x - stand.x, this.pad.z - stand.z];
    this.t = 0;
    this.from = { yaw: look.yaw, pitch: look.pitch };
    this.turn = { yaw: turnOf(look.yaw, Math.atan2(-dx, -dz)), pitch: Math.atan2(this.pad.y - eye, Math.hypot(dx, dz)) * 0.8 - look.pitch };
    // 大きく向きを変えるときほど、時間をかける（酔わないように）
    this.turnTime = 0.3 + Math.abs(this.turn.yaw) * 0.32;
  }
  /** 機械のほうを向いて、カードをかざす。beep = 今「ピッ」と鳴った、done = 終わった */
  update(dt: number, look: { yaw: number; pitch: number }): 'beep' | 'done' | null {
    this.t += dt;
    const k = smooth(clamp(this.t / this.turnTime));
    look.yaw = this.from.yaw + this.turn.yaw * k;
    look.pitch = this.from.pitch + this.turn.pitch * k;
    const touch = Math.max(TAP.reachTime, this.turnTime * 0.75 + TAP.reachTime * 0.6);
    const back = touch + TAP.holdTime;
    this.hand = smooth(clamp((this.t - touch + TAP.reachTime) / TAP.reachTime)) * (1 - smooth(clamp((this.t - back) / TAP.backTime)));
    if (!this.paid && this.t >= touch) {
      this.paid = true;
      return 'beep';
    }
    return this.t >= back + TAP.backTime ? 'done' : null;
  }
}
