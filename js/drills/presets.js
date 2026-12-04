// Starting states for drills. Each preset takes a fresh aircraft and puts it
// somewhere useful: cold and dark at the gate, lined up on the runway,
// in cruise, or on an approach.

import { makeRunning } from '../sim/aircraft.js';
import { editablePlan, activate, execute, rebuildLegs, takeoffSpeeds, grossWeight, vrefs } from '../sim/fmc.js';
import { AIRPORTS, FIXES } from '../sim/navdata.js';
import { move, bearing } from '../sim/geo.js';

export function programDemoRoute(s, { appr = 'ILS01', star = 'PIKA2' } = {}) {
  const f = s.fmc;
  f.posInit = { refAirport: 'QAAL', gate: 'A2', irsPosSet: true };
  const p = editablePlan(f);
  Object.assign(p, {
    origin: 'QAAL', dest: 'QBRK', depRwy: '34', fltNo: 'TRN123', sid: 'ALDR1', star, appr,
    segments: [{ via: 'J58', to: 'PIKAS' }],
  });
  rebuildLegs(p);
  activate(f);
  execute(f);
  Object.assign(f.perf, { zfw: 58, reserves: 3, costIndex: 30, crzAlt: 24000 });
  f.takeoff.flaps = 5;
  const v = takeoffSpeeds(5, grossWeight(f));
  Object.assign(f.takeoff, v, { sel: { v1: true, vr: true, v2: true } });
}

export function placeOnRunway(s, apt, rwy) {
  const r = AIRPORTS[apt].runways[rwy];
  Object.assign(s.ac, { ...r.thr, hdg: r.hdg, alt: AIRPORTS[apt].elev, fieldElev: AIRPORTS[apt].elev, onGround: true, ias: 0, vs: 0 });
  s.flight = 'ground';
  s.mcp.crsL = s.mcp.crsR = r.hdg;
}

function airborne(s, { x, y, hdg, alt, ias, flaps = 0, gear = 0 }) {
  Object.assign(s.ac, { x, y, hdg, alt, ias, vs: 0, onGround: false, pitch: 2, bank: 0 });
  s.flight = 'airborne';
  s.flapLever = flaps;
  s.flapPos = flaps;
  s.gearPos = gear;
  s.sw.gear = gear ? 'DN' : 'OFF';
  s.sw.parkBrake = 'RELEASED';
  s.sw['lt.position'] = 'STROBE&STEADY';
  s.sw.xpdr = 'TA/RA';
  s.mcp.fdL = s.mcp.fdR = true;
  s.mcp.atArm = true;
  s.mcp.cmdA = true;
  s.thrustLever = 0.45;
  s.eng.forEach((e) => { e.n1 = 60; });
}

export const PRESETS = {
  coldDark: {
    label: 'Cold and dark at the gate',
    apply() {},
  },
  powered: {
    label: 'At the gate, APU running, IRS aligned, engines off',
    apply(s) {
      s.sw['elec.bat'] = 'ON';
      s.apu.phase = 'running'; s.apu.n = 100; s.apu.egt = 420;
      s.sw['apu.switch'] = 'ON';
      s.sw['elec.apuGen1'] = s.sw['elec.apuGen2'] = 'ON';
      s.bus = ['APU', 'APU'];
      s.sw['irs.left'] = s.sw['irs.right'] = 'NAV';
      s.irs.forEach((i) => { i.phase = 'nav'; });
      s.fmc.posInit = { refAirport: 'QAAL', gate: 'A2', irsPosSet: true };
      s.sw['air.apuBleed'] = 'ON';
      s.sw['air.packL'] = s.sw['air.packR'] = 'AUTO';
      s.sw['emerExit'] = 'ARMED';
      s.sw['lt.position'] = 'STEADY';
    },
  },
  gateProgrammed: {
    label: 'At the gate, engines off, FMC programmed',
    apply(s) {
      PRESETS.powered.apply(s);
      for (const id of ['fuel.lFwd', 'fuel.lAft', 'fuel.rFwd', 'fuel.rAft']) s.sw[id] = 'ON';
      for (const id of ['heat.winLSide', 'heat.winLFwd', 'heat.winRFwd', 'heat.winRSide']) s.sw[id] = 'ON';
      s.sw.yawDamper = 'ON';
      s.sw['sign.belts'] = s.sw['sign.noSmoke'] = 'ON';
      programDemoRoute(s);
    },
  },
  runway: {
    label: 'Engines running, lined up on QAAL runway 34',
    apply(s) {
      makeRunning(s);
      programDemoRoute(s);
      placeOnRunway(s, 'QAAL', '34');
      s.sw['lt.taxi'] = 'ON';
      s.sw['lt.rwyTurnoff'] = 'ON';
      s.mcp.spd = 100;
      s.mcp.hdg = 0;
      s.mcp.alt = 0;
    },
  },
  cruise: {
    label: 'Cruise FL240 on J58, LNAV/VNAV',
    apply(s) {
      makeRunning(s);
      programDemoRoute(s);
      const legs = s.fmc.active.legs;
      const i = legs.findIndex((l) => l.ident === 'MERLO');
      s.fmc.activeLeg = i;
      const from = FIXES.TOFUS;
      const to = FIXES.MERLO;
      const pos = move(from, bearing(from, to), 12);
      airborne(s, { ...pos, hdg: bearing(from, to), alt: 24000, ias: 283 });
      s.ac.fieldElev = 400;
      s.mcp.spd = 280; s.mcp.alt = 24000; s.mcp.hdg = Math.round(bearing(from, to));
      Object.assign(s.af, { thr: 'FMC SPD', roll: 'LNAV', pitch: 'VNAV PTH', holdAlt: 24000 });
      s.sw['eng.start1'] = s.sw['eng.start2'] = 'OFF';
      s.sw['sign.belts'] = 'OFF';
    },
  },
  descent: {
    label: 'Cruise FL240 before top of descent',
    apply(s) {
      PRESETS.cruise.apply(s);
      const legs = s.fmc.active.legs;
      s.fmc.activeLeg = legs.findIndex((l) => l.ident === 'PIKAS');
      const from = FIXES.MERLO;
      const to = FIXES.PIKAS;
      Object.assign(s.ac, move(from, bearing(from, to), 2), { hdg: bearing(from, to) });
    },
  },
  approach: {
    label: 'Vectored to ILS 01 at QBRK, 3000 ft, flaps 5',
    apply(s) {
      makeRunning(s);
      programDemoRoute(s);
      const r = AIRPORTS.QBRK.runways['01'];
      const base = move(r.thr, 190, 17);
      const pos = move(base, 280, 3);
      const legs = s.fmc.active.legs;
      s.fmc.activeLeg = legs.findIndex((l) => l.ident === 'ELMRE');
      airborne(s, { ...pos, hdg: 40, alt: 3000, ias: 180, flaps: 5 });
      s.ac.fieldElev = AIRPORTS.QBRK.elev;
      s.mcp.spd = 180; s.mcp.alt = 3000; s.mcp.hdg = 40; s.mcp.crsL = s.mcp.crsR = 340;
      Object.assign(s.af, { thr: 'MCP SPD', roll: 'HDG SEL', pitch: 'ALT HOLD', holdAlt: 3000 });
      const v = vrefs(grossWeight(s.fmc));
      s.fmc.approach = { flaps: 30, vref: v[30] };
      s.sw['eng.start1'] = s.sw['eng.start2'] = 'OFF';
      s.sw['lt.landL'] = s.sw['lt.landR'] = 'ON';
    },
  },
  final: {
    label: 'Established on ILS 01, 1500 ft, landing flaps',
    apply(s) {
      PRESETS.approach.apply(s);
      const r = AIRPORTS.QBRK.runways['01'];
      Object.assign(s.ac, move(r.thr, 190, 4.2), { hdg: 10, alt: 1550, ias: 150, vs: -750 });
      s.flapLever = s.flapPos = 30;
      s.gearPos = 1; s.sw.gear = 'DN';
      s.sw.speedbrake = 'ARMED';
      s.sw.autobrake = '2';
      s.mcp.crsL = s.mcp.crsR = 10;
      s.mcp.spd = s.fmc.approach.vref + 5;
      s.mcp.alt = 4000;
      s.mcp.cmdB = true;
      s.fmc.activeLeg = s.fmc.active.legs.findIndex((l) => l.ident === 'RW01');
      Object.assign(s.af, { thr: 'MCP SPD', roll: 'VOR/LOC', pitch: 'G/S', holdAlt: null, locArm: false, gsArm: false });
    },
  },
};

export function loadPreset(s, name) {
  const p = PRESETS[name];
  if (!p) throw new Error(`no preset ${name}`);
  p.apply(s);
  s.log.push({ t: s.t, type: 'preset', name });
}
