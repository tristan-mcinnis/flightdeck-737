// Side panel: drill picker, the active drill's steps, ATC calls, hints,
// notices and the result card.

import { h } from './panels.js';
import { DRILLS, drillScore } from '../drills/drills.js';
import { PRESETS } from '../drills/presets.js';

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

export function buildSide(root, app) {
  let lastSig = '';
  return (s) => {
    const run = app.run;
    const sig = JSON.stringify([
      run?.drill.id, run?.index, run?.finished, run?.hintShown, run?.mode, app.menuOpen,
      s.msgs.length && s.msgs[s.msgs.length - 1].t, [...s.alerts].join(), app.voice,
    ]);
    // timer updates every frame without rebuilding everything
    const tEl = root.querySelector('.timer');
    if (sig === lastSig) {
      if (tEl && run && !run.finished) tEl.textContent = fmtTime(s.t - (run.started ?? s.t));
      return;
    }
    lastSig = sig;
    root.innerHTML = '';
    if (!run || app.menuOpen) return menu(root, app);
    drillView(root, app, s);
  };
}

function menu(root, app) {
  root.append(h('h2', { text: 'Drills' }));
  root.append(h('div', { class: 'muted', text: 'Learn mode lights up the next control. Test mode is timed and hides the hints. Same fictional route every time: QAAL to QBRK.' }));
  for (const d of DRILLS) {
    const best = bestFor(d.id);
    root.append(h('div', { class: 'drill-card' },
      h('div', { class: 't', text: d.title }),
      h('div', { class: 'b', text: d.blurb }),
      h('div', { class: 'acts' },
        h('button', { class: 'btn small', onclick: () => app.start(d, 'learn') }, 'Learn'),
        h('button', { class: 'btn small test', onclick: () => app.start(d, 'test') }, 'Test'),
        h('span', { class: 'best', text: best ? `${'★'.repeat(best.stars)}${'☆'.repeat(3 - best.stars)} ${best.score} · ${fmtTime(best.time)}` : '' }))));
  }
  root.append(h('h2', { text: 'Free practice' }));
  root.append(h('div', { class: 'muted', text: 'Load a starting point and press whatever you like.' }));
  const sel = h('select', { class: 'btn' }, Object.entries(PRESETS).map(([k, p]) => h('option', { value: k }, p.label)));
  root.append(h('div', { class: 'row2' }, sel, h('button', { class: 'btn small', onclick: () => app.free(sel.value) }, 'Load')));
  root.append(h('div', { class: 'muted', html: '' },
    'Keys: 1 overhead, 2 panel. T TO/GA, D A/P disconnect, G gear, F/shift+F flaps, space pause. Click the CDU to type into it.'));
}

function drillView(root, app, s) {
  const run = app.run;
  const d = run.drill;
  const now = run.finished ?? s.t;
  root.append(h('div', { class: 'row2' },
    h('button', { class: 'btn small', onclick: () => { app.menuOpen = true; } }, '◀ Drills'),
    h('button', { class: 'btn small', onclick: () => app.start(d, run.mode) }, 'Restart'),
    h('span', { class: 'muted', text: run.mode === 'learn' ? 'LEARN' : 'TEST' })));
  root.append(h('h2', { text: d.title }));
  root.append(h('div', { class: 'row2' },
    h('span', { class: 'timer', text: fmtTime(now - (run.started ?? s.t)) }),
    h('span', { class: 'muted', text: `par ${fmtTime(d.par)}` })));
  if (d.briefing) root.append(h('div', { class: 'brief', text: d.briefing }));

  if (run.finished) {
    const r = drillScore(run, s);
    const isBest = app.lastSavedBest;
    root.append(h('div', { class: 'result' },
      h('div', { class: 'stars' }, h('span', { text: '★'.repeat(r.stars) }), h('span', { class: 'off', text: '★'.repeat(3 - r.stars) })),
      h('div', { text: `Score ${r.score}${isBest ? '  (new best)' : ''}` }),
      h('div', { class: 'muted', text: `Time ${fmtTime(r.time)} · mistakes ${r.errs} · hints ${r.hints}` }),
      h('div', { class: 'row2', style: 'justify-content:center;margin-top:8px' },
        h('button', { class: 'btn small', onclick: () => app.start(d, 'test') }, 'Try in test mode'),
        h('button', { class: 'btn small', onclick: () => { app.menuOpen = true; } }, 'Next drill'))));
  }

  const step = d.steps[run.index];
  // ATC message: latest ATC call at or before the current step
  let atc = null;
  for (let i = Math.min(run.index, d.steps.length - 1); i >= 0; i--) if (d.steps[i].atc) { atc = d.steps[i].atc; break; }
  if (atc && !run.finished) {
    root.append(h('div', { class: 'atc' }, h('div', { text: `ATC: ${atc}` }),
      h('div', { class: 'row2', style: 'margin-top:4px' },
        h('button', { class: 'btn small', onclick: () => app.say(atc) }, '🔊 Say again'),
        h('label', { class: 'muted' }, h('input', { type: 'checkbox', checked: app.voice ? true : null, onchange: (e) => { app.voice = e.target.checked; } }), ' voice'))));
  }

  const ol = h('ol', { class: 'steps' });
  d.steps.forEach((st, i) => {
    const cls = i < run.index ? 'done' : i === run.index ? 'cur' : 'todo';
    const hide = run.mode === 'test' && i > run.index;
    ol.append(h('li', { class: `${cls}${hide ? ' hidden' : ''}` }, h('span', { text: hide ? '··········' : (run.mode === 'test' && i === run.index && st.atc ? 'Respond to ATC' : st.text) })));
  });
  root.append(ol);

  if (step && !run.finished) {
    if (run.hintShown || run.mode === 'learn') {
      const txt = [run.mode === 'test' ? step.text : null, step.hint].filter(Boolean).join('. ');
      if (txt) root.append(h('div', { class: 'hintbox', text: txt }));
    }
    if (run.mode === 'test' && !run.hintShown) {
      root.append(h('button', { class: 'btn small', onclick: () => { run.hintShown = true; run.hints += 1; } }, 'Show hint (−5)'));
    }
    if (step.wait) root.append(h('div', { class: 'muted', text: 'Waiting on the aircraft. Use 2× to 8× time to speed up.' }));
  }

  if (s.alerts.size) root.append(h('div', { class: 'alerts' }, [...s.alerts].map((a) => h('span', { class: ['A/T DISENGAGE', 'FLAP OVERSPEED'].includes(a) ? 'caution' : '', text: a }))));
  const n = h('div', { class: 'notices' });
  for (const m of s.msgs.slice(-4).reverse()) n.append(h('div', { class: m.kind === 'warn' ? 'warn' : '', text: m.text }));
  root.append(n);
}
