import test from 'node:test';
import assert from 'node:assert/strict';
import { countPassCards, feedCheck, launchCheck, liveCheck, typePaths } from '../dev/live-check.mjs';

const SITE = 'https://example.test';
const MAP = ['/', '/vet', '/hamster/dwarf', '/hamster/dwarf/check/cage', '/gerbil', '/gerbil/check/cage']
  .map((p) => `<url><loc>${SITE}${p}</loc></url>`).join('');

test('종 경로는 /check/ 자식이 있는 주소', () => {
  assert.deepEqual(typePaths(MAP), ['/gerbil', '/hamster/dwarf']);
});

test('상품 카드 수는 본문만 센다(script 안 제외)', () => {
  assert.equal(countPassCards('<p>○ 기준 충족</p><script>"○ 기준 충족"</script><p><span aria-hidden="true">○</span> 기준 충족</p>'), 2);
});

test('health·홈 날짜·종별 카드 수를 돌려주고 실패를 표시한다', async () => {
  const pages = { '/health': 'ok', '/': '', '/sitemap.xml': MAP, '/hamster/dwarf': '<p>○ 기준 충족</p>' };
  const fetch = async (url) => {
    const p = new URL(url).pathname;
    return { status: p in pages ? 200 : 404, text: async () => pages[p] ?? '', headers: { get: () => 'Thu, 17 Dec 2026 01:27:24 GMT' } };
  };
  const r = await liveCheck(SITE, fetch);
  assert.equal(r.health, 200);
  assert.equal(r.pageDate, 'Thu, 17 Dec 2026 01:27:24 GMT');
  assert.deepEqual(r.types, [{ path: '/gerbil', status: 404, cards: 0 }, { path: '/hamster/dwarf', status: 200, cards: 1 }]);
  assert.equal(r.ok, false);
});

const res = (status, body = '', headers = {}) => ({ status, text: async () => body, headers: { get: (k) => headers[k.toLowerCase()] ?? null } });
const site = (pages, headers = {}) => async (url) => {
  const p = new URL(url).pathname;
  return p in pages ? res(200, pages[p], headers) : res(404);
};
const PUBLIC = {
  '/robots.txt': `User-agent: *\nAllow: /\nSitemap: ${SITE}/sitemap.xml\n`,
  '/sitemap.xml': MAP,
  '/privacy': 'policy',
  '/gerbil/check/cage': '<p>알리익스프레스 제휴 링크예요. 구매가 이루어지면 위드스몰이 수수료를 받아요.</p><a href="https://s.click.aliexpress.com/e/_a">x</a>',
};

test('출시 확인: 색인 열림·처리방침·고지와 상품 링크가 있으면 통과', async () => {
  const r = await launchCheck(SITE, site(PUBLIC));
  assert.deepEqual(r, { noindex: false, sitemapLine: true, blocked: false, privacy: 200, feedPage: '/gerbil/check/cage', ok: true });
});

test('출시 확인: noindex 헤더·전체 차단·고지 없음은 실패', async () => {
  assert.equal((await launchCheck(SITE, site(PUBLIC, { 'x-robots-tag': 'noindex' }))).ok, false);
  assert.equal((await launchCheck(SITE, site({ ...PUBLIC, '/robots.txt': 'User-agent: *\nDisallow: /\n' }))).blocked, true);
  const r = await launchCheck(SITE, site({ ...PUBLIC, '/gerbil/check/cage': '<p>no rows</p>' }));
  assert.equal(r.feedPage, null);
  assert.equal(r.ok, false);
});

const FEED_PAGE = (stage, line) =>
  `<p>${line}</p><script>{"feed":{"v":1,"stage":"${stage}","freshMs":1797984142000,"priceCheckedOn":"2026-12-23","items":["cage"]}}</script>`;
const PRICE = '<b>7,640원</b> · 12월 23일 확인';

test('피드 확인: 가격 줄·확인일·숨는 시각', async () => {
  const get = site({ '/p': FEED_PAGE('full', PRICE) });
  const r = await feedCheck(SITE, '/p', null, get);
  assert.deepEqual(r, { stage: 'full', checkedOn: '2026-12-23', prices: 1, priceUntil: '2026-12-26T00:02:22.000Z', ok: true });
  assert.equal((await feedCheck(SITE, '/p', '2026-12-23', get)).ok, true);
});

test('피드 확인: 옛 확인일·가격 숨김·가격 줄 없음·페이지 없음은 실패', async () => {
  assert.equal((await feedCheck(SITE, '/p', '2026-12-25', site({ '/p': FEED_PAGE('full', PRICE) }))).ok, false);
  assert.equal((await feedCheck(SITE, '/p', null, site({ '/p': FEED_PAGE('noprice', PRICE) }))).ok, false);
  assert.equal((await feedCheck(SITE, '/p', null, site({ '/p': FEED_PAGE('full', '') }))).ok, false);
  assert.equal((await feedCheck(SITE, null)).ok, false);
});
