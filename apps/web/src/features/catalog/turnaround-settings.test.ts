import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

test('turnaround settings UI exposes inheritance hierarchy without inventing calendars or SLA math', () => {
  const src = readFileSync(new URL('turnaround-settings.tsx', import.meta.url), 'utf8');
  assert.match(src, /Test draft → Permitted branch override → Organization default → Unresolved/);
  assert.match(src, /Restore organization inheritance/);
  assert.match(src, /No working-day calendars, holidays, clinical urgency rules, or SLA calculations are active/);
  assert.ok(!/202[6-9]-\d{2}-\d{2}/.test(src), 'No hardcoded dates in production component');
});
