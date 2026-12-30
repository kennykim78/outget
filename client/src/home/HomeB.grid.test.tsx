// 동물 홈 「전체 상품」 격자(시안 1214) — 합성 fixture·모의 fetch 만(실호출·키 0).
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { COPY } from '@ws/copy';
import type { PublicRequirement, WsFeedData } from '@ws/engine';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { feedClock } from '../app/feedClock';
import { reactionApi } from '../reaction/reactionStore';
import { feedDeps, resetFeedCacheForTest } from '../supply/feedBlock';
import { golden, pageOf, req } from '../test/fixtures';
import HomeBFeed from './HomeBFeed';

const FRESH = Date.UTC(2026, 10, 23, 0, 12, 0);
const feed = (all: string[]): WsFeedData => ({ v: 1, stage: 'full', freshMs: FRESH, priceCheckedOn: '2026-11-23', items: [], all, rail: [] });
const reqs: PublicRequirement[] = [req('cage', 'REQUIRED', '케이지'), req('wheel', 'REQUIRED', '쳇바퀴')];
const row = (item: string, n: number, fit = 'MET') => ({
  provider: 'COUPANG',
  title: `${item}-${n}`,
  url: `https://link.coupang.com/a/${item}${n}x`,
  imageUrl: null,
  price: { amount: 1000 + n, currency: 'KRW' },
  fit,
  tooSmall: fit === 'BELOW',
});
const file = (item: string, rows: unknown[]) => ({ v: 1, typeId: golden.id, supplyItemId: item, generalInfo: false, priceCheckedOn: '2026-11-23', rows });
const FILES: Record<string, unknown> = {
  '/hamster/golden/feed/cage.all.json': file('cage', [row('cage', 1), row('cage', 2), row('cage', 3, 'UNKNOWN'), row('cage', 4, 'BELOW')]),
  '/hamster/golden/feed/wheel.all.json': file('wheel', [1, 2, 3, 4, 5, 6, 7].map((n) => row('wheel', n))),
};
const fetchMock = vi.fn(async (path: string) => (path in FILES ? new Response(JSON.stringify(FILES[path]), { status: 200 }) : new Response('', { status: 500 })));

beforeEach(() => {
  vi.spyOn(feedClock, 'now').mockReturnValue(FRESH + 3_600_000);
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
  const p = pageOf('TYPE', { types: [golden], requirements: reqs }, { typeId: golden.id, path: '/hamster/golden' });
  if (f) p.data.feed = f;
  return render(<HomeBFeed page={p} type={golden} onOpenL1={() => {}} onOpenL2={() => {}} onOpenL8={() => {}} />);
}
const grid = () => document.querySelector('section[data-ws-section="catalog"]') as HTMLElement;
const nowFold = () => document.querySelector('section[data-ws-section="now"] > details.ws-fold') as HTMLDetailsElement | null;
const titles = () => Array.from(grid().querySelectorAll('.ws-feed-title'), (x) => x.textContent);

describe('동물 홈 상품 격자', () => {
  it('피드 꺼짐: 격자 0 · 요청 0', async () => {
    home(undefined);
    await act(async () => {
      await new Promise((r) => setTimeout(r, 20));
    });
    expect(grid()).toBeNull();
    expect(nowFold()).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('읽는 동안·못 읽었을 때: 이름 바로 아래에 한 화면 안내 줄(아래 섹션이 밀리지 않게), now 는 접지 않는다', async () => {
    vi.spyOn(feedDeps, 'fetch').mockImplementation(async () => new Response('', { status: 500 }));
    home(feed(['cage', 'wheel']));
    const wait = () => document.querySelector('section.ws-context')?.nextElementSibling;
    expect(wait()).toHaveClass('ws-home-products-wait');
    expect(wait()).toHaveTextContent(COPY.feed.loadingTitle);
    await waitFor(() => expect(wait()).toHaveTextContent(COPY.feed.errorTitle));
    expect(wait()).toHaveClass('ws-home-products-wait');
    expect(nowFold()).toBeNull();
  });

  it('이름 바로 아래 · 칩 · 품목마다 2개씩 섞기 · 미달 0 · 더 보기 · 칩 거르기', async () => {
    home(feed(['cage', 'wheel']));
    await waitFor(() => expect(grid()).not.toBeNull());
    expect(document.querySelector('section.ws-context')?.nextElementSibling).toBe(grid());
    expect(nowFold()?.open).toBe(false);
    expect(nowFold()?.querySelectorAll('a.ws-now-link')).toHaveLength(2);
    expect(nowFold()?.querySelector('.ws-now-cta')).not.toBeNull();
    expect(Array.from(grid().querySelectorAll('button.ws-feed-chip'), (b) => b.textContent)).toEqual([COPY.feed.chipAll, '케이지', '쳇바퀴']);
    expect(titles()).toEqual(['cage-1', 'cage-2', 'wheel-1', 'wheel-2', 'cage-3', 'wheel-3', 'wheel-4', 'wheel-5']);
    expect(grid()).toHaveTextContent(COPY.feed.allTitle);
    expect(grid().querySelectorAll('[data-ws-fit="BELOW"]')).toHaveLength(0);
    expect(grid()).not.toHaveTextContent(COPY.feed.tooSmall);
    const line = () => grid().querySelector('.ws-home-feed-below');
    expect(line()).toHaveTextContent(COPY.feed.homeBelow.replace('{n}', '1'));
    fireEvent.click(grid().querySelector('button.ws-catalog-more') as HTMLElement);
    expect(titles()).toHaveLength(10);
    expect(document.activeElement).toBe(grid().querySelectorAll('.ws-catalog-card a')[8]);
    // 칩으로 거르면 개수 변화를 화면낭독기에 알린다.
    expect(grid().querySelector('.ws-catalog-count')).toHaveAttribute('role', 'status');
    fireEvent.click(grid().querySelectorAll('button.ws-feed-chip')[1]);
    expect(titles()).toEqual(['cage-1', 'cage-2', 'cage-3']);
    expect(grid().querySelector('button.ws-catalog-more')).toBeNull();
    expect(line()).toHaveTextContent(COPY.feed.homeBelow.replace('{n}', '1'));
    fireEvent.click(grid().querySelectorAll('button.ws-feed-chip')[2]);
    expect(line()).toBeNull();
  });

  it('전부 미달이면 칩·격자 없이 뺀 개수만', async () => {
    const saved = FILES['/hamster/golden/feed/cage.all.json'];
    FILES['/hamster/golden/feed/cage.all.json'] = file('cage', [row('cage', 1, 'BELOW'), row('cage', 2, 'BELOW')]);
    home(feed(['cage']));
    await waitFor(() => expect(grid()).not.toBeNull());
    expect(grid().textContent).toBe(COPY.feed.homeBelow.replace('{n}', '2'));
    expect(nowFold()).toBeNull();
    FILES['/hamster/golden/feed/cage.all.json'] = saved;
  });

  it('격자에 쿠팡 카드가 보일 때만 제휴 알림 true, 내려가면 false', async () => {
    const seen = vi.fn();
    const p = pageOf('TYPE', { types: [golden], requirements: reqs }, { typeId: golden.id, path: '/hamster/golden' });
    p.data.feed = feed(['cage']);
    const view = render(<HomeBFeed page={p} type={golden} onGridAffiliate={seen} onOpenL1={() => {}} onOpenL2={() => {}} onOpenL8={() => {}} />);
    expect(seen).not.toHaveBeenCalledWith(true);
    await waitFor(() => expect(seen).toHaveBeenLastCalledWith(true));
    view.unmount();
    expect(seen).toHaveBeenLastCalledWith(false);
  });

  it('읽기 실패 품목은 그 품목만 버린다', async () => {
    const saved = FILES['/hamster/golden/feed/cage.all.json'];
    FILES['/hamster/golden/feed/cage.all.json'] = { broken: true };
    home(feed(['cage', 'wheel']));
    await waitFor(() => expect(grid()).not.toBeNull());
    expect(Array.from(grid().querySelectorAll('button.ws-feed-chip'), (b) => b.textContent)).toEqual([COPY.feed.chipAll, '쳇바퀴']);
    FILES['/hamster/golden/feed/cage.all.json'] = saved;
  });
});
