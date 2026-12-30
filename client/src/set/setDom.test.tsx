// S9 — 세트 상세·구매 목록 점진 향상(setDom). 서버 buildSite(실시드 + 시험용 set-picks/offers, 디스크 무변경) 산출로 검사.
//   서버 모듈 import 예외는 app/prerenderParity.test.tsx 와 같은 사유(빌드 타임 코드, lazy import.meta.glob, 번들 밖).
import { act } from '@testing-library/react';
import type { Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { COPY, formatCopy } from '@ws/copy';
import { setTotals, type SetTotals } from '@ws/engine';
import { boot } from '../app/boot';
import { applyOwnedCheck, readSetup } from '../checklist/setupStore';
import { createStorage } from '../lib/storage';
import { withoutSetReactions } from '../test/setReactionsSlot';
import { setTrackerForTest, type Tracker } from '../events/track';
import { enhanceStatic } from './enhance';
import { applyDemotion, enhanceSetBuy, enhanceSetDetail, readSetItems, summaryHtml } from './setDom';
import { trackMerchantClicks } from './setEvents';

interface PageLite {
  route: { path: string; kind: string };
  html: string;
}
interface ReqLite {
  item: { id: string };
  products: Array<{ id: string }>;
}
interface SiteLite {
  pages: PageLite[];
  model: { types: Array<{ id: string; slug: string; requirements: ReqLite[] }> };
}
type BuildSite = (seed: unknown, opts: Record<string, unknown>) => SiteLite;
interface SeedLite {
  setupBundles: Array<{ id: string; itemIds: string[] }>;
  curatedProducts: Array<{ id: string; offers?: unknown[] }>;
}

const SERVER_MODULES = import.meta.glob([
  '../../../server/src/prerender/site.ts',
  '../../../server/src/prerender/pages/set.ts',
  '../../../server/src/__tests__/fixtures/prerender-seed.ts',
]);
async function serverModule<T>(rel: string): Promise<T> {
  const load = SERVER_MODULES[`../../../server/src/${rel}`];
  if (!load) throw new Error(`server module not globbed: ${rel}`);
  return (await load()) as T;
}

const TEMPLATE = '<!doctype html><html><head><!--ws:head--></head><body><div id="root"><!--ws:body--></div></body></html>';
const OPTS = { template: TEMPLATE, origin: 'http://localhost:3001', seedDigest: 'a'.repeat(64), asOf: '2026-12-10' };
const DW = 'hamster-dwarf';
const BUNDLE = 'sb-dwarf-balanced';
const URLS = ['https://www.coupang.com/vp/products/101', 'https://www.coupang.com/vp/products/102', 'https://www.coupang.com/vp/products/103'];

let base: SiteLite;
let picked: SiteLite;
let mixed: SiteLite;
let totalsBlock: (v: { totals: SetTotals }, withFilled: boolean) => string;
let slug = '';
let itemIds: string[] = [];

beforeAll(async () => {
  const siteMod = await serverModule<{ buildSite: BuildSite }>('prerender/site.ts');
  const setMod = await serverModule<{ totalsBlock: typeof totalsBlock }>('prerender/pages/set.ts');
  const fx = await serverModule<{ realSeed: () => SeedLite }>('__tests__/fixtures/prerender-seed.ts');
  totalsBlock = setMod.totalsBlock;
  base = siteMod.buildSite(fx.realSeed(), OPTS);
  const dw = base.model.types.find((t) => t.id === DW)!;
  slug = dw.slug;
  const bundle = fx.realSeed().setupBundles.find((b) => b.id === BUNDLE)!;
  const reqs = bundle.itemIds.map((id) => dw.requirements.find((r) => r.item.id === id)).filter((r): r is ReqLite => !!r && r.products.length > 0);
  expect(reqs.length).toBeGreaterThanOrEqual(3);
  const chosen = reqs.slice(0, 3);
  itemIds = chosen.map((r) => r.item.id);
  const seed = structuredClone(fx.realSeed());
  chosen.forEach((r, i) => {
    const p = seed.curatedProducts.find((x) => x.id === r.products[0]!.id)!;
    p.offers = [{ shop: 'COUPANG', url: URLS[i], priceKrw: 10000 + i, priceCheckedAt: '2026-12-01' }];
  });
  const setPicks = chosen.map((r, i) => ({
    id: `pick-${r.item.id}`,
    bundleId: BUNDLE,
    supplyItemId: r.item.id,
    productRef: { kind: 'CURATED', id: r.products[0]!.id },
    qty: i === 0 ? 2 : 1,
    reason: '기준을 넘는 상품이에요',
    pickedBy: 'operator-test',
    pickedAt: '2026-12-01',
  }));
  picked = siteMod.buildSite(seed, { ...OPTS, setPicks });
  // K9 혼합: 신선한 가격(12/01, 9일) · 신선도 초과(10/01, 70일) · 가격 없음(null)
  const seed2 = structuredClone(seed);
  const stamp = [
    { priceKrw: 10000, priceCheckedAt: '2026-12-01' },
    { priceKrw: 20000, priceCheckedAt: '2026-10-01' },
    { priceKrw: null, priceCheckedAt: null },
  ];
  chosen.forEach((r, i) => {
    const p = seed2.curatedProducts.find((x) => x.id === r.products[0]!.id)!;
    p.offers = [{ shop: 'COUPANG', url: URLS[i], ...stamp[i] }];
  });
  mixed = siteMod.buildSite(seed2, { ...OPTS, setPicks });
}, 60_000);

function mockMedia(): void {
  vi.stubGlobal('matchMedia', (q: string) => ({
    matches: false,
    media: q,
    onchange: null,
    addListener: () => undefined,
    removeListener: () => undefined,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    dispatchEvent: () => false,
  }));
}

let root: Root | null = null;
beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  mockMedia();
});
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.innerHTML = '';
  vi.unstubAllGlobals();
});

const pageOf = (s: SiteLite, path: string): PageLite => {
  const p = s.pages.find((x) => x.route.path === path);
  if (!p) throw new Error(`no page ${path}`);
  return p;
};
function load(p: PageLite): HTMLElement {
  const doc = new DOMParser().parseFromString(p.html, 'text/html');
  document.body.innerHTML = doc.body.innerHTML;
  window.history.replaceState(null, '', p.route.path);
  return document.querySelector('main')!;
}
const detailPath = (): string => `/${slug}/setup/${BUNDLE}`;
const buyPath = (): string => `${detailPath()}/buy`;
const parsed = (html: string): string => {
  const t = document.createElement('template');
  t.innerHTML = html;
  return (t.content.firstElementChild as Element).outerHTML;
};
const store = () => ({ storage: createStorage(() => localStorage), session: createStorage(() => sessionStorage) });

describe('S9 프리렌더 ↔ 하이드레이션(세트 상세·구매 목록) — 저장 0 이면 main 바이트 동일', () => {
  it.each([
    ['base 세트 상세(서명 전)', () => base, detailPath],
    ['픽 세트 상세', () => picked, detailPath],
    ['픽 구매 목록', () => picked, buyPath],
    ['혼합(신선·만료·없음) 세트 상세', () => mixed, detailPath],
    ['혼합 구매 목록', () => mixed, buyPath],
  ])('%s', (_n, site, path) => {
    const p = pageOf(site(), path());
    const before = load(p).outerHTML;
    act(() => {
      root = boot(document, { pathname: p.route.path });
    });
    const mains = document.querySelectorAll('main');
    expect(mains).toHaveLength(1);
    // US-015: 반응 슬롯(세트 상세만, 마운트 후 추가) 하나만 빼고 바이트 비교.
    expect(withoutSetReactions(mains[0]!).outerHTML).toBe(before);
  });
});

describe('S9 합계 블록 = 서버 totalsBlock(마크업 한 곳 규칙)', () => {
  it('모든 세트 페이지: readSetItems → setTotals(보유 0) → summaryHtml = 프리렌더 요약', () => {
    const pages = [...base.pages, ...picked.pages, ...mixed.pages].filter((p) => p.route.kind === 'SET_DETAIL' || p.route.kind === 'SET_BUY');
    expect(pages.some((p) => p.route.kind === 'SET_BUY')).toBe(true);
    for (const p of pages) {
      const main = load(p);
      const cur = main.querySelector('[data-ws-set-summary]')!;
      expect(parsed(summaryHtml(setTotals(readSetItems(main), []), p.route.kind === 'SET_DETAIL')), p.route.path).toBe(cur.outerHTML);
    }
  });
  it('가격 있는 합계(피드 경로)도 같은 마크업', () => {
    const tt: SetTotals = {
      filled: 3,
      total: 4,
      sumKrw: 25800,
      unknownCount: 1,
      pricedCount: 3,
      pricedOf: 4,
      checkedOn: '2026-12-01',
      hasFixture: false,
      hasAffiliate: true,
      shops: [],
      openOrder: [],
      unlinkedItemIds: [],
      emptyItemIds: [],
    };
    for (const w of [true, false]) expect(parsed(summaryHtml(tt, w))).toBe(parsed(totalsBlock({ totals: tt }, w)));
    expect(summaryHtml(tt, true)).toContain('25,800원');
    expect(summaryHtml(tt, true)).toContain('가격 확인된 3/4개 합계');
  });
});

describe('S9 세트 상세 — 「이미 있어요」 → setupStore OWNED ✓ + setTotals 재계산', () => {
  it('체크 = 합계 줄·행 흐림·저장, 해제 = 프리렌더 요약으로 복귀', () => {
    const main = load(pageOf(picked, detailPath()));
    const s = store();
    const initial = main.querySelector('[data-ws-set-summary]')!.outerHTML;
    expect(initial).toContain('40,003원');
    expect(initial).toContain(formatCopy(COPY.set.totalCount, { n: 3, total: 3 }));
    expect(initial).toContain(COPY.set.finalDiffers);
    const off = enhanceSetDetail(main, s);
    expect(main.querySelector('[data-ws-set-summary]')!.outerHTML).toBe(initial);
    const box = main.querySelector<HTMLInputElement>(`input[data-ws-owned="${itemIds[0]}"]`)!;
    box.checked = true;
    box.dispatchEvent(new Event('change', { bubbles: true }));
    expect(readSetup(s.storage, DW)?.checks[itemIds[0]!]?.source).toBe('OWNED');
    const sum = main.querySelector('[data-ws-set-summary]')!;
    expect(sum.textContent).toContain(formatCopy(COPY.set.totalCount, { n: 2, total: 2 }));
    expect(sum.textContent).toContain('20,003원'); // 보유 품목(×2, 20,000원)은 합계에서 빠진다
    const row = main.querySelector(`li.ws-set-row[data-ws-set-item="${itemIds[0]}"]`)!;
    expect(row.classList.contains('ws-set-row--owned')).toBe(true);
    expect(row.querySelector<HTMLElement>('.ws-set-price')!.hidden).toBe(true);
    box.checked = false;
    box.dispatchEvent(new Event('change', { bubbles: true }));
    expect(readSetup(s.storage, DW)?.checks[itemIds[0]!]).toBeUndefined();
    expect(main.querySelector('[data-ws-set-summary]')!.outerHTML).toBe(initial);
    off();
  });
  it('US-005: 「이미 있어요」 = item_checked{OWNED} / 해제 = item_unchecked{OWNED}, priority from ws-data; unknown item = no event', () => {
    const calls: Array<[string, Record<string, unknown>]> = [];
    setTrackerForTest({ track: (n, p) => void calls.push([n, p]), flush: () => undefined, dispose: () => undefined });
    try {
      const main = load(pageOf(picked, detailPath()));
      const id = itemIds[0]!;
      const requirements = [{ animalTypeId: DW, supplyItemId: id, priority: 'REQUIRED' }] as unknown as NonNullable<Parameters<typeof enhanceSetDetail>[1]>['requirements'];
      const off = enhanceSetDetail(main, { ...store(), requirements });
      const box = main.querySelector<HTMLInputElement>(`input[data-ws-owned="${id}"]`)!;
      box.checked = true;
      box.dispatchEvent(new Event('change', { bubbles: true }));
      box.checked = false;
      box.dispatchEvent(new Event('change', { bubbles: true }));
      const other = main.querySelector<HTMLInputElement>(`input[data-ws-owned="${itemIds[1]}"]`)!;
      other.checked = true;
      other.dispatchEvent(new Event('change', { bubbles: true }));
      expect(calls).toEqual([
        ['item_checked', { animalTypeId: DW, supplyItemId: id, priority: 'REQUIRED', readySource: 'OWNED' }],
        ['item_unchecked', { animalTypeId: DW, supplyItemId: id, priority: 'REQUIRED', readySource: 'OWNED' }],
      ]);
      off();
    } finally {
      setTrackerForTest(null);
    }
  });
  it('저장된 보유는 첫 화면에 반영(체크·합계)', () => {
    localStorage.setItem(
      `ws.setup.${DW}`,
      JSON.stringify({ v: 3, firstTime: null, owned: [], answeredAt: null, startedAt: '2026-12-01T00:00:00.000Z', checks: { [itemIds[1]!]: { source: 'PURCHASED', at: '2026-12-01T00:00:00.000Z' } }, uncheckedAt: {}, reached100At: null, updatedAt: '2026-12-01T00:00:00.000Z' }),
    );
    const main = load(pageOf(picked, detailPath()));
    enhanceSetDetail(main, store());
    expect(main.querySelector<HTMLInputElement>(`input[data-ws-owned="${itemIds[1]}"]`)!.checked).toBe(true);
    expect(main.querySelector('[data-ws-set-summary]')!.textContent).toContain(formatCopy(COPY.set.totalCount, { n: 2, total: 2 }));
  });
});

describe('S9 구매 목록 — 클릭당 새 창 1개, n/N, 열어 봤어요, 처음부터 다시', () => {
  const openLabel = (n: number, total: number): string => `${formatCopy(COPY.buy.openNext, { n, total })} ${COPY.a11y.newWindow}`;
  const btn = (main: HTMLElement): HTMLAnchorElement => main.querySelector<HTMLAnchorElement>('[data-ws-buy-opener] a.ws-buy-open')!;
  const click = (el: Element): void => {
    el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 }));
  };

  it('로드 시 창 0, 클릭마다 정확히 1개(순서 = setTotals.openOrder), 끝나면 모두 열었어요 + 처음부터 다시', () => {
    const main = load(pageOf(picked, buyPath()));
    const initialOpener = main.querySelector('[data-ws-buy-opener]')!.innerHTML;
    const open = vi.fn();
    const off = enhanceSetBuy(main, { ...store(), open });
    expect(open).not.toHaveBeenCalled();
    expect(main.querySelector('[data-ws-buy-opener]')!.innerHTML).toBe(initialOpener);
    const order = setTotals(readSetItems(main), []).openOrder;
    expect(order).toEqual(itemIds);
    expect(btn(main).textContent).toBe(openLabel(1, 3));
    for (let i = 0; i < 3; i++) {
      const a = btn(main);
      expect(a.getAttribute('href')).toBe(URLS[i]);
      click(a);
      expect(open).toHaveBeenCalledTimes(i + 1);
      expect(open).toHaveBeenLastCalledWith(URLS[i]);
      expect(main.querySelector(`li.ws-set-row[data-ws-set-item="${itemIds[i]}"] .ws-buy-opened`)?.textContent).toBe(COPY.buy.opened);
      if (i < 2) {
        expect(btn(main).textContent).toBe(openLabel(i + 2, 3));
        expect(main.querySelector('[data-ws-buy-next]')!.textContent).toContain(COPY.set.shops.COUPANG);
      }
    }
    expect(btn(main).getAttribute('aria-disabled')).toBe('true');
    expect(btn(main).hasAttribute('href')).toBe(false);
    expect(btn(main).textContent).toBe(COPY.buy.allOpened);
    click(btn(main));
    expect(open).toHaveBeenCalledTimes(3);
    expect(sessionStorage.getItem(`ws.buy.${BUNDLE}`)).toBe(JSON.stringify(itemIds));
    click(main.querySelector('[data-ws-buy-restart]')!);
    expect(main.querySelector('[data-ws-buy-opener]')!.innerHTML).toBe(initialOpener);
    expect(main.querySelectorAll('.ws-buy-opened')).toHaveLength(0);
    expect(sessionStorage.getItem(`ws.buy.${BUNDLE}`)).toBeNull();
    off();
  });

  it('진행은 같은 탭에서 이어진다(sessionStorage), 수정 키 클릭은 진행 0', () => {
    sessionStorage.setItem(`ws.buy.${BUNDLE}`, JSON.stringify([itemIds[0]]));
    const main = load(pageOf(picked, buyPath()));
    const open = vi.fn();
    enhanceSetBuy(main, { ...store(), open });
    expect(btn(main).textContent).toBe(openLabel(2, 3));
    expect(btn(main).getAttribute('href')).toBe(URLS[1]);
    btn(main).dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, button: 0, ctrlKey: true }));
    expect(open).not.toHaveBeenCalled();
    expect(btn(main).textContent).toBe(openLabel(2, 3));
  });

  it('보유 체크 → N·묶음 머리·합계 다시(setTotals), 보유 품목은 열기 순서에서 빠진다', () => {
    const main = load(pageOf(picked, buyPath()));
    const open = vi.fn();
    enhanceSetBuy(main, { ...store(), open });
    const head = main.querySelector('section.ws-buy-group[data-ws-shop="COUPANG"] > h2')!;
    expect(head.textContent).toBe(formatCopy(COPY.buy.shopHead, { shop: COPY.set.shops.COUPANG, n: 3, amount: '40,003원' }) + ' · 12월 1일 확인');
    const box = main.querySelector<HTMLInputElement>(`input[data-ws-owned="${itemIds[0]}"]`)!;
    box.checked = true;
    box.dispatchEvent(new Event('change', { bubbles: true }));
    expect(head.textContent).toBe(formatCopy(COPY.buy.shopHead, { shop: COPY.set.shops.COUPANG, n: 2, amount: '20,003원' }) + ' · 12월 1일 확인');
    expect(btn(main).textContent).toBe(openLabel(1, 2));
    expect(btn(main).getAttribute('href')).toBe(URLS[1]);
    click(btn(main));
    expect(open).toHaveBeenCalledTimes(1);
    expect(open).toHaveBeenCalledWith(URLS[1]);
  });
});

describe('S9 applyOwnedCheck(L2 ✓ 와 같은 사실)', () => {
  const NOW = '2026-12-10T00:00:00.000Z';
  it('켜기 = OWNED, 이미 ✓ 면 원본 유지(출처 덮어쓰기 0), 끄기 = 해제, 없는 것 끄기 = 그대로', () => {
    const on = applyOwnedCheck(null, 'cage', true, NOW)!;
    expect(on.checks.cage).toEqual({ source: 'OWNED', at: NOW });
    const bought = { ...on, checks: { cage: { source: 'PURCHASED' as const, at: NOW } } };
    expect(applyOwnedCheck(bought, 'cage', true, NOW)).toBe(bought);
    expect(applyOwnedCheck(on, 'cage', false, NOW)!.checks.cage).toBeUndefined();
    expect(applyOwnedCheck(null, 'cage', false, NOW)).toBeNull();
    expect(applyOwnedCheck(on, 'wheel', false, NOW)).toBe(on);
  });
});

describe('S9 런타임 강등(엔진 setPicksAt)', () => {
  const T = Date.parse('2026-12-10T00:00:00Z');
  const H = 3_600_000;
  const feedRow = (): string =>
    `<li class="ws-set-row ws-set-row--picked" data-ws-set-item="wheel" data-ws-source="FEED" data-ws-shop="COUPANG" data-ws-qty="1"><h2 class="ws-set-row-item"><span class="ws-set-glyph" aria-hidden="true">○</span>쳇바퀴</h2><div class="ws-set-product"><p class="ws-set-name"><span class="ws-set-title">몰 상품</span></p><a class="ws-btn ws-btn--outline ws-set-go" href="https://www.coupang.com/vp/products/9" target="_blank" rel="sponsored nofollow noopener noreferrer" data-ws-shop="COUPANG">쿠팡에서 보기</a></div><p class="ws-set-owned"><label><input type="checkbox" data-ws-owned="wheel"> 이미 있어요</label></p><details class="ws-set-cands" data-ws-cand-total="2" data-ws-cand-feed="1"><summary>다른 후보 2개</summary><ul class="ws-set-cand-list"><li class="ws-set-cand" data-ws-source="CURATED">c</li><li class="ws-set-cand" data-ws-source="FEED">f</li></ul><p class="ws-set-all"><a href="/hamster/dwarf/list/wheel">쳇바퀴 전체 보기 ›</a></p></details></li>`;
  const build = (fresh: number | null): HTMLElement => {
    const main = document.createElement('main');
    main.setAttribute('data-ws-route', 'SET_DETAIL');
    main.setAttribute('data-ws-type', DW);
    main.setAttribute('data-ws-set', BUNDLE);
    if (fresh !== null) main.setAttribute('data-ws-feed-fresh', String(fresh));
    main.innerHTML = `<div class="ws-set-summary" data-ws-set-summary=""></div><ol class="ws-set-items">${feedRow()}</ol>`;
    main.querySelector('[data-ws-set-summary]')!.outerHTML = summaryHtml(setTotals(readSetItems(main), []), true);
    document.body.append(main);
    return main;
  };

  it('feed-fresh 없음(기본 HTML) → 변화 0', () => {
    const main = build(null);
    const before = main.outerHTML;
    expect(applyDemotion(main, T + 1000 * H)).toBe(false);
    expect(main.outerHTML).toBe(before);
  });
  it('K9: 피드 행은 가격 칸이 없어 72~168h 에도 변화 0(합계 금액 줄 0)', () => {
    const main = build(T);
    expect(main.querySelector('[data-ws-price]')).toBeNull();
    expect(main.querySelector('[data-ws-total]')).toBeNull();
    expect(applyDemotion(main, T + 10 * H)).toBe(false);
    expect(applyDemotion(main, T + 100 * H)).toBe(false);
  });
  it('168h 초과 → 피드 상품 빠지고 빈자리, 피드 후보 제거·후보 수 다시', () => {
    const main = build(T);
    enhanceSetDetail(main, { ...store(), nowMs: () => T + 200 * H });
    const row = main.querySelector('li.ws-set-row')!;
    expect(row.classList.contains('ws-set-row--empty')).toBe(true);
    expect(row.textContent).toContain(COPY.set.emptySlot);
    expect(row.querySelector('a[href="/hamster/dwarf/list/wheel"]')).not.toBeNull();
    expect(main.querySelector('a.ws-set-go')).toBeNull();
    expect(main.querySelector('[data-ws-set-summary]')!.textContent).toContain(formatCopy(COPY.set.itemsFilled, { n: 0, total: 1 }));
  });
  it('「이 동물엔 작아요」 행 → TOO_SMALL · 판정 null', () => {
    const main = build(T);
    const li = main.querySelector('li.ws-set-row')!;
    li.innerHTML = li.innerHTML.replace('</p><a class', '</p><p class="ws-set-badge"><span class="ws-t-meta ws-catalog-small">이 동물엔 작아요</span></p><a class');
    expect(readSetItems(main)[0]!.picked).toMatchObject({ badge: 'TOO_SMALL', verdict: null });
  });
  it('펼친 후보(div)·△ 배지 행도 168h 초과면 피드 링크 0 · 빈자리', () => {
    const main = build(T);
    const li = main.querySelector('li.ws-set-row')!;
    li.innerHTML = li.innerHTML
      .replace('</p><a class', '</p><p class="ws-set-badge"><span class="ws-feed-badge ws-feed-badge--check">△ 규격 확인 필요</span></p><a class')
      .replace(/<details class="ws-set-cands"/, '<div class="ws-set-cands"')
      .replace(/<summary>([^<]*)<\/summary>/, '<p class="ws-t-label ws-set-cands-head">$1</p>')
      .replace('</details>', '</div>');
    expect(readSetItems(main)[0]!.picked).toMatchObject({ badge: 'CHECK_NEEDED', verdict: null });
    enhanceSetDetail(main, { ...store(), nowMs: () => T + 200 * H });
    const row = main.querySelector('li.ws-set-row')!;
    expect(row.classList.contains('ws-set-row--empty')).toBe(true);
    expect(main.querySelector('a.ws-set-go, [data-ws-source="FEED"]')).toBeNull();
    expect(row.querySelector('a[href="/hamster/dwarf/list/wheel"]')).not.toBeNull();
  });
});

describe('표시 결함(12/14) — 홈 세트 카드 · 구매 목록 판매처 머리', () => {
  const countOf = (s: string, x: string): number => s.split(x).length - 1;

  it('홈(12/14 시안): 어느 안에도 「채우는 중」 줄 없음, 하이드레이션 후에도 서버와 같다', () => {
    const p = pageOf(picked, `/${slug}`);
    const main = load(p);
    const check = (m: Element): void => {
      expect(m.querySelector(`[data-ws-id="setupBundles#${BUNDLE}"] .ws-bundle-unsigned`)).toBeNull();
      expect(countOf(m.innerHTML, COPY.set.unsigned)).toBe(0);
    };
    check(main);
    act(() => {
      root = boot(document, { pathname: p.route.path });
    });
    check(document.querySelector('main')!);
  });

  it('구매 목록 머리: 일부만 확인 = n/m 표기(서버·클라 같음), 보유로 남은 것이 모두 확인이면 표기 없음', () => {
    const main = load(pageOf(mixed, buyPath()));
    const head = (): string => main.querySelector('section.ws-buy-group[data-ws-shop="COUPANG"] > h2')!.textContent!;
    const partial = (n: number, total: number): string =>
      `${formatCopy(COPY.buy.shopHead, { shop: COPY.set.shops.COUPANG, n: total, amount: '20,000원' })} · ${formatCopy(COPY.set.totalCount, { n, total })} · 12월 1일 확인`;
    expect(head()).toBe(partial(1, 3));
    const s = store();
    const off = enhanceSetBuy(main, { ...s, open: () => undefined });
    expect(head()).toBe(partial(1, 3));
    const own = (id: string): void => {
      const box = main.querySelector<HTMLInputElement>(`input[data-ws-owned="${id}"]`)!;
      act(() => {
        box.click();
      });
    };
    own(itemIds[1]!);
    expect(head()).toBe(partial(1, 2));
    own(itemIds[2]!);
    expect(head()).toBe(`${formatCopy(COPY.buy.shopHead, { shop: COPY.set.shops.COUPANG, n: 1, amount: '20,000원' })} · 12월 1일 확인`);
    off();
  });
});

describe('K9 운영자 가격 표시 — 신선·만료·없음 혼합', () => {
  const rowOf = (main: HTMLElement, id: string): Element => main.querySelector(`li.ws-set-row[data-ws-set-item="${id}"]`)!;
  it('세트 상세: 신선 = 금액 + 확인일, 만료 = 「가격 확인 필요」(금액 없음), 없음 = 가격 칸 없음, 합계는 신선한 것만', () => {
    const main = load(pageOf(mixed, detailPath()));
    const fresh = rowOf(main, itemIds[0]!).querySelector('.ws-set-product > .ws-set-price')!;
    expect(fresh.textContent).toBe('10,000원 · 12월 1일 확인');
    const stale = rowOf(main, itemIds[1]!).querySelector('.ws-set-product > .ws-set-price')!;
    expect(stale.classList.contains('ws-set-price--unknown')).toBe(true);
    expect(stale.textContent).toBe(`△${COPY.set.priceNeeded} · 10월 1일 확인`);
    expect(stale.textContent).not.toContain('20,000');
    expect(rowOf(main, itemIds[2]!).querySelector('.ws-set-product > .ws-set-price')).toBeNull();
    const sum = main.querySelector('[data-ws-set-summary]')!.textContent!;
    expect(sum).toContain('합계 20,000원'); // 10,000 × 2(수량), 만료·없음 제외
    expect(sum).toContain(formatCopy(COPY.set.totalCount, { n: 1, total: 3 }));
    expect(sum).toContain(COPY.set.finalDiffers);
    // 하이드레이션 후에도 같은 판정(만료는 data-ws-stale 로 되읽는다)
    const items = readSetItems(main);
    expect(items.filter((x) => itemIds.includes(x.supplyItemId)).map((x) => x.picked?.price?.stale ?? null)).toEqual([false, true, null]);
    expect(setTotals(items, []).sumKrw).toBe(20000);
  });
  it('세트 상세·구매 목록 어디에도 금지어(최저가·할인·별점 등) 없음', () => {
    for (const path of [detailPath(), buyPath()]) {
      const text = load(pageOf(mixed, path)).textContent!;
      for (const w of ['최저가', '판매순', '베스트', '인기', '할인', '별점', '♥']) expect(text, `${path} ${w}`).not.toContain(w);
    }
  });
  it('가격이 하나도 없으면 합계·건수 줄 0(0원 금지)', () => {
    const main = load(pageOf(base, detailPath()));
    expect(main.querySelector('[data-ws-total]')).toBeNull();
    expect(main.querySelector('.ws-set-unknown')).toBeNull();
    expect(main.querySelector('.ws-set-price')).toBeNull();
  });
});

describe('US-006 · US-012 정적 세트 페이지 이벤트(계약 그대로, 프리렌더 HTML 변화 0)', () => {
  const calls: Array<[string, Record<string, unknown>]> = [];
  const named = (n: string) => calls.filter(([x]) => x === n).map(([, p]) => p);
  const prevent = (e: Event): void => e.preventDefault();
  const click = (el: Element, init: MouseEventInit = {}): void => {
    el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, button: 0, ...init }));
  };
  beforeEach(() => {
    calls.length = 0;
    const fake: Tracker = { track: (n, p) => void calls.push([n, p]), flush: () => undefined, dispose: () => undefined };
    setTrackerForTest(fake);
    document.addEventListener('click', prevent);
  });
  afterEach(() => {
    document.removeEventListener('click', prevent);
    setTrackerForTest(null);
  });

  it('세트 상세: 페이지 열 때 bundle_viewed 1건(main 의 동물 id·tier), 구매 목록·리스트는 0', () => {
    const main = load(pageOf(picked, detailPath()));
    const tier = main.getAttribute('data-ws-tier');
    expect(tier).toBe('BALANCED');
    const off = enhanceStatic(main, 'SET_DETAIL');
    expect(named('bundle_viewed')).toEqual([{ animalTypeId: DW, tier }]);
    off?.();
    for (const [path, kind] of [
      [buyPath(), 'SET_BUY'],
      [`/${slug}/list/${itemIds[0]}`, 'ITEM_LIST'],
    ] as const) {
      enhanceStatic(load(pageOf(picked, path)), kind)?.();
    }
    expect(named('bundle_viewed')).toHaveLength(1);
  });

  it('세트 상세: 몰 버튼 클릭 = 그 행 품목 id + 판매처, 내부 링크 클릭 = 0, 해제 후 0', () => {
    const main = load(pageOf(picked, detailPath()));
    const off = enhanceStatic(main, 'SET_DETAIL')!;
    const row = main.querySelector(`li.ws-set-row[data-ws-set-item="${itemIds[1]}"]`)!;
    click(row.querySelector('a.ws-set-go[data-ws-shop]')!);
    expect(named('external_product_clicked')).toEqual([{ animalTypeId: DW, supplyItemId: itemIds[1], merchant: 'COUPANG' }]);
    for (const a of main.querySelectorAll('a:not([data-ws-shop])')) click(a);
    expect(named('external_product_clicked')).toHaveLength(1);
    off();
    click(row.querySelector('a.ws-set-go[data-ws-shop]')!);
    expect(named('external_product_clicked')).toHaveLength(1);
  });

  it('리스트: 몰 버튼 클릭 = 그 품목 id', () => {
    const main = load(pageOf(picked, `/${slug}/list/${itemIds[0]}`));
    const go = main.querySelector('li[data-ws-set-item] a[data-ws-shop]');
    expect(go).not.toBeNull();
    const off = enhanceStatic(main, 'ITEM_LIST')!;
    click(go!);
    expect(named('external_product_clicked')).toEqual([{ animalTypeId: DW, supplyItemId: itemIds[0], merchant: 'COUPANG' }]);
    off();
  });

  it('구매 목록: 행 몰 버튼 = 그 행 품목, 「다음 상품 열기」 = 지금 열 품목(1클릭 1건), 모두 연 뒤 0', () => {
    const main = load(pageOf(picked, buyPath()));
    const open = vi.fn();
    const off = enhanceSetBuy(main, { ...store(), open });
    const offClicks = trackMerchantClicks(main);
    click(main.querySelector(`li.ws-set-row[data-ws-set-item="${itemIds[2]}"] a.ws-set-go`)!);
    expect(named('external_product_clicked')).toEqual([{ animalTypeId: DW, supplyItemId: itemIds[2], merchant: 'COUPANG' }]);
    const opener = (): HTMLAnchorElement => main.querySelector<HTMLAnchorElement>('[data-ws-buy-opener] a.ws-buy-open')!;
    for (let i = 0; i < 3; i++) click(opener());
    expect(open).toHaveBeenCalledTimes(3);
    expect(named('external_product_clicked').slice(1)).toEqual(itemIds.map((id) => ({ animalTypeId: DW, supplyItemId: id, merchant: 'COUPANG' })));
    click(opener()); // 모두 열었어요(aria-disabled) — 이동 없음
    expect(named('external_product_clicked')).toHaveLength(4);
    offClicks();
    off();
  });
});
