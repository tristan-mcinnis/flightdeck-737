// Drill picker (a pop-up over the cockpit) and the compact panel for the
// drill you are flying. The cockpit keeps the screen; the drill panel is a
// narrow column on wide screens and a bar docked at the bottom on smaller
// ones.

import { h } from './panels.js';
import { DRILLS, drillScore, showHint } from '../drills/drills.js';
import { PRESETS } from '../drills/presets.js';
import { whereIs } from './overhead.js';

const fmtTime = (t) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;

export function bestFor(id) {
  try { return JSON.parse(localStorage.getItem(`fd737.best.${id}`) || 'null'); } catch { return null; }
}
export function saveBest(id, res) {
  const prev = bestFor(id);
  if (!prev || res.score > prev.score || (res.score === prev.score && res.time < prev.time)) {
    localStorage.setItem(`fd737.best.${id}`, JSON.stringify({ score: res.score, time: Math.round(res.time), stars: res.stars }));
    return true;
  }
  return false;
}

// ---------------------------------------------------------------- picker

export function buildMenu(root, app) {
  let shown = null;
  const render = () => {
    root.innerHTML = '';
    const card = h('div', { class: 'menu-card', role: 'dialog', 'aria-label': 'Drills' });
    card.append(h('div', { class: 'menu-head' },
      h('div', {},
        h('h2', { text: 'Pick a drill' }),
        h('div', { class: 'muted', text: 'Learn lights up the next control. Test is timed and hides the steps. Fictional route QAAL to QBRK.' })),
      h('button', { class: 'close', 'aria-label': 'Close', onclick: () => app.closeMenu() }, '✕')));
    const grid = h('div', { class: 'menu-grid' });
    DRILLS.forEach((d, i) => {
      const best = bestFor(d.id);
      grid.append(h('div', { class: 'drill-card' },
        h('div', { class: 'num', text: String(i + 1) }),
        h('div', { class: 't', text: d.title }),
        h('div', { class: 'b', text: d.blurb }),
        h('div', { class: 'acts' },
          h('button', { class: 'btn small', onclick: () => app.start(d, 'learn') }, 'Learn'),
          h('button', { class: 'btn small test', onclick: () => app.start(d, 'test') }, 'Test'),
          h('span', { class: 'best', text: best ? `${'★'.repeat(best.stars)}${'☆'.repeat(3 - best.stars)} ${fmtTime(best.time)}` : '' }))));
    });
    card.append(grid);
    const sel = h('select', { class: 'btn' }, Object.entries(PRESETS).map(([k, p]) => h('option', { value: k }, p.label)));
    card.append(h('div', { class: 'menu-free' },
      h('b', { text: 'Free practice' }),
      sel,
      h('button', { class: 'btn small', onclick: () => app.free(sel.value) }, 'Load')));
    card.append(h('div', { class: 'muted keys', text: 'Keys: 1 overhead · 2 panel · T TO/GA · D A/P disconnect · G gear · F / shift+F flaps · space pause · click the CDU to type into it' }));
    root.append(card);
  };
  root.addEventListener('click', (e) => { if (e.target === root) app.closeMenu(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') app.closeMenu(); });
  return () => {
    const open = !!app.menuOpen;
    if (open !== shown) {
      shown = open;
      root.hidden = !open;
      if (open) render();
    }
  };
}

// ---------------------------------------------------------------- drill panel

export function buildSide(root, app) {
  let lastSig = '';
  return (s) => {
    const run = app.run;
    const sig = JSON.stringify([
      run?.drill.id, run?.index, run?.status, run?.hint, run?.mode, app.listOpen, app.freePreset,
      s.msgs.length && s.msgs[s.msgs.length - 1].t, [...s.alerts].join(), app.voice,
    ]);
    const tEl = root.querySelector('.timer');
    if (sig === lastSig) {
      if (tEl && run && run.status !== 'finished') tEl.textContent = fmtTime(s.t - (run.started ?? s.t));
      return;
    }
    lastSig = sig;
    root.innerHTML = '';
    if (run) drillView(root, app, s);
    else freeView(root, app, s);
  };
}

function header(app, title, extra = []) {
  return h('div', { class: 'dhead' },
    h('div', { class: 'dtitle', text: title }),
    ...extra,
    h('button', { class: 'btn small', onclick: () => app.openMenu() }, 'Drills'),
    h('button', { class: 'btn small icon', 'aria-label': app.listOpen ? 'Hide steps' : 'Show steps', onclick: () => { app.listOpen = !app.listOpen; } }, app.listOpen ? '▾' : '▴'));
}

function freeView(root, app, s) {
  root.append(header(app, 'Free practice'));
  root.append(h('div', { class: 'muted', text: PRESETS[app.freePreset]?.label ?? '' }));
  alertsAndNotices(root, s);
}

function drillView(root, app, s) {
  const run = app.run;
  const d = run.drill;
  const now = run.finished ?? s.t;
  root.append(header(app, d.title, [
    h('span', { class: `tag ${run.mode}`, text: run.mode === 'learn' ? 'LEARN' : 'TEST' }),
    h('span', { class: 'timer', text: fmtTime(now - (run.started ?? s.t)) }),
    h('button', { class: 'btn small', onclick: () => app.start(d, run.mode) }, 'Restart'),
  ]));

  if (run.status === 'finished') {
    const r = drillScore(run, s);
    root.append(h('div', { class: 'result' },
      h('div', { class: 'stars' }, h('span', { text: '★'.repeat(r.stars) }), h('span', { class: 'off', text: '★'.repeat(3 - r.stars) })),
      h('div', { text: `Score ${r.score}${app.lastSavedBest ? '  (new best)' : ''}` }),
      h('div', { class: 'muted', text: `Time ${fmtTime(r.time)} (par ${fmtTime(d.par)}) · mistakes ${r.errs} · hints ${r.hints}` }),
      h('div', { class: 'row2', style: 'justify-content:center;margin-top:8px' },
        h('button', { class: 'btn small', onclick: () => app.start(d, 'test') }, 'Test mode'),
        h('button', { class: 'btn small', onclick: () => app.openMenu() }, 'Next drill'))));
    alertsAndNotices(root, s);
    return;
  }

  const step = d.steps[run.index];
  let atc = null;
  for (let i = run.index; i >= 0; i--) if (d.steps[i]?.atc) { atc = d.steps[i].atc; break; }
  if (atc) {
    root.append(h('div', { class: 'atc' },
      h('span', { text: `ATC: ${atc}` }),
      h('button', { class: 'btn small icon', 'aria-label': 'Say again', onclick: () => app.say(atc) }, '🔊'),
      h('label', { class: 'muted' }, h('input', { type: 'checkbox', checked: app.voice ? true : null, onchange: (e) => { app.voice = e.target.checked; } }), ' voice')));
  }

  // the current step, always visible
  const showText = run.mode === 'learn' || run.hint === 'shown';
  const cur = h('div', { class: 'curstep' },
    h('div', { class: 'count', text: `Step ${run.index + 1} of ${d.steps.length}` }),
    h('div', { class: 'what', text: showText ? step.text : step.atc ? 'Respond to ATC' : 'What comes next?' }));
  const where = showText ? whereIs(step.target) : null;
  if (where) cur.append(h('div', { class: 'where', text: where }));
  if (showText && step.hint) cur.append(h('div', { class: 'hint', text: step.hint }));
  if (run.mode === 'test' && run.hint === 'hidden') cur.append(h('button', { class: 'btn small', onclick: () => showHint(run) }, 'Hint (−5)'));
  if (step.wait) cur.append(h('div', { class: 'muted', text: 'Waiting on the aircraft. 4× or 8× time speeds this up.' }));
  root.append(cur);

  if (app.listOpen) {
    if (d.briefing) root.append(h('div', { class: 'brief', text: d.briefing }));
    const ol = h('ol', { class: 'steps' });
    d.steps.forEach((st, i) => {
      const cls = i < run.index ? 'done' : i === run.index ? 'cur' : 'todo';
      const hide = run.mode === 'test' && i >= run.index;
      ol.append(h('li', { class: `${cls}${hide && i > run.index ? ' hidden' : ''}` },
        h('span', { text: hide ? (i === run.index ? '…' : '··········') : st.text })));
    });
    root.append(ol);
  }
  alertsAndNotices(root, s);
}

function alertsAndNotices(root, s) {
  if (s.alerts.size) root.append(h('div', { class: 'alerts' }, [...s.alerts].map((a) => h('span', { class: ['A/T DISENGAGE', 'FLAP OVERSPEED'].includes(a) ? 'caution' : '', text: a }))));
  const recent = s.msgs.filter((m) => s.t - m.t < 20).slice(-3).reverse();
  if (recent.length) {
    const n = h('div', { class: 'notices' });
    for (const m of recent) n.append(h('div', { class: m.kind === 'warn' ? 'warn' : '', text: m.text }));
    root.append(n);
  }
}
