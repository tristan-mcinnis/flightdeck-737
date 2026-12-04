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

// Draw at the screen's real pixel density (Retina, CSS zoom) so the
// displays stay sharp. Drawing code works in the canvas's logical size.
function prep(cv) {
  if (!cv.lw) { cv.lw = cv.width; cv.lh = cv.height; }
  const r = cv.getBoundingClientRect();
  const dpr = typeof devicePixelRatio === 'number' ? devicePixelRatio : 1;
  const k = Math.round(Math.min(3, Math.max(1, ((r.width || cv.lw) / cv.lw) * dpr)) * 4) / 4;
  if (cv.k !== k) { cv.k = k; cv.width = Math.round(cv.lw * k); cv.height = Math.round(cv.lh * k); }
  const ctx = cv.getContext('2d');
  ctx.setTransform(k, 0, 0, k, 0, 0);
  return { ctx, W: cv.lw, H: cv.lh };
}

function off(ctx, w, hgt, text) {
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, w, hgt);
  if (text) { ctx.fillStyle = '#222'; ctx.font = FONT(12); ctx.textAlign = 'center'; ctx.fillText(text, w / 2, hgt / 2); }
}

// ---------------------------------------------------------------- PFD

export function drawPfd(cv, s) {
  const { ctx, W, H } = prep(cv);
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
  if (ctx.roundRect) ctx.roundRect(90, 48, 180, 200, 18); else ctx.rect(90, 48, 180, 200);
  ctx.clip();
  ctx.translate(cx, cy);
  ctx.rotate((-ac.bank * Math.PI) / 180);
  const ppd = 5; // px per degree pitch
  ctx.translate(0, ac.pitch * ppd);
  const skyG = ctx.createLinearGradient(0, -160, 0, 0);
  skyG.addColorStop(0, '#1f63ad'); skyG.addColorStop(1, '#3d8ad6');
  ctx.fillStyle = skyG;
  ctx.fillRect(-300, -600, 600, 600);
  const grG = ctx.createLinearGradient(0, 0, 0, 160);
  grG.addColorStop(0, '#8d5a2b'); grG.addColorStop(1, '#5f3a1a');
  ctx.fillStyle = grG;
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
  ctx.beginPath(); ctx.moveTo(0, -88); ctx.lineTo(-7, -77); ctx.lineTo(7, -77); ctx.fill();
  // slip-skid brick under the pointer
  ctx.fillRect(-7, -75, 14, 4);
  ctx.restore();
  // fixed sky pointer at the top of the bank scale
  ctx.fillStyle = C.white;
  ctx.beginPath(); ctx.moveTo(cx, cy - 92); ctx.lineTo(cx - 6, cy - 102); ctx.lineTo(cx + 6, cy - 102); ctx.fill();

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
  const { ctx, W, H } = prep(cv);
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
  const { ctx, W, H } = prep(cv);
  if (!acPowered(s)) return off(ctx, W, H, '');
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, W, H);
  const [e1, e2] = s.eng;

  // TAT and thrust mode line
  ctx.textAlign = 'left';
  ctx.font = FONT(10); ctx.fillStyle = C.cyan; ctx.fillText('TAT', 8, 15);
  const tat = Math.round(15 - (s.ac.alt / 1000) * 2 + (s.ac.ias / 100) ** 2 * 2);
  ctx.fillStyle = C.white; ctx.fillText(`${tat >= 0 ? '+' : ''}${tat}c`, 34, 15);
  ctx.textAlign = 'right'; ctx.fillStyle = C.green; ctx.font = FONT(12);
  const mode = s.fmc?.n1Limit ?? (s.ac.onGround ? 'TO' : 'CRZ');
  ctx.fillText(String(mode), W - 70, 15);

  // round dial: white arc, grey filled sector, needle, boxed readout
  const R = 30;
  const a0 = Math.PI * 0.75; // 7:30 o'clock
  const sweep = Math.PI * 1.25;
  const dial = (x, y, val, max, red, text, ref, live) => {
    const f = Math.max(0, Math.min(1, val / max));
    const a = a0 + sweep * f;
    if (live) {
      ctx.fillStyle = '#4d5560';
      ctx.beginPath(); ctx.moveTo(x, y); ctx.arc(x, y, R - 1, a0, a); ctx.closePath(); ctx.fill();
    }
    ctx.strokeStyle = '#e8e8e8'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(x, y, R, a0, a0 + sweep * (red / max)); ctx.stroke();
    ctx.strokeStyle = C.red; ctx.lineWidth = 3;
    const ar = a0 + sweep * (red / max);
    ctx.beginPath(); ctx.moveTo(x + Math.cos(ar) * (R - 6), y + Math.sin(ar) * (R - 6)); ctx.lineTo(x + Math.cos(ar) * (R + 5), y + Math.sin(ar) * (R + 5)); ctx.stroke();
    // ticks at each tenth
    ctx.strokeStyle = '#bbb'; ctx.lineWidth = 1;
    for (let i = 0; i <= 10; i += 2) {
      const at = a0 + sweep * ((i / 10) * (red / max));
      ctx.beginPath(); ctx.moveTo(x + Math.cos(at) * (R - 4), y + Math.sin(at) * (R - 4)); ctx.lineTo(x + Math.cos(at) * R, y + Math.sin(at) * R); ctx.stroke();
    }
    if (ref != null) { // N1 reference cursor (green)
      const rf = a0 + sweep * Math.min(1, ref / max);
      ctx.strokeStyle = C.green; ctx.lineWidth = 2.5;
      ctx.beginPath(); ctx.moveTo(x + Math.cos(rf) * (R + 1), y + Math.sin(rf) * (R + 1)); ctx.lineTo(x + Math.cos(rf) * (R + 7), y + Math.sin(rf) * (R + 7)); ctx.stroke();
    }
    ctx.strokeStyle = C.white; ctx.lineWidth = 2.2;
    ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + Math.cos(a) * (R - 2), y + Math.sin(a) * (R - 2)); ctx.stroke();
    // readout box, top right of the dial, like the real one
    ctx.strokeStyle = '#d0d0d0'; ctx.lineWidth = 1;
    ctx.strokeRect(x + 4, y - R - 19, 48, 17);
    ctx.fillStyle = val >= red ? C.red : C.white; ctx.font = `600 ${FONT(13)}`; ctx.textAlign = 'right';
    ctx.fillText(text, x + 49, y - R - 6);
  };
  const ref = s.ac.onGround ? 95 : 88;
  const live1 = e1.running || e1.valve || e1.n2 > 1;
  const live2 = e2.running || e2.valve || e2.n2 > 1;
  const L = 50; const Rx = 168; const y1 = 78; const y2 = 166;
  dial(L, y1, e1.n1, 110, 104, e1.n1.toFixed(1), ref, live1);
  dial(Rx, y1, e2.n1, 110, 104, e2.n1.toFixed(1), ref, live2);
  dial(L, y2, e1.egt, 1000, 950, String(Math.round(e1.egt)), null, live1);
  dial(Rx, y2, e2.egt, 1000, 950, String(Math.round(e2.egt)), null, live2);
  ctx.textAlign = 'center'; ctx.fillStyle = C.cyan; ctx.font = FONT(10);
  ctx.fillText('N1', (L + Rx) / 2 + 2, y1 + 6);
  ctx.fillText('EGT', (L + Rx) / 2 + 2, y2 + 6);
  ctx.fillStyle = C.amber; ctx.font = FONT(9);
  if (e1.valve) ctx.fillText('START VALVE', L, y2 + 42);
  if (e2.valve) ctx.fillText('START VALVE', Rx, y2 + 42);

  // N2 and fuel flow, boxed digits
  const row = (y, label, a, b) => {
    ctx.strokeStyle = '#777'; ctx.lineWidth = 1;
    ctx.strokeRect(L - 22, y - 12, 48, 16); ctx.strokeRect(Rx - 22, y - 12, 48, 16);
    ctx.fillStyle = C.white; ctx.font = FONT(12); ctx.textAlign = 'right';
    ctx.fillText(a, L + 23, y); ctx.fillText(b, Rx + 23, y);
    ctx.fillStyle = C.cyan; ctx.font = FONT(10); ctx.textAlign = 'center';
    ctx.fillText(label, (L + Rx) / 2 + 2, y - 1);
  };
  row(226, 'N2', e1.n2.toFixed(1), e2.n2.toFixed(1));
  row(248, 'FF', e1.ff.toFixed(2), e2.ff.toFixed(2));

  // fuel tanks
  const tank = (x, label, v) => {
    ctx.strokeStyle = '#999'; ctx.strokeRect(x - 26, 274, 52, 18);
    ctx.fillStyle = v < 1 && label !== 'CTR' ? C.amber : C.white; ctx.font = FONT(12); ctx.textAlign = 'center';
    ctx.fillText(v.toFixed(1), x, 287);
    ctx.fillStyle = C.cyan; ctx.font = FONT(9); ctx.fillText(label, x, 303);
  };
  ctx.fillStyle = C.cyan; ctx.font = FONT(9); ctx.textAlign = 'center'; ctx.fillText('FUEL  KG x 1000', 118, 267);
  tank(46, '1', s.fuel.left); tank(118, 'CTR', s.fuel.ctr); tank(190, '2', s.fuel.right);

  // flaps gauge on the right
  const fx = W - 34;
  ctx.textAlign = 'center'; ctx.fillStyle = C.cyan; ctx.font = FONT(10);
  ctx.fillText('FLAPS', fx + 4, 44);
  ctx.strokeStyle = '#ddd'; ctx.lineWidth = 1;
  ctx.strokeRect(fx - 6, 52, 14, 110);
  ctx.fillStyle = s.flapPos > 0.2 && Math.abs(s.flapPos - s.flapLever) > 0.5 ? '#c9c9c9' : C.white;
  ctx.fillRect(fx - 6, 52, 14, (s.flapPos / 40) * 110);
  ctx.fillStyle = C.green;
  ctx.fillRect(fx - 10, 52 + (s.flapLever / 40) * 110 - 1, 22, 2);
  ctx.fillStyle = C.green; ctx.font = FONT(12);
  ctx.fillText(String(s.flapLever), fx + 1, 180);

  // gear: three boxes, green when down and locked
  const gy = 200;
  const down = s.gearPos >= 0.99;
  const transit = s.gearPos > 0.01 && s.gearPos < 0.99;
  ctx.font = FONT(10); ctx.fillStyle = C.cyan; ctx.fillText('GEAR', fx + 1, gy);
  if (down || transit) {
    for (const [dx, dy] of [[0, 8], [-15, 30], [15, 30]]) {
      ctx.strokeStyle = transit ? C.amber : C.green; ctx.lineWidth = 1.5;
      ctx.strokeRect(fx + 1 + dx - 12, gy + dy, 24, 16);
      ctx.fillStyle = transit ? C.amber : C.green; ctx.font = FONT(9);
      ctx.fillText(transit ? '' : 'DN', fx + 1 + dx, gy + dy + 12);
      if (transit) { ctx.beginPath(); ctx.moveTo(fx + 1 + dx - 12, gy + dy); ctx.lineTo(fx + 1 + dx + 12, gy + dy + 16); ctx.stroke(); }
    }
  } else { ctx.fillStyle = '#666'; ctx.fillText('UP', fx + 1, gy + 20); }

  // alerts, bottom right
  ctx.font = FONT(9);
  let y = 276;
  ctx.textAlign = 'right';
  for (const a of s.alerts) {
    ctx.fillStyle = ['STALL', 'TAKEOFF CONFIG', 'OVERSPEED', 'GEAR', 'A/P DISENGAGE'].includes(a) ? C.red : C.amber;
    ctx.fillText(a, W - 4, y);
    y += 13;
    if (y > H - 4) break;
  }
}
