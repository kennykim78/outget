import assert from 'node:assert/strict';
import test from 'node:test';
import { buildDaily, kstDay, previousDay } from '../dev/daily-report.mjs';

test('days are cut in KST', () => {
  assert.equal(kstDay('2026-12-16T15:00:00Z'), '2026-12-17');
  assert.equal(kstDay('2026-12-16T14:59:59Z'), '2026-12-16');
  assert.equal(previousDay('2027-01-01'), '2026-12-31');
});

test('draft keeps only the previous day and caps today at 3', () => {
  const text = buildDaily({
    date: '2026-12-18',
    merged: [
      { number: 1, title: 'a', mergedAt: '2026-12-17T03:00:00Z' },
      { number: 2, title: 'old', mergedAt: '2026-12-15T03:00:00Z' },
    ],
    deploys: [{ conclusion: 'success', createdAt: '2026-12-17T04:38:28Z', headSha: '325da92311180a23' }],
    open: [{ number: 3, title: 'b', isDraft: true }],
    today: ['x', 'y', 'z', 'w'],
  });
  assert.match(text, /^## DAILY 2026-12-18\n- Done 2026-12-17:\n {2}- merged #1 a\n {2}- deploy success 325da923\n/);
  assert.doesNotMatch(text, /old|- w$/m);
  assert.match(text, /Blockers:\n {2}- open PR #3 \(draft\) b$/);
});

test('empty inputs still give every heading', () => {
  const text = buildDaily({ date: '2026-12-18', merged: [], deploys: [], open: [] });
  assert.match(text, /nothing merged or deployed[\s\S]*TODO[\s\S]*none$/);
});
