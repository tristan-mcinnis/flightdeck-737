# AGENTS.md: Flightdeck 737

A browser 737 procedure trainer. Plain ES modules, no build step, no dependencies. Read `README.md` first.

## Run and check

- `npm start` serves the app at http://localhost:5737 (`serve.py`, no caching).
- `npm test` runs every test. All must pass before a commit.
- `npm run docs` rebuilds `docs/state-machines.md`. Run it after any change to `js/core/machines.js`; a test fails otherwise.

## State: one rule

Anything with a small set of states is a table in `js/core/machines.js`. Change it only by sending an event (`send()` in `js/core/machine.js`, `fire()` in `aircraft.js`, `routeEvent()` in `fmc.js`, `app.send()` in the browser). Never assign the state field directly, except in presets (`js/drills/presets.js`) that set up a starting point. To add a state, add it to the table, send events from the code, run `npm run docs`.

Do not add a boolean flag next to a machine (`isStarting`, `pending`, `paused`). Add a state instead.

## Drive the app from the page

In the browser, `window.fd737` is the agent API (`js/app/agent.js`):

- `fd737.describe()`: plain JSON. `machines` (each state, its label, its events), `drill.step` (text, hint, target control), `aircraft`, `fma`, `mcp`, `cdu` (page rows and scratchpad) and `recent` state changes.
- `fd737.act(action)`: does one thing, then returns `describe()`. Bad actions return `{ error }` saying what is allowed.
  - `{ switch: 'elec.bat', value: 'ON' }`
  - `{ press: 'mcp.lnav' }` (also `toga`, `apDisconnect`, `atDisconnect`)
  - `{ mcp: 'spd', value: 220 }`, `{ knob: 'hdg', delta: 10 }`
  - `{ flaps: 5 }`
  - `{ cdu: 'QAAL' }` types text; `{ cdu: ['INIT REF', 'LSKL2', 'EXEC'] }` presses keys
  - `{ click: 'sw:elec.bat' }` clicks the element with that `data-target`
  - `{ drill: 'powerUp', mode: 'learn' }`, `{ free: 'coldDark' }`
  - `{ send: 'clock', event: 'PAUSE' }` (shell machines: `overlay`, `session`, `clock`, `view`)
  - `{ hint: true }`, `{ wait: 5 }` (runs the sim 5 s, even when paused)
- `fd737.machines()`, `fd737.drills()`: the tables and the drill list.
- `fd737.step(dt)`: one frame by hand. `requestAnimationFrame` stops when the tab is hidden.

The page also shows state as attributes: `body[data-overlay|session|clock|view|drill|step|apu|flight|route|cdu-page]`, and `data-value` on every switch (`[data-target="sw:elec.bat"]`).

## Where things are

- `js/sim/aircraft.js`: systems, autoflight, motion. `tick(s, dt)` advances the sim.
- `js/sim/fmc.js`: route plans (`active`, `mod`), EXEC and ERASE.
- `js/cdu/cdu.js`: CDU pages; each page returns rows and line select key actions.
- `js/drills/drills.js`: drills. Each step has `text`, `hint`, `target` (a `data-target`) and `done(s, ui)`.
- `test/drills.test.js`: plays every drill to the end. Add a play-through when you add a drill.
- `js/drills/course.js`: one lesson per drill (brief, checklist). A new drill needs a `LESSONS` entry; `test/course.test.js` fails otherwise.
