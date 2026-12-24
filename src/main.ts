import * as THREE from 'three';
import { BUS, COLORS, FOV, PLAYER } from './config';
import { Input } from './input';
import { groundHeight, obstacles, obstaclesDoorsShut, placeOf, type Place } from './sim/layout';
import { freeWidth, walk, type Point } from './sim/walk';
import { buildBus } from './view/busView';
import { insideMeasures, topMeasures } from './view/measureView';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const canvas = $<HTMLCanvasElement>('view');

const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));

const scene = new THREE.Scene();
scene.background = new THREE.Color(COLORS.sky);
scene.add(new THREE.HemisphereLight(0xffffff, 0xd4d6d8, 2.4));
const sun = new THREE.DirectionalLight(0xffffff, 0.9);
sun.position.set(-3, 6, 2);
scene.add(sun);

const bus = buildBus();
scene.add(bus.group);
const inside = insideMeasures();
const above = topMeasures();
scene.add(inside, above);

// 自分の印（上から見るときだけ出す）。とがったほうが、見ている向き。
const me = new THREE.Group();
const body = new THREE.Mesh(
  new THREE.CylinderGeometry(PLAYER.radius, PLAYER.radius, 0.05, 32),
  new THREE.MeshBasicMaterial({ color: COLORS.measure }),
);
const nose = new THREE.Mesh(new THREE.ConeGeometry(0.12, 0.24, 3), body.material);
nose.rotation.x = -Math.PI / 2;
nose.position.z = -0.28;
me.add(body, nose);
scene.add(me);

const eye = new THREE.PerspectiveCamera(FOV.landscape, 1, 0.03, 80);
eye.rotation.order = 'YXZ';
const top = new THREE.OrthographicCamera();

let pos: Point = { x: PLAYER.start.x, z: PLAYER.start.z };
let walked = 0;
let topView = false;
let showMeasure = true;

const commands = {
  KeyT: () => setTop(!topView),
  KeyM: () => setMeasure(!showMeasure),
  KeyR: reset,
};
const input = new Input(canvas, commands, () => !topView);

function setTop(on: boolean) {
  topView = on;
  if (on) document.exitPointerLock?.();
  $('btn-top').setAttribute('aria-pressed', String(on));
}
function setMeasure(on: boolean) {
  showMeasure = on;
  $('btn-measure').setAttribute('aria-pressed', String(on));
}
function reset() {
  pos = { x: PLAYER.start.x, z: PLAYER.start.z };
  input.yaw = PLAYER.start.yaw;
  input.pitch = -0.12;
  walked = 0;
}
for (const [id, code] of [['btn-top', 'KeyT'], ['btn-measure', 'KeyM'], ['btn-reset', 'KeyR']] as const) {
  $(id).addEventListener('click', (e) => {
    commands[code]();
    (e.currentTarget as HTMLElement).blur(); // 続けてキーボードで歩けるように
  });
}
setTop(false);
setMeasure(true);
reset();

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

const placeNames: Record<Place, string> = {
  outside: '外の歩道',
  door: 'ドア',
  driver: '運転席の横',
  aisle: '通路',
  standing: '立つ場所',
  ring: '座席',
};

/** 今いちばん必要な一言だけを出す */
function hintText(place: Place): string {
  if (topView) return '上から見た図（T：車内にもどる）';
  if (!input.looked && walked < 0.5) return 'マウスか矢印キー：見回す';
  if (walked < 0.8) return 'W・A・S・D：歩く';
  if (place === 'outside') return '降りられました（R：最初の場所へ）';
  if (walked < 4) return '左がわの「降り口」まで歩く';
  return '';
}
function setText(id: string, text: string) {
  const el = $(id);
  if (el.textContent !== text) el.textContent = text;
}

let last = performance.now();
let frames = 0;
let fpsTime = 0;

renderer.setAnimationLoop((now) => {
  const real = (now - last) / 1000;
  const dt = Math.min(0.1, real);
  last = now;

  input.update(dt);
  const m = input.move();
  if (m.x || m.z) {
    const step = PLAYER.walkSpeed * dt;
    const next = walk(pos, m.x * step, m.z * step, PLAYER.radius, obstacles);
    walked += Math.hypot(next.x - pos.x, next.z - pos.z);
    pos = next;
  }

  const y = groundHeight(pos.x);
  eye.position.set(pos.x, y + PLAYER.eyeStand, pos.z);
  eye.rotation.set(input.pitch, input.yaw, 0);
  me.position.set(pos.x, 2.5, pos.z);
  me.rotation.y = input.yaw;

  bus.roof.visible = !topView;
  me.visible = topView;
  inside.visible = showMeasure && !topView;
  above.visible = showMeasure && topView;
  renderer.render(scene, topView ? top : eye);

  const place = placeOf(pos);
  const inBus = pos.x >= 0;
  setText('place', inBus ? `${placeNames[place]}　左右の広さ ${freeWidth(pos, obstaclesDoorsShut).toFixed(2)} m` : placeNames[place]);
  setText('hint', hintText(place));

  frames++;
  fpsTime += real;
  if (fpsTime >= 1) {
    setText('fps', `毎秒 ${Math.round(frames / fpsTime)} コマ`);
    frames = 0;
    fpsTime = 0;
  }
});

// 自動テストから位置を読むための窓口（開発中だけ）
if (import.meta.env.DEV) Object.assign(window, { bus: { get pos() { return pos; }, input } });
