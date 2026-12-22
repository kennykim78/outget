// L4 「전체 상품」 목록(불변식 3·7 개정 12/14). 합성 fixture·모의 fetch 만(실호출·키 0).
//   요청 조건(data.feed.all) · 키 정확 일치 파서(실패 → 목록 버림) · 파일 순서 · 가격+확인일 / noprice 0 · 알리 고지 문안 없으면 거부 · 더 보기 · 접힘.
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { COPY } from '@ws/copy';
import type { PublicRequirement, WsFeedData } from '@ws/engine';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { feedClock } from '../app/feedClock';
import { LayerPageProvider } from '../app/layerPage';
import { layerRegistry, layerWsId } from '../app/layerRegistry';
import { reactionApi } from '../reaction/reactionStore';
import { golden, pageOf, req } from '../test/fixtures';
import LayerHost from '../ui/layer/LayerHost';
import { layerStore } from '../ui/layer/useLayer';
import { CATALOG_PAGE, catalogTitle } from './FeedCatalog';
import { feedCatalogPathFor, feedDeps, parseFeedCatalog, resetFeedCacheForTest } from './feedBlock';
import { feedDisclosure } from './feedLink';
import { compatDeps } from './useCageCompat';

const loadSpecCatalogMock = vi.hoisted(() => vi.fn());
vi.mock('../speccheck/engine', async (orig) => ({ ...(await orig<typeof import('../speccheck/engine')>()), loadSpecCatalog: loadSpecCatalogMock }));

const SCHEMA = { fields: [{ key: 'diameterCm', label: '지름(cm)', type: 'number' as const, min: 1, max: 100 }] };

function wheel(over: Partial<PublicRequirement> = {}): PublicRequirement {
  const base = req('wheel', 'REQUIRED', '쳇바퀴');
  return {
    ...base,
    minSpec: { rules: [{ key: 'diameterCm', op: 'gte', value: 28, reason: 'r' }] },
    item: { ...base.item, category: 'ACCESSORY' as PublicRequirement['item']['category'], specSchema: SCHEMA },
    ...over,
  };
}

const FRESH = Date.UTC(2026, 10, 23, 0, 12, 0);
const FULL: WsFeedData = { v: 1, stage: 'full', freshMs: FRESH, priceCheckedOn: '2026-11-23', items: ['wheel'], all: ['wheel'], rail: [] };
const NOPRICE: WsFeedData = { v: 1, stage: 'noprice', freshMs: FRESH, items: ['wheel'], all: ['wheel'], rail: [] };
const FITS = ['MET', 'PARTIAL', 'UNKNOWN', 'BELOW'] as const;

function row(n: number, fit: string = 'MET', over: Record<string, unknown> = {}) {
  return { provider: 'COUPANG', title: `햄스터 쳇바퀴 모델${n}`, url: `https://link.coupang.com/a/Ca${n}x`, imageUrl: null, price: { amount: 12900, currency: 'KRW' }, fit, tooSmall: fit === 'BELOW', ...over };
}
const noPrice = (r: ReturnType<typeof row>) => {
  const { price: _p, ...rest } = r;
  void _p;
  return rest;
};
const full = (rows: unknown[] = FITS.map((f, i) => row(i + 1, f))) => ({ v: 1, typeId: golden.id, supplyItemId: 'wheel', generalInfo: false, priceCheckedOn: '2026-11-23', rows });
const noprice = (rows: unknown[] = FITS.map((f, i) => noPrice(row(i + 1, f)))) => ({ v: 1, typeId: golden.id, supplyItemId: 'wheel', generalInfo: false, rows });
const EX = { typeId: golden.id, itemId: 'wheel', stage: 'full' as const, generalInfo: false };

function pageWith(feed: WsFeedData | undefined, r: PublicRequirement = wheel()) {
  const p = pageOf('TYPE', { types: [golden], requirements: [r] }, { typeId: golden.id, path: '/hamster/golden' });
  if (feed) p.data.feed = feed;
  return p;
}

const fetchMock = vi.fn<(path: string) => Promise<Response>>();
const serve = (body: unknown) => fetchMock.mockImplementation(async () => new Response(JSON.stringify(body), { status: 200 }));

beforeEach(() => {
  vi.spyOn(feedClock, 'now').mockReturnValue(FRESH + 3_600_000);
  window.localStorage.clear();
  resetFeedCacheForTest();
  fetchMock.mockReset();
  vi.spyOn(feedDeps, 'fetch').mockImplementation((p) => fetchMock(p));
  vi.spyOn(reactionApi, 'send').mockResolvedValue(undefined);
  loadSpecCatalogMock.mockReset();
  loadSpecCatalogMock.mockRejectedValue(new Error('no catalog in test'));
  vi.spyOn(compatDeps, 'load').mockRejectedValue(new Error('no catalog in test'));
});

afterEach(() => {
  cleanup();
  act(() => layerStore.resetForTest());
  feedDisclosure.ALIEXPRESS = COPY.affiliate.aliexpress;
  vi.restoreAllMocks();
});

function openL4(feed: WsFeedData | undefined, r: PublicRequirement = wheel()): HTMLElement {
  const page = pageWith(feed, r);
  render(
    <LayerPageProvider page={page}>
      <LayerHost registry={layerRegistry} wsIdFor={(k, p) => layerWsId(page, k, p)} />
    </LayerPageProvider>,
  );
  act(() => layerStore.open('L4', { typeId: golden.id, itemId: 'wheel' }));
  return screen.getByRole('dialog');
}
const cards = (d: HTMLElement) => Array.from(d.querySelectorAll('li.ws-catalog-card'));
const loaded = (n: number) => waitFor(() => expect(cards(screen.getByRole('dialog'))).toHaveLength(n));

describe('「전체 상품」 경로·파서', () => {
  it('data.feed 없음 · all 밖 품목 · FOOD/HEALTH · 일반 참고 정보 → 경로 null', () => {
    expect(feedCatalogPathFor(pageWith(undefined), golden, wheel())).toBeNull();
    expect(feedCatalogPathFor(pageWith({ ...FULL, all: [] }), golden, wheel())).toBeNull();
    for (const category of ['FOOD', 'HEALTH']) {
      const r = wheel({ item: { ...wheel().item, category: category as PublicRequirement['item']['category'] } });
      expect(feedCatalogPathFor(pageWith(FULL, r), golden, r)).toBeNull();
    }
    // 타입 플래그는 「품목 하나라도 일반 참고 정보」라 고지용 — 다른 품목은 그대로 읽고, 그 품목만 막는다
    expect(feedCatalogPathFor(pageWith(FULL), { ...golden, generalInfo: true }, wheel())).toBe('/hamster/golden/feed/wheel.all.json');
    expect(feedCatalogPathFor(pageWith(FULL), golden, wheel({ generalInfo: true } as Partial<PublicRequirement>))).toBeNull();
    expect(feedCatalogPathFor(pageWith(FULL), golden, wheel())).toBe('/hamster/golden/feed/wheel.all.json');
    expect(feedCatalogPathFor(pageWith(NOPRICE), golden, wheel())).toBe('/hamster/golden/feed/wheel.all.noprice.json');
  });

  it('키 집합 정확 일치 — 어긋나면 목록 전체 null, 행 수 상한 없음', () => {
    expect(parseFeedCatalog(full(), EX)).not.toBeNull();
    expect(parseFeedCatalog(full(Array.from({ length: 30 }, (_, i) => row(i + 1))), EX)?.rows).toHaveLength(30);
    expect(parseFeedCatalog({ ...full(), badge: 'LISTED_PASS' }, EX)).toBeNull();
    expect(parseFeedCatalog(full([row(1, 'MET', { rank: 1 })]), EX)).toBeNull();
    expect(parseFeedCatalog(full([row(1, 'OK')]), EX)).toBeNull();
    expect(parseFeedCatalog(full([row(1, 'MET', { url: 'https://evil.example/a' })]), EX)).toBeNull();
    expect(parseFeedCatalog({ ...full(), supplyItemId: 'cage' }, EX)).toBeNull();
    expect(parseFeedCatalog({ ...full(), generalInfo: true }, EX)).toBeNull();
    expect(parseFeedCatalog(full(), { ...EX, stage: 'noprice' })).toBeNull();
    expect(parseFeedCatalog(noprice(), { ...EX, stage: 'noprice' })).not.toBeNull();
  });

  it('tooSmall 은 불리언 필수, BELOW 행에만 참일 수 있다', () => {
    const { tooSmall: _t, ...missing } = row(1);
    void _t;
    expect(parseFeedCatalog(full([missing]), EX)).toBeNull();
    expect(parseFeedCatalog(full([row(1, 'BELOW', { tooSmall: 'yes' })]), EX)).toBeNull();
    expect(parseFeedCatalog(full([row(1, 'MET', { tooSmall: true })]), EX)).toBeNull();
    expect(parseFeedCatalog(full([row(1, 'BELOW', { tooSmall: false })]), EX)).not.toBeNull();
  });

  it('줄인 제목에만 말줄임표', () => {
    expect(catalogTitle('햄스터 쳇바퀴', 'wheel')).toBe('햄스터 쳇바퀴');
    expect(catalogTitle('햄스터 쳇바퀴 조용한 원목 받침 대형 소동물 실내 놀이 장난감 모음 구성', 'wheel').endsWith('…')).toBe(true);
  });
});

describe('L4 「전체 상품」 화면', () => {
  it('피드 꺼짐(data.feed 없음): 목록 영역 0 · 요청 0', async () => {
    const d = openL4(undefined);
    await act(async () => {
      await new Promise((r) => setTimeout(r, 20));
    });
    expect(d.querySelector('[data-ws-part="catalog"]')).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('full: .all 파일만 1회 · 파일 순서 · 판정 문구 · 확인일 병기 · 추천 블록 0 · ○ 0 · 링크 속성 · 접힘 3', async () => {
    serve(full());
    const d = openL4(FULL);
    await loaded(4);
    expect(fetchMock.mock.calls.map((c) => c[0])).toEqual(['/hamster/golden/feed/wheel.all.json']);
    expect(cards(d).map((c) => c.getAttribute('data-ws-fit'))).toEqual([...FITS]);
    const [met, partial, unknown, below] = cards(d) as HTMLElement[];
    expect(met).toHaveTextContent(COPY.feed.badgeListed);
    expect(partial).not.toHaveTextContent(COPY.feed.badgeListed);
    expect(partial).not.toHaveTextContent(COPY.feed.fitUnknown);
    expect(unknown).toHaveTextContent(COPY.feed.fitUnknown);
    expect(below).toHaveTextContent(COPY.feed.tooSmall);
    for (const c of cards(d)) {
      expect(c.textContent).toContain('12,900원');
      expect(c.textContent).toContain('11월 23일 확인');
    }
    expect(d).toHaveTextContent(COPY.feed.priceMayDiffer);
    const a = met.querySelector('a') as HTMLAnchorElement;
    expect(a.getAttribute('href')).toBe('https://link.coupang.com/a/Ca1x');
    expect(a.getAttribute('rel')).toContain('sponsored');
    expect(document.getElementById(a.getAttribute('aria-describedby') ?? '')).toHaveTextContent(COPY.affiliate.coupang);
    expect(d.querySelector('[data-ws-part="feed"]')).toBeNull();
    expect(d.querySelector('[data-ws-part="catalog"] .ws-badge, [data-ws-part="catalog"] .ws-product, [data-ws-part="catalog"] .ws-like')).toBeNull();
    const folds = Array.from(d.querySelectorAll('details.ws-fold')) as HTMLDetailsElement[];
    expect(folds.map((f) => [f.getAttribute('data-ws-fold'), f.open])).toEqual([['why', false], ['source', false], ['search', false]]);
  });

  it('크기와 무관한 미달(tooSmall 거짓)에는 「작아요」를 붙이지 않는다', async () => {
    serve(full([row(1, 'BELOW', { tooSmall: false })]));
    const d = openL4(FULL);
    await loaded(1);
    expect(cards(d)[0]).not.toHaveTextContent(COPY.feed.tooSmall);
  });

  it('noprice: .all.noprice 파일 · 가격·확인일 0', async () => {
    serve(noprice());
    const d = openL4(NOPRICE);
    await loaded(4);
    expect(fetchMock.mock.calls[0][0]).toBe('/hamster/golden/feed/wheel.all.noprice.json');
    expect(d.querySelector('[data-ws-part="catalog"]')?.textContent).not.toMatch(/\d[\d,]*\s*원|₩|KRW|\d{1,2}\s*월\s*\d{1,2}\s*일|몰에서 달라질/);
  });

  it('더 보기: 처음 PAGE 개, 누르면 다음 PAGE', async () => {
    serve(full(Array.from({ length: CATALOG_PAGE + 2 }, (_, i) => row(i + 1))));
    const d = openL4(FULL);
    await loaded(CATALOG_PAGE);
    fireEvent.click(d.querySelector('button.ws-catalog-more') as HTMLElement);
    expect(cards(d)).toHaveLength(CATALOG_PAGE + 2);
    expect(d.querySelector('button.ws-catalog-more')).toBeNull();
    // 버튼이 사라져도 키보드 초점은 새로 보인 첫 카드로 간다.
    expect(document.activeElement).toBe(cards(d)[CATALOG_PAGE].querySelector('a'));
  });

  it('파일 형식 오류 → 목록을 버리고 추천 블록 자리로 돌아간다', async () => {
    serve({ ...full(), extra: 1 });
    const d = openL4(FULL);
    await waitFor(() => expect(fetchMock.mock.calls.map((c) => c[0])).toContain('/hamster/golden/feed/wheel.json'));
    expect(d.querySelector('[data-ws-part="catalog"]')).toBeNull();
    expect(d.querySelector('details.ws-fold')).toBeNull();
  });

  const ALI = () => full([row(1), row(2, 'MET', { provider: 'ALIEXPRESS', url: 'https://s.click.aliexpress.com/e/_abcd1' })]);

  it('알리 고지 문안 없음(null): 알리 행이 든 목록은 거부', () => {
    feedDisclosure.ALIEXPRESS = null;
    expect(parseFeedCatalog(ALI(), EX)).toBeNull();
  });

  it('알리 행: 확정 고지·버튼 문구가 그려진다(쿠팡 고지와 따로)', async () => {
    expect(feedDisclosure.ALIEXPRESS).toBe('알리익스프레스 제휴 링크예요. 구매가 이루어지면 위드스몰이 수수료를 받아요.');
    serve(ALI());
    const d = openL4(FULL);
    await loaded(2);
    const a = cards(d)[1].querySelector('a') as HTMLAnchorElement;
    expect(a.getAttribute('data-ws-merchant')).toBe('ALIEXPRESS');
    expect(a).toHaveTextContent(COPY.feed.goAli);
    expect(document.getElementById(a.getAttribute('aria-describedby') ?? '')).toHaveTextContent(COPY.affiliate.aliexpress);
  });
});
