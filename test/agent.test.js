// The agent API (window.fd737 in the browser) flies a drill with act().

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createAircraft } from '../js/sim/aircraft.js';
import { createCdu } from '../js/cdu/cdu.js';
import { loadPreset } from '../js/drills/presets.js';
import { startDrill } from '../js/drills/drills.js';
import { createShell } from '../js/app/shell.js';
import { createAgentApi } from '../js/app/agent.js';

function headlessApp() {
  const app = { run: null, ui: { visited: new Set() }, shell: createShell() };
  app.start = (d, mode) => {
    app.s = createAircraft(); loadPreset(app.s, d.preset);
    app.cdu = createCdu(); app.ui.cdu = app.cdu; app.ui.visited = new Set();
    app.run = startDrill(d, mode);
    app.shell.send('session', 'START_DRILL'); app.shell.send('overlay', 'CLOSE');
  };
  app.free = (p) => { app.s = createAircraft(); loadPreset(app.s, p); app.cdu = createCdu(); app.ui.cdu = app.cdu; app.run = null; };
  app.free('coldDark');
  return Object.assign(app, createAgentApi(app));
}

test('agent: describe() is plain JSON with every machine', () => {
  const app = headlessApp();
  const d = app.describe();
  JSON.stringify(d);
  for (const k of ['apu', 'irsL', 'eng1', 'flight', 'route', 'scratchpad', 'overlay', 'clock', 'view']) assert.ok(d.machines[k]?.state, k);
  assert.equal(d.machines.apu.state, 'off');
  assert.equal(d.cdu.rows.length, 6);
});

test('agent: act() flies the power-up drill by following describe()', () => {
  const app = headlessApp();
  let d = app.act({ drill: 'powerUp', mode: 'test' });
  assert.equal(d.drill.step.n, 1);
  // what an agent would do for each step target
  const plan = {
    'sw:elec.bat': { switch: 'elec.bat', value: 'ON' },
    'sw:elec.stbyPwr': { switch: 'elec.stbyPwr', value: 'AUTO' },
    'sw:apu.switch': { switch: 'apu.switch', value: 'START' },
    'sw:emerExit': { switch: 'emerExit', value: 'ARMED' },
    'sw:lt.position': { switch: 'lt.position', value: 'STEADY' },
    'sw:irs.left': { switch: 'irs.left', value: 'NAV' },
    'sw:irs.right': { switch: 'irs.right', value: 'NAV' },
    'cdu:INIT REF': { cdu: ['INIT REF', 'LSKR6'] },
  };
  for (let guard = 0; guard < 100 && d.drill.step; guard++) {
    const st = d.drill.step;
    if (st.wait) { d = app.act({ wait: 5 }); continue; }
    if (st.text.startsWith('Both APU GEN')) { app.act({ switch: 'elec.apuGen1', value: 'ON' }); app.act({ switch: 'elec.apuGen2', value: 'ON' }); d = app.act({ wait: 1 }); continue; }
    if (st.target === 'cdu:LSKL2') { app.act({ cdu: 'QAAL' }); app.act({ cdu: ['LSKL2'] }); d = app.act({ wait: 0.5 }); continue; }
    if (st.target === 'cdu:LSKR4') { d = app.act({ cdu: ['LSKR2', 'LSKR4'] }); assert.equal(d.cdu.scratchpad, '', JSON.stringify(d.cdu)); continue; }
    const a = plan[st.target];
    assert.ok(a, `no plan for ${st.target}`);
    app.act(a);
    d = app.act({ wait: 0.5 }); // in the browser the loop keeps time running between actions
  }
  assert.equal(d.machines.drill.state, 'finished', JSON.stringify(d.drill.step));
  assert.equal(d.drill.score.errs, 0);
  assert.equal(d.machines.apu.state, 'running');
  assert.ok(['aligned', 'nav'].includes(d.machines.irsL.state));
  assert.ok(d.recent.some((e) => e.machine === 'apu' && e.to === 'running'));
});

test('agent: bad actions explain themselves', () => {
  const app = headlessApp();
  assert.match(app.act({ drill: 'nope' }).error, /one of powerUp/);
  assert.match(app.act({ send: 'clock', event: 'RESUME' }).error, /allowed/);
  assert.match(app.act({ switch: 'nope', value: 1 }).error, /unknown switch/);
});
