import * as THREE from 'three';
import { AISLE, BUS, DOORS, FOV, LIGHT, LUGGAGE, PLAYER, SOUND, STOPS } from './config';
import { Speaker } from './audio/speaker';
import { Input } from './input';
import { crowdObstacles } from './sim/crowd';
import { Cues } from './sim/cues';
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
import { lite, quality } from './view/quality';
import { buildRings } from './view/ringsView';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const canvas = $<HTMLCanvasElement>('view');

// ---------- 絵の準備 ----------
// 形を作るのに数秒かかることがあるので、先に「準備しています」を画面に出す
await new Promise((done) => requestAnimationFrame(() => setTimeout(done, 30)));
let renderer: THREE.WebGLRenderer;
try {
  renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
} catch (e) {
  $('loading').textContent = 'この端末では3Dを表示できません。別のブラウザで開いてください。';
  throw e;
}
renderer.setPixelRatio(Math.min(devicePixelRatio, quality.pixelRatio));
// スマホでほかのアプリを開くと、3Dの記憶が消えることがある。そのときは開き直す
canvas.addEventListener('webglcontextlost', (e) => e.preventDefault());
canvas.addEventListener('webglcontextrestored', () => location.reload());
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
lamp.shadow.mapSize.set(quality.shadowMap, quality.shadowMap);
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
const roof = new THREE.Group().add(mergeStatic(bus.roof), bus.screen);
const outside = buildOutside();
crowd.people.add(rings.bags); // 荷物は、乗客といっしょに出したり消したりする
scene.add(mergeStatic(bus.group), roof, bus.leaves, outside.group, rings.base, rings.moving, rings.myBag, crowd.people, crowd.driver, crowd.me);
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

// ---------- 音 ----------
const cues = new Cues();
const speaker = new Speaker();

// ---------- 操作 ----------
let topView = false;
let showMeasure = false;
let showPeople = true;

const commands: Record<string, () => void> = {
  KeyT: () => setTop(!topView),
  KeyM: () => setMeasure(!showMeasure),
  KeyP: () => setPeople(!showPeople),
  KeyN: () => setSound(!speaker.on),
  KeyR: () => {
    game.reset();
    cues.reset();
  },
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
function setSound(on: boolean) {
  speaker.setOn(on);
  $('btn-sound').setAttribute('aria-pressed', String(on));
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
for (const [id, code] of [['btn-top', 'KeyT'], ['btn-measure', 'KeyM'], ['btn-people', 'KeyP'], ['btn-sound', 'KeyN'], ['btn-reset', 'KeyR'], ['hint', 'KeyE']]) {
  $(id).addEventListener('click', (e) => {
    commands[code]();
    (e.currentTarget as HTMLElement).blur(); // 続けてキーボードで歩けるように
  });
}
setTop(false);
setMeasure(false);
setPeople(true);
setSound(true);

function resize() {
  // iPhoneはアドレスの欄が出たり消えたりするので、実際に見えている大きさを使う
  const w = canvas.clientWidth;
  const h = canvas.clientHeight;
  if (!w || !h) return;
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
new ResizeObserver(resize).observe(canvas);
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
/** 降り口は、今見ている向きから見てどちらか */
function exitSide(): string {
  const dx = -0.3 - game.pos.x;
  const dz = (DOORS.exit.zStart + DOORS.exit.zEnd) / 2 - game.pos.z;
  const { yaw } = game.look;
  const front = -Math.sin(yaw) * dx - Math.cos(yaw) * dz;
  const right = Math.cos(yaw) * dx - Math.sin(yaw) * dz;
  const angle = Math.atan2(right, front);
  if (Math.abs(angle) < 0.6) return '前';
  if (Math.abs(angle) > 2.2) return '後ろ';
  return angle > 0 ? '右' : '左';
}
// スマホでは、上のボタンを「メニュー」にしまう
function setMenu(open: boolean) {
  $('tools').classList.toggle('open', open);
  $('menu').setAttribute('aria-expanded', String(open));
  $('menu').textContent = open ? 'とじる' : 'メニュー';
}
$('menu').addEventListener('click', () => setMenu(!$('tools').classList.contains('open')));
$('tools').addEventListener('click', (e) => (e.target as HTMLElement).closest('button') && setMenu(false));

/** 今いちばん必要な一言だけを出す。ボタンにするときは action が入る。 */
function hint(place: Place): { text: string; action: boolean } {
  const say = (text: string) => ({ text, action: false });
  if (topView) return say(touch.matches ? '「メニュー」からもどれます' : '上から見た図');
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
  if (game.rode) return say(game.bag ? '席の荷物を取りにもどる' : `${exitSide()}の「降り口」から降りる`);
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
  wait: { text: '着くまで、そのまま', icon: 'M8 5v14M16 5v14' },
  stand: { text: '立って降りられます', icon: 'M12 21V4M5 11l7-7 7 7' },
};
/** バスが今どうしているか */
function busText(): string {
  const { drive } = game;
  const name = STOPS[drive.shownStop % STOPS.length];
  if (drive.state === 'moving') return `${drive.timeLeft < SOUND.soonBefore ? 'まもなく' : '次は'} ${name}`;
  return `${STOPS[drive.stop % STOPS.length]} に停車中`;
}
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
let fpsText = '';
let tick = 0;
let bagWas = -1;
let shadowEvery = quality.shadowEvery; // 影を計算し直す間かく（コマ）

renderer.setAnimationLoop((now) => {
  const real = (now - last) / 1000;
  const dt = Math.min(0.1, real);
  last = now;
  tick++;

  if (game.phase === 'walk' || game.phase === 'seated') input.update(dt);
  document.body.classList.toggle('still', game.phase !== 'walk' || topView);
  game.update(dt, topView && game.phase === 'walk' ? { x: 0, z: 0 } : input.move());
  const pos = game.pos;
  cues.update(Math.max(dt, 1e-3), game, speaker.speaking);
  speaker.update(cues, { x: pos.x, y: game.eye, z: pos.z, yaw: game.look.yaw, speed: game.drive.speed, turning: cues.turning, gone: game.busGone });
  setText('caption-text', cues.now?.text ?? '');
  bus.setDoors(game.drive.door);
  bus.roll(game.drive.travelled);
  bus.setNext(game.drive.shownStop);
  outside.update(game.drive, topView ? BUS.zEnd / 2 : pos.z);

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
  setText('trip', busText());
  setText('fps', `時速 ${Math.round(game.drive.speed * 3.6)} km　${fpsText}`);
  const h = hint(place);
  setText('hint', h.text);
  $<HTMLButtonElement>('hint').disabled = !h.action;
  showLamp();

  if (tick === 2) $('loading').remove();
  frames++;
  fpsTime += real;
  if (fpsTime >= 1) {
    const fps = frames / fpsTime;
    fpsText = `毎秒 ${Math.round(fps)} コマ`;
    // 重いときは、まず影をへらし、それから絵の細かさを少しずつ下げる。文字の大きさは変わらない。
    slow = fps < (lite ? 32 : 40) ? slow + 1 : 0;
    if (slow >= 3 && shadowEvery < 12) {
      shadowEvery *= 2;
      slow = 0;
    } else if (slow >= 3 && renderer.getPixelRatio() > quality.minPixelRatio) {
      renderer.setPixelRatio(Math.max(quality.minPixelRatio, renderer.getPixelRatio() - 0.25));
      resize();
      slow = 0;
    }
    frames = 0;
    fpsTime = 0;
  }
});

// 自動テストから状態を読むための窓口（開発中だけ）
if (import.meta.env.DEV) Object.assign(window, { bus: { game, cues, speaker, people, input, renderer, crowd, rings, S } });
