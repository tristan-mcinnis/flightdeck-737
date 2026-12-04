// A tiny state-machine helper. Each machine is a plain table:
//
//   machine({
//     id: 'apu',
//     initial: 'off',
//     states: {
//       off:      { on: { START: { target: 'starting', guard: (ctx) => ctx.dc } } },
//       starting: { on: { STARTED: 'running', STOP: 'cooling' } },
//     },
//   })
//
// next(state, event, ctx) returns the target state or null when the event
// is not allowed. events(state, ctx) lists the events allowed now. Machines
// register themselves so docs, tests and agents can list every one.

const REGISTRY = new Map();

export function machine(def) {
  if (!def.states[def.initial]) throw new Error(`${def.id}: initial state ${def.initial} missing`);
  for (const [name, st] of Object.entries(def.states)) {
    for (const [ev, t] of Object.entries(st.on || {})) {
      const target = typeof t === 'string' ? t : t.target;
      if (!def.states[target]) throw new Error(`${def.id}: ${name} --${ev}--> ${target} is not a state`);
    }
  }
  const m = {
    id: def.id,
    initial: def.initial,
    def,
    states: Object.keys(def.states),
    next(state, event, ctx) {
      const t = def.states[state]?.on?.[event];
      if (!t) return null;
      if (typeof t === 'string') return t;
      if (t.guard && !t.guard(ctx)) return null;
      return t.target;
    },
    events(state, ctx) {
      return Object.keys(def.states[state]?.on || {}).filter((ev) => m.next(state, ev, ctx) != null);
    },
    describe(state) {
      return { id: def.id, state, label: def.states[state]?.label ?? state, events: Object.keys(def.states[state]?.on || {}) };
    },
  };
  REGISTRY.set(def.id, m);
  return m;
}

// Apply an event to holder[key]. Returns true when the state changed.
// onChange(from, to) runs after the change (for logging or side effects).
export function send(m, holder, key, event, ctx, onChange) {
  const from = holder[key];
  const to = m.next(from, event, ctx);
  if (to == null || to === from) return false;
  holder[key] = to;
  if (onChange) onChange(from, to, event);
  return true;
}

export const allMachines = () => [...REGISTRY.values()];

// Markdown table of every transition, for docs.
export function transitionTable(m) {
  const rows = [];
  for (const [name, st] of Object.entries(m.def.states)) {
    for (const [ev, t] of Object.entries(st.on || {})) {
      rows.push(`| ${name} | ${ev} | ${typeof t === 'string' ? t : t.target} | ${typeof t === 'string' ? '' : t.note ?? (t.guard ? 'guarded' : '')} |`);
    }
  }
  return [`| from | event | to | condition |`, `|---|---|---|---|`, ...rows].join('\n');
}
