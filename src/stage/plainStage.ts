// ふつうのバス（第1幕）：満員で、降りるまでに何度も「すみません」と言う。
import * as THREE from 'three';
import { DOORS, PLAIN } from '../config';
import { Plain } from '../sim/plain';
import { mySeat } from '../sim/plainLayout';
import { buildBus } from '../view/busView';
import { insideMeasures, topMeasures } from '../view/measureView';
import { mergeStatic } from '../view/parts';
import { buildPlainCrowd, buildPlainSeats } from '../view/plainView';
import { assemble, exitSide, placeNames, type Hint, type Shared, type Stage } from './stage';

const $ = (id: string) => document.getElementById(id)!;
const put = (el: HTMLElement, text: string) => el.textContent !== text && (el.textContent = text);

export function plainStage({ look, eye, touch, looked, change }: Shared) {
  const game = new Plain(look);
  const group = new THREE.Group();
  const crowd = buildPlainCrowd();
  crowd.driver.position.set(1.74, 0.02, 1.13);
  const bus = buildBus(true);
  const { body, roof } = assemble(bus, crowd.straps);
  const inside = insideMeasures(true);
  const above = topMeasures(true);
  group.add(body, mergeStatic(buildPlainSeats()), roof, bus.leaves, crowd.people, crowd.driver, crowd.me, inside, above);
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
  // ギザギザの形
  $('burst').setAttribute('d', `M${Array.from({ length: 28 }, (_, i) => {
    const a = (i / 28) * Math.PI * 2 + 0.1;
    const r = i % 2 ? 0.72 : 1 - (i % 3) * 0.06;
    return `${(Math.cos(a) * 150 * r).toFixed(0)} ${(Math.sin(a) * 108 * r).toFixed(0)}`;
  }).join('L')}Z`);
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
      el.dataset.angry = String(game.anger > 0.45 && r.say !== 'あ、ごめん…' && !r.say.startsWith('（'));
      // 画面の中におさめて、ほかのふき出しと重ならないようにする
      const [bw, bh] = [el.offsetWidth, el.offsetHeight];
      const x = Math.min(w - bw / 2 - 10, Math.max(bw / 2 + 10, ((at.x + 1) / 2) * w));
      let y = Math.min(h * 0.5, Math.max((x - bw / 2 < edge ? 112 : 14) + bh, ((1 - at.y) / 2) * h));
      for (const t of taken) if (Math.abs(t.x - x) < (t.w + bw) / 2 && Math.abs(t.y - y) < bh + 12) y = t.y + bh + 14;
      taken.push({ x, y, w: bw, h: bh });
      el.style.transform = `translate(${x.toFixed(0)}px, ${y.toFixed(0)}px) translate(-50%, -100%)`;
    });
    const t = game.punchTime - PLAIN.windUp;
    $('pow').hidden = topView || game.phase !== 'punch' || t < 0;
    $('pow').classList.toggle('late', t > 1);
    put($('speech'), topView || !game.speech || !$('pow').hidden ? '' : `「${game.speech}」`);
    $('result').hidden = topView || !game.outside;
    if (game.outside) {
      put($('res-time'), `${game.time.toFixed(1)} 秒`);
      put($('res-sorry'), `${game.sorry} 回`);
    }
  };

  const stage: Stage = {
    name: 'plain', group, roof, bus, inside, above, game,
    get canLook() {
      return game.phase !== 'rise';
    },
    get canWalk() {
      return game.phase === 'walk';
    },
    act: () => (game.outside ? change() : game.do()),
    setPeople(on) {
      game.peopleOn = on;
      crowd.people.visible = on;
    },
    frame(dt, topView) {
      const busy = crowd.update(game, eye.position, front.set(0, -0.055, -0.36).applyQuaternion(eye.quaternion).add(eye.position), dt);
      crowd.me.visible = game.phase === 'seated' || (game.phase === 'rise' && game.eye < 1.3);
      drawWords(topView);
      return busy;
    },
    lamp: () => '',
    info: (place) => (game.phase === 'seated' || !game.time ? '満員です（40人）' : place === 'outside' ? placeNames.outside : `立ってから ${game.time.toFixed(0)} 秒　「すみません」${game.sorry} 回`),
    hint(place): Hint {
      const say = (text: string) => ({ text, action: false });
      const key = touch.matches ? '' : 'E：';
      if (place === 'outside') return { text: `${key}回転バスに乗ってみる`, action: true };
      const a = game.action();
      if (a) return { text: key + { button: '降車ボタンを押す', rise: '立つ', sorry: '「すみません」' }[a], action: true };
      if (game.phase === 'seated') return say('ドアが開くまで、すわったまま待つ');
      if (game.phase !== 'walk') return say('');
      if (game.speech) return say('よけてくれるのを待つ');
      if (game.walked < 0.15) return say(touch.matches ? '左下のスティックで前へ歩く' : looked() ? 'W で前へ歩く' : 'W で前へ歩く。見回すのは矢印キー');
      return say(game.pos.z > DOORS.exit.zEnd + 0.1 ? '通路を前へ進む' : `${exitSide(game.pos, look.yaw)}の「降り口」から降りる`);
    },
  };
  return Object.assign(stage, { game, crowd });
}
