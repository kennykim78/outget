// seed:validate — set-picks.json SP00~SP07 + CuratedProduct.offers O01(01 plan D1·D3). 시험 행은 메모리 사본(디스크 시드 무변경).
import { describe, expect, it } from 'vitest';
import { OFFER_HOSTS, SET_PICK_FEED_PROVIDERS, offerShown, offerUrlProblem } from '../engine/index.js';
import { FEED_PROVIDERS } from '../engine/feed-types.js';
import type { RawSeed } from '../seed/common.js';
import { planSeedWrites, planSetPickWrites } from '../seed/plan.js';
import { readSeedDirRaw } from '../seed/read.js';
import { validateSeed } from '../seed/validate.js';
import { setPicksOf, type SetPicksInput } from '../seed/validate-setpicks.js';
import { mapCuratedProduct, mapSetPick } from '../seed/map.js';
import { asSeedBundle } from '../seed/read.js';
import { SEED_DIR } from './fixtures/prerender-seed.js';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const mjs = (await import(pathToFileURL(join(ROOT, 'scripts', 'lib', 'seed-exposure.mjs')).href)) as {
  OFFER_HOSTS: Record<string, readonly string[]>;
  offerUrlAllowed: (u: unknown) => boolean;
};

const NOW = '2026-12-14'; // cp-dw-101 확인일(2026-12-14) 이상
const base = readSeedDirRaw(SEED_DIR);

function pick(p: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: 'pick-dwarf-budget-cage',
    bundleId: 'sb-dwarf-budget',
    supplyItemId: 'cage',
    productRef: { kind: 'CURATED', id: 'cp-dw-001' },
    qty: 1,
    reason: '바닥 넓이가 기준을 넘는 케이지예요',
    pickedBy: 'operator-kenny',
    pickedAt: '2026-12-01',
    ...p,
  };
}
const feedPick = (p: Record<string, unknown> = {}): Record<string, unknown> =>
  pick({
    id: 'pick-syrian-budget-wheel',
    bundleId: 'sb-syrian-budget',
    supplyItemId: 'wheel',
    productRef: { kind: 'FEED', provider: 'ALIEXPRESS', productId: '1005001234567890' },
    ...p,
  });

function run(picks: SetPicksInput | undefined, mutate?: (raw: RawSeed) => void) {
  const raw: RawSeed = structuredClone(base.raw);
  mutate?.(raw);
  return validateSeed(raw, { now: NOW, signatures: base.signatures, setPicks: picks });
}
const data = (...rows: unknown[]): SetPicksInput => ({ missing: false, data: rows });
const rules = (res: ReturnType<typeof run>, rule: string) => res.errors.filter((e) => e.rule === rule);
const warns = (res: ReturnType<typeof run>, rule: string) => res.warnings.filter((e) => e.rule === rule);

describe('set-picks — 디스크·기본', () => {
  it('디스크 set-picks.json 은 빈 배열(S3 시작)이고 전체 검증 오류 0', () => {
    expect(base.setPicks).toEqual({ missing: false, data: [] });
    expect(run(base.setPicks).errors).toEqual([]);
  });
  it('파일 없음(missing) · 생략은 오류 0(고른 상품 0)', () => {
    expect(run({ missing: true }).errors).toEqual([]);
    expect(run(undefined).errors).toEqual([]);
    expect(setPicksOf({ missing: true })).toEqual([]);
  });
  it('올바른 CURATED·FEED 고르기는 오류 0', () => {
    const res = run(data(pick(), feedPick()));
    expect(res.errors).toEqual([]);
  });
  it('최상위 배열 아님 → SP00', () => {
    expect(rules(run({ missing: false, data: {} }), 'SP00')).toHaveLength(1);
  });
});

describe('set-picks — 형식 SP00', () => {
  it('알 수 없는 키·누락 키·id 형식·중복 id', () => {
    expect(rules(run(data(pick({ price: 1000 }))), 'SP00').map((e) => e.message)).toContain('알 수 없는 키 price');
    const noQty: Record<string, unknown> = { ...pick() };
    delete noQty.qty;
    expect(rules(run(data(noQty)), 'SP00').map((e) => e.message)).toContain('필수 키 누락 qty');
    expect(rules(run(data(pick({ id: 'Bad_ID' }))), 'SP00')).not.toHaveLength(0);
    expect(rules(run(data(pick(), pick({ supplyItemId: 'wheel', productRef: { kind: 'CURATED', id: 'cp-dw-003' } }))), 'SP00').map((e) => e.message)).toContain('중복 id');
  });
});

describe('set-picks — 세트·품목 SP01·SP02', () => {
  it('없는 세트 → SP01', () => {
    expect(rules(run(data(pick({ bundleId: 'sb-none' }))), 'SP01')).toHaveLength(1);
  });
  it('bundle.itemIds 밖 품목 → SP02 ERROR', () => {
    // sb-syrian-budget 의 itemIds 에 thermo 없음.
    const res = run(data(feedPick({ supplyItemId: 'thermo' })));
    expect(rules(res, 'SP02').some((e) => e.message.includes('itemIds 밖'))).toBe(true);
  });
  it('같은 세트·품목 두 번 → SP02', () => {
    const res = run(data(pick(), pick({ id: 'pick-dup', productRef: { kind: 'CURATED', id: 'cp-dw-002' } })));
    expect(rules(res, 'SP02').some((e) => e.message.includes('중복'))).toBe(true);
  });
  it('USED_MIX 세트는 WARN(카드 제외 — D2)', () => {
    const res = run(data(pick({ bundleId: 'sb-dwarf-reuse' })));
    expect(res.errors).toEqual([]);
    expect(warns(res, 'SP01')).toHaveLength(1);
  });
});

describe('set-picks — CURATED SP03·SP04(불변식 3)', () => {
  it('없는 상품·SLOT·품목 불일치·프로필 불일치 → SP03', () => {
    expect(rules(run(data(pick({ productRef: { kind: 'CURATED', id: 'cp-none' } }))), 'SP03')).toHaveLength(1);
    expect(rules(run(data(feedPick({ supplyItemId: 'cage', productRef: { kind: 'CURATED', id: 'cp-003' } }))), 'SP03').some((e) => e.message.includes('SLOT'))).toBe(true);
    expect(rules(run(data(pick({ productRef: { kind: 'CURATED', id: 'cp-dw-003' } }))), 'SP03').some((e) => e.message.includes('≠'))).toBe(true);
    expect(rules(run(data(feedPick({ supplyItemId: 'cage', productRef: { kind: 'CURATED', id: 'cp-dw-001' } }))), 'SP03').some((e) => e.message.includes('careProfileIds'))).toBe(true);
  });
  it('meetsMinSpec=false 상품 → SP04 ERROR', () => {
    const res = run(data(pick({ supplyItemId: 'water', productRef: { kind: 'CURATED', id: 'cp-dw-016' } })));
    expect(rules(res, 'SP04')).toHaveLength(1);
  });
  it('ACTIVE·VERIFIED 아님 → SP03 WARN(빈자리)', () => {
    const res = run(data(pick({ supplyItemId: 'bedding', productRef: { kind: 'CURATED', id: 'cp-dw-010' } })), (raw) => {
      const p = (raw.curatedProducts as Record<string, unknown>[]).find((r) => r.id === 'cp-dw-010')!;
      p.status = 'PAUSED';
    });
    expect(warns(res, 'SP03').some((w) => w.message.includes('ACTIVE·VERIFIED'))).toBe(true);
  });
});

describe('set-picks — FEED SP03·SP04(불변식 3·5)', () => {
  it('FOOD 품목 FEED → SP04 ERROR', () => {
    const res = run(data(feedPick({ supplyItemId: 'food' })));
    expect(rules(res, 'SP04').some((e) => e.message.includes('FOOD·HEALTH'))).toBe(true);
  });
  it('최소 규격 규칙 0개 품목(water·hideout) FEED → SP04 ERROR', () => {
    for (const it of ['water', 'hideout']) {
      const res = run(data(feedPick({ supplyItemId: it })));
      expect(rules(res, 'SP04').some((e) => e.message.includes('최소 규격 규칙 0개')), it).toBe(true);
    }
  });
  it('규칙 있는 품목(cage·wheel) FEED 는 통과', () => {
    expect(run(data(feedPick({ supplyItemId: 'cage' }))).errors).toEqual([]);
  });
  it('공급자·상품 번호 형식 → SP03', () => {
    expect(rules(run(data(feedPick({ productRef: { kind: 'FEED', provider: 'NAVER', productId: '1' } }))), 'SP03')).toHaveLength(1);
    expect(rules(run(data(feedPick({ productRef: { kind: 'FEED', provider: 'COUPANG', productId: 'a b' } }))), 'SP03')).toHaveLength(1);
    expect(rules(run(data(feedPick({ productRef: { kind: 'OTHER' } }))), 'SP03')).toHaveLength(1);
  });
  it('FEED 공급자 목록 = engine FEED_PROVIDERS(패리티)', () => {
    expect([...SET_PICK_FEED_PROVIDERS]).toEqual([...FEED_PROVIDERS]);
  });
});

describe('set-picks — 고른 사람·이유·수량(불변식 5·7)', () => {
  it('pickedBy AI_DRAFT 표지 → SP05 ERROR', () => {
    for (const who of ['AI_DRAFT', 'ai_draft', 'AI-DRAFT']) {
      expect(rules(run(data(pick({ pickedBy: who }))), 'SP05'), who).toHaveLength(1);
    }
  });
  it('pickedAt 형식·미래 → SP05', () => {
    expect(rules(run(data(pick({ pickedAt: '2026/12/01' }))), 'SP05')).toHaveLength(1);
    expect(rules(run(data(pick({ pickedAt: '2026-12-15' }))), 'SP05')).toHaveLength(1);
  });
  it('qty 0·소수·21 → SP06', () => {
    for (const q of [0, 1.5, 21, '1']) expect(rules(run(data(pick({ qty: q }))), 'SP06'), String(q)).toHaveLength(1);
  });
  it('이유: 빈 값·41자·금지어·URL·가격 → SP07', () => {
    expect(rules(run(data(pick({ reason: '' }))), 'SP07')).toHaveLength(1);
    expect(rules(run(data(pick({ reason: '가'.repeat(41) }))), 'SP07')).toHaveLength(1);
    expect(rules(run(data(pick({ reason: '가'.repeat(40) }))), 'SP07')).toHaveLength(0);
    expect(rules(run(data(pick({ reason: '최저가 케이지예요' }))), 'SP07').length).toBeGreaterThan(0);
    expect(rules(run(data(pick({ reason: 'coupang.com 에서 봤어요' }))), 'SP07').length).toBeGreaterThan(0);
    expect(rules(run(data(pick({ reason: '3만원대 케이지예요' }))), 'SP07').length).toBeGreaterThan(0);
  });
});

describe('CuratedProduct.offers — O01(불변식 1)', () => {
  const withOffers = (offers: unknown) =>
    run(undefined, (raw) => {
      const p = (raw.curatedProducts as Record<string, unknown>[]).find((r) => r.id === 'cp-dw-001')!;
      p.offers = offers;
    });
  const ok = { shop: 'COUPANG', url: 'https://www.coupang.com/vp/products/123', priceKrw: 32000, priceCheckedAt: '2026-12-01' };
  it('올바른 판매처 링크·가격 null 짝은 오류 0', () => {
    expect(withOffers([ok, { shop: 'NAVER', url: 'https://smartstore.naver.com/shop/products/1', priceKrw: null, priceCheckedAt: null }]).errors).toEqual([]);
  });
  it('허용 호스트 밖·http·userinfo·포트·호스트만·판매처 불일치 → O01 ERROR', () => {
    for (const url of [
      'https://evil.example.com/vp/products/1',
      'http://www.coupang.com/vp/products/1',
      'https://a:b@www.coupang.com/vp/products/1',
      'https://www.coupang.com:8443/vp/products/1',
      'https://www.coupang.com/',
      'https://smartstore.naver.com/shop/products/1',
      'https://www.coupang.com.evil.example/x',
    ]) {
      expect(rules(withOffers([{ ...ok, url }]), 'O01').length, url).toBeGreaterThan(0);
    }
  });
  it('가격·확인일 짝·형식·미래·키', () => {
    expect(rules(withOffers([{ ...ok, priceCheckedAt: null }]), 'O01')).toHaveLength(1);
    expect(rules(withOffers([{ ...ok, priceKrw: -1 }]), 'O01')).toHaveLength(1);
    expect(rules(withOffers([{ ...ok, priceCheckedAt: '2026-12-31' }]), 'O01')).toHaveLength(1);
    expect(rules(withOffers([{ ...ok, extra: 1 }]), 'O01')).toHaveLength(1);
    expect(rules(withOffers([ok, ok]), 'O01')).toHaveLength(1);
  });
  it('offers 가 배열이 아니면 S03', () => {
    expect(rules(withOffers('x'), 'S03')).toHaveLength(1);
  });
  it('SLOT 행은 판매처 링크 금지', () => {
    const res = run(undefined, (raw) => {
      (raw.curatedProducts as Record<string, unknown>[]).find((r) => r.id === 'cp-001')!.offers = [ok];
    });
    expect(rules(res, 'O01').some((e) => e.message.includes('SLOT'))).toBe(true);
  });
  it('스캐너 C1-SEEDURL 예외(seed-exposure.mjs) 호스트 표·판정 패리티', () => {
    expect(mjs.OFFER_HOSTS).toEqual(OFFER_HOSTS);
    for (const url of [
      'https://www.coupang.com/vp/products/1',
      'https://s.click.aliexpress.com/e/_abcd',
      'https://evil.example.com/p/1',
      'http://www.coupang.com/vp/products/1',
      'https://a@www.coupang.com/p',
      'https://www.coupang.com:444/p',
      'https://www.coupang.com/',
    ]) {
      const engineOk = Object.keys(OFFER_HOSTS).some((s) => offerUrlProblem(s, url) === null);
      expect(mjs.offerUrlAllowed(url), url).toBe(engineOk);
    }
  });
  it('제휴 리디렉터: link.coupang 은 offers 에서 거부, s.click 은 형식만 통과하고 승인 토큰 없이는 숨김', () => {
    expect(offerUrlProblem('COUPANG', 'https://link.coupang.com/a/abc')).not.toBeNull();
    const aff = { shop: 'ALIEXPRESS' as const, url: 'https://s.click.aliexpress.com/e/_abcd' };
    expect(offerUrlProblem(aff.shop, aff.url)).toBeNull();
    expect(offerShown(aff, undefined)).toBe(false);
    expect(offerShown(aff, [])).toBe(false);
    expect(offerUrlProblem('COUPANG', aff.url)).not.toBeNull();
    expect(offerUrlProblem('ALIEXPRESS', 'https://ko.aliexpress.com/item/1005001234567890.html')).toBeNull();
  });
  it('offerUrlProblem 호스트 표 = 판매처별 정확 일치', () => {
    for (const [shop, hosts] of Object.entries(OFFER_HOSTS)) {
      for (const h of hosts) expect(offerUrlProblem(shop, `https://${h}/p/1`), `${shop} ${h}`).toBeNull();
    }
  });
});

describe('로더 — SetPick 쓰기·offers 열', () => {
  const b = asSeedBundle(base.raw);
  const main = planSeedWrites(b, () => true);
  it('고르기 0 이면 지우기 1개만 앞에 붙고 기존 계획은 그대로', () => {
    const ops = planSetPickWrites(b, [], main);
    expect(ops[0]).toEqual({ op: 'deleteMany', model: 'setPick', where: {} });
    expect(ops.slice(1)).toEqual(main);
  });
  it('고르기 있으면 맨 뒤 insertMany(productRef 를 열로 편다)', () => {
    const picks = setPicksOf(data(pick(), feedPick()));
    const ops = planSetPickWrites(b, picks, main, { prune: false });
    expect(ops[0]).toEqual({ op: 'deleteMany', model: 'setPick', where: { bundleId: { in: b.setupBundles.map((x) => x.id) } } });
    const last = ops[ops.length - 1];
    expect(last).toEqual({ op: 'insertMany', model: 'setPick', rows: picks.map(mapSetPick) });
    expect(mapSetPick(picks[1])).toMatchObject({ refKind: 'FEED', curatedProductId: null, feedProvider: 'ALIEXPRESS', feedProductId: '1005001234567890' });
  });
  it('mapCuratedProduct.offers = JSON 문자열(없으면 "[]")', () => {
    expect(mapCuratedProduct(b.curatedProducts[0], false).offers).toBe('[]');
  });
});
