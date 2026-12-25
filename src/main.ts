import * as THREE from 'three';
import { BUS, FOV, LIGHT, PLAYER, SOUND, STOPS } from './config';
import { Speaker } from './audio/speaker';
import { Input } from './input';
import { Cues } from './sim/cues';
import type { Lamp } from './sim/game';
import { groundHeight, placeOf } from './sim/layout';
import { plainStage } from './stage/plainStage';
import { ringStage } from './stage/ringStage';
import { yawTo, type Shared, type Stage } from './stage/stage';
import { S, makeReflections } from './view/materials';
import { buildOutside, makeSky } from './view/outsideView';
import { lite, quality } from './view/quality';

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

const outside = buildOutside();
scene.add(outside.group);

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

// ---------- 2つのバス ----------
const touch = matchMedia('(pointer: coarse)');
const look = { yaw: 0, pitch: 0 };
const made: { plain?: ReturnType<typeof plainStage>; ring?: ReturnType<typeof ringStage> } = {};
const shared: Shared = { look, eye, touch, looked: () => input.looked, face: (yaw) => input.face(yaw), change: () => void change() };
let stage: Stage;
/** バスを選ぶ。形は、初めて乗るときに作る */
function choose(name: Stage['name']) {
  if (stage) {
    scene.remove(stage.group);
    // 見えないバスの形を、絵の記憶から消しておく（スマホの記憶が足りなくならないように）
    if (lite) stage.group.traverse((o) => o instanceof THREE.Mesh && o.geometry.dispose());
  }
  stage = name === 'ring' ? (made.ring ??= ringStage(shared)) : (made.plain ??= plainStage(shared));
  scene.add(stage.group);
  stage.game.reset();
  cues.reset();
  input.calm();
  document.body.dataset.bus = name;
  $('btn-bus').firstChild!.textContent = name === 'ring' ? 'ふつうのバス' : '回転バス';
  renderer.shadowMap.needsUpdate = true;
}
async function change() {
  $('loading').hidden = false;
  await new Promise((done) => requestAnimationFrame(() => setTimeout(done, 30)));
  choose(stage.name === 'ring' ? 'plain' : 'ring');
  stage.setPeople(showPeople);
  $('loading').hidden = true;
  last = performance.now();
}

// ---------- 操作 ----------
let topView = false;
let showMeasure = false;
let showPeople = true;

const commands: Record<string, () => void> = {
  KeyT: () => setTop(!topView),
  KeyM: () => setMeasure(!showMeasure),
  KeyP: () => setPeople(!showPeople),
  KeyN: () => setSound(!speaker.on),
  KeyB: () => void change(),
  KeyR: () => {
    input.calm();
    stage.game.reset();
    cues.reset();
  },
  KeyE: act,
  KeyV: () => setReversed(!input.reversed),
};
const input: Input = new Input(canvas, { zone: $('zone'), stick: $('stick'), button: $('hint') }, look, {
  commands,
  canLook: () => !topView && stage.canLook,
  canWalk: () => !topView && stage.canWalk,
  act,
});

function act() {
  if (!topView) stage.act();
}
function setTop(on: boolean) {
  topView = on;
  if (on) document.exitPointerLock?.();
  $('btn-top').setAttribute('aria-pressed', String(on));
}
/** なぞったほうを見るか、景色をつかんで動かすか。次に開いたときのために、覚えておく */
function setReversed(on: boolean) {
  input.reversed = on;
  setText('look-text', on ? '見回す向き：逆' : '見回す向き：ふつう');
  try {
    localStorage.setItem('look-reversed', on ? '1' : '');
  } catch {
    // 記録できないブラウザでも、そのまま遊べる
  }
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
  stage.setPeople(on);
  $('btn-people').setAttribute('aria-pressed', String(on));
  renderer.shadowMap.needsUpdate = true;
}
for (const [id, code] of [['btn-top', 'KeyT'], ['btn-measure', 'KeyM'], ['btn-people', 'KeyP'], ['btn-sound', 'KeyN'], ['btn-reset', 'KeyR'], ['btn-bus', 'KeyB'], ['btn-look', 'KeyV'], ['hint', 'KeyE']]) {
  $(id).addEventListener('click', (e) => {
    commands[code]();
    (e.currentTarget as HTMLElement).blur(); // 続けてキーボードで歩けるように
  });
}
choose(location.hash === '#kaiten' ? 'ring' : 'plain');
setTop(false);
setMeasure(false);
setPeople(true);
setSound(true);
try {
  setReversed(localStorage.getItem('look-reversed') === '1');
} catch {
  setReversed(false);
}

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
let resized = false;
let nextRatio = 0;
new ResizeObserver(() => (resized = true)).observe(canvas);
resize();

// ---------- 画面の文字 ----------
// スマホでは、上のボタンを「メニュー」にしまう
function setMenu(open: boolean) {
  $('tools').classList.toggle('open', open);
  $('menu').setAttribute('aria-expanded', String(open));
  $('menu').textContent = open ? 'とじる' : 'メニュー';
}
$('menu').addEventListener('click', () => setMenu(!$('tools').classList.contains('open')));
$('tools').addEventListener('click', (e) => (e.target as HTMLElement).closest('button') && setMenu(false));

const lampLook: Record<Lamp, { text: string; icon: string }> = {
  idle: { text: 'おすわりください', icon: 'M12 4a8 8 0 1 0 .01 0' },
  moving: { text: '席が回ります', icon: 'M19 12a7 7 0 1 1-2.2-5.1M17.5 2.5v5h-5' },
  wait: { text: '着くまで、そのまま', icon: 'M8 5v14M16 5v14' },
  stand: { text: '立って降りられます', icon: 'M12 21V4M5 11l7-7 7 7' },
};
/** バスが今どうしているか */
function busText(): string {
  const { drive } = stage.game;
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
  const l = topView ? '' : stage.lamp();
  if (l === shownLamp) return;
  shownLamp = l;
  $('lamp').hidden = !l;
  if (!l) return;
  $('lamp').dataset.lamp = l;
  setText('lamp-text', lampLook[l].text);
  $('lamp-icon').setAttribute('d', lampLook[l].icon);
}

// ---------- くり返し ----------
let last = performance.now();
let frames = 0;
let fpsTime = 0;
let slow = 0;
let fpsText = '';
let tick = 0;
let shadowEvery = quality.shadowEvery; // 影を計算し直す間かく（コマ）

renderer.setAnimationLoop((now) => {
  const real = (now - last) / 1000;
  const dt = Math.min(0.1, real);
  last = now;
  tick++;
  // 大きさを変えると絵が消えるので、かならず絵をかく前に変える（一瞬暗くなるのを防ぐ）
  if (resized || nextRatio) {
    if (nextRatio) renderer.setPixelRatio(nextRatio);
    resized = false;
    nextRatio = 0;
    resize();
  }

  const { game, bus } = stage;
  const next = stage.guide();
  input.guide = next && yawTo(stage.game.pos, next);
  input.update(dt);
  document.body.classList.toggle('still', !stage.canWalk || topView);
  game.update(dt, topView && stage.canWalk ? { x: 0, z: 0 } : input.move());
  const pos = game.pos;
  cues.update(Math.max(dt, 1e-3), game, speaker.speaking);
  speaker.update(cues, { x: pos.x, y: game.eye, z: pos.z, yaw: look.yaw, speed: game.drive.speed, turning: cues.turning, gone: game.busGone });
  setText('caption-text', cues.now?.text ?? '');
  bus.setDoors(game.drive.door);
  bus.roll(game.drive.travelled);
  bus.setNext(game.drive.shownStop);
  outside.update(game.drive, topView ? BUS.zEnd / 2 : pos.z);

  eye.position.set(pos.x, groundHeight(pos.x) + game.eye, pos.z);
  const jolt = stage.jolt?.() ?? { pitch: 0, yaw: 0, roll: 0 };
  eye.rotation.set(look.pitch + jolt.pitch, look.yaw + jolt.yaw, jolt.roll);
  eye.updateMatrixWorld();
  if (stage.frame(dt, topView) && tick % shadowEvery === 0) renderer.shadowMap.needsUpdate = true;
  me.position.set(pos.x, 2.5, pos.z);
  me.rotation.y = look.yaw;

  stage.roof.visible = !topView;
  me.visible = topView;
  stage.inside.visible = showMeasure && !topView;
  stage.above.visible = showMeasure && topView;
  renderer.render(scene, topView ? top : eye);

  const place = placeOf(pos);
  setText('place', stage.info(place));
  setText('trip', busText());
  setText('fps', `時速 ${Math.round(game.drive.speed * 3.6)} km　${fpsText}`);
  // 今いちばん必要な一言だけを出す。押せるときは、ボタンになる
  const h = topView ? { text: touch.matches ? '「メニュー」からもどれます' : '上から見た図', action: false } : stage.hint(place);
  setText('hint', h.text);
  $<HTMLButtonElement>('hint').disabled = !h.action;
  showLamp();

  if (tick === 2) $('loading').hidden = true;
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
      nextRatio = Math.max(quality.minPixelRatio, renderer.getPixelRatio() - 0.25);
      slow = 0;
    }
    frames = 0;
    fpsTime = 0;
  }
});

// 自動テストから状態を読むための窓口（開発中だけ）
if (import.meta.env.DEV)
  Object.assign(window, {
    bus: {
      cues, speaker, input, renderer, eye, S, made, choose,
      get stage() { return stage; },
      get game() { return stage.game; },
      get people() { return made.ring?.people; },
      get crowd() { return made.ring?.crowd; },
      get rings() { return made.ring?.rings; },
    },
  });
