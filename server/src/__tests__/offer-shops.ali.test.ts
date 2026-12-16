// 상품 상세(L7) 판매처 버튼 + 알리 제휴 링크(s.click) 승인 게이트 — 꺼짐 = 출력 바이트 불변, 승인 완비(가짜 메모리 설정) = 고지·rel.
//   시드·설정은 메모리 사본(디스크 무변경).
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { ALI_AFFILIATE_GATE, ALI_AFFILIATE_LINK_RE, offerShown, offerUrlProblem, type CuratedProductRec, type SeedBundle, type SetPickRec } from '../engine/index.js';
import { FEED_LINK_RE } from '../engine/providers.js';
import { buildSite, type BuildSiteOptions, type SiteBuild } from '../prerender/site.js';
import { enabledOfferShopsFrom, loadEnabledOfferShops } from '../shops/offer-shops.js';
import { realSeed } from './fixtures/prerender-seed.js';

type Rec = Record<string, unknown> & { offer: { enabled: boolean }; disclosure: Record<string, string> | null; firstOn: Record<string, string> | null };
const here = dirname(fileURLToPath(import.meta.url));
const TEMPLATE = readFileSync(join(here, '..', '..', '..', 'client', 'index.html'), 'utf8');
const SHOPS_PATH = join(here, '..', '..', 'affiliate', 'affiliate-shops.json');
const NOTE = '알리 제휴 링크를 통해 구매하면 수수료를 받을 수 있어요(시험 문안).';
const AFF = 'https://s.click.aliexpress.com/e/_AbCd1234';
const PLAIN = 'https://ko.aliexpress.com/item/1005001.html';
const COUPANG = 'https://www.coupang.com/vp/products/1';
const FEED_REL = 'sponsored nofollow noopener noreferrer';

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
const offer = (shop: 'ALIEXPRESS' | 'COUPANG', url: string, priceKrw: number | null = 12000, priceCheckedAt: string | null = '2026-12-01') => ({ shop, url, priceKrw, priceCheckedAt });
const seedWith = (offers: CuratedProductRec['offers']): SeedBundle => {
  const s = structuredClone(realSeed());
  (s.curatedProducts.find((x) => x.id === 'cp-dw-001') as CuratedProductRec).offers = offers;
  return s;
};
const build = (seed: SeedBundle, extra: Partial<BuildSiteOptions> = {}): SiteBuild =>
  buildSite(seed, { template: TEMPLATE, origin: 'http://localhost:3001', seedDigest: 'a'.repeat(64), asOf: '2026-12-10', setPicks: [pick], ...extra });
const pageOf = (b: SiteBuild, suffix: string): string => {
  const dw = b.model.types.find((t) => t.id === 'hamster-dwarf')!;
  const r = b.routes.find((x) => x.path === `/${dw.slug}/${suffix}`);
  if (!r) throw new Error(`라우트 없음 ${suffix}`);
  return b.files.get(r.file)!;
};
const DETAIL = 'setup/sb-dwarf-balanced';
const BUY = 'setup/sb-dwarf-balanced/buy';
const LIST = 'list/cage';
const L7 = 'products/cp-dw-001';
const SURFACES = [DETAIL, BUY, LIST, L7];
const filesObj = (b: SiteBuild): [string, string][] => [...b.files.entries()].sort(([x], [y]) => (x < y ? -1 : 1));
const footerOf = (html: string): string => /<footer[\s\S]*<\/footer>/.exec(html)![0];
const asideOf = (html: string): string => /<aside[^>]*data-ws-layer="L7"[\s\S]*?<\/aside>/.exec(html)![0];
/** href 가 url 인 모든 a 태그. */
const anchors = (html: string, url: string): string[] => html.match(/<a [^>]*>/g)!.filter((x) => x.includes(`href="${url}"`));

function approved(mut: (s: Rec) => void = () => {}): unknown {
  const c = JSON.parse(readFileSync(SHOPS_PATH, 'utf8')) as { shops: Array<Rec & { shopId: string }> };
  const t = c.shops.find((s) => s.shopId === 'ALIEXPRESS')!;
  t.disclosure = { ko: NOTE, source: 'test fixture', checkedAt: '2026-12-12', approvedBy: 'kenny', approvedAt: '2026-12-12' };
  t.firstOn = { approvedBy: 'kenny', approvedAt: '2026-12-12' };
  mut(t);
  return c;
}
const on = enabledOfferShopsFrom(approved());
const baseline = build(realSeed());

describe('알리 링크 형식', () => {
  const good = [AFF, 'https://s.click.aliexpress.com/s/abcd', 'https://s.click.aliexpress.com/a/abcd'];
  const bad = [
    'https://s.click.aliexpress.com/e/abcd',
    `${AFF}?aff_fsk=1`,
    'https://s.click.aliexpress.com/item/1.html',
    `${PLAIN}?aff_fcid=abc`,
    `${PLAIN}?spm=1&aff_platform=x`,
    `${PLAIN}?AFF_trace_key=x`,
    `${PLAIN}?a%66f_fsk=x`,
    `${PLAIN}?sk=_abc`,
    'https://www.aliexpress.com/item/1.html?tracking_id=me',
  ];
  it('설정·피드와 같은 정규식', () => expect(ALI_AFFILIATE_LINK_RE.source).toBe(FEED_LINK_RE.ALIEXPRESS.source));
  it('s.click 세 형식·일반 상품 주소(무해한 쿼리 포함) 통과, 그 밖 거부', () => {
    for (const u of [...good, PLAIN, `${PLAIN}?spm=a2g0o`, 'https://www.aliexpress.com/item/1.html']) expect(offerUrlProblem('ALIEXPRESS', u), u).toBeNull();
    for (const u of bad) expect(offerUrlProblem('ALIEXPRESS', u), u).not.toBeNull();
    expect(offerUrlProblem('COUPANG', AFF)).not.toBeNull();
  });
  it('mjs 시드 검증도 같은 판정', async () => {
    const mjs = (await import(pathToFileURL(join(here, '..', '..', '..', 'scripts', 'lib', 'seed-exposure.mjs')).href)) as { offerUrlAllowed: (u: string) => boolean };
    for (const u of [...good, PLAIN]) expect(mjs.offerUrlAllowed(u), u).toBe(true);
    for (const u of bad) expect(mjs.offerUrlAllowed(u), u).toBe(false);
  });
  it('offerShown: s.click 은 게이트 토큰이 있을 때만, 일반 주소는 항상', () => {
    expect(offerShown({ shop: 'ALIEXPRESS', url: AFF }, [])).toBe(false);
    expect(offerShown({ shop: 'ALIEXPRESS', url: AFF }, ['TEMU'])).toBe(false);
    expect(offerShown({ shop: 'ALIEXPRESS', url: AFF }, [ALI_AFFILIATE_GATE])).toBe(true);
    expect(offerShown({ shop: 'ALIEXPRESS', url: PLAIN }, undefined)).toBe(true);
  });
});

describe('알리 제휴 — 로더', () => {
  it('실제 설정(약관 checkedAt 빈 값·첫 ON 없음) → 꺼짐', () => expect(loadEnabledOfferShops().shops).toEqual([]));
  it('승인 완비 → 토큰 + 문안', () => expect(on).toEqual({ shops: [ALI_AFFILIATE_GATE], disclosures: { [ALI_AFFILIATE_GATE]: NOTE }, problem: null }));
  it('disclosure·firstOn·승인 필드 누락, 금지어 → 꺼짐', () => {
    const cases: Array<(t: Rec) => void> = [
      (t) => (t.disclosure = null),
      (t) => (t.firstOn = null),
      (t) => (t.disclosure!.approvedBy = ''),
      (t) => (t.disclosure!.approvedAt = ''),
      (t) => (t.disclosure!.checkedAt = ''),
      (t) => (t.disclosure!.ko = '최저가 고지'),
      (t) => (t.offer.enabled = false),
    ];
    for (const mut of cases) expect(enabledOfferShopsFrom(approved(mut)).shops, String(mut)).toEqual([]);
  });
});

describe('알리 제휴 — 프리렌더', () => {
  it('꺼짐: s.click offer 는 전 파일 바이트에 영향 0(문자열 0)', () => {
    for (const extra of [{}, { enabledOfferShops: loadEnabledOfferShops() }]) {
      const b = build(seedWith([offer('ALIEXPRESS', AFF)]), extra);
      expect(filesObj(b)).toEqual(filesObj(baseline));
      for (const [f, html] of b.files) expect(html.includes('s.click'), f).toBe(false);
    }
  });
  it('켜짐: 세트·구매·리스트·상품 상세에 rel=sponsored·고지(링크 옆 + 푸터), 쿠팡 고지 추가 0', () => {
    const b = build(seedWith([offer('ALIEXPRESS', AFF)]), { enabledOfferShops: on });
    for (const s of SURFACES) {
      const html = pageOf(b, s);
      const links = anchors(html, AFF);
      expect(links.length, s).toBeGreaterThan(0);
      for (const l of links) {
        expect(l, s).toContain(`rel="${FEED_REL}"`);
        const id = /aria-describedby="([^"]+)"/.exec(l)![1]!;
        expect(html, s).toMatch(new RegExp(`<p class="ws-t-meta ws-aff-note" id="${id}"[^>]*>${NOTE.replace(/[()]/g, '\\$&')}</p>`));
        expect(html.split(`id="${id}"`).length - 1, `${s} id 유일`).toBe(1);
      }
      expect(footerOf(html), s).toContain(NOTE);
      expect(html, s).not.toContain('data-ws-aff="note-a"');
      expect(footerOf(html), s).not.toContain('data-ws-aff="note-f"');
    }
  });
  it('일반 알리 주소: 꺼진 상태에서도 링크, rel 일반·고지 0', () => {
    const b = build(seedWith([offer('ALIEXPRESS', PLAIN)]));
    for (const s of SURFACES) {
      const html = pageOf(b, s);
      expect(anchors(html, PLAIN).length, s).toBeGreaterThan(0);
      expect(html, s).not.toContain('sponsored');
      expect(html, s).not.toContain('ws-aff-note');
    }
    // 켜져 있어도 일반 주소는 같은 바이트(고지 0)
    expect(filesObj(build(seedWith([offer('ALIEXPRESS', PLAIN)]), { enabledOfferShops: on }))).toEqual(filesObj(b));
  });
});

describe('상품 상세(L7) 판매처 버튼', () => {
  it('offers → 세트와 같은 버튼·가격+확인일·「최종 결제액과 다를 수 있어요」, 검색 버튼 유지, ws-data 에 offer', () => {
    const b = build(seedWith([offer('COUPANG', COUPANG)]));
    const html = pageOf(b, L7);
    const aside = asideOf(html);
    expect(aside).toContain(`href="${COUPANG}"`);
    expect(aside).toContain('class="ws-btn ws-btn--fill ws-set-go"');
    expect(aside).toContain('쿠팡에서 보기');
    expect(aside).toContain('data-ws-price="12000" data-ws-checked-on="2026-12-01"');
    expect(aside).toContain('최종 결제액과 다를 수 있어요');
    expect(aside).toContain('ws-search');
    expect(html).toContain('"priceKrw":12000');
  });
  it('오래된 가격 → 「가격 확인 필요」, 가격 없음 → 버튼만', () => {
    const stale = asideOf(pageOf(build(seedWith([offer('COUPANG', COUPANG, 12000, '2026-10-01')])), L7));
    expect(stale).toContain('data-ws-stale="1"');
    expect(stale).not.toContain('12,000');
    expect(stale).not.toContain('최종 결제액');
    const none = asideOf(pageOf(build(seedWith([offer('COUPANG', COUPANG, null, null)])), L7));
    expect(none).toContain(`href="${COUPANG}"`);
    expect(none).not.toContain('ws-set-price');
    expect(none).not.toContain('최종 결제액');
  });
  it('offers 없음 → 상품 상세 바이트 불변', () => {
    expect(pageOf(build(seedWith([])), L7)).toBe(pageOf(baseline, L7));
    expect(asideOf(pageOf(baseline, L7))).not.toContain('ws-set-go');
  });
});
