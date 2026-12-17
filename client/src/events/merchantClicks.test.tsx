// US-012 — 몰 링크 클릭 = external_product_clicked{animalTypeId, supplyItemId, merchant}(이벤트 계약 그대로, URL·상품명 0).
//   피드 카드(홈 레일)·피드 행(L4)·「전체 상품」 카드·L7 판매처 버튼. 세트 상세·구매 목록·리스트(정적 본문)는 set/setDom.test.tsx.
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { validateEvent } from '@ws/events';
import type { PublicFeedRailCard } from '@ws/engine';
import App from '../App';
import { feedClock } from '../app/feedClock';
import { NO_CAPTURE } from '../app/staticCapture';
import FeedCard, { FeedRow } from '../home/FeedCard';
import ProductOffer from '../product/ProductOffer';
import { CatalogCard } from '../supply/FeedCatalog';
import { golden, pageOf, product, req } from '../test/fixtures';
import { layerStore } from '../ui/layer/useLayer';
import { setTrackerForTest, type Tracker } from './track';

const calls: Array<[string, Record<string, unknown>]> = [];
const clicks = () => calls.filter(([n]) => n === 'external_product_clicked').map(([, p]) => p);
const URL_C = 'https://link.coupang.com/a/Mkwheelx';
const URL_A = 'https://s.click.aliexpress.com/e/_abcd1';

beforeEach(() => {
  calls.length = 0;
  localStorage.clear();
  const fake: Tracker = { track: (n, p) => void calls.push([n, p]), flush: () => undefined, dispose: () => undefined };
  setTrackerForTest(fake);
  // jsdom 은 링크 이동을 구현하지 않는다 — 기본 동작만 막는다(위임·onClick 은 그 전에 돈다).
  document.addEventListener('click', prevent);
});
afterEach(() => {
  document.removeEventListener('click', prevent);
  cleanup();
  setTrackerForTest(null);
  vi.restoreAllMocks();
});
function prevent(e: Event): void {
  e.preventDefault();
}

/** 계약 검증(서버와 같은 validateEvent)까지 통과하는 payload 인지. */
function expectValid(p: Record<string, unknown>): void {
  const r = validateEvent({ name: 'external_product_clicked', ts: Date.UTC(2026, 11, 17), sessionKey: '00000000-0000-4000-8000-000000000000', props: p });
  expect(r.ok).toBe(true);
}

describe('US-012 피드 몰 링크 클릭', () => {
  it('홈 레일 FeedCard: 품목 id·공급자만(URL·상품명 0)', () => {
    render(
      <ul>
        <FeedCard animalTypeId="hamster-golden" provider="ALIEXPRESS" supplyItemId="wheel" itemName="쳇바퀴" title="몰 원문" url={URL_A} imageUrl={null} priceAmount={null} checkedLine={null} specLine={null} fallbackPhoto={undefined} />
      </ul>,
    );
    fireEvent.click(document.querySelector('a.ws-feed-go')!);
    expect(clicks()).toEqual([{ animalTypeId: 'hamster-golden', supplyItemId: 'wheel', merchant: 'ALIEXPRESS' }]);
    expectValid(clicks()[0]!);
  });

  it('L4 FeedRow', () => {
    render(
      <ul>
        <FeedRow animalTypeId="hamster-golden" supplyItemId="cage" provider="COUPANG" title="몰 원문" url={URL_C} imageUrl={null} priceAmount={null} checkedLine={null} badge="LISTED_PASS" specLine={null} fallbackPhoto={undefined} noteId="ws-aff-feed-cage" />
      </ul>,
    );
    fireEvent.click(document.querySelector('a.ws-feed-go')!);
    expect(clicks()).toEqual([{ animalTypeId: 'hamster-golden', supplyItemId: 'cage', merchant: 'COUPANG' }]);
  });

  it('「전체 상품」 CatalogCard(카드 전체가 링크 — 안쪽 아무 곳 클릭도 1건)', () => {
    render(
      <ul>
        <CatalogCard animalTypeId="hamster-golden" itemId="wheel" row={{ provider: 'COUPANG', title: '몰 원문', url: URL_C, imageUrl: null, fit: 'MET', tooSmall: false }} fallback={undefined} noteId="n" checked={null} />
      </ul>,
    );
    fireEvent.click(document.querySelector('.ws-catalog-link .ws-feed-title')!);
    expect(clicks()).toEqual([{ animalTypeId: 'hamster-golden', supplyItemId: 'wheel', merchant: 'COUPANG' }]);
  });

  it('L7 ProductOffer 판매처 버튼', () => {
    render(<ProductOffer animalTypeId="hamster-golden" supplyItemId="cage" offer={{ shop: 'NAVER', url: 'https://smartstore.naver.com/x/products/1', affiliate: false, priceKrw: null, checkedOn: null, stale: false }} />);
    fireEvent.click(document.querySelector('a.ws-set-go')!);
    expect(clicks()).toEqual([{ animalTypeId: 'hamster-golden', supplyItemId: 'cage', merchant: 'NAVER' }]);
    expectValid(clicks()[0]!);
  });

  it('홈 B 화면에서 레일 카드 클릭 → 선택 동물 id 로 1건', () => {
    const FRESH = Date.UTC(2026, 10, 23, 0, 12, 0);
    vi.spyOn(feedClock, 'now').mockReturnValue(FRESH + 3_600_000);
    act(() => layerStore.resetForTest());
    const rail: PublicFeedRailCard[] = [{ supplyItemId: 'wheel', provider: 'COUPANG', title: '몰 원문', url: URL_C, imageUrl: null, price: null, verdict: 'OK', specValues: {} }];
    const p = pageOf('TYPE', { types: [golden], requirements: [req('cage', 'REQUIRED', '케이지'), req('wheel', 'REQUIRED', '쳇바퀴')], products: [product('p1', 'wheel')] }, { typeId: golden.id, path: '/hamster/golden' });
    p.data.feed = { v: 1, stage: 'full', freshMs: FRESH, priceCheckedOn: '2026-11-23', items: ['wheel'], all: ['wheel'], rail };
    render(<App page={p} captured={NO_CAPTURE} />);
    fireEvent.click(document.querySelector('[data-ws-section="mall"] a.ws-feed-go')!);
    expect(clicks()).toEqual([{ animalTypeId: golden.id, supplyItemId: 'wheel', merchant: 'COUPANG' }]);
    act(() => layerStore.resetForTest());
  });
});
