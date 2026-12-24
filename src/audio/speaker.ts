// 音の出口。ブラウザのきまりで、画面をさわるかキーを押すまでは鳴らせない。
import { SOUND } from '../config';
import type { Cues } from '../sim/cues';
import { Synth, type Heard } from './synth';

export class Speaker {
  on = true;
  synth: Synth | null = null;
  ctx: AudioContext | null = null;
  private voiceReady = false;
  private saying: SpeechSynthesisUtterance | null = null;
  private timer = 0;

  constructor() {
    const wake = () => this.wake();
    for (const e of ['pointerup', 'touchend', 'click', 'keydown']) addEventListener(e, wake, { capture: true, passive: true });
    // ほかのアプリやタブへ移ったら、音を止める
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        this.hush();
        void this.ctx?.suspend();
      } else if (this.on) void this.ctx?.resume().catch(() => {});
    });
  }

  private wake() {
    if (!this.on || document.hidden) return;
    try {
      if (!this.ctx) {
        this.ctx = new AudioContext();
        this.synth = new Synth(this.ctx);
      }
      if (this.ctx.state !== 'running') void this.ctx.resume().catch(() => {});
    } catch {
      this.ctx = this.synth = null; // 音が出せない端末でも、字幕だけで遊べる
    }
    if (!this.voiceReady && 'speechSynthesis' in window) {
      this.voiceReady = true;
      // iPhoneでは、さわったときに1回使っておかないと、あとで声が出ない
      const first = new SpeechSynthesisUtterance(' ');
      first.volume = 0;
      speechSynthesis.speak(first);
    }
  }

  setOn(on: boolean) {
    if (on === this.on) return; // 始めのうちは、まださわっていないので何もしない
    this.on = on;
    if (on) this.wake();
    else {
      this.hush();
      void this.ctx?.suspend();
    }
  }

  get speaking() {
    return this.saying !== null;
  }

  /** 端末の中にある日本語の声。文字を外へ送る声は使わない */
  private voice(): SpeechSynthesisVoice | undefined {
    return speechSynthesis.getVoices().find((v) => /^ja/i.test(v.lang) && v.localService);
  }

  private say(text: string, wait: number) {
    this.hush();
    if (!this.voiceReady || !this.voice()) return;
    const u = new SpeechSynthesisUtterance(text);
    u.lang = 'ja-JP';
    u.voice = this.voice()!;
    u.rate = SOUND.voiceSpeed;
    u.volume = SOUND.voice;
    u.onend = u.onerror = () => {
      if (this.saying === u) this.saying = null;
    };
    this.saying = u;
    this.timer = window.setTimeout(() => speechSynthesis.speak(u), wait * 1000);
  }

  /** 声を止める */
  hush() {
    clearTimeout(this.timer);
    if (this.saying) speechSynthesis.cancel();
    this.saying = null;
  }

  update(cues: Cues, heard: Omit<Heard, 'talking'>) {
    if (!cues.now) this.hush();
    if (!this.on || !this.synth || this.ctx?.state !== 'running') return;
    this.synth.hear({ ...heard, talking: this.speaking });
    for (const c of cues.sounds) this.synth.play(c);
    if (cues.started) this.say(cues.started.text, cues.started.chime ? SOUND.chimeTime : 0.1);
  }
}
