// Course mode: every drill is a lesson, unlocks go in order, checklists can
// be read in any state, and the debrief puts each mistake on its step.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createAircraft } from '../js/sim/aircraft.js';
import { loadPreset, PRESETS } from '../js/drills/presets.js';
import { DRILLS, startDrill } from '../js/drills/drills.js';
import { LESSONS, COURSE, FULL_FLIGHT, COACH, isUnlocked, completeLesson, nextLesson, debrief } from '../js/drills/course.js';

test('course: every drill is a lesson with a brief and a checklist', () => {
  for (const d of DRILLS) {
    const l = LESSONS[d.id];
    assert.ok(l, `no lesson for ${d.id}`);
    assert.ok(l.unit && l.why.length > 80, `${d.id}: brief too short`);
    assert.ok(l.checklist.length >= 3, `${d.id}: checklist too short`);
  }
  assert.equal(COURSE.length, DRILLS.length);
  for (const leg of FULL_FLIGHT.legs) assert.ok(DRILLS.some((d) => d.id === leg.id), leg.id);
});

test('course: checklists can be read in every preset without errors', () => {
  for (const name of Object.keys(PRESETS)) {
    const s = createAircraft();
    loadPreset(s, name);
    for (const l of COURSE) for (const c of l.checklist) assert.equal(typeof c.check(s), 'boolean', `${l.id} ${c.item} in ${name}`);
  }
  const s = createAircraft();
  loadPreset(s, 'powered');
  assert.ok(LESSONS.powerUp.checklist.every((c) => c.check(s)), 'power-up checklist is complete in the powered preset');
});

test('course: lessons unlock in order, and the full flight after lesson 7', () => {
  let p = { done: {}, unlockAll: false };
  assert.ok(isUnlocked(p, 'powerUp'));
  assert.ok(!isUnlocked(p, 'preflight'));
  assert.equal(nextLesson(p).id, 'powerUp');
  p = completeLesson(p, 'powerUp', 0);
  assert.equal(p.done.powerUp, 1, 'a finished lesson counts at least one star');
  assert.ok(isUnlocked(p, 'preflight'));
  assert.ok(!isUnlocked(p, FULL_FLIGHT.id));
  for (const l of COURSE) if (l.id !== 'goAround') completeLesson(p, l.id, 2);
  assert.ok(isUnlocked(p, FULL_FLIGHT.id));
  assert.equal(nextLesson(p).id, 'goAround');
  assert.ok(isUnlocked({ done: {}, unlockAll: true }, 'approach'));
});

test('course: debrief puts each mistake on the step it happened in', () => {
  const run = startDrill(DRILLS[0], 'test');
  run.started = 100;
  run.stepTimes = [5, 12, 30];
  const log = [
    { t: 104, type: 'mistake', text: 'a' },
    { t: 120, type: 'mistake', text: 'b' },
    { t: 90, type: 'mistake', text: 'before the drill' },
  ];
  const rows = debrief(run, log);
  assert.deepEqual(rows[0].mistakes, ['a']);
  assert.deepEqual(rows[2].mistakes, ['b']);
  assert.equal(rows[1].took, 7);
  assert.equal(rows[3].took, null);
});

test('course: every coached mistake points at a real control key', () => {
  for (const [code, c] of Object.entries(COACH)) {
    assert.match(c.target, /^(ped|mcp|sw|cdu):/, code);
    assert.ok(c.why.length > 40, code);
  }
});
