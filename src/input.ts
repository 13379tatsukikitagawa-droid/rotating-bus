// キーボード、マウス、指の操作。
// マウスは「固定」が使えないとき、ドラッグで見回す。
// 指：左の丸を上へ＝進む、左右へ＝向きを変える。ほかの所をなぞる＝見回す。
import { PLAYER } from './config';

export interface Look {
  yaw: number;
  pitch: number;
}
interface Options {
  commands: Record<string, () => void>;
  canLook: () => boolean;
  canWalk: () => boolean;
  act: () => void;
}
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const turnOf = (from: number, to: number) => Math.atan2(Math.sin(to - from), Math.cos(to - from));

export class Input {
  looked = false;
  /** true なら、なぞったほうと逆へ景色が動く（景色をつかんで動かす感じ） */
  reversed = false;
  /** 前へ進んでいるときに、ゆっくり向く方向。null なら何もしない */
  guide: number | null = null;
  private keys = new Set<string>();
  private stick = { x: 0, y: 0 };
  private lockFailed = false;
  /** まだ視界に入れていない、指の動き */
  private rest = { yaw: 0, pitch: 0 };
  private spin = 0;
  private goal: number | null = null;
  /** 最後に自分で見回してからの秒数。その間は、自動で向きを変えない */
  private quiet = 9;
  private looking = false;

  constructor(
    canvas: HTMLCanvasElement,
    private ui: { zone: HTMLElement; stick: HTMLElement; button: HTMLElement },
    private look: Look,
    private options: Options,
  ) {
    addEventListener('keydown', (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.code.startsWith('Arrow') || e.code === 'Space') e.preventDefault();
      if (!e.repeat) options.commands[e.code]?.();
      this.keys.add(e.code);
    });
    addEventListener('keyup', (e) => this.keys.delete(e.code));
    addEventListener('blur', () => this.keys.clear());
    // スマホ：指で拡大したり、ページを引っぱったり、長押しで選んだりしないようにする
    addEventListener('contextmenu', (e) => e.preventDefault());
    for (const name of ['gesturestart', 'touchmove']) document.addEventListener(name, (e) => e.cancelable && e.preventDefault(), { passive: false });
    this.watchLook(canvas, ui.button);
    this.watchStick();
  }

  /** 押したまま動かす＝見回す、マウスで短く押す＝「今できること」をする */
  private watchLook(canvas: HTMLCanvasElement, button: HTMLElement) {
    const { options } = this;
    let drag: { id: number; moved: number; locked: boolean; x: number; y: number; time: number } | null = null;
    const start = (e: PointerEvent) => {
      if (!options.canLook() || drag) return;
      const locked = document.pointerLockElement === canvas;
      drag = { id: e.pointerId, moved: 0, locked, x: e.clientX, y: e.clientY, time: e.timeStamp };
      this.looking = true;
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
      if (e.pointerType === 'mouse' && !locked) void this.lock(canvas);
    };
    const stop = (e: PointerEvent) => {
      if (drag?.id !== e.pointerId) return;
      const tap = drag.moved < 8 && (drag.locked || (e.pointerType === 'mouse' && this.lockFailed));
      drag = null;
      this.looking = false;
      if (tap && e.type === 'pointerup') options.act();
    };
    const swipe = (e: PointerEvent) => {
      if (!drag || drag.id !== e.pointerId || !options.canLook()) return;
      const [dx, dy] = [e.clientX - drag.x, e.clientY - drag.y];
      const ms = Math.max(4, e.timeStamp - drag.time);
      Object.assign(drag, { x: e.clientX, y: e.clientY, time: e.timeStamp, moved: drag.moved + Math.hypot(dx, dy) });
      // ゆっくりなぞると細かく、すばやくなぞると大きく動く
      const fast = 1 + (PLAYER.touchFast - 1) * clamp((Math.hypot(dx, dy) / ms - 0.25) / 1.1, 0, 1);
      const k = PLAYER.touchSpeed * fast * (this.reversed ? 1 : -1);
      this.rest.yaw += dx * k;
      this.rest.pitch += dy * k * PLAYER.touchPitch;
      this.goal = null;
    };
    canvas.addEventListener('pointerdown', start);
    canvas.addEventListener('pointerup', stop);
    canvas.addEventListener('pointercancel', stop);
    canvas.addEventListener('pointermove', (e) => {
      if (e.pointerType !== 'mouse') return swipe(e);
      const locked = document.pointerLockElement === canvas;
      if (!options.canLook() || (!locked && drag?.id !== e.pointerId)) return;
      const [dx, dy] = [e.movementX, e.movementY];
      // ブラウザがたまに出す、とんでもなく大きい値を捨てる（視界が飛んで酔うのを防ぐ）
      if (Math.hypot(dx, dy) > PLAYER.mouseJumpLimit) return;
      if (drag) drag.moved += Math.hypot(dx, dy);
      // 固定中は視線が動くほうへ、ドラッグ中は景色をつかんで動かす
      const speed = PLAYER.mouseSpeed * (locked ? -1 : 1);
      this.turn(dx * speed, dy * speed);
    });
    // 右下のボタンの上からなぞっても、見回せる。なぞったときは、押したことにしない
    let slid = false;
    button.addEventListener('pointerdown', (e) => {
      slid = false;
      if (e.pointerType !== 'mouse') start(e);
    });
    button.addEventListener('pointermove', (e) => {
      swipe(e);
      if (drag?.id === e.pointerId && drag.moved > 14) slid = true;
    });
    button.addEventListener('pointerup', stop);
    button.addEventListener('pointercancel', stop);
    button.addEventListener('click', (e) => slid && e.stopImmediatePropagation(), true);
    document.addEventListener('visibilitychange', () => {
      drag = null;
      this.looking = false;
    });
  }

  /** 左の丸。左下のどこをさわっても、そこが丸の中心になる */
  private watchStick() {
    const { zone, stick } = this.ui;
    const knob = stick.querySelector<HTMLElement>('#knob')!;
    const reach = 52; // いっぱいまでたおす長さ（ピクセル）
    let finger: number | null = null;
    let mid = { x: 0, y: 0 };
    const push = (e: PointerEvent) => {
      const x = (e.clientX - mid.x) / reach;
      const y = (e.clientY - mid.y) / reach;
      const len = Math.max(1, Math.hypot(x, y));
      this.stick = { x: x / len, y: y / len };
      knob.style.transform = `translate(${this.stick.x * 40}px, ${this.stick.y * 40}px)`;
    };
    const release = () => {
      finger = null;
      this.stick = { x: 0, y: 0 };
      knob.style.transform = stick.style.transform = '';
      stick.classList.remove('on');
    };
    zone.addEventListener('pointerdown', (e) => {
      if (finger !== null) return;
      finger = e.pointerId;
      zone.setPointerCapture(e.pointerId);
      stick.style.transform = '';
      const r = stick.getBoundingClientRect();
      const home = { x: r.left + r.width / 2, y: r.top + r.height / 2 };
      // 丸の上をさわったら、そのまま。はなれた所なら、丸のほうが指の下へ来る
      const far = Math.hypot(e.clientX - home.x, e.clientY - home.y) > r.width / 2;
      mid = far ? { x: Math.max(e.clientX, r.width / 2 + 6), y: Math.min(e.clientY, innerHeight - r.height / 2 - 6) } : home;
      stick.style.transform = `translate(${mid.x - home.x}px, ${mid.y - home.y}px)`;
      stick.classList.add('on');
      push(e);
    });
    zone.addEventListener('pointermove', (e) => e.pointerId === finger && push(e));
    for (const name of ['pointerup', 'pointercancel'] as const) zone.addEventListener(name, (e) => e.pointerId === finger && release());
    // 電話などで画面が切りかわったら、歩くのをやめる
    document.addEventListener('visibilitychange', release);
  }

  private async lock(canvas: HTMLCanvasElement) {
    try {
      await canvas.requestPointerLock();
    } catch {
      this.lockFailed = true; // 使えない場所では、ドラッグで見回す
    }
  }

  private turn(yaw: number, pitch: number) {
    this.look.yaw += yaw;
    this.look.pitch = clamp(this.look.pitch + pitch, -PLAYER.maxPitch, PLAYER.maxPitch);
    if (yaw || pitch) {
      this.looked = true;
      this.quiet = 0;
      this.goal = null;
    }
  }

  /** その向きへ、なめらかに視界を回す */
  face(yaw: number) {
    this.goal = yaw;
  }
  /** 自動で動いているものを、全部止める */
  calm() {
    this.goal = this.guide = null;
    this.rest = { yaw: 0, pitch: 0 };
    this.spin = 0;
  }

  private axis(minus: string, plus: string) {
    return (this.keys.has(plus) ? 1 : 0) - (this.keys.has(minus) ? 1 : 0);
  }

  update(dt: number) {
    if (!this.options.canLook()) return this.calm();
    const { look } = this;
    this.quiet += dt;
    // 矢印キー
    const k = PLAYER.keyTurnSpeed * dt;
    const [x, y] = [this.axis('ArrowLeft', 'ArrowRight'), this.axis('ArrowDown', 'ArrowUp')];
    if (x || y) this.turn(-x * k, y * k * 0.7);
    // 指：ガタガタしないように、少しずつ視界に入れる
    const part = 1 - Math.exp(-dt * PLAYER.touchSmooth);
    if (Math.abs(this.rest.yaw) + Math.abs(this.rest.pitch) > 1e-5) {
      this.turn(this.rest.yaw * part, this.rest.pitch * part);
      this.rest.yaw *= 1 - part;
      this.rest.pitch *= 1 - part;
    }
    // スティックを左右へ：向きを変える。少しのずれでは、曲がらない
    const { stickDead, stickTurn, level } = PLAYER;
    const sx = this.stick.x;
    const bent = this.options.canWalk() ? Math.sign(sx) * Math.max(0, (Math.abs(sx) - stickDead) / (1 - stickDead)) : 0;
    this.spin += (-bent * stickTurn - this.spin) * Math.min(1, dt * 10);
    if (Math.abs(this.spin) > 0.01) this.turn(this.spin * dt, 0);

    const step = (to: number, speed: number) => {
      const d = turnOf(look.yaw, to);
      look.yaw += clamp(d * 5, -speed, speed) * dt;
      return Math.abs(d) < 0.02;
    };
    if (this.goal !== null) {
      look.pitch += (level - look.pitch) * Math.min(1, dt * 4);
      if (step(this.goal, PLAYER.faceTurn)) this.goal = null;
      return;
    }
    // スティックで前へ進んでいる間は、道に合わせて、ゆっくり向きと高さをもどす。自分で見回しているときは、じゃましない
    if (this.stick.y > -0.5 || this.looking || this.quiet < 0.9 || !this.options.canWalk()) return;
    look.pitch += (level - look.pitch) * Math.min(1, dt * 1.6);
    if (this.guide !== null) step(this.guide, PLAYER.guideTurn);
  }

  /** 進みたい方向（上から見た x, z。長さは1まで） */
  move(): { x: number; z: number } {
    const { y } = this.stick;
    const f = this.axis('KeyS', 'KeyW') - Math.sign(y) * Math.min(1, Math.max(0, Math.abs(y) - 0.15) * 1.5);
    const r = this.axis('KeyA', 'KeyD');
    const len = Math.max(1, Math.hypot(f, r));
    const sin = Math.sin(this.look.yaw);
    const cos = Math.cos(this.look.yaw);
    return { x: (-sin * f + cos * r) / len, z: (-cos * f - sin * r) / len };
  }
}
