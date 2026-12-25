// 1214 단계 1a·1b·2 — selectFeedCatalog(전체 상품 목록, 불변식 3·7 개정 12/14) · 연락처·URL 제외 · 짧은 제목 · 파일 행 상한.
import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildSearchKeyword, createCatalog, feedTitleHasContact, resolveRequirement, selectFeedCatalog, selectFeedRows, selectFeedUnknown } from '../engine/index.js';
import type { AnimalTypeRec, CareProfileRec, CompatibilityRuleRec, SupplyItemRec, SupplyRequirementRec } from '../engine/index.js';
import { FEED_FILE_ROW_CAP, FEED_SCREEN_ROWS, feedTitleHasPriceOrDate, type FeedRowIn } from '../engine/feed-types.js';
import { shortFeedTitle } from '../engine/title-spec.js';
import { parseProductFeed } from '../prerender/product-feed.js';
import { lintText } from '../seed/lint.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const SEED = join(HERE, '..', '..', 'seed');
const read = <T>(f: string): T[] => JSON.parse(readFileSync(join(SEED, f), 'utf8')) as T[];
const seed = {
  animalTypes: read<AnimalTypeRec>('animal-types.json'),
  careProfiles: read<CareProfileRec>('care-profiles.json'),
  supplyItems: read<SupplyItemRec>('supply-items.json'),
  supplyRequirements: read<SupplyRequirementRec>('supply-requirements.json'),
  compatibilityRules: read<CompatibilityRuleRec>('compatibility-rules.json'),
};
const cat = createCatalog(seed);

const GEN = '2026-11-23T09:12:00+09:00';
const GEN_MS = Date.UTC(2026, 10, 23, 0, 12, 0);
const H = 3_600_000;
const opts = (over: Partial<{ asOf: string; buildAtMs: number }> = {}) => ({
  asOf: '2026-11-25',
  buildAtMs: GEN_MS + H,
  generatedAt: GEN,
  isTitleBanned: (t: string): boolean => lintText(t).length > 0,
  ...over,
});
const G = 'hamster-golden';

let seq = 0;
function row(animalTypeId: string, supplyItemId: string, title: string, over: Partial<FeedRowIn> = {}): FeedRowIn {
  seq += 1;
  const at = seed.animalTypes.find((a) => a.id === animalTypeId) as AnimalTypeRec;
  const r = resolveRequirement(cat, animalTypeId, supplyItemId);
  return {
    provider: 'ALIEXPRESS',
    animalTypeId,
    supplyItemId,
    keyword: r ? buildSearchKeyword(at, r) : 'x',
    rank: seq,
    title,
    url: `https://s.click.aliexpress.com/e/_Row${seq}x`,
    imageUrl: null,
    price: { amount: 12900, currency: 'KRW' },
    fetchedAt: GEN,
    ...over,
  };
}
const fits = (s: ReturnType<typeof selectFeedCatalog>) => s?.rows.map((r) => [r.title, r.fit]);

describe('상품 사진에 찍힌 크기(Kenny 12/25)', () => {
  const small = 'https://ae01.alicdn.com/kf/S23292ca0e9374777ab4b333a3848d2e53.jpg';
  const other = 'https://ae01.alicdn.com/kf/Sother.jpg';
  const title = '기니피그 케이지 대형 우리';
  it('사진 크기가 최소보다 작으면 맨 아래 + 작아요, 다른 사진은 그대로', () => {
    const s = selectFeedCatalog(cat, 'guinea-pig', 'cage', [row('guinea-pig', 'cage', title, { imageUrl: small }), row('guinea-pig', 'cage', title, { imageUrl: other })], opts());
    expect(s?.rows.map((r) => [r.imageUrl, r.fit === 'BELOW', r.tooSmall])).toEqual([[other, false, false], [small, true, true]]);
  });
  it('추천 두 곳에는 들어가지 않는다', () => {
    const pick = (imageUrl: string) => [row('guinea-pig', 'cage', title, { imageUrl })];
    expect(selectFeedUnknown(cat, 'guinea-pig', 'cage', pick(other), opts())?.rows.length).toBe(1);
    expect(selectFeedUnknown(cat, 'guinea-pig', 'cage', pick(small), opts())?.rows.length ?? 0).toBe(0);
    expect(selectFeedRows(cat, 'guinea-pig', 'cage', pick(small), opts())?.rows.length ?? 0).toBe(0);
  });
});

describe('selectFeedCatalog — 분류·정렬', () => {
  const rows = () => [
    row(G, 'wheel', '햄스터 쳇바퀴 20cm 통면'),
    row(G, 'wheel', '햄스터 쳇바퀴'),
    row(G, 'wheel', '햄스터 쳇바퀴 30cm'),
    row(G, 'wheel', '햄스터 쳇바퀴 30cm 메쉬'),
    row(G, 'wheel', '햄스터 쳇바퀴 30cm 통면'),
  ];
  it('충족 > 일부 > 미확인 > 미달, 판정과 무관하게 모두 남는다', () => {
    expect(fits(selectFeedCatalog(cat, G, 'wheel', rows(), opts()))).toEqual([
      ['햄스터 쳇바퀴 30cm 통면', 'MET'],
      ['햄스터 쳇바퀴 30cm', 'PARTIAL'],
      ['햄스터 쳇바퀴', 'UNKNOWN'],
      ['햄스터 쳇바퀴 20cm 통면', 'BELOW'],
      ['햄스터 쳇바퀴 30cm 메쉬', 'BELOW'],
    ]);
  });
  it('가격을 바꿔도 순서 동일 · 행에 verdict 없음 · 입력 불변', () => {
    const base = rows();
    const copy = JSON.stringify(base);
    const a = selectFeedCatalog(cat, G, 'wheel', base, opts());
    const b = selectFeedCatalog(cat, G, 'wheel', [...base].reverse().map((r, i) => ({ ...r, price: { amount: 100 + i, currency: 'KRW' as const } })), opts());
    expect(b?.rows.map((r) => r.title)).toEqual(a?.rows.map((r) => r.title));
    expect(a?.rows.some((r) => 'verdict' in r)).toBe(false);
    expect(JSON.stringify(base)).toBe(copy);
  });
  it('minSpec not_in 긍정어 → BELOW, recommendedSpec not_in 은 미달 근거가 아니다', () => {
    const g = selectFeedCatalog(cat, 'gerbil-mongolian', 'cage', [row('gerbil-mongolian', 'cage', '저빌 철망 케이지')], opts({ asOf: '2026-12-14', buildAtMs: GEN_MS + H }));
    expect(g?.rows.map((r) => r.fit)).toEqual(['BELOW']);
    const h = selectFeedCatalog(cat, G, 'cage', [row(G, 'cage', '햄스터 철망 케이지')], opts());
    expect(h?.rows.map((r) => r.fit)).not.toContain('BELOW');
    expect(h?.rows.map((r) => r.fit)).not.toContain('MET');
  });
  it('최소 규칙 0 품목 → UNKNOWN', () => {
    expect(selectFeedCatalog(cat, G, 'hideout', [row(G, 'hideout', '햄스터 나무 은신처')], opts())?.rows.map((r) => r.fit)).toEqual(['UNKNOWN']);
  });
  it('avoid 사전어·의료어·가격 제목·검색어 불일치는 전체 목록에서도 제외(사유 집계)', () => {
    const s = selectFeedCatalog(
      cat,
      G,
      'bedding',
      [
        row(G, 'bedding', '햄스터 소나무 베딩'),
        row(G, 'bedding', '햄스터 종이 베딩 솜 포함'),
        row(G, 'bedding', '햄스터 항균 베딩'),
        row(G, 'bedding', '햄스터 베딩 12,900원'),
        row(G, 'bedding', '햄스터 베딩', { keyword: '다른 검색어' }),
      ],
      opts(),
    );
    expect(s?.rows).toEqual([]);
    expect(s?.dropped).toEqual({ AVOID: 2, MEDICAL: 1, PRICE_DATE: 1, KEYWORD: 1 });
  });
  it('GENERAL_INFO 체인·FOOD·HEALTH·신선도 초과 → null', () => {
    expect(selectFeedCatalog(cat, 'hamster-robo', 'wheel', [row('hamster-robo', 'wheel', '쳇바퀴 30cm 통면')], opts())).toBeNull();
    expect(selectFeedCatalog(cat, G, 'food', [row(G, 'food', '햄스터 사료')], opts())).toBeNull();
    expect(selectFeedCatalog(cat, 'guinea-pig', 'nail-clipper', [row('guinea-pig', 'nail-clipper', '발톱깎이')], opts())).toBeNull();
    expect(selectFeedCatalog(cat, G, 'wheel', [row(G, 'wheel', '쳇바퀴')], opts({ buildAtMs: GEN_MS + 168 * H + 1 }))).toBeNull();
  });
  it('MET 집합 = selectFeedRows 가 남기는 행(규칙 있는 품목) — 추천 영역에 비MET 0', () => {
    const titles = [
      '햄스터 쳇바퀴 30cm 통면',
      '햄스터 쳇바퀴 28cm 통면 스탠드',
      '햄스터 쳇바퀴 30cm',
      '햄스터 쳇바퀴 20cm 통면',
      '햄스터 쳇바퀴 21/27/30cm 통면',
      '햄스터 종이 베딩 무향 10L',
      '햄스터 종이 베딩',
      '햄스터 터널 내경 6cm',
      '햄스터 터널 내경 3cm',
      '햄스터 리빙박스 100x60x50cm',
      '햄스터 철망 케이지',
    ];
    let met = 0;
    for (const item of seed.supplyItems) {
      for (const type of [G, 'hamster-dwarf', 'gerbil-mongolian', 'guinea-pig']) {
        const r = resolveRequirement(cat, type, item.id);
        if (!r || r.minSpec.rules.length === 0) continue;
        const rows = titles.map((t) => row(type, item.id, t));
        const o = opts({ asOf: '2026-12-14' });
        const listed = selectFeedRows(cat, type, item.id, rows, o);
        const all = selectFeedCatalog(cat, type, item.id, rows, o);
        const metTitles = all?.rows.filter((x) => x.fit === 'MET').map((x) => x.title).sort();
        expect(metTitles, `${type}/${item.id}`).toEqual(listed?.rows.map((x) => x.title).sort());
        met += metTitles?.length ?? 0;
      }
    }
    expect(met).toBeGreaterThan(0);
  });
  it('추천·세트·클라이언트는 selectFeedCatalog 를 부르지 않는다(프리렌더는 전체 상품 JSON 을 내는 feed-out.ts 한 곳)', () => {
    const walk = (d: string): string[] => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(d, e.name)) : [join(d, e.name)]));
    const files = [...walk(join(HERE, '..', 'prerender')), join(HERE, '..', 'engine', 'set-resolve.ts'), ...walk(join(HERE, '..', '..', '..', 'client', 'src'))];
    const callers = files.filter((f) => /\.(ts|tsx)$/.test(f) && readFileSync(f, 'utf8').includes('selectFeedCatalog'));
    expect(callers).toEqual([join(HERE, '..', 'prerender', 'feed-out.ts')]);
  });
});

describe('연락처·URL 제외', () => {
  const bad = [
    '햄스터 쳇바퀴 010-1234-5678',
    '햄스터 쳇바퀴 01012345678',
    '햄스터 쳇바퀴 02-123-4567',
    '햄스터 은신처 0212345678',
    '햄스터 은신처 example.dev',
    '햄스터 은신처 a@예시.한국',
    '햄스터 쳇바퀴 +86 138 0013 8000',
    '햄스터 쳇바퀴 WhatsApp 문의',
    '햄스터 쳇바퀴 왓츠앱',
    '햄스터 쳇바퀴 카 톡 문의',
    '햄스터 쳇바퀴 카카오톡',
    '햄스터 쳇바퀴 텔레그램',
    '햄스터 쳇바퀴 위챗',
    '햄스터 쳇바퀴 https://x.example',
    '햄스터 쳇바퀴 www.example',
    '햄스터 쳇바퀴 example.com',
    '햄스터 쳇바퀴 t.me/abc',
    '햄스터 쳇바퀴 a@example.com',
  ];
  it.each(bad)('제외: %s', (title) => {
    expect(feedTitleHasContact(title)).toBe(true);
    const rows = [row(G, 'hideout', title.replace('쳇바퀴', '은신처'))];
    expect(selectFeedRows(cat, G, 'hideout', rows, opts())?.rows).toEqual([]);
    expect(selectFeedCatalog(cat, G, 'hideout', rows, opts())?.dropped.CONTACT).toBe(1);
  });
  it.each([
    '햄스터 케이지 100x50x50cm',
    '햄스터 케이지 100 x 50 x 50 cm',
    '햄스터 쳇바퀴 30cm 1.5kg HW-28',
    '햄스터 터널 2+1 세트 3단',
    '햄스터 베딩 10L 500g',
  ])('오탐 0: %s', (title) => {
    expect(feedTitleHasContact(title)).toBe(false);
  });
});

describe('shortFeedTitle', () => {
  const long = '조립 및 접이식 햄스터 용품 대형 넓은 공간 파노라마 뷰 투명 설치 간편 다용도 쳇바퀴 지름 30cm 선물';
  it('30자 이하는 원문 그대로', () => {
    expect(shortFeedTitle('햄스터 쳇바퀴 30cm 통면', 'wheel')).toBe('햄스터 쳇바퀴 30cm 통면');
    expect(shortFeedTitle('가'.repeat(30), 'wheel')).toBe('가'.repeat(30));
  });
  it('앞부분 + 원문에 있는 품목 명사·규격 토큰만', () => {
    const s = shortFeedTitle(long, 'wheel');
    expect(s.length).toBeLessThan(long.length);
    expect(s.endsWith('쳇바퀴 지름 30cm')).toBe(true);
    for (const token of s.split(' ')) expect(long).toContain(token);
  });
  it('숫자 중간에서 자르지 않고, 옵션·범위 표현의 치수는 붙이지 않는다', () => {
    const t = `${'가'.repeat(27)} 100cm 케이지`;
    expect(shortFeedTitle(t, 'cage')).toBe(`${'가'.repeat(27)} 케이지 100cm`);
    const o = '햄스터 용품 대형 넓은 공간 투명 설치 간편 다용도 선물 추천용 쳇바퀴 21/27/30cm';
    expect(shortFeedTitle(o, 'wheel')).not.toMatch(/cm/);
  });
  it('가격·날짜 표기를 새로 만들지 않는다', () => {
    const t = `${'가'.repeat(27)}1원터치 케이지 사육장 용품`;
    expect(feedTitleHasPriceOrDate(t)).toBe(false);
    expect(feedTitleHasPriceOrDate(shortFeedTitle(t, 'cage'))).toBe(false);
  });
});

describe('파일 행 상한', () => {
  const file = (n: number) => ({
    v: 1,
    provider: 'ALIEXPRESS',
    source: 'OFFICIAL_API',
    api: { method: 'aliexpress.affiliate.product.query', sort: 'API_DEFAULT' },
    terms: { checkedAt: '2026-11-23', displayFields: ['title', 'url'] },
    generatedAt: GEN,
    rows: Array.from({ length: n }, (_, i) => ({
      animalTypeId: G,
      supplyItemId: 'wheel',
      keyword: 'k',
      rank: i + 1,
      title: '쳇바퀴',
      url: 'https://s.click.aliexpress.com/e/_AbCd1234',
      imageUrl: null,
      price: null,
      fetchedAt: GEN,
    })),
  });
  it('200 통과 · 201 throw, 화면 상한 6 불변', () => {
    expect(FEED_FILE_ROW_CAP).toBe(200);
    expect(FEED_SCREEN_ROWS).toBe(6);
    expect(() => parseProductFeed(file(200), 'ALIEXPRESS')).not.toThrow();
    expect(() => parseProductFeed(file(201), 'ALIEXPRESS')).toThrow();
  });
});
