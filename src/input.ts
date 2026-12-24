// キーボードとマウス。マウスは「固定」が使えないとき、ドラッグで見回す。
import { PLAYER } from './config';

export class Input {
  yaw = 0;
  pitch = 0;
  looked = false;
  private keys = new Set<string>();
  private dragging = false;

  constructor(canvas: HTMLCanvasElement, commands: Record<string, () => void>, private canLook: () => boolean) {
    addEventListener('keydown', (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.code.startsWith('Arrow')) e.preventDefault();
      if (!e.repeat) commands[e.code]?.();
      this.keys.add(e.code);
    });
    addEventListener('keyup', (e) => this.keys.delete(e.code));
    addEventListener('blur', () => this.keys.clear());

    canvas.addEventListener('pointerdown', (e) => {
      if (!this.canLook()) return;
      this.dragging = true;
      canvas.setPointerCapture(e.pointerId);
      if (e.pointerType === 'mouse') this.lock(canvas);
    });
    const stop = () => (this.dragging = false);
    canvas.addEventListener('pointerup', stop);
    canvas.addEventListener('pointercancel', stop);
    canvas.addEventListener('pointermove', (e) => {
      const locked = document.pointerLockElement === canvas;
      if (!this.canLook() || (!locked && !this.dragging)) return;
      // ブラウザがたまに出す、とんでもなく大きい値を捨てる（視界が飛んで酔うのを防ぐ）
      if (Math.hypot(e.movementX, e.movementY) > PLAYER.mouseJumpLimit) return;
      // 固定中は視線が動くほうへ、ドラッグ中は景色をつかんで動かす
      const dir = locked ? -1 : 1;
      this.turn(dir * e.movementX * PLAYER.mouseSpeed, dir * e.movementY * PLAYER.mouseSpeed);
    });
  }

  private async lock(canvas: HTMLCanvasElement) {
    try {
      await canvas.requestPointerLock();
    } catch {
      // 使えない場所では、ドラッグで見回す
    }
  }

  private turn(yaw: number, pitch: number) {
    this.yaw += yaw;
    this.pitch = Math.min(PLAYER.maxPitch, Math.max(-PLAYER.maxPitch, this.pitch + pitch));
    if (yaw || pitch) this.looked = true;
  }

  private axis(minus: string, plus: string) {
    return (this.keys.has(plus) ? 1 : 0) - (this.keys.has(minus) ? 1 : 0);
  }

  /** 矢印キーで見回す */
  update(dt: number) {
    if (!this.canLook()) return;
    const k = PLAYER.keyTurnSpeed * dt;
    this.turn(-this.axis('ArrowLeft', 'ArrowRight') * k, this.axis('ArrowDown', 'ArrowUp') * k * 0.7);
  }

  /** 進みたい方向（上から見た x, z。長さは1まで） */
  move(): { x: number; z: number } {
    const f = this.axis('KeyS', 'KeyW');
    const r = this.axis('KeyA', 'KeyD');
    const len = Math.hypot(f, r) || 1;
    const sin = Math.sin(this.yaw);
    const cos = Math.cos(this.yaw);
    return { x: (-sin * f + cos * r) / len, z: (-cos * f - sin * r) / len };
  }
}
