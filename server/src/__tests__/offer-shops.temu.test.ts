// 테무(TEMU) 4번째 판매처 자리 — 승인 설정이 있을 때만 세트 상세·구매 목록·리스트에 나온다(꺼짐 = 출력 바이트 불변, fail-closed).
//   시드·설정은 메모리 사본(디스크 무변경). 엔진은 파일을 읽지 않고 로더 결과(enabledOfferShops)만 받는다.
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { OFFER_HOSTS, OFFER_SHOPS, offerShopShown, offerUrlProblem, type CuratedProductRec, type SeedBundle, type SetPickRec } from '../engine/index.js';
import { buildSite, type BuildSiteOptions, type SiteBuild } from '../prerender/site.js';
import { enabledOfferShopsFrom, jsonDuplicateKeys, loadEnabledOfferShops } from '../shops/offer-shops.js';
import { realSeed } from './fixtures/prerender-seed.js';

type Rec = Record<string, unknown> & { offer: { enabled: boolean; hosts: string[] }; disclosure: Record<string, string> | null; firstOn: Record<string, string> | null };
const here = dirname(fileURLToPath(import.meta.url));
const TEMPLATE = readFileSync(join(here, '..', '..', '..', 'client', 'index.html'), 'utf8');
const SHOPS_PATH = join(here, '..', '..', 'affiliate', 'affiliate-shops.json');
const realShops = (): { version: number; shops: Rec[] } => JSON.parse(readFileSync(SHOPS_PATH, 'utf8'));
const AS_OF = '2026-12-10';
const DW = 'hamster-dwarf';
const TEMU_URL = 'https://www.temu.com/kr/goods-g-12345.html';
const COUPANG_URL = 'https://www.coupang.com/vp/products/1';
const NOTE = '이 게시물은 테무 제휴 활동의 일환으로 수수료를 제공받을 수 있습니다.';

const pick: SetPickRec = {
  id: 'pick-cage',
  bundleId: 'sb-dwarf-balanced',
  supplyItemId: 'cage',
  productRef: { kind: 'CURATED', id: 'cp-dw-001' },
  qty: 1,
  reason: '기준을 넘는 상품이에요',
  pickedBy: 'operator-test',
  pickedAt: '2026-12-01',
};
const seedWith = (offers: CuratedProductRec['offers']): SeedBundle => {
  const s = structuredClone(realSeed());
  (s.curatedProducts.find((x) => x.id === 'cp-dw-001') as CuratedProductRec).offers = offers;
  return s;
};
const temuOffer = { shop: 'TEMU' as const, url: TEMU_URL, priceKrw: 12000, priceCheckedAt: '2026-12-01' };
const coupangOffer = { shop: 'COUPANG' as const, url: COUPANG_URL, priceKrw: null, priceCheckedAt: null };
const build = (seed: SeedBundle, extra: Partial<BuildSiteOptions> = {}): SiteBuild =>
  buildSite(seed, { template: TEMPLATE, origin: 'http://localhost:3001', seedDigest: 'a'.repeat(64), asOf: AS_OF, setPicks: [pick], ...extra });
const pageOf = (b: SiteBuild, suffix: string): string => {
  const dw = b.model.types.find((t) => t.id === DW)!;
  const r = b.routes.find((x) => x.path === `/${dw.slug}/${suffix}`);
  if (!r) throw new Error(`라우트 없음 ${suffix}`);
  return b.files.get(r.file)!;
};
const DETAIL = 'setup/sb-dwarf-balanced';
const BUY = 'setup/sb-dwarf-balanced/buy';
const filesObj = (b: SiteBuild): [string, string][] => [...b.files.entries()].sort(([x], [y]) => (x < y ? -1 : 1));

/** 승인 완비 가짜 설정(메모리) — TEMU 켬. */
function approved(mut: (s: Rec) => void = () => {}): unknown {
  const c = realShops();
  const t = c.shops.find((s) => s.shopId === 'TEMU')!;
  t.offer.enabled = true;
  t.disclosure = { ko: NOTE, source: 'test fixture', checkedAt: '2026-12-12', approvedBy: 'kenny', approvedAt: '2026-12-12' };
  t.firstOn = { approvedBy: 'kenny', approvedAt: '2026-12-12' };
  mut(t);
  return c;
}

describe('TEMU — 호스트·상수 패리티', () => {
  it('OFFER_SHOPS 에 TEMU, 호스트는 설정 파일 TEMU offer.hosts 와 정확히 동일', () => {
    expect(OFFER_SHOPS).toContain('TEMU');
    const t = realShops().shops.find((s) => s.shopId === 'TEMU')!;
    expect([...OFFER_HOSTS.TEMU]).toEqual(t.offer.hosts);
  });
  it('mjs OFFER_HOSTS 와 같다(시드 검증 독립 구현)', async () => {
    const mjs = (await import(pathToFileURL(join(here, '..', '..', '..', 'scripts', 'lib', 'seed-exposure.mjs')).href)) as { OFFER_HOSTS: Record<string, readonly string[]>; offerUrlAllowed: (u: string) => boolean };
    expect(mjs.OFFER_HOSTS).toEqual(OFFER_HOSTS);
    expect(mjs.offerUrlAllowed(TEMU_URL)).toBe(true);
  });
  it('시드 형식 검증은 TEMU 호스트를 통과·다른 호스트는 거부', () => {
    expect(offerUrlProblem('TEMU', TEMU_URL)).toBeNull();
    expect(offerUrlProblem('TEMU', 'https://m.temu.com/x')).not.toBeNull();
    expect(offerUrlProblem('TEMU', 'https://www.temu.com/')).not.toBeNull();
  });
  it('offerShopShown: 기존 3몰은 항상, TEMU 는 켜진 집합에 있을 때만', () => {
    expect(offerShopShown('COUPANG', undefined)).toBe(true);
    expect(offerShopShown('TEMU', undefined)).toBe(false);
    expect(offerShopShown('TEMU', [])).toBe(false);
    expect(offerShopShown('TEMU', ['TEMU'])).toBe(true);
  });
});

describe('TEMU — 로더(fail-closed)', () => {
  it('실제 설정(꺼짐) → 빈 집합', () => {
    const r = loadEnabledOfferShops();
    expect(r).toEqual({ shops: [], disclosures: {}, problem: null });
  });
  it('승인 완비 → 켜짐 + 고지 문안', () => {
    expect(enabledOfferShopsFrom(approved())).toEqual({ shops: ['TEMU'], disclosures: { TEMU: NOTE }, problem: null });
  });
  it('disclosure·firstOn 누락·빈 승인 필드는 숨김(스키마 검증 실패 → 전부 숨김 포함)', () => {
    const cases: [string, (t: Rec) => void][] = [
      ['disclosure null', (t) => (t.disclosure = null)],
      ['firstOn null', (t) => (t.firstOn = null)],
      ['approvedBy 빈 값', (t) => (t.disclosure.approvedBy = '')],
      ['checkedAt 빈 값', (t) => (t.disclosure.checkedAt = '')],
      ['ko 빈 값', (t) => (t.disclosure.ko = '')],
      ['offer.enabled false', (t) => (t.offer.enabled = false)],
    ];
    for (const [name, mut] of cases) expect(enabledOfferShopsFrom(approved(mut)).shops, name).toEqual([]);
  });
  it('원문 중복 키(enabled·disclosure·firstOn) → 빈 집합(fail-closed)', () => {
    const raw = JSON.stringify(approved(), null, 2);
    const dup = (key: string, extra: string): string => raw.replace(new RegExp(`(\\n\\s*)"${key}":`, 'g'), (m, ws: string, off: number) => (off > raw.indexOf('"TEMU"') ? `${ws}"${key}": ${extra},${m}` : m));
    expect(loadEnabledOfferShops(() => raw).shops).toEqual(['TEMU']);
    for (const [key, extra] of [['enabled', 'false'], ['disclosure', 'null'], ['firstOn', 'null']] as const) {
      const text = dup(key, extra);
      expect(text, key).not.toBe(raw);
      expect(() => JSON.parse(text)).not.toThrow();
      const r = loadEnabledOfferShops(() => text);
      expect(r.shops, key).toEqual([]);
      expect(r.problem, key).toContain('중복 키');
    }
    expect(jsonDuplicateKeys('{"a":1,"b":{"a":2},"c":[{"a":1},{"a":2}]}')).toEqual([]);
    expect(jsonDuplicateKeys('{"a":1,"a":2}')).toEqual(['a']);
  });
  it('disclosure.ko 에 금지어(린트) → 그 몰만 숨김, 정규화 우회 형태 포함', () => {
    for (const bad of ['이 상품은 최저가 입니다', '최 저 가 보장', 'BEST 상품 고지', 'ＢＥＳＴ 고지', '최\u200b저가 고지', '판매순 1위']) {
      expect(enabledOfferShopsFrom(approved((t) => (t.disclosure!.ko = bad))).shops, bad).toEqual([]);
    }
  });
  it('호스트가 엔진 허용과 다르면 숨김', () => {
    expect(enabledOfferShopsFrom(approved((t) => (t.offer.hosts = ['www.temu.com', 'm.temu.com']))).shops).toEqual([]);
  });
  it('읽기 실패·JSON 오류·검증 실패 → 빈 집합 + problem', () => {
    expect(loadEnabledOfferShops(() => { throw new Error('ENOENT'); })).toMatchObject({ shops: [], problem: expect.stringContaining('읽기 실패') });
    expect(loadEnabledOfferShops(() => '{not json')).toMatchObject({ shops: [], problem: expect.stringContaining('읽기 실패') });
    expect(loadEnabledOfferShops(() => JSON.stringify({ version: 2, shops: [] }))).toMatchObject({ shops: [], problem: expect.stringContaining('검증 실패') });
    const bad = approved() as { shops: Rec[] };
    bad.shops[0].extra = 1;
    expect(enabledOfferShopsFrom(bad).shops).toEqual([]);
  });
});

describe('TEMU — 프리렌더 노출', () => {
  const baseline = build(realSeed());
  const shut = { shops: [], disclosures: {} };
  const on = enabledOfferShopsFrom(approved());

  it('(a)(e) 꺼짐: 시드에 TEMU offer 가 있어도 렌더 0 — 전 파일 바이트가 TEMU offer 없는 빌드와 같다', () => {
    const b = build(seedWith([temuOffer]));
    expect(filesObj(b)).toEqual(filesObj(baseline));
    for (const s of [DETAIL, BUY]) {
      const html = pageOf(b, s);
      expect(html).not.toContain('temu');
      expect(html).not.toContain('테무');
    }
  });
  it('(a) 꺼짐(옵션 없음·빈 집합·실제 설정 로더) 모두 같은 바이트', () => {
    const seed = seedWith([temuOffer]);
    const want = filesObj(baseline);
    expect(filesObj(build(seed, { enabledOfferShops: shut }))).toEqual(want);
    expect(filesObj(build(seed, { enabledOfferShops: loadEnabledOfferShops() }))).toEqual(want);
  });
  it('(a) 꺼짐 + TEMU 뒤 다른 offer: 다음 유효 offer(쿠팡)로 표시, 테무 흔적 0', () => {
    const b = build(seedWith([temuOffer, coupangOffer]));
    const detail = pageOf(b, DETAIL);
    expect(detail).toContain(`href="${COUPANG_URL}"`);
    expect(detail).not.toContain('temu');
    expect(filesObj(b)).toEqual(filesObj(build(seedWith([coupangOffer]))));
  });
  it('(b) 켜짐(승인 완비): 세트 상세·구매 목록에 링크·「테무에서 보기」·고지 한 줄', () => {
    const b = build(seedWith([temuOffer]), { enabledOfferShops: on });
    for (const s of [DETAIL, BUY]) {
      const main = /<main[\s\S]*?<\/main>/.exec(pageOf(b, s))![0];
      expect(main, s).toContain(`href="${TEMU_URL}"`);
      expect(main, s).toContain('data-ws-shop="TEMU"');
      expect(main, s).toContain('테무에서 보기');
      expect(main, s).toContain(`data-ws-shop-note="TEMU">${NOTE}</p>`);
      expect(main, s).not.toContain('sponsored');
      expect(main.match(/data-ws-shop-note=/g)?.length, s).toBe(1);
    }
    expect(pageOf(b, BUY)).toContain('테무');
  });
  it('(c) 켜졌지만 disclosure 또는 firstOn 누락 → 로더가 숨김 → 렌더 0(baseline 과 같음)', () => {
    for (const mut of [(t: Rec) => (t.disclosure = null), (t: Rec) => (t.firstOn = null)]) {
      const r = enabledOfferShopsFrom(approved(mut));
      expect(filesObj(build(seedWith([temuOffer]), { enabledOfferShops: r }))).toEqual(filesObj(baseline));
    }
  });
  it('(P3) 켜짐 + 시드 TEMU offer 가 있어도 픽 0·무효 픽(빈자리)이면 고지 DOM 0', () => {
    const seed = seedWith([temuOffer]);
    const noPick = build(seed, { setPicks: [], enabledOfferShops: on });
    expect(pageOf(noPick, DETAIL)).not.toContain('data-ws-shop-note');
    const badPick = build(seed, { setPicks: [{ ...pick, productRef: { kind: 'CURATED', id: 'cp-none' } }], enabledOfferShops: on });
    expect(pageOf(badPick, DETAIL)).not.toContain('data-ws-shop-note');
    expect(pageOf(badPick, DETAIL)).not.toContain('temu');
  });
  it('(켜짐이어도) 시드 offers 에 TEMU 가 없으면 고지 DOM 0 — 링크 없는 화면에 고지를 싣지 않는다', () => {
    const b = build(realSeed(), { enabledOfferShops: on });
    expect(filesObj(b)).toEqual(filesObj(baseline));
  });
});
