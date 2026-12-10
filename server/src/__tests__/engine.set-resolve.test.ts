// S6 — resolveSetPicks(세트 상세·판매처별 구매 목록 모델) + feedRowPickKey + setTotals + setPicksAt.
//   실제 시드(난쟁이햄스터 VERIFIED 세트 2026-11-16 서명) 메모리 사본 + 손으로 만든 피드 행. 디스크 시드 무변경.
//   불변식 3(규격 미달·미검수 → 빈자리, specCheck 재계산) · 4(결제 0) · 7(AI_DRAFT 픽 0) · offers.priceKrw 표시 0(보류).
import { describe, expect, it } from 'vitest';
import {
  SET_CANDIDATES_MAX,
  buildSearchKeyword,
  createCatalog,
  feedRowPickKey,
  resolveRequirement,
  resolveSetPicks,
  setPicksAt,
  setTotals,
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
      `https://link.coupang.com/a/${'x'.repeat(65)}`,
    ]) {
      expect(feedRowPickKey(u), String(u)).toBeNull();
    }
  });
  it('로더 FEED_LINK_RE 를 통과한 링크는 늘 키가 나온다(쿠팡 전 범위·알리 64자 코드까지)', () => {
    const samples = [
      ['COUPANG', 'https://link.coupang.com/a/abcd'],
      ['COUPANG', `https://link.coupang.com/a/${'Z'.repeat(32)}`],
      ['ALIEXPRESS', 'https://s.click.aliexpress.com/e/_abcd'],
      ['ALIEXPRESS', `https://s.click.aliexpress.com/e/_${'a'.repeat(63)}`],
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

  it('노출 가능 상품 → MEETS_MIN 배지·운영자 링크(제휴 아님)·가격 null', () => {
    const v = resolveSetPicks(cat, input({ products: withOffer, picks: [pick('cage', { kind: 'CURATED', id: 'cp-dw-001' }, { qty: 2 })] }))!;
    const it = itemOf(v, 'cage');
    expect(it.picked).toMatchObject({ source: 'CURATED', productId: 'cp-dw-001', badge: 'MEETS_MIN', price: null, fixture: false });
    expect(it.picked!.link).toEqual({ shop: 'COUPANG', url: OFFER.url, affiliate: false });
    expect(it.qty).toBe(2);
    expect(it.reason).toBe('기준을 넘는 상품이에요');
    expect(v.totals).toMatchObject({ filled: 1, sumKrw: null, unknownCount: 1, hasAffiliate: false, openOrder: ['cage'] });
    expect(v.totals.shops).toEqual([{ shop: 'COUPANG', itemIds: ['cage'], subtotalKrw: null, unknownCount: 1 }]);
  });
  it('offers.priceKrw·priceCheckedAt 은 표시 모델 어디에도 없다(보류)', () => {
    const v = resolveSetPicks(cat, input({ products: withOffer, picks: [pick('cage', { kind: 'CURATED', id: 'cp-dw-001' })] }))!;
    const s = JSON.stringify(v);
    expect(s).not.toContain('987654');
    expect(s).not.toContain('priceKrw');
    expect(s).not.toContain('priceCheckedAt');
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

  it('규격 통과 행 → LISTED_PASS·제휴 링크·가격·확인일, 합계 = 단가×수량', () => {
    const v = resolveSetPicks(cat, input({ feed, picks: [fpick('wheel', ok, { qty: 2 }), fpick('bedding', bed)] }))!;
    const w = itemOf(v, 'wheel').picked!;
    expect(w).toMatchObject({ source: 'FEED', provider: 'COUPANG', badge: 'LISTED_PASS', verdict: 'OK', fixture: false, productId: null });
    expect(w.link).toEqual({ shop: 'COUPANG', url: ok.url, affiliate: true });
    expect(w.price).toEqual({ amountKrw: 15000, checkedOn: '2026-12-09' });
    expect(v.totals.sumKrw).toBe(15000 * 2 + 8000);
    expect(v.totals.checkedOn).toBe('2026-12-08'); // 가장 이른 확인일
    expect(v.totals.hasAffiliate).toBe(true);
    expect(v.totals.shops).toEqual([{ shop: 'COUPANG', itemIds: ['wheel', 'bedding'], subtotalKrw: 38000, unknownCount: 0 }]);
    expect(v.totals.openOrder).toEqual(['wheel', 'bedding']);
    expect(v.feedFreshMs).toBe(Date.UTC(2026, 11, 8, 13, 0, 0)); // feedFreshAt = 가장 이른 fetchedAt
  });
  it('최소 규격 미달·표면 미달 행을 고르면 빈자리(selectFeedRows 가 버림)', () => {
    for (const r of [below, mesh]) {
      const v = resolveSetPicks(cat, input({ feed, picks: [fpick('wheel', r)] }))!;
      expect(itemOf(v, 'wheel').picked, r.title).toBeNull();
    }
  });
  it('규칙 0 품목(은신처, CHECK_NEEDED △) → 빈자리 · 후보에도 피드 0', () => {
    const v = resolveSetPicks(cat, input({ feed, picks: [fpick('hideout', hide)] }))!;
    expect(itemOf(v, 'hideout').picked).toBeNull();
    expect(itemOf(v, 'hideout').candidates.every((c) => c.source === 'CURATED')).toBe(true);
  });
  it('FOOD 품목 피드 행 → 빈자리', () => {
    const food = row('food', '햄스터 사료 펠렛 500g');
    const v = resolveSetPicks(cat, input({ feed: { ...feed, rows: [...feed.rows, food] }, picks: [fpick('food', food)] }))!;
    expect(itemOf(v, 'food').picked).toBeNull();
  });
  it('피드 꺼짐(null) · 공급자 불일치 · 키 불일치 → 빈자리', () => {
    const cases: Array<[ResolveSetPicksInput['feed'], SetPickRec]> = [
      [null, fpick('wheel', ok)],
      [feed, pick('wheel', { kind: 'FEED', provider: 'ALIEXPRESS', productId: feedRowPickKey(ok.url)! })],
      [feed, pick('wheel', { kind: 'FEED', provider: 'COUPANG', productId: 'Nope999' })],
    ];
    for (const [f, p] of cases) {
      const v = resolveSetPicks(cat, input({ feed: f, picks: [p] }))!;
      expect(itemOf(v, 'wheel').picked).toBeNull();
    }
  });
  it('72h 넘은 피드(빌드 시점) → 가격 null·가격 확인 필요', () => {
    const v = resolveSetPicks(cat, input({ feed, buildAtMs: GEN_MS + 80 * H, picks: [fpick('wheel', ok)] }))!;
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
    const ok = row('wheel', '햄스터 쳇바퀴 26cm 통면', { price: { amount: 15000, currency: 'KRW' } });
    const v = resolveSetPicks(cat, input({ feed: { rows: [ok], generatedAt: GEN, fixture: false }, picks: [pick('wheel', { kind: 'FEED', provider: 'COUPANG', productId: feedRowPickKey(ok.url)! })] }))!;
    expect(v.totals.sumKrw).toBe(15000);
    const t = setTotals(v.items, ['wheel', 'cage']);
    expect(t).toMatchObject({ filled: 1, sumKrw: null, openOrder: [], shops: [], hasAffiliate: false });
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
  it('72h 초과 → 피드 가격 null, 합계 다시', () => {
    const d = setPicksAt(v, GEN_MS + 73 * H);
    expect(itemOf(d, 'wheel').picked!.price).toBeNull();
    expect(d.totals).toMatchObject({ sumKrw: null, unknownCount: 1 });
    expect(v.totals.sumKrw).toBe(15000); // 원본 불변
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
