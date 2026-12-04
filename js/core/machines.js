// Every state machine in the app, in one place. Code changes state only by
// sending events to these tables, so the tables are the documentation.
// docs/state-machines.md is generated from this file (npm run docs).

import { machine } from './machine.js';

// ---------------------------------------------------------------- aircraft systems

export const APU = machine({
  id: 'apu',
  initial: 'off',
  states: {
    off: { label: 'Off', on: { START: { target: 'starting', guard: (c) => c.dc, note: 'battery power' } } },
    starting: { label: 'Starting (about 20 s)', on: { STARTED: 'running', STOP: 'cooling', POWER_LOST: 'cooling' } },
    running: { label: 'Running, generator and bleed available', on: { STOP: 'cooling' } },
    cooling: { label: 'Cooling down, then off', on: { COOLED: 'off', START: { target: 'starting', guard: (c) => c.dc, note: 'battery power' } } },
  },
});

export const IRS = machine({
  id: 'irs',
  initial: 'off',
  states: {
    off: { label: 'Off', on: { ALIGN: { target: 'aligning', guard: (c) => c.dc, note: 'battery power' } } },
    aligning: { label: 'Aligning (needs present position)', on: { ALIGNED: { target: 'aligned', guard: (c) => c.posSet, note: 'position entered on POS INIT' }, OFF: 'off', POWER_LOST: 'off' } },
    aligned: { label: 'Aligned, selector in ALIGN', on: { NAV: 'nav', OFF: 'off', POWER_LOST: 'off' } },
    nav: { label: 'Navigating', on: { ALIGN: 'aligned', OFF: 'off', POWER_LOST: 'off' } },
  },
});

export const ENGINE = machine({
  id: 'engine',
  initial: 'off',
  states: {
    off: { label: 'Off (or spooling down)', on: { STARTER_ON: { target: 'motoring', guard: (c) => c.dc, note: 'battery power' } } },
    motoring: { label: 'Starter turning the engine', on: { STARTER_OFF: 'off', LIGHT_OFF: { target: 'lighting', guard: (c) => c.fuel && c.n2 >= 10, note: 'start lever IDLE and N2 ≥ 10%' } } },
    lighting: { label: 'Fuel lit, accelerating to idle', on: { STABLE: 'running', FUEL_OFF: 'off' } },
    running: { label: 'Running', on: { FUEL_OFF: 'off' } },
  },
});

export const FLIGHT = machine({
  id: 'flight',
  initial: 'ground',
  states: {
    ground: { label: 'On the ground before takeoff', on: { LIFTOFF: 'airborne' } },
    airborne: { label: 'Flying', on: { TOUCHDOWN: 'landed' } },
    landed: { label: 'Landed, rolling out', on: {} },
  },
});

// ---------------------------------------------------------------- FMC and CDU

export const ROUTE = machine({
  id: 'route',
  initial: 'empty',
  states: {
    empty: { label: 'No route', on: { EDIT: 'draft' } },
    draft: { label: 'Route being built, not active yet', on: { EDIT: 'draft', ERASE: 'empty', ACTIVATE: { target: 'pending', guard: (c) => c.complete, note: 'origin and destination entered' } } },
    pending: { label: 'ACTIVATE pressed, EXEC lit', on: { EDIT: 'pending', ERASE: 'empty', EXEC: 'active' } },
    active: { label: 'Active route', on: { EDIT: 'modified' } },
    modified: { label: 'Active route with changes (MOD, EXEC lit)', on: { EDIT: 'modified', EXEC: 'active', ERASE: 'active' } },
  },
});

// The scratchpad state is derived from cdu.sp and cdu.msg (spState in
// cdu.js); this table decides which keys work in each state.
export const SCRATCHPAD = machine({
  id: 'scratchpad',
  initial: 'empty',
  states: {
    empty: { label: 'Empty', on: { CHAR: 'entry', DEL: 'delete', MESSAGE: 'message' } },
    entry: { label: 'Holding typed text', on: { CHAR: 'entry', CLR: { target: 'entry', note: 'removes one character; empty after the last' }, CLR_ALL: 'empty', CONSUME: 'empty', MESSAGE: 'message' } },
    delete: { label: 'DELETE ready for a line select key', on: { CLR: 'empty', CLR_ALL: 'empty', CONSUME: 'empty', MESSAGE: 'message' } },
    message: { label: 'Showing a message, CLR to dismiss', on: { CLR: { target: 'entry', note: 'back to the typed text, if any' }, CLR_ALL: 'empty', MESSAGE: 'message' } },
  },
});

// ---------------------------------------------------------------- drills

export const DRILL = machine({
  id: 'drill',
  initial: 'ready',
  states: {
    ready: { label: 'Loaded, clock not started', on: { BEGIN: 'running' } },
    running: { label: 'In progress', on: { ALL_DONE: 'finished' } },
    finished: { label: 'Finished, score shown', on: {} },
  },
});

export const HINT = machine({
  id: 'hint',
  initial: 'hidden',
  states: {
    hidden: { label: 'Hint hidden (Test mode)', on: { SHOW: 'shown', NEXT_STEP: 'hidden' } },
    shown: { label: 'Hint shown', on: { NEXT_STEP: 'hidden' } },
  },
});

// ---------------------------------------------------------------- app shell

export const OVERLAY = machine({
  id: 'overlay',
  initial: 'open',
  states: {
    open: { label: 'Menu open', on: { CLOSE: 'closed', TOGGLE: 'closed' } },
    closed: { label: 'Cockpit in view', on: { OPEN: 'open', TOGGLE: 'open' } },
  },
});

export const SESSION = machine({
  id: 'session',
  initial: 'free',
  states: {
    free: { label: 'Free practice', on: { START_DRILL: 'drill', LOAD_FREE: 'free' } },
    drill: { label: 'Flying a drill', on: { START_DRILL: 'drill', LOAD_FREE: 'free' } },
  },
});

// "held" is a pause the app makes (picker open); "paused" is the user's.
export const CLOCK = machine({
  id: 'clock',
  initial: 'held',
  states: {
    running: { label: 'Running', on: { PAUSE: 'paused', TOGGLE: 'paused', HOLD: 'held' } },
    paused: { label: 'Paused by you', on: { RESUME: 'running', TOGGLE: 'running' } },
    held: { label: 'Paused while the menu is open', on: { RELEASE: 'running' } },
  },
});

export const VIEW = machine({
  id: 'view',
  initial: 'main',
  states: {
    main: { label: 'Looking forward: windshield, MCP, displays', on: { SHOW_OVERHEAD: 'overhead', SHOW_MAIN: 'main', SHOW_PEDESTAL: 'pedestal' } },
    overhead: { label: 'Looking up at the overhead', on: { SHOW_MAIN: 'main', SHOW_OVERHEAD: 'overhead', SHOW_PEDESTAL: 'pedestal' } },
    pedestal: { label: 'Looking down at the CDU and pedestal', on: { SHOW_MAIN: 'main', SHOW_OVERHEAD: 'overhead', SHOW_PEDESTAL: 'pedestal' } },
  },
});
