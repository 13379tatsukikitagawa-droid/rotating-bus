// キーボード、マウス、指の操作。
// マウスは「固定」が使えないとき、ドラッグで見回す。
import { PLAYER } from './config';

export interface Look {
  yaw: number;
  pitch: number;
}

export class Input {
  looked = false;
  private keys = new Set<string>();
  private stick = { x: 0, y: 0 };
  private lockFailed = false;

  constructor(
    canvas: HTMLCanvasElement,
    stick: HTMLElement,
    private look: Look,
    private options: { commands: Record<string, () => void>; canLook: () => boolean; act: () => void },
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

    // 押したまま動かす＝見回す、短く押す＝「今できること」をする
    let drag: { id: number; moved: number; locked: boolean } | null = null;
    canvas.addEventListener('pointerdown', (e) => {
      if (!options.canLook() || drag) return;
      const locked = document.pointerLockElement === canvas;
      drag = { id: e.pointerId, moved: 0, locked };
      canvas.setPointerCapture(e.pointerId);
      if (e.pointerType === 'mouse' && !locked) void this.lock(canvas);
    });
    const stop = (e: PointerEvent) => {
      if (drag?.id !== e.pointerId) return;
      const tap = drag.moved < 8 && (drag.locked || (e.pointerType === 'mouse' && this.lockFailed));
      drag = null;
      if (tap && e.type === 'pointerup') options.act();
    };
    canvas.addEventListener('pointerup', stop);
    canvas.addEventListener('pointercancel', stop);
    let last = { x: 0, y: 0 };
    canvas.addEventListener('pointermove', (e) => {
      const locked = document.pointerLockElement === canvas;
      // 指のときは、movementX がない機種があるので、自分で差を計算する
      const touch = e.pointerType === 'touch';
      const dx = touch ? e.clientX - last.x : e.movementX;
      const dy = touch ? e.clientY - last.y : e.movementY;
      last = { x: e.clientX, y: e.clientY };
      if (!options.canLook() || (!locked && drag?.id !== e.pointerId)) return;
      // ブラウザがたまに出す、とんでもなく大きい値を捨てる（視界が飛んで酔うのを防ぐ）
      if (Math.hypot(dx, dy) > PLAYER.mouseJumpLimit) return;
      if (drag) drag.moved += Math.hypot(dx, dy);
      // 固定中は視線が動くほうへ、ドラッグ中は景色をつかんで動かす
      const speed = PLAYER.mouseSpeed * (locked ? -1 : touch ? 2 : 1);
      this.turn(dx * speed, dy * speed);
    });
    canvas.addEventListener('pointerdown', (e) => (last = { x: e.clientX, y: e.clientY }), true);

    // 左下のスティック
    const knob = stick.firstElementChild as HTMLElement;
    let finger: number | null = null;
    const push = (e: PointerEvent) => {
      const r = stick.getBoundingClientRect();
      const x = (e.clientX - r.left - r.width / 2) / (r.width / 2);
      const y = (e.clientY - r.top - r.height / 2) / (r.height / 2);
      const len = Math.max(1, Math.hypot(x, y));
      this.stick = { x: x / len, y: y / len };
      knob.style.transform = `translate(${this.stick.x * 40}px, ${this.stick.y * 40}px)`;
    };
    stick.addEventListener('pointerdown', (e) => {
      if (finger !== null) return;
      finger = e.pointerId;
      stick.setPointerCapture(e.pointerId);
      push(e);
    });
    stick.addEventListener('pointermove', (e) => e.pointerId === finger && push(e));
    const release = (e: PointerEvent) => {
      if (e.pointerId !== finger) return;
      finger = null;
      this.stick = { x: 0, y: 0 };
      knob.style.transform = '';
    };
    stick.addEventListener('pointerup', release);
    stick.addEventListener('pointercancel', release);
    // 電話などで画面が切りかわったら、歩くのをやめる
    document.addEventListener('visibilitychange', () => {
      finger = null;
      drag = null;
      this.stick = { x: 0, y: 0 };
      knob.style.transform = '';
    });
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
    this.look.pitch = Math.min(PLAYER.maxPitch, Math.max(-PLAYER.maxPitch, this.look.pitch + pitch));
    if (yaw || pitch) this.looked = true;
  }

  private axis(minus: string, plus: string) {
    return (this.keys.has(plus) ? 1 : 0) - (this.keys.has(minus) ? 1 : 0);
  }

  /** 矢印キーで見回す */
  update(dt: number) {
    if (!this.options.canLook()) return;
    const k = PLAYER.keyTurnSpeed * dt;
    this.turn(-this.axis('ArrowLeft', 'ArrowRight') * k, this.axis('ArrowDown', 'ArrowUp') * k * 0.7);
  }

  /** 進みたい方向（上から見た x, z。長さは1まで） */
  move(): { x: number; z: number } {
    const f = this.axis('KeyS', 'KeyW') - this.stick.y;
    const r = this.axis('KeyA', 'KeyD') + this.stick.x;
    const len = Math.max(1, Math.hypot(f, r));
    const sin = Math.sin(this.look.yaw);
    const cos = Math.cos(this.look.yaw);
    return { x: (-sin * f + cos * r) / len, z: (-cos * f - sin * r) / len };
  }
}
