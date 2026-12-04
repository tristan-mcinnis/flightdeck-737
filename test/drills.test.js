// Plays every drill to the end with a scripted pilot, so each step is
// proven reachable and the step checks match what the controls do.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createAircraft, tick, setSwitch, cycleSwitch, press, knob, setFlapLever, setMcpValue } from '../js/sim/aircraft.js';
import { createCdu, cduKey } from '../js/cdu/cdu.js';
import { loadPreset } from '../js/drills/presets.js';
import { DRILLS, startDrill, updateDrill, drillScore } from '../js/drills/drills.js';

function setup(id) {
  const drill = DRILLS.find((d) => d.id === id);
  const s = createAircraft();
  loadPreset(s, drill.preset);
  const cdu = createCdu();
  const ui = { cdu, visited: new Set() };
  const run = startDrill(drill, 'test');
  const step = (sec = 0.2) => {
    for (let i = 0; i < sec * 10; i++) {
      tick(s, 0.1);
      ui.visited.add(cdu.page);
      updateDrill(run, s, ui);
    }
  };
  const key = (k) => { cduKey(s, cdu, k); ui.visited.add(cdu.page); step(0.1); };
  const type = (t, lsk) => { for (const ch of t) cduKey(s, cdu, ch); key(lsk); assert.equal(cdu.msg, null, `${t}->${lsk}: ${cdu.msg}`); };
  const sw = (id2, v) => { setSwitch(s, id2, v); step(0.1); };
  const cur = () => drill.steps[run.index]?.text ?? 'DONE';
  return { drill, s, cdu, ui, run, step, key, type, sw, cur };
}

function finish(t) {
  assert.ok(t.run.finished, `stuck at "${t.cur()}"`);
  const r = drillScore(t.run, t.s);
  assert.equal(r.errs, 0, JSON.stringify(t.s.log.filter((l) => l.type === 'mistake')));
}

test('drill: power up', () => {
  const t = setup('powerUp');
  t.sw('elec.bat', 'ON');
  t.sw('apu.switch', 'START');
  t.sw('emerExit', 'ARMED');
  t.sw('lt.position', 'STEADY');
  t.step(22);
  t.sw('elec.apuGen1', 'ON'); t.sw('elec.apuGen2', 'ON');
  t.sw('irs.left', 'NAV'); t.sw('irs.right', 'NAV');
  t.key('INIT REF'); t.key('LSKR6');
  t.type('QAAL', 'LSKL2');
  t.key('LSKR2'); t.key('LSKR4');
  t.step(32);
  finish(t);
});

test('drill: overhead preflight', () => {
  const t = setup('preflight');
  t.sw('yawDamper', 'ON');
  for (const id of ['fuel.lFwd', 'fuel.lAft', 'fuel.rFwd', 'fuel.rAft', 'heat.winLSide', 'heat.winLFwd', 'heat.winRFwd', 'heat.winRSide', 'hyd.elec1', 'hyd.elec2']) t.sw(id, 'ON');
  t.sw('sign.noSmoke', 'ON'); t.sw('sign.belts', 'ON');
  t.sw('press.fltAlt', 24000); t.sw('press.landAlt', 200);
  t.step(1);
  finish(t);
});

test('drill: program the FMC', () => {
  const t = setup('fmc');
  t.key('RTE');
  t.type('QAAL', 'LSKL1'); t.type('QBRK', 'LSKR1'); t.type('RW34', 'LSKL2'); t.type('TRN123', 'LSKR2');
  t.key('DEP ARR'); t.key('LSKL1'); t.key('LSKL1');
  t.key('RTE'); t.key('NEXT PAGE');
  t.type('J58', 'LSKL2'); t.type('PIKAS', 'LSKR2');
  t.key('DEP ARR'); t.key('LSKR2'); t.key('LSKL1'); t.key('LSKR1');
  t.key('LEGS');
  t.key('RTE'); t.key('LSKR6'); t.key('EXEC');
  t.key('INIT REF');
  t.type('58.0', 'LSKL3'); t.type('3.0', 'LSKL4'); t.type('30', 'LSKL5'); t.type('FL240', 'LSKR1'); t.key('EXEC');
  t.key('N1 LIMIT'); t.key('LSKL2');
  t.key('LSKR6');
  t.type('5', 'LSKL1');
  t.key('LSKR1'); t.key('LSKR2'); t.key('LSKR3');
  t.step(0.5);
  finish(t);
});

test('drill: engine start', () => {
  const t = setup('engineStart');
  t.sw('lt.anticoll', 'ON');
  t.sw('air.packL', 'OFF'); t.sw('air.packR', 'OFF');
  t.sw('hyd.elec1', 'ON'); t.sw('hyd.elec2', 'ON');
  for (const n of [2, 1]) {
    t.sw(`eng.start${n}`, 'GRD');
    t.step(12);
    assert.ok(t.s.eng[n - 1].n2 >= 25, `n2 ${t.s.eng[n - 1].n2}`);
    t.sw(`startLever${n}`, 'IDLE');
    t.step(30);
  }
  t.sw('elec.gen1', 'ON'); t.sw('elec.gen2', 'ON');
  t.sw('heat.probeA', 'ON'); t.sw('heat.probeB', 'ON');
  t.sw('air.packL', 'AUTO'); t.sw('air.packR', 'AUTO');
  t.sw('air.apuBleed', 'OFF');
  t.sw('apu.switch', 'OFF');
  t.step(1);
  finish(t);
});

test('drill: takeoff', () => {
  const t = setup('takeoff');
  const { s } = t;
  setFlapLever(s, 5);
  press(s, 'mcp.fdL'); press(s, 'mcp.fdR'); press(s, 'mcp.atArm');
  setMcpValue(s, 'spd', s.fmc.takeoff.v2); setMcpValue(s, 'hdg', 340); setMcpValue(s, 'alt', 10000);
  press(s, 'mcp.lnav'); press(s, 'mcp.vnav');
  t.sw('autobrake', 'RTO');
  t.sw('eng.start1', 'CONT'); t.sw('eng.start2', 'CONT');
  t.sw('lt.landL', 'ON'); t.sw('lt.landR', 'ON'); t.sw('lt.position', 'STROBE&STEADY');
  t.sw('xpdr', 'TA/RA');
  t.step(10);
  t.sw('parkBrake', 'RELEASED');
  press(s, 'toga');
  for (let i = 0; i < 120 && s.ac.onGround; i++) t.step(1);
  t.step(2);
  t.sw('gear', 'UP');
  t.step(12);
  press(s, 'mcp.cmdA');
  t.step(12);
  setFlapLever(s, 1);
  t.step(15);
  setFlapLever(s, 0);
  t.step(10);
  t.sw('gear', 'OFF');
  t.step(300);
  finish(t);
});

test('drill: ATC in cruise', () => {
  const t = setup('atc');
  const { s } = t;
  setMcpValue(s, 'hdg', 300); press(s, 'mcp.hdgSel'); t.step(3);
  setMcpValue(s, 'alt', 20000); press(s, 'mcp.lvlChg'); t.step(3);
  setMcpValue(s, 'spd', 250); t.step(200);
  t.key('LEGS');
  for (const ch of 'PIKAS') cduKey(s, t.cdu, ch);
  t.key('LSKL1'); t.key('EXEC');
  press(s, 'mcp.lnav'); t.step(5);
  setMcpValue(s, 'alt', 22000); press(s, 'mcp.vnav'); t.step(2);
  finish(t);
});

test('drill: ILS approach and landing', () => {
  const t = setup('approach');
  const { s } = t;
  t.key('INIT REF'); t.key('LSKR2'); t.key('LSKR4');
  setMcpValue(s, 'crsL', 10); setMcpValue(s, 'crsR', 10);
  press(s, 'mcp.app'); press(s, 'mcp.cmdB');
  setMcpValue(s, 'spd', 180); setFlapLever(s, 10);
  for (let i = 0; i < 300 && s.af.roll !== 'VOR/LOC'; i++) t.step(1);
  t.sw('gear', 'DN'); t.step(3); setFlapLever(s, 15); setMcpValue(s, 'spd', 160);
  t.sw('speedbrake', 'ARMED');
  for (let i = 0; i < 300 && s.af.pitch !== 'G/S'; i++) t.step(1);
  setFlapLever(s, 30); setMcpValue(s, 'spd', s.fmc.approach.vref + 5);
  setMcpValue(s, 'alt', 4000);
  t.sw('autobrake', '2');
  for (let i = 0; i < 400 && s.flight !== 'landed'; i++) t.step(1);
  t.step(1);
  finish(t);
});

test('drill: go-around', () => {
  const t = setup('goAround');
  const { s } = t;
  t.step(2);
  press(s, 'toga'); t.step(1);
  setFlapLever(s, 15); t.step(3);
  t.sw('gear', 'UP');
  for (let i = 0; i < 60 && s.ac.alt < s.ac.fieldElev + 500; i++) t.step(1);
  press(s, 'mcp.lnav'); t.step(2);
  press(s, 'mcp.lvlChg'); t.step(5);
  setFlapLever(s, 5); t.step(15); setFlapLever(s, 1);
  t.step(200);
  finish(t);
});

// Silence unused import warnings in some editors
void cycleSwitch; void knob;
