// The overhead layout places every overhead switch exactly once, and every
// drill target has a place in words for the step card.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { OVERHEAD } from '../js/sim/controls.js';
import { FORWARD, AFT, whereIs } from '../js/ui/overhead.js';
import { DRILLS } from '../js/drills/drills.js';

test('overhead layout: every switch placed once', () => {
  const placed = [...AFT, ...FORWARD].flatMap((p) => p.groups.flat().flatMap((g) => g.rows.flat())).filter((x) => !x.startsWith('#'));
  const ids = OVERHEAD.flatMap((p) => p.rows.flat().map((c) => c.id));
  assert.deepEqual([...placed].sort(), [...ids].sort());
});

test('every drill step target has a place', () => {
  for (const d of DRILLS) for (const st of d.steps) if (st.target) assert.ok(whereIs(st.target), `${d.id}: ${st.target}`);
});
