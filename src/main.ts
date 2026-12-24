import * as THREE from 'three';
import { AISLE, BUS, FOV, LIGHT, LUGGAGE, PLAYER } from './config';
import { Input } from './input';
import { crowdObstacles } from './sim/crowd';
import { Game, type Action, type Lamp } from './sim/game';
import { People } from './sim/people';
import { groundHeight, obstaclesDoorsShut, placeOf, type Place } from './sim/layout';
import { isAtAisle, seatPlace } from './sim/seats';
import { distanceTo, freeWidth } from './sim/walk';
import { buildBus } from './view/busView';
import { buildCrowd } from './view/crowdView';
import { S, fitText, makeReflections, sign } from './view/materials';
import { insideMeasures, topMeasures } from './view/measureView';
import { buildOutside, makeSky } from './view/outsideView';
import { mergeStatic } from './view/parts';
import { buildRings } from './view/ringsView';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const canvas = $<HTMLCanvasElement>('view');

// ---------- 絵の準備 ----------
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.toneMapping = THREE.NeutralToneMapping;
renderer.toneMappingExposure = LIGHT.exposure;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.shadowMap.autoUpdate = false; // 影は、物が動いたときだけ計算する（軽くするため）

const scene = new THREE.Scene();
scene.background = makeSky();
scene.fog = new THREE.Fog(0x6b5f74, 18, 75);
scene.environment = makeReflections(renderer);
scene.environmentIntensity = LIGHT.reflect;
scene.add(new THREE.HemisphereLight(0xfff8ee, 0xb3aca3, LIGHT.around));
// 天井の明かり。真上から少しななめに当てて、床に影を落とす。
const lamp = new THREE.DirectionalLight(0xfff1df, LIGHT.ceiling);
lamp.position.set(BUS.width / 2 - 0.9, 7, BUS.zEnd / 2 + 1);
lamp.target.position.set(BUS.width / 2, 0, BUS.zEnd / 2);
lamp.castShadow = true;
lamp.shadow.mapSize.set(2048, 2048);
Object.assign(lamp.shadow.camera, { left: -5.6, right: 5.6, top: 5.6, bottom: -5.6, near: 3, far: 9 });
lamp.shadow.bias = -0.0006;
lamp.shadow.normalBias = 0.012;
lamp.shadow.radius = 5;
scene.add(lamp, lamp.target);

const people = new People();
const rings = buildRings(new Set(people.list.filter((p) => p.off && p.slot !== null).map((p) => p.slot!)));
const crowd = buildCrowd(people, rings);
crowd.driver.position.set(1.74, 0.02, 1.13);
const bus = buildBus();
bus.roof.add(crowd.straps);
bus.group.remove(bus.roof);
const roof = mergeStatic(bus.roof);
crowd.people.add(rings.bags); // 荷物は、乗客といっしょに出したり消したりする
scene.add(mergeStatic(bus.group), roof, mergeStatic(buildOutside()), rings.base, rings.moving, rings.myBag, crowd.people, crowd.driver, crowd.me);
const inside = insideMeasures();
const above = topMeasures();
scene.add(inside, above);

// 空いている席の前の、床の案内
const game = new Game(people);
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
  scene.add(m);
  return { m, ring, seat };
});

// 自分の印（上から見るときだけ出す）。とがったほうが、見ている向き。
const me = new THREE.Group();
const body = new THREE.Mesh(
  new THREE.CylinderGeometry(PLAYER.radius, PLAYER.radius, 0.05, 32),
  new THREE.MeshBasicMaterial({ color: 0xffffff }),
);
const nose = new THREE.Mesh(new THREE.ConeGeometry(0.12, 0.24, 3), body.material);
nose.rotation.x = -Math.PI / 2;
nose.position.z = -0.28;
me.add(body, nose);
scene.add(me);

const eye = new THREE.PerspectiveCamera(FOV.landscape, 1, 0.03, 80);
eye.rotation.order = 'YXZ';
const top = new THREE.OrthographicCamera();

// ---------- 操作 ----------
let topView = false;
let showMeasure = false;
let showPeople = true;

const commands: Record<string, () => void> = {
  KeyT: () => setTop(!topView),
  KeyM: () => setMeasure(!showMeasure),
  KeyP: () => setPeople(!showPeople),
  KeyR: () => game.reset(),
  KeyE: act,
};
const input = new Input(canvas, $('stick'), game.look, { commands, canLook: () => !topView, act });

/** 立っている人を、ぶつかる物として見る */
const standing = () =>
  crowdObstacles(people.list.filter((p) => p.state !== 'sit' && p.state !== 'gone').map((p) => ({ ...p, seated: false })));

function act() {
  if (!topView) game.do();
}
function setTop(on: boolean) {
  topView = on;
  if (on) document.exitPointerLock?.();
  $('btn-top').setAttribute('aria-pressed', String(on));
}
function setMeasure(on: boolean) {
  showMeasure = on;
  $('btn-measure').setAttribute('aria-pressed', String(on));
}
function setPeople(on: boolean) {
  showPeople = on;
  crowd.people.visible = on;
  game.people = on ? people : null;
  $('btn-people').setAttribute('aria-pressed', String(on));
  renderer.shadowMap.needsUpdate = true;
  // 人が立つ場所にいるときに人を出したら、通路へ動かす
  if (on && game.phase === 'walk' && standing().some((o) => distanceTo(game.pos, o) < PLAYER.radius - 0.01))
    game.pos = { x: 0.21, z: game.pos.z };
}
for (const [id, code] of [['btn-top', 'KeyT'], ['btn-measure', 'KeyM'], ['btn-people', 'KeyP'], ['btn-reset', 'KeyR'], ['hint', 'KeyE']]) {
  $(id).addEventListener('click', (e) => {
    commands[code]();
    (e.currentTarget as HTMLElement).blur(); // 続けてキーボードで歩けるように
  });
}
setTop(false);
setMeasure(false);
setPeople(true);

function resize() {
  const w = innerWidth;
  const h = innerHeight;
  renderer.setSize(w, h, false);
  eye.aspect = w / h;
  eye.fov = w > h ? FOV.landscape : FOV.portrait;
  eye.updateProjectionMatrix();

  // 上から：横長の画面ではバスを横向き（左が前）、縦長では縦向き（上が前）
  const wide = w > h;
  const needLong = BUS.outerLength + 1.4;
  const needShort = 5.8; // 歩道のはしから、全長の線まで
  const span = wide ? { w: needLong, h: needShort } : { w: needShort, h: needLong };
  const above = 84; // 上の文字のぶんを空ける（ピクセル）
  const below = 150; // 下の文字とボタンのぶん
  const scale = Math.max(span.w / w, span.h / Math.max(120, h - above - below));
  const mid = above + (h - above - below) / 2;
  top.left = (-w * scale) / 2;
  top.right = (w * scale) / 2;
  top.top = mid * scale;
  top.bottom = -(h - mid) * scale;
  top.near = 0.1;
  top.far = 40;
  top.up.set(wide ? 1 : 0, 0, wide ? 0 : -1);
  const c = new THREE.Vector3(0.7, 0, BUS.zEnd / 2);
  top.position.set(c.x, 20, c.z);
  top.lookAt(c);
  top.updateProjectionMatrix();
}
addEventListener('resize', resize);
resize();

// ---------- 画面の文字 ----------
const placeNames: Record<Place, string> = {
  outside: '外の歩道',
  door: 'ドア',
  driver: '運転席の横',
  aisle: '通路',
  standing: '立つ場所',
  ring: '座席',
};
const actionNames: Record<Action, string> = {
  putBag: '荷物を真ん中に置く',
  sit: '席にすわる',
  button: '降車ボタンを押す',
  rise: '立つ',
  takeBag: '荷物を取る',
};
const touch = matchMedia('(pointer: coarse)');

/** 今いちばん必要な一言だけを出す。ボタンにするときは action が入る。 */
function hint(place: Place): { text: string; action: boolean } {
  const say = (text: string) => ({ text, action: false });
  if (topView) return say('上から見た図');
  const a = game.action();
  if (a) return { text: `${touch.matches ? '' : 'E：'}${actionNames[a]}`, action: true };
  if (game.phase === 'seated') return say(game.lamp(game.seat!.ring) === 'stand' ? '前の人が通るのを待つ' : '席が通路へ向かっています');
  if (game.phase !== 'walk') return say('');
  if (people.makeWay && showPeople) return say('通る人に、道をあける');
  if (place === 'outside') return say(game.rode ? '降りられました' : '「最初から」で、もう一度乗れます');
  if (game.rode) return say(game.bag ? '席の荷物を取りにもどる' : '左の「降り口」から降りる');
  if (!input.looked && game.walked < 0.3) return say(touch.matches ? '右をなぞって見回す' : 'マウスか矢印キーで見回す');
  if (game.walked < 0.3) return say(touch.matches ? '左下のスティックで歩く' : 'W・A・S・D で歩く');
  const signs = floorSigns.filter((s) => s.m.visible);
  if (!signs.length) return say('席が回ってくるのを待つ');
  // 見ている向きの後ろにしか席がないときは、そう伝える
  const ahead = (s: (typeof signs)[number]) => -Math.cos(game.look.yaw) * (s.m.position.z - game.pos.z);
  if (signs.every((s) => ahead(s) < -0.7)) return say('後ろを向いて、「すわれます」の席へ');
  return say('「すわれます」の席まで歩く');
}
const lampLook: Record<Lamp, { text: string; icon: string }> = {
  idle: { text: 'おすわりください', icon: 'M12 4a8 8 0 1 0 .01 0' },
  moving: { text: '席が回ります', icon: 'M19 12a7 7 0 1 1-2.2-5.1M17.5 2.5v5h-5' },
  stand: { text: '立って降りられます', icon: 'M12 21V4M5 11l7-7 7 7' },
};
function setText(id: string, text: string) {
  const el = $(id);
  if (el.textContent !== text) el.textContent = text;
}
let shownLamp: Lamp | '' = '';
function showLamp() {
  const seated = game.phase === 'seated';
  const l: Lamp | '' = seated && !topView ? game.lamp(game.seat!.ring) : '';
  if (l === shownLamp) return;
  shownLamp = l;
  $('lamp').hidden = !l;
  if (!l) return;
  $('lamp').dataset.lamp = l;
  setText('lamp-text', lampLook[l].text);
  $('lamp-icon').setAttribute('d', lampLook[l].icon);
}

// ---------- 自分の荷物 ----------
const handAt = new THREE.Vector3();
function placeMyBag() {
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

// ---------- くり返し ----------
const shownOffset = [NaN, NaN];
let last = performance.now();
let frames = 0;
let fpsTime = 0;
let slow = 0;
let tick = 0;
let bagWas = -1;
let shadowEvery = 3; // 影を計算し直す間かく（コマ）

renderer.setAnimationLoop((now) => {
  const real = (now - last) / 1000;
  const dt = Math.min(0.1, real);
  last = now;
  tick++;

  if (game.phase === 'walk' || game.phase === 'seated') input.update(dt);
  game.update(dt, topView && game.phase === 'walk' ? { x: 0, z: 0 } : input.move());
  const pos = game.pos;

  // 輪が動いたぶんだけ、席と人を動かす
  game.rings.forEach((r, ring) => {
    rings.setLamp(ring, game.ringLamp(ring));
    if (shownOffset[ring] === r.offset) return;
    shownOffset[ring] = r.offset;
    rings.setOffset(ring, r.offset);
    if (tick % shadowEvery === 0 || !r.move) renderer.shadowMap.needsUpdate = true;
  });

  if (showPeople && crowd.update(people, game.rings.map((r) => r.offset), dt) && tick % shadowEvery === 0) renderer.shadowMap.needsUpdate = true;

  eye.position.set(pos.x, groundHeight(pos.x) + game.eye, pos.z);
  eye.rotation.set(game.look.pitch, game.look.yaw, 0);
  placeMyBag();
  if (bagWas !== game.bagMove) {
    bagWas = game.bagMove;
    renderer.shadowMap.needsUpdate = true;
  }
  const mine = game.seat && seatPlace(game.seat.ring, game.seat.seat, game.rings[game.seat.ring].offset);
  crowd.me.visible = !!mine && (game.phase === 'seated' || ((game.phase === 'sit' || game.phase === 'rise') && game.eye < 1.3));
  if (mine) {
    // 目の位置より少し後ろに置く（見下ろしたとき、ひざと手が見えるように）
    crowd.me.position.set(mine.x - Math.sin(mine.yaw) * 0.08, 0.02, mine.z - Math.cos(mine.yaw) * 0.08);
    crowd.me.rotation.y = mine.yaw;
  }
  me.position.set(pos.x, 2.5, pos.z);
  me.rotation.y = game.look.yaw;
  const open = game.emptySeats();
  for (const s of floorSigns) {
    const r = game.rings[s.ring];
    const free = open.find((o) => o.ring === s.ring);
    if (free) s.seat = free.seat;
    s.m.visible = game.phase === 'walk' && !game.rode && !!free && !r.move && isAtAisle(s.ring, s.seat, r.offset) && (!game.bag || game.bag.ring === s.ring);
    s.m.position.z = seatPlace(s.ring, s.seat, r.offset).z;
  }

  roof.visible = !topView;
  me.visible = topView;
  inside.visible = showMeasure && !topView;
  above.visible = showMeasure && topView;
  renderer.render(scene, topView ? top : eye);

  const place = placeOf(pos);
  const wide = freeWidth(pos, showPeople ? [...obstaclesDoorsShut, ...standing()] : obstaclesDoorsShut);
  setText('place', game.phase === 'walk' && pos.x >= 0 ? `${placeNames[place]}　左右の広さ ${wide.toFixed(2)} m` : placeNames[place]);
  const h = hint(place);
  setText('hint', h.text);
  $<HTMLButtonElement>('hint').disabled = !h.action;
  showLamp();

  frames++;
  fpsTime += real;
  if (fpsTime >= 1) {
    const fps = frames / fpsTime;
    setText('fps', `毎秒 ${Math.round(fps)} コマ`);
    // 重いときは、まず影をへらし、それから絵の細かさを少しずつ下げる。文字の大きさは変わらない。
    slow = fps < 40 ? slow + 1 : 0;
    if (slow >= 3 && shadowEvery < 12) {
      shadowEvery *= 2;
      slow = 0;
    } else if (slow >= 3 && renderer.getPixelRatio() > 1) {
      renderer.setPixelRatio(Math.max(1, renderer.getPixelRatio() - 0.25));
      resize();
      slow = 0;
    }
    frames = 0;
    fpsTime = 0;
  }
});

// 自動テストから状態を読むための窓口（開発中だけ）
if (import.meta.env.DEV) Object.assign(window, { bus: { game, people, input, renderer, crowd, rings, S } });
