// S7 — 세트 상세·구매 목록·공용 리스트·/search 라우트와 서버 렌더(05 §4.2~4.4) + S15 /vet 검색 마크업.
//   실시드 메모리 사본(난쟁이햄스터 VERIFIED 세트) + 손으로 만든 set-picks. 디스크 시드·set-picks.json 무변경.
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { CuratedProductRec, SeedBundle, SetPickRec } from '../engine/index.js';
import { naverMapSearchUrl } from '../engine/index.js';
import { buildSite, type SiteBuild } from '../prerender/site.js';
import { COPY } from '../prerender/copy.js';
import { renderSetBuy, renderSetDetail } from '../prerender/pages/set.js';
import { lintText } from '../seed/lint.js';
import { realSeed } from './fixtures/prerender-seed.js';

const here = dirname(fileURLToPath(import.meta.url));
const TEMPLATE = readFileSync(join(here, '..', '..', '..', 'client', 'index.html'), 'utf8');
const AS_OF = '2026-12-10';
const DW = 'hamster-dwarf';

const build = (seed: SeedBundle, setPicks?: SetPickRec[]): SiteBuild =>
  buildSite(seed, { template: TEMPLATE, origin: 'http://localhost:3001', seedDigest: 'a'.repeat(64), asOf: AS_OF, ...(setPicks ? { setPicks } : {}) });

const pick = (item: string, id: string, over: Partial<SetPickRec> = {}): SetPickRec => ({
  id: `pick-${item}`,
  bundleId: 'sb-dwarf-balanced',
  supplyItemId: item,
  productRef: { kind: 'CURATED', id },
  qty: 1,
  reason: '기준을 넘는 상품이에요',
  pickedBy: 'operator-test',
  pickedAt: '2026-12-01',
  ...over,
});

const OFFER_URL = 'https://www.coupang.com/vp/products/1';
const withOffer = (): SeedBundle => {
  const s = structuredClone(realSeed());
  const p = s.curatedProducts.find((x) => x.id === 'cp-dw-001') as CuratedProductRec;
  p.offers = [{ shop: 'COUPANG', url: OFFER_URL, priceKrw: 987654, priceCheckedAt: '2026-12-01' }];
  return s;
};

const page = (b: SiteBuild, path: string): string => {
  const r = b.routes.find((x) => x.path === path);
  if (!r) throw new Error(`라우트 없음 ${path}`);
  return b.files.get(r.file)!;
};
const mainOf = (html: string): string => /<main[\s\S]*?<\/main>/.exec(html)![0];
const visible = (html: string): string =>
  html
    .replace(/<script[\s\S]*?<\/script>/g, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&[a-z#0-9]+;/g, ' ');

describe('S7 라우트 계획', () => {
  const b = build(realSeed());
  const dw = b.model.types.find((t) => t.id === DW)!;
  const base = `/${dw.slug}`;

  it('세트 상세 = SET_TIERS 노출 세트만(USED_MIX·DRAFT 0), 색인', () => {
    const sets = b.routes.filter((r) => r.kind === 'SET_DETAIL');
    expect(sets.map((r) => r.path).sort()).toEqual([`${base}/setup/sb-dwarf-balanced`, `${base}/setup/sb-dwarf-budget`]);
    expect(sets.every((r) => r.indexable && r.typeId === DW && r.bundleId !== undefined)).toBe(true);
  });
  it('set-picks 0 → 구매 목록 라우트 0', () => {
    expect(b.routes.some((r) => r.kind === 'SET_BUY')).toBe(false);
  });
  it('공용 리스트 = 노출 요구사항마다, 상품 0 이면 noindex·sitemap 제외', () => {
    const lists = b.routes.filter((r) => r.kind === 'ITEM_LIST' && r.typeId === DW);
    expect(lists.map((r) => r.itemId).sort()).toEqual(dw.requirements.map((r) => r.item.id).sort());
    for (const r of lists) {
      const n = dw.requirements.find((x) => x.item.id === r.itemId)!.products.length;
      expect(r.indexable, r.path).toBe(n > 0);
      expect(b.files.get('sitemap.xml')!.includes(`${r.path}<`), r.path).toBe(n > 0);
    }
  });
  it('/search 1개, noindex', () => {
    const s = b.routes.filter((r) => r.kind === 'SEARCH');
    expect(s.map((r) => r.path)).toEqual(['/search']);
    expect(page(b, '/search')).toContain('<meta name="robots" content="noindex">');
  });
  it('manifest 에 bundleId', () => {
    expect(b.manifest.routes.find((r) => r.kind === 'SET_DETAIL')!.bundleId).toMatch(/^sb-dwarf-/);
  });
  it('/setup 카드 제목 → 세트 상세 링크(USED_MIX 는 링크 0)', () => {
    const html = page(b, `${base}/setup`);
    expect(html).toContain(`<h2><a href="${base}/setup/sb-dwarf-balanced">`);
    expect(html).not.toContain(`/setup/sb-dwarf-reuse"`);
  });
});

describe('S7 세트 상세 렌더', () => {
  it('서명 전(픽 0): 빈자리 + 서명 전 문장 + 참고 범위, 구매 목록 링크 0, 금액 0', () => {
    const b = build(realSeed());
    const dw = b.model.types.find((t) => t.id === DW)!;
    const html = page(b, `/${dw.slug}/setup/sb-dwarf-balanced`);
    const main = mainOf(html);
    expect(main).toContain('data-ws-route="SET_DETAIL"');
    expect(main).toContain(COPY.set.unsigned);
    expect(main).not.toContain('data-ws-set-buy');
    expect(main).toContain('ws-set-row--empty');
    expect(main).not.toContain('ws-set-row--picked');
    expect(main).not.toMatch(/\d원/);
    expect(main).toContain('data-ws-set-summary');
    expect(main).not.toContain('data-ws-total');
  });
  it('픽 있음: 운영자 링크(제휴 아님) + 가격 확인 필요, offers.priceKrw 표시 0, 구매 목록 링크', () => {
    const b = build(withOffer(), [pick('cage', 'cp-dw-001', { qty: 2 })]);
    const dw = b.model.types.find((t) => t.id === DW)!;
    const main = mainOf(page(b, `/${dw.slug}/setup/sb-dwarf-balanced`));
    expect(main).toContain('data-ws-set-item="cage" data-ws-source="CURATED" data-ws-shop="COUPANG" data-ws-qty="2"');
    expect(main).toContain(`href="${OFFER_URL}" target="_blank" rel="noopener noreferrer"`);
    expect(main).not.toContain('sponsored');
    expect(main).not.toContain('987,654');
    expect(main).not.toContain('987654');
    expect(main).toContain(COPY.set.priceNeeded);
    expect(main).toContain('data-ws-owned="cage"');
    expect(main).toContain(`href="/${dw.slug}/setup/sb-dwarf-balanced/buy" data-ws-set-buy`);
    expect(main).not.toContain(COPY.set.unsigned);
  });
  it('가시 텍스트 금지어 0(구매·가성비 해제분 제외), 결제·장바구니 0, 위치 0', () => {
    const b = build(withOffer(), [pick('cage', 'cp-dw-001')]);
    const dw = b.model.types.find((t) => t.id === DW)!;
    for (const p of [`/${dw.slug}/setup/sb-dwarf-balanced`, `/${dw.slug}/setup/sb-dwarf-balanced/buy`, `/${dw.slug}/list/cage`, '/search']) {
      const text = visible(mainOf(page(b, p)));
      expect(lintText(text), p).toEqual([]);
      expect(text, p).not.toMatch(/장바구니|결제하기|현재 위치를|세트/);
    }
  });
});

describe('S7 구매 목록', () => {
  const b = build(withOffer(), [pick('cage', 'cp-dw-001')]);
  const dw = b.model.types.find((t) => t.id === DW)!;
  const path = `/${dw.slug}/setup/sb-dwarf-balanced/buy`;

  it('SET_BUY noindex, sitemap 제외', () => {
    const r = b.routes.find((x) => x.path === path)!;
    expect(r.kind).toBe('SET_BUY');
    expect(r.indexable).toBe(false);
    expect(b.files.get('sitemap.xml')!).not.toContain('/buy<');
    expect(page(b, path)).toContain('<meta name="robots" content="noindex">');
  });
  it('「다음 상품 열기 1/N」 한 개 + 판매처 묶음 훅, 타이머 0', () => {
    const main = mainOf(page(b, path));
    expect(main.match(/data-ws-buy-opener/g)).toHaveLength(1);
    expect(main).toContain(formatOpen(1, 1));
    expect(main).toContain('<section class="ws-buy-group" data-ws-shop="COUPANG">');
    expect(main).toContain('data-ws-open-index="0"');
    expect(main).toContain(COPY.buy.emptyGroup);
    expect(main).not.toMatch(/setTimeout|setInterval|<script/);
  });
});

const formatOpen = (n: number, total: number): string => COPY.buy.openNext.replace('{n}', String(n)).replace('{total}', String(total));

describe('S7 공용 리스트·검색', () => {
  const b = build(realSeed());
  const dw = b.model.types.find((t) => t.id === DW)!;
  it('리스트 = 노출 상품 순서 그대로(RequirementModel.products), L7 링크', () => {
    const r = dw.requirements.find((x) => x.products.length > 0)!;
    const main = mainOf(page(b, `/${dw.slug}/list/${r.item.id}`));
    const ids = [...main.matchAll(/href="[^"]*\/products\/([^"]+)"/g)].map((m) => m[1]);
    expect(ids).toEqual(r.products.map((p) => p.id));
    expect(main).toContain(COPY.list.curatedHead);
  });
  it('/search 폼 GET + 타입별 리스트 링크', () => {
    const main = mainOf(page(b, '/search'));
    expect(main).toContain('<form class="ws-search-form" role="search" action="/search" method="get">');
    expect(main).toContain('name="q"');
    expect(main).toContain(`href="/${dw.slug}/list/${dw.requirements[0]!.item.id}"`);
  });
});

describe('S15 /vet 검색 마크업(client VetPage 와 같은 마크업)', () => {
  const b = build(realSeed());
  it('시·군·구 입력 + 지도 검색 링크 2개, 목록 레이아웃, 위치 권한 0', () => {
    // page() 는 main 여는 태그·닫는 태그 앞뒤에 줄바꿈을 둔다(모든 정적 페이지 공통 — markup-parity 가 공백을 정규화). 본문은 한 줄.
    const main = mainOf(page(b, '/vet')).replace(/\n/g, '');
    expect(main).toBe(
      [
        '<main id="main" class="ws-page ws-vet-page" data-ws-route="VET" data-ws-vet-layout="list">',
        `<h1>${COPY.vet.searchTitle}</h1><p class="ws-vet-note">${COPY.vet.searchLead}</p>`,
        '<div class="ws-vet-search"><p class="ws-vet-search-field"><label for="ws-vet-region">시·군·구</label><input id="ws-vet-region" type="text" name="region" value="" placeholder="예: 서울 마포구" autocomplete="off" maxlength="40"></p>',
        `<p class="ws-vet-search-links"><a class="ws-btn ws-btn--fill" href="${naverMapSearchUrl('특수동물병원')}" target="_blank" rel="noopener noreferrer">${COPY.vet.vetLink}<span class="ws-visually-hidden"> ${COPY.a11y.newWindow}</span></a>`,
        `<a class="ws-btn ws-btn--outline" href="${naverMapSearchUrl('소동물 용품점')}" target="_blank" rel="noopener noreferrer">${COPY.vet.shopLink}<span class="ws-visually-hidden"> ${COPY.a11y.newWindow}</span></a></p>`,
        `<p class="ws-vet-hint">${COPY.vet.searchPrivacy}</p><p class="ws-vet-hint">${COPY.vet.visitNote}</p></div>`,
        '</main>',
      ].join(''),
    );
    expect(main).not.toMatch(/geolocation|ws-vet-map/);
  });
});

describe('알리 FEED 행 — 세트 상세·구매 목록 마크업은 빌드 오류(알리 고지 문안 Kenny 결정 전)', () => {
  const b = build(withOffer(), [pick('cage', 'cp-dw-001')]);
  const dw = b.model.types.find((t) => t.id === DW)!;
  const picked = (b.model.sets!.get(DW) ?? []).find((s) => s.bundle.id === 'sb-dwarf-balanced')!.view.items.find((i) => i.supplyItemId === 'cage')!.picked!;
  const ctxOf = (path: string) => ({ origin: 'http://localhost:3001', route: b.routes.find((x) => x.path === path)!, catalogUrl: '/data/catalog.json', mascots: new Map<string, string>() });
  it('FEED+ALIEXPRESS 로 바뀐 고른 상품 → renderSetDetail·renderSetBuy 가 throw', () => {
    const orig = { ...picked };
    Object.assign(picked, { source: 'FEED', provider: 'ALIEXPRESS', productId: null, link: { shop: 'ALIEXPRESS', url: 'https://s.click.aliexpress.com/e/_Abcd1234', affiliate: true } });
    try {
      expect(() => renderSetDetail(b.model, ctxOf(`/${dw.slug}/setup/sb-dwarf-balanced`))).toThrow(/알리 고지/);
      expect(() => renderSetBuy(b.model, ctxOf(`/${dw.slug}/setup/sb-dwarf-balanced/buy`))).toThrow(/알리 고지/);
    } finally {
      Object.assign(picked, orig);
    }
  });
});

describe('C10-AFF-OUT 회귀 — 제휴 맵을 메모리로 적용해도 세트 상세 빈자리 행은 제휴 링크 0', () => {
  const plain = build(realSeed());
  // 모든 준비물 검색어에 가짜 코드(메모리 전용, 파일·환경변수 0)를 건다.
  const aff = new Map<string, { COUPANG: string }>();
  for (const t of plain.model.types) for (const r of t.requirements) aff.set(r.pub.searchKeyword, { COUPANG: 'FAKE0001' });
  const withAff = buildSite(realSeed(), { template: TEMPLATE, origin: 'http://localhost:3001', seedDigest: 'a'.repeat(64), asOf: AS_OF, affiliate: aff });
  it('전제: 맵을 켜면 L4(supplies) 에는 제휴 링크가 실제로 나온다', () => {
    const l4 = withAff.routes.filter((r) => /\/supplies\//.test(r.path)).map((r) => withAff.files.get(r.file)!);
    expect(l4.some((html) => html.includes('data-ws-aff="note-a"'))).toBe(true);
  });
  it('세트 상세(/setup/{id}) 전부 — data-ws-aff·rel=sponsored·제휴 코드 0, 빈자리 일반 검색 링크는 유지', () => {
    const sets = withAff.routes.filter((r) => /\/setup\/[^/]+$/.test(r.path) && withAff.files.get(r.file)!.includes('ws-set-page'));
    expect(sets.length).toBeGreaterThan(0);
    let empties = 0;
    for (const r of sets) {
      const html = mainOf(withAff.files.get(r.file)!);
      expect(html, r.path).not.toMatch(/data-ws-aff=|sponsored|FAKE0001/);
      empties += (html.match(/ws-set-row--empty/g) ?? []).length;
    }
    expect(empties).toBeGreaterThan(0);
  });
});
