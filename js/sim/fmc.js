// Flight management computer: route, legs, performance data.
// The CDU (js/cdu/cdu.js) edits this; LNAV and VNAV read it.
//
// Two copies of the plan exist, like the real FMC: `active` (what the
// aircraft flies) and `mod` (pending edits, shown as MOD with EXEC lit).

import { AIRPORTS, airwaySegment, findPoint, runwayInfo, AIRWAYS } from './navdata.js';
import { bearing, distance } from './geo.js';
import { send } from '../core/machine.js';
import { ROUTE } from '../core/machines.js';

export function createFmc() {
  return {
    posInit: { refAirport: null, gate: null, irsPosSet: false },
    active: null,
    mod: null,
    route: ROUTE.initial, // empty | draft | pending | active | modified (see ROUTE)
    activeLeg: 1, // index into active.legs of the TO waypoint
    perf: { zfw: null, reserves: null, costIndex: null, crzAlt: null, fuel: 9.2, transAlt: 18000 },
    perfMod: null,
    n1Limit: 'TO',
    takeoff: { flaps: null, v1: null, vr: null, v2: null, sel: { v1: false, vr: false, v2: false }, accelHt: 1000 },
    approach: { flaps: null, vref: null },
    messages: [],
  };
}

const clone = (o) => JSON.parse(JSON.stringify(o));

export function emptyPlan() {
  return { origin: null, dest: null, depRwy: null, fltNo: null, sid: null, star: null, appr: null, segments: [], legs: [] };
}

// Every route change goes through ROUTE. `log` (optional) records the change.
export function routeEvent(fmc, event, log) {
  const from = fmc.route;
  const ctx = { complete: !!(fmc.mod?.origin && fmc.mod?.dest) };
  const ok = send(ROUTE, fmc, 'route', event, ctx);
  if (ok && log) log({ type: 'state', machine: 'route', from, to: fmc.route, event });
  return ok || ROUTE.next(from, event, ctx) === from;
}

// Plan that the CDU should edit: existing mod, or a copy of active.
export function editablePlan(fmc) {
  if (!fmc.mod) fmc.mod = fmc.active ? clone(fmc.active) : emptyPlan();
  routeEvent(fmc, 'EDIT');
  return fmc.mod;
}

// ACTIVATE on RTE or LEGS. Returns false when the route is not complete.
export const activate = (fmc, log) => routeEvent(fmc, 'ACTIVATE', log);

const routeExecutable = (fmc) => fmc.route === 'pending' || fmc.route === 'modified';
export const hasMod = (fmc) => routeExecutable(fmc) || !!fmc.perfMod;
// Active route has unexecuted changes (pages show MOD and <ERASE).
export const isModified = (fmc) => fmc.route === 'modified';

export function execute(fmc, log) {
  if (fmc.perfMod) {
    Object.assign(fmc.perf, fmc.perfMod);
    fmc.perfMod = null;
  }
  if (routeExecutable(fmc) && fmc.mod) {
    const wasActive = !!fmc.active;
    const prevTo = wasActive ? fmc.active.legs[fmc.activeLeg]?.ident : null;
    fmc.active = fmc.mod;
    fmc.mod = null;
    if (!wasActive) fmc.activeLeg = 1;
    else if (fmc.active.directTo) {
      fmc.activeLeg = 1;
    } else {
      // keep flying toward the same waypoint if it still exists
      const i = fmc.active.legs.findIndex((l, k) => k > 0 && l.ident === prevTo);
      fmc.activeLeg = i > 0 ? i : Math.min(fmc.activeLeg, fmc.active.legs.length - 1);
    }
    delete fmc.active.directTo;
    routeEvent(fmc, 'EXEC', log);
  }
  return true;
}

export function erase(fmc, log) {
  fmc.mod = null;
  fmc.perfMod = null;
  routeEvent(fmc, 'ERASE', log);
}

// ---- building legs from the route -------------------------------------

const leg = (ident, extra = {}) => {
  const p = findPoint(ident);
  return { ident, x: p.x, y: p.y, alt: null, spd: null, ...extra };
};

function rwyLeg(apt, rwy, extra = {}) {
  const r = runwayInfo(apt, rwy);
  return { ident: `RW${rwy}`, x: r.thr.x, y: r.thr.y, alt: { type: 'at', ft: r.elev + 50 }, spd: null, runway: true, ...extra };
}

export function rebuildLegs(plan) {
  const legs = [];
  if (plan.origin) {
    if (plan.depRwy) legs.push(rwyLeg(plan.origin, plan.depRwy, { alt: null, origin: true }));
    else legs.push({ ...leg(plan.origin), origin: true });
  }
  // SID
  if (plan.sid) {
    const sid = AIRPORTS[plan.origin].sids[plan.sid];
    for (const l of sid.legs) legs.push(leg(l.fix, { alt: l.alt ?? null, spd: l.spd ?? null, proc: plan.sid }));
  }
  // en-route segments
  let last = legs.length ? legs[legs.length - 1].ident : null;
  for (const seg of plan.segments) {
    if (!seg.to) continue;
    if (seg.via === 'DIRECT') {
      legs.push(leg(seg.to));
    } else {
      const fixes = airwaySegment(seg.via, last, seg.to) || [seg.to];
      for (const f of fixes) legs.push(leg(f, { via: seg.via }));
    }
    last = seg.to;
  }
  // arrival + approach
  const arrival = [];
  if (plan.dest && plan.star) {
    for (const l of AIRPORTS[plan.dest].stars[plan.star].legs) arrival.push(leg(l.fix, { alt: l.alt ?? null, spd: l.spd ?? null, proc: plan.star }));
  }
  if (plan.dest && plan.appr) {
    const ap = AIRPORTS[plan.dest].approaches[plan.appr];
    for (const l of ap.legs) arrival.push(leg(l.fix, { alt: l.alt ?? null, spd: l.spd ?? null, proc: plan.appr }));
    arrival.push(rwyLeg(plan.dest, ap.runway, { proc: plan.appr }));
    for (const l of ap.missed) arrival.push(leg(l.fix, { alt: l.alt ?? null, proc: plan.appr, missed: true }));
  } else if (plan.dest) {
    arrival.push({ ...leg(plan.dest), dest: true });
  }
  if (arrival.length) {
    // Join en-route to arrival. If the last en-route fix is the first arrival
    // fix, merge them; otherwise leave a discontinuity like the real box.
    const lastIdent = legs.length ? legs[legs.length - 1].ident : null;
    if (lastIdent && lastIdent === arrival[0].ident) {
      legs[legs.length - 1] = { ...arrival[0] };
      arrival.shift();
    } else if (legs.length) {
      legs.push({ disco: true, ident: 'DISCO' });
    }
    legs.push(...arrival);
  }
  plan.legs = legs;
  return plan;
}

// ---- LEGS page edits ---------------------------------------------------

// Entering an ident at a LEGS row. Row is the index into plan.legs.
// Returns null on success or an error message.
export function legsEnterIdent(fmc, rowIndex, ident, aircraftPos) {
  const plan = editablePlan(fmc);
  const legs = plan.legs;
  const existing = legs.findIndex((l, k) => k >= rowIndex && !l.disco && l.ident === ident);
  const isActiveRow = rowIndex === fmc.activeLeg && fmc.active;
  if (existing >= 0) {
    // Close up: remove everything between rowIndex and the existing fix.
    legs.splice(rowIndex, existing - rowIndex);
  } else {
    const p = findPoint(ident);
    if (!p) return 'NOT IN DATA BASE';
    legs.splice(rowIndex, 0, leg(ident), { disco: true, ident: 'DISCO' });
  }
  if (isActiveRow && aircraftPos) {
    // Direct-to: replace everything before the new TO with present position.
    legs.splice(0, rowIndex, { ident: 'PPOS', x: aircraftPos.x, y: aircraftPos.y, ppos: true });
    plan.directTo = true;
  }
  tidyDiscos(legs);
  return null;
}

export function legsDelete(fmc, rowIndex) {
  const plan = editablePlan(fmc);
  const legs = plan.legs;
  const l = legs[rowIndex];
  if (!l) return 'INVALID DELETE';
  if (l.disco) legs.splice(rowIndex, 1);
  else {
    legs.splice(rowIndex, 1, { disco: true, ident: 'DISCO' });
  }
  tidyDiscos(legs);
  return null;
}

function tidyDiscos(legs) {
  for (let i = legs.length - 1; i > 0; i--) {
    if (legs[i].disco && legs[i - 1].disco) legs.splice(i, 1);
  }
  while (legs.length && legs[legs.length - 1].disco) legs.pop();
}

// "250/10000", "/FL120", "/8000A", "/6000B", "230/"
export function parseConstraint(text) {
  const m = /^(\d{3})?\/(FL\d{3}|\d{3,5})?([AB])?$/.exec(text);
  if (!m || (!m[1] && !m[2])) return null;
  const out = {};
  if (m[1]) out.spd = +m[1];
  if (m[2]) {
    const ft = m[2].startsWith('FL') ? +m[2].slice(2) * 100 : +m[2];
    out.alt = { type: m[3] === 'A' ? 'above' : m[3] === 'B' ? 'below' : 'at', ft };
  }
  return out;
}

export function legsSetConstraint(fmc, rowIndex, text) {
  const c = parseConstraint(text);
  if (!c) return 'INVALID ENTRY';
  const plan = editablePlan(fmc);
  const l = plan.legs[rowIndex];
  if (!l || l.disco) return 'INVALID ENTRY';
  if (c.spd) l.spd = c.spd;
  if (c.alt) l.alt = c.alt;
  return null;
}

// ---- geometry for LEGS and LNAV ---------------------------------------

export function legGeometry(legs, i) {
  const l = legs[i];
  if (!l || l.disco || i === 0) return { crs: null, dist: null };
  let j = i - 1;
  if (legs[j]?.disco) return { crs: null, dist: null };
  return { crs: bearing(legs[j], l), dist: distance(legs[j], l) };
}

export function routeDistance(plan) {
  let d = 0;
  for (let i = 1; i < plan.legs.length; i++) {
    const g = legGeometry(plan.legs, i);
    if (g.dist && !plan.legs[i].missed) d += g.dist;
  }
  return d;
}

export const fmtAlt = (alt, transAlt = 18000) => {
  if (!alt) return '';
  const v = alt.ft >= transAlt ? `FL${String(Math.round(alt.ft / 100)).padStart(3, '0')}` : String(alt.ft);
  return v + (alt.type === 'above' ? 'A' : alt.type === 'below' ? 'B' : '');
};

// ---- performance -------------------------------------------------------

export function grossWeight(fmc) {
  if (fmc.perf.zfw == null) return null;
  return +(fmc.perf.zfw + fmc.perf.fuel).toFixed(1);
}

// Takeoff speeds by flap setting and weight (tonnes). Approximate 737-800 values.
export function takeoffSpeeds(flaps, gw) {
  if (gw == null || flaps == null) return null;
  const base = { 1: 158, 5: 152, 10: 148, 15: 145, 25: 141 }[flaps];
  if (!base) return null;
  const v2 = Math.round(base + (gw - 70) * 1.1);
  return { v1: v2 - 8, vr: v2 - 5, v2 };
}

// Landing reference speeds (VREF) by flap.
export function vrefs(landingWeight) {
  if (landingWeight == null) return null;
  const v30 = Math.round(141 + (landingWeight - 60) * 1.2);
  return { 15: v30 + 9, 30: v30, 40: v30 - 6 };
}

// Flap manoeuvre speeds: VREF40 + 70/50/30/30/20/10.
export function flapManeuverSpeeds(landingWeight) {
  const v = vrefs(landingWeight ?? 60);
  const v40 = v[40];
  return { 0: v40 + 70, 1: v40 + 50, 5: v40 + 30, 10: v40 + 30, 15: v40 + 20, 25: v40 + 10, 30: v[30], 40: v40 };
}

export function routeIsComplete(plan) {
  return !!(plan && plan.origin && plan.dest && plan.legs.length > 1);
}

export function validAirway(a) { return !!AIRWAYS[a]; }
