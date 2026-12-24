import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { diffFeed, formatDiff, rowKey } from '../dev/feed-diff.mjs';

const row = (img, over = {}) => ({ animalTypeId: 'a', supplyItemId: 'cage', title: `t ${img}`, url: `https://x/${Math.random()}`, imageUrl: `https://h/kf/${img}`, ...over });

test('dropped rows stay out, known rows are not listed again, new rows are', () => {
  const res = diffFeed({ v: 1, rows: [row('old.jpg'), row('bad.jpg'), row('new.jpg')] }, { rows: [row('old.jpg')] }, ['a|cage|bad.jpg']);
  assert.deepEqual(res.clean.rows.map((r) => r.title), ['t old.jpg', 't new.jpg']);
  assert.equal(res.clean.v, 1);
  assert.equal(res.removed, 1);
  assert.match(formatDiff(res), /^Rows: 2 kept, 1 removed by the drop list, 1 new[^\n]*\n- \[ \] a\|cage\|new\.jpg {2}t new\.jpg\n$/);
});

test('a drop holds only for its own animal and item', () => {
  const other = row('bad.jpg', { animalTypeId: 'b' });
  assert.equal(diffFeed({ rows: [other] }, { rows: [] }, ['a|cage|bad.jpg']).removed, 0);
});

test('rows the title rule hides are only counted; a photo rejected for another animal comes first', () => {
  const rows = [row('plain.jpg'), row('off.jpg'), row('bad.jpg', { animalTypeId: 'b' })];
  const res = diffFeed({ rows }, { rows: [] }, ['a|cage|bad.jpg'], (r) => r.title === 't off.jpg');
  assert.equal(res.clean.rows.length, 3);
  assert.equal(res.hidden, 1);
  const lines = formatDiff(res).trim().split('\n').slice(1);
  assert.deepEqual(lines, ['- [ ] b|cage|bad.jpg  (!) rejected for another animal: t bad.jpg', '- [ ] a|cage|plain.jpg  t plain.jpg']);
});

test('the live feed holds no dropped row, and the drop list has no duplicates', () => {
  const read = (p) => JSON.parse(readFileSync(new URL(p, import.meta.url), 'utf8'));
  const { drops } = read('../dev/feed-drops.json');
  assert.equal(new Set(drops).size, drops.length);
  const set = new Set(drops);
  assert.deepEqual(read('../../server/product-feed/aliexpress.json').rows.map(rowKey).filter((k) => set.has(k)), []);
});
