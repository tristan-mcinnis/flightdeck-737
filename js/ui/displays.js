// PFD, ND and engine display, drawn on canvas in a flat style.

import { acPowered, irsAligned, agl, targetSpeed, stallSpeed, ilsDeviation, activeIls, topOfDescentNm } from '../sim/aircraft.js';
import { flapManeuverSpeeds, grossWeight, legGeometry } from '../sim/fmc.js';
import { AIRPORTS } from '../sim/navdata.js';
import { angleDiff, norm360, tasFromIas, distance } from '../sim/geo.js';

const C = {
  green: '#3fe07a', mag: '#ff5df5', white: '#f2f2f2', cyan: '#4fe3ff', amber: '#ffb02e', red: '#ff4040',
  sky: '#2b6fb8', ground: '#7a4b24', dim: '#7c8790', bg: '#000',
};
const FONT = (px) => `${px}px "SF Mono", Menlo, monospace`;

function off(ctx, w, hgt, text) {
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, w, hgt);
  if (text) { ctx.fillStyle = '#222'; ctx.font = FONT(12); ctx.textAlign = 'center'; ctx.fillText(text, w / 2, hgt / 2); }
}

// ---------------------------------------------------------------- PFD

export function drawPfd(cv, s) {
  const ctx = cv.getContext('2d');
  const W = cv.width;
  const H = cv.height;
  if (!acPowered(s)) return off(ctx, W, H, '');
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, W, H);
  const ac = s.ac;
  const aligned = irsAligned(s);

  // ---- FMA
  const af = s.af;
  const cols = [10, 100, 190];
  ctx.strokeStyle = '#555';
  ctx.lineWidth = 1;
  for (const x of [95, 185, 275]) { ctx.beginPath(); ctx.moveTo(x, 4); ctx.lineTo(x, 36); ctx.stroke(); }
  ctx.font = FONT(12);
  ctx.textAlign = 'center';
  const fma = (x, eng, arm) => {
    if (eng) { ctx.fillStyle = C.green; ctx.fillText(eng, x + 40, 17); }
    if (arm) { ctx.fillStyle = C.white; ctx.font = FONT(10); ctx.fillText(arm, x + 40, 31); ctx.font = FONT(12); }
  };
  fma(cols[0], af.thr && af.thr !== '' ? af.thr : '', '');
  fma(cols[1], af.roll, [af.lnavArm && 'LNAV', af.locArm && 'VOR/LOC'].filter(Boolean).join(' '));
  fma(cols[2], af.pitch, [af.vnavArm && 'VNAV', af.gsArm && 'G/S', af.flareArm && 'FLARE'].filter(Boolean).join(' '));
  const ap = s.mcp.cmdA && s.mcp.cmdB ? 'CMD' : s.mcp.cmdA || s.mcp.cmdB ? 'CMD' : s.mcp.fdL || s.mcp.fdR ? 'FD' : '';
  ctx.fillStyle = C.green;
  ctx.font = FONT(14);
  ctx.fillText(ap, 318, 22);
  if (ap === 'CMD' && af.pitch === 'G/S' && !(s.mcp.cmdA && s.mcp.cmdB)) { ctx.font = FONT(9); ctx.fillStyle = C.amber; ctx.fillText('SINGLE CH', 318, 34); }

  if (!aligned) {
    ctx.fillStyle = C.amber;
    ctx.font = FONT(14);
    ctx.fillText('ATT', W / 2, 150);
    ctx.fillText('HDG', W / 2, 310);
    ctx.font = FONT(11);
    ctx.fillText('IRS NOT ALIGNED', W / 2, 175);
    tape(ctx, s, aligned);
    return;
  }

  // ---- attitude
  const cx = 180;
  const cy = 150;
  ctx.save();
  ctx.beginPath();
  ctx.rect(90, 48, 180, 200);
  ctx.clip();
  ctx.translate(cx, cy);
  ctx.rotate((-ac.bank * Math.PI) / 180);
  const ppd = 5; // px per degree pitch
  ctx.translate(0, ac.pitch * ppd);
  ctx.fillStyle = C.sky;
  ctx.fillRect(-300, -600, 600, 600);
  ctx.fillStyle = C.ground;
  ctx.fillRect(-300, 0, 600, 600);
  ctx.strokeStyle = C.white;
  ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(-300, 0); ctx.lineTo(300, 0); ctx.stroke();
  ctx.lineWidth = 1;
  ctx.font = FONT(9);
  ctx.fillStyle = C.white;
  for (let p = -30; p <= 30; p += 2.5) {
    if (p === 0) continue;
    const y = -p * ppd;
    const w = p % 10 === 0 ? 40 : p % 5 === 0 ? 22 : 10;
    ctx.beginPath(); ctx.moveTo(-w, y); ctx.lineTo(w, y); ctx.stroke();
    if (p % 10 === 0) { ctx.textAlign = 'right'; ctx.fillText(Math.abs(p), -w - 3, y + 3); }
  }
  ctx.restore();
  // aircraft symbol
  ctx.fillStyle = '#000';
  ctx.strokeStyle = C.white;
  ctx.lineWidth = 2;
  for (const sx of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(cx + sx * 20, cy); ctx.lineTo(cx + sx * 50, cy); ctx.lineTo(cx + sx * 50, cy + 7); ctx.lineTo(cx + sx * 26, cy + 7); ctx.closePath();
    ctx.fill(); ctx.stroke();
  }
  ctx.fillRect(cx - 3, cy - 3, 6, 6);
  ctx.strokeRect(cx - 3, cy - 3, 6, 6);
  // bank pointer
  ctx.save();
  ctx.translate(cx, cy);
  ctx.strokeStyle = C.white;
  ctx.beginPath(); ctx.arc(0, 0, 90, (-150 * Math.PI) / 180, (-30 * Math.PI) / 180); ctx.stroke();
  for (const b of [-30, -20, -10, 10, 20, 30]) {
    const a = ((b - 90) * Math.PI) / 180;
    ctx.beginPath(); ctx.moveTo(Math.cos(a) * 90, Math.sin(a) * 90); ctx.lineTo(Math.cos(a) * 98, Math.sin(a) * 98); ctx.stroke();
  }
  ctx.rotate((-ac.bank * Math.PI) / 180);
  ctx.fillStyle = C.white;
  ctx.beginPath(); ctx.moveTo(0, -88); ctx.lineTo(-6, -78); ctx.lineTo(6, -78); ctx.fill();
  ctx.restore();

  // flight director bars (magenta)
  if ((s.mcp.fdL || s.mcp.fdR) && (af.pitch || af.roll)) {
    ctx.strokeStyle = C.mag;
    ctx.lineWidth = 3;
    // The simulated pilot follows the bars, so they sit near the centre.
    const rollCmd = 0;
    const pitchCmd = 0;
    ctx.beginPath(); ctx.moveTo(cx + rollCmd, cy - 50); ctx.lineTo(cx + rollCmd, cy + 50); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(cx - 50, cy + pitchCmd); ctx.lineTo(cx + 50, cy + pitchCmd); ctx.stroke();
  }

  // ILS deviation
  const dev = ilsDeviation(s);
  if (dev && dev.inFront && dev.distThr < 30) {
    ctx.fillStyle = C.white;
    ctx.strokeStyle = C.white;
    ctx.lineWidth = 1;
    for (let d = -2; d <= 2; d++) {
      if (!d) continue;
      ctx.beginPath(); ctx.arc(cx + d * 30, 238, 3, 0, 7); ctx.stroke();
      ctx.beginPath(); ctx.arc(258, cy + d * 30, 3, 0, 7); ctx.stroke();
    }
    ctx.fillStyle = C.mag;
    diamond(ctx, cx + -dev.locDots * 30, 238);
    diamond(ctx, 258, cy - dev.gsDots * 30 * -1);
    ctx.font = FONT(10);
    ctx.textAlign = 'left';
    ctx.fillStyle = C.white;
    ctx.fillText(`${dev.ils.ident}/${String(dev.ils.crs).padStart(3, '0')}°`, 94, 60);
    ctx.fillText(`DME ${dev.distThr.toFixed(1)}`, 94, 72);
  }

  // radio altitude
  const ra = agl(s);
  if (!ac.onGround && ra < 2500) {
    ctx.fillStyle = C.white;
    ctx.font = FONT(13);
    ctx.textAlign = 'center';
    ctx.fillText(`${Math.max(0, Math.round(ra / 10) * 10)}`, cx, 268);
  }

  tape(ctx, s, aligned);
  heading(ctx, s);
}

function diamond(ctx, x, y) {
  ctx.beginPath(); ctx.moveTo(x, y - 6); ctx.lineTo(x + 5, y); ctx.lineTo(x, y + 6); ctx.lineTo(x - 5, y); ctx.closePath(); ctx.fill();
}

function tape(ctx, s, aligned) {
  const ac = s.ac;
  const cy = 150;
  // ---- speed tape
  ctx.save();
  ctx.fillStyle = '#3a3f45';
  ctx.fillRect(10, 48, 62, 200);
  ctx.beginPath(); ctx.rect(10, 48, 62, 200); ctx.clip();
  const kpx = 3.2;
  const spd = Math.max(30, ac.ias);
  ctx.strokeStyle = C.white;
  ctx.fillStyle = C.white;
  ctx.font = FONT(11);
  ctx.textAlign = 'right';
  for (let v = Math.floor((spd - 40) / 10) * 10; v <= spd + 40; v += 10) {
    if (v < 30) continue;
    const y = cy - (v - spd) * kpx;
    ctx.beginPath(); ctx.moveTo(62, y); ctx.lineTo(72, y); ctx.stroke();
    if (v % 20 === 0) ctx.fillText(v, 58, y + 4);
  }
  // stall band
  const vs = stallSpeed(s);
  if (!ac.onGround) {
    const y = cy - (vs - spd) * kpx;
    ctx.fillStyle = C.red;
    for (let k = 0; k < 20; k++) ctx.fillRect(66, y + k * 10, 6, 5);
    // max (flap placard)
    const pl = { 0: 340, 1: 250, 2: 250, 5: 250, 10: 210, 15: 200, 25: 190, 30: 175, 40: 162 }[s.flapLever];
    const y2 = cy - (pl - spd) * kpx;
    for (let k = 0; k < 20; k++) ctx.fillRect(66, y2 - k * 10 - 5, 6, 5);
  }
  // flap manoeuvre bugs
  const man = flapManeuverSpeeds((grossWeight(s.fmc) ?? 62) - 2);
  ctx.fillStyle = C.green;
  ctx.font = FONT(9);
  ctx.textAlign = 'left';
  const bugs = ac.onGround ? [] : [[0, 'UP'], [1, '1'], [5, '5'], [15, '15']];
  for (const [f, lab] of bugs) {
    if (f >= s.flapLever && !(f === 0 && s.flapLever === 0)) continue;
    const y = cy - (man[f] - spd) * kpx;
    ctx.fillRect(56, y - 1, 8, 2);
    ctx.fillText(lab, 40, y + 3);
  }
  // V speeds on the ground
  if (ac.onGround && s.fmc.takeoff.sel.v1) {
    for (const [k, lab] of [['v1', 'V1'], ['vr', 'VR']]) {
      const y = cy - (s.fmc.takeoff[k] - spd) * kpx;
      ctx.fillStyle = C.green;
      ctx.fillText(lab, 40, y + 3);
      ctx.fillRect(56, y - 1, 8, 2);
    }
  }
  if (s.fmc.approach.vref && s.flapLever >= 15) {
    const y = cy - (s.fmc.approach.vref - spd) * kpx;
    ctx.fillStyle = C.green; ctx.fillText('REF', 36, y + 3); ctx.fillRect(56, y - 1, 8, 2);
  }
  // speed bug
  const tgt = targetSpeed(s);
  const yb = Math.max(52, Math.min(244, cy - (tgt - spd) * kpx));
  ctx.strokeStyle = C.mag;
  ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(72, yb - 6); ctx.lineTo(66, yb - 6); ctx.lineTo(66, yb + 6); ctx.lineTo(72, yb + 6); ctx.stroke();
  ctx.restore();
  // readout
  ctx.fillStyle = '#000';
  ctx.strokeStyle = C.white;
  ctx.lineWidth = 1;
  ctx.fillRect(14, cy - 12, 48, 24);
  ctx.strokeRect(14, cy - 12, 48, 24);
  ctx.fillStyle = C.white;
  ctx.font = FONT(15);
  ctx.textAlign = 'right';
  ctx.fillText(ac.ias < 30 ? '---' : Math.round(ac.ias), 58, cy + 6);
  ctx.fillStyle = C.mag;
  ctx.font = FONT(12);
  ctx.textAlign = 'left';
  ctx.fillText(String(Math.round(tgt)), 18, 42);

  // ---- altitude tape
  ctx.save();
  ctx.fillStyle = '#3a3f45';
  ctx.fillRect(280, 48, 62, 200);
  ctx.beginPath(); ctx.rect(280, 48, 62, 200); ctx.clip();
  const fpx = 0.18;
  ctx.strokeStyle = C.white;
  ctx.fillStyle = C.white;
  ctx.font = FONT(10);
  ctx.textAlign = 'left';
  for (let a = Math.floor((ac.alt - 600) / 100) * 100; a <= ac.alt + 600; a += 100) {
    const y = cy - (a - ac.alt) * fpx;
    ctx.beginPath(); ctx.moveTo(280, y); ctx.lineTo(288, y); ctx.stroke();
    if (a % 200 === 0) ctx.fillText(a, 291, y + 4);
  }
  // MCP altitude bug
  const ya = Math.max(52, Math.min(244, cy - (s.mcp.alt - ac.alt) * fpx));
  ctx.strokeStyle = C.mag;
  ctx.lineWidth = 2;
  ctx.strokeRect(280, ya - 7, 10, 14);
  ctx.restore();
  ctx.fillStyle = '#000';
  ctx.strokeStyle = C.white;
  ctx.lineWidth = 1;
  ctx.fillRect(284, cy - 12, 58, 24);
  ctx.strokeRect(284, cy - 12, 58, 24);
  ctx.fillStyle = C.white;
  ctx.font = FONT(14);
  ctx.textAlign = 'right';
  ctx.fillText(Math.round(ac.alt), 340, cy + 5);
  ctx.fillStyle = C.mag;
  ctx.font = FONT(12);
  ctx.fillText(String(s.mcp.alt), 340, 42);
  // vertical speed
  ctx.fillStyle = C.white;
  ctx.font = FONT(10);
  ctx.textAlign = 'right';
  if (Math.abs(ac.vs) > 50) ctx.fillText(`${ac.vs > 0 ? '+' : ''}${Math.round(ac.vs / 50) * 50}`, 352, ac.vs > 0 ? 62 : 244);
}

function heading(ctx, s) {
  const ac = s.ac;
  const cx = 180;
  const cy = 360;
  const r = 85;
  ctx.save();
  ctx.beginPath(); ctx.rect(80, 268, 200, 62); ctx.clip();
  ctx.fillStyle = '#3a3f45';
  ctx.beginPath(); ctx.arc(cx, cy, r, 0, 7); ctx.fill();
  ctx.strokeStyle = C.white;
  ctx.fillStyle = C.white;
  ctx.font = FONT(10);
  ctx.textAlign = 'center';
  for (let d = 0; d < 360; d += 5) {
    const a = ((d - ac.hdg - 90) * Math.PI) / 180;
    const len = d % 10 === 0 ? 8 : 4;
    ctx.beginPath(); ctx.moveTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r); ctx.lineTo(cx + Math.cos(a) * (r - len), cy + Math.sin(a) * (r - len)); ctx.stroke();
    if (d % 30 === 0) ctx.fillText(String(d / 10), cx + Math.cos(a) * (r - 18), cy + Math.sin(a) * (r - 18) + 4);
  }
  const ab = ((s.mcp.hdg - ac.hdg - 90) * Math.PI) / 180;
  ctx.strokeStyle = C.mag;
  ctx.lineWidth = 3;
  ctx.beginPath(); ctx.moveTo(cx + Math.cos(ab) * r, cy + Math.sin(ab) * r); ctx.lineTo(cx + Math.cos(ab) * (r + 6), cy + Math.sin(ab) * (r + 6)); ctx.stroke();
  ctx.restore();
  ctx.fillStyle = C.white;
  ctx.font = FONT(13);
  ctx.textAlign = 'center';
  ctx.fillText(String(Math.round(norm360(ac.hdg)) % 360).padStart(3, '0'), cx, 287);
  ctx.fillStyle = C.mag;
  ctx.font = FONT(11);
  ctx.textAlign = 'left';
  ctx.fillText(`${String(s.mcp.hdg).padStart(3, '0')} H`, 92, 322);
}

// ---------------------------------------------------------------- ND

export function drawNd(cv, s, ui) {
  const ctx = cv.getContext('2d');
  const W = cv.width;
  const H = cv.height;
  if (!acPowered(s)) return off(ctx, W, H, '');
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, W, H);
  const ac = s.ac;
  if (!irsAligned(s)) {
    ctx.fillStyle = C.amber;
    ctx.font = FONT(14);
    ctx.textAlign = 'center';
    ctx.fillText('MAP', W / 2, H / 2);
    ctx.font = FONT(11);
    ctx.fillText('IRS ALIGNING', W / 2, H / 2 + 18);
    return;
  }
  const range = ui.ndRange;
  const cx = W / 2;
  const cy = H - 40;
  const R = 240;
  const scale = R / range;
  const toScr = (p) => {
    const dx = p.x - ac.x;
    const dy = p.y - ac.y;
    const a = (-ac.hdg * Math.PI) / 180;
    const rx = dx * Math.cos(a) - dy * Math.sin(a);
    const ry = dx * Math.sin(a) + dy * Math.cos(a);
    return { x: cx + rx * scale, y: cy - ry * scale };
  };

  // compass arc
  ctx.strokeStyle = C.white;
  ctx.lineWidth = 1;
  ctx.beginPath(); ctx.arc(cx, cy, R, (-140 * Math.PI) / 180, (-40 * Math.PI) / 180); ctx.stroke();
  ctx.setLineDash([2, 4]);
  ctx.beginPath(); ctx.arc(cx, cy, R / 2, (-140 * Math.PI) / 180, (-40 * Math.PI) / 180); ctx.stroke();
  ctx.setLineDash([]);
  ctx.fillStyle = C.white;
  ctx.font = FONT(10);
  ctx.textAlign = 'center';
  for (let d = 0; d < 360; d += 5) {
    const rel = angleDiff(ac.hdg, d);
    if (Math.abs(rel) > 50) continue;
    const a = ((rel - 90) * Math.PI) / 180;
    const len = d % 10 === 0 ? 8 : 4;
    ctx.beginPath(); ctx.moveTo(cx + Math.cos(a) * R, cy + Math.sin(a) * R); ctx.lineTo(cx + Math.cos(a) * (R - len), cy + Math.sin(a) * (R - len)); ctx.stroke();
    if (d % 30 === 0) ctx.fillText(String(d / 10), cx + Math.cos(a) * (R - 18), cy + Math.sin(a) * (R - 18) + 4);
  }
  ctx.fillText(`${range / 2}`, cx - R / 2 * 0.7 - 10, cy - R / 2 * 0.7);
  // heading bug
  const hb = angleDiff(ac.hdg, s.mcp.hdg);
  if (Math.abs(hb) < 55) {
    const a = ((hb - 90) * Math.PI) / 180;
    ctx.strokeStyle = C.mag; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(cx + Math.cos(a) * R, cy + Math.sin(a) * R); ctx.lineTo(cx + Math.cos(a) * (R + 8), cy + Math.sin(a) * (R + 8)); ctx.stroke();
    if (s.af.roll === 'HDG SEL') {
      ctx.setLineDash([4, 4]); ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx + Math.cos(a) * R, cy + Math.sin(a) * R); ctx.stroke(); ctx.setLineDash([]);
    }
  }

  ctx.save();
  ctx.beginPath(); ctx.rect(0, 22, W, H - 22); ctx.clip();
  // airports
  for (const apt of Object.values(AIRPORTS)) {
    const p = toScr(apt.pos);
    ctx.strokeStyle = C.cyan;
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.arc(p.x, p.y, 6, 0, 7); ctx.stroke();
    ctx.fillStyle = C.cyan; ctx.font = FONT(10); ctx.textAlign = 'left';
    ctx.fillText(apt.id, p.x + 9, p.y + 4);
    for (const r of Object.values(apt.runways)) {
      const a = toScr(r.thr);
      const b = toScr({ x: r.thr.x + Math.sin((r.hdg * Math.PI) / 180) * 1.64, y: r.thr.y + Math.cos((r.hdg * Math.PI) / 180) * 1.64 });
      ctx.strokeStyle = C.white; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
    }
  }
  // route(s)
  const drawPlan = (plan, active, dashed) => {
    if (!plan) return;
    const legs = plan.legs;
    for (let i = 1; i < legs.length; i++) {
      const g = legGeometry(legs, i);
      if (g.crs == null) continue;
      const a = toScr(legs[i - 1]);
      const b = toScr(legs[i]);
      ctx.strokeStyle = dashed ? C.white : legs[i].missed ? C.cyan : C.mag;
      ctx.lineWidth = active && i === s.fmc.activeLeg ? 2.5 : 1.5;
      ctx.setLineDash(dashed ? [6, 5] : legs[i].missed ? [3, 4] : []);
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
    }
    ctx.setLineDash([]);
    for (let i = 0; i < legs.length; i++) {
      const l = legs[i];
      if (l.disco || l.ppos) continue;
      const p = toScr(l);
      const isTo = active && i === s.fmc.activeLeg;
      ctx.strokeStyle = isTo ? C.mag : C.white;
      ctx.fillStyle = isTo ? C.mag : C.white;
      ctx.lineWidth = 1.5;
      star(ctx, p.x, p.y);
      ctx.font = FONT(10); ctx.textAlign = 'left';
      ctx.fillText(l.ident, p.x + 8, p.y - 4);
      if (l.alt && range <= 40) { ctx.fillStyle = C.dim; ctx.font = FONT(8); ctx.fillText(l.alt.ft >= 18000 ? `FL${l.alt.ft / 100}` : String(l.alt.ft), p.x + 8, p.y + 7); }
    }
  };
  if (s.fmc.active) drawPlan(s.fmc.active, true, false);
  if (s.fmc.mod) drawPlan(s.fmc.mod, false, true);
  // ILS localizer course
  const ils = activeIls(s);
  if (ils) {
    const a = toScr(ils.thr);
    const far = { x: ils.thr.x - Math.sin((ils.crs * Math.PI) / 180) * 15, y: ils.thr.y - Math.cos((ils.crs * Math.PI) / 180) * 15 };
    const b = toScr(far);
    ctx.strokeStyle = C.mag; ctx.lineWidth = 1; ctx.setLineDash([8, 4]);
    ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke(); ctx.setLineDash([]);
  }
  ctx.restore();

  // aircraft symbol
  ctx.strokeStyle = C.white; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(cx, cy - 14); ctx.lineTo(cx - 8, cy + 6); ctx.lineTo(cx + 8, cy + 6); ctx.closePath(); ctx.stroke();
  // track line
  ctx.setLineDash([3, 5]); ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(cx, cy - 16); ctx.lineTo(cx, cy - R); ctx.stroke(); ctx.setLineDash([]);

  // header
  const tas = tasFromIas(ac.ias, ac.alt);
  ctx.fillStyle = C.white; ctx.font = FONT(11); ctx.textAlign = 'left';
  ctx.fillText(`GS ${Math.round(ac.onGround ? ac.ias : tas)}  TAS ${Math.round(tas)}`, 8, 16);
  const to = s.fmc.active?.legs[s.fmc.activeLeg];
  if (to && !to.disco) {
    ctx.textAlign = 'right';
    ctx.fillStyle = C.mag;
    ctx.fillText(to.ident, W - 8, 16);
    ctx.fillStyle = C.white;
    ctx.fillText(`${distance(ac, to).toFixed(1)} NM`, W - 8, 30);
  }
  ctx.textAlign = 'center';
  ctx.fillText(`${String(Math.round(ac.hdg) % 360).padStart(3, '0')} MAG`, cx, 16);
  const td = topOfDescentNm(s);
  if (td != null && td > 0 && td < range && !ac.onGround && s.fmc.perf.crzAlt && ac.alt > s.fmc.perf.crzAlt - 500) {
    ctx.fillStyle = C.green; ctx.font = FONT(10); ctx.textAlign = 'left';
    ctx.fillText(`T/D ${Math.round(td)}NM`, 8, H - 8);
  }
  ctx.fillStyle = C.dim; ctx.font = FONT(9); ctx.textAlign = 'right';
  ctx.fillText(`RANGE ${range} (click)`, W - 6, H - 8);
}

function star(ctx, x, y) {
  ctx.beginPath();
  for (let i = 0; i < 8; i++) {
    const r = i % 2 ? 2 : 6;
    const a = (i * Math.PI) / 4;
    ctx.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r);
  }
  ctx.closePath();
  ctx.stroke();
}

// ---------------------------------------------------------------- engine display

export function drawEicas(cv, s) {
  const ctx = cv.getContext('2d');
  const W = cv.width;
  const H = cv.height;
  if (!acPowered(s)) return off(ctx, W, H, '');
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, W, H);
  const dial = (x, y, val, max, label, redline, text) => {
    const a0 = Math.PI * 0.75;
    const a1 = Math.PI * 2.25 - Math.PI * 0.5;
    ctx.strokeStyle = '#ddd'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(x, y, 26, a0, a1); ctx.stroke();
    const a = a0 + (a1 - a0) * Math.max(0, Math.min(1, val / max));
    ctx.fillStyle = '#555';
    ctx.beginPath(); ctx.moveTo(x, y); ctx.arc(x, y, 25, a0, a); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = C.white; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + Math.cos(a) * 26, y + Math.sin(a) * 26); ctx.stroke();
    if (redline) {
      const ar = a0 + (a1 - a0) * (redline / max);
      ctx.strokeStyle = C.red; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(x + Math.cos(ar) * 22, y + Math.sin(ar) * 22); ctx.lineTo(x + Math.cos(ar) * 30, y + Math.sin(ar) * 30); ctx.stroke();
    }
    ctx.fillStyle = C.white; ctx.font = FONT(12); ctx.textAlign = 'center';
    ctx.strokeStyle = '#ddd'; ctx.lineWidth = 1; ctx.strokeRect(x + 6, y - 2, 44, 16);
    ctx.textAlign = 'right';
    ctx.fillText(text, x + 47, y + 10);
    ctx.textAlign = 'center';
    if (label) { ctx.fillStyle = C.cyan; ctx.font = FONT(10); ctx.fillText(label, x - 65, y + 34); }
  };
  const [e1, e2] = s.eng;
  dial(45, 60, e1.n1, 110, '', 104, e1.n1.toFixed(1));
  dial(165, 60, e2.n1, 110, 'N1', 104, e2.n1.toFixed(1));
  dial(45, 140, e1.egt, 1000, '', 950, Math.round(e1.egt));
  dial(165, 140, e2.egt, 1000, 'EGT', 950, Math.round(e2.egt));
  ctx.font = FONT(12);
  ctx.textAlign = 'center';
  ctx.fillStyle = C.white;
  ctx.fillText(e1.n2.toFixed(1), 70, 200); ctx.fillText(e2.n2.toFixed(1), 200, 200);
  ctx.fillText(e1.ff.toFixed(2), 70, 222); ctx.fillText(e2.ff.toFixed(2), 200, 222);
  ctx.fillStyle = C.cyan; ctx.font = FONT(10);
  ctx.fillText('N2', 135, 200); ctx.fillText('FF', 135, 222);
  ctx.fillStyle = C.amber; ctx.font = FONT(9);
  if (e1.valve) ctx.fillText('START VALVE', 70, 176);
  if (e2.valve) ctx.fillText('START VALVE', 200, 176);
  // fuel
  ctx.fillStyle = C.white; ctx.font = FONT(11);
  ctx.fillText(`FUEL ${s.fuel.left.toFixed(1)}  ${s.fuel.ctr.toFixed(1)}  ${s.fuel.right.toFixed(1)}`, 135, 248);
  // flaps and gear
  ctx.textAlign = 'left';
  ctx.fillStyle = C.cyan; ctx.font = FONT(10);
  ctx.fillText('FLAPS', 230, 70);
  ctx.strokeStyle = '#ddd'; ctx.lineWidth = 1;
  ctx.strokeRect(240, 78, 14, 100);
  ctx.fillStyle = C.white;
  ctx.fillRect(240, 78, 14, (s.flapPos / 40) * 100);
  ctx.fillStyle = C.green;
  ctx.fillRect(236, 78 + (s.flapLever / 40) * 100 - 1, 22, 2);
  ctx.fillStyle = C.white;
  ctx.fillText(String(Math.round(s.flapPos)), 262, 82 + (s.flapPos / 40) * 100);
  const g = s.gearPos >= 0.99 ? ['DOWN', C.green] : s.gearPos <= 0.01 ? ['UP', '#666'] : ['TRANSIT', C.amber];
  ctx.fillStyle = g[1]; ctx.font = FONT(11);
  ctx.fillText(`GEAR ${g[0]}`, 214, 205);
  // alerts
  ctx.font = FONT(11);
  let y = 272;
  for (const a of s.alerts) {
    ctx.fillStyle = ['STALL', 'TAKEOFF CONFIG', 'OVERSPEED', 'GEAR', 'A/P DISENGAGE'].includes(a) ? C.red : C.amber;
    ctx.textAlign = 'left';
    ctx.fillText(a, 12, y);
    y += 14;
    if (y > H - 4) break;
  }
}
