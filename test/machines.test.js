// The state machine helper and every table in js/core/machines.js.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { machine, send, allMachines, transitionTable } from '../js/core/machine.js';
import '../js/core/machines.js';
import { APU, ROUTE, CLOCK, SCRATCHPAD } from '../js/core/machines.js';
import { createShell } from '../js/app/shell.js';

test('machine: next, guard, events', () => {
  const m = machine({ id: 't1', initial: 'a', states: { a: { on: { GO: { target: 'b', guard: (c) => c.ok } } }, b: { on: {} } } });
  assert.equal(m.next('a', 'GO', { ok: true }), 'b');
  assert.equal(m.next('a', 'GO', { ok: false }), null);
  assert.equal(m.next('b', 'GO', {}), null);
  assert.deepEqual(m.events('a', { ok: false }), []);
  const h = { st: 'a' };
  let seen = null;
  assert.equal(send(m, h, 'st', 'GO', { ok: true }, (f, t, e) => { seen = [f, t, e]; }), true);
  assert.deepEqual(seen, ['a', 'b', 'GO']);
});

test('machine: rejects a table that points at a missing state', () => {
  assert.throws(() => machine({ id: 't2', initial: 'a', states: { a: { on: { GO: 'nowhere' } } } }), /not a state/);
});

test('every machine: all states reachable from initial, labels present', () => {
  for (const m of allMachines()) {
    if (m.id.startsWith('t')) continue;
    const seen = new Set([m.initial]);
    const todo = [m.initial];
    while (todo.length) {
      const st = todo.pop();
      for (const t of Object.values(m.def.states[st].on ?? {})) {
        const to = typeof t === 'string' ? t : t.target;
        if (!seen.has(to)) { seen.add(to); todo.push(to); }
      }
    }
    assert.deepEqual([...seen].sort(), [...m.states].sort(), `${m.id}: unreachable states`);
    for (const [k, st] of Object.entries(m.def.states)) assert.ok(st.label, `${m.id}.${k} has no label`);
    assert.match(transitionTable(m), /\| from \| event \|/);
  }
});

test('APU needs battery power to start', () => {
  assert.equal(APU.next('off', 'START', { dc: false }), null);
  assert.equal(APU.next('off', 'START', { dc: true }), 'starting');
});

test('ROUTE: ACTIVATE needs origin and destination', () => {
  assert.equal(ROUTE.next('draft', 'ACTIVATE', { complete: false }), null);
  assert.equal(ROUTE.next('draft', 'ACTIVATE', { complete: true }), 'pending');
  assert.equal(ROUTE.next('active', 'EXEC', {}), null);
});

test('SCRATCHPAD: no typing over a message or DELETE', () => {
  assert.equal(SCRATCHPAD.next('message', 'CHAR'), null);
  assert.equal(SCRATCHPAD.next('delete', 'CHAR'), null);
  assert.equal(SCRATCHPAD.next('entry', 'DEL'), null);
});

test('shell: the picker holds the clock, your own pause survives it', () => {
  const sh = createShell();
  assert.equal(sh.state.clock, CLOCK.initial);
  assert.equal(sh.speed, 0);
  sh.send('overlay', 'CLOSE');
  assert.equal(sh.state.clock, 'running');
  sh.setRate(4);
  assert.equal(sh.speed, 4);
  sh.send('overlay', 'OPEN');
  assert.equal(sh.state.clock, 'held');
  sh.setRate(2); // speed buttons do not run the sim behind the picker
  assert.equal(sh.state.clock, 'held');
  sh.send('overlay', 'CLOSE');
  sh.send('clock', 'PAUSE');
  sh.send('overlay', 'OPEN');
  sh.send('overlay', 'CLOSE');
  assert.equal(sh.state.clock, 'paused');
  assert.equal(sh.send('clock', 'TOGGLE'), true);
  assert.equal(sh.speed, 2);
});
