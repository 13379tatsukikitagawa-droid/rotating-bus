// 音をコードで作る。録音した音や、外の素材は使わない。
// 場所のある音（ドア、輪、エンジン）は、自分の位置と向きに合わせて、左右と大きさが変わる。
import { BUS, DOORS, DRIVE, RING, RINGS, SOUND } from '../config';
import { makeRandom } from '../sim/random';
import type { Cue } from '../sim/cues';

export interface Heard {
  x: number;
  y: number;
  z: number;
  yaw: number;
  /** バスの速さ（メートル／秒） */
  speed: number;
  /** 輪が回っている速さ（0〜1） */
  turning: number[];
  /** 放送中は、走る音を小さくする */
  talking: boolean;
  /** バスが遠くへ行ってしまった */
  gone: boolean;
}

export class Synth {
  readonly out: GainNode;
  private room: GainNode;
  private noise: AudioBuffer;
  private engine: GainNode;
  private pitch: OscillatorNode[] = [];
  private road: GainNode;
  private roadTone: BiquadFilterNode;
  private rings: GainNode[];
  private door: PannerNode;
  private speaker: GainNode;

  constructor(private ctx: BaseAudioContext) {
    // 急に大きい音が出ないように、最後におさえる
    const limit = ctx.createDynamicsCompressor();
    Object.entries({ threshold: -12, ratio: 12, attack: 0.004, release: 0.2, knee: 6 }).forEach(([k, v]) => {
      (limit[k as 'ratio'] as AudioParam).value = v;
    });
    this.out = ctx.createGain();
    this.out.gain.value = SOUND.volume;
    this.out.connect(limit).connect(ctx.destination);

    // 横からの音も、反対の耳に少しとどくようにする（イヤホンで、片方だけにならないように）
    this.room = ctx.createGain();
    this.room.channelCount = 2;
    this.room.channelCountMode = 'explicit';
    this.room.connect(this.out);
    const ears = ctx.createChannelSplitter(2);
    const swap = ctx.createChannelMerger(2);
    this.room.connect(ears);
    ears.connect(swap, 0, 1);
    ears.connect(swap, 1, 0);
    swap.connect(this.gain(SOUND.otherEar));

    // 「ザー」という音のもと
    const rand = makeRandom(5);
    this.noise = ctx.createBuffer(1, ctx.sampleRate * 3, ctx.sampleRate);
    const data = this.noise.getChannelData(0);
    const join = Math.floor(ctx.sampleRate * 0.05);
    const raw = Float32Array.from({ length: data.length + join }, () => rand() * 2 - 1);
    // くり返しのつなぎ目で「プツ」と鳴らないように、終わりの続きを、始まりへ少しずつまぜる
    for (let i = 0; i < data.length; i++) {
      const k = Math.min(1, i / join);
      data[i] = raw[i] * Math.sqrt(k) + (i < join ? raw[data.length + i] * Math.sqrt(1 - k) : 0);
    }

    // 走る音：エンジンの低い音と、タイヤの「ゴー」。うしろの床の下から聞こえる
    const rear = this.at(BUS.width / 2, 0, BUS.zEnd - 0.8);
    this.engine = this.gain(0, rear);
    const soft = this.filter('lowpass', 420, 0.5, this.engine);
    for (const [k, level] of [[1, 0.5], [2, 0.35], [3.01, 0.25], [5.02, 0.12]]) {
      const o = ctx.createOscillator();
      o.type = k === 1 ? 'sawtooth' : 'triangle';
      o.frequency.value = SOUND.enginePitch * k;
      o.connect(this.gain(level, soft));
      o.start();
      this.pitch.push(o);
    }
    this.road = this.gain(0, this.at(BUS.width / 2, 0, BUS.zEnd / 2));
    this.roadTone = this.filter('lowpass', 300, 0.4, this.road);
    this.loop(this.filter('highpass', 70, 0.5, this.roadTone));

    // 回る音：輪ごとに、静かな「スーッ」と、小さなモーターの音
    this.rings = RINGS.map((r) => {
      const g = this.gain(0, this.at(RING.centerX, 0.3, r.zStart + RING.length / 2));
      this.loop(this.filter('bandpass', 900, 0.9, this.gain(0.8, g)));
      for (const [f, v] of [[196, 0.16], [294, 0.1], [588, 0.03]]) {
        const o = ctx.createOscillator();
        o.frequency.value = f;
        o.connect(this.gain(v, g));
        o.start();
      }
      return g;
    });

    this.door = this.at(0, 1, (DOORS.board.zStart + DOORS.exit.zEnd) / 2);
    this.speaker = this.gain(1);
  }

  private gain(value: number, to: AudioNode = this.out): GainNode {
    const g = this.ctx.createGain();
    g.gain.value = value;
    g.connect(to);
    return g;
  }
  private filter(type: BiquadFilterType, freq: number, q: number, to: AudioNode): BiquadFilterNode {
    const f = this.ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    f.connect(to);
    return f;
  }
  /** 車内の決まった場所から聞こえる音の出口 */
  private at(x: number, y: number, z: number): PannerNode {
    const p = this.ctx.createPanner();
    p.panningModel = 'equalpower';
    p.distanceModel = 'inverse';
    p.refDistance = 2.5;
    p.rolloffFactor = 1.2;
    p.positionX.value = x;
    p.positionY.value = y;
    p.positionZ.value = z;
    p.connect(this.room);
    return p;
  }
  private loop(to: AudioNode) {
    const s = this.ctx.createBufferSource();
    s.buffer = this.noise;
    s.loop = true;
    s.connect(to);
    s.start();
  }

  /** 毎コマ、大きさと聞こえる向きを合わせる */
  hear(h: Heard) {
    const { listener: l, currentTime: t } = this.ctx;
    const f = { x: -Math.sin(h.yaw), z: -Math.cos(h.yaw) };
    if (l.positionX) {
      l.positionX.value = h.x;
      l.positionY.value = h.y;
      l.positionZ.value = h.z;
      l.forwardX.value = f.x;
      l.forwardY.value = 0;
      l.forwardZ.value = f.z;
    } else {
      // 古いブラウザの書き方
      l.setPosition(h.x, h.y, h.z);
      l.setOrientation(f.x, 0, f.z, 0, 1, 0);
    }
    const k = Math.min(1, h.speed / DRIVE.speed);
    const duck = h.gone ? 0 : h.talking ? SOUND.duck : 1;
    const to = (p: AudioParam, v: number, time = 0.12) => p.setTargetAtTime(v, t, time);
    to(this.engine.gain, (SOUND.idle + (SOUND.engine - SOUND.idle) * Math.sqrt(k)) * duck);
    this.pitch.forEach((o, i) => to(o.frequency, SOUND.enginePitch * [1, 2, 3.01, 5.02][i] * (1 + k * 0.9)));
    to(this.road.gain, SOUND.road * k * duck);
    to(this.roadTone.frequency, 220 + 480 * k);
    this.rings.forEach((g, i) => to(g.gain, h.gone ? 0 : SOUND.turn * (h.turning[i] ?? 0), 0.08));
  }

  private hits = 0;
  play(cue: Cue) {
    if (cue === 'press') {
      // 降車ボタン：「ピンポン」
      this.bell(988, 0, SOUND.press, 0.5);
      this.bell(784, 0.32, SOUND.press, 1);
    } else if (cue === 'chime') {
      // 放送の前の、やわらかい音
      this.bell(523, 0, SOUND.chime, 0.7);
      this.bell(659, 0.22, SOUND.chime, 0.9);
    } else if (cue === 'tut') this.hiss(0, 0.07, 3400, SOUND.tut);
    else if (cue === 'grumble') this.grumble();
    else if (cue === 'tap') {
      // ICカードの「ピッ」
      this.bell(2093, 0, SOUND.tap, 0.16);
      this.bell(2093, 0.11, SOUND.tap, 0.22);
    } else if (cue === 'sorry') {
      // 「すみません」と小声で言うような、やわらかい4つの音
      [392, 440, 415, 370].forEach((f, i) => this.slide(f, f * 0.94, i * 0.085, 0.11, SOUND.sorry));
    } else if (cue === 'hit') {
      // 「ボカッ」：低い音と、手が当たる短い音。毎回、少し高さを変える
      const k = 0.85 + (this.hits++ % 4) * 0.12;
      this.slide(430 * k, 95, 0, 0.16, SOUND.bonk);
      this.slide(1100 * k, 320, 0, 0.05, SOUND.bonk * 0.45);
    } else if (cue === 'thud') this.slide(170, 55, 0, 0.3, SOUND.bonk);
    else if (cue === 'bonk') {
      // まんがの「ポカッ」：木をたたくような音と、星が回る音
      this.slide(760, 210, 0, 0.2, SOUND.bonk);
      this.slide(1500, 420, 0, 0.09, SOUND.bonk * 0.5);
      [1319, 1568, 1976, 1568, 1976].forEach((f, i) => this.bell(f, 0.32 + i * 0.13, SOUND.bonk * 0.16, 0.25));
    } else if (cue === 'stop') this.hiss(0, 0.5, 1500, SOUND.door * 0.35);
    else {
      // ドア：空気の「プシュー」→ すべる音 → 「トン」
      const shut = cue === 'doorClose';
      const long = DRIVE.doorTime;
      this.hiss(0, 0.45, 2600, SOUND.door * 0.7);
      this.hiss(0.15, long - 0.2, 480, SOUND.door);
      this.thud(long - 0.05, shut ? SOUND.door : SOUND.door * 0.6);
    }
  }

  private envelope(start: number, attack: number, length: number, level: number, to: AudioNode): GainNode {
    const g = this.gain(0, to);
    const t = this.ctx.currentTime + start;
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(level, t + attack);
    g.gain.exponentialRampToValueAtTime(level * 0.001, t + length);
    return g;
  }
  private tone(freq: number, start: number, length: number, to: AudioNode): OscillatorNode {
    const o = this.ctx.createOscillator();
    o.frequency.value = freq;
    o.connect(to);
    o.start(this.ctx.currentTime + start);
    o.stop(this.ctx.currentTime + start + length);
    return o;
  }
  private bell(freq: number, start: number, level: number, length: number) {
    this.tone(freq, start, length, this.envelope(start, 0.006, length, level, this.speaker));
    this.tone(freq * 2, start, length * 0.6, this.envelope(start, 0.006, length * 0.6, level * 0.3, this.speaker));
  }
  private hiss(start: number, length: number, freq: number, level: number) {
    const s = this.ctx.createBufferSource();
    s.buffer = this.noise;
    const t = this.ctx.currentTime + start;
    const g = this.gain(0, this.door);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(level, t + Math.min(0.12, length * 0.2));
    g.gain.setValueAtTime(level, t + length * 0.6);
    g.gain.linearRampToValueAtTime(0, t + length);
    s.connect(this.filter('bandpass', freq, 0.7, g));
    s.start(t, 0.4);
    s.stop(t + length);
  }
  /** 高さがすべるように変わる音 */
  private slide(from: number, to: number, start: number, length: number, level: number) {
    const o = this.tone(from, start, length, this.envelope(start, 0.004, length, level, this.speaker));
    o.frequency.exponentialRampToValueAtTime(to, this.ctx.currentTime + start + length * 0.8);
  }
  /** 怒りがこみ上げる「ゴゴゴ」 */
  private grumble() {
    for (let i = 0; i < 9; i++) this.slide(118 + i * 7, 78 + i * 5, i * 0.12, 0.15, SOUND.bonk * (0.25 + i * 0.05));
  }
  private thud(start: number, level: number) {
    const o = this.tone(190, start, 0.25, this.envelope(start, 0.004, 0.25, level, this.door));
    o.frequency.exponentialRampToValueAtTime(70, this.ctx.currentTime + start + 0.2);
    this.hiss(start, 0.06, 900, level);
  }
}
