// Course mode: the drills in a sensible order, with a short "why" brief
// before each lesson, a checklist to read after the flow, and saved progress.
// The full flight chains the lessons gate to gate. Ground legs keep the
// aircraft as you left it; airborne legs skip time (taxi, climb, descent)
// by loading the next preset.
//
// Flows are simplified from public 737NG normal procedures. This is a
// trainer for flight-sim fans, not a type rating.

import { DRILLS } from './drills.js';

const on = (id) => (s) => s.sw[id] === 'ON';
const apOn = (s) => s.mcp.cmdA || s.mcp.cmdB;

// One entry per lesson. why: why the flow exists. checklist: read after
// the flow; check(s) says whether the item is really in that state.
export const LESSONS = {
  powerUp: {
    unit: 'At the gate',
    why: 'An aircraft at the gate is dead until you give it power. The battery wakes the essential buses, the APU gives you electrics and air without ground support, and the IRS needs about ten minutes of stillness to find north. Start the APU early so it is ready when you need it.',
    checklist: [
      { item: 'Battery', resp: 'ON', check: on('elec.bat') },
      { item: 'APU', resp: 'RUNNING', check: (s) => s.apu.phase === 'running' },
      { item: 'Buses', resp: 'ON APU', check: (s) => s.bus[0] === 'APU' && s.bus[1] === 'APU' },
      { item: 'Emergency exit lights', resp: 'ARMED', check: (s) => s.sw.emerExit === 'ARMED' },
      { item: 'IRS mode selectors', resp: 'NAV', check: (s) => s.sw['irs.left'] === 'NAV' && s.sw['irs.right'] === 'NAV' },
    ],
  },
  preflight: {
    unit: 'At the gate',
    why: 'The overhead flow is a fixed path: left to right, top to bottom. Pilots learn the path, not a list, so nothing gets missed. Pumps before engines, heat before cold air, signs before passengers, pressurization before takeoff.',
    checklist: [
      { item: 'Yaw damper', resp: 'ON', check: on('yawDamper') },
      { item: 'Fuel pumps', resp: 'MAIN TANKS ON', check: (s) => ['fuel.lFwd', 'fuel.lAft', 'fuel.rFwd', 'fuel.rAft'].every((k) => s.sw[k] === 'ON') },
      { item: 'Window heat', resp: 'ON', check: (s) => ['heat.winLSide', 'heat.winLFwd', 'heat.winRFwd', 'heat.winRSide'].every((k) => s.sw[k] === 'ON') },
      { item: 'Hydraulic pumps', resp: 'ON', check: (s) => ['hyd.elec1', 'hyd.elec2', 'hyd.eng1', 'hyd.eng2'].every((k) => s.sw[k] === 'ON') },
      { item: 'Pressurization', resp: 'FLT ALT 24000', check: (s) => s.sw['press.fltAlt'] === 24000 },
    ],
  },
  fmc: {
    unit: 'At the gate',
    why: 'The FMC flies the route, computes the speeds and plans the descent. If you put in garbage, it will fly garbage very precisely. The order is the same every time: position, route, performance, takeoff. EXEC only when the light is on and you agree with the change.',
    checklist: [
      { item: 'Route', resp: 'ACTIVE', check: (s) => !!s.fmc.active },
      { item: 'Cruise altitude', resp: 'FL240', check: (s) => s.fmc.perf.crzAlt === 24000 },
      { item: 'Takeoff flaps', resp: '5', check: (s) => s.fmc.takeoff.flaps === 5 },
      { item: 'V speeds', resp: 'SET', check: (s) => !!(s.fmc.takeoff.sel.v1 && s.fmc.takeoff.sel.vr && s.fmc.takeoff.sel.v2) },
    ],
  },
  engineStart: {
    unit: 'At the gate',
    why: 'Bleed air from the APU spins the starter. Packs go off so all of that air goes to the engine. Fuel only goes in at 25% N2, when the engine turns fast enough to light cleanly; too early risks a hot start. Engine 2 goes first because it powers hydraulic system B, which has the brakes.',
    checklist: [
      { item: 'Anti collision light', resp: 'ON', check: on('lt.anticoll') },
      { item: 'Engines', resp: 'RUNNING', check: (s) => s.eng[0].running && s.eng[1].running },
      { item: 'Generators', resp: 'ON BUS', check: (s) => s.bus[0] === 'GEN1' && s.bus[1] === 'GEN2' },
      { item: 'Probe heat', resp: 'ON', check: (s) => s.sw['heat.probeA'] === 'ON' && s.sw['heat.probeB'] === 'ON' },
      { item: 'APU', resp: 'OFF', check: (s) => s.sw['apu.switch'] === 'OFF' },
    ],
  },
  takeoff: {
    unit: 'Takeoff and cruise',
    why: 'Set the MCP before you move: speed V2, the first heading and altitude, flight directors on. TO/GA sets takeoff thrust and the flight director pitch. After takeoff the flaps come up on a speed schedule, never by time, and the autopilot goes on once you are clean of the ground.',
    checklist: [
      { item: 'Landing gear', resp: 'UP AND OFF', check: (s) => s.sw.gear === 'OFF' || s.sw.gear === 'UP' },
      { item: 'Flaps', resp: 'UP', check: (s) => s.flapLever === 0 },
      { item: 'Autopilot', resp: 'ENGAGED', check: apOn },
    ],
  },
  atc: {
    unit: 'Takeoff and cruise',
    why: 'Controllers expect a turn or level change to start within seconds. Set the window first, then pick the mode, then check the FMA at the top of the PFD: that line is the truth about what the aircraft is doing, not the button you pressed.',
    checklist: [
      { item: 'Altitude', resp: 'MCP ALT SET', check: (s) => s.mcp.alt === 22000 },
      { item: 'Pitch mode', resp: 'VNAV', check: (s) => s.af.pitch.startsWith('VNAV') },
      { item: 'Autopilot', resp: 'ENGAGED', check: apOn },
    ],
  },
  approach: {
    unit: 'Approach and landing',
    why: 'Slow down before you configure. Each flap setting has a limit speed, and the gear adds drag that helps you slow on the glideslope. Arm APP only when cleared, and set the missed approach altitude once the glideslope is captured, so a go-around is ready.',
    checklist: [
      { item: 'Speed brake', resp: 'ARMED', check: (s) => s.sw.speedbrake === 'ARMED' || s.sw.speedbrake === 'UP' },
      { item: 'Landing gear', resp: 'DOWN', check: (s) => s.sw.gear === 'DN' },
      { item: 'Flaps', resp: '30, GREEN LIGHT', check: (s) => s.flapLever >= 30 },
      { item: 'Autobrake', resp: '2', check: (s) => s.sw.autobrake === '2' },
    ],
  },
  goAround: {
    unit: 'Approach and landing',
    why: 'A go-around is rare, quick and busy. The first three actions are always the same: TO/GA, flaps 15, gear up with a positive rate. Practise them until your hands do it without you, because the real one comes with no warning.',
    checklist: [
      { item: 'Landing gear', resp: 'UP', check: (s) => s.sw.gear !== 'DN' },
      { item: 'Flaps', resp: '1 OR UP', check: (s) => s.flapLever <= 1 },
      { item: 'Altitude', resp: '4000', check: (s) => Math.abs(s.ac.alt - 4000) < 150 },
    ],
  },
};

export const COURSE = DRILLS.map((d) => ({ id: d.id, drill: d, ...LESSONS[d.id] }));
export const UNITS = [...new Set(COURSE.map((l) => l.unit))];

// Full flight: gate to gate. keep = start from the state the last leg left.
// skip = what the time skip covers, shown between legs.
export const FULL_FLIGHT = {
  id: 'fullFlight',
  title: 'Full flight, gate to gate',
  blurb: 'Every flow in one go: QAAL to QBRK. Time skips over the taxi, the climb and the descent.',
  legs: [
    { id: 'powerUp' },
    { id: 'preflight', keep: true },
    { id: 'fmc', keep: true },
    { id: 'engineStart', keep: true },
    { id: 'takeoff', skip: 'Taxi to runway 34' },
    { id: 'atc', skip: 'Climb to FL240' },
    { id: 'approach', skip: 'Descent into QBRK' },
  ],
};

// ---------------------------------------------------------------- progress

const KEY = 'fd737.course';
const store = () => (typeof localStorage === 'undefined' ? null : localStorage);

export function loadProgress() {
  try { return { done: {}, unlockAll: false, ...JSON.parse(store()?.getItem(KEY) || '{}') }; } catch { return { done: {}, unlockAll: false }; }
}
export function saveProgress(p) { store()?.setItem(KEY, JSON.stringify(p)); }

// Record a finished lesson. stars: 0-3 (Learn mode counts as 1).
export function completeLesson(p, id, stars) {
  p.done[id] = Math.max(p.done[id] ?? 0, stars, 1);
  return p;
}

export function isUnlocked(p, id) {
  if (p.unlockAll) return true;
  if (id === FULL_FLIGHT.id) return COURSE.every((l) => l.id === 'goAround' || p.done[l.id]);
  const i = COURSE.findIndex((l) => l.id === id);
  return i <= 0 || !!p.done[COURSE[i - 1].id];
}

// The lesson to offer on "Continue": the first one not done yet.
export function nextLesson(p) {
  return COURSE.find((l) => !p.done[l.id]) ?? null;
}

// ---------------------------------------------------------------- coaching

// What a mistake means and where to look. Keys are the sim's mistake codes.
export const COACH = {
  startLeverEarly: { target: 'ped:startLever2', why: 'Fuel went in before the engine turned fast enough. Below 25% N2 the airflow is too weak to carry the heat away: that is how hot starts happen.' },
  'TAKEOFF CONFIG': { target: 'ped:flaps', why: 'Thrust went up with the aircraft not ready to fly: flaps outside 1 to 25, parking brake set, or speed brake up. The horn is there because people really have tried.' },
  'FLAP OVERSPEED': { target: 'ped:flaps', why: 'Each flap setting has a placard speed. Above it the air loads can damage the flaps. Slow down first, then extend.' },
  'GEAR OVERSPEED': { target: 'ped:gear', why: 'The gear doors are not built for high speed air while they move. Keep gear operation below 270 kt.' },
  STALL: { target: 'mcp:spd', why: 'Speed fell below the minimum for this configuration. Add thrust, lower the nose, and check the autothrottle mode on the FMA.' },
  GEAR: { target: 'ped:gear', why: 'Flaps 25 or more with the gear up means you are configured to land without wheels. Gear down before landing flaps.' },
  OVERSPEED: { target: 'mcp:spd', why: 'Above VMO, the maximum operating speed. Reduce thrust, and in a descent use the speed brake.' },
};

// Per step: time taken, plus the mistakes made during it.
export function debrief(run, log) {
  const t0 = run.started ?? 0;
  const ms = log.filter((l) => l.type === 'mistake' && l.t >= t0 && (run.finished == null || l.t <= run.finished + 0.01));
  let prev = 0;
  return run.drill.steps.map((st, i) => {
    const end = run.stepTimes[i];
    const row = {
      text: st.text,
      took: end == null ? null : end - prev,
      at: end ?? null,
      mistakes: ms.filter((m) => m.t - t0 >= prev && (end == null || m.t - t0 <= end)).map((m) => m.text),
    };
    if (end != null) prev = end;
    return row;
  });
}
