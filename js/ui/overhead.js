// The overhead panel, drawn as a scaled replica of the 737NG overhead.
//
// Plates sit where they sit in the aircraft (forward overhead P5, aft
// overhead above it), so learning a flow here also teaches where your hand
// goes. The whole panel scales to fit the window instead of reflowing.
//
// Controls:
//   toggle   bat-handle switch, positions printed above and below
//   select   rotary knob with a pointer, positions printed around it
//   number   knob plus a drum readout (pressurization)
// Every control keeps data-target="sw:<id>" and data-value for highlights,
// tests and agents.

import { allSwitches } from '../sim/controls.js';
import { setSwitch, cycleSwitch, dcPowered, ductPressure } from '../sim/aircraft.js';
import { h, lightFor } from './panels.js';

const SW = allSwitches();
const NS = 'http://www.w3.org/2000/svg';
const svg = (tag, attrs = {}, ...kids) => {
  const el = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  for (const k of kids) el.append(k);
  return el;
};

// ---------------------------------------------------------------- layout
// Each plate: area (CSS grid area), title, and groups. A group is a framed
// box (white line with its name in the line, like the real panel) holding
// rows of control ids. Strings starting with '#' are readouts.

export const AFT = [
  { area: 'irs', title: 'IRS MODE SELECT', groups: [{ rows: [['irs.left', '#irsdu', 'irs.right']] }] },
];

export const FORWARD = [
  { area: 'flt', title: 'FLIGHT CONTROL', groups: [{ rows: [['yawDamper']] }] },
  {
    area: 'fuel', title: 'FUEL', groups: [
      { rows: [['fuel.ctrL', '#fuelqty', 'fuel.ctrR']], name: 'CENTER' },
      { rows: [['fuel.xfeed']] },
      [{ rows: [['fuel.lAft', 'fuel.lFwd']], name: 'TANK 1' }, { rows: [['fuel.rFwd', 'fuel.rAft']], name: 'TANK 2' }],
    ],
  },
  {
    area: 'elec', title: 'ELECTRICAL', groups: [
      { rows: [['#busmeter', 'elec.bat', 'elec.stbyPwr']] },
      { rows: [['elec.grdPwr', '#transfer']] },
      { rows: [['elec.gen1', 'elec.apuGen1', 'elec.apuGen2', 'elec.gen2']], name: 'GENERATORS' },
    ],
  },
  { area: 'apu', title: 'APU', groups: [{ rows: [['#apuegt', 'apu.switch']] }] },
  { area: 'signs', title: 'EMER EXIT LIGHTS · SIGNS', groups: [{ rows: [['emerExit', 'sign.noSmoke', 'sign.belts']] }] },
  {
    area: 'heat', title: 'WINDOW · PROBE HEAT', groups: [
      { rows: [['heat.winLSide', 'heat.winLFwd', 'heat.winRFwd', 'heat.winRSide']], name: 'WINDOW HEAT' },
      { rows: [['heat.probeA', 'heat.probeB']], name: 'PROBE HEAT' },
    ],
  },
  { area: 'hyd', title: 'HYDRAULIC PUMPS', groups: [[{ rows: [['hyd.eng1', 'hyd.elec2']], name: 'SYSTEM A' }, { rows: [['hyd.elec1', 'hyd.eng2']], name: 'SYSTEM B' }]] },
  {
    area: 'air', title: 'AIR CONDITIONING · BLEED', groups: [
      { rows: [['#duct']] },
      { rows: [['air.packL', 'air.isol', 'air.packR']] },
      { rows: [['air.bleed1', 'air.apuBleed', 'air.bleed2']], name: 'BLEED AIR' },
    ],
  },
  { area: 'press', title: 'PRESSURIZATION', groups: [{ rows: [['press.fltAlt', 'press.landAlt'], ['press.mode']] }] },
  {
    area: 'lights', title: 'LIGHTS · ENGINE START', groups: [[
      { rows: [['lt.landL', 'lt.landR', 'lt.rwyTurnoff', 'lt.taxi']], name: 'LANDING · TURNOFF · TAXI' },
      { rows: [['eng.start1', 'eng.ignSel', 'eng.start2']], name: 'ENGINE START' },
      { rows: [['lt.logo', 'lt.position', 'lt.anticoll', 'lt.wing']], name: 'EXTERIOR LIGHTS' },
    ]],
  },
];

// Where a control lives, in words, for the drill card and the locator.
export function whereIs(target) {
  if (!target) return null;
  if (target.startsWith('sw:')) {
    const id = target.slice(3);
    for (const [zone, plates] of [['Aft overhead', AFT], ['Overhead', FORWARD]]) {
      for (const p of plates) {
        for (const g of p.groups.flat()) {
          if (g.rows.some((r) => r.includes(id))) return `${zone} · ${g.name && p.groups.flat().length > 1 ? g.name : p.title}`;
        }
      }
    }
    return 'Overhead';
  }
  if (target.startsWith('mcp:')) return 'Glareshield · MCP';
  if (target === 'cdu' || target.startsWith('cdu:')) return 'CDU · front of the pedestal';
  if (target.startsWith('ped:toga') || target.startsWith('ped:thrust')) return 'Pedestal · thrust levers';
  if (target.startsWith('ped:apDisconnect') || target.startsWith('ped:yoke')) return 'Control wheel';
  if (target.startsWith('ped:flaps')) return 'Pedestal · flap lever';
  if (target.startsWith('ped:gear')) return 'Main panel · gear lever';
  if (target.startsWith('ped:')) return 'Pedestal';
  return null;
}

// ---------------------------------------------------------------- widgets

const SHORT = { 'STROBE&STEADY': 'STROBE &\nSTEADY', 'ALT RPTG OFF': 'ALT RPTG\nOFF', 'IGN L': 'IGN L', 'IGN R': 'IGN R' };

function annunciator(id) {
  const el = h('div', { class: 'ann' });
  return {
    el,
    update(s) {
      const l = lightFor(s, id);
      if (!l) return;
      el.textContent = l.text;
      el.className = `ann ${l.color}${l.on ? ' on' : ''}${l.flash ? ' flash' : ''}`;
    },
  };
}

function frame(id, def, ...kids) {
  return h('div', {
    class: `ctl ${def.kind}${def.guarded ? ' guarded' : ''}`,
    'data-target': `sw:${id}`,
    'data-help': `${def.label}: ${def.help}`,
  }, h('div', { class: 'name', text: def.label }), ...kids);
}

function toggleControl(id, def, ctx) {
  const [off, on] = def.positions;
  const lever = h('button', {
    class: 'bat', 'aria-label': `${def.label}: switch`,
    onclick: () => setSwitch(ctx.s, id, ctx.s.sw[id] === on ? off : on),
  }, h('span', { class: 'nut' }), h('span', { class: 'handle' }), def.guarded ? h('span', { class: 'guard' }) : null);
  const up = h('div', { class: 'p up', text: on });
  const dn = h('div', { class: 'p dn', text: off });
  const el = frame(id, def, up, lever, dn);
  return {
    el,
    update(s) {
      const isOn = s.sw[id] === on;
      lever.classList.toggle('on', isOn);
      up.classList.toggle('sel', isOn);
      dn.classList.toggle('sel', !isOn);
    },
  };
}

function rotaryControl(id, def, ctx) {
  const n = def.positions.length;
  const span = Math.min(150, 50 * (n - 1));
  const angles = def.positions.map((_, i) => (n === 1 ? 0 : -span / 2 + (i * span) / (n - 1)));
  const R = 37;
  const dial = h('div', { class: 'dial' });
  const labels = def.positions.map((p, i) => {
    const a = (angles[i] * Math.PI) / 180;
    const b = h('button', {
      class: 'stop', 'aria-label': `${def.label} ${p}`,
      style: `left:${54 + Math.sin(a) * R}px;top:${46 - Math.cos(a) * R}px`,
      onclick: () => setSwitch(ctx.s, id, p),
    }, SHORT[p] ?? p);
    dial.append(b);
    return b;
  });
  const knob = h('div', { class: 'knob' }, h('span', { class: 'ptr' }));
  const left = h('button', { class: 'half l', 'aria-label': `${def.label}: turn left`, onclick: () => cycleSwitch(ctx.s, id, -1) });
  const right = h('button', { class: 'half r', 'aria-label': `${def.label}: turn right`, onclick: () => cycleSwitch(ctx.s, id, 1) });
  dial.append(knob, left, right);
  dial.addEventListener('wheel', (e) => { e.preventDefault(); cycleSwitch(ctx.s, id, e.deltaY > 0 ? 1 : -1); }, { passive: false });
  const el = frame(id, def, dial);
  return {
    el,
    update(s) {
      const i = def.positions.indexOf(s.sw[id]);
      knob.style.transform = `rotate(${angles[i] ?? 0}deg)`;
      labels.forEach((b, k) => b.classList.toggle('on', k === i));
    },
  };
}

function numberControl(id, def, ctx) {
  const drum = h('div', { class: 'drum' });
  const knob = h('div', { class: 'knob small' }, h('span', { class: 'ptr' }),
    h('button', { class: 'half l', 'aria-label': `${def.label} down`, onclick: () => cycleSwitch(ctx.s, id, -1) }),
    h('button', { class: 'half r', 'aria-label': `${def.label} up`, onclick: () => cycleSwitch(ctx.s, id, 1) }));
  knob.addEventListener('wheel', (e) => { e.preventDefault(); cycleSwitch(ctx.s, id, e.deltaY > 0 ? -1 : 1); }, { passive: false });
  const el = frame(id, def, drum, knob);
  return {
    el,
    update(s) {
      const v = s.sw[id];
      drum.textContent = String(v).padStart(5, ' ');
      drum.classList.toggle('off', !dcPowered(s));
      knob.style.setProperty('--a', `${((v / def.step) * 24) % 360}deg`);
    },
  };
}

function control(id, ctx) {
  const def = SW[id];
  const w = def.kind === 'toggle' ? toggleControl(id, def, ctx) : def.kind === 'number' ? numberControl(id, def, ctx) : rotaryControl(id, def, ctx);
  const ups = [w.update];
  const probe = lightFor(ctx.s, id);
  if (probe) {
    const a = annunciator(id);
    // lights sit above the switch they belong to, as on the real panel
    w.el.insertBefore(a.el, w.el.children[1]);
    ups.push(a.update);
  }
  return {
    el: w.el,
    update(s) {
      for (const u of ups) u(s);
      const v = String(s.sw[id]);
      if (w.el.dataset.value !== v) w.el.dataset.value = v;
    },
  };
}

// ---------------------------------------------------------------- readouts

function dialGauge({ label, min, max, ticks, unit, needles }) {
  const W = 92;
  const C = 46;
  const ang = (v) => -120 + ((Math.max(min, Math.min(max, v)) - min) / (max - min)) * 240;
  const g = svg('svg', { viewBox: `0 0 ${W} ${W}`, class: 'gauge-svg' });
  g.append(svg('circle', { cx: C, cy: C, r: 44, class: 'bezel' }), svg('circle', { cx: C, cy: C, r: 38, class: 'dialface' }));
  for (const t of ticks) {
    const a = (ang(t) * Math.PI) / 180;
    g.append(svg('line', { x1: C + Math.sin(a) * 31, y1: C - Math.cos(a) * 31, x2: C + Math.sin(a) * 37, y2: C - Math.cos(a) * 37, class: 'tick' }));
    const tx = svg('text', { x: C + Math.sin(a) * 24, y: C - Math.cos(a) * 24 + 3, class: 'tnum' });
    tx.textContent = unit === 'egt' ? String(t / 100) : String(t);
    g.append(tx);
  }
  const cap = svg('text', { x: C, y: C + 20, class: 'gcap' });
  cap.textContent = label;
  g.append(cap);
  const hands = needles.map((n) => {
    const line = svg('line', { x1: C, y1: C + 6, x2: C, y2: C - 34, class: `needle ${n.cls ?? ''}` });
    const tag = svg('text', { x: C, y: C - 22, class: 'ntag' });
    tag.textContent = n.tag ?? '';
    const grp = svg('g', {}, line, tag);
    g.append(grp);
    return { grp, get: n.get };
  });
  g.append(svg('circle', { cx: C, cy: C, r: 4, class: 'hub' }));
  return {
    el: g,
    update(s) { for (const n of hands) n.grp.setAttribute('transform', `rotate(${ang(n.get(s))} ${C} ${C})`); },
  };
}

function readout(key) {
  switch (key) {
    case '#apuegt': {
      const d = dialGauge({ label: 'EGT', min: 0, max: 1000, ticks: [0, 200, 400, 600, 800, 1000], unit: 'egt', needles: [{ get: (s) => s.apu.egt }] });
      return { el: h('div', { class: 'readout', 'data-help': 'APU exhaust gas temperature (°C x100). It rises as the APU lights, then settles.' }, h('div', { class: 'name', text: 'APU EGT' }), d.el), update: d.update };
    }
    case '#duct': {
      const d = dialGauge({
        label: 'PSI', min: 0, max: 80, ticks: [0, 20, 40, 60, 80], needles: [
          { tag: 'L', cls: 'l', get: (s) => ductPressure(s).l },
          { tag: 'R', cls: 'r', get: (s) => ductPressure(s).r },
        ],
      });
      return { el: h('div', { class: 'readout', 'data-help': 'Bleed duct pressure, left and right needles. Engine start needs about 30 psi.' }, h('div', { class: 'name', text: 'DUCT PRESS' }), d.el), update: d.update };
    }
    case '#busmeter': {
      const scr = h('div', { class: 'lcd' });
      return {
        el: h('div', { class: 'readout', 'data-help': 'What powers each AC bus.' }, h('div', { class: 'name', text: 'AC BUS SOURCE' }), scr),
        update(s) {
          const dc = dcPowered(s);
          scr.textContent = dc ? `1 ${(s.bus[0] ?? '---').padEnd(4)}  2 ${s.bus[1] ?? '---'}` : '';
          scr.classList.toggle('off', !dc);
        },
      };
    }
    case '#transfer': {
      const lts = [0, 1].map((b) => h('div', { class: 'ann amber', text: `TRANSFER\nBUS ${b + 1} OFF` }));
      return {
        el: h('div', { class: 'readout pair' }, ...lts),
        update(s) { const dc = dcPowered(s); lts.forEach((l, b) => l.classList.toggle('on', dc && !s.bus[b])); },
      };
    }
    case '#fuelqty': {
      const scr = h('div', { class: 'lcd tall' });
      return {
        el: h('div', { class: 'readout', 'data-help': 'Fuel quantity in tonnes: tank 1, centre, tank 2.' }, h('div', { class: 'name', text: 'FUEL QTY (t)' }), scr),
        update(s) {
          const dc = dcPowered(s);
          scr.textContent = dc ? `${s.fuel.left.toFixed(1)}  ${s.fuel.ctr.toFixed(1)}  ${s.fuel.right.toFixed(1)}` : '';
          scr.classList.toggle('off', !dc);
        },
      };
    }
    case '#irsdu': {
      const scr = h('div', { class: 'lcd' });
      return {
        el: h('div', { class: 'readout', 'data-help': 'IRS display: alignment state of each IRS.' }, h('div', { class: 'name', text: 'IRS DISPLAY' }), scr),
        update(s) {
          const dc = dcPowered(s);
          const t = (i) => ({ off: '----', aligning: 'ALGN', aligned: 'ALGN', nav: 'NAV ' }[i.phase] ?? '----');
          scr.textContent = dc ? `L ${t(s.irs[0])}  R ${t(s.irs[1])}` : '';
          scr.classList.toggle('off', !dc);
        },
      };
    }
    default: return null;
  }
}

// ---------------------------------------------------------------- build

function plate(p, ctx, ups) {
  const el = h('section', { class: `plate a-${p.area}`, style: `grid-area:${p.area}` });
  if (p.title) el.append(h('h3', { text: p.title }));
  const group = (g) => {
    const box = h('fieldset', { class: 'grp' });
    if (g.name) box.append(h('legend', { text: g.name }));
    for (const r of g.rows) {
      const row = h('div', { class: 'row' });
      for (const item of r) {
        const w = item.startsWith('#') ? readout(item) : control(item, ctx);
        row.append(w.el);
        ups.push(w.update);
      }
      box.append(row);
    }
    return box;
  };
  // an array of groups sits side by side
  for (const g of p.groups) el.append(Array.isArray(g) ? h('div', { class: 'grow' }, ...g.map(group)) : group(g));
  return el;
}

export function buildOverhead(root, ctx) {
  const ups = [];
  const aft = h('div', { class: 'oh-aft' }, ...AFT.map((p) => plate(p, ctx, ups)));
  const fwd = h('div', { class: 'oh-fwd' }, ...FORWARD.map((p) => plate(p, ctx, ups)));
  const inner = h('div', { class: 'oh' },
    h('div', { class: 'oh-cap', text: 'AFT OVERHEAD · above and behind your head' }), aft,
    h('div', { class: 'oh-cap', text: 'FORWARD OVERHEAD · P5 · above the windshield' }), fwd);
  root.append(inner);

  // Scale the whole panel to the space we have, like a photo, not a web
  // page: fit the width and the visible height (minus the top bar and a
  // drill panel docked at the bottom on narrow windows).
  const fit = () => {
    inner.style.zoom = '1';
    const natW = inner.scrollWidth;
    const natH = inner.scrollHeight;
    const side = document.getElementById('side');
    const docked = side && getComputedStyle(side).position === 'fixed' ? side.offsetHeight : 0;
    const top = document.querySelector('.topbar')?.offsetHeight ?? 0;
    const availW = root.clientWidth - 16;
    const availH = window.innerHeight - top - docked - 28;
    if (natW > 0 && availW > 0) inner.style.zoom = String(Math.max(0.5, Math.min(1.25, availW / natW, availH / natH)));
  };
  new ResizeObserver(fit).observe(root);
  window.addEventListener('resize', fit);
  setTimeout(fit, 300); // after the drill panel has its height
  fit();
  return (s) => { for (const u of ups) u(s); };
}
