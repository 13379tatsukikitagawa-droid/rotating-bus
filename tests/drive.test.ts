import { describe, expect, it } from 'vitest';
import { DRIVE } from '../src/config';
import { Drive } from '../src/sim/drive';

const dt = 1 / 60;
const until = (d: Drive, state: string, ready = true, max = 200) => {
  let t = 0;
  while (d.state !== state) {
    d.update(dt, ready, false);
    if ((t += dt) > max) throw new Error(`${state} にならない：${d.state}`);
  }
  return t;
};

describe('バスの運転とドア', () => {
  it('閉める → 走る → 止まる → 開ける、の順にくり返す', () => {
    const d = new Drive();
    const order: string[] = [];
    for (let t = 0; t < 200; t += dt) {
      d.update(dt, true, false);
      if (order.at(-1) !== d.state) order.push(d.state);
    }
    expect(order.slice(0, 7)).toEqual(['open', 'closing', 'ready', 'moving', 'stopped', 'opening', 'open']);
    expect(d.stop).toBe(2);
  });
  it('ドアが全部閉まるまで動かず、止まるまで開かない', () => {
    const d = new Drive();
    let most = 0;
    for (let t = 0; t < 300; t += dt) {
      const was = d.travelled;
      d.update(dt, true, false);
      if (d.travelled > was || d.speed > 0) expect(d.door).toBe(0);
      most = Math.max(most, d.speed);
    }
    expect(most).toBeCloseTo(DRIVE.speed, 1);
  });
  it('速さが、急に変わらない', () => {
    const d = new Drive();
    until(d, 'moving');
    let v = 0;
    while (d.state === 'moving') {
      d.update(dt, true, false);
      expect(Math.abs(d.speed - v) / dt).toBeLessThan(1.5);
      v = d.speed;
    }
  });
  it('乗り降りが終わるまで、ドアは閉まらない', () => {
    const d = new Drive();
    for (let t = 0; t < 30; t += dt) d.update(dt, false, false);
    expect(d.state).toBe('open');
  });
  it('閉まる途中でドアの所に人がいたら、開け直す', () => {
    const d = new Drive();
    until(d, 'closing');
    for (let i = 0; i < 60; i++) d.update(dt, true, false);
    expect(d.door).toBeLessThan(0.6);
    d.update(dt, true, true);
    expect(d.state).toBe('opening');
    for (let i = 0; i < 300; i++) d.update(dt, true, true);
    expect([d.state, d.door, d.stop]).toEqual(['open', 1, 0]);
  });
  it('次のバス停は、着いたときに、ちょうどバスの横にある', () => {
    const d = new Drive();
    until(d, 'moving');
    expect(d.remaining).toBeGreaterThan(300);
    let last = d.remaining;
    while (d.state === 'moving') {
      last = d.remaining;
      d.update(dt, true, false);
    }
    expect(last).toBeLessThan(0.01);
  });
});
