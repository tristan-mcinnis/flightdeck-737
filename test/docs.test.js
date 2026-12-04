// docs/state-machines.md must match the machine tables.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { render } from '../scripts/docs.mjs';

test('docs/state-machines.md is up to date (run npm run docs)', () => {
  assert.equal(readFileSync(new URL('../docs/state-machines.md', import.meta.url), 'utf8'), render());
});
