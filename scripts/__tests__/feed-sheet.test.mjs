import assert from 'node:assert/strict';
import { test } from 'node:test';
import { sheetCells } from '../dev/feed-sheet.mjs';

const row = (animalTypeId, supplyItemId, photo) => ({ animalTypeId, supplyItemId, title: 't', imageUrl: `https://ae01.alicdn.com/kf/${photo}.jpg` });

test('같은 품목·사진은 한 칸, 동물별 행 키는 모두 남는다', () => {
  const cells = sheetCells([row('b', 'wheel', 'P1'), row('a', 'cage', 'P1'), row('c', 'wheel', 'P1')]);
  assert.deepEqual(cells.map((c) => c.keys), [['a|cage|P1.jpg'], ['b|wheel|P1.jpg', 'c|wheel|P1.jpg']]);
});

test('이미 아는 행은 빠진다', () => {
  assert.deepEqual(sheetCells([row('a', 'cage', 'P1')], new Set(['a|cage|P1.jpg'])), []);
});
