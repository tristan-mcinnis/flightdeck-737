// Wires the simulation to the page: game loop, views, highlights, keys.

import { createAircraft, tick, press, setSwitch, stepFlaps } from './sim/aircraft.js';
import { createCdu } from './cdu/cdu.js';
import { loadPreset } from './drills/presets.js';
import { startDrill, updateDrill, drillScore } from './drills/drills.js';
import { buildOverhead, buildMcp, buildPedestal } from './ui/panels.js';
import { buildCdu } from './ui/cduView.js';
import { drawPfd, drawNd, drawEicas } from './ui/displays.js';
import { buildSide, saveBest } from './ui/side.js';

const $ = (id) => document.getElementById(id);

const app = {
  s: null,
  cdu: null,
  run: null,
  menuOpen: true,
  speed: 1,
  view: 'main',
  voice: false,
  lastSavedBest: false,
  ui: { ndRange: 20, cdu: null, visited: new Set() },
};

// ctx object the panels read from; s and cdu are swapped on reset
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
  app.menuOpen = false;
  app.lastSavedBest = false;
  app.lastAtc = null;
  app.setView?.('main');
};
app.free = (preset) => {
  reset(preset);
  app.run = null;
  app.menuOpen = true;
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
const upCdu = buildCdu($('cdu'), ctx);
const upSide = buildSide($('side'), app);

function setView(v) {
  app.view = v;
  for (const b of document.querySelectorAll('#views button')) b.classList.toggle('on', b.dataset.view === v);
  $('view-overhead').hidden = v !== 'overhead';
  $('view-main').hidden = v !== 'main';
}
app.setView = setView;
for (const b of document.querySelectorAll('#views button')) b.addEventListener('click', () => setView(b.dataset.view));
for (const b of document.querySelectorAll('#speedSeg button')) {
  b.addEventListener('click', () => {
    app.speed = Number(b.dataset.speed);
    for (const x of document.querySelectorAll('#speedSeg button')) x.classList.toggle('on', x === b);
  });
}
$('btnMenu').addEventListener('click', () => { app.menuOpen = !app.menuOpen || !app.run; });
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
    case ' ': {
      e.preventDefault();
      const target = app.speed === 0 ? (app.prevSpeed || 1) : 0;
      if (target === 0) app.prevSpeed = app.speed;
      app.speed = target;
      for (const x of document.querySelectorAll('#speedSeg button')) x.classList.toggle('on', Number(x.dataset.speed) === app.speed);
      break;
    }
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
  const step = run && !run.finished && run.mode === 'learn' ? run.drill.steps[run.index] : null;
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
  if (app.speed > 0) tick(s, dt * app.speed);
  app.ui.visited.add(app.cdu.page);

  if (app.run) {
    const before = app.run.index;
    updateDrill(app.run, s, app.ui);
    if (app.run.finished && !app.run.saved) {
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
  upCdu(s);
  upSide(s);
  highlight();
  frame += 1;
  if (frame % 2 === 0) {
    drawPfd($('pfd'), s);
    drawNd($('nd'), s, app.ui);
    drawEicas($('eicas'), s);
  }
}
requestAnimationFrame(loop);
step(0);

// Debug handle for the console. fd737.step(dt) advances one frame by hand.
app.step = step;
window.fd737 = app;
