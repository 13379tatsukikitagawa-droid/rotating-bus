// 運賃を払う場所：運賃箱、ICカードの機械、整理券の機械。
// 名前や絵は架空。本物の会社のマークは使わない。
import * as THREE from 'three';
import { FARE } from '../config';
import { FONT, S, fitText, sign } from './materials';
import { box, pipe } from './parts';

/** 左（通路）を向いた板にする */
function faceAisle(m: THREE.Mesh, x: number, y: number, z: number, tilt = 0) {
  m.rotation.set(0, -Math.PI / 2, 0);
  m.rotateX(-tilt);
  m.position.set(x, y, z);
  return m;
}

/** カードをかざす場所。光る輪と「IC」の文字。 */
function touchPad(size: number) {
  return sign(size, size, (c, W, H) => {
    c.fillStyle = '#0d1116';
    c.fillRect(0, 0, W, H);
    c.lineWidth = W * 0.05;
    c.strokeStyle = '#bfe8ff';
    c.shadowColor = '#7fd0ff';
    c.shadowBlur = W * 0.08;
    c.beginPath();
    c.arc(W / 2, H / 2, W * 0.38, 0, Math.PI * 2);
    c.stroke();
    c.shadowBlur = 0;
    c.fillStyle = '#fff';
    c.font = `700 ${W * 0.26}px ${FONT}`;
    c.fillText('IC', W / 2, H * 0.44);
    c.font = `700 ${W * 0.12}px ${FONT}`;
    c.fillText('タッチ', W / 2, H * 0.65);
  }, true);
}

function fareBox(): THREE.Group {
  const g = new THREE.Group();
  const { x0, x1, z0, z1, height: h } = FARE.box;
  const zc = (z0 + z1) / 2;
  g.add(box(x0 + 0.02, x1, 0, 0.1, z0 + 0.02, z1 - 0.02, S.plastic));
  g.add(box(x0, x1, 0.1, 0.78, z0, z1, S.fareBox, 0.02));
  // 金庫のとびらと、かぎ
  g.add(box(x0 - 0.004, x0 + 0.01, 0.17, 0.5, z0 + 0.05, z1 - 0.05, S.steel, 0.003));
  g.add(box(x0 - 0.012, x0, 0.32, 0.36, z1 - 0.11, z1 - 0.07, S.plastic));
  // おつりの受け皿
  g.add(box(x0 - 0.035, x0 + 0.02, 0.56, 0.585, z0 + 0.06, z0 + 0.24, S.steel, 0.004));
  g.add(box(x0 - 0.006, x0 + 0.01, 0.585, 0.67, z0 + 0.07, z0 + 0.23, S.darkGlass));
  // 上の機械。通路側が低く、運転席側が高い。
  const head = new THREE.Shape();
  head.moveTo(x0, 0.78);
  head.lineTo(x1, 0.78);
  head.lineTo(x1, h + 0.12);
  head.lineTo(x1 - 0.06, h + 0.12);
  head.lineTo(x0, 0.9);
  head.closePath();
  const headGeo = new THREE.ExtrudeGeometry(head, { depth: z1 - z0, bevelEnabled: true, bevelSize: 0.008, bevelThickness: 0.008, bevelOffset: -0.008, bevelSegments: 2 });
  headGeo.translate(0, 0, z0);
  const headMesh = new THREE.Mesh(headGeo, S.plastic.material);
  headMesh.castShadow = true;
  g.add(headMesh);

  // ななめの面に、左から：ICの読みとり、お金を入れる皿、お札の口
  const slope = Math.atan2(h + 0.12 - 0.9, x1 - 0.06 - x0);
  const deck = new THREE.Group();
  deck.position.set((x0 + x1 - 0.06) / 2, (0.9 + h + 0.12) / 2 + 0.012, zc);
  // deck の中では、+y が面の外、-x が低いほう
  deck.rotation.z = slope;
  const lay = (m: THREE.Mesh, x: number, y: number, z: number) => {
    // 板の「上」を高いほう（+x）に向けて、寝かせる
    m.rotation.set(-Math.PI / 2, 0, -Math.PI / 2);
    m.position.set(x, y, z);
    return m;
  };
  deck.add(lay(touchPad(0.14), -0.05, 0.004, 0.14));
  deck.add(box(-0.13, 0.07, -0.004, 0.012, -0.05, 0.05, S.steel, 0.004));
  deck.add(box(-0.115, 0.055, 0.004, 0.0135, -0.036, 0.036, S.rubber));
  deck.add(box(-0.11, 0.0, 0.0, 0.03, -0.2, -0.09, S.fareBox, 0.008));
  deck.add(box(-0.112, -0.1, 0.012, 0.018, -0.185, -0.105, S.rubber));
  const small = (text: string, w = 0.09) =>
    sign(w, 0.026, (c, W, H) => {
      c.fillStyle = '#f2f2ee';
      c.fillRect(0, 0, W, H);
      c.fillStyle = '#17191c';
      fitText(c, text, W / 2, H * 0.54, H * 0.72, W * 0.92);
    });
  deck.add(lay(small('現金'), 0.09, 0.006, 0));
  deck.add(lay(small('千円札・両替', 0.12), 0.03, 0.006, -0.145));
  g.add(deck);

  // 金額の画面。棒の上に立てる。
  g.add(pipe([[x1 - 0.03, h + 0.1, z0 + 0.12], [x1 - 0.03, h + 0.2, z0 + 0.12]], 0.012));
  const screen = new THREE.Group();
  screen.add(box(-0.012, 0.012, -0.075, 0.075, -0.13, 0.13, S.plastic, 0.008));
  screen.add(faceAisle(sign(0.24, 0.13, (c, W, H) => {
    c.fillStyle = '#0b1420';
    c.fillRect(0, 0, W, H);
    c.fillStyle = '#fff';
    fitText(c, '運賃', W * 0.16, H * 0.4, H * 0.24, W * 0.22);
    fitText(c, `${FARE.price}円`, W * 0.63, H * 0.36, H * 0.5, W * 0.66);
    c.fillStyle = '#ffd98a';
    fitText(c, 'カードをタッチしてください', W / 2, H * 0.8, H * 0.2, W * 0.9);
  }, true), -0.0135, 0, 0));
  screen.position.set(x1 - 0.03, h + 0.27, z0 + 0.14);
  screen.rotation.y = -0.35;
  g.add(screen);
  // 名前の札
  g.add(faceAisle(sign(0.2, 0.05, (c, W, H) => {
    c.fillStyle = '#25282c';
    c.fillRect(0, 0, W, H);
    c.fillStyle = '#fff';
    fitText(c, '運賃箱', W / 2, H * 0.54, H * 0.62, W * 0.9);
  }), x0 - 0.002, 0.715, z1 - 0.14));
  return g;
}

/** ドアの近くのICカードの機械。ticket = 整理券も出す */
function cardReader(f: { x0: number; x1: number; z0: number; z1: number }, title: string, ticket: boolean): THREE.Group {
  const g = new THREE.Group();
  const zc = (f.z0 + f.z1) / 2;
  const w = f.z1 - f.z0;
  const xc = (f.x0 + f.x1) / 2 + 0.02;
  g.add(pipe([[xc, 0, zc], [xc, 1.05, zc]], 0.022));
  g.add(box(xc - 0.05, xc + 0.05, 0, 0.012, zc - 0.05, zc + 0.05, S.steel, 0.004));
  g.add(box(f.x0 + 0.02, f.x1, 0.98, 1.36, f.z0, f.z1, S.plastic, 0.018));
  g.add(faceAisle(touchPad(w * 0.86), f.x0 + 0.018, FARE.padY, zc));
  g.add(faceAisle(sign(w * 0.86, 0.115, (c, W, H) => {
    c.fillStyle = '#0b1420';
    c.fillRect(0, 0, W, H);
    c.fillStyle = '#fff';
    fitText(c, title, W / 2, H * 0.3, H * 0.32, W * 0.9);
    c.font = `700 ${H * 0.18}px ${FONT}`;
    c.fillStyle = '#ffd98a';
    c.fillText('カードを', W / 2, H * 0.63);
    c.fillText('タッチ', W / 2, H * 0.85);
  }, true), f.x0 + 0.018, 1.245, zc));
  if (ticket) {
    g.add(box(f.x0 + 0.02, f.x1, 0.68, 0.95, f.z0, f.z1, S.fareBox, 0.015));
    g.add(box(f.x0 + 0.012, f.x0 + 0.03, 0.75, 0.765, zc - 0.04, zc + 0.04, S.rubber));
    // 出てきた紙の整理券
    g.add(box(f.x0 - 0.012, f.x0 + 0.02, 0.756, 0.758, zc - 0.028, zc + 0.028, S.line));
    g.add(faceAisle(sign(0.1, 0.035, (c, W, H) => {
      c.fillStyle = '#25282c';
      c.fillRect(0, 0, W, H);
      c.fillStyle = '#fff';
      fitText(c, '整理券', W / 2, H * 0.54, H * 0.66, W * 0.9);
    }), f.x0 + 0.018, 0.86, zc));
  }
  return g;
}

type Spot = { x0: number; x1: number; z0: number; z1: number };
export function buildFare(at: { boardReader: Spot; exitReader: Spot } = FARE): THREE.Group {
  const g = new THREE.Group();
  g.add(fareBox());
  g.add(cardReader(at.boardReader, '乗るとき', true));
  g.add(cardReader(at.exitReader, '降りるとき', false));
  return g;
}
