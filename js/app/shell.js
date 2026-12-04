// App shell state: drill picker, session, sim clock and cockpit view.
// Each is a machine from js/core/machines.js. The shell keeps the links
// between them in one place: opening the picker holds the clock, closing it
// releases the clock (a pause you made yourself stays).
//
// Every change is mirrored to <body data-overlay=... data-clock=...> so CSS,
// tests and agents can read the state from the page.

import { send } from '../core/machine.js';
import { OVERLAY, SESSION, CLOCK, VIEW } from '../core/machines.js';

const MACHINES = { overlay: OVERLAY, session: SESSION, clock: CLOCK, view: VIEW };

export function createShell({ onChange } = {}) {
  const state = Object.fromEntries(Object.entries(MACHINES).map(([k, m]) => [k, m.initial]));
  const shell = {
    state,
    rate: 1, // sim speed while the clock runs: 1, 2, 4 or 8
    // Send an event to one shell machine. Returns true when its state changed.
    send(id, event) {
      const m = MACHINES[id];
      if (!m) throw new Error(`no shell machine ${id}`);
      const from = state[id];
      if (!send(m, state, id, event)) return false;
      onChange?.({ machine: id, from, to: state[id], event });
      if (id === 'overlay') shell.send('clock', state.overlay === 'open' ? 'HOLD' : 'RELEASE');
      return true;
    },
    // Sim seconds per real second right now.
    get speed() { return state.clock === 'running' ? shell.rate : 0; },
    setRate(r) {
      shell.rate = r;
      shell.send('clock', 'RESUME'); // only from a pause you made, never past the open picker
    },
    events: (id) => MACHINES[id].events(state[id]),
  };
  return shell;
}

export const SHELL_MACHINES = MACHINES;
