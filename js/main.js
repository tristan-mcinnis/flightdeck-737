// Wires the simulation to the page: game loop, views, highlights, keys.

import { createAircraft, tick, press, setSwitch, stepFlaps } from './sim/aircraft.js';
import { createCdu } from './cdu/cdu.js';
import { loadPreset } from './drills/presets.js';
import { startDrill, updateDrill, drillScore } from './drills/drills.js';
import { buildMcp, buildPedestal, buildCenter } from './ui/panels.js';
import { fitZoom } from './ui/hardware.js';
import { buildOverhead } from './ui/overhead.js';
import { buildLocator } from './ui/locator.js';
import { buildCdu } from './ui/cduView.js';
import { drawPfd, drawNd, drawEicas } from './ui/displays.js';
import { buildSide, buildMenu, saveBest } from './ui/side.js';
import { createShell } from './app/shell.js';
import { createAgentApi } from './app/agent.js';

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
};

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

app.start = (drill, mode) => {
  reset(drill.preset);
  app.run = startDrill(drill, mode);
  app.lastSavedBest = false;
  app.lastAtc = null;
  app.send('session', 'START_DRILL');
  app.send('view', 'SHOW_MAIN');
  app.send('overlay', 'CLOSE');
  app.send('clock', 'RESUME');
};
app.free = (preset) => {
  reset(preset);
  app.run = null;
  app.freePreset = preset;
  app.send('session', 'LOAD_FREE');
  app.send('view', preset === 'coldDark' || preset === 'powered' ? 'SHOW_OVERHEAD' : 'SHOW_MAIN');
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
fitZoom($('view-main'), $('deck'), { max: 1.15 });
const upCdu = buildCdu($('cdu'), ctx);
const upSide = buildSide($('side'), app);
const upMenu = buildMenu($('menu'), app);
const upLocator = buildLocator($('locator'), { onPick: (v) => setView(v) });

// Make the page match the shell state (buttons, hidden views).
function syncShell() {
  const v = app.shell.state.view;
  for (const b of document.querySelectorAll('#views button')) b.classList.toggle('on', b.dataset.view === v);
  $('view-overhead').hidden = v !== 'overhead';
  $('view-main').hidden = v !== 'main';
  const paused = app.shell.state.clock === 'paused';
  for (const x of document.querySelectorAll('#speedSeg button')) {
    const n = Number(x.dataset.speed);
    x.classList.toggle('on', n === 0 ? paused : !paused && n === app.shell.rate);
  }
  $('btnMenu').classList.toggle('on', app.shell.state.overlay === 'open');
}
const setView = (v) => app.send('view', v === 'overhead' ? 'SHOW_OVERHEAD' : 'SHOW_MAIN');
app.setView = setView;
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
    case 't': case 'T': press(s, 'toga'); break;
    case 'd': press(s, 'apDisconnect'); break;
    case 'D': press(s, 'atDisconnect'); break;
    case 'g': case 'G': setSwitch(s, 'gear', s.sw.gear === 'DN' ? 'UP' : 'DN'); break;
    case 'f': stepFlaps(s, 1); break;
    case 'F': stepFlaps(s, -1); break;
    case ' ': e.preventDefault(); app.send('clock', 'TOGGLE'); break;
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
  const view = el.closest('#view-overhead') ? 'overhead' : 'main';
  if (view !== app.view) {
    setView(view);
  }
  const r = el.getBoundingClientRect();
  if (r.top < 60 || r.bottom > window.innerHeight) el.scrollIntoView({ block: 'center', behavior: 'smooth' });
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
    }
    const step = app.run.drill.steps[app.run.index];
    if (step?.atc && app.lastAtc !== step.atc && (app.run.index !== before || app.lastAtc == null)) {
      app.lastAtc = step.atc;
      if (app.voice) app.say(step.atc);
    }
  }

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
