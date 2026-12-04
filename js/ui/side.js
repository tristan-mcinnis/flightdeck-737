// Drill picker (a pop-up over the cockpit) and the compact panel for the
// drill you are flying. The cockpit keeps the screen; the drill panel is a
// narrow column on wide screens and a bar docked at the bottom on smaller
// ones.

import { h } from './panels.js';
import { DRILLS, drillScore, showHint } from '../drills/drills.js';
import { PRESETS } from '../drills/presets.js';
import { whereIs } from './overhead.js';
import { COURSE, UNITS, FULL_FLIGHT, isUnlocked, nextLesson, debrief, LESSONS } from '../drills/course.js';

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

// ---------------------------------------------------------------- title screen

const stars = (n) => h('span', { class: 'stars' }, h('span', { text: '★'.repeat(n) }), h('span', { class: 'off', text: '★'.repeat(3 - n) }));

export function buildMenu(root, app) {
  let shown = null;
  let sig = '';
  const render = () => {
    root.innerHTML = '';
    const page = app.menuPage ?? 'home';
    const card = h('div', { class: 'menu-card', role: 'dialog', 'aria-label': 'Flightdeck 737' });
    card.append(h('button', { class: 'close', 'aria-label': 'Close', onclick: () => app.closeMenu() }, '✕'));
    if (page === 'home') home(card, app);
    else lessonPage(card, app, page);
    root.append(card);
  };
  root.addEventListener('click', (e) => { if (e.target === root) app.closeMenu(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') { if (app.menuPage && app.menuPage !== 'home') { app.menuPage = 'home'; } else app.closeMenu(); } });
  return () => {
    const open = !!app.menuOpen;
    const now = JSON.stringify([open, app.menuPage, app.progress]);
    if (open !== shown || (open && now !== sig)) {
      shown = open;
      sig = now;
      root.hidden = !open;
      if (open) render();
    }
  };
}

function home(card, app) {
  const p = app.progress;
  const next = nextLesson(p);
  const doneCount = COURSE.filter((l) => p.done[l.id]).length;
  card.append(h('div', { class: 'hero' },
    h('img', { class: 'hero-logo', src: 'assets/logo.svg', alt: '' }),
    h('div', { class: 'hero-text' },
      h('h1', {}, 'FLIGHTDECK ', h('b', { text: '737' })),
      h('p', { text: 'Learn the 737 cockpit flows in your browser. Real switch positions, a working FMC, scored drills.' }),
      h('div', { class: 'row2' },
        next
          ? h('button', { class: 'btn primary', onclick: () => { app.menuPage = next.id; } }, doneCount ? `Continue: ${next.drill.title}` : 'Start the course')
          : h('button', { class: 'btn primary', onclick: () => { app.menuPage = FULL_FLIGHT.id; } }, 'Fly the full flight'),
        h('span', { class: 'muted', text: `${doneCount} of ${COURSE.length} lessons done` })))));

  const course = h('div', { class: 'course' });
  for (const unit of UNITS) {
    const grid = h('div', { class: 'menu-grid' });
    COURSE.filter((l) => l.unit === unit).forEach((l) => {
      const n = COURSE.indexOf(l) + 1;
      const open = isUnlocked(p, l.id);
      const best = bestFor(l.id);
      grid.append(h('button', { class: `lesson${open ? '' : ' locked'}${p.done[l.id] ? ' done' : ''}`, onclick: () => { app.menuPage = l.id; } },
        h('span', { class: 'num', text: String(n) }),
        h('span', { class: 't', text: l.drill.title }),
        h('span', { class: 'b', text: l.drill.blurb }),
        h('span', { class: 'foot' },
          open ? (p.done[l.id] ? stars(best?.stars ?? 1) : h('span', { class: 'muted', text: `${l.drill.steps.length} steps` })) : h('span', { class: 'lock', text: 'Locked' }),
          best ? h('span', { class: 'muted', text: fmtTime(best.time) }) : null)));
    });
    course.append(h('div', { class: 'unit' }, h('div', { class: 'unit-t', text: unit }), grid));
  }
  const ffOpen = isUnlocked(p, FULL_FLIGHT.id);
  course.append(h('button', { class: `lesson flight${ffOpen ? '' : ' locked'}`, onclick: () => { app.menuPage = FULL_FLIGHT.id; } },
    h('span', { class: 't', text: FULL_FLIGHT.title }),
    h('span', { class: 'b', text: FULL_FLIGHT.blurb }),
    h('span', { class: 'foot' }, ffOpen ? h('span', { class: 'muted', text: `${FULL_FLIGHT.legs.length} legs` }) : h('span', { class: 'lock', text: 'Finish lessons 1 to 7 first' }))));
  card.append(course);

  const sel = h('select', { class: 'btn' }, Object.entries(PRESETS).map(([k, pr]) => h('option', { value: k }, pr.label)));
  card.append(h('div', { class: 'menu-free' },
    h('b', { text: 'Free practice' }), sel,
    h('button', { class: 'btn small', onclick: () => app.free(sel.value) }, 'Load'),
    h('label', { class: 'muted unlock' }, h('input', { type: 'checkbox', checked: p.unlockAll ? true : null, onchange: (e) => app.setUnlockAll(e.target.checked) }), ' Unlock every lesson')));
  card.append(h('div', { class: 'muted keys', text: 'Keys: 1 overhead · 2 panel · T TO/GA · D A/P disconnect · G gear · F / shift+F flaps · space pause · M sound · click the CDU to type into it. Fictional airports QAAL and QBRK.' }));
}

function lessonPage(card, app, id) {
  const p = app.progress;
  const back = h('button', { class: 'btn small ghost back', onclick: () => { app.menuPage = 'home'; } }, '‹ All lessons');
  if (id === FULL_FLIGHT.id) {
    const open = isUnlocked(p, id);
    card.append(back, h('div', { class: 'lesson-head' },
      h('div', { class: 'kicker', text: 'Gate to gate' }),
      h('h2', { text: FULL_FLIGHT.title }),
      h('p', { text: FULL_FLIGHT.blurb })));
    const ol = h('ol', { class: 'legs' });
    FULL_FLIGHT.legs.forEach((leg) => {
      const l = COURSE.find((x) => x.id === leg.id);
      ol.append(h('li', {}, leg.skip ? h('span', { class: 'skip', text: `Time skip: ${leg.skip}` }) : null, h('span', { text: l.drill.title })));
    });
    card.append(ol, h('div', { class: 'row2' },
      h('button', { class: 'btn primary', disabled: open ? null : true, onclick: () => app.startFlight('learn') }, 'Fly it (Learn)'),
      h('button', { class: 'btn test', disabled: open ? null : true, onclick: () => app.startFlight('test') }, 'Fly it (Test)'),
      open ? null : h('span', { class: 'muted', text: 'Finish lessons 1 to 7 first, or tick "Unlock every lesson".' })));
    return;
  }
  const l = COURSE.find((x) => x.id === id);
  const n = COURSE.indexOf(l) + 1;
  const open = isUnlocked(p, id);
  const best = bestFor(id);
  card.append(back, h('div', { class: 'lesson-head' },
    h('div', { class: 'kicker', text: `Lesson ${n} · ${l.unit}` }),
    h('h2', { text: l.drill.title }),
    h('p', { class: 'why', text: l.why })));
  const cols = h('div', { class: 'lesson-cols' });
  const flow = h('ol', { class: 'preview' }, l.drill.steps.map((st) => h('li', { text: st.atc ? `ATC call: ${st.text}` : st.text })));
  cols.append(h('div', {}, h('div', { class: 'sub', text: `The flow · ${l.drill.steps.length} steps · par ${fmtTime(l.drill.par)}` }), flow));
  const cl = h('div', { class: 'cl-preview' }, l.checklist.map((c) => h('div', { class: 'cl-row' }, h('span', { text: c.item }), h('span', { class: 'dots' }), h('b', { text: c.resp }))));
  cols.append(h('div', {},
    l.drill.briefing ? h('div', {}, h('div', { class: 'sub', text: 'Briefing' }), h('div', { class: 'brief', text: l.drill.briefing })) : null,
    h('div', { class: 'sub', text: 'Then the checklist' }), cl,
    h('div', { class: 'muted small', text: 'Flow first, from memory and the panel. The checklist after confirms the few items that really matter.' })));
  card.append(cols, h('div', { class: 'row2' },
    h('button', { class: 'btn primary', disabled: open ? null : true, onclick: () => app.start(l.drill, 'learn', { course: true }) }, 'Learn'),
    h('button', { class: 'btn test', disabled: open ? null : true, onclick: () => app.start(l.drill, 'test', { course: true }) }, 'Test'),
    best ? h('span', { class: 'muted' }, stars(best.stars), ` best ${best.score} in ${fmtTime(best.time)}`) : null,
    open ? null : h('span', { class: 'lock', text: `Locked: finish lesson ${n - 1} first` })));
}

// ---------------------------------------------------------------- drill panel

export function buildSide(root, app) {
  let lastSig = '';
  return (s) => {
    const run = app.run;
    const sig = JSON.stringify([
      run?.drill.id, run?.index, run?.status, run?.hint, run?.mode, app.listOpen, app.freePreset,
      s.msgs.length && s.msgs[s.msgs.length - 1].t, [...s.alerts].join(), app.voice, app.rev, app.flight?.i,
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
    h('button', { class: 'btn small', onclick: () => app.openMenu() }, 'Menu'),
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
  const leg = app.flight ? `Leg ${app.flight.i + 1}/${app.flight.legs.length} · ` : '';
  root.append(header(app, `${leg}${d.title}`, [
    h('span', { class: `tag ${run.mode}`, text: run.mode === 'learn' ? 'LEARN' : 'TEST' }),
    h('span', { class: 'timer', text: fmtTime(now - (run.started ?? s.t)) }),
    h('button', { class: 'btn small', onclick: () => app.restart() }, 'Restart'),
  ]));

  if (run.status === 'finished') {
    finishedView(root, app, s, run);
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

// After the flow: read the checklist, then the debrief.
function finishedView(root, app, s, run) {
  const d = run.drill;
  const r = drillScore(run, s);
  const lesson = LESSONS[d.id];
  const items = lesson?.checklist ?? [];
  run.called ??= new Set();
  const clDone = items.every((_, i) => run.called.has(i));

  root.append(h('div', { class: 'result' },
    stars(r.stars),
    h('div', { text: `Score ${r.score}${app.lastSavedBest ? '  (new best)' : ''}` }),
    h('div', { class: 'muted', text: `Time ${fmtTime(r.time)} (par ${fmtTime(d.par)}) · mistakes ${r.errs} · hints ${r.hints}` })));

  if (items.length) {
    const box = h('div', { class: `checklist${clDone ? ' complete' : ''}` },
      h('div', { class: 'cl-title' }, h('span', { text: `${d.title.toUpperCase()} CHECKLIST` }), h('span', { class: 'muted', text: clDone ? 'Complete' : 'Click each line to call it' })));
    items.forEach((c, i) => {
      const called = run.called.has(i);
      const bad = run.clMiss === i;
      box.append(h('button', {
        class: `cl-row${called ? ' ok' : ''}${bad ? ' miss' : ''}`,
        onclick: () => {
          if (c.check(s)) { run.called.add(i); run.clMiss = null; app.sound?.('click'); } else { run.clMiss = i; app.sound?.('buzz'); }
          app.touch();
        },
      }, h('span', { text: c.item }), h('span', { class: 'dots' }), h('b', { text: bad ? 'CHECK' : c.resp })));
    });
    if (run.clMiss != null) box.append(h('div', { class: 'hint', text: `Not in that state yet: fix ${items[run.clMiss].item.toLowerCase()}, then call it again.` }));
    root.append(box);
  }

  if (!items.length || clDone) {
    const rows = debrief(run, s.log);
    const tl = h('ol', { class: 'debrief' });
    for (const row of rows) {
      tl.append(h('li', { class: row.mistakes.length ? 'bad' : '' },
        h('span', { class: 't', text: row.at == null ? '' : fmtTime(row.at) }),
        h('span', { class: 'x', text: row.text }),
        h('span', { class: 'd', text: row.took == null ? '' : `${Math.round(row.took)}s` }),
        ...row.mistakes.map((m) => h('span', { class: 'm', text: m }))));
    }
    const slow = rows.filter((x) => x.took != null).sort((a, b) => b.took - a.took)[0];
    root.append(h('div', { class: 'sub', text: 'Debrief' }), tl);
    if (slow && slow.took > 20) root.append(h('div', { class: 'muted small', text: `Slowest step: "${slow.text}" (${Math.round(slow.took)}s). Wait steps count too; use 4× or 8× time.` }));
  }

  const f = app.flight;
  const acts = h('div', { class: 'row2', style: 'justify-content:center;margin-top:4px' });
  if (f && f.i < f.legs.length - 1) {
    const nx = f.legs[f.i + 1];
    acts.append(h('button', { class: 'btn primary', onclick: () => app.nextLeg() }, nx.skip ? `${nx.skip}, then ${nx.drill.title}` : `Next: ${nx.drill.title}`));
  } else if (f) {
    const total = f.results.reduce((a, x) => a + x.score, 0);
    acts.append(h('div', { class: 'muted', text: `Flight complete. Total ${total} of ${f.legs.length * 100}.` }),
      h('button', { class: 'btn small', onclick: () => app.openMenu() }, 'Menu'));
  } else {
    if (run.mode === 'learn') acts.append(h('button', { class: 'btn small test', onclick: () => app.start(d, 'test', { course: run.course }) }, 'Try it in Test mode'));
    acts.append(h('button', { class: 'btn small', onclick: () => app.openNext() }, 'Next lesson'));
  }
  root.append(acts);
}
