// 알리 피드 검색어 영문화 — 한글 검색어는 무관 상품이 온다(12/15 관찰). API 에 보내는 검색어만 영문이고 행 keyword 는 그대로.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { feedQueryEn } from '../lib/feed-query-en.mjs';
import { FEED_EXCLUDED_CATEGORIES, generateFeeds } from '../dev/gen-product-feed.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const seed = (n) => JSON.parse(readFileSync(join(ROOT, 'server', 'seed', n), 'utf8'));
const list = (d) => (Array.isArray(d) ? d : Object.values(d).find(Array.isArray));

test('시드의 모든 동물 × 피드 대상 품목(FOOD·HEALTH 제외)에 영문 검색어가 있다', () => {
  const animals = list(seed('animal-types.json'));
  const items = list(seed('supply-items.json')).filter((i) => !FEED_EXCLUDED_CATEGORIES.has(i.category));
  assert.ok(animals.length > 0 && items.length > 0);
  for (const at of animals) {
    for (const i of items) assert.match(feedQueryEn(at.id, i.id) ?? '', /^[a-z][a-z ]+[a-z]$/, `${at.id}/${i.id}`);
  }
});

test('동물 말·12/15 시험 호출로 고른 검색어', () => {
  assert.equal(feedQueryEn('hamster-golden', 'wheel'), 'hamster wheel');
  assert.equal(feedQueryEn('gerbil-mongolian', 'wheel'), 'hamster wheel');
  assert.equal(feedQueryEn('hamster-golden', 'cage'), 'large hamster cage');
  assert.equal(feedQueryEn('budgie', 'bird-cage'), 'large bird cage');
  assert.equal(feedQueryEn('budgie', 'carrier'), 'bird travel cage');
  assert.equal(feedQueryEn('guinea-pig', 'thermo'), 'pet thermometer hygrometer');
  assert.equal(feedQueryEn('guinea-pig', 'hideout'), 'guinea pig hideout');
  assert.equal(feedQueryEn('hamster-golden', 'bedding'), 'paper bedding for small animals');
  assert.equal(feedQueryEn('guinea-pig', 'bedding'), 'paper bedding for small animals');
  assert.equal(feedQueryEn('hamster-golden', 'carrier'), 'hamster travel cage');
  assert.equal(feedQueryEn('guinea-pig', 'playpen'), 'guinea pig playpen fence');
  assert.equal(feedQueryEn('budgie', 'water'), 'bird water dispenser');
  assert.equal(feedQueryEn('hamster-golden', 'sand-bath'), 'hamster sand bath powder');
  assert.equal(feedQueryEn('guinea-pig', 'cage'), 'guinea pig cage indoor habitat');
  assert.equal(feedQueryEn('guinea-pig', 'carrier'), 'guinea pig carrier bag');
  assert.equal(feedQueryEn('sun-conure', 'bird-cage'), 'large parrot cage');
});

test('모르는 동물·품목은 null(추측 0, 프로토타입 키 포함)', () => {
  assert.equal(feedQueryEn('ferret', 'wheel'), null);
  assert.equal(feedQueryEn('hamster-golden', 'nope'), null);
  assert.equal(feedQueryEn('constructor', 'wheel'), null);
  assert.equal(feedQueryEn('hamster-golden', 'toString'), null);
});

test('generateFeeds queryFor: API 에는 영문, 행 keyword 는 그대로, 검색어 없으면 호출 0·건너뜀', async () => {
  const sent = [];
  const transport = async (req) => {
    sent.push(req.keyword);
    return { method: 'm', sort: 's', items: [{ product_title: 'x wheel 30cm', promotion_link: 'https://s.click.aliexpress.com/e/_Abcd1234', target_sale_price: '1000', target_sale_price_currency: 'KRW' }] };
  };
  const out = await generateFeeds({
    targets: [
      { animalTypeId: 'hamster-golden', supplyItemId: 'wheel', keyword: '골든햄스터 쳇바퀴' },
      { animalTypeId: 'hamster-golden', supplyItemId: 'nope', keyword: '골든햄스터 무엇' },
    ],
    env: { ALIEXPRESS_APP_KEY: 'k', ALIEXPRESS_APP_SECRET: 's', ALIEXPRESS_TRACKING_ID: 't' },
    transport,
    providers: ['ALIEXPRESS'],
    nowMs: 0,
    banned: JSON.parse(readFileSync(join(ROOT, 'server', 'src', 'seed', 'banned-words.json'), 'utf8')),
    existingTerms: { ALIEXPRESS: { checkedAt: '2026-11-23', displayFields: ['title', 'url', 'price'] } },
    queryFor: feedQueryEn,
  });
  assert.deepEqual(sent, ['hamster wheel']);
  assert.deepEqual(out.files[0].rows.map((r) => r.keyword), ['골든햄스터 쳇바퀴']);
  assert.match(out.errors.join('\n'), /hamster-golden\/nope 영문 검색어 없음/);
});

test('generateFeeds titleDrop: 품목을 함께 받고, 뺀 행의 자리는 다음 결과로 채운다', async () => {
  const limits = [];
  const item = (title, n) => ({ product_title: title, promotion_link: `https://s.click.aliexpress.com/e/_Abcd123${n}`, target_sale_price: '1000', target_sale_price_currency: 'KRW' });
  const transport = async (req) => {
    limits.push(req.limit);
    return { method: 'm', sort: 's', items: [...Array.from({ length: 5 }, (_, n) => item('tub', n)), ...Array.from({ length: 12 }, (_, n) => item('sand', n))] };
  };
  const out = await generateFeeds({
    targets: [{ animalTypeId: 'hamster-golden', supplyItemId: 'sand-bath', keyword: '골든햄스터 목욕 모래' }],
    env: { ALIEXPRESS_APP_KEY: 'k', ALIEXPRESS_APP_SECRET: 's', ALIEXPRESS_TRACKING_ID: 't' },
    transport,
    providers: ['ALIEXPRESS'],
    nowMs: 0,
    banned: JSON.parse(readFileSync(join(ROOT, 'server', 'src', 'seed', 'banned-words.json'), 'utf8')),
    existingTerms: { ALIEXPRESS: { checkedAt: '2026-11-23', displayFields: ['title', 'url', 'price'] } },
    searchLimit: 30,
    titleDrop: (title, t) => t.supplyItemId === 'sand-bath' && title === 'tub',
    queryFor: feedQueryEn,
  });
  assert.deepEqual(limits, [30]);
  assert.deepEqual(out.files[0].rows.map((r) => [r.rank, r.title]), Array.from({ length: 10 }, (_, n) => [n + 1, 'sand']));
});
