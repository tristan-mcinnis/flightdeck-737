import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createAircraft, setSwitch, tick, press, knob, setFlapLever, acPowered, irsAligned, makeRunning } from '../js/sim/aircraft.js';
import { createCdu, cduKey, renderPage } from '../js/cdu/cdu.js';
import { programDemoRoute, placeOnRunway } from '../js/drills/presets.js';

const type = (s, cdu, text) => { for (const ch of text) cduKey(s, cdu, ch === ' ' ? 'SP' : ch); };
const enter = (s, cdu, text, lskKey) => { type(s, cdu, text); cduKey(s, cdu, lskKey); assert.equal(cdu.msg, null, `${text} -> ${lskKey}: ${cdu.msg}`); };

test('cold and dark to both engines running', () => {
  const s = createAircraft();
  assert.equal(acPowered(s), false);
  setSwitch(s, 'elec.bat', 'ON');
  setSwitch(s, 'apu.switch', 'START');
  assert.equal(s.sw['apu.switch'], 'ON', 'APU switch springs back to ON');
  tick(s, 25);
  assert.equal(s.apu.phase, 'running');
  setSwitch(s, 'elec.apuGen1', 'ON');
  setSwitch(s, 'elec.apuGen2', 'ON');
  tick(s, 0.2);
  assert.equal(acPowered(s), true);

  // IRS needs a position
  setSwitch(s, 'irs.left', 'NAV');
  setSwitch(s, 'irs.right', 'NAV');
  tick(s, 40);
  assert.equal(irsAligned(s), false, 'not aligned without position');
  const cdu = createCdu();
  cduKey(s, cdu, 'INIT REF');
  cduKey(s, cdu, 'LSKR6'); // POS INIT
  assert.equal(cdu.page, 'POSINIT');
  enter(s, cdu, 'QAAL', 'LSKL2');
  cduKey(s, cdu, 'LSKR2'); // copy airport position
  assert.match(cdu.sp, /^N47/);
  cduKey(s, cdu, 'LSKR4');
  assert.equal(cdu.msg, null);
  tick(s, 1);
  assert.equal(irsAligned(s), true);

  // engine start with packs on fails to reach 25%
  setSwitch(s, 'air.apuBleed', 'ON');
  setSwitch(s, 'air.packL', 'AUTO');
  setSwitch(s, 'air.packR', 'AUTO');
  setSwitch(s, 'eng.start2', 'GRD');
  tick(s, 20);
  assert.ok(s.eng[1].n2 < 25, `n2 ${s.eng[1].n2} with packs on`);
  setSwitch(s, 'air.packL', 'OFF');
  setSwitch(s, 'air.packR', 'OFF');
  tick(s, 15);
  assert.ok(s.eng[1].n2 >= 25, `n2 ${s.eng[1].n2} with packs off`);
  setSwitch(s, 'startLever2', 'IDLE');
  tick(s, 30);
  assert.equal(s.eng[1].running, true);
  assert.equal(s.sw['eng.start2'], 'OFF', 'starter cutout returns switch to OFF');
  assert.equal(s.log.filter((l) => l.type === 'mistake').length, 0);

  // early start lever is flagged
  setSwitch(s, 'eng.start1', 'GRD');
  tick(s, 2);
  setSwitch(s, 'startLever1', 'IDLE');
  assert.equal(s.log.filter((l) => l.type === 'mistake').length, 1);
  tick(s, 40);
  assert.equal(s.eng[0].running, true);

  setSwitch(s, 'elec.gen1', 'ON');
  setSwitch(s, 'elec.gen2', 'ON');
  tick(s, 0.2);
  assert.deepEqual(s.bus, ['GEN1', 'GEN2']);
  assert.equal(s.sw['elec.apuGen1'], 'OFF', 'APU gen drops off when engine gen takes the bus');
});

test('FMC preflight through the CDU', () => {
  const s = createAircraft();
  makeRunning(s);
  const cdu = createCdu();
  cduKey(s, cdu, 'RTE');
  enter(s, cdu, 'QAAL', 'LSKL1');
  enter(s, cdu, 'QBRK', 'LSKR1');
  enter(s, cdu, 'RW34', 'LSKL2');
  enter(s, cdu, 'TRN123', 'LSKR2');
  cduKey(s, cdu, 'DEP ARR');
  cduKey(s, cdu, 'LSKL1');
  assert.equal(cdu.page, 'DEP');
  cduKey(s, cdu, 'LSKL1'); // ALDR1
  cduKey(s, cdu, 'RTE');
  cduKey(s, cdu, 'NEXT PAGE');
  let pg = renderPage(s, cdu);
  assert.equal(pg.rows[0].l, 'ALDR1');
  enter(s, cdu, 'J58', 'LSKL2');
  enter(s, cdu, 'PIKAS', 'LSKR2');
  // arrival
  cduKey(s, cdu, 'DEP ARR');
  cduKey(s, cdu, 'LSKR2');
  cduKey(s, cdu, 'LSKL1'); // PIKA2
  cduKey(s, cdu, 'LSKR1'); // ILS01
  cduKey(s, cdu, 'LEGS');
  const legs = s.fmc.mod.legs.map((l) => l.ident);
  assert.deepEqual(legs, ['RW34', 'KELPY', 'TOFUS', 'MERLO', 'PIKAS', 'DOLLY', 'HAZEL', 'ELMRE', 'BIRKO', 'RW01', 'ROOKS']);
  cduKey(s, cdu, 'RTE');
  assert.equal(renderPage(s, cdu).exec, false);
  cduKey(s, cdu, 'LSKR6'); // ACTIVATE
  assert.equal(renderPage(s, cdu).exec, true);
  cduKey(s, cdu, 'EXEC');
  assert.ok(s.fmc.active);
  // perf init
  cduKey(s, cdu, 'INIT REF');
  assert.equal(cdu.page, 'PERFINIT');
  enter(s, cdu, '58.0', 'LSKL3');
  enter(s, cdu, '3.0', 'LSKL4');
  enter(s, cdu, '30', 'LSKL5');
  enter(s, cdu, 'FL240', 'LSKR1');
  assert.equal(renderPage(s, cdu).exec, true);
  cduKey(s, cdu, 'EXEC');
  assert.equal(s.fmc.perf.crzAlt, 24000);
  // takeoff ref
  cduKey(s, cdu, 'INIT REF');
  assert.equal(cdu.page, 'TAKEOFF');
  enter(s, cdu, '5', 'LSKL1');
  cduKey(s, cdu, 'LSKR1'); cduKey(s, cdu, 'LSKR2'); cduKey(s, cdu, 'LSKR3');
  assert.ok(s.fmc.takeoff.sel.v2 && s.fmc.takeoff.v2 > 130);

  // LEGS: discontinuity and direct-to behaviour
  pg = renderPage(s, cdu);
});

test('route discontinuity when en-route does not join the STAR', () => {
  const s = createAircraft();
  makeRunning(s);
  const cdu = createCdu();
  cduKey(s, cdu, 'RTE');
  enter(s, cdu, 'QAAL', 'LSKL1');
  enter(s, cdu, 'QBRK', 'LSKR1');
  cduKey(s, cdu, 'NEXT PAGE');
  enter(s, cdu, 'MERLO', 'LSKR1');
  cduKey(s, cdu, 'DEP ARR');
  cduKey(s, cdu, 'LSKR2');
  cduKey(s, cdu, 'LSKL1'); // PIKA2 starts at PIKAS
  const ids = s.fmc.mod.legs.map((l) => l.ident);
  assert.deepEqual(ids.slice(0, 4), ['QAAL', 'MERLO', 'DISCO', 'PIKAS']);
  // close it: copy PIKAS into the disco box
  cduKey(s, cdu, 'LEGS');
  cduKey(s, cdu, 'LSKL3'); // PIKAS -> scratchpad
  assert.equal(cdu.sp, 'PIKAS');
  cduKey(s, cdu, 'LSKL2'); // into the box
  assert.deepEqual(s.fmc.mod.legs.map((l) => l.ident).slice(0, 3), ['QAAL', 'MERLO', 'PIKAS']);
});

test('takeoff, LNAV/VNAV climb, autopilot, heading and altitude changes', () => {
  const s = createAircraft();
  makeRunning(s);
  programDemoRoute(s);
  placeOnRunway(s, 'QAAL', '34');
  setFlapLever(s, 5);
  tick(s, 15);
  press(s, 'mcp.fdL'); press(s, 'mcp.fdR'); press(s, 'mcp.atArm');
  knob(s, 'spd', s.fmc.takeoff.v2 - 100);
  knob(s, 'hdg', 340); knob(s, 'alt', 10000);
  press(s, 'mcp.lnav'); press(s, 'mcp.vnav');
  assert.ok(s.af.lnavArm && s.af.vnavArm);
  setSwitch(s, 'parkBrake', 'RELEASED');
  press(s, 'toga');
  assert.equal(s.af.thr, 'N1');
  assert.equal(s.af.pitch, 'TO/GA');
  tick(s, 60);
  assert.equal(s.ac.onGround, false, 'airborne');
  assert.equal(s.alerts.has('TAKEOFF CONFIG'), false);
  setSwitch(s, 'gear', 'UP');
  tick(s, 20);
  assert.equal(s.af.roll, 'LNAV');
  assert.equal(s.af.pitch, 'VNAV SPD');
  press(s, 'mcp.cmdA');
  assert.equal(s.mcp.cmdA, true);
  // retract flaps on schedule
  for (const f of [1, 0]) { tick(s, 15); setFlapLever(s, f); }
  tick(s, 200);
  assert.ok(Math.abs(s.ac.alt - 10000) < 60, `level at MCP alt, got ${s.ac.alt}`);
  assert.equal(s.af.pitch, 'VNAV ALT');
  assert.equal(s.log.filter((l) => l.type === 'mistake').length, 0, JSON.stringify(s.log.filter((l) => l.type === 'mistake')));
  // ATC: turn left heading 270
  setMcp(s, 'hdg', 270);
  press(s, 'mcp.hdgSel');
  tick(s, 90);
  assert.ok(Math.abs(s.ac.hdg - 270) < 2, `hdg ${s.ac.hdg}`);
  // climb FL150 with LVL CHG
  knob(s, 'alt', 5000);
  press(s, 'mcp.lvlChg');
  assert.equal(s.af.thr, 'N1');
  tick(s, 300);
  assert.ok(Math.abs(s.ac.alt - 15000) < 60, `alt ${s.ac.alt}`);
  assert.equal(s.af.pitch, 'ALT HOLD');
  // descend with V/S
  knob(s, 'alt', -3000);
  press(s, 'mcp.vs');
  knob(s, 'vs', -1500);
  tick(s, 200);
  assert.ok(Math.abs(s.ac.alt - 12000) < 60, `alt ${s.ac.alt}`);
});

test('ILS approach captures LOC and G/S and lands with dual autopilot', async () => {
  const { loadPreset } = await import('../js/drills/presets.js');
  const s = createAircraft();
  loadPreset(s, 'approach');
  knob(s, 'crsL', 10 - s.mcp.crsL);
  press(s, 'mcp.app');
  press(s, 'mcp.cmdB');
  assert.ok(s.mcp.cmdA && s.mcp.cmdB, 'dual autopilot with APP armed');
  for (let i = 0; i < 200 && s.af.roll !== 'VOR/LOC'; i++) tick(s, 2);
  assert.equal(s.af.roll, 'VOR/LOC');
  for (let i = 0; i < 120 && !s.ac.onGround; i++) {
    if (s.af.pitch === 'G/S') { setFlapLever(s, 30); setSwitch(s, 'gear', 'DN'); }
    tick(s, 5);
  }
  assert.equal(s.ac.onGround, true, `landed; alt ${s.ac.alt} pitch ${s.af.pitch}`);
  const td = s.log.find((l) => l.type === 'touchdown');
  assert.ok(td.vs > -700, `touchdown ${td.vs}`);
});

function setMcp(s, id, v) { knob(s, id, v - s.mcp[id]); }
