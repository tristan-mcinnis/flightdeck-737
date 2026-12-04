// Overhead, MCP and pedestal panels. Each builder makes the DOM once and
// returns an update(s) function that is called every frame.

import { FLAP_DETENTS, FLAP_PLACARD, allSwitches } from '../sim/controls.js';
import { toggleWidget, rotaryWidget, leverWidget, knobWidget, annunciator, dialGauge } from './hardware.js';
import {
  setSwitch, cycleSwitch, press, knob, setMcpValue, setFlapLever, setThrustLever,
  dcPowered, acPowered, apuAvailable, hydA, hydB, ductPressure,
} from '../sim/aircraft.js';

export function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'text') el.textContent = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat()) if (kid != null) el.append(kid.nodeType ? kid : document.createTextNode(kid));
  return el;
}

const SW = allSwitches();

// ---------------------------------------------------------------- lights

// Annunciator for a switch: { text, color, on, flash }
export function lightFor(s, id) {
  const dc = dcPowered(s);
  const ac = acPowered(s);
  const sw = s.sw;
  if (id.startsWith('fuel.') && id !== 'fuel.xfeed') {
    const ctr = id.includes('ctr');
    const on = dc && (sw[id] === 'OFF' || !ac || (ctr && s.fuel.ctr <= 0));
    return { text: 'LOW\nPRESSURE', color: 'amber', on };
  }
  if (id === 'fuel.xfeed') return { text: 'VALVE\nOPEN', color: 'blue', on: dc && sw[id] === 'OPEN' };
  if (id === 'elec.gen1' || id === 'elec.gen2') {
    const b = id === 'elec.gen1' ? 0 : 1;
    return { text: 'GEN OFF\nBUS', color: 'blue', on: dc && s.eng[b].running && s.bus[b] !== `GEN${b + 1}` };
  }
  if (id === 'elec.apuGen1' || id === 'elec.apuGen2') {
    return { text: 'APU GEN\nOFF BUS', color: 'blue', on: dc && apuAvailable(s) && s.bus[0] !== 'APU' && s.bus[1] !== 'APU' };
  }
  if (id === 'elec.grdPwr') return { text: 'GRD POWER\nAVAILABLE', color: 'blue', on: s.cfg.grdPwrAvailable };
  if (id === 'elec.bat') return { text: 'BAT\nDISCHARGE', color: 'amber', on: dc && !ac };
  if (id.startsWith('hyd.')) {
    const producing = {
      'hyd.eng1': sw[id] === 'ON' && s.eng[0].running,
      'hyd.eng2': sw[id] === 'ON' && s.eng[1].running,
      'hyd.elec1': sw[id] === 'ON' && ac,
      'hyd.elec2': sw[id] === 'ON' && ac,
    }[id];
    return { text: 'LOW\nPRESSURE', color: 'amber', on: dc && !producing };
  }
  if (id === 'irs.left' || id === 'irs.right') {
    const irs = s.irs[id === 'irs.left' ? 0 : 1];
    const aligning = irs.phase === 'aligning';
    const stuck = aligning && irs.timer >= 30 && !s.fmc.posInit.irsPosSet;
    return { text: 'ALIGN', color: 'white', on: aligning || irs.phase === 'aligned', flash: stuck };
  }
  if (id === 'apu.switch') {
    return { text: 'LOW OIL\nPRESSURE', color: 'amber', on: dc && (s.apu.phase === 'off' || (s.apu.phase === 'starting' && s.apu.timer < 7)) };
  }
  if (id === 'yawDamper') return { text: 'YAW\nDAMPER', color: 'amber', on: dc && (sw[id] === 'OFF' || !hydB(s)) };
  if (id.startsWith('heat.win')) return { text: 'ON', color: 'green', on: ac && sw[id] === 'ON' };
  if (id.startsWith('heat.probe')) return { text: id.endsWith('A') ? 'CAPT\nPITOT' : 'F/O\nPITOT', color: 'amber', on: dc && sw[id] === 'OFF' };
  if (id === 'air.packL' || id === 'air.packR') return { text: 'PACK', color: 'amber', on: false };
  if (id === 'eng.start1' || id === 'eng.start2') {
    const e = s.eng[id === 'eng.start1' ? 0 : 1];
    return { text: 'START\nVALVE OPEN', color: 'amber', on: dc && e.valve };
  }
  return null;
}

// ---------------------------------------------------------------- MCP

const MCP_HELP = {
  fdL: 'Flight director, captain side. Both ON for takeoff. MA light shows the master F/D.',
  fdR: 'Flight director, first officer side.',
  atArm: 'Autothrottle ARM switch. Must be armed before TOGA.',
  n1: 'A/T holds the N1 limit (climb thrust).',
  speed: 'A/T holds the MCP speed with thrust.',
  co: 'Changeover between IAS and Mach.',
  spdIntv: 'Speed intervention: in VNAV, opens the speed window so you can set a speed.',
  vnav: 'Vertical navigation: FMC controls speed and altitude, limited by the MCP altitude.',
  lvlChg: 'Level change: climb or descend to the MCP altitude at the MCP speed (thrust N1 or idle).',
  hdgSel: 'Heading select: turn to the MCP heading.',
  app: 'Approach: arms localizer and glideslope for an ILS.',
  vorLoc: 'Arms localizer capture only.',
  lnav: 'Lateral navigation: follow the FMC route.',
  altHold: 'Hold the current altitude.',
  altIntv: 'Altitude intervention: in VNAV, resumes climb or descent to a new MCP altitude.',
  vs: 'Vertical speed: climb or descend at the rate in the V/S window.',
  cmdA: 'Autopilot A. Engage above 400 ft. Disconnect with the yoke button (D).',
  cmdB: 'Autopilot B. With APP armed, engage both for a dual-channel autoland.',
  disengageBar: 'A/P disengage bar. Pull down to disconnect and inhibit the autopilot.',
  crsL: 'Course, captain. Set the ILS course before arming APP.',
  crsR: 'Course, first officer.',
  spd: 'IAS/MACH window. Set V2 for takeoff. Click the window to type a value; scroll to turn.',
  hdg: 'Heading window. Bank angle limit below. Click to type; scroll to turn.',
  alt: 'Altitude window. Click to type; scroll to turn (100 ft steps, shift = 1000).',
  vsw: 'Vertical speed wheel. Only active in V/S mode.',
};

function mcpButton(key, label, ctx, lit) {
  const b = h('button', { class: 'mb', 'data-target': `mcp:${key}`, 'data-help': MCP_HELP[key], onclick: () => press(ctx.s, `mcp.${key}`) },
    h('span', { class: 'bar' }), h('span', { class: 'lg', text: label }));
  return { el: b, update: (s) => b.classList.toggle('lit', dcPowered(s) && !!lit(s)) };
}

// Window (LCD) plus knob. Click the window to type a value.
function mcpWindow(key, label, ctx, opts) {
  const win = h('div', { class: 'win' });
  const kn = knobWidget({ label, onStep: (d, shift) => knob(ctx.s, key, d * (opts.step ?? 1) * (shift ? (opts.shiftMul ?? 10) : 1)), size: opts.size ?? 38 });
  const sec = h('div', { class: 'msec', 'data-target': `mcp:${key}`, 'data-help': MCP_HELP[key === 'vs' ? 'vsw' : key] },
    h('div', { class: 'cap', text: label }), win, kn, ...(opts.extra ?? []));
  win.addEventListener('wheel', (e) => { e.preventDefault(); const d = e.deltaY < 0 ? 1 : -1; knob(ctx.s, key, d * (opts.step ?? 1) * (e.shiftKey ? (opts.shiftMul ?? 10) : 1)); }, { passive: false });
  win.addEventListener('click', () => {
    const inp = h('input', { class: 'win', value: String(ctx.s.mcp[key] ?? 0), inputmode: 'numeric' });
    win.replaceWith(inp);
    inp.focus(); inp.select();
    const done = (ok) => { if (ok && inp.value.trim() !== '') setMcpValue(ctx.s, key, Number(inp.value)); inp.replaceWith(win); };
    inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') done(true); if (e.key === 'Escape') done(false); e.stopPropagation(); });
    inp.addEventListener('blur', () => done(true));
  });
  return {
    el: sec,
    update(s) {
      const powered = dcPowered(s);
      const txt = opts.fmt(s);
      win.textContent = powered ? txt : '';
      win.classList.toggle('dark', !powered || txt === '');
    },
  };
}

// The MCP on the glareshield, left to right as in the aircraft.
export function buildMcp(root, ctx) {
  const ups = [];
  const add = (w) => { ups.push(w.update); return w.el; };
  const sec = (label, ...kids) => h('div', { class: 'msec' }, h('div', { class: 'cap', text: label }), ...kids);
  const col = (...kids) => h('div', { class: 'mcol' }, ...kids);
  const pad3 = (n) => String(Math.round(n)).padStart(3, '0');
  const sw = (key, label, upLabel, light) => {
    const t = toggleWidget({ ctx, target: `mcp:${key}`, label, help: MCP_HELP[key], positions: ['OFF', upLabel], get: (s) => (s.mcp[key] ? upLabel : 'OFF'), set: () => press(ctx.s, `mcp.${key}`) });
    ups.push(t.update);
    if (light) { const a = annunciator(light, 'small'); t.el.insertBefore(a.el, t.el.children[1]); ups.push(a.update); }
    return t.el;
  };
  const fdLight = (side) => (s) => ({ text: 'MA', color: 'green', on: dcPowered(s) && s.mcp[`fd${side}`] && (side === 'L' ? true : !s.mcp.fdL) });

  const mc = h('button', { class: 'mc', 'data-help': 'Master caution. Lights with any amber caution. Press to reset.', onclick: () => press(ctx.s, 'masterCaution') }, 'MASTER\nCAUTION');
  ups.push((s) => mc.classList.toggle('on', !!s.masterCaution));
  root.append(h('div', { class: 'msec end' }, h('div', { class: 'cap', text: ' ' }), mc));

  root.append(add(mcpWindow('crsL', 'COURSE', ctx, { fmt: (s) => pad3(s.mcp.crsL) })));
  root.append(sec('F/D', sw('fdL', '', 'ON', fdLight('L'))));
  root.append(h('div', { class: 'sep' }));
  root.append(sec('A/T', sw('atArm', '', 'ARM', (s) => ({ text: 'ARM', color: 'green', on: dcPowered(s) && s.mcp.atArm }))));
  root.append(col(sec('THRUST', add(mcpButton('n1', 'N1', ctx, (s) => s.af.thr === 'N1')), add(mcpButton('speed', 'SPEED', ctx, (s) => s.af.thr === 'MCP SPD'))),
  ));
  root.append(add(mcpWindow('spd', 'IAS/MACH', ctx, {
    fmt: (s) => (s.af.pitch.startsWith('VNAV') && !s.mcp.spdIntv ? '' : String(s.mcp.spd)),
    extra: [h('div', { class: 'brow' }, add(mcpButton('co', 'C/O', ctx, () => false)), add(mcpButton('spdIntv', 'SPD INTV', ctx, (s) => s.mcp.spdIntv)))],
  })));
  root.append(sec('VERT', add(mcpButton('vnav', 'VNAV', ctx, (s) => s.af.pitch.startsWith('VNAV') || s.af.vnavArm)), add(mcpButton('lvlChg', 'LVL CHG', ctx, (s) => s.af.pitch === 'MCP SPD'))));
  root.append(h('div', { class: 'sep' }));

  const bankTxt = h('span', { class: 'bank' });
  ups.push((s) => { bankTxt.textContent = `BANK ${s.mcp.bank}°`; });
  root.append(add(mcpWindow('hdg', 'HEADING', ctx, {
    fmt: (s) => pad3(s.mcp.hdg), size: 42,
    extra: [h('div', { class: 'bankrow' },
      h('button', { class: 'tiny', onclick: () => knob(ctx.s, 'bank', -5), 'aria-label': 'bank -' }, '−'), bankTxt,
      h('button', { class: 'tiny', onclick: () => knob(ctx.s, 'bank', 5), 'aria-label': 'bank +' }, '+')),
    add(mcpButton('hdgSel', 'HDG SEL', ctx, (s) => s.af.roll === 'HDG SEL'))],
  })));
  root.append(sec('LATERAL',
    add(mcpButton('lnav', 'LNAV', ctx, (s) => s.af.roll === 'LNAV' || s.af.lnavArm)),
    add(mcpButton('vorLoc', 'VOR LOC', ctx, (s) => (s.af.roll === 'VOR/LOC' || s.af.locArm) && !(s.af.gsArm || s.af.pitch === 'G/S'))),
    add(mcpButton('app', 'APP', ctx, (s) => s.af.gsArm || s.af.pitch === 'G/S' || s.af.pitch === 'FLARE'))));
  root.append(h('div', { class: 'sep' }));

  root.append(add(mcpWindow('alt', 'ALTITUDE', ctx, {
    fmt: (s) => String(s.mcp.alt).padStart(5, ' '), step: 100, shiftMul: 10, size: 42,
    extra: [h('div', { class: 'brow' }, add(mcpButton('altHold', 'ALT HLD', ctx, (s) => s.af.pitch === 'ALT HOLD')), add(mcpButton('altIntv', 'ALT INTV', ctx, () => false)))],
  })));
  root.append(add(mcpWindow('vs', 'VERT SPEED', ctx, {
    fmt: (s) => (s.af.pitch === 'V/S' ? `${s.mcp.vs > 0 ? '+' : ''}${s.mcp.vs}` : ''), step: 100, size: 30,
    extra: [add(mcpButton('vs', 'V/S', ctx, (s) => s.af.pitch === 'V/S'))],
  })));
  root.append(h('div', { class: 'sep' }));

  const bar = h('button', { class: 'dbar', 'aria-label': 'A/P disengage bar', onclick: () => press(ctx.s, 'mcp.disengageBar') }, h('span', { text: 'DISENGAGE' }));
  ups.push((s) => { bar.classList.toggle('down', s.mcp.disengageBar); });
  root.append(sec('A/P ENGAGE',
    h('div', { class: 'brow' }, add(mcpButton('cmdA', 'CMD A', ctx, (s) => s.mcp.cmdA)), add(mcpButton('cmdB', 'CMD B', ctx, (s) => s.mcp.cmdB))),
    h('div', { 'data-target': 'mcp:disengageBar', 'data-help': MCP_HELP.disengageBar }, bar)));
  root.append(h('div', { class: 'sep' }));
  root.append(sec('F/D', sw('fdR', '', 'ON', fdLight('R'))));
  root.append(add(mcpWindow('crsR', 'COURSE', ctx, { fmt: (s) => pad3(s.mcp.crsR) })));
  return (s) => { for (const u of ups) u(s); };
}

// ---------------------------------------------------------------- center panel

// Center of the main instrument panel: gear lever, gear lights, autobrake,
// flap position.
export function buildCenter(root, ctx) {
  const ups = [];
  const add = (w) => { ups.push(w.update); return w.el; };
  const gearLight = (label) => (s) => {
    const dc = dcPowered(s);
    const down = s.gearPos >= 0.99;
    const moving = s.gearPos > 0.01 && !down;
    return { text: `${label}\nGEAR`, color: moving ? 'red' : 'green', on: dc && (down || moving) };
  };
  const lights = h('div', { class: 'gearlts' }, ...['LEFT', 'NOSE', 'RIGHT'].map((l) => add(annunciator(gearLight(l)))));
  const gear = leverWidget({
    ctx, target: 'ped:gear', label: 'LANDING GEAR', help: `${SW.gear.help} Key: G`, handle: 'wheel', height: 92,
    detents: [{ value: 'UP' }, { value: 'OFF' }, { value: 'DN', label: 'DN' }],
    get: (s) => s.sw.gear, set: (v) => setSwitch(ctx.s, 'gear', v),
  });
  const ab = rotaryWidget({
    ctx, target: 'ped:autobrake', label: 'AUTO BRAKE', help: SW.autobrake.help, positions: SW.autobrake.positions, r: 38, span: 200,
    get: (s) => s.sw.autobrake, set: (v) => setSwitch(ctx.s, 'autobrake', v),
  });
  const flapG = dialGauge({ label: 'FLAPS', min: 0, max: 40, ticks: [0, 5, 10, 15, 25, 40], needles: [{ tag: 'L', get: (s) => s.flapPos }, { tag: 'R', cls: 'r', get: (s) => s.flapPos }] });
  ups.push(flapG.update);
  root.append(h('section', { class: 'plate center' },
    lights,
    h('div', { class: 'row' }, add(ab), add(gear)),
    h('div', { class: 'readout', 'data-help': 'Flap position indicator. The needles follow the lever as the flaps move.' }, h('div', { class: 'name', text: 'FLAP POSITION' }), flapG.el)));
  return (s) => { for (const u of ups) u(s); };
}

// ---------------------------------------------------------------- pedestal

export function buildPedestal(root, ctx) {
  const ups = [];
  const add = (w) => { ups.push(w.update); return w.el; };
  const grp = (name, ...kids) => h('fieldset', { class: 'grp' }, name ? h('legend', { text: name }) : null, ...kids);

  // speed brake
  const sb = leverWidget({
    ctx, target: 'ped:speedbrake', label: 'SPEED BRAKE', help: SW.speedbrake.help, handle: 'spoiler', height: 170,
    detents: [{ value: 'DOWN' }, { value: 'ARMED' }, { value: 'UP', label: 'UP', sub: 'FLT DETENT' }],
    get: (s) => s.sw.speedbrake, set: (v) => setSwitch(ctx.s, 'speedbrake', v),
  });

  // thrust levers: drag the grips; TO/GA and A/T disconnect buttons on them
  const H = 170;
  const toga = h('button', { class: 'tga', 'data-target': 'ped:toga', 'data-help': 'TO/GA switch on the thrust levers. Takeoff: press with A/T armed. Below 2000 ft on approach: go-around. Key: T', onclick: () => press(ctx.s, 'toga') }, 'TO/GA');
  const toga2 = h('button', { class: 'tga', 'aria-label': 'TO/GA (right)', onclick: () => press(ctx.s, 'toga') }, 'TO/GA');
  const atd = h('button', { class: 'atd', 'data-help': 'A/T disconnect switch. Press twice to silence. Key: shift+D', 'aria-label': 'A/T disconnect', onclick: () => press(ctx.s, 'atDisconnect') });
  const grips = [h('div', { class: 'tlg l' }, atd, toga), h('div', { class: 'tlg r' }, toga2)];
  const qtrack = h('div', { class: 'qtrack', style: `height:${H}px` },
    h('div', { class: 'qslot' }), h('div', { class: 'qslot' }),
    h('span', { class: 'qmark top', text: 'FULL' }), h('span', { class: 'qmark bot', text: 'IDLE' }), ...grips);
  const setFromY = (e) => {
    const r = qtrack.getBoundingClientRect();
    setThrustLever(ctx.s, 1 - Math.max(0, Math.min(1, (e.clientY - r.top) / r.height)));
  };
  qtrack.addEventListener('pointerdown', (e) => {
    if (e.target.closest('button')) return;
    qtrack.setPointerCapture(e.pointerId);
    setFromY(e);
    const mv = (ev) => setFromY(ev);
    const up = () => { qtrack.removeEventListener('pointermove', mv); qtrack.removeEventListener('pointerup', up); };
    qtrack.addEventListener('pointermove', mv);
    qtrack.addEventListener('pointerup', up);
  });
  qtrack.addEventListener('wheel', (e) => { e.preventDefault(); setThrustLever(ctx.s, ctx.s.thrustLever + (e.deltaY < 0 ? 0.04 : -0.04)); }, { passive: false });
  const n1 = h('div', { class: 'lcd' });
  const quad = h('div', { class: 'ctl lever quad', 'data-target': 'ped:thrust', 'data-help': 'Thrust levers. Drag or scroll. The autothrottle moves them when engaged.' },
    h('div', { class: 'name', text: 'THRUST LEVERS' }), qtrack, n1);
  ups.push((s) => {
    for (const g of grips) g.style.top = `${(1 - s.thrustLever) * H}px`;
    n1.textContent = `N1 ${s.eng[0].n1.toFixed(0).padStart(3)} ${s.eng[1].n1.toFixed(0).padStart(3)}`;
    quad.dataset.value = s.thrustLever.toFixed(2);
  });

  // flaps
  const flaps = leverWidget({
    ctx, target: 'ped:flaps', label: 'FLAP LEVER', handle: 'flap', height: 190,
    help: 'Flap lever. Small numbers are placard (max) speeds. Keys: F / shift+F. Flaps move only with hydraulic B pressure.',
    detents: FLAP_DETENTS.map((d) => ({ value: d, label: d === 0 ? 'UP' : String(d), sub: d ? String(FLAP_PLACARD[d]) : '' })),
    get: (s) => s.flapLever, set: (v) => setFlapLever(ctx.s, v),
  });

  // start levers
  const start = [1, 2].map((n) => leverWidget({
    ctx, target: `ped:startLever${n}`, label: `ENG ${n}`, help: SW[`startLever${n}`].help, handle: 'fuel', height: 44,
    detents: [{ value: 'IDLE' }, { value: 'CUTOFF' }],
    get: (s) => s.sw[`startLever${n}`], set: (v) => setSwitch(ctx.s, `startLever${n}`, v),
  }));
  const startGrp = h('div', { class: 'row', 'data-target': 'ped:startLevers', 'data-help': 'Engine fuel and ignition. IDLE at 25% N2 during start; CUTOFF to shut down.' }, ...start.map(add));

  // parking brake
  const pb = toggleWidget({ ctx, target: 'ped:parkBrake', label: 'PARKING BRAKE', help: SW.parkBrake.help, positions: ['RELEASED', 'SET'], get: (s) => s.sw.parkBrake, set: (v) => setSwitch(ctx.s, 'parkBrake', v) });
  const pbl = annunciator((s) => ({ text: 'PARKING\nBRAKE', color: 'red', on: dcPowered(s) && s.sw.parkBrake === 'SET' }));
  pb.el.insertBefore(pbl.el, pb.el.children[1]);
  ups.push(pbl.update);

  root.append(h('section', { class: 'plate stand' }, h('h3', { text: 'CONTROL STAND' }),
    h('div', { class: 'row top' }, add(sb), quad, add(flaps)),
    h('div', { class: 'row' }, grp('START LEVERS', startGrp), add(pb))));

  // aft pedestal and control wheel
  const xp = rotaryWidget({
    ctx, target: 'ped:xpdr', label: 'TRANSPONDER', help: SW.xpdr.help, positions: SW.xpdr.positions, r: 44, span: 160,
    get: (s) => s.sw.xpdr, set: (v) => setSwitch(ctx.s, 'xpdr', v),
  });
  const code = h('div', { class: 'lcd', text: 'ATC 2000' });
  const apd = h('button', { class: 'apd', 'data-target': 'ped:apDisconnect', 'aria-label': 'A/P disconnect', onclick: () => press(ctx.s, 'apDisconnect') });
  root.append(h('section', { class: 'plate aft' }, h('h3', { text: 'AFT PEDESTAL' }),
    grp('ATC', add(xp), code),
    grp('CONTROL WHEEL', h('div', { class: 'ctl', 'data-target': 'ped:yoke', 'data-help': 'A/P disconnect button on the control wheel. Press again to silence the warning. Key: D' },
      h('div', { class: 'name', text: 'A/P DISENGAGE' }), apd))));

  return (s) => { for (const u of ups) u(s); };
}
