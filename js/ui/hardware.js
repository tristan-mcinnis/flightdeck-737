// Cockpit hardware widgets shared by every panel: bat-handle toggles, rotary
// selectors, levers in slots, MCP knobs, annunciator lenses and dial gauges.
//
// Each widget takes plain functions (get the value from the sim, set it) and
// returns { el, update(s) }. The wrapper element carries data-target (for
// Learn-mode highlights and the locator), data-help (tooltip) and data-value
// (for tests and agents).

import { h } from './panels.js';

const NS = 'http://www.w3.org/2000/svg';
const svg = (tag, attrs = {}) => {
  const el = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  return el;
};

const SHORT = { 'STROBE&STEADY': 'STROBE &\nSTEADY', 'ALT RPTG OFF': 'ALT RPTG\nOFF', 'TA ONLY': 'TA\nONLY' };

// Labelled frame around one control.
export function frame({ target, label, help, kind = '', guarded }, ...kids) {
  return h('div', {
    class: `ctl ${kind}${guarded ? ' guarded' : ''}`,
    'data-target': target,
    'data-help': help ? `${label}: ${help}` : null,
  }, label ? h('div', { class: 'name', text: label }) : null, ...kids);
}

function withValue(el, get, update) {
  return (s) => {
    update(s);
    const v = String(get(s));
    if (el.dataset.value !== v) el.dataset.value = v;
  };
}

// Two-position toggle. positions = [down, up].
export function toggleWidget(o) {
  const [off, on] = o.positions;
  const lever = h('button', {
    class: 'bat', 'aria-label': `${o.label}: switch`,
    onclick: () => o.set(o.get(o.ctx.s) === on ? off : on),
  }, h('span', { class: 'nut' }), h('span', { class: 'handle' }), o.guarded ? h('span', { class: 'guard' }) : null);
  const up = h('div', { class: 'p up', text: on });
  const dn = h('div', { class: 'p dn', text: off });
  const el = frame({ ...o, kind: 'toggle' }, up, lever, dn);
  return {
    el,
    update: withValue(el, o.get, (s) => {
      const isOn = o.get(s) === on;
      lever.classList.toggle('on', isOn);
      up.classList.toggle('sel', isOn);
      dn.classList.toggle('sel', !isOn);
    }),
  };
}

// Rotary selector: a bar knob with a pointer, positions printed on an arc.
export function rotaryWidget(o) {
  const ps = o.positions;
  const n = ps.length;
  const span = o.span ?? Math.min(150, 50 * (n - 1));
  const angles = ps.map((_, i) => (n === 1 ? 0 : -span / 2 + (i * span) / (n - 1)));
  const R = o.r ?? 37;
  const cx = R + 17;
  const dial = h('div', { class: 'dial', style: `--cx:${cx}px;width:${cx * 2}px` });
  const labels = ps.map((p, i) => {
    const a = (angles[i] * Math.PI) / 180;
    const b = h('button', {
      class: 'stop', 'aria-label': `${o.label} ${p}`,
      style: `left:${cx + Math.sin(a) * R}px;top:${46 - Math.cos(a) * R}px`,
      onclick: () => o.set(p),
    }, o.short?.[p] ?? SHORT[p] ?? p);
    dial.append(b);
    return b;
  });
  const knob = h('div', { class: 'knob' }, h('span', { class: 'ptr' }));
  const step = (d) => {
    const i = ps.indexOf(o.get(o.ctx.s));
    const j = Math.max(0, Math.min(n - 1, i + d));
    if (j !== i) o.set(ps[j]);
  };
  dial.append(knob,
    h('button', { class: 'half l', 'aria-label': `${o.label}: turn left`, onclick: () => step(-1) }),
    h('button', { class: 'half r', 'aria-label': `${o.label}: turn right`, onclick: () => step(1) }));
  dial.addEventListener('wheel', (e) => { e.preventDefault(); step(e.deltaY > 0 ? 1 : -1); }, { passive: false });
  const el = frame({ ...o, kind: 'select' }, dial);
  return {
    el,
    update: withValue(el, o.get, (s) => {
      const i = ps.indexOf(o.get(s));
      knob.style.transform = `rotate(${angles[i] ?? 0}deg)`;
      labels.forEach((b, k) => b.classList.toggle('on', k === i));
    }),
  };
}

// Lever in a slot, seen from above. detents: [{ value, label, sub }] from
// the forward end (top) to the aft end (bottom). handle: wheel | flap |
// spoiler | fuel.
export function leverWidget(o) {
  const H = o.height ?? 120;
  const n = o.detents.length;
  const y = (i) => (n === 1 ? 0 : (i * H) / (n - 1));
  const slot = h('div', { class: `slot ${o.handle ?? ''}`, style: `height:${H}px` });
  const marks = o.detents.map((d, i) => {
    const b = h('button', { class: 'det', style: `top:${y(i)}px`, 'aria-label': `${o.label} ${d.label ?? d.value}`, onclick: () => o.set(d.value) },
      h('span', { class: 'dl', text: d.label ?? String(d.value) }), d.sub ? h('span', { class: 'ds', text: d.sub }) : null);
    slot.append(b);
    return b;
  });
  const grip = h('div', { class: 'grip' });
  slot.append(h('div', { class: 'track' }), grip);
  slot.addEventListener('click', (e) => {
    if (e.target.closest('.det')) return;
    const r = slot.getBoundingClientRect();
    const f = (e.clientY - r.top) / r.height;
    o.set(o.detents[Math.max(0, Math.min(n - 1, Math.round(f * (n - 1))))].value);
  });
  const el = frame({ ...o, kind: 'lever' }, slot, ...(o.extra ?? []));
  return {
    el,
    update: withValue(el, o.get, (s) => {
      const v = o.get(s);
      const i = o.detents.findIndex((d) => d.value === v);
      grip.style.top = `${y(Math.max(0, i))}px`;
      marks.forEach((m, k) => m.classList.toggle('on', k === i));
    }),
  };
}

// Round knurled knob (MCP). onStep(dir, shift) runs per click or wheel notch.
export function knobWidget({ label, onStep, size = 38 }) {
  let turn = 0;
  const face = h('div', { class: 'kface' }, h('span', { class: 'kmark' }));
  const spin = (d, shift) => { onStep(d, shift); turn += d * 18; face.style.transform = `rotate(${turn}deg)`; };
  const el = h('div', { class: 'mknob', style: `--ks:${size}px` }, face,
    h('button', { class: 'half l', 'aria-label': `${label} down`, onclick: (e) => spin(-1, e.shiftKey) }),
    h('button', { class: 'half r', 'aria-label': `${label} up`, onclick: (e) => spin(1, e.shiftKey) }));
  el.addEventListener('wheel', (e) => { e.preventDefault(); spin(e.deltaY < 0 ? 1 : -1, e.shiftKey); }, { passive: false });
  return el;
}

// Annunciator lens. light(s) returns { text, color, on, flash } or null.
export function annunciator(light, cls = '') {
  const el = h('div', { class: `ann ${cls}` });
  return {
    el,
    update(s) {
      const l = light(s);
      if (!l) return;
      if (el.textContent !== l.text) el.textContent = l.text;
      el.className = `ann ${cls} ${l.color}${l.on ? ' on' : ''}${l.flash ? ' flash' : ''}`;
    },
  };
}

// Round dial gauge with one or more needles.
export function dialGauge({ label, min, max, ticks, tickText = String, needles }) {
  const C = 46;
  const ang = (v) => -120 + ((Math.max(min, Math.min(max, v)) - min) / (max - min)) * 240;
  const g = svg('svg', { viewBox: '0 0 92 92', class: 'gauge-svg' });
  g.append(svg('circle', { cx: C, cy: C, r: 44, class: 'bezel' }), svg('circle', { cx: C, cy: C, r: 38, class: 'dialface' }));
  for (const t of ticks) {
    const a = (ang(t) * Math.PI) / 180;
    g.append(svg('line', { x1: C + Math.sin(a) * 31, y1: C - Math.cos(a) * 31, x2: C + Math.sin(a) * 37, y2: C - Math.cos(a) * 37, class: 'tick' }));
    const tx = svg('text', { x: C + Math.sin(a) * 24, y: C - Math.cos(a) * 24 + 3, class: 'tnum' });
    tx.textContent = tickText(t);
    g.append(tx);
  }
  const cap = svg('text', { x: C, y: C + 20, class: 'gcap' });
  cap.textContent = label;
  g.append(cap);
  const hands = needles.map((n) => {
    const tag = svg('text', { x: C, y: C - 22, class: 'ntag' });
    tag.textContent = n.tag ?? '';
    const grp = svg('g', {});
    grp.append(svg('line', { x1: C, y1: C + 6, x2: C, y2: C - 34, class: `needle ${n.cls ?? ''}` }), tag);
    g.append(grp);
    return { grp, get: n.get };
  });
  g.append(svg('circle', { cx: C, cy: C, r: 4, class: 'hub' }));
  return {
    el: g,
    update(s) { for (const n of hands) n.grp.setAttribute('transform', `rotate(${ang(n.get(s))} ${C} ${C})`); },
  };
}

// Scale a fixed-size panel to the space available, like a photo.
// height: also fit the visible height (minus the top bar and a docked panel).
export function fitZoom(root, inner, { height = false, max = 1.25 } = {}) {
  const fit = () => {
    inner.style.zoom = '1';
    const natW = inner.scrollWidth;
    const natH = inner.scrollHeight;
    const availW = root.clientWidth - 16;
    if (!natW || availW <= 0) return;
    let z = Math.min(max, availW / natW);
    if (height) {
      const side = document.getElementById('side');
      const docked = side && getComputedStyle(side).position === 'fixed' ? side.offsetHeight : 0;
      const top = document.querySelector('.topbar')?.offsetHeight ?? 0;
      z = Math.min(z, (window.innerHeight - top - docked - 28) / natH);
    }
    inner.style.zoom = String(Math.max(0.5, z));
  };
  new ResizeObserver(fit).observe(root);
  window.addEventListener('resize', fit);
  setTimeout(fit, 300);
  fit();
  return fit;
}
