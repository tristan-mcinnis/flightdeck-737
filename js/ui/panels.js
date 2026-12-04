// Overhead, MCP and pedestal panels. Each builder makes the DOM once and
// returns an update(s) function that is called every frame.

import { OVERHEAD, PEDESTAL, FLAP_DETENTS, FLAP_PLACARD, allSwitches } from '../sim/controls.js';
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
function lightFor(s, id) {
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

// ---------------------------------------------------------------- switch widget

function switchWidget(def, ctx) {
  const { id } = def;
  const el = h('div', { class: `sw${def.guarded ? ' guarded' : ''}`, 'data-target': `sw:${id}`, 'data-help': `${def.label}: ${def.help}` });
  el.append(h('div', { class: 'lab', text: def.label }));
  let face;
  let toggle;
  if (def.kind === 'toggle') {
    toggle = h('button', { class: 'toggle', 'aria-label': def.label, onclick: () => { cycleSwitch(ctx.s, id, ctx.s.sw[id] === def.positions[0] ? 1 : -1); } });
    el.append(toggle);
    face = h('div', { class: 'pos' });
    el.append(face);
  } else if (def.kind === 'number') {
    face = h('div', { class: 'face' });
    el.classList.add('num');
    el.append(h('div', { class: 'rotary' },
      h('button', { class: 'knobbtn', onclick: () => cycleSwitch(ctx.s, id, -1) }, '−'),
      face,
      h('button', { class: 'knobbtn', onclick: () => cycleSwitch(ctx.s, id, 1) }, '+')));
  } else {
    face = h('div', { class: 'face', onclick: () => {
      const i = def.positions.indexOf(ctx.s.sw[id]);
      setSwitch(ctx.s, id, def.positions[(i + 1) % def.positions.length]);
    } });
    el.append(h('div', { class: 'rotary' },
      h('button', { class: 'knobbtn', 'aria-label': 'left', onclick: () => cycleSwitch(ctx.s, id, -1) }, '◀'),
      face,
      h('button', { class: 'knobbtn', 'aria-label': 'right', onclick: () => cycleSwitch(ctx.s, id, 1) }, '▶')));
  }
  let lt = null;
  if (lightFor(ctx.s, id)) { lt = h('div', { class: 'lt' }); el.append(lt); }
  return {
    el,
    update(s) {
      const v = s.sw[id];
      if (el.dataset.value !== String(v)) el.dataset.value = v; // readable by tests and agents
      if (toggle) {
        toggle.className = `toggle ${v === def.positions[1] ? 'up' : ''}`;
        face.textContent = v;
      } else face.textContent = def.kind === 'number' ? String(v) : v;
      if (lt) {
        const l = lightFor(s, id);
        lt.textContent = l.text.replace('\n', ' ');
        lt.className = `lt ${l.color}${l.on ? ' on' : ''}${l.flash ? ' flash' : ''}`;
      }
    },
  };
}

// ---------------------------------------------------------------- overhead

export function buildOverhead(root, ctx) {
  const ups = [];
  for (const p of OVERHEAD) {
    const panel = h('div', { class: `panel chamfer${['fuel', 'lights', 'air'].includes(p.id) ? ' wide' : ''}` }, h('h3', { text: p.title }));
    for (const r of p.rows) {
      const row = h('div', { class: 'row' });
      for (const c of r) { const w = switchWidget(c, ctx); row.append(w.el); ups.push(w.update); }
      panel.append(row);
    }
    // extra readouts
    if (p.id === 'apu') {
      const g = h('div', { class: 'statusline' });
      panel.append(g);
      ups.push((s) => { g.innerHTML = ''; g.append(h('span', { class: 'gauge', text: `APU EGT ${Math.round(s.apu.egt)}°C  ${Math.round(s.apu.n)}%` })); });
    }
    if (p.id === 'elec') {
      const g = h('div', { class: 'statusline' });
      panel.append(g);
      ups.push((s) => {
        g.innerHTML = '';
        const dc = dcPowered(s);
        for (let b = 0; b < 2; b++) {
          g.append(h('div', { class: `lt amber${dc && !s.bus[b] ? ' on' : ''}`, text: `TRANSFER BUS ${b + 1} OFF` }));
        }
        g.append(h('span', { class: 'gauge', text: `BUS1 ${s.bus[0] ?? '---'}  BUS2 ${s.bus[1] ?? '---'}` }));
      });
    }
    if (p.id === 'air') {
      const g = h('div', { class: 'statusline' });
      panel.append(g);
      ups.push((s) => { const d = ductPressure(s); g.innerHTML = ''; g.append(h('span', { class: 'gauge', text: `DUCT PRESS L ${Math.round(d.l)}  R ${Math.round(d.r)} psi${d.open ? '  ISOL OPEN' : ''}` })); });
    }
    if (p.id === 'fuel') {
      const g = h('div', { class: 'statusline' });
      panel.append(g);
      ups.push((s) => { g.innerHTML = ''; g.append(h('span', { class: 'gauge', text: `TANK 1 ${s.fuel.left.toFixed(1)}t  CTR ${s.fuel.ctr.toFixed(1)}t  TANK 2 ${s.fuel.right.toFixed(1)}t` })); });
    }
    root.append(panel);
  }
  return (s) => { for (const u of ups) u(s); };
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

function mcpButton(key, label, ctx, lit, wide) {
  const b = h('button', { class: `mb${wide ? ' wide' : ''}`, 'data-target': `mcp:${key}`, 'data-help': MCP_HELP[key], onclick: () => press(ctx.s, `mcp.${key}`) }, label);
  return { el: b, update: (s) => b.classList.toggle('lit', dcPowered(s) && !!lit(s)) };
}

function mcpWindow(key, label, ctx, opts) {
  const win = h('div', { class: 'win' });
  const grp = h('div', { class: 'grp chamfer', 'data-target': `mcp:${key}`, 'data-help': MCP_HELP[key === 'vs' ? 'vsw' : key] }, h('div', { class: 'cap', text: label }), win);
  const knobs = h('div', { class: 'knobs' });
  for (const [txt, d] of opts.steps) knobs.append(h('button', { onclick: (e) => knob(ctx.s, key, e.shiftKey ? d * 10 : d), 'aria-label': `${label} ${d}` }, txt));
  grp.append(knobs);
  win.addEventListener('wheel', (e) => { e.preventDefault(); const d = e.deltaY < 0 ? opts.wheel : -opts.wheel; knob(ctx.s, key, e.shiftKey ? d * (opts.shiftMul ?? 10) : d); }, { passive: false });
  win.addEventListener('click', () => {
    const inp = h('input', { class: 'win', value: String(ctx.s.mcp[key] ?? 0), inputmode: 'numeric' });
    win.replaceWith(inp);
    inp.focus(); inp.select();
    const done = (ok) => { if (ok && inp.value.trim() !== '') setMcpValue(ctx.s, key, Number(inp.value)); inp.replaceWith(win); };
    inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') done(true); if (e.key === 'Escape') done(false); e.stopPropagation(); });
    inp.addEventListener('blur', () => done(true));
  });
  return {
    el: grp,
    update(s) {
      const powered = dcPowered(s);
      const txt = opts.fmt(s);
      win.textContent = powered ? txt : '';
      win.classList.toggle('dark', !powered || txt === '');
    },
  };
}

export function buildMcp(root, ctx) {
  const ups = [];
  const add = (w) => { ups.push(w.update); return w.el; };
  const fd = (side) => {
    const ma = h('span', { class: 'ma', text: 'MA' });
    const t = h('button', { class: 'toggle', onclick: () => press(ctx.s, `mcp.fd${side}`) });
    const el = h('div', { class: 'fdsw grp chamfer', 'data-target': `mcp:fd${side}`, 'data-help': MCP_HELP[`fd${side}`] }, h('span', { class: 'cap', text: 'F/D' }), t, ma);
    ups.push((s) => {
      const on = s.mcp[`fd${side}`];
      t.className = `toggle ${on ? 'up' : ''}`;
      ma.classList.toggle('on', on && dcPowered(s) && (side === 'L' ? true : !s.mcp.fdL));
    });
    return el;
  };
  const pad3 = (n) => String(Math.round(n)).padStart(3, '0');
  const af = () => ctx.s.af;

  root.append(fd('L'));
  root.append(add(mcpWindow('crsL', 'COURSE', ctx, { steps: [['◀', -1], ['▶', 1]], wheel: 1, fmt: (s) => pad3(s.mcp.crsL) })));

  const atArm = h('button', { class: 'toggle', onclick: () => press(ctx.s, 'mcp.atArm') });
  const atGrp = h('div', { class: 'grp chamfer', 'data-target': 'mcp:atArm', 'data-help': MCP_HELP.atArm }, h('span', { class: 'cap', text: 'A/T ARM' }), atArm);
  ups.push((s) => { atArm.className = `toggle ${s.mcp.atArm ? 'up' : ''}`; });
  root.append(atGrp);

  const thrBtns = h('div', { class: 'grp chamfer' }, h('span', { class: 'cap', text: 'THRUST' }),
    h('div', { class: 'btns' },
      add(mcpButton('n1', 'N1', ctx, (s) => s.af.thr === 'N1')),
      add(mcpButton('speed', 'SPEED', ctx, (s) => s.af.thr === 'MCP SPD'))));
  root.append(thrBtns);

  root.append(add(mcpWindow('spd', 'IAS/MACH', ctx, {
    steps: [['◀', -1], ['▶', 1]], wheel: 1,
    fmt: (s) => (s.af.pitch.startsWith('VNAV') && !s.mcp.spdIntv ? '' : String(s.mcp.spd)),
  })));
  root.append(h('div', { class: 'grp chamfer' }, h('span', { class: 'cap', text: ' ' }), h('div', { class: 'btns' },
    add(mcpButton('co', 'C/O', ctx, () => false)),
    add(mcpButton('spdIntv', 'SPD INTV', ctx, (s) => s.mcp.spdIntv, true)))));
  root.append(h('div', { class: 'grp chamfer' }, h('span', { class: 'cap', text: 'VERTICAL' }), h('div', { class: 'btns' },
    add(mcpButton('vnav', 'VNAV', ctx, (s) => s.af.pitch.startsWith('VNAV') || s.af.vnavArm)),
    add(mcpButton('lvlChg', 'LVL CHG', ctx, (s) => s.af.pitch === 'MCP SPD')))));

  const hdgW = mcpWindow('hdg', 'HEADING', ctx, { steps: [['◀', -1], ['▶', 1]], wheel: 1, fmt: (s) => pad3(s.mcp.hdg) });
  const bank = h('div', { class: 'knobs' },
    h('button', { onclick: () => knob(ctx.s, 'bank', -5), 'aria-label': 'bank -' }, '−'),
    h('span', { class: 'cap', style: 'font-family:var(--mono);color:var(--ink)' }, ''),
    h('button', { onclick: () => knob(ctx.s, 'bank', 5), 'aria-label': 'bank +' }, '+'));
  hdgW.el.append(bank);
  ups.push((s) => { bank.children[1].textContent = `BANK ${s.mcp.bank}`; });
  root.append(add(hdgW));
  root.append(h('div', { class: 'grp chamfer' }, h('span', { class: 'cap', text: 'LATERAL' }), h('div', { class: 'btns' },
    add(mcpButton('hdgSel', 'HDG SEL', ctx, (s) => s.af.roll === 'HDG SEL')),
    add(mcpButton('lnav', 'LNAV', ctx, (s) => s.af.roll === 'LNAV' || s.af.lnavArm)),
    add(mcpButton('vorLoc', 'VOR LOC', ctx, (s) => (s.af.roll === 'VOR/LOC' || s.af.locArm) && !(s.af.gsArm || s.af.pitch === 'G/S'))),
    add(mcpButton('app', 'APP', ctx, (s) => s.af.gsArm || s.af.pitch === 'G/S' || s.af.pitch === 'FLARE')))));

  root.append(add(mcpWindow('alt', 'ALTITUDE', ctx, { steps: [['◀◀', -1000], ['◀', -100], ['▶', 100], ['▶▶', 1000]], wheel: 100, shiftMul: 10, fmt: (s) => String(s.mcp.alt).padStart(5, ' ') })));
  root.append(h('div', { class: 'grp chamfer' }, h('span', { class: 'cap', text: ' ' }), h('div', { class: 'btns' },
    add(mcpButton('altHold', 'ALT HLD', ctx, (s) => s.af.pitch === 'ALT HOLD')),
    add(mcpButton('altIntv', 'ALT INTV', ctx, () => false, true)))));
  root.append(add(mcpWindow('vs', 'VERT SPEED', ctx, {
    steps: [['▲', 100], ['▼', -100]], wheel: 100,
    fmt: (s) => (s.af.pitch === 'V/S' ? `${s.mcp.vs > 0 ? '+' : ''}${s.mcp.vs}` : ''),
  })));
  root.append(h('div', { class: 'grp chamfer' }, h('span', { class: 'cap', text: ' ' }), add(mcpButton('vs', 'V/S', ctx, (s) => s.af.pitch === 'V/S'))));

  const bar = h('button', { class: 'bar', onclick: () => press(ctx.s, 'mcp.disengageBar') }, 'DISENGAGE');
  ups.push((s) => { bar.classList.toggle('down', s.mcp.disengageBar); });
  root.append(h('div', { class: 'grp chamfer' }, h('span', { class: 'cap', text: 'A/P ENGAGE' }), h('div', { class: 'btns' },
    add(mcpButton('cmdA', 'CMD A', ctx, (s) => s.mcp.cmdA)),
    add(mcpButton('cmdB', 'CMD B', ctx, (s) => s.mcp.cmdB))),
  h('div', { 'data-target': 'mcp:disengageBar', 'data-help': MCP_HELP.disengageBar }, bar)));

  root.append(add(mcpWindow('crsR', 'COURSE', ctx, { steps: [['◀', -1], ['▶', 1]], wheel: 1, fmt: (s) => pad3(s.mcp.crsR) })));
  root.append(fd('R'));
  return (s) => { for (const u of ups) u(s); };
}

// ---------------------------------------------------------------- pedestal

export function buildPedestal(root, ctx) {
  const ups = [];
  const box = (title, target, help, ...kids) => h('div', { class: 'ped chamfer', 'data-target': target, 'data-help': help }, h('h4', { text: title }), ...kids);

  // thrust levers
  const range = h('input', { type: 'range', min: 0, max: 100, value: 0, 'aria-label': 'Thrust levers' });
  range.addEventListener('input', () => setThrustLever(ctx.s, range.value / 100));
  const n1 = h('div', { class: 'n1read' });
  const toga = h('button', { class: 'pbtn toga', 'data-target': 'ped:toga', 'data-help': 'TO/GA switch on the thrust levers. Takeoff: press with A/T armed. Below 2000 ft on approach: go-around. Key: T', onclick: () => press(ctx.s, 'toga') }, 'TO/GA');
  const atd = h('button', { class: 'pbtn', 'data-help': 'A/T disconnect switch. Press twice to silence. Key: shift+D', onclick: () => press(ctx.s, 'atDisconnect') }, 'A/T DISC');
  root.append(box('THRUST', 'ped:thrust', 'Thrust levers. The autothrottle moves them when engaged.',
    h('div', { class: 'thrust' }, range, h('div', { class: 'stack' }, toga, atd, n1))));
  ups.push((s) => {
    if (document.activeElement !== range) range.value = Math.round(s.thrustLever * 100);
    n1.textContent = `N1 ${s.eng[0].n1.toFixed(0)}/${s.eng[1].n1.toFixed(0)}`;
  });

  // start levers
  const levers = [1, 2].map((n) => {
    const id = `startLever${n}`;
    const b = h('button', { class: 'pbtn', 'data-target': `ped:${id}`, 'data-help': SW[id].help, onclick: () => setSwitch(ctx.s, id, ctx.s.sw[id] === 'IDLE' ? 'CUTOFF' : 'IDLE') });
    ups.push((s) => { b.textContent = `${n}: ${s.sw[id]}`; b.classList.toggle('on', s.sw[id] === 'IDLE'); });
    return b;
  });
  root.append(box('START LEVERS', 'ped:startLevers', 'Engine fuel and ignition. IDLE at 25% N2 during start; CUTOFF to shut down.', h('div', { class: 'stack' }, levers)));

  // flaps
  const flapBtns = FLAP_DETENTS.slice().map((d) => {
    const b = h('button', { onclick: () => setFlapLever(ctx.s, d) }, h('span', { text: d === 0 ? 'UP' : String(d) }), h('span', { class: 'pl', text: d ? FLAP_PLACARD[d] : '' }));
    return [d, b];
  });
  const flapInd = h('div', { class: 'n1read' });
  root.append(box('FLAPS', 'ped:flaps', 'Flap lever. Small numbers are placard (max) speeds. Keys: F / shift+F. Flaps move only with hydraulic B pressure.',
    h('div', { class: 'flaps' }, flapBtns.map(([, b]) => b)), flapInd));
  ups.push((s) => {
    for (const [d, b] of flapBtns) b.classList.toggle('on', s.flapLever === d);
    flapInd.textContent = `IND ${s.flapPos.toFixed(s.flapPos % 1 ? 1 : 0)}`;
  });

  // gear
  const gear = ['UP', 'OFF', 'DN'].map((p) => h('button', { onclick: () => setSwitch(ctx.s, 'gear', p) }, p));
  const gl = h('div', { class: 'gearlights' }, h('span'), h('span'), h('span'));
  root.append(box('GEAR', 'ped:gear', SW.gear.help + ' Key: G', h('div', { class: 'stack' }, gear), gl));
  ups.push((s) => {
    gear.forEach((b, i) => b.classList.toggle('on', s.sw.gear === ['UP', 'OFF', 'DN'][i]));
    const c = s.gearPos >= 0.99 ? 'green' : s.gearPos <= 0.01 ? '' : 'red';
    for (const sp of gl.children) sp.className = dcPowered(s) ? c : '';
  });

  // generic multi-position pedestal switches
  for (const id of ['speedbrake', 'parkBrake', 'autobrake', 'xpdr']) {
    const def = SW[id];
    const btns = def.positions.map((p) => h('button', { onclick: () => setSwitch(ctx.s, id, p) }, p));
    root.append(box(def.label, `ped:${id}`, def.help, h('div', { class: 'stack' }, btns)));
    ups.push((s) => btns.forEach((b, i) => b.classList.toggle('on', s.sw[id] === def.positions[i])));
  }

  // A/P disconnect + master caution
  const mc = h('button', { class: 'mc', onclick: () => press(ctx.s, 'masterCaution') }, 'MASTER CAUTION');
  const apd = h('button', { class: 'pbtn', 'data-target': 'ped:apDisconnect', onclick: () => press(ctx.s, 'apDisconnect') }, 'A/P DISC (yoke)');
  root.append(box('YOKE / GLARESHIELD', 'ped:yoke', 'A/P disconnect button on the control wheel. Press again to silence the warning. Key: D',
    h('div', { class: 'stack' }, apd, mc)));
  ups.push((s) => { mc.classList.toggle('on', s.masterCaution); });

  return (s) => { for (const u of ups) u(s); };
}
