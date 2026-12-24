// 362 N12 — feed output rules (cases split over three files; setup in fixtures/feed-output-scan.ts).
import { describe, expect, it } from 'vitest';
import { buildSite } from '../prerender/site.js';
import { imp, seed, GEN, GEN_MS, H, G, opt, row, ROWS, scanBuilt, edit, T_FULL, HOME_FULL, type Popular } from './fixtures/feed-output-scan.js';

describe('N12 피드 산출물 — 몰 레일·인기순(C11-FEED-OUT)', () => {
  // 380 S2: 몰 카드는 「몰에 올라온 상품」 레일에만, 그 레일은 운영자 확인 레일 뒤.
  const HOME = 'hamster/golden/index.feed.html';
  const sectionOf = (s: string, id: string): string => new RegExp(`<section[^>]*data-ws-section="${id}"[\\s\\S]*?</section>`).exec(s)?.[0] ?? '';
  it.each([
    ['몰 카드가 「기준에 맞는 준비물」 레일 안', (s: string) => s.replace('data-ws-section="mall"', 'data-ws-section="products"'), /레일 밖/],
    // 실시드엔 운영자 상품 0 — 몰 레일 뒤에 운영자 레일을 심어 순서 뒤집힘을 만든다.
    ['몰 레일이 운영자 레일보다 앞', (s: string) => s.replace(sectionOf(s, 'mall'), `${sectionOf(s, 'mall')}\n<section data-ws-section="products"><ul class="ws-products"></ul></section>`), /레일보다 앞/],
    ['몰 레일 안 운영자 카드', (s: string) => s.replace(sectionOf(s, 'mall'), sectionOf(s, 'mall').replace('<li class="ws-feed-card"', '<li class="ws-product"></li><li class="ws-feed-card"')), /몰 레일 안 운영자/],
  ])('%s → C11-FEED-OUT', (_n, f, msg) => {
    const r = scanBuilt(GEN_MS + H, edit(HOME, f));
    expect(r.some((x) => x.rule === 'C11-FEED-OUT' && msg.test(x.message)), JSON.stringify(r)).toBe(true);
  });

  // 380 S3: 「많이 찾는 상품」은 인기순 확인 sort 허용 목록(지금 빔)이 있을 때만.
  it('FEED_POPULAR_SORTS 스캐너 = feed-types.ts(빈 목록)', async () => {
    const ft = await import('../engine/feed-types.js');
    const s = (await imp<{ FEED_POPULAR_SORTS: unknown }>('scripts/lib/rules-affiliate.mjs')).FEED_POPULAR_SORTS;
    expect(s).toEqual(ft.FEED_POPULAR_SORTS);
    expect(s).toEqual({ COUPANG: [], ALIEXPRESS: [] });
  });
  it.each([
    ['L4 제목이 「많이 찾는 상품」', T_FULL, (s: string) => s.replace(/(<h3 id="ws-feed-title"[^>]*>)[^<]*/, '$1많이 찾는 상품')],
    ['피드 JSON popular', 'hamster/golden/feed/wheel.json', (s: string) => s.replace('"rows":', '"popular":true,"rows":')],
  ])('%s(허용 목록 빔) → C11-FEED-OUT', (_n, file, f) => {
    const r = scanBuilt(GEN_MS + H, edit(file, f));
    expect(r.some((x) => x.rule === 'C11-FEED-OUT' && /인기순/.test(x.message)), JSON.stringify(r)).toBe(true);
  });
  it('허용 값 주입(빌드·스캐너 동일) — 「많이 찾는 상품」 빌드가 FAIL 0, 스캐너만 비면 FAIL', () => {
    const list: Popular = { COUPANG: ['S'], ALIEXPRESS: [] };
    let h3 = '';
    expect(scanBuilt(GEN_MS + H, (f) => (h3 = f.get(T_FULL) as string), { build: list, scan: list })).toEqual([]);
    expect(h3).toContain('>많이 찾는 상품</h3>');
    expect(scanBuilt(GEN_MS + H, () => {}, { build: list }).some((x) => /인기순/.test(x.message))).toBe(true);
  });

  it('홈 변형 피드 카드 0 유지(홈 기본 파일 피드 없음)', () => {
    const b = buildSite(seed, { ...opt(), productFeed: { rows: ROWS, generatedAt: GEN, buildAtMs: GEN_MS + H, isTitleBanned: () => false } });
    expect(b.files.get('index.html') ?? '').not.toContain('ws-feed-card');
    void HOME_FULL;
  });
});

describe('미확인 추천 홈 레일 카드(불변식 3 개정 12/15)', () => {
  const rows = [...ROWS, row(G, 'cage', '햄스터 케이지')];
  const card = (s: string): string => /<li class="ws-feed-card" data-ws-item="cage"[\s\S]*?<\/li>/.exec(s)?.[0] ?? '';
  const onCard = (f: (c: string) => string) => edit('hamster/golden/index.feed.html', (s) => s.replace(card(s), () => f(card(s))));

  it('통과 카드 뒤에 「규격 미확인」 카드 — 안내 한 줄, 통과·충족 낱말과 규격 줄 0, 두 스캐너 FAIL 0', () => {
    let home = '';
    expect(scanBuilt(GEN_MS + H, (f) => { home = f.get('hamster/golden/index.feed.html') ?? ''; }, { rows })).toEqual([]);
    const c = card(home);
    expect(c).toContain('ws-feed-badge--check');
    expect(c).toContain('규격 미확인');
    expect(c).toContain('몰에서 규격을 확인해 주세요');
    expect(c).not.toMatch(/○|통과|충족|기준에 맞|ws-feed-spec/);
    expect(home.indexOf('data-ws-item="wheel"')).toBeLessThan(home.indexOf('data-ws-item="cage"'));
  });

  it.each([
    ['안내 줄 삭제', (c: string) => c.replace(/<p[^>]*ws-feed-unknown[^>]*>[^<]*<\/p>\n?/, '')],
    ['통과 배지로 바꿈', (c: string) => c.replace(/<span class="ws-t-label ws-feed-badge ws-feed-badge--check">[\s\S]*?규격 미확인<\/span>/, '<span class="ws-t-label ws-feed-badge ws-feed-badge--listed">표기 규격 통과</span>').replace(/<p[^>]*ws-feed-unknown[^>]*>[^<]*<\/p>\n?/, '')],
  ])('%s → FAIL', (_n, f) => {
    const r = scanBuilt(GEN_MS + H, onCard(f), { rows });
    expect(r.some((x) => x.rule.startsWith('C11-FEED-OUT')), JSON.stringify(r)).toBe(true);
  });
});
