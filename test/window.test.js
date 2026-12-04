// The windshield picks one of four backdrops from the aircraft state.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, statSync } from 'node:fs';
import { pickBackdrop } from '../js/ui/window.js';

const st = (ac, flight = 'ground') => ({ flight, ac: { x: 0, y: 0, ias: 0, alt: 0, onGround: true, ...ac } });

test('window: backdrop from state', () => {
  assert.equal(pickBackdrop(st({})), 'gate');
  assert.equal(pickBackdrop(st({ x: 3, y: 1 })), 'runway');
  assert.equal(pickBackdrop(st({ ias: 40 })), 'runway');
  assert.equal(pickBackdrop(st({ x: 3 }, 'landed')), 'runway');
  assert.equal(pickBackdrop(st({ onGround: false, alt: 24000 }, 'airborne')), 'cruise');
  assert.equal(pickBackdrop(st({ onGround: false, alt: 3000 }, 'airborne')), 'approach');
  assert.equal(pickBackdrop(st({ onGround: false, alt: 7500 }, 'airborne'), 'cruise'), 'cruise');
  assert.equal(pickBackdrop(st({ onGround: false, alt: 7500 }, 'airborne'), 'runway'), 'approach');
});

test('window: every backdrop is on disk and small', () => {
  for (const n of ['gate', 'runway', 'cruise', 'approach']) {
    const p = new URL(`../assets/exterior/${n}.webp`, import.meta.url);
    assert.ok(existsSync(p), `${n}.webp missing`);
    assert.ok(statSync(p).size < 300_000, `${n}.webp over 300 KB`);
  }
});
