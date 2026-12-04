// 737 CDU (control display unit). Pure logic: builds page content and handles
// key presses. The UI (js/ui/cduView.js) draws it.
//
// A page is { title, page: [n, of] | null, rows: [6 x { lt, rt, l, r }] }.
// Each cell is a string or { t, c } where c is a style: small, big, mag,
// green, cyan, box, inv (reverse video), white.

import {
  editablePlan, activate, isModified, execute, erase, hasMod, rebuildLegs, legsEnterIdent, legsDelete, legsSetConstraint,
  legGeometry, fmtAlt, grossWeight, takeoffSpeeds, vrefs, routeDistance, validAirway, emptyPlan,
} from '../sim/fmc.js';
import { AIRPORTS, AIRWAYS, findPoint, runwayInfo } from '../sim/navdata.js';
import { acPowered, irsAligned, activeIls, distanceToGo, topOfDescentNm, fmcTargetSpeed } from '../sim/aircraft.js';
import { distance } from '../sim/geo.js';
import { SCRATCHPAD } from '../core/machines.js';

const S = (t, c) => ({ t: String(t), c });
const BOX = (n) => S('□'.repeat(n), 'box');
const DASH = (n) => '-'.repeat(n);
const blankRows = () => Array.from({ length: 6 }, () => ({ lt: '', rt: '', l: '', r: '' }));
const pad3 = (n) => String(Math.round(n)).padStart(3, '0');

export function createCdu() {
  return { page: 'IDENT', sub: 0, sp: '', msg: null, msgQueue: [] };
}

// ---------------------------------------------------------------- lat/lon
const LAT0 = 47.0;
const LON0 = -122.0;
export function toLatLon(p) {
  return { lat: LAT0 + p.y / 60, lon: LON0 + p.x / (60 * Math.cos((LAT0 * Math.PI) / 180)) };
}
export function fmtLatLon(p) {
  const { lat, lon } = toLatLon(p);
  const f = (v, w, pos, neg) => {
    const a = Math.abs(v);
    const d = Math.floor(a);
    const m = (a - d) * 60;
    return `${v >= 0 ? pos : neg}${String(d).padStart(w, '0')}°${m.toFixed(1).padStart(4, '0')}`;
  };
  return `${f(lat, 2, 'N', 'S')} ${f(lon, 3, 'E', 'W')}`;
}
function parseLatLon(text) {
  const m = /^([NS])(\d{2})(\d{2}\.\d)([EW])(\d{3})(\d{2}\.\d)$/.exec(text.replace(/[° ]/g, ''));
  if (!m) return null;
  const lat = (+m[2] + +m[3] / 60) * (m[1] === 'S' ? -1 : 1);
  const lon = (+m[5] + +m[6] / 60) * (m[4] === 'W' ? -1 : 1);
  return { y: (lat - LAT0) * 60, x: (lon - LON0) * 60 * Math.cos((LAT0 * Math.PI) / 180) };
}

const logTo = (s) => (e) => s.log.push({ t: s.t, ...e });

// ---------------------------------------------------------------- messages
function msg(cdu, text) { cdu.msg = text; }

// ---------------------------------------------------------------- keys

export function cduKey(s, cdu, key) {
  if (!acPowered(s)) return;
  s.log.push({ t: s.t, type: 'cdu', key, page: cdu.page });
  const pages = {
    'INIT REF': initRefTarget, RTE: () => 'RTE', CLB: () => 'CLB', CRZ: () => 'CRZ', DES: () => 'DES',
    MENU: () => 'MENU', LEGS: () => 'LEGS', 'DEP ARR': () => 'DEPARR', HOLD: () => 'HOLD', PROG: () => 'PROG',
    'N1 LIMIT': () => 'N1LIMIT', FIX: () => 'FIX',
  };
  if (pages[key]) {
    cdu.page = pages[key](s, cdu);
    cdu.sub = 0;
    if (key === 'RTE' && s.fmc.active) cdu.sub = 0;
    return;
  }
  if (key === 'EXEC') {
    if (!hasMod(s.fmc)) return;
    execute(s.fmc, logTo(s));
    s.log.push({ t: s.t, type: 'exec' });
    if (cdu.page === 'RTE' && s.fmc.active && !s.fmc.perf.crzAlt) { /* stay */ }
    return;
  }
  if (key === 'NEXT PAGE' || key === 'PREV PAGE') {
    const pg = renderPage(s, cdu);
    if (pg.page) {
      const [n, of] = pg.page;
      let k = n + (key === 'NEXT PAGE' ? 1 : -1);
      if (k > of) k = 1;
      if (k < 1) k = of;
      cdu.sub = k - 1;
    }
    return;
  }
  if (key === 'CLR' || key === 'CLR_ALL' || key === 'DEL') {
    if (!SCRATCHPAD.next(spState(cdu), key)) return;
    if (key === 'DEL') cdu.sp = 'DELETE';
    else if (key === 'CLR_ALL') { cdu.msg = null; cdu.sp = ''; }
    else if (cdu.msg) cdu.msg = null;
    else if (cdu.sp === 'DELETE') cdu.sp = '';
    else cdu.sp = cdu.sp.slice(0, -1);
    return;
  }
  if (/^LSK[LR][1-6]$/.test(key)) {
    lsk(s, cdu, key[3], +key[4]);
    return;
  }
  // characters: refused while a message or DELETE is showing
  if (!SCRATCHPAD.next(spState(cdu), 'CHAR')) return;
  let ch = key;
  if (key === 'SP') ch = ' ';
  if (key === '+/-') ch = cdu.sp.endsWith('-') ? '+' : '-';
  if (ch.length === 1 && cdu.sp.length < 22) cdu.sp += ch;
}

// Scratchpad state for the SCRATCHPAD table, derived from what it shows.
export const spState = (cdu) => (cdu.msg ? 'message' : cdu.sp === 'DELETE' ? 'delete' : cdu.sp ? 'entry' : 'empty');

function initRefTarget(s) {
  const f = s.fmc;
  if (!f.posInit.irsPosSet && !irsAligned(s)) return f.posInit.refAirport ? 'POSINIT' : 'IDENT';
  if (!f.active) return 'POSINIT';
  if (!f.perf.zfw || f.perf.crzAlt == null) return 'PERFINIT';
  return s.ac.onGround ? 'TAKEOFF' : 'APPROACH';
}

function lsk(s, cdu, side, n) {
  const pg = renderPage(s, cdu);
  const action = pg.actions?.[`${side}${n}`];
  const sp = cdu.msg ? '' : cdu.sp;
  if (!action) {
    if (sp) msg(cdu, 'INVALID ENTRY');
    return;
  }
  const res = action(sp);
  // action returns: undefined (ok, consumes scratchpad), 'keep' (ok, keep sp),
  // { sp: 'text' } to put text in scratchpad, or { err }.
  if (res && res.err) msg(cdu, res.err);
  else if (res && res.sp !== undefined) cdu.sp = res.sp;
  else if (res !== 'keep') cdu.sp = '';
  s.log.push({ t: s.t, type: 'lsk', key: `${side}${n}`, page: cdu.page });
}

// ---------------------------------------------------------------- render

export function renderPage(s, cdu) {
  const f = s.fmc;
  const fn = PAGES[cdu.page] || PAGES.IDENT;
  const pg = fn(s, cdu, f);
  pg.rows = pg.rows || blankRows();
  pg.exec = hasMod(f);
  pg.sp = cdu.msg || cdu.sp;
  pg.spIsMsg = !!cdu.msg;
  return pg;
}

const go = (cdu, page, sub = 0) => () => { cdu.page = page; cdu.sub = sub; return 'keep'; };
const modding = isModified;
const routeTitle = (f, base) => (modding(f) ? `MOD ${base}` : f.active ? `ACT ${base}` : base);

const PAGES = {
  IDENT(s, cdu) {
    const rows = blankRows();
    rows[0] = { lt: ' MODEL', rt: 'ENG RATING ', l: '737-800', r: '26K' };
    rows[1] = { lt: ' NAV DATA', rt: 'ACTIVE ', l: 'TRN2612001', r: S('DEC04JAN01/27', 'small') };
    rows[3] = { lt: ' OP PROGRAM', l: S('PRACTICE U1.0', 'small') };
    rows[5] = { l: '<INDEX', r: 'POS INIT>', lt: S('------------------------', 'small') };
    return { title: 'IDENT', rows, actions: { L6: go(cdu, 'INDEX'), R6: go(cdu, 'POSINIT') } };
  },

  INDEX(s, cdu) {
    const rows = blankRows();
    rows[0] = { lt: '', l: '<IDENT', r: 'NAV DATA>' };
    rows[1] = { l: '<POS' };
    rows[2] = { l: '<PERF' };
    rows[3] = { l: '<THRUST LIM' };
    rows[4] = { l: '<TAKEOFF' };
    rows[5] = { l: '<APPROACH' };
    return {
      title: 'INIT/REF INDEX', page: [1, 1], rows,
      actions: { L1: go(cdu, 'IDENT'), L2: go(cdu, 'POSINIT'), L3: go(cdu, 'PERFINIT'), L4: go(cdu, 'N1LIMIT'), L5: go(cdu, 'TAKEOFF'), L6: go(cdu, 'APPROACH') },
    };
  },

  POSINIT(s, cdu, f) {
    const rows = blankRows();
    const p = f.posInit;
    const ref = p.refAirport ? AIRPORTS[p.refAirport] : null;
    rows[0] = { rt: 'LAST POS ', r: fmtLatLon(s.ac) };
    rows[1] = { lt: ' REF AIRPORT', l: ref ? ref.id : BOX(4), r: ref ? fmtLatLon(ref.pos) : '' };
    rows[2] = { lt: ' GATE', l: p.gate ?? DASH(5) };
    const aligning = s.irs.some((i) => i.phase === 'aligning') && !p.irsPosSet;
    rows[3] = { lt: ' UTC (GPS)', l: utc(), rt: 'SET IRS POS ', r: p.irsPosSet ? fmtLatLon(p.irsPos ?? s.ac) : aligning ? S('□□□°□□.□ □□□□°□□.□', 'box') : '' };
    rows[4] = { lt: ' DATE', l: '04DEC26', rt: 'SET IRS HDG ', r: '' };
    rows[5] = { lt: S('------------------------', 'small'), l: '<INDEX', r: 'ROUTE>' };
    return {
      title: 'POS INIT', page: [1, 1], rows,
      actions: {
        R1: (sp) => (sp ? { err: 'INVALID ENTRY' } : { sp: fmtLatLon(s.ac).replace(/[° ]/g, '') }),
        L2: (sp) => {
          if (!sp) return 'keep';
          if (!AIRPORTS[sp]) return { err: 'NOT IN DATA BASE' };
          p.refAirport = sp;
        },
        R2: (sp) => (sp || !ref ? { err: 'INVALID ENTRY' } : { sp: fmtLatLon(ref.pos).replace(/[° ]/g, '') }),
        L3: (sp) => {
          if (!ref) return { err: 'INVALID ENTRY' };
          if (!ref.gates.includes(sp)) return { err: 'NOT IN DATA BASE' };
          p.gate = sp;
        },
        R4: (sp) => {
          if (s.irs.every((i) => i.phase === 'off')) return { err: 'INVALID ENTRY' };
          const pos = parseLatLon(sp);
          if (!pos) return { err: 'INVALID ENTRY' };
          if (distance(pos, s.ac) > 5) return { err: 'VERIFY POSITION' };
          p.irsPosSet = true;
          p.irsPos = pos;
        },
        L6: go(cdu, 'INDEX'),
        R6: go(cdu, 'RTE'),
      },
    };
  },

  RTE(s, cdu, f) {
    const plan = f.mod || f.active || emptyPlan();
    const segRows = routeRows(plan);
    const pages = 1 + Math.max(1, Math.ceil((segRows.length + 1) / 5));
    const sub = Math.min(cdu.sub, pages - 1);
    const rows = blankRows();
    const actions = {};
    const title = routeTitle(f, 'RTE 1');
    const edit = () => {
      // Before first activation, edits build a plan held in fmc.mod.
      const p = editablePlan(f);
      return p;
    };
    if (sub === 0) {
      rows[0] = { lt: ' ORIGIN', rt: 'DEST ', l: plan.origin ?? BOX(4), r: plan.dest ?? BOX(4) };
      rows[1] = { lt: ' RUNWAY', rt: 'FLT NO ', l: plan.depRwy ? `RW${plan.depRwy}` : DASH(5), r: plan.fltNo ?? DASH(10) };
      rows[2] = { lt: ' CO ROUTE', l: DASH(10) };
      rows[5] = { lt: S('------------------------', 'small'), l: modding(f) ? '<ERASE' : '<RTE 2', r: !f.active ? 'ACTIVATE>' : !f.perf.zfw ? 'PERF INIT>' : '' };
      actions.L1 = (sp) => {
        if (!AIRPORTS[sp]) return { err: sp ? 'NOT IN DATA BASE' : 'INVALID ENTRY' };
        const p = edit();
        Object.assign(p, emptyPlan(), { dest: p.dest, fltNo: p.fltNo, origin: sp });
        rebuildLegs(p);
      };
      actions.R1 = (sp) => {
        if (!AIRPORTS[sp]) return { err: sp ? 'NOT IN DATA BASE' : 'INVALID ENTRY' };
        const p = edit();
        if (p.dest !== sp) { p.star = null; p.appr = null; }
        p.dest = sp;
        rebuildLegs(p);
      };
      actions.L2 = (sp) => {
        const r = sp.replace(/^RW/, '');
        const p = edit();
        if (!p.origin) return { err: 'INVALID ENTRY' };
        if (!runwayInfo(p.origin, r)) return { err: 'NOT IN DATA BASE' };
        p.depRwy = r;
        if (p.sid && !AIRPORTS[p.origin].sids[p.sid].runways.includes(r)) p.sid = null;
        rebuildLegs(p);
      };
      actions.R2 = (sp) => {
        if (!/^[A-Z0-9]{1,10}$/.test(sp)) return { err: 'INVALID ENTRY' };
        edit().fltNo = sp;
      };
      actions.L6 = modding(f) ? () => { erase(f, logTo(s)); } : go(cdu, 'RTE', 1);
      actions.R6 = !f.active
        ? (sp) => {
            if (sp) return { err: 'INVALID ENTRY' };
            if (!activate(f, logTo(s))) return { err: 'INVALID ENTRY' };
            s.log.push({ t: s.t, type: 'activate' });
          }
        : go(cdu, 'PERFINIT');
      return { title, page: [1, pages], rows, actions };
    }
    // VIA / TO pages
    const start = (sub - 1) * 5;
    for (let i = 0; i < 5; i++) {
      const k = start + i;
      const row = segRows[k];
      const r = rows[i];
      if (i === 0) { r.lt = ' VIA'; r.rt = 'TO '; }
      if (row) {
        r.l = row.via;
        r.r = row.to ?? BOX(5);
        if (row.segIndex != null) {
          actions[`L${i + 1}`] = (sp) => editSegVia(f, plan, row.segIndex, sp);
          actions[`R${i + 1}`] = (sp) => editSegTo(f, plan, row.segIndex, sp);
        }
      } else if (k === segRows.length) {
        r.l = DASH(5);
        r.r = DASH(5);
        actions[`L${i + 1}`] = (sp) => editSegVia(f, plan, null, sp);
        actions[`R${i + 1}`] = (sp) => editSegTo(f, plan, null, sp);
      }
    }
    rows[5] = { lt: S('------------------------', 'small'), l: modding(f) ? '<ERASE' : '<RTE 1', r: !f.active ? 'ACTIVATE>' : '' };
    actions.L6 = modding(f) ? () => { erase(f, logTo(s)); } : go(cdu, 'RTE', 0);
    if (!f.active) actions.R6 = (sp) => {
      if (sp) return { err: 'INVALID ENTRY' };
      if (!activate(f, logTo(s))) return { err: 'INVALID ENTRY' };
      s.log.push({ t: s.t, type: 'activate' });
    };
    return { title, page: [sub + 1, pages], rows, actions };
  },

  DEPARR(s, cdu, f) {
    const plan = f.mod || f.active;
    const rows = blankRows();
    const actions = {};
    rows[0] = { lt: S(' DEP', 'small'), l: plan?.origin ? `<DEP  ${plan.origin}` : '<DEP', r: 'ARR>' };
    rows[1] = { l: '', r: plan?.dest ? `${plan.dest}  ARR>` : 'ARR>' };
    if (plan?.origin) { actions.L1 = go(cdu, 'DEP'); actions.R1 = () => { cdu.page = 'ARR'; cdu.arrApt = plan.origin; return 'keep'; }; }
    if (plan?.dest) actions.R2 = () => { cdu.page = 'ARR'; cdu.arrApt = plan.dest; return 'keep'; };
    return { title: 'DEP/ARR INDEX', page: [1, 1], rows, actions };
  },

  DEP(s, cdu, f) {
    const plan = f.mod || f.active;
    const rows = blankRows();
    const actions = {};
    if (!plan?.origin) return { title: 'DEPARTURES', rows };
    const apt = AIRPORTS[plan.origin];
    const sids = Object.entries(apt.sids).filter(([, d]) => !plan.depRwy || d.runways.includes(plan.depRwy)).map(([k]) => k);
    const rwys = Object.keys(apt.runways).filter((r) => !plan.sid || apt.sids[plan.sid].runways.includes(r));
    rows[0].lt = ' SIDS';
    rows[0].rt = 'RUNWAYS ';
    for (let i = 0; i < 5; i++) {
      const sid = sids[i];
      const rw = rwys[i];
      if (sid) {
        rows[i].l = plan.sid === sid ? S(`${sid}  <SEL>`, 'green') : sid;
        actions[`L${i + 1}`] = (sp) => {
          if (sp) return { err: 'INVALID ENTRY' };
          const p = editablePlan(f);
          p.sid = p.sid === sid ? null : sid;
          rebuildLegs(p);
        };
      }
      if (rw) {
        rows[i].r = plan.depRwy === rw ? S(`<SEL>  RW${rw}`, 'green') : `RW${rw}`;
        actions[`R${i + 1}`] = (sp) => {
          if (sp) return { err: 'INVALID ENTRY' };
          const p = editablePlan(f);
          p.depRwy = rw;
          rebuildLegs(p);
        };
      }
    }
    rows[5] = { lt: S('------------------------', 'small'), l: modding(f) ? '<ERASE' : '<INDEX', r: 'ROUTE>' };
    actions.L6 = modding(f) ? () => { erase(f, logTo(s)); } : go(cdu, 'DEPARR');
    actions.R6 = go(cdu, 'RTE');
    return { title: `${plan.origin} DEPARTURES`, page: [1, 1], rows, actions };
  },

  ARR(s, cdu, f) {
    const plan = f.mod || f.active;
    const rows = blankRows();
    const actions = {};
    const id = cdu.arrApt || plan?.dest;
    if (!id) return { title: 'ARRIVALS', rows };
    const apt = AIRPORTS[id];
    const isDest = plan?.dest === id;
    const stars = Object.keys(apt.stars);
    const apps = Object.keys(apt.approaches);
    rows[0].lt = ' STARS';
    rows[0].rt = 'APPROACHES ';
    for (let i = 0; i < 5; i++) {
      const st = stars[i];
      const ap = apps[i];
      if (st) {
        rows[i].l = isDest && plan.star === st ? S(`${st}  <SEL>`, 'green') : st;
        actions[`L${i + 1}`] = (sp) => {
          if (sp || !isDest) return { err: 'INVALID ENTRY' };
          const p = editablePlan(f);
          p.star = p.star === st ? null : st;
          rebuildLegs(p);
        };
      }
      if (ap) {
        rows[i].r = isDest && plan.appr === ap ? S(`<SEL>  ${ap}`, 'green') : ap;
        actions[`R${i + 1}`] = (sp) => {
          if (sp || !isDest) return { err: 'INVALID ENTRY' };
          const p = editablePlan(f);
          p.appr = p.appr === ap ? null : ap;
          rebuildLegs(p);
        };
      }
    }
    rows[5] = { lt: S('------------------------', 'small'), l: modding(f) ? '<ERASE' : '<INDEX', r: 'ROUTE>' };
    actions.L6 = modding(f) ? () => { erase(f, logTo(s)); } : go(cdu, 'DEPARR');
    actions.R6 = go(cdu, 'RTE');
    return { title: `${id} ARRIVALS`, page: [1, 1], rows, actions };
  },

  LEGS(s, cdu, f) {
    const plan = f.mod || f.active;
    const rows = blankRows();
    const actions = {};
    const title = routeTitle(f, 'RTE 1 LEGS');
    if (!plan || plan.legs.length < 2) {
      rows[5] = { l: '', r: 'RTE DATA>' };
      return { title, page: [1, 1], rows, actions };
    }
    const first = f.active && !f.mod ? Math.max(1, f.activeLeg) : f.active && f.mod ? Math.max(1, f.mod.directTo ? 1 : f.activeLeg) : 1;
    const shown = plan.legs.slice(first);
    const pages = Math.max(1, Math.ceil(shown.length / 5));
    const sub = Math.min(cdu.sub, pages - 1);
    for (let i = 0; i < 5; i++) {
      const idx = first + sub * 5 + i;
      const l = plan.legs[idx];
      if (!l) continue;
      const r = rows[i];
      if (l.disco) {
        r.l = BOX(5);
        r.lt = '';
        r.r = S('', 'small');
        if (rows[i + 1]) rows[i + 1].ctr = ' ROUTE DISCONTINUITY ';
      } else {
        const g = legGeometry(plan.legs, idx);
        const isTo = f.active && !f.mod && idx === f.activeLeg;
        if (!r.ctr) r.lt = g.crs != null ? S(` ${pad3(g.crs)}°  ${g.dist < 10 ? g.dist.toFixed(1) : Math.round(g.dist)}NM`, 'small') : '';
        r.l = isTo ? S(l.ident, 'mag') : l.ident;
        const spd = l.spd ? String(l.spd) : '---';
        const alt = l.alt ? fmtAlt(l.alt, f.perf.transAlt) : '-----';
        r.r = l.spd || l.alt ? S(`${spd}/${alt}`, 'big') : S(`${spd}/${alt}`, 'small');
        if (l.missed && !plan.legs[idx - 1]?.missed) r.rt = 'MISSED APPR ';
      }
      actions[`L${i + 1}`] = (sp) => {
        if (!sp) return l.disco ? { err: 'INVALID ENTRY' } : { sp: l.ident };
        if (sp === 'DELETE') return legsDelete(f, idx) ? { err: 'INVALID DELETE' } : undefined;
        const err = legsEnterIdent(f, idx, sp, f.active && idx === f.activeLeg ? s.ac : null);
        if (err) return { err };
      };
      actions[`R${i + 1}`] = (sp) => {
        if (!sp || l.disco) return { err: 'INVALID ENTRY' };
        if (sp === 'DELETE') { const p = editablePlan(f); p.legs[idx].alt = null; p.legs[idx].spd = null; return; }
        const err = legsSetConstraint(f, idx, sp);
        if (err) return { err };
      };
    }
    rows[5] = { lt: S('------------------------', 'small'), l: modding(f) ? '<ERASE' : '<RTE 2 LEGS', r: f.active ? 'RTE DATA>' : 'ACTIVATE>' };
    actions.L6 = modding(f) ? () => { erase(f, logTo(s)); } : () => 'keep';
    if (!f.active) actions.R6 = (sp) => {
      if (sp || !activate(f, logTo(s))) return { err: 'INVALID ENTRY' };
      s.log.push({ t: s.t, type: 'activate' });
    };
    return { title, page: [sub + 1, pages], rows, actions };
  },

  PERFINIT(s, cdu, f) {
    const rows = blankRows();
    const p = f.perfMod ? { ...f.perf, ...f.perfMod } : f.perf;
    const gw = p.zfw != null ? (p.zfw + p.fuel).toFixed(1) : null;
    const crz = p.crzAlt != null ? fmtAlt({ type: 'at', ft: p.crzAlt }, p.transAlt) : null;
    rows[0] = { lt: ' GW/CRZ CG', rt: 'TRIP/CRZ ALT ', l: gw ? `${gw}/ 5.0%` : `${S('□□□.□', 'box').t}/ 5.0%`, r: crz ? `---/${crz}` : S('---/□□□□□', 'box') };
    rows[1] = { lt: ' FUEL', rt: 'CRZ WIND ', l: `${p.fuel.toFixed(1)}`, r: '---°/---' };
    rows[2] = { lt: ' ZFW', rt: 'ISA DEV ', l: p.zfw != null ? p.zfw.toFixed(1) : BOX(5), r: '---°C' };
    rows[3] = { lt: ' RESERVES', rt: 'T/C OAT ', l: p.reserves != null ? p.reserves.toFixed(1) : BOX(4), r: '---°C' };
    rows[4] = { lt: ' COST INDEX', rt: 'TRANS ALT ', l: p.costIndex != null ? String(p.costIndex) : BOX(4), r: String(p.transAlt) };
    rows[5] = { lt: S('------------------------', 'small'), l: f.perfMod ? '<ERASE' : '<INDEX', r: 'N1 LIMIT>' };
    const setDeferred = (k, v) => {
      if (f.active) { f.perfMod = { ...(f.perfMod || {}), [k]: v }; }
      else f.perf[k] = v;
    };
    return {
      title: f.perfMod ? 'MOD PERF INIT' : f.active ? 'ACT PERF INIT' : 'PERF INIT', page: [1, 2], rows,
      actions: {
        R1: (sp) => {
          const v = parseAlt(sp.replace(/^\//, ''));
          if (v == null || v < 1000 || v > 41000) return { err: 'INVALID ENTRY' };
          setDeferred('crzAlt', v);
        },
        L3: (sp) => {
          const v = parseFloat(sp);
          if (!(v >= 40 && v <= 62.7)) return { err: 'INVALID ENTRY' };
          f.perf.zfw = v;
        },
        L4: (sp) => {
          const v = parseFloat(sp);
          if (!(v >= 0 && v <= 20)) return { err: 'INVALID ENTRY' };
          f.perf.reserves = v;
        },
        L5: (sp) => {
          if (!/^\d{1,3}$/.test(sp)) return { err: 'INVALID ENTRY' };
          setDeferred('costIndex', +sp);
        },
        R5: (sp) => {
          const v = parseAlt(sp);
          if (v == null) return { err: 'INVALID ENTRY' };
          f.perf.transAlt = v;
        },
        L6: f.perfMod ? () => { f.perfMod = null; } : go(cdu, 'INDEX'),
        R6: go(cdu, 'N1LIMIT'),
      },
    };
  },

  N1LIMIT(s, cdu, f) {
    const rows = blankRows();
    const opts = ['TO', 'TO-1', 'TO-2'];
    const n1s = { TO: '96.0', 'TO-1': '93.2', 'TO-2': '90.1' };
    rows[0] = { lt: ' SEL/OAT', l: '--/+15°C', rt: '26K N1 ', r: S(n1s[f.n1Limit], 'small') };
    opts.forEach((o, i) => {
      rows[i + 1].l = f.n1Limit === o ? S(`<${o}    <SEL>`, 'green') : `<${o}`;
      rows[i + 1].r = ['CLB>', 'CLB-1>', 'CLB-2>'][i];
    });
    rows[5] = { lt: S('------------------------', 'small'), l: '<PERF INIT', r: 'TAKEOFF>' };
    const sel = (o) => (sp) => (sp ? { err: 'INVALID ENTRY' } : void (f.n1Limit = o));
    return {
      title: 'N1 LIMIT', page: [1, 1], rows,
      actions: { L2: sel('TO'), L3: sel('TO-1'), L4: sel('TO-2'), L6: go(cdu, 'PERFINIT'), R6: go(cdu, 'TAKEOFF') },
    };
  },

  TAKEOFF(s, cdu, f) {
    const rows = blankRows();
    const t = f.takeoff;
    const calc = takeoffSpeeds(t.flaps, grossWeight(f));
    const vcell = (k) => {
      if (t.sel[k] && t[k]) return S(`${t[k]}`, 'big');
      if (calc) return S(`${calc[k]}>`, 'small');
      return DASH(3);
    };
    const plan = f.active;
    rows[0] = { lt: ' FLAPS', rt: 'V1 ', l: t.flaps != null ? `${String(t.flaps).padStart(2, '0')}°` : BOX(2), r: vcell('v1') };
    rows[1] = { lt: ' E/O ACCEL HT', rt: 'VR ', l: `${t.accelHt}AGL`, r: vcell('vr') };
    rows[2] = { lt: ' THR REDUCTION', rt: 'V2 ', l: '1500AGL', r: vcell('v2') };
    rows[3] = { lt: ' WIND/SLOPE', rt: 'CG    TRIM ', l: 'H00/U0.0', r: t.flaps != null ? '25.0%   5.00' : '--.-%' };
    rows[4] = { lt: ' RW COND', rt: 'POS SHIFT ', l: 'DRY', r: plan?.depRwy ? `RW${plan.depRwy}` : '----' };
    const done = t.flaps != null && t.sel.v1 && t.sel.vr && t.sel.v2;
    rows[5] = { lt: S(done ? '------------------------' : ' PRE-FLT STATUS', 'small'), l: '<INDEX', r: done ? '' : S(preflightMissing(s), 'small') };
    const pick = (k) => (sp) => {
      if (sp) {
        const v = +sp;
        if (!(v >= 100 && v <= 200)) return { err: 'INVALID ENTRY' };
        t[k] = v; t.sel[k] = true; return;
      }
      if (!calc) return { err: 'INVALID ENTRY' };
      t[k] = calc[k]; t.sel[k] = true;
    };
    return {
      title: 'TAKEOFF REF', page: [1, 2], rows,
      actions: {
        L1: (sp) => {
          const v = +sp;
          if (![1, 5, 10, 15, 25].includes(v)) return { err: 'INVALID ENTRY' };
          if (t.flaps !== v && (t.sel.v1 || t.sel.vr || t.sel.v2)) { cdu.msg = 'TAKEOFF SPEEDS DELETED'; }
          t.flaps = v; t.sel = { v1: false, vr: false, v2: false }; t.v1 = t.vr = t.v2 = null;
          if (cdu.msg) return { sp: '' };
        },
        R1: pick('v1'), R2: pick('vr'), R3: pick('v2'),
        L6: go(cdu, 'INDEX'),
      },
    };
  },

  APPROACH(s, cdu, f) {
    const rows = blankRows();
    const gw = grossWeight(f);
    const lw = gw != null ? gw : null;
    const v = vrefs(lw);
    const ils = activeIls(s);
    rows[0] = { lt: ' GROSS WT', rt: 'FLAPS    VREF ', l: lw != null ? lw.toFixed(1) : '---.-', r: v ? `15°   ${v[15]}KT` : '' };
    rows[1] = { r: v ? `30°   ${v[30]}KT` : '' };
    rows[2] = { r: v ? `40°   ${v[40]}KT` : '' };
    rows[3] = { lt: ` ${ils ? `${ils.apt}${ils.rwy}` : ''}`, l: ils ? S(`${ils.ident} ${ils.freq}/${pad3(ils.crs)}°`, 'small') : '', rt: 'FLAP/SPD ', r: f.approach.flaps ? `${f.approach.flaps}/${f.approach.vref}` : S('□□/□□□', 'box') };
    rows[5] = { lt: S('------------------------', 'small'), l: '<INDEX', r: 'THRUST LIM>' };
    const copy = (fl) => (sp) => (sp ? { err: 'INVALID ENTRY' } : v ? { sp: `${fl}/${v[fl]}` } : { err: 'INVALID ENTRY' });
    return {
      title: 'APPROACH REF', page: [1, 1], rows,
      actions: {
        R1: copy(15), R2: copy(30), R3: copy(40),
        R4: (sp) => {
          const m = /^(15|30|40)\/(\d{3})$/.exec(sp);
          if (!m) return { err: 'INVALID ENTRY' };
          f.approach.flaps = +m[1];
          f.approach.vref = +m[2];
        },
        L6: go(cdu, 'INDEX'),
        R6: go(cdu, 'N1LIMIT'),
      },
    };
  },

  CLB(s, cdu, f) {
    const rows = blankRows();
    const p = f.perf;
    rows[0] = { lt: ' CRZ ALT', l: p.crzAlt ? fmtAlt({ type: 'at', ft: p.crzAlt }, p.transAlt) : BOX(5) };
    rows[1] = { lt: ' ECON SPD', l: `${280 + Math.round((p.costIndex ?? 30) / 10)}/.760` };
    rows[2] = { lt: ' SPD REST', l: '250/10000' };
    rows[5] = { lt: S('------------------------', 'small'), l: '', r: 'ENG OUT>' };
    return { title: s.af.pitch === 'VNAV SPD' ? 'ACT ECON CLB' : 'ECON CLB', page: [1, 1], rows, actions: crzAltAction(f) };
  },
  CRZ(s, cdu, f) {
    const rows = blankRows();
    const p = f.perf;
    rows[0] = { lt: ' CRZ ALT', l: p.crzAlt ? fmtAlt({ type: 'at', ft: p.crzAlt }, p.transAlt) : BOX(5), rt: 'STEP TO ', r: 'NONE' };
    rows[1] = { lt: ' ECON SPD', l: `${280 + Math.round((p.costIndex ?? 30) / 10)}/.780` };
    const td = topOfDescentNm(s);
    rows[2] = { lt: ' TO T/D', l: td != null ? `${Math.max(0, Math.round(td))}NM` : '----' };
    return { title: 'ECON CRZ', page: [1, 1], rows, actions: crzAltAction(f) };
  },
  DES(s, cdu, f) {
    const rows = blankRows();
    const plan = f.active;
    rows[0] = { lt: ' E/D ALT', l: plan?.dest ? String(AIRPORTS[plan.dest].elev + 50) : '-----' };
    rows[1] = { lt: ' ECON SPD', l: '.780/280' };
    rows[2] = { lt: ' SPD RESTR', l: '240/10000' };
    rows[3] = { lt: ' FMC SPD', l: String(Math.round(fmcTargetSpeed(s))) };
    return { title: s.af.pitch === 'VNAV PTH' && !s.af.holdAlt ? 'ACT ECON DES' : 'ECON DES', page: [1, 1], rows };
  },

  PROG(s, cdu, f) {
    const rows = blankRows();
    const plan = f.active;
    const to = plan?.legs[f.activeLeg];
    const next = plan?.legs[f.activeLeg + 1];
    const gs = Math.round(s.ac.ias * (1 + s.ac.alt / 50000));
    const eta = (nm) => (gs > 30 ? `${Math.round((nm / gs) * 60)}MIN` : '----');
    rows[0] = { lt: ' FROM', l: plan?.legs[f.activeLeg - 1]?.ident ?? '', rt: 'FUEL ', r: `${f.perf.fuel.toFixed(1)}` };
    if (to && !to.disco) {
      const d = distance(s.ac, to);
      rows[1] = { lt: ' TO       DTG   ETE', l: S(`${to.ident.padEnd(6)} ${String(Math.round(d)).padStart(4)}  ${eta(d)}`, 'mag') };
    }
    if (next && !next.disco) rows[2] = { lt: ' NEXT', l: next.ident };
    const dtg = distanceToGo(s);
    if (plan?.dest && dtg != null) rows[3] = { lt: ' DEST', l: `${plan.dest}  ${Math.round(dtg)}NM  ${eta(dtg)}` };
    const td = topOfDescentNm(s);
    if (td != null && td > 0) rows[4] = { lt: ' TO T/D', l: `${Math.round(td)}NM` };
    rows[5] = { lt: S('------------------------', 'small'), rt: 'TOTAL ', r: plan ? `${Math.round(routeDistance(plan))}NM` : '' };
    return { title: plan?.fltNo ? `${plan.fltNo} PROGRESS` : 'PROGRESS', page: [1, 1], rows };
  },

  MENU(s, cdu) {
    const rows = blankRows();
    rows[0] = { l: S('<FMC', 'green'), rt: 'SELECT ', r: '' };
    rows[1] = { l: '<ACARS' };
    return { title: 'MENU', rows, actions: { L1: go(cdu, 'INDEX') } };
  },
  HOLD(s, cdu) {
    const rows = blankRows();
    rows[2] = { ctr: ' HOLD NOT IN THIS TRAINER ' };
    return { title: 'HOLD', rows };
  },
  FIX(s, cdu) {
    const rows = blankRows();
    rows[2] = { ctr: ' FIX NOT IN THIS TRAINER ' };
    return { title: 'FIX INFO', rows };
  },
};

function crzAltAction(f) {
  return {
    L1: (sp) => {
      const v = parseAlt(sp);
      if (v == null || v < 1000 || v > 41000) return { err: 'INVALID ENTRY' };
      if (f.active) f.perfMod = { ...(f.perfMod || {}), crzAlt: v };
      else f.perf.crzAlt = v;
    },
  };
}

function parseAlt(sp) {
  if (/^FL\d{2,3}$/.test(sp)) return +sp.slice(2) * 100;
  if (/^\d{3}$/.test(sp)) return +sp * 100;
  if (/^\d{4,5}$/.test(sp)) return +sp;
  return null;
}

function preflightMissing(s) {
  const f = s.fmc;
  if (!f.posInit.irsPosSet) return 'POS INIT>';
  if (!f.active) return 'ROUTE>';
  if (!f.perf.zfw || f.perf.crzAlt == null || f.perf.costIndex == null) return 'PERF INIT>';
  return 'TAKEOFF>';
}

// Rows shown on RTE page 2+: SID, en-route segments, STAR/approach.
function routeRows(plan) {
  const rows = [];
  if (plan.sid) {
    const legs = AIRPORTS[plan.origin].sids[plan.sid].legs;
    rows.push({ via: plan.sid, to: legs[legs.length - 1].fix });
  }
  plan.segments.forEach((seg, i) => rows.push({ via: seg.via ?? '', to: seg.to, segIndex: i }));
  if (plan.star) {
    const legs = AIRPORTS[plan.dest].stars[plan.star].legs;
    rows.push({ via: plan.star, to: legs[legs.length - 1].fix });
  }
  if (plan.appr) rows.push({ via: plan.appr, to: `RW${AIRPORTS[plan.dest].approaches[plan.appr].runway}` });
  return rows;
}

function lastFixBefore(plan, segIndex) {
  for (let i = (segIndex ?? plan.segments.length) - 1; i >= 0; i--) if (plan.segments[i].to) return plan.segments[i].to;
  if (plan.sid) {
    const legs = AIRPORTS[plan.origin].sids[plan.sid].legs;
    return legs[legs.length - 1].fix;
  }
  return plan.origin;
}

function editSegVia(f, shownPlan, segIndex, sp) {
  if (!sp) return { err: 'INVALID ENTRY' };
  const p = editablePlan(f);
  if (sp === 'DELETE') {
    if (segIndex == null) return { err: 'INVALID DELETE' };
    p.segments.splice(segIndex, 1);
    rebuildLegs(p);
    return;
  }
  if (sp === 'DIRECT' || sp === 'DCT') {
    if (segIndex == null) return { err: 'INVALID ENTRY' };
    p.segments[segIndex].via = 'DIRECT';
    rebuildLegs(p);
    return;
  }
  if (!validAirway(sp)) return { err: 'NOT IN DATA BASE' };
  const prev = lastFixBefore(p, segIndex);
  if (!AIRWAYS[sp].includes(prev)) return { err: 'INVALID ENTRY' };
  if (segIndex == null) p.segments.push({ via: sp, to: null });
  else p.segments[segIndex].via = sp;
  rebuildLegs(p);
}

function editSegTo(f, shownPlan, segIndex, sp) {
  if (!sp) return { err: 'INVALID ENTRY' };
  const p = editablePlan(f);
  if (sp === 'DELETE') {
    if (segIndex == null) return { err: 'INVALID DELETE' };
    p.segments.splice(segIndex, 1);
    rebuildLegs(p);
    return;
  }
  if (!findPoint(sp)) return { err: 'NOT IN DATA BASE' };
  if (segIndex == null) p.segments.push({ via: 'DIRECT', to: sp });
  else {
    const seg = p.segments[segIndex];
    if (seg.via !== 'DIRECT' && !AIRWAYS[seg.via].includes(sp)) return { err: 'INVALID ENTRY' };
    seg.to = sp;
  }
  rebuildLegs(p);
}

function utc() {
  const d = new Date();
  return `${String(d.getUTCHours()).padStart(2, '0')}${String(d.getUTCMinutes()).padStart(2, '0')}z`;
}

// Turn an IDS cell into {t, c}
export const cell = (v) => (v == null ? { t: '', c: '' } : typeof v === 'string' ? { t: v, c: '' } : v);
