import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

test('billing settings UI keeps operational billing disabled and avoids floating-point math', () => {
  const src = readFileSync(new URL('billing-settings.tsx', import.meta.url), 'utf8');
  assert.match(src, /operational billing disabled/i);
  assert.match(src, /AccessReauthPrompt/);
  assert.match(src, /Restore organization inheritance/);
  assert.match(src, /Isolated non-operational simulation/);
  assert.match(src, /Q08\/Q09/);
  assert.ok(!/parseFloat|Number\(.*simAmount/.test(src), 'Sample decimal amounts must never pass through JS float parsing');
  assert.ok(!/202[6-9]-\d{2}-\d{2}/.test(src), 'No hardcoded dates in production component');
});
