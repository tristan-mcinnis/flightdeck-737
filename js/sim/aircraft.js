// The aircraft: switch state, systems, autoflight modes and a very simple
// "follow the MCP" motion model. This is a procedure trainer: the aim is that
// every switch and button reacts the way the real one does, not that the
// aircraft flies like the real one.
//
// Everything changes through press()/setSwitch()/knob() so drills can watch
// a single event log.

import { allSwitches, FLAP_DETENTS, FLAP_PLACARD } from './controls.js';
import { createFmc, grossWeight, flapManeuverSpeeds, legGeometry } from './fmc.js';
import { send } from '../core/machine.js';
import { APU, IRS, ENGINE, FLIGHT } from '../core/machines.js';
import { AIRPORTS, runwayInfo } from './navdata.js';
import {
  norm360, angleDiff, bearing, distance, move, crossTrack, alongTrack, clamp, approach, tasFromIas,
} from './geo.js';

const SWITCHES = allSwitches();

export const IDLE_N1 = 21;
export const IDLE_N2 = 59;
const CLB_N1 = 92;
const TO_N1 = 96;
const APU_START_SEC = 20;
const IRS_ALIGN_SEC = 30; // real: about 10 minutes
const FLAP_SEC_PER_STEP = 2.5;

// ---------------------------------------------------------------- creation

export function createAircraft(opts = {}) {
  const sw = {};
  for (const [id, c] of Object.entries(SWITCHES)) sw[id] = c.def;
  const s = {
    t: 0,
    cfg: { grdPwrAvailable: opts.grdPwrAvailable ?? false, ctrFuel: opts.ctrFuel ?? 0 },
    sw,
    flapLever: 0,
    flapPos: 0,
    thrustLever: 0, // 0 = idle, 1 = full
    gearPos: 1, // 1 = down and locked, 0 = up
    mcp: {
      crsL: 0, crsR: 0, spd: 100, hdg: 0, alt: 0, vs: null, bank: 25,
      fdL: false, fdR: false, atArm: false, cmdA: false, cmdB: false, disengageBar: false,
      spdIntv: false, co: 'IAS',
    },
    af: {
      thr: '', roll: '', pitch: '',
      lnavArm: false, vnavArm: false, locArm: false, gsArm: false, flareArm: false,
      holdAlt: null, captureTarget: null, toga: false, goAround: false,
    },
    apu: { n: 0, egt: 0, phase: APU.initial, timer: 0 },
    flight: FLIGHT.initial, // ground | airborne | landed (see core/machines.js)
    eng: [newEngine(), newEngine()],
    irs: [newIrs(), newIrs()],
    bus: [null, null], // source powering AC bus 1 and 2: 'GEN1' | 'GEN2' | 'APU' | 'GRD'
    fuel: { left: 4.6, right: 4.6, ctr: opts.ctrFuel ?? 0 },
    fmc: createFmc(),
    ac: { x: 0, y: 0, hdg: 340, ias: 0, alt: 400, vs: 0, onGround: true, bank: 0, pitch: 0, fieldElev: 400 },
    alerts: new Set(),
    masterCaution: false,
    log: [],
    msgs: [], // short-lived notices shown on screen
  };
  return s;
}

function newEngine() {
  return {
    n1: 0, n2: 0, egt: 20, ff: 0, valve: false, phase: ENGINE.initial,
    get running() { return this.phase === 'running'; },
    get lightOff() { return this.phase === 'lighting' || this.phase === 'running'; },
  };
}
function newIrs() {
  return { phase: IRS.initial, timer: 0 };
}

// Send an event to one of the tables in core/machines.js and log the change.
// This is the only way the systems and flight phase change state.
export function fire(s, m, holder, key, event, ctx = {}) {
  return send(m, holder, key, event, ctx, (from, to) => {
    log(s, 'state', { machine: m.id, from, to, event });
  });
}
const irsCtx = (s) => ({ dc: dcPowered(s), posSet: s.fmc.posInit.irsPosSet });
export const afterLanding = (s) => s.flight === 'landed';

// ---------------------------------------------------------------- power

export const dcPowered = (s) => s.sw['elec.bat'] === 'ON' || acPowered(s);
export const acPowered = (s) => !!(s.bus[0] || s.bus[1]);
export const apuAvailable = (s) => s.apu.phase === 'running';
export const hydA = (s) =>
  (s.sw['hyd.eng1'] === 'ON' && s.eng[0].running) || (s.sw['hyd.elec2'] === 'ON' && acPowered(s));
export const hydB = (s) =>
  (s.sw['hyd.eng2'] === 'ON' && s.eng[1].running) || (s.sw['hyd.elec1'] === 'ON' && acPowered(s));
export const irsAligned = (s) => s.irs.every((i) => i.phase === 'nav' || i.phase === 'aligned');
export const irsNav = (s) => s.irs.some((i) => i.phase === 'nav');

// Bleed duct pressure, psi. Left side is fed by engine 1 and the APU; right by
// engine 2. The isolation valve in AUTO opens when any pack or engine bleed
// switch is OFF.
export function ductPressure(s) {
  const apu = s.sw['air.apuBleed'] === 'ON' && apuAvailable(s) ? 32 : 0;
  const e1 = s.sw['air.bleed1'] === 'ON' && s.eng[0].running ? 34 : 0;
  const e2 = s.sw['air.bleed2'] === 'ON' && s.eng[1].running ? 34 : 0;
  const isol = s.sw['air.isol'];
  const anyOff =
    s.sw['air.packL'] === 'OFF' || s.sw['air.packR'] === 'OFF' || s.sw['air.bleed1'] === 'OFF' || s.sw['air.bleed2'] === 'OFF';
  const open = isol === 'OPEN' || (isol === 'AUTO' && anyOff);
  let l = Math.max(apu, e1);
  let r = e2;
  if (open) l = r = Math.max(l, r);
  // packs draw air
  if (s.sw['air.packL'] !== 'OFF') l -= 9;
  if (s.sw['air.packR'] !== 'OFF') r -= 9;
  if (open) { const m = Math.min(l, r); l = r = m; }
  return { l: Math.max(0, l), r: Math.max(0, r), open };
}

// ---------------------------------------------------------------- events

function log(s, type, detail = {}) {
  s.log.push({ t: s.t, type, ...detail });
  if (s.log.length > 500) s.log.shift();
}
export function notice(s, text, kind = 'info') {
  s.msgs.push({ t: s.t, text, kind });
  if (s.msgs.length > 6) s.msgs.shift();
}
function mistake(s, code, text) {
  log(s, 'mistake', { code, text });
  notice(s, text, 'warn');
}

// ---------------------------------------------------------------- switches

export function setSwitch(s, id, value) {
  const c = SWITCHES[id];
  if (!c) throw new Error(`unknown switch ${id}`);
  if (c.kind === 'number') value = clamp(Number(value), c.min, c.max);
  else if (!c.positions.includes(value)) return;
  const prev = s.sw[id];
  if (prev === value) return;
  s.sw[id] = value;
  log(s, 'switch', { id, value, prev });
  onSwitch(s, id, value, prev);
}

export function cycleSwitch(s, id, dir = 1) {
  const c = SWITCHES[id];
  if (c.kind === 'number') return setSwitch(s, id, s.sw[id] + dir * c.step);
  const i = c.positions.indexOf(s.sw[id]);
  const j = clamp(i + dir, 0, c.positions.length - 1);
  setSwitch(s, id, c.positions[j]);
}

function onSwitch(s, id, v, prev) {
  switch (id) {
    case 'apu.switch':
      if (v === 'START') {
        if (!dcPowered(s)) notice(s, 'APU needs battery power');
        if (fire(s, APU, s.apu, 'phase', 'START', { dc: dcPowered(s) })) s.apu.timer = 0;
        // spring loaded back to ON
        s.sw['apu.switch'] = 'ON';
      } else if (v === 'OFF' && fire(s, APU, s.apu, 'phase', 'STOP')) {
        s.apu.timer = 0;
      }
      break;
    case 'elec.apuGen1':
    case 'elec.apuGen2':
      if (v === 'ON' && !apuAvailable(s)) { s.sw[id] = 'OFF'; notice(s, 'APU not running: no APU generator'); }
      break;
    case 'elec.gen1':
    case 'elec.gen2': {
      const e = id === 'elec.gen1' ? 0 : 1;
      if (v === 'ON' && !s.eng[e].running) { s.sw[id] = 'OFF'; notice(s, `Engine ${e + 1} not running`); }
      break;
    }
    case 'elec.grdPwr':
      if (v === 'ON' && !s.cfg.grdPwrAvailable) { s.sw[id] = 'OFF'; notice(s, 'No ground power connected'); }
      break;
    case 'irs.left':
    case 'irs.right': {
      const irs = s.irs[id === 'irs.left' ? 0 : 1];
      if (v === 'OFF') { fire(s, IRS, irs, 'phase', 'OFF'); irs.timer = 0; }
      else if (v === 'NAV') fire(s, IRS, irs, 'phase', 'NAV');
      else if (v === 'ALIGN') fire(s, IRS, irs, 'phase', 'ALIGN', irsCtx(s));
      // OFF -> ALIGN/NAV starts alignment on the next tick (see systems), so
      // turning the knob before the battery is on also works.
      break;
    }
    case 'startLever1':
    case 'startLever2': {
      const e = s.eng[id === 'startLever1' ? 0 : 1];
      if (v === 'IDLE' && e.valve && e.n2 < 20) {
        mistake(s, 'startLeverEarly', `Start lever ${id.slice(-1)} to IDLE at ${e.n2.toFixed(0)}% N2. Wait for 25% (hot start risk).`);
      }
      if (v === 'IDLE' && !e.valve && !e.running && e.n2 < 15) {
        notice(s, 'No rotation: set ENG START to GRD first');
      }
      break;
    }
    case 'eng.start1':
    case 'eng.start2': {
      const e = s.eng[id === 'eng.start1' ? 0 : 1];
      if (v === 'GRD') {
        if (!dcPowered(s)) { notice(s, 'Starter needs power'); s.sw[id] = 'OFF'; break; }
        if (e.running) { notice(s, 'Engine already running'); s.sw[id] = 'OFF'; break; }
        e.valve = true;
        fire(s, ENGINE, e, 'phase', 'STARTER_ON', { dc: true });
      } else if (prev === 'GRD') {
        e.valve = false;
        fire(s, ENGINE, e, 'phase', 'STARTER_OFF');
      }
      break;
    }
    case 'gear':
      if (v === 'UP' && s.ac.onGround) { s.sw.gear = 'DN'; notice(s, 'Gear lever locked down on the ground'); }
      break;
    default:
  }
}

// ---------------------------------------------------------------- pedestal

export function setFlapLever(s, detent) {
  if (!FLAP_DETENTS.includes(detent)) return;
  if (s.flapLever === detent) return;
  log(s, 'flaps', { value: detent, prev: s.flapLever });
  s.flapLever = detent;
}
export function stepFlaps(s, dir) {
  const i = FLAP_DETENTS.indexOf(s.flapLever);
  setFlapLever(s, FLAP_DETENTS[clamp(i + dir, 0, FLAP_DETENTS.length - 1)]);
}

export function setThrustLever(s, v) {
  s.thrustLever = clamp(v, 0, 1);
  if (s.mcp.atArm && s.af.thr && s.af.thr !== 'ARM' && s.af.thr !== 'THR HLD') {
    // Moving levers by hand against the A/T: the A/T keeps control. Real
    // A/T would override, so simply log it.
  }
  log(s, 'thrust', { value: s.thrustLever });
}

// ---------------------------------------------------------------- MCP

const mcpPowered = (s) => dcPowered(s);
const fdOn = (s) => s.mcp.fdL || s.mcp.fdR;
const apOn = (s) => s.mcp.cmdA || s.mcp.cmdB;
export const agl = (s) => s.ac.alt - s.ac.fieldElev;

export function knob(s, id, delta) {
  if (!mcpPowered(s)) return;
  const m = s.mcp;
  switch (id) {
    case 'crsL': m.crsL = norm360(m.crsL + delta); break;
    case 'crsR': m.crsR = norm360(m.crsR + delta); break;
    case 'spd': m.spd = clamp(m.spd + delta, 100, 340); break;
    case 'hdg': m.hdg = norm360(m.hdg + delta); break;
    case 'alt': m.alt = clamp(m.alt + delta, 0, 41000); break;
    case 'vs':
      if (s.af.pitch === 'V/S') m.vs = clamp((m.vs ?? 0) + delta, -7900, 6000);
      break;
    case 'bank': m.bank = clamp(m.bank + delta, 10, 30); break;
    default: return;
  }
  log(s, 'knob', { id, value: m[id] });
}

export function setMcpValue(s, id, value) {
  if (!mcpPowered(s)) return;
  if (id === 'vs') {
    if (s.af.pitch !== 'V/S') return;
    s.mcp.vs = clamp(Math.round(value / 50) * 50, -7900, 6000);
  } else {
    const lims = { crsL: [0, 359], crsR: [0, 359], spd: [100, 340], hdg: [0, 359], alt: [0, 41000], bank: [10, 30] }[id];
    if (!lims) return;
    s.mcp[id] = clamp(Math.round(value), lims[0], lims[1]);
  }
  log(s, 'knob', { id, value: s.mcp[id] });
}

export function press(s, id) {
  log(s, 'press', { id });
  const m = s.mcp;
  const af = s.af;
  const air = !s.ac.onGround;
  if (!mcpPowered(s) && id.startsWith('mcp.')) return;
  switch (id) {
    case 'mcp.fdL': m.fdL = !m.fdL; if (!fdOn(s) && !apOn(s)) clearFdModes(s); break;
    case 'mcp.fdR': m.fdR = !m.fdR; if (!fdOn(s) && !apOn(s)) clearFdModes(s); break;
    case 'mcp.atArm':
      m.atArm = !m.atArm;
      if (m.atArm) af.thr = 'ARM';
      else { af.thr = ''; }
      break;
    case 'mcp.n1':
      if (!m.atArm) break;
      af.thr = af.thr === 'N1' ? 'ARM' : 'N1';
      break;
    case 'mcp.speed':
      if (!m.atArm) break;
      if (isSpeedOnPitch(af.pitch)) { notice(s, 'Speed is held by pitch in this mode'); break; }
      af.thr = af.thr === 'MCP SPD' ? 'ARM' : 'MCP SPD';
      break;
    case 'mcp.co': m.co = m.co === 'IAS' ? 'MACH' : 'IAS'; break;
    case 'mcp.spdIntv':
      if (af.pitch.startsWith('VNAV')) m.spdIntv = !m.spdIntv;
      if (m.spdIntv) m.spd = Math.round(s.ac.ias);
      break;
    case 'mcp.vnav':
      if (!vnavAvailable(s)) { notice(s, 'VNAV unavailable: route and PERF INIT must be complete'); break; }
      if (!air) { af.vnavArm = !af.vnavArm; break; }
      if (af.pitch.startsWith('VNAV')) { af.pitch = ''; af.thr = m.atArm ? 'ARM' : ''; break; }
      engageVnav(s);
      break;
    case 'mcp.lvlChg':
      if (!air) break;
      if (Math.abs(m.alt - s.ac.alt) < 100) break;
      af.pitch = 'MCP SPD';
      af.vnavArm = false;
      m.spdIntv = false;
      if (af.gsArm && af.pitch !== 'G/S') { /* keep G/S armed */ }
      if (m.atArm) af.thr = m.alt > s.ac.alt ? 'N1' : 'RETARD';
      break;
    case 'mcp.hdgSel':
      if (!air) { notice(s, 'Arm LNAV for takeoff; HDG SEL after liftoff'); break; }
      af.roll = 'HDG SEL';
      af.lnavArm = false;
      if (af.goAround) af.goAround = false;
      break;
    case 'mcp.lnav':
      if (!s.fmc.active) { notice(s, 'LNAV unavailable: no active route'); break; }
      if (af.roll === 'LNAV') break;
      if (!air) { af.lnavArm = !af.lnavArm; break; }
      af.lnavArm = true;
      break;
    case 'mcp.vorLoc':
      if (af.roll === 'VOR/LOC') break;
      af.locArm = !af.locArm;
      break;
    case 'mcp.app':
      if (af.pitch === 'G/S') break;
      if (af.locArm && af.gsArm) { af.locArm = false; af.gsArm = false; break; }
      if (!activeIls(s)) { notice(s, 'No ILS tuned: select an approach on DEP/ARR'); }
      af.locArm = af.roll !== 'VOR/LOC';
      af.gsArm = true;
      break;
    case 'mcp.altHold':
      if (!air) break;
      af.pitch = 'ALT HOLD';
      af.holdAlt = Math.round(s.ac.alt);
      if (m.atArm) af.thr = 'MCP SPD';
      break;
    case 'mcp.vs':
      if (!air) break;
      if (af.pitch === 'V/S') break;
      af.pitch = 'V/S';
      m.vs = Math.round(s.ac.vs / 100) * 100;
      if (m.atArm) af.thr = 'MCP SPD';
      break;
    case 'mcp.altIntv':
      if (af.pitch === 'VNAV ALT' || af.pitch === 'VNAV PTH') {
        if (s.fmc.perf.crzAlt != null && m.alt > s.fmc.perf.crzAlt) {
          s.fmc.perf.crzAlt = m.alt;
          notice(s, `New cruise altitude ${m.alt}`);
        }
        engageVnav(s);
      }
      break;
    case 'mcp.cmdA':
    case 'mcp.cmdB':
      engageAp(s, id === 'mcp.cmdA' ? 'cmdA' : 'cmdB');
      break;
    case 'mcp.disengageBar':
      m.disengageBar = !m.disengageBar;
      if (m.disengageBar && apOn(s)) disconnectAp(s);
      break;
    case 'apDisconnect': // yoke button
      if (apOn(s)) disconnectAp(s);
      else s.alerts.delete('A/P DISENGAGE');
      break;
    case 'atDisconnect': // thrust lever button
      if (m.atArm) { m.atArm = false; af.thr = ''; s.alerts.add('A/T DISENGAGE'); }
      else s.alerts.delete('A/T DISENGAGE');
      break;
    case 'toga':
      toga(s);
      break;
    case 'masterCaution':
      s.masterCaution = false;
      break;
    default:
  }
}

function clearFdModes(s) {
  const af = s.af;
  af.roll = '';
  af.pitch = '';
  af.lnavArm = af.vnavArm = af.locArm = af.gsArm = false;
}

function engageAp(s, which) {
  const m = s.mcp;
  if (s.ac.onGround || agl(s) < 400) { notice(s, 'Autopilot engages above 400 ft after takeoff'); return; }
  if (m.disengageBar) { notice(s, 'Disengage bar is down'); return; }
  const other = which === 'cmdA' ? 'cmdB' : 'cmdA';
  if (m[which]) return; // pushing a lit CMD switch does nothing here; use the yoke button
  const approachDual = (s.af.roll === 'VOR/LOC' || s.af.locArm) && (s.af.pitch === 'G/S' || s.af.gsArm);
  if (m[other] && !approachDual) m[other] = false; // switch A/P
  m[which] = true;
  s.alerts.delete('A/P DISENGAGE');
  if (!s.af.roll) s.af.roll = 'CWS R';
  if (!s.af.pitch) { s.af.pitch = 'CWS P'; s.af.holdVs = s.ac.vs; }
}

function disconnectAp(s) {
  s.mcp.cmdA = s.mcp.cmdB = false;
  s.alerts.add('A/P DISENGAGE');
  if (s.af.roll === 'CWS R') s.af.roll = '';
  if (s.af.pitch === 'CWS P') s.af.pitch = '';
  log(s, 'apDisconnect');
}

function toga(s) {
  const af = s.af;
  const m = s.mcp;
  if (s.ac.onGround) {
    if (s.ac.ias > 60) return;
    if (!m.atArm) { notice(s, 'A/T not armed: TOGA gives no thrust. Set thrust by hand.'); }
    else af.thr = 'N1';
    if (fdOn(s)) { af.pitch = 'TO/GA'; af.roll = ''; }
    af.toga = true;
    log(s, 'toga', { ground: true });
    return;
  }
  // go-around: below 2000 ft with flaps out or G/S captured
  if (agl(s) < 2000 && (s.flapPos > 0 || af.pitch === 'G/S')) {
    af.pitch = 'TO/GA';
    af.roll = 'TO/GA';
    af.goAround = true;
    af.gsArm = af.locArm = af.flareArm = false;
    if (m.atArm) af.thr = 'GA';
    const dual = m.cmdA && m.cmdB;
    if (!dual && apOn(s)) disconnectAp(s);
    // sequence the FMC to the missed approach
    const plan = s.fmc.active;
    if (plan) {
      const i = plan.legs.findIndex((l) => l.missed);
      if (i > 0) s.fmc.activeLeg = i;
    }
    log(s, 'toga', { ground: false });
  }
}

const isSpeedOnPitch = (p) => p === 'MCP SPD' || p === 'VNAV SPD' || p === 'TO/GA';

export function vnavAvailable(s) {
  const f = s.fmc;
  return !!(f.active && f.perf.crzAlt && f.perf.zfw && f.perf.costIndex != null);
}

function engageVnav(s) {
  const af = s.af;
  const target = vnavTargetAlt(s);
  af.vnavArm = false;
  s.mcp.spdIntv = false;
  if (Math.abs(target - s.ac.alt) < 150) {
    af.pitch = 'VNAV PTH';
    af.holdAlt = target;
    if (s.mcp.atArm) af.thr = 'FMC SPD';
  } else if (target > s.ac.alt) {
    af.pitch = 'VNAV SPD';
    if (s.mcp.atArm) af.thr = 'N1';
  } else {
    af.pitch = 'VNAV PTH';
    af.holdAlt = null;
    if (s.mcp.atArm) af.thr = 'FMC SPD';
  }
}

// Altitude VNAV is heading for: cruise altitude in climb, limited by the MCP.
function vnavTargetAlt(s) {
  const crz = s.fmc.perf.crzAlt ?? s.mcp.alt;
  const pathAlt = descentPathAlt(s);
  if (pathAlt != null && pathAlt < crz && s.ac.alt > pathAlt - 300) return Math.max(s.mcp.alt, pathAlt);
  return s.ac.alt < s.mcp.alt ? Math.min(crz, s.mcp.alt) : Math.max(s.mcp.alt, Math.min(crz, s.ac.alt));
}

// ---------------------------------------------------------------- nav

export function activeIls(s) {
  const plan = s.fmc.active;
  if (!plan || !plan.dest || !plan.appr) return null;
  const ap = AIRPORTS[plan.dest].approaches[plan.appr];
  const r = runwayInfo(plan.dest, ap.runway);
  return { ...r.ils, thr: r.thr, elev: r.elev, rwy: ap.runway, apt: plan.dest };
}

export function ilsDeviation(s) {
  const ils = activeIls(s);
  if (!ils) return null;
  const ant = move(ils.thr, ils.crs, 1.64); // localizer at far end
  const far = move(ant, ils.crs + 180, 40);
  const xtk = crossTrack(far, ant, s.ac); // + right of centreline
  const distThr = alongTrack(ils.thr, move(ils.thr, ils.crs, 1), s.ac); // negative before thr
  const dAnt = distance(s.ac, ant);
  const locAngle = (Math.atan2(xtk, dAnt) * 180) / Math.PI;
  const gsDistNm = Math.max(0.05, -distThr + 0.16);
  const gsAlt = ils.elev + 50 + Math.tan((3 * Math.PI) / 180) * gsDistNm * 6076;
  const inFront = distThr < 0 && Math.abs(angleDiff(s.ac.hdg, ils.crs)) < 100;
  return {
    ils, xtk, locAngle, locDots: clamp(locAngle / 1.0, -2.5, 2.5), gsAlt,
    gsDots: clamp((gsAlt - s.ac.alt) / (gsDistNm * 6076 * 0.0061 + 30), -2.5, 2.5), // + = aircraft below path
    distThr: -distThr, inFront,
  };
}

// Distance to go along the route to the runway (excluding missed approach).
export function distanceToGo(s) {
  const f = s.fmc;
  const plan = f.active;
  if (!plan) return null;
  const legs = plan.legs;
  const to = legs[f.activeLeg];
  if (!to || to.disco) return null;
  let d = distance(s.ac, to);
  for (let i = f.activeLeg + 1; i < legs.length; i++) {
    if (legs[i].missed) break;
    const g = legGeometry(legs, i);
    if (g.dist == null) { if (legs[i].disco) continue; break; }
    d += g.dist;
  }
  return d;
}

// Simple 3 degree descent path to the destination (318 ft per nm).
export function descentPathAlt(s) {
  const plan = s.fmc.active;
  if (!plan || !plan.dest) return null;
  const dtg = distanceToGo(s);
  if (dtg == null) return null;
  return AIRPORTS[plan.dest].elev + 50 + dtg * 318;
}

export function topOfDescentNm(s) {
  const plan = s.fmc.active;
  const crz = s.fmc.perf.crzAlt;
  if (!plan || !plan.dest || !crz) return null;
  const dtg = distanceToGo(s);
  if (dtg == null) return null;
  return dtg - (crz - AIRPORTS[plan.dest].elev - 50) / 318;
}

function lnavTarget(s) {
  const f = s.fmc;
  const plan = f.active;
  if (!plan) return null;
  const legs = plan.legs;
  const i = f.activeLeg;
  const to = legs[i];
  if (!to || to.disco) return null;
  const from = legs[i - 1] && !legs[i - 1].disco ? legs[i - 1] : f.lnavFrom || s.ac;
  const crs = bearing(from, to);
  const xtk = distance(from, to) < 0.1 ? 0 : crossTrack(from, to, s.ac);
  return { to, from, crs, xtk, dist: distance(s.ac, to), hdg: norm360(crs - clamp(xtk * 30, -45, 45)) };
}

function sequenceLnav(s, tas) {
  const f = s.fmc;
  const plan = f.active;
  if (!plan) return;
  const legs = plan.legs;
  const to = legs[f.activeLeg];
  if (!to || to.disco) return;
  const next = legs[f.activeLeg + 1];
  // Don't fly past the runway unless going around.
  if (to.runway && !s.af.goAround && !to.origin) return;
  const tgt = lnavTarget(s);
  const passed = alongTrack(tgt.from, to, s.ac) >= distance(tgt.from, to);
  let anticip = 0.3;
  if (next && !next.disco) {
    const turn = Math.abs(angleDiff(tgt.crs, bearing(to, next)));
    const radius = (tas * tas) / (11.26 * Math.tan((25 * Math.PI) / 180)) / 6076;
    anticip = Math.max(0.3, radius * Math.tan(((turn / 2) * Math.PI) / 180));
  }
  if (tgt.dist < anticip || passed) {
    if (!next) { notice(s, 'END OF ROUTE'); f.activeLeg = legs.length; return; }
    if (next.disco) {
      notice(s, 'DISCONTINUITY', 'warn');
      f.lnavFrom = { x: to.x, y: to.y };
      f.activeLeg += 1;
      return;
    }
    f.activeLeg += 1;
    log(s, 'sequence', { ident: next.ident });
  }
}

// ---------------------------------------------------------------- speeds

export function fmcTargetSpeed(s) {
  const f = s.fmc;
  const flaps = s.flapLever;
  const alt = s.ac.alt;
  const lw = grossWeight(f) ?? 62;
  const man = flapManeuverSpeeds(lw - 2);
  const ci = f.perf.costIndex ?? 30;
  const v2 = f.takeoff.v2 ?? 150;
  if (s.af.pitch === 'VNAV SPD' && agl(s) < (f.takeoff.accelHt ?? 1000) && s.flapPos > 0) return v2 + 20;
  if (flaps > 0) return Math.min(FLAP_PLACARD[flaps] - 5, man[flaps] + (s.af.pitch === 'VNAV SPD' ? 20 : 0));
  // speed constraint on the active waypoint
  const to = f.active?.legs[f.activeLeg];
  let spd;
  const descending = s.af.pitch === 'VNAV PTH' && f.perf.crzAlt && alt < f.perf.crzAlt - 500;
  if (alt < 10000) spd = descending ? 240 : 250;
  else spd = descending ? 280 : 280 + Math.round(ci / 10);
  if (to?.spd && distance(s.ac, to) < 15) spd = Math.min(spd, to.spd);
  return Math.max(spd, man[0]);
}

export function targetSpeed(s) {
  const af = s.af;
  if (af.pitch.startsWith('VNAV') && !s.mcp.spdIntv) return fmcTargetSpeed(s);
  if (af.pitch === 'TO/GA') return s.mcp.spd + (af.goAround ? 0 : 20);
  return s.mcp.spd;
}

export function stallSpeed(s) {
  const lw = grossWeight(s.fmc) ?? 62;
  const v40 = flapManeuverSpeeds(lw)[40];
  const f = s.flapPos;
  const factor = f >= 30 ? 0.77 : f >= 15 ? 0.82 : f >= 1 ? 0.9 : 1.05;
  return Math.round(v40 * factor);
}

// ---------------------------------------------------------------- tick

const DRAG = { 0: 0, 1: 2, 2: 3, 5: 4, 10: 5, 15: 7, 25: 9, 30: 12, 40: 16 };

function n1Required(s, ias, vs) {
  const fl = nearestDetent(s.flapPos);
  const gw = grossWeight(s.fmc) ?? 62;
  return 48 + DRAG[fl] + s.gearPos * 7 + (s.sw.speedbrake === 'UP' ? 8 : 0) + (ias - 250) * 0.09 + (gw - 62) * 0.3 + s.ac.alt / 2000 + vs / 140;
}
const nearestDetent = (pos) => FLAP_DETENTS.reduce((a, b) => (Math.abs(b - pos) < Math.abs(a - pos) ? b : a));

export function tick(s, dt) {
  // run in small steps so time compression stays stable
  let left = dt;
  while (left > 1e-6) {
    const h = Math.min(0.1, left);
    step(s, h);
    left -= h;
  }
}

function step(s, dt) {
  s.t += dt;
  systems(s, dt);
  autoflight(s, dt);
  motion(s, dt);
  warnings(s);
}

function systems(s, dt) {
  const sw = s.sw;
  // ---- APU
  const apu = s.apu;
  apu.timer += dt;
  if (apu.phase === 'starting') {
    apu.n = Math.min(100, (apu.timer / APU_START_SEC) * 100);
    apu.egt = apu.timer < APU_START_SEC * 0.6 ? 100 + apu.timer * 40 : approach(apu.egt, 450, 20, dt);
    if (apu.timer >= APU_START_SEC) fire(s, APU, apu, 'phase', 'STARTED');
    if (!dcPowered(s) && fire(s, APU, apu, 'phase', 'POWER_LOST')) apu.timer = 0;
  } else if (apu.phase === 'running') {
    apu.n = 100; apu.egt = approach(apu.egt, 420, 10, dt);
  } else if (apu.phase === 'cooling') {
    if (apu.timer > 12) { apu.n = approach(apu.n, 0, 15, dt); apu.egt = approach(apu.egt, 30, 25, dt); }
    if (apu.n <= 0) fire(s, APU, apu, 'phase', 'COOLED');
  }

  // ---- AC buses. Engine generators take priority over the APU, APU over ground.
  for (let b = 0; b < 2; b++) {
    const gen = b === 0 ? 'elec.gen1' : 'elec.gen2';
    const apuGen = b === 0 ? 'elec.apuGen1' : 'elec.apuGen2';
    let src = null;
    if (sw['elec.bat'] === 'OFF' && !s.bus[b]) { s.bus[b] = null; continue; }
    if (sw[gen] === 'ON' && s.eng[b].running) src = `GEN${b + 1}`;
    else if (sw[apuGen] === 'ON' && apuAvailable(s)) src = 'APU';
    else if (sw['elec.grdPwr'] === 'ON' && s.cfg.grdPwrAvailable) src = 'GRD';
    // a newer source takes the bus and trips the older switch, like the real
    // momentary switches
    if (src && src.startsWith('GEN') && sw[apuGen] === 'ON') sw[apuGen] = 'OFF';
    if (sw[gen] === 'ON' && !s.eng[b].running) sw[gen] = 'OFF';
    if (sw[apuGen] === 'ON' && !apuAvailable(s)) sw[apuGen] = 'OFF';
    if (src !== s.bus[b]) log(s, 'bus', { bus: b + 1, src });
    s.bus[b] = src;
  }
  if (sw['elec.grdPwr'] === 'ON' && (s.bus[0] !== 'GRD' && s.bus[1] !== 'GRD')) sw['elec.grdPwr'] = 'OFF';

  // ---- IRS
  for (let i = 0; i < 2; i++) {
    const irs = s.irs[i];
    const sel = sw[i === 0 ? 'irs.left' : 'irs.right'];
    if (!dcPowered(s)) fire(s, IRS, irs, 'phase', 'POWER_LOST');
    if (irs.phase === 'off' && (sel === 'ALIGN' || sel === 'NAV') && fire(s, IRS, irs, 'phase', 'ALIGN', irsCtx(s))) irs.timer = 0;
    if (irs.phase === 'aligning') {
      irs.timer += dt;
      if (irs.timer >= IRS_ALIGN_SEC && fire(s, IRS, irs, 'phase', 'ALIGNED', irsCtx(s)) && sel === 'NAV') fire(s, IRS, irs, 'phase', 'NAV');
    }
  }

  // ---- engines
  const duct = ductPressure(s);
  for (let i = 0; i < 2; i++) {
    const e = s.eng[i];
    const lever = sw[i === 0 ? 'startLever1' : 'startLever2'];
    const startSw = i === 0 ? 'eng.start1' : 'eng.start2';
    const p = i === 0 ? duct.l : duct.r;
    const fuelOk = lever === 'IDLE' && (s.fuel.left + s.fuel.right > 0.1);
    if (e.valve) {
      // starter motors the engine up to a max that depends on duct pressure
      const maxMotor = p < 12 ? p : clamp(8 + p * 0.6, 0, 28);
      if (!e.lightOff) e.n2 = approach(e.n2, maxMotor, 2.2, dt);
      if (p < 18 && e.n2 < 15 && s.t % 5 < dt) notice(s, `Low duct pressure (${p.toFixed(0)} psi): APU BLEED ON, packs OFF`);
    }
    fire(s, ENGINE, e, 'phase', 'LIGHT_OFF', { fuel: fuelOk, n2: e.n2 });
    if (e.phase === 'lighting') {
      if (!fuelOk) fire(s, ENGINE, e, 'phase', 'FUEL_OFF');
      else {
        e.n2 = approach(e.n2, IDLE_N2, e.valve ? 2.8 : 0.8, dt);
        e.ff = approach(e.ff, 0.3, 0.2, dt);
        const peak = e.n2 < 40 ? 300 + e.n2 * 12 : 760 - (e.n2 - 40) * 15;
        e.egt = approach(e.egt, peak, 60, dt);
        if (e.n2 >= 56 && e.valve) {
          // starter cutout: switch returns to OFF by itself
          e.valve = false;
          sw[startSw] = 'OFF';
          log(s, 'starterCutout', { eng: i + 1 });
        }
        if (e.n2 >= IDLE_N2 - 0.5 && fire(s, ENGINE, e, 'phase', 'STABLE')) notice(s, `Engine ${i + 1} stable at idle`);
      }
    }
    if (e.running) {
      if (!fuelOk) fire(s, ENGINE, e, 'phase', 'FUEL_OFF');
      else {
        const n1Cmd = IDLE_N1 + s.thrustLever * (TO_N1 + 2 - IDLE_N1);
        e.n1 = approach(e.n1, n1Cmd, e.n1 < 50 ? 4 : 8, dt);
        e.n2 = 59 + (e.n1 - IDLE_N1) * 0.52;
        e.egt = approach(e.egt, 420 + (e.n1 - IDLE_N1) * 5.5, 30, dt);
        e.ff = 0.3 + (Math.max(0, e.n1 - IDLE_N1) / 75) ** 1.6 * 3.2;
      }
    } else {
      if (!e.lightOff) {
        if (!e.valve) e.n2 = approach(e.n2, 0, 3, dt);
        e.ff = 0;
        e.egt = approach(e.egt, 25, 15, dt);
      }
      e.n1 = approach(e.n1, e.n2 * 0.33, 4, dt);
    }
    // fuel burn
    const burn = (e.ff / 3600) * dt;
    if (i === 0) s.fuel.left = Math.max(0, s.fuel.left - burn);
    else s.fuel.right = Math.max(0, s.fuel.right - burn);
  }
  s.fmc.perf.fuel = +(s.fuel.left + s.fuel.right + s.fuel.ctr).toFixed(2);

  // ---- flaps move only with hydraulic B
  const target = s.flapLever;
  if (hydB(s) && s.flapPos !== target) {
    const rate = 1 / FLAP_SEC_PER_STEP;
    const iNow = detentIndex(s.flapPos);
    const iTgt = FLAP_DETENTS.indexOf(target);
    const next = approach(iNow, iTgt, rate, dt);
    s.flapPos = indexToFlap(next);
  }
  // ---- gear moves with hydraulic A
  const gearTarget = sw.gear === 'DN' ? 1 : sw.gear === 'UP' ? 0 : s.gearPos;
  if (hydA(s) || gearTarget === 1) s.gearPos = approach(s.gearPos, gearTarget, 1 / 7, dt);
}

function detentIndex(pos) {
  for (let i = 0; i < FLAP_DETENTS.length - 1; i++) {
    const a = FLAP_DETENTS[i];
    const b = FLAP_DETENTS[i + 1];
    if (pos <= b) return i + (pos - a) / (b - a);
  }
  return FLAP_DETENTS.length - 1;
}
function indexToFlap(idx) {
  const i = Math.floor(idx);
  if (i >= FLAP_DETENTS.length - 1) return FLAP_DETENTS[FLAP_DETENTS.length - 1];
  const f = idx - i;
  return FLAP_DETENTS[i] + (FLAP_DETENTS[i + 1] - FLAP_DETENTS[i]) * f;
}

// Mode transitions that happen by themselves.
function autoflight(s, dt) {
  const af = s.af;
  const ac = s.ac;
  const m = s.mcp;
  const h = agl(s);

  if (!fdOn(s) && !apOn(s)) {
    if (af.roll && af.roll !== '') clearFdModes(s);
  }

  // takeoff
  if (af.toga && ac.onGround && ac.ias >= 84 && af.thr === 'N1') af.thr = 'THR HLD';
  if (!ac.onGround) {
    if (af.lnavArm && h > 50) {
      const t = lnavTarget(s);
      if (t && (Math.abs(t.xtk) < 3 || Math.abs(angleDiff(ac.hdg, t.crs)) < 90)) {
        af.roll = 'LNAV'; af.lnavArm = false; log(s, 'mode', { roll: 'LNAV' });
      }
    }
    if (af.vnavArm && h > 400) { engageVnav(s); log(s, 'mode', { pitch: af.pitch }); }
    if (af.thr === 'THR HLD' && h > 800) af.thr = 'ARM';
    // thrust reduction from TO to CLB at 1500 ft
    if (af.toga && h > 1500) af.toga = false;
  }

  // localizer and glideslope
  const dev = ilsDeviation(s);
  if (dev && !ac.onGround) {
    if (af.locArm && dev.inFront && Math.abs(dev.locAngle) < 2.5 && dev.distThr < 25) {
      if (Math.abs(angleDiff(m.crsL, dev.ils.crs)) > 5) {
        if (s.t % 4 < dt) notice(s, `VERIFY COURSE: MCP course ${String(m.crsL).padStart(3, '0')}, ILS ${String(dev.ils.crs).padStart(3, '0')}`, 'warn');
      } else {
        af.roll = 'VOR/LOC'; af.locArm = false; af.lnavArm = false; log(s, 'mode', { roll: 'VOR/LOC' });
      }
    }
    if (af.gsArm && af.roll === 'VOR/LOC' && ac.alt >= dev.gsAlt - 60) {
      af.pitch = 'G/S'; af.gsArm = false; log(s, 'mode', { pitch: 'G/S' });
      if (m.atArm) af.thr = 'MCP SPD';
    }
    if (af.pitch === 'G/S' && m.cmdA && m.cmdB && h < 1500) af.flareArm = true;
    if (af.pitch === 'G/S' && h < 50) {
      if (m.cmdA && m.cmdB) { af.pitch = 'FLARE'; af.flareArm = false; }
      else if (apOn(s)) { disconnectAp(s); notice(s, 'Single-channel A/P: disconnected at 50 ft. Pilot lands.', 'warn'); }
    }
    if ((af.pitch === 'FLARE' || af.pitch === 'G/S') && h < 27 && m.atArm) af.thr = 'RETARD';
  }

  // altitude capture
  const capturable = ['MCP SPD', 'V/S', 'VNAV SPD', 'VNAV PTH', 'TO/GA'];
  if (!ac.onGround && capturable.includes(af.pitch) && !(af.pitch === 'VNAV PTH' && af.holdAlt != null)) {
    const target = af.pitch.startsWith('VNAV') ? vnavTargetAlt(s) : m.alt;
    const diff = target - ac.alt;
    const toward = Math.sign(diff) === Math.sign(ac.vs) && Math.abs(ac.vs) > 100;
    const band = Math.max(80, (Math.abs(ac.vs) / 60) * 7);
    if (af.pitch === 'TO/GA' && m.alt < ac.alt + 100 && af.goAround === false) {
      // TO/GA climbs until a new pitch mode is chosen
    } else if (toward && Math.abs(diff) < band) {
      af.captureTarget = target;
      if (af.pitch.startsWith('VNAV')) {
        af.pitch = target === m.alt && target !== s.fmc.perf.crzAlt ? 'VNAV ALT' : 'VNAV PTH';
        af.holdAlt = target;
        if (m.atArm) af.thr = 'FMC SPD';
      } else {
        af.pitch = 'ALT ACQ';
      }
      log(s, 'capture', { alt: target });
    }
  }
  if (af.pitch === 'ALT ACQ' && Math.abs(ac.alt - af.captureTarget) < 25 && Math.abs(ac.vs) < 300) {
    af.pitch = 'ALT HOLD';
    af.holdAlt = af.captureTarget;
    if (m.atArm) af.thr = 'MCP SPD';
  }
  // RETARD becomes ARM once levers are at idle
  if (af.thr === 'RETARD' && s.thrustLever <= 0.01 && !ac.onGround && af.pitch !== 'FLARE') af.thr = 'ARM';

  // VNAV top of descent
  if (af.pitch === 'VNAV PTH' && af.holdAlt != null) {
    const path = descentPathAlt(s);
    if (path != null && path < ac.alt - 50 && s.fmc.perf.crzAlt && ac.alt > (s.fmc.perf.crzAlt - 200)) {
      if (m.alt < ac.alt - 200) {
        af.holdAlt = null; // start descent on path
        log(s, 'topOfDescent');
        notice(s, 'Top of descent');
      } else if (s.t % 6 < dt) {
        notice(s, 'RESET MCP ALT', 'warn');
      }
    }
  }
}

function motion(s, dt) {
  const ac = s.ac;
  const af = s.af;
  const m = s.mcp;
  const tas = tasFromIas(ac.ias, ac.alt);
  const following = apOn(s) || fdOn(s); // the "pilot" flies the flight director

  // ----- thrust
  let leverCmd = s.thrustLever;
  const atActive = m.atArm && af.thr && af.thr !== 'ARM' && af.thr !== 'THR HLD';
  const idle = 0;
  const lev = (n1) => clamp((n1 - IDLE_N1) / (TO_N1 + 2 - IDLE_N1), 0, 1);
  if (atActive) {
    if (af.thr === 'N1') leverCmd = lev(s.af.toga || ac.onGround ? TO_N1 : CLB_N1);
    else if (af.thr === 'GA') leverCmd = lev(CLB_N1 - 4);
    else if (af.thr === 'RETARD') leverCmd = idle;
    else if (af.thr === 'MCP SPD' || af.thr === 'FMC SPD') {
      const tgt = targetSpeed(s);
      const need = n1Required(s, ac.ias, ac.vs) + (tgt - ac.ias) * 1.6;
      leverCmd = lev(clamp(need, IDLE_N1, CLB_N1));
    }
    s.thrustLever = approach(s.thrustLever, leverCmd, 0.12, dt);
  }
  const n1 = (s.eng[0].n1 + s.eng[1].n1) / 2;
  const running = s.eng.filter((e) => e.running).length;

  // ----- on the ground
  if (ac.onGround) {
    const braking = s.sw.parkBrake === 'SET';
    let acc = running ? (n1 - 38) * 0.075 : -1;
    if (braking) acc = Math.min(acc, 0) - 2;
    if (ac.ias < 1 && acc < 0) acc = 0;
    if (afterLanding(s)) acc = -3.5;
    ac.ias = Math.max(0, ac.ias + acc * dt);
    ac.vs = 0;
    const vr = s.fmc.takeoff.vr ?? 145;
    if (!afterLanding(s) && ac.ias >= vr) ac.pitch = approach(ac.pitch, 15, 3, dt);
    else ac.pitch = approach(ac.pitch, 0, 2, dt);
    if (ac.pitch > 8 && ac.ias > vr + 3 && fire(s, FLIGHT, s, 'flight', 'LIFTOFF')) {
      ac.onGround = false;
      ac.vs = 600;
      log(s, 'liftoff');
    }
    Object.assign(ac, move(ac, ac.hdg, (ac.ias / 3600) * dt));
    return;
  }

  // ----- vertical
  const tgtSpd = targetSpeed(s);
  let vsTarget = ac.vs;
  const speedOnPitch = following && isSpeedOnPitch(af.pitch);
  if (speedOnPitch) {
    ac.ias = approach(ac.ias, tgtSpd, 1.6, dt);
    const excess = n1 - n1Required(s, ac.ias, 0);
    const climb = excess > 0 ? excess * 140 * (1 - ac.alt / 55000) : excess * 95;
    vsTarget = clamp(climb, -4500, 4000);
    if (af.pitch === 'TO/GA') vsTarget = clamp(vsTarget, 0, 3500);
    if (af.pitch === 'MCP SPD' && Math.sign(m.alt - ac.alt) !== Math.sign(vsTarget) && Math.abs(m.alt - ac.alt) > 50) {
      // LVL CHG never climbs away from the selected altitude
      vsTarget = 0;
    }
  } else {
    if (following) {
      switch (af.pitch) {
        case 'V/S': vsTarget = m.vs ?? 0; break;
        case 'ALT HOLD':
        case 'VNAV ALT': vsTarget = clamp((af.holdAlt - ac.alt) * 6, -1000, 1000); break;
        case 'ALT ACQ': vsTarget = clamp((af.captureTarget - ac.alt) * 5, -Math.abs(ac.vs) - 200, Math.abs(ac.vs) + 200); break;
        case 'VNAV PTH': {
          if (af.holdAlt != null) vsTarget = clamp((af.holdAlt - ac.alt) * 6, -1000, 1000);
          else {
            const path = descentPathAlt(s) ?? ac.alt;
            const gs = tas;
            vsTarget = clamp(-gs * 5.3 + (path - ac.alt) * 3, -3500, 0);
          }
          break;
        }
        case 'G/S': {
          const dev = ilsDeviation(s);
          vsTarget = dev ? clamp(-tas * 5.3 + (dev.gsAlt - ac.alt) * 4, -1500, 500) : -700;
          break;
        }
        case 'FLARE': vsTarget = clamp(-agl(s) * 8, -600, -100); break;
        case 'CWS P': vsTarget = af.holdVs ?? 0; break;
        default: vsTarget = ac.vs;
      }
    }
    // speed from thrust balance
    const need = n1Required(s, ac.ias, ac.vs);
    ac.ias += clamp((n1 - need) * 0.09, -2.5, 2.5) * dt;
  }
  ac.vs = approach(ac.vs, vsTarget, 500, dt);
  ac.alt += (ac.vs / 60) * dt;

  // ----- lateral
  let hdgTarget = ac.hdg;
  let bankLimit = 25;
  if (following) {
    switch (af.roll) {
      case 'HDG SEL': hdgTarget = m.hdg; bankLimit = m.bank; break;
      case 'LNAV': {
        const t = lnavTarget(s);
        if (t) hdgTarget = t.hdg;
        break;
      }
      case 'VOR/LOC': {
        const dev = ilsDeviation(s);
        if (dev) hdgTarget = norm360(dev.ils.crs - clamp(dev.xtk * 60, -30, 30));
        break;
      }
      default: hdgTarget = ac.hdg;
    }
  }
  const err = angleDiff(ac.hdg, hdgTarget);
  const bankTarget = clamp(err * 2.5, -bankLimit, bankLimit);
  ac.bank = approach(ac.bank, bankTarget, 5, dt);
  const turnRate = (1091 * Math.tan((ac.bank * Math.PI) / 180)) / Math.max(tas, 100);
  ac.hdg = norm360(ac.hdg + turnRate * dt);
  Object.assign(ac, move(ac, ac.hdg, (tas / 3600) * dt));
  if (af.roll === 'LNAV' || af.lnavArm) sequenceLnav(s, tas);

  // ----- pitch for display: flight path angle plus angle of attack
  const fpa = (Math.atan2(ac.vs, tas * 101.3) * 180) / Math.PI;
  const aoa = clamp(((stallSpeed(s) * 1.3) / Math.max(ac.ias, 60)) ** 2 * 4.5, 0, 14);
  ac.pitch = fpa + aoa;

  // ----- touchdown
  if (ac.alt <= ac.fieldElev) {
    log(s, 'touchdown', { vs: Math.round(ac.vs) });
    notice(s, `Touchdown at ${Math.round(-ac.vs)} fpm`);
    ac.alt = ac.fieldElev;
    ac.onGround = true;
    ac.vs = 0;
    fire(s, FLIGHT, s, 'flight', 'TOUCHDOWN');
    if (s.sw.speedbrake === 'ARMED') s.sw.speedbrake = 'UP';
    af.pitch = af.pitch === 'FLARE' ? '' : af.pitch;
    af.roll = af.roll === 'VOR/LOC' ? 'ROLLOUT' : af.roll;
    if (m.atArm) af.thr = '';
  }
}

function warnings(s) {
  const ac = s.ac;
  const a = s.alerts;
  const set = (name, on, mistakeText) => {
    if (on && !a.has(name)) {
      a.add(name);
      s.masterCaution = true;
      if (mistakeText) mistake(s, name, mistakeText);
    } else if (!on && a.has(name) && name !== 'A/P DISENGAGE' && name !== 'A/T DISENGAGE') a.delete(name);
  };
  const n1 = (s.eng[0].n1 + s.eng[1].n1) / 2;
  const flapsOk = s.flapPos >= 1 && s.flapPos <= 25;
  set('TAKEOFF CONFIG', s.flight === 'ground' && n1 > 60 &&
    (!flapsOk || s.sw.parkBrake === 'SET' || s.sw.speedbrake === 'UP'), 'Takeoff config warning: check flaps, parking brake, speed brake');
  set('FLAP OVERSPEED', !ac.onGround && s.flapPos > 0.5 && ac.ias > FLAP_PLACARD[s.flapLever] + 3,
    `Flap placard exceeded: flaps ${s.flapLever} limit ${FLAP_PLACARD[s.flapLever]} kt`);
  set('GEAR OVERSPEED', !ac.onGround && s.gearPos > 0.05 && s.gearPos < 0.95 && ac.ias > 270, 'Gear moved above 270 kt');
  set('STALL', !ac.onGround && ac.ias < stallSpeed(s), 'Stick shaker: below minimum speed');
  set('GEAR', !ac.onGround && s.gearPos < 0.99 && s.flapPos >= 25 - 0.1, 'Landing configuration: gear not down with flaps 25+');
  set('OVERSPEED', ac.ias > 345, 'Overspeed: above VMO 340 kt');
}

// ---------------------------------------------------------------- presets

// Put the aircraft into a fully powered, engines-running state.
export function makeRunning(s) {
  const set = (id, v) => { s.sw[id] = v; };
  set('elec.bat', 'ON');
  s.apu.phase = 'off';
  for (const id of ['fuel.lFwd', 'fuel.lAft', 'fuel.rFwd', 'fuel.rAft']) set(id, 'ON');
  set('irs.left', 'NAV'); set('irs.right', 'NAV');
  s.irs.forEach((i) => { i.phase = 'nav'; });
  s.fmc.posInit.irsPosSet = true;
  s.fmc.posInit.refAirport = 'QAAL';
  for (const id of ['hyd.eng1', 'hyd.eng2', 'hyd.elec1', 'hyd.elec2']) set(id, 'ON');
  for (const id of ['heat.winLSide', 'heat.winLFwd', 'heat.winRFwd', 'heat.winRSide', 'heat.probeA', 'heat.probeB']) set(id, 'ON');
  set('yawDamper', 'ON');
  set('emerExit', 'ARMED');
  set('sign.belts', 'ON'); set('sign.noSmoke', 'ON');
  set('air.packL', 'AUTO'); set('air.packR', 'AUTO'); set('air.isol', 'AUTO');
  set('air.apuBleed', 'OFF');
  set('eng.start1', 'OFF'); set('eng.start2', 'OFF');
  set('lt.position', 'STEADY'); set('lt.anticoll', 'ON'); set('lt.logo', 'ON');
  set('startLever1', 'IDLE'); set('startLever2', 'IDLE');
  set('elec.gen1', 'ON'); set('elec.gen2', 'ON');
  set('parkBrake', 'SET');
  s.eng.forEach((e) => Object.assign(e, { n1: IDLE_N1, n2: IDLE_N2, egt: 420, ff: 0.3, phase: 'running', valve: false }));
  s.bus = ['GEN1', 'GEN2'];
}
