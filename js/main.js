// Wires the simulation to the page: game loop, views, highlights, keys.

import { createAircraft, tick, press, setSwitch, stepFlaps } from './sim/aircraft.js';
import { createCdu } from './cdu/cdu.js';
import { loadPreset } from './drills/presets.js';
import { startDrill, updateDrill, drillScore } from './drills/drills.js';
import { buildMcp, buildPedestal, buildCenter } from './ui/panels.js';
import { createCamera, viewOf } from './ui/camera.js';
import { buildOverhead, whereIs } from './ui/overhead.js';
import { buildLocator } from './ui/locator.js';
import { buildCdu } from './ui/cduView.js';
import { drawPfd, drawNd, drawEicas } from './ui/displays.js';
import { buildSide, buildMenu, saveBest } from './ui/side.js';
import { createShell } from './app/shell.js';
import { createAgentApi } from './app/agent.js';
import { loadProgress, saveProgress, completeLesson, FULL_FLIGHT, COURSE, COACH, nextLesson } from './drills/course.js';
import { createSound } from './ui/sound.js';
import { buildWindow } from './ui/window.js';

const $ = (id) => document.getElementById(id);

const app = {
  s: null,
  cdu: null,
  run: null,
  listOpen: window.innerWidth >= 1250,
  freePreset: 'coldDark',
  voice: false,
  lastSavedBest: false,
  ui: { ndRange: 20, cdu: null, visited: new Set() },
  progress: loadProgress(),
  menuPage: 'home',
  flight: null, // full flight: { legs, i, mode, results }
  coach: null, // the last mistake, shown next to its control
  rev: 0,
};
app.touch = () => { app.rev += 1; };
app.sound = createSound();
app.setUnlockAll = (v) => { app.progress = { ...app.progress, unlockAll: v }; saveProgress(app.progress); };

// ctx object the panels read from; s and cdu are swapped on reset
// Shell machines (picker, session, clock, view). Changes go to the sim log
// and to <body data-*> attributes.
app.shell = createShell({
  onChange: (e) => {
    document.body.dataset[e.machine] = e.to;
    app.s?.log.push({ t: app.s.t, type: 'state', ...e });
    syncShell();
  },
});
app.send = (id, event) => app.shell.send(id, event);
app.openMenu = () => app.send('overlay', 'OPEN');
app.closeMenu = () => app.send('overlay', 'CLOSE');
Object.defineProperty(app, 'menuOpen', { get: () => app.shell.state.overlay === 'open' });
Object.defineProperty(app, 'view', { get: () => app.shell.state.view });
for (const [k, v] of Object.entries(app.shell.state)) document.body.dataset[k] = v;

const ctx = {
  get s() { return app.s; },
  get cdu() { return app.cdu; },
};

function reset(preset) {
  app.s = createAircraft();
  app.cdu = createCdu();
  app.ui.cdu = app.cdu;
  app.ui.visited = new Set();
  loadPreset(app.s, preset);
  app.ui.ndRange = preset === 'final' || preset === 'approach' ? 10 : preset === 'cruise' || preset === 'descent' ? 40 : 20;
  if (app.s.ac.onGround === false) app.cdu.page = 'LEGS';
}

// opts.keep: start from the aircraft as it is (full flight ground legs).
// opts.course: started from the course (progress is saved either way).
app.start = (drill, mode, opts = {}) => {
  if (!opts.leg) app.flight = null;
  if (!opts.keep) reset(drill.preset);
  app.run = startDrill(drill, mode);
  app.run.course = !!opts.course;
  app.runOpts = opts;
  app.lastSavedBest = false;
  app.lastAtc = null;
  app.coach = null;
  app.seenMistakes = mistakeCount();
  app.send('session', 'START_DRILL');
  const first = drill.steps[0]?.target ?? '';
  const firstEl = first === 'cdu' ? document.getElementById('cdu') : document.querySelector(`[data-target="${CSS.escape(first)}"]`);
  app.setView?.(first.startsWith('cdu') ? 'pedestal' : viewOf(firstEl) ?? 'main');
  app.send('overlay', 'CLOSE');
  app.send('clock', 'RESUME');
};
app.restart = () => {
  const f = app.flight;
  if (f) { f.results.length = f.i; app.start(f.legs[f.i].drill, f.mode, { leg: true }); }
  else app.start(app.run.drill, app.run.mode, { course: app.run.course });
};
app.startFlight = (mode) => {
  const legs = FULL_FLIGHT.legs.map((l) => ({ ...l, drill: COURSE.find((c) => c.id === l.id).drill }));
  app.flight = { legs, i: 0, mode, results: [] };
  app.start(legs[0].drill, mode, { leg: true });
};
app.nextLeg = () => {
  const f = app.flight;
  if (!f || f.i >= f.legs.length - 1) return;
  f.i += 1;
  const leg = f.legs[f.i];
  app.start(leg.drill, f.mode, { leg: true, keep: !!leg.keep });
  if (leg.skip) app.s.msgs.push({ t: app.s.t, text: `Time skip: ${leg.skip}.`, kind: 'info' });
};
app.openNext = () => {
  const n = nextLesson(app.progress);
  app.menuPage = n ? n.id : 'home';
  app.openMenu();
};
const mistakeCount = () => app.s.log.filter((l) => l.type === 'mistake').length;
app.free = (preset) => {
  reset(preset);
  app.run = null;
  app.flight = null;
  app.coach = null;
  app.freePreset = preset;
  app.send('session', 'LOAD_FREE');
  app.setView?.(preset === 'coldDark' || preset === 'powered' ? 'overhead' : 'main');
  app.send('overlay', 'CLOSE');
  app.send('clock', 'RESUME');
};
app.say = (text) => {
  if (!('speechSynthesis' in window)) return;
  const u = new SpeechSynthesisUtterance(text.replace(/TRN/g, 'Trainer ').replace(/(\d)/g, '$1 '));
  u.rate = 1.05;
  speechSynthesis.cancel();
  speechSynthesis.speak(u);
};

reset('coldDark');

// ---------------------------------------------------------------- build UI
const upOverhead = buildOverhead($('view-overhead'), ctx);
const upMcp = buildMcp($('mcp'), ctx);
const upPed = buildPedestal($('pedestal'), ctx);
const upCenter = buildCenter($('center'), ctx);
const upCdu = buildCdu($('cdu'), ctx);
const upSide = buildSide($('side'), app);
const upMenu = buildMenu($('menu'), app);
const upLocator = buildLocator($('locator'), { onPick: (v) => setView(v) });
const upWindow = buildWindow($('window'));

// The last mistake, in a callout next to the control it is about.
let coachKey = null;
function upCoach() {
  const c = app.coach && performance.now() < app.coach.until ? app.coach : null;
  const box = $('coach');
  const key = c ? `${c.t}|${c.code}` : null;
  for (const el of document.querySelectorAll('.err')) if (!c || el.dataset.target !== c.target) el.classList.remove('err');
  if (!c) { if (!box.hidden) box.hidden = true; coachKey = null; return; }
  const el = c.target && document.querySelector(`[data-target="${CSS.escape(c.target)}"]`);
  if (key !== coachKey) {
    coachKey = key;
    box.innerHTML = '';
    box.append(Object.assign(document.createElement('b'), { textContent: c.text }));
    if (c.why) box.append(Object.assign(document.createElement('span'), { textContent: c.why }));
    const where = c.target && whereIs(c.target);
    if (where) box.append(Object.assign(document.createElement('i'), { textContent: where }));
    box.onclick = () => { app.coach = null; };
    box.hidden = false;
  }
  el?.classList.add('err');
  const r = el?.getBoundingClientRect();
  if (r && r.width && r.bottom > 0 && r.top < window.innerHeight) {
    const x = Math.max(8, Math.min(window.innerWidth - 330, r.left + r.width / 2 - 160));
    const below = r.top < 220;
    box.style.left = `${x}px`;
    box.style.top = below ? `${r.bottom + 10}px` : '';
    box.style.bottom = below ? '' : `${window.innerHeight - r.top + 10}px`;
    box.classList.toggle('below', below);
    box.classList.remove('free');
  } else {
    box.classList.add('free');
    box.style.left = '50%'; box.style.top = '70px'; box.style.bottom = ''; box.style.transform = 'translateX(-50%)';
    return;
  }
  box.style.transform = '';
}

// Make the page match the shell state (buttons, hidden views).
function syncShell() {
  const v = app.shell.state.view;
  if (camera.view !== v) camera.look(v);
  for (const b of document.querySelectorAll('#lookpad button')) b.classList.toggle('on', b.dataset.look === v);
  for (const b of document.querySelectorAll('#views button')) b.classList.toggle('on', b.dataset.view === v);
  const paused = app.shell.state.clock === 'paused';
  for (const x of document.querySelectorAll('#speedSeg button')) {
    const n = Number(x.dataset.speed);
    x.classList.toggle('on', n === 0 ? paused : !paused && n === app.shell.rate);
  }
  $('btnMenu').classList.toggle('on', app.shell.state.overlay === 'open');
}
// The pilot's eye: the camera looks at one part of the cockpit face-on.
// The view machine holds which part; the camera follows it.
const camera = createCamera({ scene: $('cockpit'), rig: $('rig'), ceiling: $('ceiling'), windshield: $('windshield'), dash: $('view-main'), consoleEl: $('view-pedestal') });
const VIEW_EVENT = { overhead: 'SHOW_OVERHEAD', main: 'SHOW_MAIN', pedestal: 'SHOW_PEDESTAL' };
const setView = (v) => {
  app.send('view', VIEW_EVENT[v] ?? 'SHOW_MAIN');
};
app.setView = setView;
app.camera = camera;
const ORDER = ['overhead', 'main', 'pedestal'];
const lookBy = (d) => setView(ORDER[Math.max(0, Math.min(2, ORDER.indexOf(app.view) + d))]);
for (const b of document.querySelectorAll('#lookpad button')) b.addEventListener('click', () => setView(b.dataset.look));
const syncMute = () => { $('btnMute').textContent = app.sound.muted ? '🔇' : '🔊'; $('btnMute').classList.toggle('on', !app.sound.muted); };
$('btnMute').addEventListener('click', () => { app.sound.toggle(); syncMute(); });
syncMute();
for (const b of document.querySelectorAll('#views button')) b.addEventListener('click', () => setView(b.dataset.view));
for (const b of document.querySelectorAll('#speedSeg button')) {
  b.addEventListener('click', () => {
    const n = Number(b.dataset.speed);
    if (n === 0) app.send('clock', 'PAUSE');
    else { app.shell.setRate(n); syncShell(); }
  });
}
$('btnMenu').addEventListener('click', () => app.send('overlay', 'TOGGLE'));
$('nd').addEventListener('click', () => {
  const r = [5, 10, 20, 40, 80, 160];
  app.ui.ndRange = r[(r.indexOf(app.ui.ndRange) + 1) % r.length];
});

// keyboard shortcuts (CDU typing is handled by the CDU when focused)
document.addEventListener('keydown', (e) => {
  if (e.target.closest && e.target.closest('input, select, textarea, #cdu')) return;
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  const s = app.s;
  switch (e.key) {
    case '1': setView('overhead'); break;
    case '2': setView('main'); break;
    case '3': setView('pedestal'); break;
    case 'ArrowUp': e.preventDefault(); lookBy(-1); break;
    case 'ArrowDown': e.preventDefault(); lookBy(1); break;
    case 't': case 'T': press(s, 'toga'); break;
    case 'd': press(s, 'apDisconnect'); break;
    case 'D': press(s, 'atDisconnect'); break;
    case 'g': case 'G': setSwitch(s, 'gear', s.sw.gear === 'DN' ? 'UP' : 'DN'); break;
    case 'f': stepFlaps(s, 1); break;
    case 'F': stepFlaps(s, -1); break;
    case ' ': e.preventDefault(); app.send('clock', 'TOGGLE'); break;
    case 'm': case 'M': app.sound.toggle(); syncMute(); break;
    default: return;
  }
});

// tooltip for anything with data-help
const tip = $('tooltip');
document.addEventListener('mouseover', (e) => {
  const el = e.target.closest && e.target.closest('[data-help]');
  if (!el) { tip.hidden = true; return; }
  tip.textContent = el.dataset.help;
  tip.hidden = false;
});
document.addEventListener('mousemove', (e) => {
  if (tip.hidden) return;
  const x = Math.min(window.innerWidth - 270, e.clientX + 14);
  tip.style.left = `${x}px`;
  tip.style.top = `${e.clientY + 16}px`;
});

// ---------------------------------------------------------------- highlight
let lastHl = null;
function highlight() {
  const run = app.run;
  const step = run && run.status !== 'finished' && run.mode === 'learn' ? run.drill.steps[run.index] : null;
  const key = step ? step.target : null;
  if (key === lastHl?.key && lastHl.el?.isConnected) return;
  for (const el of document.querySelectorAll('.hl')) el.classList.remove('hl');
  for (const b of document.querySelectorAll('#views button')) b.classList.remove('pulse');
  lastHl = { key, el: null };
  if (!key) return;
  const sel = key === 'cdu' ? '#cdu' : `[data-target="${CSS.escape(key)}"]`;
  const el = document.querySelector(sel);
  if (!el) return;
  el.classList.add('hl');
  lastHl.el = el;
  const v = viewOf(el);
  if (v !== app.view) setView(v);
}

// Sim and drill state on <body data-*>, for CSS, tests and agents.
function syncBodyState(s) {
  const d = document.body.dataset;
  const set = (k, v) => { v = String(v ?? ''); if (d[k] !== v) d[k] = v; };
  set('drill', app.run ? app.run.status : 'none');
  set('step', app.run && app.run.status !== 'finished' ? app.run.index + 1 : '');
  set('apu', s.apu.phase);
  set('flight', s.flight);
  set('route', s.fmc.route);
  set('cduPage', app.cdu.page);
}

// ---------------------------------------------------------------- loop
let last = performance.now();
let frame = 0;
function loop(now) {
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  step(dt);
  requestAnimationFrame(loop);
}

function step(dt) {
  const s = app.s;
  if (app.shell.speed > 0) tick(s, dt * app.shell.speed);
  app.ui.visited.add(app.cdu.page);

  if (app.run && app.shell.speed > 0) {
    const before = app.run.index;
    updateDrill(app.run, s, app.ui);
    if (app.run.status === 'finished' && !app.run.saved) {
      app.run.saved = true;
      const r = drillScore(app.run, s);
      app.lastSavedBest = app.run.mode === 'test' ? saveBest(app.run.drill.id, r) : false;
      app.progress = completeLesson({ ...app.progress, done: { ...app.progress.done } }, app.run.drill.id, app.run.mode === 'test' ? r.stars : 1);
      saveProgress(app.progress);
      if (app.flight) app.flight.results[app.flight.i] = r;
      app.sound('done');
    } else if (app.run.index !== before) app.sound('step');
    const step = app.run.drill.steps[app.run.index];
    if (step?.atc && app.lastAtc !== step.atc && (app.run.index !== before || app.lastAtc == null)) {
      app.lastAtc = step.atc;
      if (app.voice) app.say(step.atc);
    }
  }

  // a new mistake: show it next to the control it is about
  const mc = mistakeCount();
  if (app.seenMistakes == null || mc < app.seenMistakes) app.seenMistakes = mc;
  if (mc > app.seenMistakes) {
    const m = s.log.filter((l) => l.type === 'mistake').at(-1);
    app.seenMistakes = mc;
    app.coach = { ...m, ...(COACH[m.code] ?? {}), until: performance.now() + 9000 };
    app.sound('buzz');
  }
  const alerts = s.alerts.size;
  if (alerts > (app.lastAlerts ?? 0)) app.sound('chime');
  app.lastAlerts = alerts;
  app.sound.engine?.(s, app.shell.speed > 0);
  upCoach();
  upWindow(s);

  upOverhead(s);
  upMcp(s);
  upPed(s);
  upCenter(s);
  upCdu(s);
  upSide(s);
  upMenu();
  highlight();
  syncBodyState(s);
  if (frame % 6 === 0) {
    const run = app.run;
    const st = run && run.status !== 'finished' && run.mode === 'learn' ? run.drill.steps[run.index] : null;
    upLocator({ view: app.view, target: st?.target ?? null });
  }
  frame += 1;
  if (frame % 2 === 0) {
    drawPfd($('pfd'), s);
    drawNd($('nd'), s, app.ui);
    drawEicas($('eicas'), s);
  }
}
requestAnimationFrame(loop);
step(0);

syncShell();

// Handle for the console, tests and agents (see AGENTS.md):
// fd737.describe(), fd737.act({...}), fd737.step(dt).
app.step = step;
Object.assign(app, createAgentApi(app));
window.fd737 = app;
