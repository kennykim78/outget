import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { diffFeed, formatDiff, rowKey } from '../dev/feed-diff.mjs';

const row = (img, over = {}) => ({ animalTypeId: 'a', supplyItemId: 'cage', price: 1000, title: `t ${img}`, url: `https://x/${Math.random()}`, imageUrl: `https://h/kf/${img}`, ...over });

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

test('an animal/item that lost all or over half of its visible rows is reported, and so are rows without a price', () => {
  const base = { rows: ['1', '2', '3', '4'].flatMap((n) => [row(`${n}.jpg`), row(`${n}.jpg`, { supplyItemId: 'wheel' }), row(`${n}.jpg`, { supplyItemId: 'hay' })]) };
  const rows = [row('1.jpg'), row('1.jpg', { supplyItemId: 'hay' }), row('2.jpg', { supplyItemId: 'hay', price: undefined })];
  const res = diffFeed({ rows }, base, []);
  assert.deepEqual(res.lost, [{ slot: 'a|wheel', before: 4, after: 0 }, { slot: 'a|cage', before: 4, after: 1 }]);
  const lines = formatDiff(res).trim().split('\n').slice(1);
  assert.deepEqual(lines, ['WARNING a|wheel: 4 rows before, 0 now', 'WARNING a|cage: 4 rows before, 1 now', 'WARNING 1 rows without a price']);
  // 제목 규칙이 숨기는 행은 양쪽 모두 세지 않는다.
  assert.deepEqual(diffFeed({ rows: [] }, base, [], () => true).lost, []);
});

test('the live feed against itself gives no warning', () => {
  const live = JSON.parse(readFileSync(new URL('../../server/product-feed/aliexpress.json', import.meta.url), 'utf8'));
  assert.doesNotMatch(formatDiff(diffFeed(live, live, [])), /WARNING/);
});

test('rows of an animal without products on the site are left out, and all come back for checking once it is shown', () => {
  const rows = [row('1.jpg'), row('2.jpg', { animalTypeId: 'gi' }), row('3.jpg', { animalTypeId: 'gi' })];
  const base = { rows: [row('1.jpg'), row('2.jpg', { animalTypeId: 'gi' })] };
  const res = diffFeed({ rows }, base, [], undefined, (r) => r.animalTypeId === 'gi');
  assert.deepEqual([res.clean.rows.length, res.unshown, res.removed, res.fresh.length, res.lost.length], [1, 2, 0, 0, 0]);
  assert.match(formatDiff(res), /\nLeft out: 2 rows of animals/);
  const later = diffFeed({ rows }, res.clean, []);
  assert.deepEqual(later.fresh.map((r) => r.title), ['t 2.jpg', 't 3.jpg']);
});
