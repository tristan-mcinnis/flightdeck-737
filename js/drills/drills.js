// Drills: short, scored practice runs. Each step says what to do, which
// control to look at (for highlighting in Learn mode) and how to tell it is
// done. Flows are simplified from public 737NG normal procedures; check your
// simulator's own checklist for the full version.

import { send } from '../core/machine.js';
import { DRILL, HINT } from '../core/machines.js';
import { apuAvailable, acPowered, irsAligned, agl, targetSpeed } from '../sim/aircraft.js';

const on = (id) => (s) => s.sw[id] === 'ON';
const is = (id, v) => (s) => s.sw[id] === v;
const all = (...fns) => (s) => fns.every((f) => f(s));
const cdu = (page) => ({ view: 'main', target: `cdu`, page });

// target: element key the UI highlights. ids starting with "sw:" are
// overhead/pedestal switches, "mcp:" MCP controls, "cdu:" CDU keys,
// "ped:" pedestal levers.

export const DRILLS = [
  {
    id: 'powerUp',
    title: 'Power up from cold and dark',
    blurb: 'Battery, APU, generators, IRS. The first five minutes of every flight.',
    preset: 'coldDark',
    par: 150,
    steps: [
      { text: 'Battery switch ON', hint: 'Overhead, ELECTRICAL panel. BAT is guarded.', target: 'sw:elec.bat', done: on('elec.bat') },
      { text: 'Check STANDBY POWER in AUTO', hint: 'Next to the battery switch. It should already be in AUTO.', target: 'sw:elec.stbyPwr', done: is('elec.stbyPwr', 'AUTO') },
      { text: 'APU switch to START', hint: 'APU panel. Turn to START; it springs back to ON.', target: 'sw:apu.switch', done: (s) => s.apu.phase !== 'off' },
      { text: 'Emergency exit lights ARMED', hint: 'SIGNS panel. Do this while the APU spools up.', target: 'sw:emerExit', done: is('emerExit', 'ARMED') },
      { text: 'Position lights STEADY', hint: 'LIGHTS panel, POSITION switch.', target: 'sw:lt.position', done: is('lt.position', 'STEADY') },
      { text: 'Wait for APU GEN OFF BUS (blue)', hint: 'The APU takes about 20 seconds here. Watch the blue light.', target: 'sw:elec.apuGen1', done: apuAvailable, wait: true },
      { text: 'Both APU GEN switches ON', hint: 'ELECTRICAL panel. Both APU GEN switches.', target: 'sw:elec.apuGen1', done: (s) => s.bus[0] === 'APU' && s.bus[1] === 'APU' },
      { text: 'Left IRS to NAV', hint: 'IRS panel. Click until NAV (it passes ALIGN).', target: 'sw:irs.left', done: is('irs.left', 'NAV') },
      { text: 'Right IRS to NAV', hint: 'IRS panel.', target: 'sw:irs.right', done: is('irs.right', 'NAV') },
      { text: 'CDU: INIT REF, then POS INIT', hint: 'Press INIT REF on the CDU. From IDENT press POS INIT> (LSK 6R).', target: 'cdu:INIT REF', done: (s, ui) => ui.cdu.page === 'POSINIT' },
      { text: 'Enter REF AIRPORT QAAL', hint: 'Type QAAL, then press LSK 2L.', target: 'cdu:LSKL2', done: (s) => s.fmc.posInit.refAirport === 'QAAL' },
      { text: 'Set IRS position', hint: 'Press LSK 2R to copy the airport position to the scratchpad, then LSK 4R.', target: 'cdu:LSKR4', done: (s) => s.fmc.posInit.irsPosSet },
      { text: 'Wait for IRS alignment (ALIGN lights out)', hint: 'Fast alignment here: about 30 seconds.', target: 'sw:irs.left', done: irsAligned, wait: true },
    ],
  },
  {
    id: 'preflight',
    title: 'Overhead preflight',
    blurb: 'Fuel, hydraulics, heat, signs, pressurization. Left to right, top to bottom.',
    preset: 'powered',
    par: 120,
    steps: [
      { text: 'Yaw damper ON', target: 'sw:yawDamper', done: on('yawDamper') },
      { text: 'Fuel pumps: 4 main tank pumps ON', hint: 'Centre tank is empty: leave CTR L and CTR R OFF.', target: 'sw:fuel.lFwd',
        done: all(on('fuel.lFwd'), on('fuel.lAft'), on('fuel.rFwd'), on('fuel.rAft')) },
      { text: 'Centre pumps stay OFF (no centre fuel)', target: 'sw:fuel.ctrL', done: all(is('fuel.ctrL', 'OFF'), is('fuel.ctrR', 'OFF')) },
      { text: 'Window heat: all 4 ON', target: 'sw:heat.winLSide',
        done: all(on('heat.winLSide'), on('heat.winLFwd'), on('heat.winRFwd'), on('heat.winRSide')) },
      { text: 'Hydraulics: both ELEC pumps ON', hint: 'ELEC 2 (system A) and ELEC 1 (system B). Engine pumps stay ON.', target: 'sw:hyd.elec2',
        done: all(on('hyd.elec1'), on('hyd.elec2'), on('hyd.eng1'), on('hyd.eng2')) },
      { text: 'NO SMOKING and FASTEN BELTS ON', target: 'sw:sign.belts', done: all(is('sign.noSmoke', 'ON'), is('sign.belts', 'ON')) },
      { text: 'Packs AUTO, APU BLEED ON, isolation AUTO', target: 'sw:air.packL',
        done: all(is('air.packL', 'AUTO'), is('air.packR', 'AUTO'), on('air.apuBleed'), is('air.isol', 'AUTO')) },
      { text: 'FLT ALT 24000 (cruise FL240)', hint: 'PRESSURIZATION panel, + button in steps of 1000.', target: 'sw:press.fltAlt', done: (s) => s.sw['press.fltAlt'] === 24000 },
      { text: 'LAND ALT 200 (QBRK elevation)', target: 'sw:press.landAlt', done: (s) => s.sw['press.landAlt'] === 200 },
    ],
  },
  {
    id: 'fmc',
    title: 'Program the FMC',
    blurb: 'Route QAAL to QBRK: RTE, DEP/ARR, airway, ACTIVATE, PERF INIT, TAKEOFF REF.',
    preset: 'powered',
    par: 240,
    briefing: 'Flight TRN123 from QAAL runway 34 to QBRK. SID ALDR1, then J58 to PIKAS, STAR PIKA2, ILS 01. ZFW 58.0, reserves 3.0, cost index 30, cruise FL240. Takeoff flaps 5.',
    steps: [
      { text: 'RTE page: ORIGIN QAAL', hint: 'Press RTE. Type QAAL, LSK 1L.', target: 'cdu:LSKL1', done: (s) => plan(s)?.origin === 'QAAL' },
      { text: 'DEST QBRK', hint: 'Type QBRK, LSK 1R.', target: 'cdu:LSKR1', done: (s) => plan(s)?.dest === 'QBRK' },
      { text: 'RUNWAY RW34', hint: 'Type 34 or RW34, LSK 2L.', target: 'cdu:LSKL2', done: (s) => plan(s)?.depRwy === '34' },
      { text: 'FLT NO TRN123', hint: 'Type TRN123, LSK 2R.', target: 'cdu:LSKR2', done: (s) => plan(s)?.fltNo === 'TRN123' },
      { text: 'DEP ARR: select SID ALDR1', hint: 'DEP ARR key, <DEP (LSK 1L), then ALDR1 on the left.', target: 'cdu:DEP ARR', done: (s) => plan(s)?.sid === 'ALDR1' },
      { text: 'RTE page 2: VIA J58 TO PIKAS', hint: 'RTE, NEXT PAGE. Type J58 into the VIA dashes (left), then PIKAS into TO (right).',
        target: 'cdu:NEXT PAGE', done: (s) => plan(s)?.segments.some((g) => g.via === 'J58' && g.to === 'PIKAS') },
      { text: 'DEP ARR: QBRK ARR, STAR PIKA2 and ILS01', hint: 'DEP ARR, then QBRK ARR> (LSK 2R). PIKA2 on the left, ILS01 on the right.',
        target: 'cdu:DEP ARR', done: (s) => plan(s)?.star === 'PIKA2' && plan(s)?.appr === 'ILS01' },
      { text: 'Check LEGS for discontinuities', hint: 'LEGS key. Scroll with NEXT PAGE. There should be no ROUTE DISCONTINUITY.',
        target: 'cdu:LEGS', done: (s, ui) => ui.cdu.page === 'LEGS' && !plan(s)?.legs.some((l) => l.disco) },
      { text: 'ACTIVATE the route, then EXEC', hint: 'RTE page, ACTIVATE> (LSK 6R), then the lit EXEC key.', target: 'cdu:EXEC', done: (s) => !!s.fmc.active },
      { text: 'PERF INIT: ZFW 58.0', hint: 'INIT REF goes to PERF INIT. Type 58.0, LSK 3L.', target: 'cdu:LSKL3', done: (s) => s.fmc.perf.zfw === 58 },
      { text: 'RESERVES 3.0', target: 'cdu:LSKL4', done: (s) => s.fmc.perf.reserves === 3 },
      { text: 'COST INDEX 30', target: 'cdu:LSKL5', done: (s) => (s.fmc.perfMod?.costIndex ?? s.fmc.perf.costIndex) === 30 },
      { text: 'CRZ ALT FL240, then EXEC', hint: 'Type FL240 (or 240), LSK 1R. EXEC lights: press it.', target: 'cdu:LSKR1',
        done: (s) => s.fmc.perf.crzAlt === 24000 && s.fmc.perf.costIndex === 30 && !s.fmc.perfMod },
      { text: 'N1 LIMIT: select TO', hint: 'N1 LIMIT key, <TO (LSK 2L).', target: 'cdu:N1 LIMIT', done: (s, ui) => s.fmc.n1Limit === 'TO' && ui.visited.has('N1LIMIT') },
      { text: 'TAKEOFF REF: FLAPS 5', hint: 'INIT REF (or TAKEOFF> from N1 LIMIT). Type 5, LSK 1L.', target: 'cdu:LSKL1', done: (s) => s.fmc.takeoff.flaps === 5 },
      { text: 'Select V1, VR, V2', hint: 'Press LSK 1R, 2R and 3R to accept the computed speeds.', target: 'cdu:LSKR3',
        done: (s) => s.fmc.takeoff.sel.v1 && s.fmc.takeoff.sel.vr && s.fmc.takeoff.sel.v2 },
    ],
  },
  {
    id: 'engineStart',
    title: 'Engine start',
    blurb: 'Bleed air, start switches, the 25% N2 call, generators, after-start flow.',
    preset: 'gateProgrammed',
    par: 180,
    steps: [
      { text: 'ANTI COLLISION light ON', hint: 'Beacon on before engine start.', target: 'sw:lt.anticoll', done: on('lt.anticoll') },
      { text: 'Packs OFF (more air for the starter)', target: 'sw:air.packL', done: all(is('air.packL', 'OFF'), is('air.packR', 'OFF')) },
      { text: 'Check APU BLEED ON and duct pressure', target: 'sw:air.apuBleed', done: on('air.apuBleed') },
      { text: 'Hydraulic ELEC pumps ON', target: 'sw:hyd.elec1', done: all(on('hyd.elec1'), on('hyd.elec2')) },
      { text: 'ENG 2 START switch to GRD', hint: 'Engine 2 first. Watch N2 rise on the engine display.', target: 'sw:eng.start2', done: (s) => s.eng[1].valve || s.eng[1].running },
      { text: 'At 25% N2: START LEVER 2 to IDLE', hint: 'Wait for N2 to reach 25% (max motoring), then move the lever.', target: 'ped:startLever2', done: is('startLever2', 'IDLE') },
      { text: 'Engine 2 stable at idle (switch returns to OFF)', target: 'sw:eng.start2', done: (s) => s.eng[1].running, wait: true },
      { text: 'ENG 1 START switch to GRD', target: 'sw:eng.start1', done: (s) => s.eng[0].valve || s.eng[0].running },
      { text: 'At 25% N2: START LEVER 1 to IDLE', target: 'ped:startLever1', done: is('startLever1', 'IDLE') },
      { text: 'Engine 1 stable at idle', target: 'sw:eng.start1', done: (s) => s.eng[0].running, wait: true },
      { text: 'GEN 1 and GEN 2 ON', hint: 'The blue GEN OFF BUS lights tell you the engines can take the buses.', target: 'sw:elec.gen1', done: (s) => s.bus[0] === 'GEN1' && s.bus[1] === 'GEN2' },
      { text: 'Probe heat A and B ON', target: 'sw:heat.probeA', done: all(on('heat.probeA'), on('heat.probeB')) },
      { text: 'Packs AUTO', target: 'sw:air.packL', done: all(is('air.packL', 'AUTO'), is('air.packR', 'AUTO')) },
      { text: 'APU BLEED OFF', target: 'sw:air.apuBleed', done: is('air.apuBleed', 'OFF') },
      { text: 'APU OFF', target: 'sw:apu.switch', done: is('apu.switch', 'OFF') },
    ],
  },
  {
    id: 'takeoff',
    title: 'Before takeoff and takeoff',
    blurb: 'Set the MCP, line up, TOGA, gear up, LNAV/VNAV, autopilot, flaps up on schedule.',
    preset: 'runway',
    par: 240,
    briefing: 'Cleared for takeoff runway 34, climb via the ALDR1 departure, maintain 10000.',
    steps: [
      { text: 'Flaps 5', hint: 'Flap lever on the pedestal. Flaps need hydraulic B pressure.', target: 'ped:flaps', done: (s) => s.flapLever === 5 },
      { text: 'Both flight directors ON', hint: 'MCP, F/D switches at each end.', target: 'mcp:fdL', done: (s) => s.mcp.fdL && s.mcp.fdR },
      { text: 'A/T ARM', target: 'mcp:atArm', done: (s) => s.mcp.atArm },
      { text: 'MCP speed V2', hint: 'V2 is on TAKEOFF REF (LSK 3R). Set it in the IAS/MACH window.', target: 'mcp:spd', done: (s) => s.mcp.spd === s.fmc.takeoff.v2 },
      { text: 'MCP heading 340 (runway heading)', target: 'mcp:hdg', done: (s) => s.mcp.hdg === 340 },
      { text: 'MCP altitude 10000', target: 'mcp:alt', done: (s) => s.mcp.alt === 10000 },
      { text: 'Arm LNAV and VNAV', hint: 'Lit buttons mean armed. FMA shows them in white.', target: 'mcp:lnav', done: (s) => s.af.lnavArm && s.af.vnavArm },
      { text: 'Autobrake RTO', target: 'ped:autobrake', done: is('autobrake', 'RTO') },
      { text: 'ENG START switches CONT', target: 'sw:eng.start1', done: all(is('eng.start1', 'CONT'), is('eng.start2', 'CONT')) },
      { text: 'Landing lights ON, strobes ON', hint: 'LIGHTS panel: LANDING L/R ON and POSITION to STROBE & STEADY.', target: 'sw:lt.landL',
        done: all(on('lt.landL'), on('lt.landR'), is('lt.position', 'STROBE&STEADY')) },
      { text: 'Transponder TA/RA', target: 'ped:xpdr', done: is('xpdr', 'TA/RA') },
      { text: 'Release parking brake', target: 'ped:parkBrake', done: is('parkBrake', 'RELEASED') },
      { text: 'Press TOGA', hint: 'The TO/GA button on the thrust levers. FMA: N1 / TO/GA.', target: 'ped:toga', done: (s) => s.af.toga || !s.ac.onGround },
      { text: 'Positive rate: GEAR UP', hint: 'Wait until airborne and climbing.', target: 'ped:gear', done: (s) => !s.ac.onGround && s.sw.gear === 'UP' },
      { text: 'Above 400 ft: engage CMD A', hint: 'LNAV and VNAV take over on their own after liftoff.', target: 'mcp:cmdA', done: (s) => s.mcp.cmdA },
      { text: 'Flaps 1 at the 5 speed bug', hint: 'Retract when speed passes the "5" bug on the speed tape.', target: 'ped:flaps', done: (s) => s.flapLever <= 1 && !s.ac.onGround },
      { text: 'Flaps UP at the 1 speed bug', target: 'ped:flaps', done: (s) => s.flapLever === 0 && !s.ac.onGround },
      { text: 'Gear lever OFF', hint: 'After flap retraction.', target: 'ped:gear', done: (s) => s.sw.gear === 'OFF' },
      { text: 'Level at 10000 (VNAV ALT)', target: 'mcp:alt', done: (s) => Math.abs(s.ac.alt - 10000) < 100 && s.af.pitch !== 'VNAV SPD', wait: true },
    ],
  },
  {
    id: 'atc',
    title: 'ATC instructions in cruise',
    blurb: 'Heading, level, speed and direct-to calls. Fast and correct wins.',
    preset: 'cruise',
    par: 200,
    steps: [
      { atc: 'TRN123, turn left heading 300.', text: 'HDG 300 and HDG SEL', target: 'mcp:hdg', done: (s) => s.mcp.hdg === 300 && s.af.roll === 'HDG SEL' },
      { atc: 'TRN123, descend and maintain flight level 200.', text: 'MCP ALT 20000, then LVL CHG (or V/S)', target: 'mcp:alt',
        done: (s) => s.mcp.alt === 20000 && ['MCP SPD', 'V/S', 'ALT ACQ', 'ALT HOLD'].includes(s.af.pitch) },
      { atc: 'TRN123, reduce speed 250 knots.', text: 'MCP SPEED 250', target: 'mcp:spd', done: (s) => Math.round(targetSpeed(s)) === 250 },
      { text: 'Level at FL200', target: 'mcp:alt', done: (s) => Math.abs(s.ac.alt - 20000) < 100 && s.af.pitch === 'ALT HOLD', wait: true },
      { atc: 'TRN123, proceed direct PIKAS.', text: 'LEGS: PIKAS to 1L, EXEC', hint: 'LEGS page. Type PIKAS (or press its LSK to copy it), put it on LSK 1L, EXEC.',
        target: 'cdu:LEGS', done: (s) => s.fmc.active.legs[s.fmc.activeLeg]?.ident === 'PIKAS' && !s.fmc.mod },
      { text: 'Engage LNAV', target: 'mcp:lnav', done: (s) => s.af.roll === 'LNAV' },
      { atc: 'TRN123, climb and maintain flight level 220, resume normal speed.', text: 'MCP ALT 22000, VNAV', hint: 'Set 22000 then press VNAV. VNAV gives FMC speed.', target: 'mcp:vnav',
        done: (s) => s.mcp.alt === 22000 && s.af.pitch.startsWith('VNAV') },
    ],
  },
  {
    id: 'approach',
    title: 'ILS approach and landing',
    blurb: 'Course, approach speeds, APP, dual autopilot, gear and flaps, landing checklist.',
    preset: 'approach',
    par: 300,
    briefing: 'Vectors for the ILS 01 at QBRK. Heading 040 to intercept, 3000 ft, cleared ILS 01.',
    steps: [
      { text: 'APPROACH REF: VREF 30 into FLAP/SPD', hint: 'INIT REF opens APPROACH REF in flight. LSK 2R copies 30/VREF, LSK 4R enters it.', target: 'cdu:INIT REF',
        done: (s) => s.fmc.approach.flaps === 30 && s.fmc.approach.vref > 0, skipIfDone: false },
      { text: 'Both COURSE windows 010', hint: 'The ILS 01 course is 010.', target: 'mcp:crsL', done: (s) => s.mcp.crsL === 10 && s.mcp.crsR === 10 },
      { atc: 'TRN123, cleared ILS runway 01.', text: 'Arm APP', target: 'mcp:app', done: (s) => s.af.gsArm || s.af.pitch === 'G/S' },
      { text: 'Engage the second autopilot (CMD B)', hint: 'Dual autopilot is allowed once APP is armed.', target: 'mcp:cmdB', done: (s) => s.mcp.cmdA && s.mcp.cmdB },
      { text: 'Flaps 10, speed 180', hint: 'Slow down before extending: flaps 10 limit 210 kt.', target: 'ped:flaps', done: (s) => s.flapLever >= 10 },
      { text: 'Localizer captured (VOR/LOC green)', target: 'mcp:vorLoc', done: (s) => s.af.roll === 'VOR/LOC', wait: true },
      { text: 'Glideslope alive: GEAR DOWN, flaps 15', target: 'ped:gear', done: (s) => s.sw.gear === 'DN' && s.flapLever >= 15 },
      { text: 'Speedbrake ARMED', target: 'ped:speedbrake', done: is('speedbrake', 'ARMED') },
      { text: 'Glideslope captured (G/S)', target: 'mcp:app', done: (s) => s.af.pitch === 'G/S' || s.af.pitch === 'FLARE', wait: true },
      { text: 'Flaps 30, speed VREF+5', hint: 'MCP speed = VREF 30 + 5.', target: 'ped:flaps',
        done: (s) => s.flapLever === 30 && s.mcp.spd === s.fmc.approach.vref + 5 },
      { text: 'Set missed approach altitude 4000', target: 'mcp:alt', done: (s) => s.mcp.alt === 4000 },
      { text: 'Autobrake 2', target: 'ped:autobrake', done: is('autobrake', '2') },
      { text: 'Touchdown', target: 'mcp:app', done: (s) => s.flight === 'landed', wait: true },
    ],
  },
  {
    id: 'goAround',
    title: 'Go-around',
    blurb: 'TOGA, flaps 15, positive rate gear up, missed approach.',
    preset: 'final',
    par: 90,
    steps: [
      { atc: 'TRN123, go around, I say again go around.', text: 'Press TOGA', target: 'ped:toga', done: (s) => s.af.goAround },
      { text: 'Flaps 15', target: 'ped:flaps', done: (s) => s.flapLever === 15 },
      { text: 'Positive rate: GEAR UP', target: 'ped:gear', done: (s) => s.sw.gear === 'UP' },
      { text: 'Above 400 ft: LNAV for the missed approach', target: 'mcp:lnav', done: (s) => s.af.roll === 'LNAV' && agl(s) > 300 },
      { text: 'Check MCP altitude 4000 and LVL CHG', target: 'mcp:lvlChg', done: (s) => s.mcp.alt === 4000 && ['MCP SPD', 'ALT ACQ', 'ALT HOLD', 'VNAV SPD'].includes(s.af.pitch) },
      { text: 'Flaps 5 at the 15 bug, then flaps 1', target: 'ped:flaps', done: (s) => s.flapLever <= 1 },
      { text: 'Level at 4000', target: 'mcp:alt', done: (s) => Math.abs(s.ac.alt - 4000) < 100, wait: true },
    ],
  },
];

function plan(s) { return s.fmc.mod || s.fmc.active; }

// ---------------------------------------------------------------- runner

export function startDrill(drill, mode) {
  return {
    drill, mode, // 'learn' | 'test'
    status: DRILL.initial, // ready | running | finished (see DRILL)
    hint: HINT.initial, // hidden | shown (see HINT)
    index: 0, started: null, finished: null, hints: 0,
    stepTimes: [], mistakesAtStart: 0,
  };
}

// Test mode: reveal the current step's text, at a cost of 5 points.
export function showHint(run) {
  if (run.mode !== 'test' || run.status !== 'running') return false;
  if (!send(HINT, run, 'hint', 'SHOW')) return false;
  run.hints += 1;
  return true;
}

// Advance through steps that are done. Returns true if something changed.
export function updateDrill(run, s, ui) {
  if (!run || run.status === 'finished') return false;
  if (send(DRILL, run, 'status', 'BEGIN')) { run.started = s.t; run.mistakesAtStart = mistakes(s); }
  let changed = false;
  while (run.index < run.drill.steps.length) {
    const step = run.drill.steps[run.index];
    if (!step.done(s, ui)) break;
    run.stepTimes.push(s.t - run.started);
    run.index += 1;
    send(HINT, run, 'hint', 'NEXT_STEP');
    changed = true;
  }
  if (run.index >= run.drill.steps.length && send(DRILL, run, 'status', 'ALL_DONE')) {
    run.finished = s.t;
    changed = true;
  }
  return changed;
}

export const mistakes = (s) => s.log.filter((l) => l.type === 'mistake').length;

export function drillScore(run, s) {
  const time = (run.finished ?? s.t) - (run.started ?? s.t);
  const errs = mistakes(s) - run.mistakesAtStart;
  let score = 100 - errs * 15 - run.hints * 5;
  if (time > run.drill.par) score -= Math.min(30, Math.round((time - run.drill.par) / 6));
  score = Math.max(0, score);
  const stars = score >= 90 ? 3 : score >= 70 ? 2 : score >= 40 ? 1 : 0;
  return { time, errs, hints: run.hints, score, stars };
}

export { acPowered };
