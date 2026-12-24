// バスの運転：ドアを閉める → 走る → 止まる → ドアを開ける、をくり返す。画面には関係しない。
//
// バスはいつも同じ場所にいて、町のほうが後ろ（z のプラス）へ流れる、と考える。
import { DRIVE } from '../config';

export type DriveState =
  | 'open' // 停車中。ドアが開いている
  | 'closing' // ドアが閉まる
  | 'ready' // 閉まったのを確かめて、発車する前
  | 'moving' // 走っている
  | 'stopped' // 止まって、ドアが開く前
  | 'opening'; // ドアが開く

export class Drive {
  state: DriveState = 'open';
  /** 今いる（走っているときは、最後にいた）停留所の番号。0 = 始まりの停留所 */
  stop = 0;
  /** ドアの開きぐあい。1 = 開いている、0 = 閉まっている */
  door = 1;
  /** 走った長さの合計（メートル） */
  travelled = 0;
  /** 最後の停留所から走った長さ */
  passed = 0;
  /** 速さ（メートル／秒） */
  speed = 0;
  private t = 0;
  private calm = 0;

  reset() {
    this.state = 'open';
    this.stop = this.travelled = this.passed = this.speed = this.t = this.calm = 0;
    this.door = 1;
  }

  /** 次の停留所までの時間 */
  private get legTime() {
    return this.stop === 0 ? DRIVE.firstLeg : DRIVE.nextLeg;
  }
  private get legLength() {
    return DRIVE.speed * (this.legTime - DRIVE.ramp);
  }

  /** 着くまでの時間（秒）。走っていないときは0 */
  get timeLeft() {
    return this.state === 'moving' ? this.legTime - this.t : 0;
  }
  /** 着くまでの長さ（メートル）。走っていないときは0 */
  get remaining() {
    return this.state === 'moving' ? this.legLength - this.passed : 0;
  }
  /** 降りてよい（ドアが全部開いた。始まりの停留所では降りない） */
  get exitOpen() {
    return this.state === 'open' && this.stop > 0;
  }
  /** もうすぐ着く、または着いている。降りる人の席を、通路側へ回す時間 */
  get arriving() {
    if (this.state === 'moving') return this.timeLeft <= DRIVE.prepare;
    return this.stop > 0 && this.state !== 'closing' && this.state !== 'ready';
  }
  /** 画面に出す停留所の番号 */
  get shownStop() {
    return this.arriving && this.state !== 'moving' ? this.stop : this.stop + 1;
  }

  /** ready = 乗り降りが終わった。blocked = ドアの所に人がいる */
  update(dt: number, ready: boolean, blocked: boolean) {
    this.t += dt;
    const go = (state: DriveState) => {
      this.state = state;
      this.t = 0;
    };
    switch (this.state) {
      case 'open':
        this.calm = ready && !blocked ? this.calm + dt : 0;
        if (this.calm >= DRIVE.waitToClose) go('closing');
        break;
      case 'closing':
        // はさまないように、人がいたら開け直す
        if (blocked) return go('opening');
        this.door = Math.max(0, this.door - dt / DRIVE.doorTime);
        if (this.door === 0) go('ready');
        break;
      case 'ready':
        if (this.t >= DRIVE.waitToGo) {
          this.passed = 0;
          go('moving');
        }
        break;
      case 'moving': {
        const was = this.passed;
        this.passed = along(Math.min(this.t, this.legTime), this.legTime);
        this.travelled += this.passed - was;
        this.speed = (this.passed - was) / dt;
        if (this.t < this.legTime) break;
        this.speed = this.passed = 0;
        this.stop++;
        go('stopped');
        break;
      }
      case 'stopped':
        if (this.t >= DRIVE.waitToOpen) go('opening');
        break;
      case 'opening':
        this.door = Math.min(1, this.door + dt / DRIVE.doorTime);
        if (this.door < 1) break;
        this.calm = 0;
        go('open');
    }
  }
}

/** 発車して t 秒後までに進む長さ。発車と停車は、なめらかに。 */
function along(t: number, total: number): number {
  const { speed, ramp } = DRIVE;
  const up = (u: number) => (speed / 2) * (u - (ramp / Math.PI) * Math.sin((Math.PI * u) / ramp));
  if (t < ramp) return up(t);
  if (t > total - ramp) return speed * (total - ramp) - up(total - t);
  return (speed * ramp) / 2 + speed * (t - ramp);
}
