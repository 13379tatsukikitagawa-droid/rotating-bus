// 回転バス：席が回って、降りる人を通路の前まで運ぶ。
import * as THREE from 'three';
import { AISLE, LUGGAGE, PLAYER } from '../config';
import { crowdObstacles } from '../sim/crowd';
import { Game, type Action } from '../sim/game';
import { obstaclesDoorsShut } from '../sim/layout';
import { People } from '../sim/people';
import { isAtAisle, seatPlace } from '../sim/seats';
import { distanceTo, freeWidth } from '../sim/walk';
import { buildBus } from '../view/busView';
import { buildCrowd } from '../view/crowdView';
import { fitText, sign } from '../view/materials';
import { insideMeasures, topMeasures } from '../view/measureView';
import { buildRings } from '../view/ringsView';
import { assemble, exitSide, placeNames, type Hint, type Shared, type Stage } from './stage';

const actionNames: Record<Action, string> = {
  putBag: '荷物を真ん中に置く',
  sit: '席にすわる',
  button: '降車ボタンを押す',
  rise: '立つ',
  takeBag: '荷物を取る',
};

export function ringStage({ look, eye, touch, looked }: Shared) {
  const group = new THREE.Group();
  const people = new People();
  const game = new Game(people, look);
  const rings = buildRings(new Set(people.list.filter((p) => p.off && p.slot !== null).map((p) => p.slot!)));
  const crowd = buildCrowd(people, rings);
  crowd.driver.position.set(1.74, 0.02, 1.13);
  const bus = buildBus();
  const { body, roof } = assemble(bus, crowd.straps);
  crowd.people.add(rings.bags); // 荷物は、乗客といっしょに出したり消したりする
  const inside = insideMeasures();
  const above = topMeasures();
  group.add(body, roof, bus.leaves, rings.base, rings.moving, rings.myBag, crowd.people, crowd.driver, crowd.me, inside, above);
  let showPeople = true;

  // 空いている席の前の、床の案内
  const floorSigns = game.emptySeats().map(({ ring, seat }) => {
    const m = sign(0.5, 0.5, (c, w, h) => {
      c.fillStyle = '#fff';
      c.beginPath();
      c.roundRect(0, 0, w, h, w * 0.12);
      c.fill();
      c.fillStyle = c.strokeStyle = '#1d5fc4';
      fitText(c, 'すわれます', w / 2, h * 0.8, h * 0.17, w * 0.86);
      // 席のほうを指す矢印
      c.lineWidth = w * 0.09;
      c.lineCap = c.lineJoin = 'round';
      c.beginPath();
      c.moveTo(w * 0.5, h * 0.6);
      c.lineTo(w * 0.5, h * 0.17);
      c.moveTo(w * 0.3, h * 0.36);
      c.lineTo(w * 0.5, h * 0.17);
      c.lineTo(w * 0.7, h * 0.36);
      c.stroke();
    }, true);
    m.rotation.set(-Math.PI / 2, 0, -Math.PI / 2); // 矢印が席（右）を向く
    m.position.set(AISLE.xEnd / 2, 0.008, seatPlace(ring, seat, 0).z);
    group.add(m);
    return { m, ring, seat };
  });

  /** 立っている人を、ぶつかる物として見る */
  const standing = () =>
    crowdObstacles(people.list.filter((p) => p.state !== 'sit' && p.state !== 'gone').map((p) => ({ ...p, seated: false })));

  // ---------- 自分の荷物 ----------
  const handAt = new THREE.Vector3();
  function placeMyBag(topView: boolean) {
    const bag = rings.myBag;
    // 手に持つ場所：画面の右下
    handAt.set(0.3, -0.62, -0.62).applyQuaternion(eye.quaternion).add(eye.position);
    const b = game.bag;
    const k = game.bagMove;
    if (!b || k <= 0) {
      bag.position.copy(handAt);
      bag.rotation.set(0, eye.rotation.y + 0.35, 0);
    } else {
      // 手から荷物おき場へ。背もたれをこえるように、山なりに動かす
      const lift = Math.sin(Math.PI * k) * 0.32;
      bag.position.set(
        THREE.MathUtils.lerp(handAt.x, b.x, k),
        THREE.MathUtils.lerp(handAt.y, LUGGAGE.floorY, k) + lift,
        THREE.MathUtils.lerp(handAt.z, b.z, k),
      );
      const start = eye.rotation.y + 0.35;
      bag.rotation.set(0, start * (1 - k), 0);
    }
    bag.visible = !(topView && !b);
  }

  const shownOffset = [NaN, NaN];
  let bagWas = -1;

  const stage: Stage = {
    name: 'ring', group, roof, bus, inside, above, game,
    get canLook() {
      return game.phase === 'walk' || game.phase === 'seated';
    },
    get canWalk() {
      return game.phase === 'walk';
    },
    act: () => game.do(),
    setPeople(on) {
      showPeople = on;
      crowd.people.visible = on;
      game.people = on ? people : null;
      // 人が立つ場所にいるときに人を出したら、通路へ動かす
      if (on && game.phase === 'walk' && standing().some((o) => distanceTo(game.pos, o) < PLAYER.radius - 0.01)) game.pos = { x: 0.21, z: game.pos.z };
    },
    frame(dt, topView) {
      let shadow = false;
      // 輪が動いたぶんだけ、席と人を動かす
      game.rings.forEach((r, ring) => {
        rings.setLamp(ring, game.ringLamp(ring));
        if (shownOffset[ring] === r.offset) return;
        shownOffset[ring] = r.offset;
        rings.setOffset(ring, r.offset);
        shadow = true;
      });
      if (showPeople && crowd.update(people, game.rings.map((r) => r.offset), dt)) shadow = true;
      placeMyBag(topView);
      if (bagWas !== game.bagMove) {
        bagWas = game.bagMove;
        shadow = true;
      }
      const mine = game.seat && seatPlace(game.seat.ring, game.seat.seat, game.rings[game.seat.ring].offset);
      crowd.me.visible = !!mine && (game.phase === 'seated' || ((game.phase === 'sit' || game.phase === 'rise') && game.eye < 1.3));
      if (mine) {
        // 目の位置より少し後ろに置く（見下ろしたとき、ひざと手が見えるように）
        crowd.me.position.set(mine.x - Math.sin(mine.yaw) * 0.08, 0.02, mine.z - Math.cos(mine.yaw) * 0.08);
        crowd.me.rotation.y = mine.yaw;
      }
      const open = game.emptySeats();
      for (const s of floorSigns) {
        const r = game.rings[s.ring];
        const free = open.find((o) => o.ring === s.ring);
        if (free) s.seat = free.seat;
        s.m.visible = game.phase === 'walk' && !game.rode && !!free && !r.move && isAtAisle(s.ring, s.seat, r.offset) && (!game.bag || game.bag.ring === s.ring);
        s.m.position.z = seatPlace(s.ring, s.seat, r.offset).z;
      }
      return shadow;
    },
    lamp: () => (game.phase === 'seated' ? game.lamp(game.seat!.ring) : ''),
    info(place) {
      if (game.phase !== 'walk' || game.pos.x < 0) return placeNames[place];
      const wide = freeWidth(game.pos, showPeople ? [...obstaclesDoorsShut, ...standing()] : obstaclesDoorsShut);
      return `${placeNames[place]}　左右の広さ ${wide.toFixed(2)} m`;
    },
    hint(place): Hint {
      const say = (text: string) => ({ text, action: false });
      const a = game.action();
      if (a) return { text: `${touch.matches ? '' : 'E：'}${actionNames[a]}`, action: true };
      if (game.phase === 'seated') {
        if (!game.pressed) return say('発車を待っています');
        const l = game.lamp(game.seat!.ring);
        if (l === 'wait') return say(game.drive.state === 'moving' ? '着くまで、すわったまま待つ' : 'ドアが開くまで、すわったまま待つ');
        return say(l === 'stand' ? '前の人が通るのを待つ' : '席が通路へ向かっています');
      }
      if (game.phase !== 'walk') return say('');
      if (people.makeWay && showPeople) return say('通る人に、道をあける');
      if (game.atDoor && !game.outside && !game.rode) return say('ドアから、少しはなれる');
      if (place === 'outside') return say(game.rode && !game.busGone ? '降りられました' : '「最初から」で、もう一度乗れます');
      if (game.rode) return say(game.bag ? '席の荷物を取りにもどる' : `${exitSide(game.pos, look.yaw)}の「降り口」から降りる`);
      if (!looked() && game.walked < 0.3) return say(touch.matches ? '右をなぞって見回す' : 'マウスか矢印キーで見回す');
      if (game.walked < 0.3) return say(touch.matches ? '左下のスティックで歩く' : 'W・A・S・D で歩く');
      const signs = floorSigns.filter((s) => s.m.visible);
      if (!signs.length) return say('席が回ってくるのを待つ');
      // 見ている向きの後ろにしか席がないときは、そう伝える
      const ahead = (s: (typeof signs)[number]) => -Math.cos(game.look.yaw) * (s.m.position.z - game.pos.z);
      if (signs.every((s) => ahead(s) < -0.7)) return say('後ろを向いて、「すわれます」の席へ');
      return say('「すわれます」の席まで歩く');
    },
  };
  return Object.assign(stage, { game, people, crowd, rings });
}
