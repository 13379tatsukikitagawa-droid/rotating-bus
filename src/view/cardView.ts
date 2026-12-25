// ICカードを持った自分の手と、タッチできたあとの緑の表示。カードの絵は架空。
import * as THREE from 'three';
import { FARE } from '../config';
import type { Tap } from '../sim/tap';
import { fitText, sign } from './materials';
import { box } from './parts';
import { surface } from './materials';

export function buildCard(tap: Tap) {
  const group = new THREE.Group();
  const hand = new THREE.Group();
  // カード：表が +z を向く
  const card = new THREE.Group();
  card.add(box(-0.043, 0.043, -0.027, 0.027, -0.001, 0.001, surface(0xf4f2ec, 0.35), 0.001));
  const face = sign(0.084, 0.052, (c, W, H) => {
    c.fillStyle = '#f7f5ef';
    c.fillRect(0, 0, W, H);
    c.fillStyle = '#2f8f5b';
    c.fillRect(0, H * 0.66, W, H * 0.34);
    c.fillStyle = '#16191c';
    fitText(c, 'ICカード', W * 0.42, H * 0.34, H * 0.3, W * 0.7);
    c.fillStyle = '#fff';
    fitText(c, '見本', W * 0.82, H * 0.83, H * 0.2, W * 0.3);
  });
  face.position.z = 0.0016;
  const rear = face.clone();
  rear.rotation.y = Math.PI;
  rear.position.z = -0.0016;
  card.add(face, rear);
  // 手：親指とほかの指で、下からはさむ
  const skin = surface(0xe8bd9a, 0.6).material;
  const blob = (x: number, y: number, z: number, rx: number, ry: number, rz: number, turn = 0) => {
    const m = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 12), skin);
    m.scale.set(rx, ry, rz);
    m.position.set(x, y, z);
    m.rotation.z = turn;
    card.add(m);
  };
  for (let i = 0; i < 4; i++) blob(-0.024 + i * 0.017, -0.036 - Math.abs(i - 1.5) * 0.004, 0.0105, 0.0088, 0.029, 0.0092, (i - 1.5) * -0.07);
  blob(-0.004, -0.034, -0.0125, 0.0115, 0.031, 0.01, 0.35);
  blob(0.004, -0.082, 0, 0.037, 0.034, 0.02);
  hand.add(card);
  const sleeve = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.044, 1, 16).rotateX(Math.PI / 2), surface(0x4b5a55, 0.9).material);
  group.add(hand, sleeve);

  // 「ピッ」のあと、機械の画面が緑になる
  const ok = sign(0.128, 0.128, (c, W, H) => {
    c.fillStyle = '#12b76a';
    c.fillRect(0, 0, W, H);
    c.strokeStyle = c.fillStyle = '#fff';
    c.lineWidth = W * 0.09;
    c.lineCap = c.lineJoin = 'round';
    c.beginPath();
    c.moveTo(W * 0.3, H * 0.34);
    c.lineTo(W * 0.45, H * 0.48);
    c.lineTo(W * 0.72, H * 0.18);
    c.stroke();
    fitText(c, `${FARE.price}円`, W / 2, H * 0.76, H * 0.28, W * 0.86);
  }, true);
  ok.rotation.y = -Math.PI / 2;
  ok.position.set(tap.pad.x - 0.004, tap.pad.y, tap.pad.z);
  group.add(ok);

  const from = new THREE.Vector3();
  const to = new THREE.Vector3();
  const elbow = new THREE.Vector3();
  const look = new THREE.Quaternion();
  const flat = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, Math.PI / 2, 0)); // 機械の面に平行
  const update = (eye: THREE.PerspectiveCamera, on: boolean) => {
    ok.visible = tap.paid;
    const k = tap.hand;
    hand.visible = sleeve.visible = on && k > 0.01;
    if (!hand.visible) return;
    from.set(0.2, -0.42, -0.3).applyQuaternion(eye.quaternion).add(eye.position);
    to.set(tap.pad.x - 0.026, tap.pad.y + 0.012, tap.pad.z);
    hand.position.copy(from).lerp(to, k);
    look.setFromEuler(new THREE.Euler(-0.5, eye.rotation.y, 0, 'YXZ'));
    hand.quaternion.copy(look).slerp(flat, k);
    elbow.set(0.26, -0.62, -0.05).applyQuaternion(eye.quaternion).add(eye.position);
    from.set(0.004, -0.1, 0).applyQuaternion(hand.quaternion).add(hand.position);
    sleeve.position.copy(from).lerp(elbow, 0.5);
    sleeve.lookAt(from);
    sleeve.scale.set(1, 1, from.distanceTo(elbow));
  };
  return { group, update };
}
