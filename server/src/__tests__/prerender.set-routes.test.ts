// S7 — 세트 상세·구매 목록·공용 리스트·/search 라우트와 서버 렌더(05 §4.2~4.4) + S15 /vet 검색 마크업.
//   실시드 메모리 사본(난쟁이햄스터 VERIFIED 세트) + 손으로 만든 set-picks. 디스크 시드·set-picks.json 무변경.
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { CuratedProductRec, SeedBundle, SetPickRec } from '../engine/index.js';
import { buildSearchKeyword, createCatalog, naverMapSearchUrl, resolveRequirement } from '../engine/index.js';
import type { FeedRowIn } from '../engine/feed-types.js';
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
  it('픽 있음: 운영자 링크(제휴 아님) + 입력 가격·확인일(K9), 합계·건수·결제액 다름, 구매 목록 링크', () => {
    const b = build(withOffer(), [pick('cage', 'cp-dw-001', { qty: 2 })]);
    const dw = b.model.types.find((t) => t.id === DW)!;
    const main = mainOf(page(b, `/${dw.slug}/setup/sb-dwarf-balanced`));
    expect(main).toContain('data-ws-set-item="cage" data-ws-source="CURATED" data-ws-shop="COUPANG" data-ws-qty="2"');
    expect(main).toContain(`href="${OFFER_URL}" target="_blank" rel="noopener noreferrer"`);
    expect(main).not.toContain('sponsored');
    expect(main).toContain('987,654원 · 12월 1일 확인');
    expect(main).toContain('data-ws-total="1975308"');
    expect(main).toContain('합계 1,975,308원');
    expect(main).toContain('가격 확인된 1/1개 합계');
    expect(main).toContain(COPY.set.finalDiffers);
    expect(main).not.toContain(COPY.set.priceNeeded);
    expect(main).toContain('data-ws-owned="cage"');
    expect(main).toContain(`href="/${dw.slug}/setup/sb-dwarf-balanced/buy" data-ws-set-buy`);
    expect(main).not.toContain(COPY.set.unsigned);
  });
  it('K9 확인일이 30일을 넘으면 「가격 확인 필요」 + 확인일(금액 없음), 합계 없음; 가격 없는 행은 칸 자체 없음', () => {
    const stale = withOffer();
    (stale.curatedProducts.find((x) => x.id === 'cp-dw-001') as CuratedProductRec).offers = [{ shop: 'COUPANG', url: OFFER_URL, priceKrw: 987654, priceCheckedAt: '2026-10-01' }];
    const none = withOffer();
    (none.curatedProducts.find((x) => x.id === 'cp-dw-001') as CuratedProductRec).offers = [{ shop: 'COUPANG', url: OFFER_URL, priceKrw: null, priceCheckedAt: null }];
    for (const [name, seed] of [['stale', stale], ['none', none]] as const) {
      const b = build(seed, [pick('cage', 'cp-dw-001')]);
      const dw = b.model.types.find((t) => t.id === DW)!;
      for (const path of [`/${dw.slug}/setup/sb-dwarf-balanced`, `/${dw.slug}/setup/sb-dwarf-balanced/buy`]) {
        const main = mainOf(page(b, path));
        expect(main, `${name} ${path}`).not.toContain('987,654');
        expect(main, `${name} ${path}`).not.toContain('data-ws-total');
        expect(main, `${name} ${path}`).not.toContain(COPY.set.totalCount.split('{')[0]);
        expect(main, `${name} ${path}`).not.toContain(COPY.set.finalDiffers);
      }
      const detail = mainOf(page(b, `/${dw.slug}/setup/sb-dwarf-balanced`));
      if (name === 'stale') {
        expect(detail).toContain(`${COPY.set.priceNeeded} · 10월 1일 확인`);
        expect(detail).toContain('data-ws-stale="1"');
      } else {
        expect(detail).not.toContain(COPY.set.priceNeeded);
        expect(detail).not.toContain('ws-set-price');
      }
    }
  });
  it('K9 공용 리스트(SetItemRow)에도 같은 가격 줄, 신선도는 빌드 기준일로 결정론(같은 입력 = 같은 바이트)', () => {
    const b1 = build(withOffer(), [pick('cage', 'cp-dw-001')]);
    const b2 = build(withOffer(), [pick('cage', 'cp-dw-001')]);
    const dw = b1.model.types.find((t) => t.id === DW)!;
    const list = mainOf(page(b1, `/${dw.slug}/list/cage`));
    expect(list).toContain('987,654원 · 12월 1일 확인');
    expect(page(b1, `/${dw.slug}/list/cage`)).toBe(page(b2, `/${dw.slug}/list/cage`));
    expect(page(b1, `/${dw.slug}/setup/sb-dwarf-balanced`)).toBe(page(b2, `/${dw.slug}/setup/sb-dwarf-balanced`));
  });
  it('K9 목록(/list) 한정: 가격 없는 행은 「가격 확인 필요」 줄 유지, 세트 상세·구매 목록은 칸 없음', () => {
    const b = build(realSeed(), [pick('cage', 'cp-dw-001')]);
    const dw = b.model.types.find((t) => t.id === DW)!;
    const list = mainOf(page(b, `/${dw.slug}/list/cage`));
    expect(list).toContain('ws-set-price ws-set-price--unknown');
    expect(list).toContain(COPY.set.priceNeeded);
    for (const path of [`/${dw.slug}/setup/sb-dwarf-balanced`, `/${dw.slug}/setup/sb-dwarf-balanced/buy`]) {
      expect(mainOf(page(b, path)), path).not.toContain('ws-set-price');
    }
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

describe('표시 결함 3건(12/14) — 홈 세트 카드 · 구매 목록 판매처 머리 · /list 결제액 문장', () => {
  const countOf = (s: string, x: string): number => s.split(x).length - 1;
  const cardOf = (main: string, id: string): string => new RegExp(`data-ws-id="setupBundles#${id}"[\\s\\S]*?</li>`).exec(main)![0];

  it('홈 세트 카드(12/14 시안): 「채우는 중」 문장 없음 — 담긴 상품이 있는 안만 ws-data 에 hasItems', () => {
    const b = build(withOffer(), [pick('cage', 'cp-dw-001')]);
    const dw = b.model.types.find((t) => t.id === DW)!;
    const html = page(b, `/${dw.slug}`);
    for (const id of ['sb-dwarf-balanced', 'sb-dwarf-budget']) expect(cardOf(mainOf(html), id)).not.toContain(COPY.set.unsigned);
    expect(countOf(html, '"hasItems":true')).toBe(1);
  });
  it('홈 세트 카드: 담긴 상품 0 이어도 「채우는 중」 없음, hasItems 키 없음', () => {
    const b = build(realSeed());
    const dw = b.model.types.find((t) => t.id === DW)!;
    const html = page(b, `/${dw.slug}`);
    for (const id of ['sb-dwarf-balanced', 'sb-dwarf-budget']) expect(cardOf(mainOf(html), id)).not.toContain(COPY.set.unsigned);
    expect(html).not.toContain('hasItems');
  });

  const three = (stamps: Array<{ priceKrw: number | null; priceCheckedAt: string | null }>): SiteBuild => {
    const seed = structuredClone(realSeed());
    const base = build(realSeed()).model.types.find((t) => t.id === DW)!;
    const itemIds = seed.setupBundles.find((x) => x.id === 'sb-dwarf-balanced')!.itemIds;
    const chosen = itemIds
      .flatMap((id) => {
        const p = base.requirements.find((r) => r.item.id === id)?.products[0];
        return p ? [{ item: id, product: p.id }] : [];
      })
      .slice(0, 3);
    expect(chosen).toHaveLength(3);
    chosen.forEach((c, i) => {
      (seed.curatedProducts.find((x) => x.id === c.product) as CuratedProductRec).offers = [{ shop: 'COUPANG', url: OFFER_URL, ...stamps[i]! }];
    });
    return build(seed, chosen.map((c) => pick(c.item, c.product)));
  };
  const buyHead = (b: SiteBuild): string => {
    const dw = b.model.types.find((t) => t.id === DW)!;
    return /<section class="ws-buy-group" data-ws-shop="COUPANG">\s*<h2>([^<]*)<\/h2>/.exec(page(b, `/${dw.slug}/setup/sb-dwarf-balanced/buy`))![1]!;
  };
  const price = (n: number): { priceKrw: number; priceCheckedAt: string } => ({ priceKrw: n, priceCheckedAt: '2026-12-01' });

  it('구매 목록 머리: 일부만 가격 확인이면 「가격 확인된 n/m개 합계」, 전부면 표기 없음, 0 이면 금액 없는 머리', () => {
    const none = { priceKrw: null, priceCheckedAt: null };
    expect(buyHead(three([price(20000), price(25000), none]))).toBe('쿠팡 · 3개 · 소계 45,000원 · 가격 확인된 2/3개 합계 · 12월 1일 확인');
    expect(buyHead(three([price(20000), price(25000), price(1000)]))).toBe('쿠팡 · 3개 · 소계 46,000원 · 12월 1일 확인');
    expect(buyHead(three([none, none, none]))).toBe('쿠팡 · 3개');
  });

  it('/list: 금액이 하나라도 보이면 「최종 결제액과 다를 수 있어요」 1회, 없으면(가격 없음·만료) 0', () => {
    const shown = build(withOffer());
    const dw = shown.model.types.find((t) => t.id === DW)!;
    const path = `/${dw.slug}/list/cage`;
    expect(countOf(mainOf(page(shown, path)), COPY.set.finalDiffers)).toBe(1);
    const stale = withOffer();
    (stale.curatedProducts.find((x) => x.id === 'cp-dw-001') as CuratedProductRec).offers = [{ shop: 'COUPANG', url: OFFER_URL, priceKrw: 987654, priceCheckedAt: '2026-10-01' }];
    for (const b of [build(realSeed()), build(stale)]) expect(mainOf(page(b, path))).not.toContain(COPY.set.finalDiffers);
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
        '<main id="main" tabindex="-1" class="ws-page ws-vet-page" data-ws-route="VET" data-ws-vet-layout="list">',
        `<h1>${COPY.vet.searchTitle}</h1><p class="ws-vet-note">${COPY.vet.searchLead}</p>`,
        '<div class="ws-vet-search"><p class="ws-vet-search-field"><label for="ws-vet-region">시·군·구</label><input id="ws-vet-region" type="text" name="region" value="" placeholder="예: 서울 마포구" autocomplete="off" maxlength="40"></p>',
        `<noscript><p class="ws-vet-hint">${COPY.vet.noScript}</p></noscript>`,
        `<p class="ws-vet-search-links"><a class="ws-btn ws-btn--fill" href="${naverMapSearchUrl('특수동물병원')}" target="_blank" rel="noopener noreferrer">${COPY.vet.vetLink}<span class="ws-visually-hidden"> ${COPY.a11y.newWindow}</span></a>`,
        `<a class="ws-btn ws-btn--outline" href="${naverMapSearchUrl('펫샵')}" target="_blank" rel="noopener noreferrer">${COPY.vet.shopLink}<span class="ws-visually-hidden"> ${COPY.a11y.newWindow}</span></a></p>`,
        `<p class="ws-vet-hint">${COPY.vet.searchPrivacy}</p><p class="ws-vet-hint">${COPY.vet.visitNote}</p></div>`,
        '</main>',
      ].join(''),
    );
    expect(main).not.toMatch(/geolocation|ws-vet-map/);
  });
});

describe('알리 FEED 행 — 세트 상세·구매 목록 마크업(12/15 고지 확정)', () => {
  const b = build(withOffer(), [pick('cage', 'cp-dw-001')]);
  const dw = b.model.types.find((t) => t.id === DW)!;
  const picked = (b.model.sets!.get(DW) ?? []).find((s) => s.bundle.id === 'sb-dwarf-balanced')!.view.items.find((i) => i.supplyItemId === 'cage')!.picked!;
  const ctxOf = (path: string) => ({ origin: 'http://localhost:3001', route: b.routes.find((x) => x.path === path)!, catalogUrl: '/data/catalog.json', mascots: new Map<string, string>() });
  it('FEED+ALIEXPRESS 로 바뀐 고른 상품 → 알리 고지가 그 링크에 붙고 쿠팡 고지 0', () => {
    const orig = { ...picked };
    Object.assign(picked, { source: 'FEED', provider: 'ALIEXPRESS', productId: null, link: { shop: 'ALIEXPRESS', url: 'https://s.click.aliexpress.com/e/_Abcd1234', affiliate: true } });
    try {
      for (const html of [
        renderSetDetail(b.model, ctxOf(`/${dw.slug}/setup/sb-dwarf-balanced`)),
        renderSetBuy(b.model, ctxOf(`/${dw.slug}/setup/sb-dwarf-balanced/buy`)),
      ]) {
        const out = typeof html === 'string' ? html : JSON.stringify(html);
        expect(out).toContain(COPY.affiliate.aliexpress);
        expect(out).not.toContain(COPY.affiliate.coupang);
        expect(out).toContain('ws-aff-set-ali');
      }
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

describe('피드 켠 세트 변형(Kenny 12/30 D1·D2)', () => {
  const GEN = '2026-12-09T09:00:00+09:00';
  const seed = realSeed();
  const cat = createCatalog(seed);
  const at = seed.animalTypes.find((x) => x.id === DW)!;
  let seq = 0;
  const row = (item: string, title: string, amount = 12900): FeedRowIn => ({
    provider: 'ALIEXPRESS',
    animalTypeId: DW,
    supplyItemId: item,
    keyword: buildSearchKeyword(at, resolveRequirement(cat, DW, item)!),
    rank: ++seq,
    title,
    url: `https://s.click.aliexpress.com/e/_Set${seq}x`,
    imageUrl: 'https://ae-pic-a1.aliexpress-media.com/image1/x.jpg',
    price: { amount, currency: 'KRW' },
    fetchedAt: GEN,
  });
  const rows = [
    row('wheel', '햄스터 쳇바퀴 26cm 통면 스탠드'),
    row('wheel', '햄스터 쳇바퀴 10cm 통면', 5000),
    ...[1, 2, 3, 4, 5].map((n) => row('hideout', `햄스터 나무 은신처 ${n}호`)),
    row('food', '햄스터 사료 1kg'),
  ];
  const b = buildSite(seed, {
    template: TEMPLATE,
    origin: 'http://localhost:3001',
    seedDigest: 'a'.repeat(64),
    asOf: AS_OF,
    productFeed: { rows, generatedAt: GEN, buildAtMs: Date.parse(GEN) + 3_600_000, isTitleBanned: (t) => lintText(t).length > 0 },
  });
  const dir = 'hamster/dwarf/setup/sb-dwarf-balanced';
  const detail = b.files.get(`${dir}/index.feed.html`) ?? '';
  const li = (html: string, id: string): string =>
    mainOf(html)
      .split(/(?=<li class="ws-set-row )/)
      .find((x) => x.includes(`data-ws-set-item="${id}"`)) ?? '';

  it('규칙 0 품목: 대표 1 + 후보 3 모두 △ 규격 확인 필요, 펼친 목록(접힘 안 제휴 링크 0)', () => {
    const h = li(detail, 'hideout');
    expect(h).toContain('ws-set-row--picked');
    expect(h.split('ws-feed-badge--check')).toHaveLength(5);
    expect(h.split('ws-set-go')).toHaveLength(5);
    expect(h).toContain('<div class="ws-set-cands"');
    expect(h).not.toContain('<details class="ws-set-cands"');
  });
  it('펼친 후보의 「전체 보기」는 몰 상품이 보이는 준비물 화면으로 잇는다', () => {
    expect(li(detail, 'hideout')).toContain('href="/hamster/dwarf/supplies/hideout"');
    expect(li(detail, 'hideout')).not.toContain('/hamster/dwarf/list/hideout');
  });
  it('미달 행·사료 행은 없고, 몰 이미지도 없다', () => {
    expect(li(detail, 'wheel')).toContain('26cm');
    expect(mainOf(detail)).not.toContain('10cm 통면');
    expect(li(detail, 'food')).toContain('ws-set-row--empty');
    expect(mainOf(detail)).not.toContain('햄스터 사료 1kg');
    expect(mainOf(detail)).not.toContain('ae-pic-a1.aliexpress-media.com');
  });
  it('목록이 있는 빈 품목만 준비물 화면으로 잇는다', () => {
    expect(li(detail, 'food')).toContain('/hamster/dwarf/list/food');
  });
  it('기본 HTML 은 피드 0 · 구매 목록 변형에 △ 행이 있고 noindex', () => {
    expect(b.files.get(`${dir}/index.html`)).not.toContain('s.click.aliexpress.com');
    const buy = b.routes.filter((r) => r.kind === 'SET_BUY');
    expect(buy.some((r) => r.bundleId === 'sb-dwarf-balanced' && !r.indexable)).toBe(true);
    const html = b.files.get(`${dir}/buy/index.feed.html`) ?? '';
    expect(html).toContain('ws-set-go');
    expect(html).toContain('은신처');
    expect(mainOf(html)).not.toContain('10cm 통면');
  });
  it('화면 문구 금지어 0', () => {
    expect(lintText(visible(mainOf(detail)))).toEqual([]);
  });
  it('가성비 세트: 상세·구매 목록 모두 크기 미달 행에 「이 동물엔 작아요」, 설명은 새 문장, 사료 행 0', () => {
    const bud = 'hamster/dwarf/setup/sb-dwarf-budget';
    for (const f of [`${bud}/index.feed.html`, `${bud}/buy/index.feed.html`]) {
      const w = li(b.files.get(f) ?? '', 'wheel');
      expect(w, f).toContain('ws-catalog-small');
      expect(w, f).toContain(COPY.feed.tooSmall);
    }
    const page = mainOf(b.files.get(`${bud}/index.feed.html`) ?? '');
    expect(page).toContain(COPY.set.budgetPurpose);
    expect(page).not.toContain('기준은 지키고');
    expect(page).not.toContain('햄스터 사료 1kg');
    expect(lintText(visible(page))).toEqual([]);
  });
});
