// S6 — resolveSetPicks(세트 상세·판매처별 구매 목록 모델) + feedRowPickKey + setTotals + setPicksAt.
//   실제 시드(난쟁이햄스터 VERIFIED 세트 2026-11-16 서명) 메모리 사본 + 손으로 만든 피드 행. 디스크 시드 무변경.
//   불변식 3(규격 미달·미검수 → 빈자리, specCheck 재계산) · 4(결제 0) · 7(AI_DRAFT 픽 0) · K9 운영자 가격(offers) 표시·신선도(30일)·FEED 가격 0.
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  OFFER_PRICE_FRESH_DAYS,
  SET_CANDIDATES_MAX,
  SET_PICK_FEED_PRODUCT_ID_RE,
  buildSearchKeyword,
  createCatalog,
  feedRowPickKey,
  resolveRequirement,
  resolveSetPicks,
  setPicksAt,
  setTotals,
  shownFeedKeys,
  type CuratedProductRec,
  type ResolveSetPicksInput,
  type SeedBundle,
  type SetPickRec,
  type SetupBundleRec,
} from '../engine/index.js';
import { FEED_LINK_RE } from '../engine/providers.js';
import type { FeedRowIn } from '../engine/feed-types.js';
import { lintText } from '../seed/lint.js';
import { realSeed } from './fixtures/prerender-seed.js';

const AS_OF = '2026-12-10';
const GEN = '2026-12-09T09:00:00+09:00';
const GEN_MS = Date.UTC(2026, 11, 9, 0, 0, 0);
const H = 3_600_000;
const DW = 'hamster-dwarf';

const seed: SeedBundle = realSeed();
const cat = createCatalog(seed);
const bundleOf = (id: string): SetupBundleRec => seed.setupBundles.find((b) => b.id === id) as SetupBundleRec;
const BAL = bundleOf('sb-dwarf-balanced');

const kw = (item: string): string => {
  const at = seed.animalTypes.find((a) => a.id === DW)!;
  return buildSearchKeyword(at, resolveRequirement(cat, DW, item)!);
};

let seq = 0;
function row(item: string, title: string, over: Partial<FeedRowIn> = {}): FeedRowIn {
  seq += 1;
  return {
    provider: 'COUPANG',
    animalTypeId: DW,
    supplyItemId: item,
    keyword: kw(item),
    rank: seq,
    title,
    url: `https://link.coupang.com/a/Row${seq}x`,
    imageUrl: null,
    price: { amount: 12900, currency: 'KRW' },
    fetchedAt: GEN,
    ...over,
  };
}

function pick(item: string, ref: SetPickRec['productRef'], over: Partial<SetPickRec> = {}): SetPickRec {
  return {
    id: `pick-${item}`,
    bundleId: BAL.id,
    supplyItemId: item,
    productRef: ref,
    qty: 1,
    reason: '기준을 넘는 상품이에요',
    pickedBy: 'operator-kenny',
    pickedAt: '2026-12-01',
    ...over,
  };
}

const products = (mutate?: (ps: CuratedProductRec[]) => void): CuratedProductRec[] => {
  const ps = structuredClone(seed.curatedProducts);
  mutate?.(ps);
  return ps;
};

const input = (over: Partial<ResolveSetPicksInput> = {}): ResolveSetPicksInput => ({
  bundle: BAL,
  animalTypeId: DW,
  picks: [],
  products: products(),
  feed: null,
  asOf: AS_OF,
  buildAtMs: GEN_MS + H,
  isTitleBanned: (t) => lintText(t).length > 0,
  ...over,
});

const itemOf = (v: ReturnType<typeof resolveSetPicks>, id: string) => v!.items.find((i) => i.supplyItemId === id)!;

describe('feedRowPickKey — FEED 픽 안정 키(url 단축 코드)', () => {
  it('공급자 링크 형태의 마지막 마디를 키로', () => {
    expect(feedRowPickKey('https://link.coupang.com/a/AbC123')).toBe('AbC123');
    expect(feedRowPickKey('https://s.click.aliexpress.com/e/_DlXyZ12')).toBe('_DlXyZ12');
  });
  it('알리 /s/<코드> 키는 `s-` 접두 — /e/_X 와 /s/X·/s/_X 가 섞이지 않는다', () => {
    const H = 'https://s.click.aliexpress.com';
    expect(feedRowPickKey(`${H}/s/AbCd12`)).toBe('s-AbCd12');
    expect(feedRowPickKey(`${H}/s/_DlXyZ12`)).toBe('s-_DlXyZ12');
    expect(feedRowPickKey(`${H}/e/_DlXyZ12`)).toBe('_DlXyZ12');
    expect(feedRowPickKey(`${H}/s/_DlXyZ12`)).not.toBe(feedRowPickKey(`${H}/e/_DlXyZ12`));
    expect(feedRowPickKey(`${H}/s/${'a'.repeat(64)}`)).toBe(`s-${'a'.repeat(64)}`);
    expect(SET_PICK_FEED_PRODUCT_ID_RE.test(feedRowPickKey(`${H}/s/${'a'.repeat(64)}`)!)).toBe(true);
    for (const u of [
      `${H}/s/${'a'.repeat(1202)}`,
      `${H}/s/abcd?a=1`,
      `${H}/s/abcd#f`,
      `${H}/s/abcd/efgh`,
      `${H}/s`,
      `${H}/s/`,
      'http://s.click.aliexpress.com/s/abcd',
      'https://u@s.click.aliexpress.com/s/abcd',
      'https://s.click.aliexpress.com:444/s/abcd',
    ]) {
      expect(feedRowPickKey(u), u).toBeNull();
    }
    // 정규식 거부 사례(호스트 위장·대소문자·코드 3자/1201자)
    for (const u of ['https://s.click.aliexpress.com.evil.com/s/abcd', 'https://S.click.aliexpress.com/s/abcd', `${H}/s/abc`, `${H}/s/${'a'.repeat(1201)}`]) {
      expect(FEED_LINK_RE.ALIEXPRESS.test(u), u).toBe(false);
    }
  });
  it('형태 밖은 null(fail-closed)', () => {
    for (const u of [
      null,
      42,
      'not a url',
      'http://link.coupang.com/a/AbC123',
      'https://link.coupang.com/a/AbC123?x=1',
      'https://link.coupang.com/a/AbC123#f',
      'https://u@link.coupang.com/a/AbC123',
      'https://link.coupang.com:444/a/AbC123',
      'https://link.coupang.com/AbC123',
      'https://link.coupang.com/a/b/AbC123',
      'https://link.coupang.com/a/',
      'https://link.coupang.com/a/한글',
      `https://link.coupang.com/a/${'x'.repeat(1202)}`,
      'https://link.coupang.com/b/AbC123', // 첫 마디는 a·e·s 만
      'https://s.click.aliexpress.com/e/abcd', // /e/ 는 선행 _ 만
      'https://s.click.aliexpress.com/a/ab.cd',
    ]) {
      expect(feedRowPickKey(u), String(u)).toBeNull();
    }
  });
  it('12/11 16:3x 긴 코드(65~1201자) → `h-`+sha256(`<마디>/<코드>`) 앞 32자 — 결정성·마디별 분리·기존 키 불변', () => {
    const H = 'https://s.click.aliexpress.com';
    const code = `${'Ab9_-'.repeat(206)}Zz`; // 실제 응답 코드 길이(전체 1065자)
    const real = `${H}/a/${code}`;
    expect(real.length).toBe(1065);
    const k = feedRowPickKey(real)!;
    expect(k).toBe(`h-${createHash('sha256').update(`a/${code}`).digest('hex').slice(0, 32)}`);
    expect(k).toMatch(/^h-[0-9a-f]{32}$/);
    expect(SET_PICK_FEED_PRODUCT_ID_RE.test(k)).toBe(true);
    expect(feedRowPickKey(real)).toBe(k); // 결정성
    // 같은 코드라도 마디가 다르면 다른 키, 코드 한 글자 차이도 다른 키
    const keys = [feedRowPickKey(`${H}/a/${code}`), feedRowPickKey(`${H}/s/${code}`), feedRowPickKey(`${H}/e/_${code}`), feedRowPickKey(`${H}/a/${code.slice(0, -1)}y`)];
    expect(new Set(keys).size).toBe(4);
    // 64/65 경계: 64자까지는 기존 키, 65자부터 해시
    expect(feedRowPickKey(`${H}/s/${'a'.repeat(64)}`)).toBe(`s-${'a'.repeat(64)}`);
    expect(feedRowPickKey(`${H}/s/${'a'.repeat(65)}`)).toMatch(/^h-[0-9a-f]{32}$/);
    expect(feedRowPickKey(`${H}/e/_${'a'.repeat(63)}`)).toBe(`_${'a'.repeat(63)}`);
    expect(feedRowPickKey(`${H}/e/_${'a'.repeat(64)}`)).toMatch(/^h-[0-9a-f]{32}$/); // 마디 65자
    // 1200(/a/·/s/)·1201(/e/_ + 1200) 코드 마디까지 키, 그 위는 null
    expect(feedRowPickKey(`${H}/a/${'a'.repeat(1200)}`)).toMatch(/^h-[0-9a-f]{32}$/);
    expect(feedRowPickKey(`${H}/e/_${'a'.repeat(1200)}`)).toMatch(/^h-[0-9a-f]{32}$/);
    expect(feedRowPickKey(`${H}/a/${'a'.repeat(1202)}`)).toBeNull();
    // 기존 키 불변(저장 픽 호환)
    expect(feedRowPickKey('https://link.coupang.com/a/AbC123')).toBe('AbC123');
    expect(feedRowPickKey(`https://link.coupang.com/a/${'Z'.repeat(32)}`)).toBe('Z'.repeat(32));
    expect(feedRowPickKey(`${H}/e/_DlXyZ12`)).toBe('_DlXyZ12');
    expect(feedRowPickKey(`${H}/s/AbCd12`)).toBe('s-AbCd12');
    // /a/ 짧은 코드: 영숫자만 → 그대로(쿠팡과 같은 규칙), `_`·`-` 포함 → `a-` 접두(/e/_X·/s/X 키 흉내 차단)
    expect(feedRowPickKey(`${H}/a/AbCd`)).toBe('AbCd');
    expect(feedRowPickKey(`${H}/a/_DlXyZ12`)).toBe('a-_DlXyZ12');
    expect(feedRowPickKey(`${H}/a/_DlXyZ12`)).not.toBe(feedRowPickKey(`${H}/e/_DlXyZ12`));
    expect(feedRowPickKey(`${H}/a/s-AbCd12`)).toBe('a-s-AbCd12');
    expect(feedRowPickKey(`${H}/a/s-AbCd12`)).not.toBe(feedRowPickKey(`${H}/s/AbCd12`));
    expect(feedRowPickKey(`${H}/a/h-${'0'.repeat(32)}`)).toBe(`a-h-${'0'.repeat(32)}`);
    expect(feedRowPickKey(`${H}/a/${'a'.repeat(64)}`)).toBe('a'.repeat(64));
    expect(feedRowPickKey(`${H}/a/${'a-'.repeat(32)}`)).toBe(`a-${'a-'.repeat(32)}`);
    expect(SET_PICK_FEED_PRODUCT_ID_RE.test(`a-${'a-'.repeat(32)}`)).toBe(true); // 66자
  });
  it('키 이름공간 서로소(무작위 표본): 짧은 키 접두 분류가 겹치지 않고 해시 키와도 겹치지 않는다', () => {
    const H = 'https://s.click.aliexpress.com';
    const ALPHA = 'Ab9_-zQ0';
    let s = 7;
    const rnd = (n: number): string => {
      let out = '';
      for (let i = 0; i < n; i++) {
        s = (Math.imul(s, 1103515245) + 12345) >>> 0; // 32비트 LCG — 상위 비트만 쓴다(하위 비트는 주기가 짧다)
        out += ALPHA[(s >>> 24) % ALPHA.length];
      }
      return out;
    };
    const seen = new Map<string, string>();
    for (let i = 0; i < 400; i++) {
      const c = rnd(4 + (i % 80));
      for (const u of [`${H}/a/${c}`, `${H}/s/${c}`, `${H}/e/_${c}`]) {
        const k = feedRowPickKey(u);
        if (k === null) continue;
        const prev = seen.get(k);
        if (prev !== undefined) expect(prev, k).toBe(u);
        seen.set(k, u);
      }
    }
    expect(seen.size).toBeGreaterThan(1000);
  });
  it('로더 FEED_LINK_RE 를 통과한 링크는 늘 키가 나온다(쿠팡 전 범위·알리 세 형식 코드 1200자까지)', () => {
    const A = 'https://s.click.aliexpress.com';
    const samples = [
      ['COUPANG', 'https://link.coupang.com/a/abcd'],
      ['COUPANG', `https://link.coupang.com/a/${'Z'.repeat(32)}`],
      ['ALIEXPRESS', `${A}/e/_abcd`],
      ['ALIEXPRESS', `${A}/e/_${'a'.repeat(63)}`],
      ['ALIEXPRESS', `${A}/e/_${'a'.repeat(1200)}`],
      ['ALIEXPRESS', `${A}/s/abcd`],
      ['ALIEXPRESS', `${A}/s/${'a'.repeat(1200)}`],
      ['ALIEXPRESS', `${A}/a/abcd`],
      ['ALIEXPRESS', `${A}/a/_a-b`],
      ['ALIEXPRESS', `${A}/a/${'Ab9_-'.repeat(206)}Zz`],
      ['ALIEXPRESS', `${A}/a/${'a'.repeat(1200)}`],
    ] as const;
    for (const [p, u] of samples) {
      expect(FEED_LINK_RE[p].test(u), u).toBe(true);
      expect(feedRowPickKey(u), u).not.toBeNull();
    }
  });
});

describe('resolveSetPicks — 세트 노출(불변식 7)', () => {
  it('DRAFT 세트(골든 서명 전 K2) → null', () => {
    expect(resolveSetPicks(cat, input({ bundle: bundleOf('sb-syrian-balanced'), animalTypeId: 'hamster-golden' }))).toBeNull();
  });
  it('USED_MIX → null(D2)', () => {
    expect(resolveSetPicks(cat, input({ bundle: bundleOf('sb-dwarf-reuse') }))).toBeNull();
  });
  it('다른 프로필 동물 → null', () => {
    expect(resolveSetPicks(cat, input({ animalTypeId: 'hamster-golden' }))).toBeNull();
  });
  it('픽 0 → 모든 자리 빈자리, 합계 null(0원 금지), 품목 순서 = itemIds', () => {
    const v = resolveSetPicks(cat, input())!;
    expect(v.items.map((i) => i.supplyItemId)).toEqual(BAL.itemIds);
    expect(v.items.every((i) => i.picked === null && i.reason === null)).toBe(true);
    expect(v.totals).toMatchObject({ filled: 0, total: BAL.itemIds.length, sumKrw: null, unknownCount: 0, openOrder: [], shops: [] });
    expect(v.totals.emptyItemIds).toEqual(BAL.itemIds);
    expect(v.feedFreshMs).toBeNull();
  });
  it('입력을 바꾸지 않는다', () => {
    const inp = input({ picks: [pick('cage', { kind: 'CURATED', id: 'cp-dw-001' })] });
    const before = structuredClone({ b: inp.bundle, p: inp.picks, ps: inp.products });
    resolveSetPicks(cat, inp);
    expect({ b: inp.bundle, p: inp.picks, ps: inp.products }).toEqual(before);
  });
});

describe('resolveSetPicks — CURATED(불변식 3)', () => {
  const OFFER = { shop: 'COUPANG' as const, url: 'https://www.coupang.com/vp/products/1', priceKrw: 987654, priceCheckedAt: '2026-12-01' };
  const withOffer = products((ps) => {
    ps.find((p) => p.id === 'cp-dw-001')!.offers = [OFFER];
  });

  it('노출 가능 상품 → MEETS_MIN 배지·운영자 링크(제휴 아님)·운영자 입력 가격(신선)', () => {
    const v = resolveSetPicks(cat, input({ products: withOffer, picks: [pick('cage', { kind: 'CURATED', id: 'cp-dw-001' }, { qty: 2 })] }))!;
    const it = itemOf(v, 'cage');
    expect(it.picked).toMatchObject({ source: 'CURATED', productId: 'cp-dw-001', badge: 'MEETS_MIN', price: { amountKrw: 987654, checkedOn: '2026-12-01', stale: false }, fixture: false });
    expect(it.picked!.link).toEqual({ shop: 'COUPANG', url: OFFER.url, affiliate: false });
    expect(it.qty).toBe(2);
    expect(it.reason).toBe('기준을 넘는 상품이에요');
    expect(v.totals).toMatchObject({ filled: 1, sumKrw: 987654 * 2, unknownCount: 0, pricedCount: 1, pricedOf: 1, checkedOn: '2026-12-01', hasAffiliate: false, openOrder: ['cage'] });
    expect(v.totals.shops).toEqual([{ shop: 'COUPANG', itemIds: ['cage'], subtotalKrw: 987654 * 2, unknownCount: 0 }]);
  });
  it('K9 신선도: 기준일 − 확인일 ≤ OFFER_PRICE_FRESH_DAYS 면 신선, 넘거나 미래면 stale(합계 제외·건수 M 에는 포함)', () => {
    const at = (day: string) => {
      const ps = products((x) => {
        x.find((p) => p.id === 'cp-dw-001')!.offers = [{ ...OFFER, priceCheckedAt: day }];
      });
      return resolveSetPicks(cat, input({ products: ps, picks: [pick('cage', { kind: 'CURATED', id: 'cp-dw-001' })] }))!;
    };
    expect(OFFER_PRICE_FRESH_DAYS).toBe(30);
    expect(itemOf(at('2026-11-10'), 'cage').picked!.price).toMatchObject({ stale: false }); // 30일 = 신선(경계 포함)
    expect(itemOf(at('2026-12-10'), 'cage').picked!.price).toMatchObject({ stale: false }); // 당일
    for (const d of ['2026-11-09', '2026-12-11']) {
      const v = at(d); // 31일 · 미래 1일
      expect(itemOf(v, 'cage').picked!.price, d).toMatchObject({ stale: true });
      expect(v.totals, d).toMatchObject({ sumKrw: null, unknownCount: 1, pricedCount: 0, pricedOf: 1, checkedOn: null });
      expect(v.totals.shops[0]).toMatchObject({ subtotalKrw: null, unknownCount: 1 });
    }
  });
  it('K9: 결정론 — 같은 입력(asOf 포함) = 같은 결과, 기준일이 바뀌면 stale 도 바뀐다', () => {
    const run = (asOf: string) => resolveSetPicks(cat, input({ asOf, products: withOffer, picks: [pick('cage', { kind: 'CURATED', id: 'cp-dw-001' })] }));
    expect(JSON.stringify(run('2026-12-10'))).toBe(JSON.stringify(run('2026-12-10')));
    expect(itemOf(run('2026-12-31'), 'cage').picked!.price).toMatchObject({ stale: false }); // 30일
    expect(itemOf(run('2027-01-01'), 'cage').picked!.price).toMatchObject({ stale: true }); // 31일
  });
  it('K9: 가격·확인일이 둘 다 형식에 맞을 때만 가격 칸(아니면 null), 합계는 가격 있는 품목만', () => {
    for (const bad of [{ priceKrw: null, priceCheckedAt: null }, { priceKrw: 0, priceCheckedAt: '2026-12-01' }, { priceKrw: 1000, priceCheckedAt: null }, { priceKrw: 1.5, priceCheckedAt: '2026-12-01' }, { priceKrw: 1000, priceCheckedAt: '2026-02-30' }]) {
      const ps = products((x) => {
        x.find((p) => p.id === 'cp-dw-001')!.offers = [{ ...OFFER, ...bad }];
      });
      const v = resolveSetPicks(cat, input({ products: ps, picks: [pick('cage', { kind: 'CURATED', id: 'cp-dw-001' })] }))!;
      expect(itemOf(v, 'cage').picked!.price, JSON.stringify(bad)).toBeNull();
      expect(v.totals, JSON.stringify(bad)).toMatchObject({ sumKrw: null, pricedCount: 0, pricedOf: 1 });
    }
  });
  it('offers 없음·형식 밖 링크 → link null(링크 없음 목록)', () => {
    const bad = products((ps) => {
      ps.find((p) => p.id === 'cp-dw-001')!.offers = [{ ...OFFER, url: 'https://evil.example.com/p/1' }];
    });
    for (const ps of [products(), bad]) {
      const v = resolveSetPicks(cat, input({ products: ps, picks: [pick('cage', { kind: 'CURATED', id: 'cp-dw-001' })] }))!;
      expect(itemOf(v, 'cage').picked!.link).toBeNull();
      expect(v.totals.unlinkedItemIds).toEqual(['cage']);
      expect(v.totals.openOrder).toEqual([]);
    }
  });
  it('meetsMinSpec=false 상품(cp-dw-016) → 빈자리', () => {
    const v = resolveSetPicks(cat, input({ picks: [pick('water', { kind: 'CURATED', id: 'cp-dw-016' })] }))!;
    expect(itemOf(v, 'water').picked).toBeNull();
    expect(v.totals.emptyItemIds).toContain('water');
  });
  it('meetsMinSpec=true 라도 규격 값이 미달이면 재계산(checkAnimalMinSpec)으로 빈자리', () => {
    const ps = products((x) => {
      x.find((p) => p.id === 'cp-dw-003')!.specValues = { diameterCm: 18, surface: 'SOLID' };
    });
    const v = resolveSetPicks(cat, input({ products: ps, picks: [pick('wheel', { kind: 'CURATED', id: 'cp-dw-003' })] }))!;
    expect(itemOf(v, 'wheel').picked).toBeNull();
    expect(itemOf(v, 'wheel').candidates.map((c) => c.productId)).not.toContain('cp-dw-003');
  });
  it('미검수·유효기간 지남·비활성 → 빈자리', () => {
    const muts: Array<(p: CuratedProductRec) => void> = [
      (p) => (p.reviewStatus = 'DRAFT'),
      (p) => (p.reviewerType = 'AI_DRAFT'),
      (p) => (p.status = 'PAUSED'),
      (p) => (p.verifiedAt = '2026-01-01'),
    ];
    for (const m of muts) {
      const ps = products((x) => m(x.find((p) => p.id === 'cp-dw-001')!));
      const v = resolveSetPicks(cat, input({ products: ps, picks: [pick('cage', { kind: 'CURATED', id: 'cp-dw-001' })] }))!;
      expect(itemOf(v, 'cage').picked, m.toString()).toBeNull();
    }
  });
  it('다른 품목 상품 · 없는 상품 → 빈자리', () => {
    const v = resolveSetPicks(cat, input({ picks: [pick('cage', { kind: 'CURATED', id: 'cp-dw-003' }), pick('wheel', { kind: 'CURATED', id: 'cp-none' })] }))!;
    expect(itemOf(v, 'cage').picked).toBeNull();
    expect(itemOf(v, 'wheel').picked).toBeNull();
  });
  it('AI_DRAFT 표지가 고른 것 · 같은 자리 중복 · qty 형식 밖 · 다른 세트 픽 → 빈자리(fail-closed)', () => {
    const ref = { kind: 'CURATED', id: 'cp-dw-001' } as const;
    const cases: SetPickRec[][] = [
      [pick('cage', ref, { pickedBy: 'AI_DRAFT' })],
      [pick('cage', ref, { pickedBy: 'ai-draft(검토)' })],
      [pick('cage', ref), pick('cage', { kind: 'CURATED', id: 'cp-dw-002' }, { id: 'pick-cage-2' })],
      [pick('cage', ref, { qty: 0 })],
      [pick('cage', ref, { qty: 1.5 })],
      [pick('cage', ref, { reason: ' ' })],
      [pick('cage', ref, { bundleId: 'sb-dwarf-budget' })],
    ];
    for (const picks of cases) {
      const v = resolveSetPicks(cat, input({ picks }))!;
      expect(itemOf(v, 'cage').picked, JSON.stringify(picks)).toBeNull();
    }
  });
  it('후보: 고른 것 제외·노출 순서(규격→검수→선호)·상한 3·전체 수', () => {
    const v = resolveSetPicks(cat, input({ picks: [pick('wheel', { kind: 'CURATED', id: 'cp-dw-003' })] }))!;
    const w = itemOf(v, 'wheel');
    expect(w.candidates).toHaveLength(SET_CANDIDATES_MAX);
    expect(w.candidates.every((c) => c.productId !== 'cp-dw-003' && c.source === 'CURATED' && c.price === null)).toBe(true);
    expect(w.candidateTotal).toBe(5); // cp-dw-004~008
    // 순서: verdict OK(≥25cm) 먼저 → BELOW_RECOMMENDED
    const verdicts = w.candidates.map((c) => c.verdict);
    expect([...verdicts].sort((a, b) => (a === b ? 0 : a === 'OK' ? -1 : 1))).toEqual(verdicts);
  });
});

describe('resolveSetPicks — FEED(불변식 3·5)', () => {
  const ok = row('wheel', '햄스터 쳇바퀴 26cm 통면 스탠드', { price: { amount: 15000, currency: 'KRW' } });
  const below = row('wheel', '햄스터 쳇바퀴 20cm 통면');
  const mesh = row('wheel', '햄스터 쳇바퀴 26cm 메쉬');
  const bed = row('bedding', '햄스터 종이 베딩 무향 10L', { price: { amount: 8000, currency: 'KRW' }, fetchedAt: '2026-12-08T22:00:00+09:00' });
  const hide = row('hideout', '햄스터 나무 은신처');
  const feed = { rows: [ok, below, mesh, bed, hide], generatedAt: GEN, fixture: false };
  const fpick = (item: string, r: FeedRowIn, over: Partial<SetPickRec> = {}) =>
    pick(item, { kind: 'FEED', provider: r.provider, productId: feedRowPickKey(r.url)! }, over);

  it('규격 통과 행 → LISTED_PASS·제휴 링크, K9: 가격 칸 없음(price null)·합계 없음', () => {
    const v = resolveSetPicks(cat, input({ feed: { ...feed, rows: [ok, below, mesh, bed] }, picks: [fpick('wheel', ok, { qty: 2 }), fpick('bedding', bed)] }))!;
    const w = itemOf(v, 'wheel').picked!;
    expect(w).toMatchObject({ source: 'FEED', provider: 'COUPANG', badge: 'LISTED_PASS', verdict: 'OK', fixture: false, productId: null });
    expect(w.link).toEqual({ shop: 'COUPANG', url: ok.url, affiliate: true });
    expect(w.price).toBeNull();
    expect(itemOf(v, 'bedding').picked!.price).toBeNull();
    expect(v.totals).toMatchObject({ sumKrw: null, checkedOn: null, pricedCount: 0, pricedOf: 2 });
    expect(v.totals.hasAffiliate).toBe(true);
    expect(v.totals.shops).toEqual([{ shop: 'COUPANG', itemIds: ['wheel', 'bedding'], subtotalKrw: null, unknownCount: 2 }]);
    expect(v.totals.openOrder).toEqual(['wheel', 'bedding']);
    expect(v.feedFreshMs).toBe(Date.UTC(2026, 11, 8, 13, 0, 0)); // feedFreshAt = 가장 이른 fetchedAt
  });
  it('최소 규격 미달·표면 미달 행은 고르거나 자동으로도 안 들어간다 — 통과 행이 있으면 그 행(수량 1·이유 없음)', () => {
    for (const r of [below, mesh]) {
      const only = itemOf(resolveSetPicks(cat, input({ feed: { ...feed, rows: [below, mesh] }, picks: [fpick('wheel', r)] }))!, 'wheel');
      expect(only.picked, r.title).toBeNull();
      expect(only.candidates.every((c) => c.source === 'CURATED'), r.title).toBe(true);
      const auto = itemOf(resolveSetPicks(cat, input({ feed, picks: [fpick('wheel', r, { qty: 3 })] }))!, 'wheel');
      expect(auto, r.title).toMatchObject({ picked: { title: ok.title, badge: 'LISTED_PASS' }, qty: 1, reason: null });
    }
  });
  it('D2(Kenny 12/30): 규칙 0 품목(은신처) → △ 규격 확인 필요 대표 1 + 후보 3, 판정·규격 값·가격 0', () => {
    const more = [2, 3, 4, 5].map((n) => row('hideout', `햄스터 나무 은신처 ${n}호`));
    const it0 = itemOf(resolveSetPicks(cat, input({ feed: { ...feed, rows: [hide, ...more] }, products: [] }))!, 'hideout');
    expect(it0.picked).toMatchObject({ source: 'FEED', badge: 'CHECK_NEEDED', verdict: null, specValues: {}, price: null, title: hide.title });
    expect(it0.candidates.map((c) => [c.badge, c.title])).toEqual(more.slice(0, 3).map((x) => ['CHECK_NEEDED', x.title]));
    expect(it0).toMatchObject({ qty: 1, reason: null, candidateTotal: 4, candidateFeedCount: 4 });
  });
  it('D1(Kenny 12/30): 링크 있는 운영자 상품이 있으면 자동으로 채우지 않고, 링크가 없으면 피드가 대표·후보 앞', () => {
    const ok2 = row('wheel', '햄스터 쳇바퀴 24cm 통면');
    const rows = [ok, ok2];
    const bare = itemOf(resolveSetPicks(cat, input({ feed: { ...feed, rows } }))!, 'wheel');
    expect(bare.picked).toMatchObject({ source: 'FEED', title: ok.title });
    expect(bare.candidates.map((c) => c.source)).toEqual(['FEED', 'CURATED', 'CURATED']);
    const wheelId = bare.candidates[1]!.productId;
    const linked = products((x) => {
      x.find((p) => p.id === wheelId)!.offers = [{ shop: 'NAVER', url: 'https://smartstore.naver.com/s/products/1', priceKrw: null, priceCheckedAt: null }];
    });
    expect(itemOf(resolveSetPicks(cat, input({ feed: { ...feed, rows }, products: linked }))!, 'wheel').picked).toBeNull();
  });
  it('FOOD 품목 피드 행 → 빈자리', () => {
    const food = row('food', '햄스터 사료 펠렛 500g');
    const v = resolveSetPicks(cat, input({ feed: { ...feed, rows: [...feed.rows, food] }, picks: [fpick('food', food)] }))!;
    expect(itemOf(v, 'food').picked).toBeNull();
  });
  it('피드 꺼짐(null) → 빈자리 · 공급자/키 불일치 픽 → 픽은 버리고 첫 통과 행(수량 1·이유 없음)', () => {
    expect(itemOf(resolveSetPicks(cat, input({ feed: null, picks: [fpick('wheel', ok)] }))!, 'wheel').picked).toBeNull();
    const cases: Array<[ResolveSetPicksInput['feed'], SetPickRec]> = [
      [feed, pick('wheel', { kind: 'FEED', provider: 'ALIEXPRESS', productId: feedRowPickKey(ok.url)! })],
      [feed, pick('wheel', { kind: 'FEED', provider: 'COUPANG', productId: 'Nope999' })],
    ];
    for (const [f, p] of cases) {
      const v = resolveSetPicks(cat, input({ feed: f, picks: [p] }))!;
      expect(itemOf(v, 'wheel')).toMatchObject({ picked: { title: ok.title }, qty: 1, reason: null });
    }
  });
  it('72h 넘은 피드(빌드 시점) → 가격 null·가격 확인 필요', () => {
    const v = resolveSetPicks(cat, input({ feed: { ...feed, rows: [ok] }, buildAtMs: GEN_MS + 80 * H, picks: [fpick('wheel', ok)] }))!;
    expect(itemOf(v, 'wheel').picked!.price).toBeNull();
    expect(v.totals).toMatchObject({ sumKrw: null, unknownCount: 1 });
  });
  it('알리 행도 조용히 빼지 않는다(고지 문안 K4 전 빌드 거부는 마크업 몫)', () => {
    const ali = row('wheel', '햄스터 쳇바퀴 27cm 통면', { provider: 'ALIEXPRESS', url: 'https://s.click.aliexpress.com/e/_AliRow1' });
    const v = resolveSetPicks(cat, input({ feed: { ...feed, rows: [ali] }, picks: [fpick('wheel', ali)] }))!;
    expect(itemOf(v, 'wheel').picked).toMatchObject({ provider: 'ALIEXPRESS', link: { shop: 'ALIEXPRESS', affiliate: true } });
  });
  it('후보: CURATED 먼저 → FEED, 고른 피드 행 제외', () => {
    const ok2 = row('wheel', '햄스터 쳇바퀴 24cm 통면');
    const v = resolveSetPicks(cat, input({ feed: { ...feed, rows: [ok, ok2] }, picks: [fpick('wheel', ok)] }))!;
    const w = itemOf(v, 'wheel');
    expect(w.candidateTotal).toBe(6 + 1); // CURATED 6 + FEED 1(ok2)
    expect(w.candidateFeedCount).toBe(1);
    expect(w.candidates.every((c) => c.source === 'CURATED')).toBe(true); // 상한 3 안은 CURATED
  });
});

describe('resolveSetPicks — 데모 픽스처(D6)', () => {
  it('픽스처 행 → 「예시」 표지·가격·링크·이미지 0, 합계·열기 순서 제외', () => {
    const fx = row('wheel', '햄스터 쳇바퀴 26cm 통면', { provider: 'ALIEXPRESS', url: 'https://s.click.aliexpress.com/e/_Fixture1', price: null });
    const v = resolveSetPicks(
      cat,
      input({ feed: { rows: [fx], generatedAt: GEN, fixture: true }, picks: [pick('wheel', { kind: 'FEED', provider: 'ALIEXPRESS', productId: '_Fixture1' })] }),
    )!;
    const w = itemOf(v, 'wheel').picked!;
    expect(w).toMatchObject({ fixture: true, link: null, price: null, imageUrl: null });
    expect(v.totals).toMatchObject({ filled: 1, hasFixture: true, sumKrw: null, unknownCount: 0, openOrder: [], unlinkedItemIds: ['wheel'] });
  });
});

describe('setTotals — 보유 제외(클라 재계산)', () => {
  it('보유 품목은 합계·묶음·빈자리에서 빠지고 filled 는 그대로', () => {
    const ok = row('wheel', '햄스터 쳇바퀴 26cm 통면');
    const ps = products((x) => {
      x.find((p) => p.id === 'cp-dw-001')!.offers = [{ shop: 'COUPANG', url: 'https://www.coupang.com/vp/products/1', priceKrw: 15000, priceCheckedAt: '2026-12-01' }];
    });
    const v = resolveSetPicks(
      cat,
      input({
        products: ps,
        feed: { rows: [ok], generatedAt: GEN, fixture: false },
        picks: [pick('wheel', { kind: 'FEED', provider: 'COUPANG', productId: feedRowPickKey(ok.url)! }), pick('cage', { kind: 'CURATED', id: 'cp-dw-001' })],
      }),
    )!;
    expect(v.totals).toMatchObject({ sumKrw: 15000, pricedCount: 1, pricedOf: 2 });
    expect(setTotals(v.items, ['wheel']).sumKrw).toBe(15000);
    expect(setTotals(v.items, ['cage']).sumKrw).toBeNull(); // 가격 있는 행이 보유로 빠지면 합계 없음(0원 금지)
    const t = setTotals(v.items, ['wheel', 'cage']);
    expect(t).toMatchObject({ filled: 2, sumKrw: null, pricedOf: 0, openOrder: [], shops: [], hasAffiliate: false });
    expect(t.emptyItemIds).not.toContain('cage');
    expect(t.emptyItemIds).toHaveLength(BAL.itemIds.length - 2);
  });
  it('판매처 묶음 순서 = 세트 품목 순서에서 처음 나온 판매처 순', () => {
    const ps = products((x) => {
      x.find((p) => p.id === 'cp-dw-001')!.offers = [{ shop: 'NAVER', url: 'https://smartstore.naver.com/s/products/1', priceKrw: null, priceCheckedAt: null }];
    });
    const ok = row('wheel', '햄스터 쳇바퀴 26cm 통면');
    const bed = row('bedding', '햄스터 종이 베딩 무향 10L');
    const v = resolveSetPicks(
      cat,
      input({
        products: ps,
        feed: { rows: [ok, bed], generatedAt: GEN, fixture: false },
        picks: [
          pick('bedding', { kind: 'FEED', provider: 'COUPANG', productId: feedRowPickKey(bed.url)! }),
          pick('cage', { kind: 'CURATED', id: 'cp-dw-001' }),
          pick('wheel', { kind: 'FEED', provider: 'COUPANG', productId: feedRowPickKey(ok.url)! }),
        ],
      }),
    )!;
    // itemIds 순서: cage → wheel → bedding
    expect(v.totals.shops.map((g) => [g.shop, g.itemIds])).toEqual([
      ['NAVER', ['cage']],
      ['COUPANG', ['wheel', 'bedding']],
    ]);
    expect(v.totals.openOrder).toEqual(['cage', 'wheel', 'bedding']);
  });
});

describe('resolveSetPicks — 가성비·균형 피드 순서(Kenny 12/30)', () => {
  const BUD = bundleOf('sb-dwarf-budget');
  const won = (title: string, amount: number | null, over: Partial<FeedRowIn> = {}, item = 'wheel') =>
    row(item, title, { price: amount === null ? null : { amount, currency: 'KRW' }, ...over });
  const small = won('햄스터 쳇바퀴 10cm 통면', 1000);
  const smallMesh = won('햄스터 쳇바퀴 10cm 메쉬', 500);
  const unread = won('햄스터 쳇바퀴', 2000);
  const pass = won('햄스터 쳇바퀴 26cm 통면', 9000);
  const noPrice = won('햄스터 쳇바퀴 조용한', null, { rank: 0 });
  const all = [pass, noPrice, unread, smallMesh, small];
  const run = (bundle: SetupBundleRec, rows: FeedRowIn[], over: Partial<ResolveSetPicksInput> = {}) =>
    resolveSetPicks(cat, input({ bundle, feed: { rows, generatedAt: GEN, fixture: false }, products: [], ...over }))!;
  const titles = (v: ReturnType<typeof run>, id = 'wheel') => {
    const x = itemOf(v, id);
    return x.picked ? [x.picked, ...x.candidates].map((p) => p.title) : [];
  };

  it('가성비: 가격 낮은 순, 크기 미달은 작아요 표시, 가격 없는 행은 맨 뒤, 망 바닥까지 걸린 행은 0', () => {
    const it0 = itemOf(run(BUD, all), 'wheel');
    expect([it0.picked!, ...it0.candidates].map((p) => [p.badge, p.title, p.price])).toEqual([
      ['TOO_SMALL', small.title, null],
      ['LISTED_UNKNOWN', unread.title, null],
      ['LISTED_PASS', pass.title, null],
      ['LISTED_UNKNOWN', noPrice.title, null],
    ]);
  });
  it('72h 넘은 빌드도 같은 순서', () => {
    expect(titles(run(BUD, all, { buildAtMs: GEN_MS + 80 * H }))).toEqual(titles(run(BUD, all)));
  });
  it('가성비도 FOOD 는 빈자리, 규칙 0 품목은 △, 판매처 링크 있는 운영자 상품이 있으면 자동 채움 없음', () => {
    const v = run(BUD, [won('햄스터 사료 1kg', 100, {}, 'food'), won('햄스터 나무 은신처', 100, {}, 'hideout')]);
    expect(itemOf(v, 'food').picked).toBeNull();
    expect(itemOf(v, 'hideout').picked).toMatchObject({ badge: 'CHECK_NEEDED' });
    const linked = products((x) => {
      for (const p of x) if (p.supplyItemId === 'wheel') p.offers = [{ shop: 'NAVER', url: 'https://smartstore.naver.com/s/products/1', priceKrw: null, priceCheckedAt: null }];
    });
    expect(itemOf(run(BUD, all, { products: linked }), 'wheel').picked).toBeNull();
  });
  it('균형: 미달 0, 가성비가 보인 상품(링크·사진)을 빼고 중간값 0.5~1.5배 안의 첫 행이 대표', () => {
    const hs = [100, 200, 300, 400, 5000, 1000, 900].map((n, i) => won(`햄스터 나무 은신처 ${i}호`, n, {}, 'hideout')); // 중간값 400
    const twin = won('햄스터 나무 은신처 쌍둥이', 410, { imageUrl: 'https://ae-pic-a1.aliexpress-media.com/t.jpg' }, 'hideout');
    const bud = run(BUD, [...hs, small]);
    expect(titles(bud, 'hideout')).toEqual(hs.slice(0, 4).map((x) => x.title));
    const shown = new Map(shownFeedKeys(bud));
    // 남은 5000·1000·900 은 모두 밴드(200~600) 밖 → 중간값에 가장 가까운 900
    const bal = run(BAL, [...hs, small], { shownElsewhere: shown });
    expect(titles(bal, 'hideout')).toEqual([hs[6]!.title, hs[4]!.title, hs[5]!.title]);
    expect(titles(bal)).toEqual([]);
    const mid = won('햄스터 나무 은신처 중간', 450, {}, 'hideout');
    expect(titles(run(BAL, [...hs, mid], { shownElsewhere: shown }), 'hideout')[0]).toBe(mid.title);
    const keyed = new Map([['hideout', new Set([twin.imageUrl!])]]);
    expect(titles(run(BAL, [twin, mid], { shownElsewhere: keyed }), 'hideout')).toEqual([mid.title]);
  });
  it('균형: 남는 행이 없으면 겹쳐도 채운다', () => {
    const only = won('햄스터 나무 은신처', 100, {}, 'hideout');
    expect(titles(run(BAL, [only], { shownElsewhere: shownFeedKeys(run(BUD, [only])) }), 'hideout')).toEqual([only.title]);
  });
});

describe('setPicksAt — 런타임 강등(feedDataAt 와 같은 기준)', () => {
  const ok = row('wheel', '햄스터 쳇바퀴 26cm 통면', { price: { amount: 15000, currency: 'KRW' } });
  const ok2 = row('wheel', '햄스터 쳇바퀴 24cm 통면');
  const v = resolveSetPicks(
    cat,
    input({ feed: { rows: [ok, ok2], generatedAt: GEN, fixture: false }, picks: [pick('wheel', { kind: 'FEED', provider: 'COUPANG', productId: feedRowPickKey(ok.url)! })] }),
  )!;
  it('72h 이내 → 같은 객체', () => {
    expect(setPicksAt(v, GEN_MS + 72 * H)).toBe(v);
  });
  it('K9: 피드 행은 가격이 없어 72h~168h 에도 같은 객체', () => {
    expect(itemOf(v, 'wheel').picked!.price).toBeNull();
    expect(setPicksAt(v, GEN_MS + 73 * H)).toBe(v);
    expect(setPicksAt(v, GEN_MS + 168 * H)).toBe(v);
  });
  it('168h 초과·미래 → 피드 상품 제거(빈자리), 후보 수 감소', () => {
    for (const t of [GEN_MS + 169 * H, GEN_MS - H]) {
      const d = setPicksAt(v, t);
      const w = itemOf(d, 'wheel');
      expect(w.picked).toBeNull();
      expect(w.reason).toBeNull();
      expect(w.candidateTotal).toBe(itemOf(v, 'wheel').candidateTotal - 1);
      expect(w.candidateFeedCount).toBe(0);
      expect(d.totals.emptyItemIds).toContain('wheel');
      expect(d.feedFreshMs).toBeNull();
    }
  });
  it('피드를 안 쓴 세트 → 같은 객체', () => {
    const plain = resolveSetPicks(cat, input())!;
    expect(setPicksAt(plain, GEN_MS + 1000 * H)).toBe(plain);
  });
});

describe('resolveSetPicks — 「미확인」 빈자리 채움(불변식 3 개정 12/15)', () => {
  const unknown = row('wheel', '햄스터 쳇바퀴');
  const pass = row('wheel', '햄스터 쳇바퀴 26cm 통면');
  const bad = row('wheel', '햄스터 쳇바퀴 메쉬');
  const view = (rows: FeedRowIn[], over: Partial<ResolveSetPicksInput> = {}) =>
    itemOf(resolveSetPicks(cat, input({ feed: { rows, generatedAt: GEN, fixture: false }, products: [], ...over }))!, 'wheel');

  it('통과 행도 운영자 상품도 없는 빈자리 → 미확인 행(badge LISTED_UNKNOWN·판정 null·qty 1·이유 없음)', () => {
    const it0 = view([bad, unknown]);
    expect(it0.picked).toMatchObject({ source: 'FEED', badge: 'LISTED_UNKNOWN', verdict: null, title: unknown.title, price: null });
    expect(it0.picked!.specValues).toEqual({});
    expect(it0).toMatchObject({ qty: 1, reason: null, candidateFeedCount: 0 });
  });

  it('통과 행이 있으면 통과 행이 대표, 걸리는 행만 있으면 빈자리, 링크 없는 운영자 상품만 있으면 채운다', () => {
    expect(view([unknown, pass]).picked).toMatchObject({ badge: 'LISTED_PASS', title: pass.title });
    expect(view([bad]).picked).toBeNull();
    expect(view([unknown], { products: products() }).picked).toMatchObject({ badge: 'LISTED_UNKNOWN', title: unknown.title });
  });

  it('판매·인기순 배치(Kenny 12/15): 미확인 행이 여럿이면 대표 1 + 후보 3 = 4개, 순서는 행 순서(rank) 그대로, 대표는 후보에 안 겹친다', () => {
    const us = [1, 2, 3, 4, 5].map((n) => row('wheel', `햄스터 쳇바퀴 ${n}호`, { rank: n }));
    const it0 = view([...us, bad]);
    expect(it0.picked).toMatchObject({ badge: 'LISTED_UNKNOWN', title: us[0]!.title });
    expect(it0.candidates.map((c) => c.title)).toEqual([us[1]!.title, us[2]!.title, us[3]!.title]);
    expect(it0.candidates.every((c) => c.badge === 'LISTED_UNKNOWN')).toBe(true);
    expect(it0.candidateTotal).toBe(4);
    expect(view([...us, row('wheel', '햄스터 쳇바퀴 26cm 통면')]).candidates.every((c) => c.badge === 'LISTED_PASS')).toBe(true); // 통과 행이 있으면 미확인은 섞지 않는다
  });

  it('미확인 행을 고른 픽은 통과 행이 없을 때만 살아난다', () => {
    const picks = [pick('wheel', { kind: 'FEED', provider: 'COUPANG', productId: feedRowPickKey(unknown.url)! }, { qty: 2 })];
    expect(view([unknown], { picks, products: products() })).toMatchObject({ qty: 2, picked: { badge: 'LISTED_UNKNOWN' } });
    expect(view([unknown, pass], { picks })).toMatchObject({ qty: 1, reason: null, picked: { badge: 'LISTED_PASS' } });
  });
});
