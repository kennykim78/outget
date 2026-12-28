// 362 N12 — feed output rules (cases split over three files; setup in fixtures/feed-output-scan.ts).
import { describe, expect, it } from 'vitest';
import { FEED_IMAGE_HOSTS, FEED_LINK_RE } from '../engine/providers.js';
import { aff, GEN_MS, H, ROWS, scanBuilt, edit, T_FULL, T_NP, HOME_FULL } from './fixtures/feed-output-scan.js';

describe('N12 스캐너 상수 = providers.ts', () => {
  it('FEED_LINK_RES·FEED_IMG_HOSTS 일치', () => {
    for (const p of ['COUPANG', 'ALIEXPRESS'] as const) {
      expect(aff.FEED_LINK_RES[p].source).toBe(FEED_LINK_RE[p].source);
      expect([...aff.FEED_IMG_HOSTS[p]]).toEqual([...FEED_IMAGE_HOSTS[p]]);
    }
  });
});

describe('N12 피드 산출물(C11-FEED-OUT·C2-PRICE·C8)', () => {
  it('full·noprice 실제 빌드 — 산출물 FAIL 0', () => {
    // 399 R-4: FAIL 0 이 빈 산출물이 아니라 실제 홈 몰 카드·L4 피드 행을 두 스캐너에 함께 통과시킨 결과인지 확인.
    const seen: boolean[] = [];
    const probe = (home: string, l4: string) => (f: Map<string, string>) => {
      seen.push(
        [...f].some(([k, v]) => k.endsWith(home) && v.includes('<li class="ws-feed-card"')),
        f.get(l4)?.includes('<li class="ws-feed-row') === true,
        f.has('feed-manifest.json'),
      );
    };
    expect(scanBuilt(GEN_MS + H, probe(HOME_FULL, T_FULL))).toEqual([]);
    expect(scanBuilt(GEN_MS + 80 * H, probe('index.feed-noprice.html', T_NP))).toEqual([]);
    expect(seen).toEqual([true, true, true, true, true, true]);
  });

  it.each([
    ['피드 카드 ○ 배지', T_FULL, (s: string) => s.replace('ws-feed-badge--', 'ws-badge ws-feed-badge--'), 'C11-FEED-OUT'],
    ['카드 표지 삭제', T_FULL, (s: string) => s.replace(/<span[^>]*data-ws-aff="card"[^>]*>[^<]*<\/span>/, ''), null],
    ['noprice 에 가격 줄', T_NP, (s: string) => s.replace(/(<li class="ws-feed-row[\s\S]*?)<\/li>/, '$1<p class="ws-feed-price">12,900원 · 11월 23일 확인</p></li>'), 'C11-FEED-OUT'],
    ['피드 밖 외부 img', T_FULL, (s: string) => s.replace('</main>', '<img src="https://ae01.alicdn.com/x.jpg" alt=""></main>'), 'C8'],
    ['ws-data 피드 밖 가격 키', T_FULL, (s: string) => s.replace('"route":{', '"route":{"price":1,'), 'C2-PRICE'],
  ])('%s → FAIL', (_n, file, f, rule) => {
    const at = file === T_NP ? GEN_MS + 80 * H : GEN_MS + H;
    const r = scanBuilt(at, edit(file, f));
    expect(r.length, JSON.stringify(r)).toBeGreaterThan(0);
    if (rule) expect(r.some((x) => x.rule.startsWith(rule)), JSON.stringify(r)).toBe(true);
  });

  it('기본 파일에 피드 블록 이식 → C11-FEED-OUT', () => {
    const r = scanBuilt(GEN_MS + H, (files) => {
      const v = files.get(T_FULL) as string;
      const sec = /<section class="ws-supply-part ws-feed"[\s\S]*?<\/section>/.exec(v)?.[0] ?? '';
      expect(sec).not.toBe('');
      files.set('hamster/golden/supplies/wheel/index.html', (files.get('hamster/golden/supplies/wheel/index.html') as string).replace('</main>', `${sec}</main>`));
    });
    expect(r.some((x) => x.rule === 'C11-FEED-OUT' || x.rule.startsWith('C10')), JSON.stringify(r)).toBe(true);
  });

  it('피드 JSON 수수료 키·noprice 가격 키 → C11-FEED-OUT', () => {
    const r = scanBuilt(GEN_MS + H, (files) => {
      const k = [...files.keys()].find((p) => /\/feed\/[^/]+\.noprice\.json$/.test(p)) as string;
      expect(k).toBeTruthy();
      const d = JSON.parse(files.get(k) as string) as Record<string, unknown>;
      files.set(k, JSON.stringify({ ...d, commission: 1, price: 3 }));
    });
    expect(r.filter((x) => x.rule === 'C11-FEED-OUT').length, JSON.stringify(r)).toBeGreaterThanOrEqual(2);
  });

  it('추천 0 + 전체 ≥1(data.feed.items 빈 배열) 빌드 — 산출물 FAIL 0', () => {
    const rows = [ROWS[3]]; // 미달 행만
    let seen = false;
    expect(scanBuilt(GEN_MS + H, (f) => (seen = f.get('hamster/golden/index.feed.html')?.includes('"items":[],"all":["wheel"]') === true), { rows })).toEqual([]);
    expect(seen).toBe(true);
    expect(scanBuilt(GEN_MS + 80 * H, () => {}, { rows })).toEqual([]);
  });

  it('data.feed.all 에 food → C11-FEED-OUT', () => {
    const r = scanBuilt(GEN_MS + H, edit(T_FULL, (s) => s.replace(/"all":\["/, '"all":["food","')));
    expect(r.some((x) => x.rule === 'C11-FEED-OUT' && /data\.feed\.all.*FOOD\/HEALTH/.test(x.message)), JSON.stringify(r)).toBe(true);
  });

  it.each([
    ['food', 'C11-FEED-OUT', (s: string) => s.replace(/("home":\{"types":\[\{"typeId":"[^"]+","all":\[)/, '$1"food",')],
    ['없는 타입', 'C3-OUT-ID', (s: string) => s.replace(/("home":\{"types":\[\{"typeId":")[^"]+/, '$1ghost')],
    ['없는 품목', 'C3-OUT-ID', (s: string) => s.replace(/("home":\{"types":\[\{"typeId":"[^"]+","all":\[)/, '$1"ghost",')],
  ])('data.feed.home 에 %s → %s', (_n, rule, f) => {
    let changed = false;
    const r = scanBuilt(GEN_MS + H, (files) => {
      const before = files.get('index.feed.html') as string;
      files.set('index.feed.html', f(before));
      changed = files.get('index.feed.html') !== before;
    });
    expect(changed).toBe(true);
    expect(r.some((x) => x.rule === rule && /data\.feed\.home/.test(x.message)), JSON.stringify(r)).toBe(true);
  });

  // 362 N16(365/367 틈): FOOD/HEALTH 품목 피드 0 을 산출물 스캐너가 따로 잠근다 — ws-data data.feed.items/rail · 피드 JSON 경로/본문.
  it.each([
    ['data.feed.items 에 food', T_FULL, (s: string) => s.replace(/"items":\["/, '"items":["food","')],
    ['data.feed.rail 카드 품목 scale', 'hamster/golden/index.feed.html', (s: string) => s.replace(/"rail":\[\{"supplyItemId":"[^"]+"/, '"rail":[{"supplyItemId":"scale"')],
  ])('%s → C11-FEED-OUT', (_n, file, f) => {
    const r = scanBuilt(GEN_MS + H, edit(file, f));
    expect(r.some((x) => x.rule === 'C11-FEED-OUT' && /FOOD\/HEALTH/.test(x.message)), JSON.stringify(r)).toBe(true);
  });

  it('피드 JSON 이 FOOD/HEALTH 품목(경로·본문) → C11-FEED-OUT', () => {
    const r = scanBuilt(GEN_MS + H, (files) => {
      const k = 'hamster/golden/feed/wheel.json';
      const d = JSON.parse(files.get(k) as string) as Record<string, unknown>;
      files.set('hamster/golden/feed/food.json', JSON.stringify({ ...d, supplyItemId: 'food' }));
      files.set(k, JSON.stringify({ ...d, supplyItemId: 'hay' }));
    });
    const hits = r.filter((x) => x.rule === 'C11-FEED-OUT' && /FOOD\/HEALTH/.test(x.message)).map((x) => x.message);
    expect(hits.some((m) => m.includes('food')), JSON.stringify(r)).toBe(true);
    expect(hits.some((m) => m.includes('hay')), JSON.stringify(r)).toBe(true);
  });
});
