// ふつうのバス（第1幕）：満員で、降りるまでに何度も「すみません」と言う。
import * as THREE from 'three';
import { DOORS, MOB } from '../config';
import { Plain } from '../sim/plain';
import { mySeat } from '../sim/plainLayout';
import { buildBus } from '../view/busView';
import { buildCard } from '../view/cardView';
import { insideMeasures, topMeasures } from '../view/measureView';
import { mergeStatic } from '../view/parts';
import { buildPlainCrowd, buildPlainSeats } from '../view/plainView';
import { assemble, exitSide, offBy, placeNames, yawTo, type Hint, type Shared, type Stage } from './stage';

const $ = (id: string) => document.getElementById(id)!;
const put = (el: HTMLElement, text: string) => el.textContent !== text && (el.textContent = text);

/** たたかれたときの文字と、出る場所（画面の中の割合） */
const hitWords = ['ポカッ', 'ドカッ', 'ボコッ', 'バキッ', 'ベシッ', 'ドスッ', 'ボカッ', 'バシッ'];
const hitSpots = [[0.3, 0.3], [0.7, 0.42], [0.36, 0.55], [0.72, 0.24], [0.26, 0.44], [0.62, 0.58], [0.5, 0.26], [0.7, 0.5]];
/** ギザギザの形 */
const burst = (rx: number, ry: number) =>
  `M${Array.from({ length: 28 }, (_, i) => {
    const a = (i / 28) * Math.PI * 2 + 0.1;
    const r = i % 2 ? 0.72 : 1 - (i % 3) * 0.06;
    return `${(Math.cos(a) * rx * r).toFixed(0)} ${(Math.sin(a) * ry * r).toFixed(0)}`;
  }).join('L')}Z`;

export function plainStage({ look, eye, touch, looked, face, change }: Shared) {
  const game = new Plain(look);
  const group = new THREE.Group();
  const crowd = buildPlainCrowd();
  crowd.driver.position.set(1.74, 0.02, 1.13);
  const bus = buildBus(true);
  const { body, roof } = assemble(bus, crowd.straps);
  const inside = insideMeasures(true);
  const above = topMeasures(true);
  const card = buildCard(game.tap);
  group.add(card.group, body, mergeStatic(buildPlainSeats()), roof, bus.leaves, crowd.people, crowd.driver, crowd.me, inside, above);
  // 目の位置より少し後ろに置く（見下ろしたとき、ひざと手が見えるように）
  crowd.me.position.set(mySeat.x, 0.02, mySeat.z + 0.08);
  crowd.me.rotation.y = Math.PI;

  // ---------- ふき出しと「ポカッ」 ----------
  const bubbles = game.riders.map(() => {
    const el = document.createElement('p');
    el.hidden = true;
    $('bubbles').append(el);
    return el;
  });
  $('burst').setAttribute('d', burst(150, 108));
  // 「ポカッ」の文字は、4つを順番に使い回す
  const hits = Array.from({ length: 4 }, () => {
    const el = document.createElement('div');
    el.innerHTML = `<svg viewBox="-112 -84 224 168"><path d="${burst(106, 78)}"/><text y="13" text-anchor="middle"></text></svg>`;
    $('hits').append(el);
    return el;
  });
  const replay = (el: HTMLElement) => {
    el.classList.remove('go');
    void el.offsetWidth; // 動きを始めからやり直すため
    el.classList.add('go');
  };
  let hitShown = 0;
  let sorryShown = 0;
  let sorryAge = 9;
  /** 「すみません」が、自分のほうから前へ飛んでいく */
  const flySorry = () => {
    const el = document.createElement('p');
    el.textContent = game.speech;
    el.style.setProperty('--x', `${[-9, 8, -3, 12, 2][game.sorry % 5]}vw`);
    el.addEventListener('animationend', () => el.remove());
    $('sorries').append(el);
    setTimeout(() => el.remove(), 1600);
  };
  const at = new THREE.Vector3();
  const front = new THREE.Vector3();
  const drawWords = (topView: boolean) => {
    const [w, h] = [innerWidth, innerHeight];
    const edge = w < 700 ? w : $('info').offsetWidth + 24; // 左上の案内にかぶらないようにする
    const taken: { x: number; y: number; w: number; h: number }[] = [];
    game.riders.forEach((r, i) => {
      const el = bubbles[i];
      crowd.headTop(i, at).project(eye);
      const show = !!r.say && game.peopleOn && !topView && at.z < 1 && Math.abs(at.x) < 1.15;
      el.hidden = !show;
      if (!show) return;
      put(el, r.say);
      el.dataset.angry = String(game.anger > 0.45 && game.phase !== 'floor' && !/^[（…]/.test(r.say));
      // 画面の中におさめて、ほかのふき出しと重ならないようにする
      const [bw, bh] = [el.offsetWidth, el.offsetHeight];
      const x = Math.min(w - bw / 2 - 10, Math.max(bw / 2 + 10, ((at.x + 1) / 2) * w));
      let y = Math.min(h * 0.5, Math.max((x - bw / 2 < edge ? 112 : 14) + bh, ((1 - at.y) / 2) * h));
      for (const t of taken) if (Math.abs(t.x - x) < (t.w + bw) / 2 && Math.abs(t.y - y) < bh + 12) y = t.y + bh + 14;
      taken.push({ x, y, w: bw, h: bh });
      el.style.transform = `translate(${x.toFixed(0)}px, ${y.toFixed(0)}px) translate(-50%, -100%)`;
    });
    if (game.sorry < sorryShown) sorryShown = hitShown = 0; // 最初から
    if (game.sorry > sorryShown) {
      sorryShown = game.sorry;
      sorryAge = 0;
      if (!topView) flySorry();
    }
    // たたかれている間は、文字が次々に出る
    const t = game.mobTime;
    const fight = game.phase === 'mob' && t >= Plain.blowAt(0);
    $('pow').hidden = topView || !(fight || game.phase === 'thrown' || game.phase === 'floor');
    $('pow').dataset.part = game.phase;
    const n = game.phase === 'mob' && fight ? Math.min(MOB.blows - 1, 1 + Math.floor((t - Plain.blowAt(0)) / MOB.gap)) : 0;
    if (n > hitShown) {
      hitShown = n;
      const el = hits[n % hits.length];
      el.querySelector('text')!.textContent = `${hitWords[(n - 1) % hitWords.length]}！`;
      const [x, y] = hitSpots[(n - 1) % hitSpots.length];
      Object.assign(el.style, { left: `${x * 100}%`, top: `${y * 100}%` });
      replay(el);
    }
    if (!game.beaten) hits.forEach((el) => el.classList.remove('go'));
    put($('speech'), topView || !game.beaten || !game.speech ? '' : game.speech.startsWith('え') ? game.speech : `「${game.speech}」`);
    $('result').hidden = topView || !game.outside || game.phase !== 'walk';
    if (game.outside) {
      put($('res-time'), `${game.time.toFixed(1)} 秒`);
      put($('res-sorry'), `${game.sorry} 回`);
    }
  };

  const still = matchMedia('(prefers-reduced-motion: reduce)');
  const stage: Stage = {
    name: 'plain', group, roof, bus, inside, above, game,
    get canLook() {
      return game.phase === 'seated' || game.phase === 'walk';
    },
    get canWalk() {
      return game.phase === 'walk';
    },
    act() {
      if (game.phase === 'walk' && game.outside) change();
      else if (game.action()) game.do();
      else if (touch.matches) {
        const to = stage.guide();
        if (to) face(yawTo(game.pos, to));
      }
    },
    guide() {
      if (game.phase !== 'walk' || game.outside) return null;
      if (game.tap.paid) return { x: -1, z: (DOORS.exit.zStart + DOORS.exit.zEnd) / 2 };
      if (game.pos.z > 6.95) return { x: game.pos.x, z: game.pos.z - 2 };
      return game.atReader ? null : { x: 0.25, z: 6.6 };
    },
    jolt() {
      const out = { pitch: 0, yaw: 0, roll: 0 };
      if (still.matches) return out;
      // 人をかき分けるとき、肩がぶつかって少しかたむく
      if (sorryAge < 0.5) out.roll += Math.sin((sorryAge / 0.5) * Math.PI) * 0.028 * (game.sorry % 2 ? 1 : -1);
      if (game.phase !== 'mob' && game.phase !== 'thrown') return out;
      const t = game.mobTime + (game.phase === 'thrown' ? game.sinceFall : 0);
      for (let i = 0; i < MOB.blows; i++) {
        const d = t - Plain.blowAt(i);
        if (d < 0 || d > 0.5) continue;
        const k = MOB.jolt * Math.exp(-d * 9) * Math.cos(d * 16);
        out.roll += k * (i % 2 ? 1 : -1);
        out.yaw += k * 0.6 * Math.sin(i * 2.1);
        out.pitch += k * 0.5 * Math.cos(i * 1.7);
      }
      return out;
    },
    setPeople(on) {
      game.peopleOn = on;
      crowd.people.visible = on;
    },
    frame(dt, topView) {
      sorryAge += dt;
      const busy = crowd.update(game, eye.position, front.set(0, -0.055, -0.36).applyQuaternion(eye.quaternion).add(eye.position), dt);
      crowd.me.visible = game.phase === 'seated' || (game.phase === 'rise' && game.eye < 1.3);
      card.update(eye, !topView);
      drawWords(topView);
      return busy;
    },
    lamp: () => '',
    info: (place) => (game.phase === 'seated' || !game.time ? '満員です（40人）' : place === 'outside' ? placeNames.outside : `立ってから ${game.time.toFixed(0)} 秒　「すみません」${game.sorry} 回`),
    hint(place): Hint {
      const say = (text: string) => ({ text, action: false });
      const key = touch.matches ? '' : 'E：';
      if (place === 'outside') return game.phase === 'walk' ? { text: `${key}回転バスに乗ってみる`, action: true } : say('');
      const a = game.action();
      if (a) return { text: key + { button: '降車ボタンを押す', rise: '立つ', tap: 'ICカードをタッチする' }[a], action: true };
      if (game.phase === 'seated') return say('ドアが開くまで、すわったまま待つ');
      if (game.phase !== 'walk') return say('');
      if (game.walked < 0.15) return say(touch.matches ? '左の丸を上へたおして、前へ進む' : looked() ? 'W で前へ進む' : 'W で前へ進む。見回すのは矢印キー');
      if (game.pos.z > 6.95) return say('前へ進むと、人がどいてくれる');
      const to = stage.guide();
      if (touch.matches && to && offBy(game.pos, to, look.yaw) > 0.7) return { text: '「降り口」のほうを向く', action: true };
      return say(`${exitSide(game.pos, look.yaw)}の「降り口」へ進む`);
    },
  };
  return Object.assign(stage, { game, crowd });
}
