import { describe, expect, it } from 'vitest';
import { SOUND } from '../src/config';
import { Cues } from '../src/sim/cues';
import { Game } from '../src/sim/game';

const dt = 1 / 60;
const still = { x: 0, z: 0 };

/** 通路に立ったまま、done まで進める。放送と音を、始まった順に書きとめる */
function listen(g: Game, c: Cues, done: () => boolean, speaking = () => false, max = 200) {
  const said: { text: string; t: number; state: string }[] = [];
  const sounds: string[] = [];
  let shown = 0;
  for (let t = 0; !done(); t += dt) {
    if (t > max) throw new Error(`終わらない：${g.drive.state}`);
    g.update(dt, still);
    c.update(dt, g, speaking());
    if (c.started) said.push({ text: c.started.text, t, state: g.drive.state });
    sounds.push(...c.sounds);
    shown = Math.max(shown, c.now?.text.length ?? 0);
  }
  return { said, sounds, shown };
}

describe('音と放送', () => {
  it('ドア → 発車 → 次は → まもなく → ドア、の順に放送する', () => {
    const g = new Game();
    const { said, sounds } = listen(g, new Cues(), () => g.drive.exitOpen);
    expect(said.map((s) => s.text)).toEqual(['ドアが閉まります', '発車します', '次は、さくら公園前', 'まもなく、さくら公園前', 'ドアが開きます']);
    expect(sounds).toEqual(['doorClose', 'chime', 'chime', 'stop', 'doorOpen']);
  });
  it('放送は重ならず、文字を読む時間がある', () => {
    const g = new Game();
    const { said } = listen(g, new Cues(), () => g.drive.exitOpen);
    said.slice(1).forEach((s, i) => expect(s.t - said[i].t).toBeGreaterThan(SOUND.captionBase + said[i].text.length * SOUND.captionPerLetter - 0.1));
    // ドアが動いている間に「ドアが…」、走っている間に停留所の名前が出る
    expect(said.map((s) => s.state)).toEqual(['closing', expect.stringMatching(/ready|moving/), 'moving', 'moving', 'opening']);
  });
  it('2つ目の停留所では、名前が変わる', () => {
    const g = new Game();
    const c = new Cues();
    listen(g, c, () => g.drive.stop === 1 && g.drive.state === 'moving');
    const { said } = listen(g, c, () => g.drive.stop === 2);
    expect(said.map((s) => s.text).filter((s) => s.includes('、'))).toEqual(['次は、ひだまり病院前', 'まもなく、ひだまり病院前']);
  });
  it('降車ボタンは、1回だけ「ピンポン」と鳴り、「次、止まります」と出る', () => {
    const g = new Game();
    const c = new Cues();
    listen(g, c, () => g.drive.passed > 100);
    g.pressed = true;
    // ボタンだけを見る（席には、すわっていない）
    const { said, sounds } = listen(g, c, () => g.drive.passed > 200);
    expect(sounds.filter((s) => s === 'press')).toEqual(['press']);
    expect(said.map((s) => s.text)).toEqual(['次、止まります']);
  });
  it('声が長いときは待つが、止まったままにはならない', () => {
    const g = new Game();
    const { said } = listen(g, new Cues(), () => g.drive.exitOpen, () => true);
    said.slice(1).forEach((s, i) => expect(s.t - said[i].t).toBeGreaterThan(SOUND.captionMax - 0.1));
    expect(said.at(-1)!.text).toBe('ドアが開きます');
  });
  it('外で見送るときは、走り去るバスの放送が出ない', () => {
    const g = new Game();
    const c = new Cues();
    listen(g, c, () => g.drive.exitOpen);
    g.pos = { x: -1.5, z: 6.5 };
    listen(g, c, () => g.drive.state === 'moving');
    const { said, shown } = listen(g, c, () => g.busGone);
    expect([said.length, shown]).toEqual([0, 0]);
  });
  it('輪が回るときだけ、回る音が出る', () => {
    const g = new Game();
    const c = new Cues();
    for (let i = 0; i < 60; i++) {
      g.update(dt, still);
      c.update(dt, g);
    }
    expect(c.turning).toEqual([0, 0]);
    g.rings[1].move = { from: g.rings[1].offset, distance: 2, t: 0 };
    for (let i = 0; i < 60 * 4; i++) {
      g.update(dt, still);
      c.update(dt, g);
    }
    expect(c.turning[0]).toBe(0);
    expect(c.turning[1]).toBeCloseTo(1, 1);
  });
});
