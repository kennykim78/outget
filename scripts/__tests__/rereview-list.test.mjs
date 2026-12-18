import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { STALE_DAYS, dueRows, readSeed } from '../dev/rereview-list.mjs';

const seed = {
  'a.json': [
    { id: 'v', reviewStatus: 'VERIFIED', verifiedAt: '2026-11-16', source: [{ url: 'https://example.org/a' }] },
    { id: 'g', reviewStatus: 'GENERAL_INFO', draftedAt: '2026-11-23' },
    { id: 'd', reviewStatus: 'DRAFT' },
  ],
  'b.json': [{ id: 't', reviewStatus: 'DRAFT', references: [{ checkedAt: '2026-12-01' }, { checkedAt: '2026-11-22' }] }],
};

test('마지막 노출일 = 기준일 + 180일, 기간 안만 빠른 순', () => {
  const rows = dueRows(seed, { now: '2027-04-10', within: 40 });
  assert.deepEqual(rows.map((r) => [r.id, r.lastShown, r.daysLeft]), [['v', '2027-05-15', 35]]);
  assert.deepEqual(rows[0].sources, ['https://example.org/a']);
  const all = dueRows(seed, { now: '2027-04-10', within: 90 });
  assert.deepEqual(all.map((r) => r.id), ['v', 't', 'g']);
  assert.equal(all[1].lastShown, '2027-05-21'); // 가장 오래된 checkedAt 기준
});

test('이미 지난 행도 남긴다', () => {
  assert.equal(dueRows(seed, { now: '2027-06-01', within: 0 }).find((r) => r.id === 'v').daysLeft, -17);
});

test('STALE_DAYS 는 엔진 값과 같고, 실시드의 첫 만료는 문서와 같다', () => {
  const domain = readFileSync(new URL('../../server/src/engine/domain.ts', import.meta.url), 'utf8');
  assert.match(domain, new RegExp(`STALE_DAYS = ${STALE_DAYS}\\b`));
  assert.equal(dueRows(readSeed(), { now: '2026-12-18', within: 400 })[0].lastShown, '2027-04-25');
});
