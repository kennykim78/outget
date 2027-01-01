// 홈 A 상품 구역 — 합성 fixture·모의 fetch 만(실호출·키 0).
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { COPY } from '@ws/copy';
import type { WsFeedData } from '@ws/engine';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../App';
import { feedClock } from '../app/feedClock';
import { NO_CAPTURE } from '../app/staticCapture';
import { reactionApi } from '../reaction/reactionStore';
import { feedDeps, resetFeedCacheForTest } from '../supply/feedBlock';
import { golden, pageOf, second } from '../test/fixtures';

const FRESH = Date.UTC(2026, 10, 23, 0, 12, 0);
const H = 3_600_000;
const HOME = {
  types: [
    { typeId: golden.id, all: ['cage', 'wheel'] },
    { typeId: second.id, all: ['cage'] },
  ],
  names: { cage: '케이지', wheel: '쳇바퀴' },
};
const feed = (): WsFeedData => ({ v: 1, stage: 'full', freshMs: FRESH, priceCheckedOn: '2026-11-23', items: [], all: [], rail: [], home: HOME });
const row = (id: string, provider: string, fit = 'MET', price = true) => ({
  provider,
  title: id,
  url: provider === 'COUPANG' ? `https://link.coupang.com/a/${id}x` : `https://s.click.aliexpress.com/e/_${id}x`,
  imageUrl: null,
  ...(price ? { price: { amount: 1000, currency: 'KRW' } } : {}),
  fit,
  tooSmall: fit === 'BELOW',
});
const file = (typeId: string, item: string, rows: unknown[]) => ({ v: 1, typeId, supplyItemId: item, generalInfo: false, priceCheckedOn: '2026-11-23', rows });
const G = `/${golden.slug}/feed`;
const S = `/${second.slug}/feed`;
const FILES: Record<string, unknown> = {
  [`${G}/cage.all.json`]: file(golden.id, 'cage', [row('gcage', 'COUPANG'), row('gsmall', 'COUPANG', 'BELOW')]),
  [`${G}/wheel.all.json`]: file(golden.id, 'wheel', [1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => row(`gwheel${n}`, 'COUPANG'))),
  [`${S}/cage.all.json`]: file(second.id, 'cage', [row('scage', 'COUPANG')]),
};
const fetchMock = vi.fn(async (path: string) => (path in FILES ? new Response(JSON.stringify(FILES[path]), { status: 200 }) : new Response('', { status: 500 })));
const calls = () => fetchMock.mock.calls.map((c) => c[0]);

beforeEach(() => {
  vi.spyOn(feedClock, 'now').mockReturnValue(FRESH + H);
  window.localStorage.clear();
  resetFeedCacheForTest();
  fetchMock.mockClear();
  vi.spyOn(feedDeps, 'fetch').mockImplementation(fetchMock);
  vi.spyOn(reactionApi, 'send').mockResolvedValue(undefined);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function home(f: WsFeedData | undefined) {
  const p = pageOf('HOME', { types: [golden, second] });
  if (f) p.data.feed = f;
  return render(<App page={p} captured={NO_CAPTURE} />);
}
const sec = () => document.querySelector('section[data-ws-section="products"]') as HTMLElement;
const titles = () => Array.from(sec().querySelectorAll('.ws-feed-title'), (x) => x.textContent);
const tabs = () => Array.from(sec().querySelectorAll<HTMLButtonElement>('.ws-home-tab'));
const footerNote = () => document.querySelectorAll('footer [data-ws-aff="note-f"]').length;
const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 20))));

describe('홈 A 상품 구역', () => {
  it('피드 꺼짐·만료: 구역 0 · 요청 0', async () => {
    home(undefined);
    await settle();
    expect(sec()).toBeNull();
    cleanup();
    vi.mocked(feedClock.now).mockReturnValue(FRESH + 200 * H);
    home(feed());
    await settle();
    expect(sec()).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('히어로 바로 뒤, 첫 동물 파일만 읽고 미달 행 없이 8개 → 더 보기, 고지는 구역 안과 푸터', async () => {
    home(feed());
    expect(document.querySelector('[data-ws-section="hero"]')?.nextElementSibling).toBe(sec());
    expect(sec()).toHaveTextContent(COPY.feed.loadingTitle);
    expect(footerNote()).toBe(0);
    await waitFor(() => expect(titles()).toHaveLength(8));
    expect(calls().sort()).toEqual([`${G}/cage.all.json`, `${G}/wheel.all.json`]);
    expect(titles()[0]).toBe('gcage');
    expect(Array.from(sec().querySelectorAll('.ws-feed-chip'), (x) => x.textContent)).toEqual([COPY.feed.chipAll, '케이지', '쳇바퀴']);
    expect(sec().querySelectorAll('[data-ws-aff="note-feed"]')).toHaveLength(1);
    // the footer note is set one effect after the cards
    await waitFor(() => expect(footerNote()).toBe(1));
    fireEvent.click(sec().querySelector('.ws-catalog-more') as Element);
    expect(titles()).toHaveLength(10);
    expect(titles()).not.toContain('gsmall');
    expect(sec().querySelector('.ws-home-products-more a')).toHaveAttribute('href', `/${golden.slug}`);
  });

  it('다른 동물 탭: 그 동물 파일만 새로 읽고 카드·링크가 바뀐다', async () => {
    home(feed());
    await waitFor(() => expect(titles()).toHaveLength(8));
    fetchMock.mockClear();
    expect(tabs().map((t) => [t.textContent, t.getAttribute('aria-pressed')])).toEqual([[golden.displayName, 'true'], [second.displayName, 'false']]);
    fireEvent.click(tabs()[1]);
    await waitFor(() => expect(titles()).toEqual(['scage']));
    expect(calls()).toEqual([`${S}/cage.all.json`]);
    expect(tabs().map((t) => t.getAttribute('aria-pressed'))).toEqual(['false', 'true']);
    expect(sec().querySelector('.ws-home-products-more a')).toHaveAttribute('href', `/${second.slug}`);
  });

  it('파일을 못 읽으면 안내 줄과 동물 홈 링크만 남는다', async () => {
    fetchMock.mockImplementation(async () => new Response('', { status: 500 }));
    home(feed());
    await waitFor(() => expect(sec()).toHaveTextContent(COPY.feed.errorTitle));
    // 실패해도 예약 높이 유지(아래 섹션이 튀어 올라오지 않게)
    expect(sec().querySelector('[role="status"]')).toHaveClass('ws-home-products-wait');
    expect(titles()).toEqual([]);
    expect(footerNote()).toBe(0);
    expect(sec().querySelector('.ws-home-products-more a')).not.toBeNull();
  });
});
