// The view out of the windshield: sky, horizon, clouds and the ground,
// drawn flat on a canvas. It moves with pitch, bank and heading, follows
// your local time of day, and shows the gate, the runway or the cloud layer.
// It is a cue, not a flight simulator: no terrain, no physics.

const W = 1200;
const H = 170;
const PX_DEG = 7; // pixels per degree of pitch
const CLOUD_BASE = 6500; // ft, one broken layer
const CLOUD_TOP = 8500;

// Deterministic clouds around the compass: [heading, size, height offset]
const CLOUDS = Array.from({ length: 34 }, (_, i) => {
  const r = (k) => { const x = Math.sin(i * 12.9898 + k * 78.233) * 43758.5453; return x - Math.floor(x); };
  return [r(1) * 360, 40 + r(2) * 90, r(3) * 2 - 1, 0.55 + r(4) * 0.4];
});

function skyColors(hour) {
  // [top, horizon, ground haze, light (0 night .. 1 day)]
  if (hour < 5 || hour >= 21) return ['#03060d', '#0f1a2e', '#0b0f15', 0];
  if (hour < 7) return ['#1b2a4a', '#e59a6a', '#2a2a2e', 0.45];
  if (hour < 17) return ['#2e6fb8', '#a9d1f0', '#5d6b55', 1];
  if (hour < 19) return ['#2c4f86', '#f0b27a', '#4f5244', 0.6];
  return ['#0c1630', '#6a4a6a', '#1c1e22', 0.2];
}

export function buildWindow(canvas) {
  canvas.width = W;
  canvas.height = H;
  const g = canvas.getContext('2d');
  let drift = 0;
  let lastT = null;

  return function update(s) {
    if (!canvas.isConnected || canvas.offsetParent === null) return;
    const ac = s.ac;
    const hour = new Date().getHours() + new Date().getMinutes() / 60;
    const [top, hor, haze, light] = skyColors(hour);
    const agl = Math.max(0, ac.alt - ac.fieldElev);
    if (lastT != null) drift += (s.t - lastT) * (ac.ias / 60);
    lastT = s.t;

    g.save();
    g.clearRect(0, 0, W, H);
    // rotate the world about the view centre: bank right tilts the horizon left side up
    const cx = W / 2;
    const cy = H * 0.55;
    g.translate(cx, cy);
    g.rotate((-ac.bank * Math.PI) / 180);
    const hy = (ac.pitch - (ac.onGround ? 0 : 0)) * PX_DEG + Math.min(18, agl / 900); // horizon drops a little with height
    const span = W * 1.6;

    // sky
    const sky = g.createLinearGradient(0, hy - 260, 0, hy);
    sky.addColorStop(0, top);
    sky.addColorStop(1, hor);
    g.fillStyle = sky;
    g.fillRect(-span, hy - 900, span * 2, 900);
    if (light < 0.3) { // stars
      g.fillStyle = '#ffffffaa';
      for (const [h0, sz] of CLOUDS) {
        const x = wrapX(h0 * 3.1 - ac.hdg * PX_DEG * 0.6, span);
        g.fillRect(x, hy - 40 - (sz % 70) * 2.4, 1.6, 1.6);
      }
    }

    // ground
    const above = agl > 1500;
    const gr = g.createLinearGradient(0, hy, 0, hy + 200);
    gr.addColorStop(0, above ? mix(haze, hor, 0.45) : haze);
    gr.addColorStop(1, shade(haze, -0.35));
    g.fillStyle = gr;
    g.fillRect(-span, hy, span * 2, 900);

    // cloud layer: above you when below the base, a floor when above the tops
    const layer = ac.alt < CLOUD_BASE ? 'above' : ac.alt > CLOUD_TOP ? 'below' : 'in';
    const cl = light > 0.3 ? `rgba(255,255,255,${0.55 + light * 0.35})` : 'rgba(120,130,150,.55)';
    for (const [h0, sz, off, a] of CLOUDS) {
      let dh = ((h0 - ac.hdg + 540) % 360) - 180;
      const x = dh * PX_DEG * 1.2 + ((drift * 0.6) % 50);
      if (Math.abs(x) > span) continue;
      const dist = layer === 'above' ? Math.max(0.15, (CLOUD_BASE - ac.alt) / CLOUD_BASE) : layer === 'below' ? Math.max(0.15, (ac.alt - CLOUD_TOP) / 20000) : 1;
      const y = layer === 'above' ? hy - 14 - (1 - dist) * 60 - off * 12 : layer === 'below' ? hy + 10 + (1 - dist) * 50 + off * 10 : hy + off * 30;
      puff(g, x, y, sz * (layer === 'in' ? 1.6 : 0.7 + (1 - dist) * 0.6), cl, a);
    }

    // on the ground: the gate or the runway
    if (ac.onGround) {
      const onRwy = s.sw['lt.rwyTurnoff'] === 'ON' || ac.ias > 15 || s.flight !== 'ground';
      if (onRwy) runway(g, hy, drift, light);
      else gate(g, hy, light);
    } else if (agl < 2500 && s.flight === 'airborne' && ac.vs < 0) {
      // final approach: a runway in the distance, straight ahead
      const f = 1 - agl / 2500;
      runwayFar(g, hy, f, light);
    }
    g.restore();

    // in cloud: white-out
    if (layer === 'in') { g.fillStyle = `rgba(200,206,214,${0.55 + 0.25 * light})`; g.fillRect(0, 0, W, H); }
    // night: dim everything a touch
    if (light < 0.3) { g.fillStyle = 'rgba(0,0,10,.25)'; g.fillRect(0, 0, W, H); }

    frame(g);
  };
}

function wrapX(x, span) { return ((x % (span * 2)) + span * 3) % (span * 2) - span; }

function puff(g, x, y, r, color, a) {
  g.globalAlpha = a;
  g.fillStyle = color;
  for (const [dx, dy, k] of [[0, 0, 1], [-0.6, 0.15, 0.7], [0.65, 0.1, 0.75], [0.25, -0.25, 0.65], [-0.3, -0.2, 0.55]]) {
    g.beginPath();
    g.ellipse(x + dx * r, y + dy * r * 0.5, r * k, r * k * 0.38, 0, 0, Math.PI * 2);
    g.fill();
  }
  g.globalAlpha = 1;
}

function runway(g, hy, drift, light) {
  g.fillStyle = light > 0.3 ? '#3a3d40' : '#16181b';
  g.beginPath();
  g.moveTo(-6, hy); g.lineTo(6, hy); g.lineTo(520, hy + 220); g.lineTo(-520, hy + 220);
  g.fill();
  // centreline dashes, moving towards you
  g.fillStyle = '#e8e8e0';
  for (let i = 0; i < 14; i++) {
    const z = ((i + (drift * 0.08) % 1) / 14);
    const y0 = hy + z * z * 220;
    const y1 = hy + Math.min(1, (z + 0.035)) ** 2 * 220;
    const w0 = 0.5 + z * 7;
    g.fillRect(-w0 / 2, y0, w0, Math.max(1, y1 - y0));
  }
  // edge lights
  g.fillStyle = light > 0.3 ? '#fff6d0' : '#fff2b0';
  for (let i = 1; i < 20; i++) {
    const z = i / 20;
    const y = hy + z * z * 220;
    const half = 6 + z * z * 514;
    const r = 0.6 + z * 2.4;
    g.fillRect(-half - r, y - r / 2, r, r);
    g.fillRect(half, y - r / 2, r, r);
  }
}

function runwayFar(g, hy, f, light) {
  const w = 4 + f * 60;
  const d = 6 + f * 40;
  g.fillStyle = light > 0.3 ? '#45484b' : '#202226';
  g.beginPath();
  g.moveTo(-w * 0.15, hy + 2); g.lineTo(w * 0.15, hy + 2); g.lineTo(w, hy + d); g.lineTo(-w, hy + d);
  g.fill();
  g.fillStyle = '#ffeaa0';
  for (let i = -3; i <= 3; i++) g.fillRect(i * w * 0.3 - 1, hy + d + 3, 2, 2);
}

function gate(g, hy, light) {
  // terminal building and a jet bridge on the left
  g.fillStyle = light > 0.3 ? '#8b9097' : '#2a2d33';
  g.fillRect(-640, hy - 46, 1280, 46);
  g.fillStyle = light > 0.3 ? '#5d7f9c' : '#e8c86a55';
  for (let x = -620; x < 640; x += 38) g.fillRect(x, hy - 36, 26, 14);
  g.fillStyle = light > 0.3 ? '#6b7078' : '#1d2025';
  g.fillRect(-640, hy, 1280, 900);
  g.fillStyle = '#d8b23a';
  g.beginPath();
  g.moveTo(-2, hy + 2); g.lineTo(2, hy + 2); g.lineTo(9, hy + 200); g.lineTo(-9, hy + 200);
  g.fill();
  g.fillStyle = light > 0.3 ? '#a3a7ad' : '#33363c';
  g.beginPath();
  g.moveTo(-420, hy - 30); g.lineTo(-180, hy - 18); g.lineTo(-180, hy + 6); g.lineTo(-420, hy + 2);
  g.fill();
}

function frame(g) {
  // window posts and the top of the glareshield
  g.fillStyle = '#20262c';
  for (const x of [W * 0.25, W * 0.5, W * 0.75]) {
    g.beginPath();
    g.moveTo(x - 9, 0); g.lineTo(x + 9, 0); g.lineTo(x + 5, H); g.lineTo(x - 5, H);
    g.fill();
  }
  g.fillStyle = '#2a3037';
  g.fillRect(0, 0, W, 6);
  g.fillRect(0, H - 4, W, 4);
}

function mix(a, b, t) {
  const pa = hex(a); const pb = hex(b);
  return `rgb(${pa.map((v, i) => Math.round(v + (pb[i] - v) * t)).join(',')})`;
}
function shade(a, t) {
  return `rgb(${hex(a).map((v) => Math.round(Math.max(0, Math.min(255, v * (1 + t))))).join(',')})`;
}
function hex(c) {
  const n = parseInt(c.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
