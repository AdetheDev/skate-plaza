import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ACTIONS, allowed, DEFAULT_KEYS, keyName, readKeys, readPads, rebind } from '../src/game/keys';

const whole = (k: typeof DEFAULT_KEYS) => assert.equal(new Set(Object.values(k)).size, ACTIONS.length);
test('a new key replaces the old one, and a key in use trades places', () => {
  const a = rebind(DEFAULT_KEYS, 'jump', 'KeyG'); assert.equal(a.jump, 'KeyG'); whole(a);
  const b = rebind(DEFAULT_KEYS, 'push', 'KeyS'); assert.equal(b.push, 'KeyS'); assert.equal(b.brake, 'KeyW'); whole(b);
  assert.deepEqual(rebind(DEFAULT_KEYS, 'run', 'ShiftRight'), DEFAULT_KEYS);
  assert.equal(DEFAULT_KEYS.jump, 'Space');
});
test('any mix of changes leaves every action with its own key', () => {
  const codes = ['KeyW', 'KeyA', 'KeyZ', 'Space', 'ArrowUp', 'Numpad5', 'Digit1', 'ShiftRight', 'Semicolon']; let k = DEFAULT_KEYS;
  for (let i = 0; i < 400; i++) { k = rebind(k, ACTIONS[(i * 7) % ACTIONS.length][0], codes[(i * 5) % codes.length]); whole(k); }
  assert.deepEqual(readKeys(JSON.parse(JSON.stringify(k))), k);
});
test('keys the browser needs are refused, and damaged saves fall back', () => {
  for (const c of ['Escape', 'Tab', 'Enter', 'ControlLeft', 'AltRight', 'MetaLeft', 'F5', '']) { assert.ok(!allowed(c), c); assert.equal(rebind(DEFAULT_KEYS, 'jump', c), DEFAULT_KEYS); }
  for (const bad of [undefined, null, 7, 'x', { push: 5 }, { push: 'KeyS' }, { jump: 'Escape' }]) assert.deepEqual(readKeys(bad), DEFAULT_KEYS);
  assert.equal(keyName('KeyW'), 'W'); assert.equal(keyName('Digit4'), '4'); assert.equal(keyName('Space'), 'Space');
});
test('saved button layouts are checked', () => {
  assert.deepEqual(readPads(null), { size: 1, flip: false, wide: {}, tall: {} });
  assert.deepEqual(readPads({ size: 9, flip: true, wide: { main: [-20, -5], p1: ['a', 2], zz: [1, 1] } }), { size: 1.4, flip: true, wide: { main: [-20, -5] }, tall: {} });
});
