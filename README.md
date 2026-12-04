# Flightdeck 737

A browser game for practising 737 cockpit procedures before you load a flight simulator. It has the switches, buttons and flight plan computer, but no scenery and no real flight physics. It runs on a Mac with no install.

## Play it

Open https://tristan-mcinnis.github.io/flightdeck-737/ in a desktop browser. Nothing to install.

## Run it locally

```bash
npm start
```

Then open http://localhost:5737. (`npm start` runs `serve.py`, a static server that turns off browser caching so you always see the latest files.)

## What is in it

- **Pilot's eye view.** The cockpit is drawn in 3D from the captain's seat: the overhead above you, the windshield, the glareshield and displays, the pedestal below. Look up, forward or down with `1` `2` `3`, the arrow keys, the buttons in the corner or the map in the top bar. The part you look at faces you flat, so every control can be clicked; the rest stays around it at its angle. In Learn mode the camera turns to the next control.
- **Overhead panel.** Drawn as a scaled replica of the 737NG overhead, with the panels where they are in the aircraft (aft overhead with the IRS, forward overhead P5).
- **Windshield.** A photo backdrop out of the window (made-up scenery): the gate, the runway, cruise above a cloud layer, or the ground on approach. It crossfades as you move between them, shifts with pitch, tilts with bank, pans with heading, and is tinted for your local time of day. There is a cloud layer at 6500 to 8500 ft.
- **Overhead systems.** Battery, APU, generators, IRS, fuel pumps, hydraulics, window and probe heat, signs, packs and bleeds, pressurization, engine start and lights. Annunciator lights react the way the real ones do: LOW PRESSURE, GEN OFF BUS, APU GEN OFF BUS, ALIGN, START VALVE OPEN.
- **MCP.** F/D, A/T ARM, N1, SPEED, VNAV, LVL CHG, HDG SEL, LNAV, VOR LOC, APP, ALT HOLD, V/S, ALT INTV, SPD INTV, CMD A/B and the disengage bar. Click a window to type a value, or scroll on it.
- **CDU.** IDENT, POS INIT, RTE (origin, destination, runway, airways), DEP/ARR, LEGS (direct-to, discontinuities, constraints), PERF INIT, N1 LIMIT, TAKEOFF REF, APPROACH REF, CLB, CRZ, DES and PROG. It uses MOD and EXEC like the real unit. Click the CDU, then type on your keyboard.
- **Main panel.** Laid out like the flight deck: the MCP on the glareshield, the displays and the center panel (gear lever, gear lights, autobrake, flap gauge) below it, then the CDU and the control stand.
- **Control stand.** Thrust levers you drag (TO/GA and A/T disconnect on the grips), speed brake, flap lever with placard speeds, start levers, parking brake, transponder and the A/P disconnect on the control wheel.
- **Displays.** A PFD with FMA, speed and altitude tapes, flap bugs and ILS deviation. An ND map (click it to change range). An engine display with N1 and EGT dials, N2, fuel flow, fuel, flaps and gear. Drawn at your screen's pixel density, so they stay sharp on Retina screens.
- **Sound.** Switch clicks, lever detents, a caution chime, a buzz on mistakes and a hum that follows the APU and engines. All made in the browser; `M` mutes.

## Course

The title screen is a course of eight lessons in three units: at the gate, takeoff and cruise, approach and landing. Lessons unlock in order (or tick "Unlock every lesson"). Your progress is saved in the browser.

Each lesson has:

- **A brief.** Why the flow exists, in a few sentences, plus the steps and the checklist you will read.
- **Two modes.** **Learn** lights up the next control. **Test** is timed and hides the steps; hints cost points. Your best Test score is saved.
- **Feedback in context.** A mistake (a hot start, a flap overspeed, a takeoff config warning) shows a callout next to the control, with what went wrong and why it matters.
- **A checklist after the flow.** Flow first, then read the checklist: click each line to call it. A line that is not in that state yet says CHECK.
- **A debrief.** Every step with its time, and each mistake on the step where it happened.

After lesson 7, **Full flight** chains the lessons gate to gate, QAAL to QBRK. The ground legs keep the aircraft as you left it; time skips cover the taxi, the climb and the descent.

1. Power up from cold and dark
2. Overhead preflight
3. Program the FMC
4. Engine start
5. Before takeoff and takeoff
6. ATC instructions in cruise (with optional spoken ATC)
7. ILS approach and landing
8. Go-around

**Free practice** loads a starting point (cold and dark, on the runway, cruise, approach and others) with no steps to follow.

Use 2× to 8× time on the slow parts. Keys: `1` overhead, `2` forward, `3` pedestal, arrow keys up and down, `T` TO/GA, `D` A/P disconnect, `G` gear, `F` / `Shift+F` flaps, space to pause, `M` sound. The sim stops while the menu is open, so the drill clock does not run behind it.

## How true to the real aircraft is it?

- **Procedures** are simplified from public 737NG normal procedures. They are not an airline's SOP. Check them against your simulator's checklist.
- **The airspace is invented**: QAAL (Alder Intl) to QBRK (Birch Field). The Q prefix is not assigned to any country, so no code clashes with a real airport.
- **Some timings are shortened.** The APU starts in about 20 s. The IRS aligns in about 30 s; the real one takes around 10 minutes.
- **The aircraft "flies the flight director."** With the F/D on, a simulated pilot follows the bars. With the autopilot on, the autopilot flies. The flight model only does enough to show what each mode does.
- **Not built yet:** HOLD and FIX pages, Mach and C/O behaviour, wind, engine failures and most non-normal procedures.

## Code

Plain ES modules with no build step and no dependencies.

- `js/core/`: the state machine helper (`machine.js`) and every state table (`machines.js`).
- `js/sim/`: aircraft state, systems and autoflight (`aircraft.js`), the FMC (`fmc.js`), the navigation data (`navdata.js`) and the switch list (`controls.js`).
- `js/cdu/cdu.js`: CDU pages and keys.
- `js/drills/`: drill steps, starting presets and the course (`course.js`: lesson briefs, checklists, unlocks, the full flight, mistake coaching, the debrief).
- `js/app/`: the app shell machines (`shell.js`) and the agent API (`agent.js`).
- `js/ui/`: shared cockpit hardware widgets (`hardware.js`: toggles, rotary knobs, levers, MCP knobs, lights, gauges), the overhead replica (`overhead.js`, layout table at the top), the flight deck map (`locator.js`), the MCP, center panel and pedestal (`panels.js`), CDU view, canvas displays, the windshield (`window.js`), the 3D camera (`camera.js`), sounds (`sound.js`), the title screen and the side panel (`side.js`).

### State machines

Twelve things in the app have a small set of states: the APU, each IRS, each engine, the flight phase, the FMC route, the CDU scratchpad, a drill run, its hint, the menu, the session, the sim clock and the cockpit view. Each one is a table in `js/core/machines.js`. Code changes them only by sending an event that the table allows. `docs/state-machines.md` lists every state and transition; it is generated with `npm run docs`, and a test fails if it is out of date.

### Driving it from code

In the browser console, `fd737.describe()` returns the current state as JSON: every machine, the drill step, the aircraft, the FMA, the MCP and the CDU screen. `fd737.act({ switch: 'elec.bat', value: 'ON' })` does one thing a pilot could do. `AGENTS.md` lists all actions.

Run the tests with:

```bash
npm test
```

### Windshield images

The four backdrops in `assets/exterior/` (`gate`, `runway`, `cruise`, `approach`) were made with an AI image model (OpenAI GPT Image 2) for this project in December 2026. They show no real airport, airline or aircraft. Each is cropped to 3:1 (2400x800) with the horizon level at 55% from the top, so they line up when one fades into the next, and saved as WebP. `js/ui/window.js` picks one from the aircraft state and draws it.

## License and disclaimer

MIT licensed (see `LICENSE`). Pull requests and issues are welcome.

This is a hobby trainer for flight-sim fans. It is not affiliated with or endorsed by Boeing, and it is not approved for real flight training. "737" and "737NG" are used only to say which aircraft the procedures follow.
