import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildReview, FEED_PRICE_HOURS, FEED_BLOCK_HOURS } from '../dev/feed-review.mjs';

const row = (animalTypeId, supplyItemId, title, fetchedAt, rank = 1) => ({ animalTypeId, supplyItemId, title, fetchedAt, rank });
const AT = '2026-12-10T09:00:00+09:00';
const NOW = Date.parse('2026-12-11T09:00:00+09:00');

test('hour limits match the engine', () => {
  const src = readFileSync(new URL('../../server/src/engine/feed-types.ts', import.meta.url), 'utf8');
  assert.equal(Number(/FEED_PRICE_HOURS = (\d+)/.exec(src)[1]), FEED_PRICE_HOURS);
  assert.equal(Number(/FEED_BLOCK_HOURS = (\d+)/.exec(src)[1]), FEED_BLOCK_HOURS);
});

test('rows are grouped by animal and item in rank order', () => {
  const out = buildReview({ generatedAt: AT, rows: [row('a', 'wheel', 'second', AT, 2), row('a', 'cage', 'box', AT), row('a', 'wheel', 'first', AT, 1)] }, NOW);
  assert.match(out, /## a \/ cage \(1\)\n- \[ \] box\n\n## a \/ wheel \(2\)\n- \[ \] first\n- \[ \] second/);
});

test('age is counted from the oldest time in the file', () => {
  const old = '2026-12-07T09:00:00+09:00';
  const out = buildReview({ generatedAt: AT, rows: [row('a', 'cage', 'box', old)] }, NOW);
  assert.match(out, /Age: 96 h/);
  assert.match(out, /prices HIDDEN/);
  assert.match(out, /block shown \(72 h left\)/);
});

test('an old file loses the whole block', () => {
  const old = '2026-12-01T09:00:00+09:00';
  assert.match(buildReview({ generatedAt: old, rows: [row('a', 'cage', 'box', old)] }, NOW), /block REMOVED/);
});

test('an empty file says so', () => {
  assert.match(buildReview({ generatedAt: null, rows: [] }, NOW), /No rows/);
});
