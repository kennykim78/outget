import test from 'node:test';
import assert from 'node:assert/strict';
import { countPassCards, liveCheck, typePaths } from '../dev/live-check.mjs';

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
