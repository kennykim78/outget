// 362 N12 — feed output rules (cases split over three files; setup in fixtures/feed-output-scan.ts).
import { describe, expect, it } from 'vitest';
import { imp, GEN_MS, H, scanBuilt, edit, T_FULL, T_NP } from './fixtures/feed-output-scan.js';

describe('N12 피드 산출물 — 제목의 가격·날짜(C11-FEED-OUT)', () => {
  // 373 D2: 제목에 섞인 가격·날짜 — 엔진이 버리지만, 산출물에 남으면 스캐너가 따로 FAIL(noprice HTML 블록·피드 제목·피드 JSON title).
  it.each([
    ['noprice HTML 피드 제목에 가격', T_NP, (s: string) => s.replace(/(<p class="ws-t-cta ws-feed-title">)/, '$1 12,900원 ')],
    ['noprice HTML 피드 제목에 날짜', T_NP, (s: string) => s.replace(/(<p class="ws-t-cta ws-feed-title">)/, '$1 11월 20일 입고 ')],
    ['full HTML 피드 제목에 KRW', T_FULL, (s: string) => s.replace(/(<p class="ws-t-cta ws-feed-title">)/, '$1 KRW 12900 ')],
    ['374 noprice HTML 피드 제목에 뒤붙은 ₩', T_NP, (s: string) => s.replace(/(<p class="ws-t-cta ws-feed-title">[^<]*)/, '$1 12,900 ₩')],
    ['374 noprice HTML 피드 제목에 11.20 입고', T_NP, (s: string) => s.replace(/(<p class="ws-t-cta ws-feed-title">[^<]*)/, '$1 11.20 입고')],
  ])('%s → C11-FEED-OUT', (_n, file, f) => {
    const r = scanBuilt(file === T_NP ? GEN_MS + 80 * H : GEN_MS + H, edit(file, f));
    expect(r.some((x) => x.rule === 'C11-FEED-OUT' && /가격·날짜/.test(x.message)), JSON.stringify(r)).toBe(true);
  });
  it('noprice 피드 JSON title 에 가격 → C11-FEED-OUT', () => {
    const r = scanBuilt(GEN_MS + 80 * H, edit('hamster/golden/feed/wheel.noprice.json', (s) => s.replace('"title":"햄스터', '"title":"₩12,900 햄스터')));
    expect(r.some((x) => x.rule === 'C11-FEED-OUT' && /가격·날짜/.test(x.message)), JSON.stringify(r)).toBe(true);
  });
  it.each([['12,900 ₩'], ['11.20 입고']])('374 noprice 피드 JSON title 끝에 %s → C11-FEED-OUT', (tail) => {
    const r = scanBuilt(GEN_MS + 80 * H, edit('hamster/golden/feed/wheel.noprice.json', (s) => s.replace('"title":"햄스터 쳇바퀴 30cm 통면', `"title":"햄스터 쳇바퀴 30cm 통면 ${tail}`)));
    expect(r.some((x) => x.rule === 'C11-FEED-OUT' && /가격·날짜/.test(x.message)), JSON.stringify(r)).toBe(true);
  });
  it('FEED_TITLE_PRICE_DATE 스캐너 = feed-types.ts(source·flags)', async () => {
    const ft = await import('../engine/feed-types.js');
    const a = (await imp<{ FEED_TITLE_PRICE_DATE: RegExp }>('scripts/lib/rules-affiliate.mjs')).FEED_TITLE_PRICE_DATE;
    expect(a.source).toBe(ft.FEED_TITLE_PRICE_DATE.source);
    expect(a.flags).toBe(ft.FEED_TITLE_PRICE_DATE.flags);
  });
});
