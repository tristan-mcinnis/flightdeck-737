// The view out of the windshield: one of four photo backdrops (gate,
// runway, cruise, approach) picked from the aircraft state, with a
// crossfade between them. The picture moves with pitch, bank and heading,
// and is tinted for your local time of day. It is a cue, not a flight
// simulator: no terrain, no physics. The canvas sits behind the windshield
// frame; the frame's pillars cover parts of it.
//
// Every backdrop is 3:1 with the horizon level at 55% from the top, so
// they line up when one fades into the next. See README "Windshield images".

const W = 1200; // logical size; the canvas has more pixels on sharp screens
const H = 280;
const PX_DEG = 9; // pixels per degree of pitch
const IH = 560; // backdrop height on the canvas (logical px)
const IW = IH * 3; // backdrop width; the image and its mirror make one seamless 360 deg strip
const PX_HDG = (IW * 2) / 360; // pixels per degree of heading
const HORIZON = 0.55; // horizon height in every backdrop, from the top
const FADE_MS = 1200;
const CLOUD_BASE = 6500; // ft, one broken layer
const CLOUD_TOP = 8500;
const NAMES = ['gate', 'runway', 'cruise', 'approach'];

// Stars for the night sky: [x (0..1 of the strip), height above the horizon]
const STARS = Array.from({ length: 60 }, (_, i) => {
  const r = (k) => { const x = Math.sin(i * 12.9898 + k * 78.233) * 43758.5453; return x - Math.floor(x); };
  return [r(1), 30 + r(2) * 260];
});

// Time of day: a multiply tint over the picture (null in daylight) and how light it is.
function daylight(hour) {
  if (hour < 5 || hour >= 21) return { tint: '#1a2038', light: 0 };
  if (hour < 7) return { tint: '#b08a90', light: 0.45 };
  if (hour < 17) return { tint: null, light: 1 };
  if (hour < 19) return { tint: '#ffd6b0', light: 0.8 };
  return { tint: '#6a5878', light: 0.25 };
}

// Which backdrop fits the state. Exported for tests.
export function pickBackdrop(s, prev = null) {
  const ac = s.ac;
  if (ac.onGround) {
    // the gate is at the origin; presets put you on a runway threshold
    const atGate = ac.x === 0 && ac.y === 0 && ac.ias <= 15 && s.flight === 'ground';
    return atGate ? 'gate' : 'runway';
  }
  if (ac.alt > CLOUD_TOP) return 'cruise';
  if (ac.alt < CLOUD_BASE) return 'approach'; // below the layer you see the ground
  return prev && prev !== 'gate' && prev !== 'runway' ? prev : 'approach'; // in cloud: keep what you had
}

function loadImages() {
  const out = {};
  if (typeof Image === 'undefined') return out;
  for (const n of NAMES) {
    const img = new Image();
    img.decoding = 'async';
    img.src = new URL(`../../assets/exterior/${n}.webp`, import.meta.url).href;
    out[n] = { img, top: '#7fb0e0', bottom: '#6b6f68' };
    img.onload = () => {
      // edge colours, to fill above and below the picture when you pitch a long way
      try {
        const c = document.createElement('canvas');
        c.width = 16; c.height = 16;
        const cg = c.getContext('2d');
        cg.drawImage(img, 0, 0, 16, 16);
        const d = cg.getImageData(0, 0, 16, 16).data;
        const avg = (row) => {
          const s = [0, 0, 0];
          for (let x = 0; x < 16; x++) for (let i = 0; i < 3; i++) s[i] += d[(row * 16 + x) * 4 + i];
          return `rgb(${s.map((v) => Math.round(v / 16)).join(',')})`;
        };
        out[n].top = avg(0);
        out[n].bottom = avg(15);
      } catch { /* keep the defaults */ }
    };
  }
  return out;
}

export function buildWindow(canvas) {
  const k = Math.min(2, typeof devicePixelRatio === 'number' ? Math.max(1, devicePixelRatio) : 1);
  canvas.width = W * k;
  canvas.height = H * k;
  const g = canvas.getContext('2d');
  const imgs = loadImages();
  let drift = 0;
  let lastT = null;
  // the backdrop on show, the one fading out, and the heading each was picked at
  let cur = null;
  let old = null;
  let fadeStart = 0;

  return function update(s) {
    if (!canvas.isConnected || canvas.offsetParent === null) return;
    const ac = s.ac;
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const hour = new Date().getHours() + new Date().getMinutes() / 60;
    const { tint, light } = daylight(hour);
    if (lastT != null) drift += (s.t - lastT) * (ac.ias / 60);
    lastT = s.t;

    const want = pickBackdrop(s, cur?.name);
    if (!cur || want !== cur.name) {
      // the new picture starts centred on the current heading: the runway or gate is ahead
      old = cur;
      cur = { name: want, ref: ac.hdg };
      fadeStart = old ? now : -Infinity;
    }
    const f = Math.min(1, (now - fadeStart) / FADE_MS);
    if (f >= 1) old = null;

    g.setTransform(k, 0, 0, k, 0, 0);
    g.save();
    g.fillStyle = '#7fb0e0';
    g.fillRect(0, 0, W, H);
    // rotate the world about the view centre: bank right tilts the horizon left side up
    g.translate(W / 2, H * HORIZON);
    g.rotate((-ac.bank * Math.PI) / 180);
    const hy = ac.pitch * PX_DEG;

    if (old) draw(g, imgs[old.name], hy, pan(ac.hdg, old.ref), 1);
    draw(g, imgs[cur.name], hy, pan(ac.hdg, cur.ref), old ? f : 1);

    // moving centreline dashes while you roll down the runway
    if (cur.name === 'runway' && ac.onGround && ac.ias > 3) dashes(g, hy, pan(ac.hdg, cur.ref), drift, old ? f : 1);
    // the time of day
    if (tint) {
      g.globalCompositeOperation = 'multiply';
      g.fillStyle = tint;
      g.fillRect(-W, -H * 2, W * 2, H * 4);
      g.globalCompositeOperation = 'source-over';
    }
    if (light < 0.3) {
      // stars above the horizon, and runway edge lights in the dark
      g.fillStyle = '#ffffffaa';
      for (const [sx, sh] of STARS) {
        const x = wrap(sx * IW * 2 + pan(ac.hdg, 0), IW * 2) - IW;
        g.fillRect(x, hy - sh, 1.6, 1.6);
      }
      if (cur.name === 'runway') edgeLights(g, hy, pan(ac.hdg, cur.ref));
    }
    g.restore();

    // in cloud: white-out
    if (!ac.onGround && ac.alt >= CLOUD_BASE && ac.alt <= CLOUD_TOP) {
      const mid = 1 - Math.abs(ac.alt - (CLOUD_BASE + CLOUD_TOP) / 2) / ((CLOUD_TOP - CLOUD_BASE) / 2);
      g.fillStyle = `rgba(200,206,214,${(0.6 + 0.35 * Math.min(1, mid * 2)) * (0.4 + 0.6 * light)})`;
      g.fillRect(0, 0, W, H);
    }
  };
}

// horizontal offset of the picture for a heading, relative to the heading it was picked at
function pan(hdg, ref) {
  return -(((hdg - ref + 540) % 360) - 180) * PX_HDG;
}

function wrap(x, p) { return ((x % p) + p) % p; }

// One backdrop, tiled image / mirror / image ... so the edges always meet.
function draw(g, b, hy, dx, alpha) {
  if (!b) return;
  const top = hy - IH * HORIZON;
  g.globalAlpha = alpha;
  // fill past the picture's top and bottom edges with its own edge colours
  g.fillStyle = b.top;
  g.fillRect(-W, top - H * 3, W * 2, H * 3 + 2);
  g.fillStyle = b.bottom;
  g.fillRect(-W, top + IH - 2, W * 2, H * 3);
  if (b.img.complete && b.img.naturalWidth) {
    // tile 0 is centred on dx; even tiles are the image, odd tiles its mirror
    const first = Math.floor((-W - (dx - IW / 2)) / IW);
    for (let i = first; dx - IW / 2 + i * IW < W; i++) {
      const x = dx - IW / 2 + i * IW;
      if (i % 2 === 0) g.drawImage(b.img, x, top, IW, IH);
      else {
        g.save();
        g.translate(x + IW, top);
        g.scale(-1, 1);
        g.drawImage(b.img, 0, 0, IW, IH);
        g.restore();
      }
    }
  }
  g.globalAlpha = 1;
}

// The runway picture's centreline runs from the vanishing point straight down.
function dashes(g, hy, dx, drift, alpha) {
  if (Math.abs(dx) > W) return;
  const depth = IH * (1 - HORIZON);
  g.globalAlpha = alpha * 0.9;
  g.fillStyle = '#e8e8e0';
  for (let i = 0; i < 14; i++) {
    const z = (i + ((drift * 0.08) % 1)) / 14;
    const y0 = hy + z * z * depth;
    const y1 = hy + Math.min(1, z + 0.03) ** 2 * depth;
    const w0 = 0.5 + z * 16;
    g.fillRect(dx - w0 / 2, y0, w0, Math.max(1, y1 - y0));
  }
  g.globalAlpha = 1;
}

function edgeLights(g, hy, dx) {
  const depth = IH * (1 - HORIZON);
  g.fillStyle = '#fff2b0';
  for (let i = 1; i < 20; i++) {
    const z = i / 20;
    const y = hy + z * z * depth;
    const half = 3 + z * z * IW * 0.42;
    const r = 0.6 + z * 2.6;
    g.fillRect(dx - half - r, y - r / 2, r, r);
    g.fillRect(dx + half, y - r / 2, r, r);
  }
}
