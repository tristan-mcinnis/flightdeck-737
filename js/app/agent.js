// Agent and test API, exposed as window.fd737 in the browser.
//
//   fd737.describe()            what is true now, as plain JSON
//   fd737.act({ ... })          do one thing a pilot could do, then describe()
//   fd737.machines()            every state machine table
//
// act() uses the same functions the controls call, so an agent that can only
// run JavaScript in the page can fly every drill. No DOM is needed except for
// { click }, which clicks the element with that data-target.

import { setSwitch, press, knob, setMcpValue, setFlapLever, tick } from '../sim/aircraft.js';
import { allSwitches } from '../sim/controls.js';
import { cduKey, renderPage, spState } from '../cdu/cdu.js';
import { DRILLS, updateDrill, showHint, drillScore } from '../drills/drills.js';
import { PRESETS } from '../drills/presets.js';
import { allMachines } from '../core/machine.js';
import { APU, IRS, ENGINE, FLIGHT, ROUTE, SCRATCHPAD, DRILL, HINT } from '../core/machines.js';

const SWITCHES = allSwitches();
const cellText = (c) => (c == null ? '' : typeof c === 'string' ? c : c.t ?? '');
const m = (machine, state) => ({ state, label: machine.def.states[state]?.label ?? state, events: Object.keys(machine.def.states[state]?.on ?? {}) });

// Plain-JSON snapshot of the sim, the drill and the shell.
export function describeApp(app) {
  const { s, cdu, run } = app;
  const pg = renderPage(s, cdu);
  const step = run && run.status !== 'finished' ? run.drill.steps[run.index] : null;
  const machines = {
    apu: m(APU, s.apu.phase),
    irsL: m(IRS, s.irs[0].phase),
    irsR: m(IRS, s.irs[1].phase),
    eng1: m(ENGINE, s.eng[0].phase),
    eng2: m(ENGINE, s.eng[1].phase),
    flight: m(FLIGHT, s.flight),
    route: m(ROUTE, s.fmc.route),
    scratchpad: m(SCRATCHPAD, spState(cdu)),
  };
  if (run) {
    machines.drill = m(DRILL, run.status);
    machines.hint = m(HINT, run.hint);
  }
  if (app.shell) {
    for (const [id, st] of Object.entries(app.shell.state)) {
      const mm = allMachines().find((x) => x.id === id);
      machines[id] = m(mm, st);
    }
  }
  return {
    t: Math.round(s.t * 10) / 10,
    machines,
    drill: run && {
      id: run.drill.id,
      title: run.drill.title,
      mode: run.mode,
      step: step && {
        n: run.index + 1,
        of: run.drill.steps.length,
        text: step.text,
        hint: step.hint,
        target: step.target,
        wait: !!step.wait,
      },
      score: run.status === 'finished' ? drillScore(run, s) : null,
    },
    aircraft: {
      alt: Math.round(s.ac.alt), ias: Math.round(s.ac.ias), hdg: Math.round(s.ac.hdg), vs: Math.round(s.ac.vs),
      onGround: s.ac.onGround, flaps: s.flapLever, gear: s.sw.gear, bus: s.bus,
      n1: s.eng.map((e) => Math.round(e.n1)), n2: s.eng.map((e) => Math.round(e.n2)),
    },
    fma: { ...s.af },
    mcp: { ...s.mcp },
    cdu: {
      page: cdu.page,
      title: cellText(pg.title),
      pageNo: pg.page,
      rows: pg.rows.map((r) => ({ lt: cellText(r.lt), l: cellText(r.l), rt: cellText(r.rt), r: cellText(r.r) })),
      scratchpad: pg.sp,
      exec: pg.exec,
    },
    recent: s.log.filter((l) => l.type === 'state' || l.type === 'mistake').slice(-12),
  };
}

// One action. Returns describeApp() afterwards, or { error } when the action
// is not understood. Supported shapes:
//   { switch: 'elec.bat', value: 'ON' }     overhead and pedestal switches
//   { press: 'mcp.lnav' }                   MCP buttons, 'toga', 'apDisconnect'
//   { mcp: 'spd', value: 220 }              MCP windows: spd, hdg, alt, vs, crsL, crsR
//   { knob: 'hdg', delta: 10 }
//   { flaps: 5 }
//   { cdu: 'QAAL' } or { cdu: ['INIT REF', 'LSKL2'] }   type text, or press keys
//   { click: 'sw:elec.bat' }                click the element with that data-target
//   { drill: 'powerUp', mode: 'learn' }     start a drill
//   { free: 'coldDark' }                    free practice from a preset
//   { send: 'clock', event: 'PAUSE' }       shell machines: overlay, session, clock, view
//   { hint: true }                          show the hint in Test mode
//   { wait: 5 }                             run the sim for 5 seconds (even if paused)
export function actApp(app, a) {
  const s = app.s;
  const err = (error) => ({ error, describe: describeApp(app) });
  if (a.switch) {
    if (!SWITCHES[a.switch]) return err(`unknown switch ${a.switch}`);
    setSwitch(s, a.switch, a.value);
  } else if (a.press) press(s, a.press);
  else if (a.mcp) setMcpValue(s, a.mcp, a.value);
  else if (a.knob) knob(s, a.knob, a.delta);
  else if (a.flaps != null) setFlapLever(s, a.flaps);
  else if (a.cdu != null) {
    const keys = Array.isArray(a.cdu) ? a.cdu : [...String(a.cdu)].map((ch) => (ch === ' ' ? 'SP' : ch));
    for (const k of keys) cduKey(s, app.cdu, k);
  } else if (a.click) {
    const el = globalThis.document?.querySelector(`[data-target="${a.click}"]`);
    if (!el) return err(`no element with data-target ${a.click}`);
    (el.querySelector('button, .knob') ?? el).click();
  } else if (a.drill) {
    const d = DRILLS.find((x) => x.id === a.drill);
    if (!d) return err(`unknown drill ${a.drill}; one of ${DRILLS.map((x) => x.id).join(', ')}`);
    app.start(d, a.mode === 'test' ? 'test' : 'learn');
  } else if (a.free) {
    if (!PRESETS[a.free]) return err(`unknown preset ${a.free}; one of ${Object.keys(PRESETS).join(', ')}`);
    app.free(a.free);
  } else if (a.send) {
    if (!app.shell) return err('no shell');
    if (!app.shell.send(a.send, a.event)) return err(`${a.send} ignored ${a.event} in state ${app.shell.state[a.send]}; allowed: ${app.shell.events(a.send).join(', ')}`);
  } else if (a.hint) {
    if (!app.run || !showHint(app.run)) return err('no hint to show (Test mode only, once per step)');
  } else if (a.wait != null) {
    for (let i = 0; i < a.wait * 10; i++) {
      tick(s, 0.1);
      app.ui.visited.add(app.cdu.page);
      if (app.run) updateDrill(app.run, s, app.ui);
    }
  } else return err(`unknown action ${JSON.stringify(a)}`);
  // let the drill notice what just happened
  if (app.run) { app.ui.visited.add(app.cdu.page); updateDrill(app.run, s, app.ui); }
  return describeApp(app);
}

export function createAgentApi(app) {
  return {
    describe: () => describeApp(app),
    act: (a) => actApp(app, a),
    machines: () => allMachines().map((x) => ({ id: x.id, initial: x.initial, states: Object.fromEntries(Object.entries(x.def.states).map(([k, st]) => [k, { label: st.label, on: Object.fromEntries(Object.entries(st.on ?? {}).map(([ev, t]) => [ev, typeof t === 'string' ? t : `${t.target} (if ${t.note ?? 'guard'})`])) }])) })),
    drills: () => DRILLS.map((d) => ({ id: d.id, title: d.title, preset: d.preset, steps: d.steps.length })),
  };
}
