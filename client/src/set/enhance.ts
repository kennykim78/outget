// 정적 본문(StaticMain) 점진 향상 진입점 — 라우트 종류별로 한 함수. 반환 = 해제(없으면 undefined).
//   ITEM_LIST(/{slug}/list/{item})는 프리렌더 본문 그대로(상태·거르기 없음 — 순서는 서버 규격→검수→선호 고정) — 몰 버튼 클릭 기록만 붙인다.
//   US-006 · US-012: 세트 상세 bundle_viewed 1회, 세 페이지 몰 버튼 external_product_clicked(setEvents — DOM 변화 0).
import type { PublicRequirement, RouteKind } from '@ws/engine';
import { enhanceSearch } from './searchDom';
import { enhanceSetBuy, enhanceSetDetail } from './setDom';
import { trackMerchantClicks, trackSetView } from './setEvents';

const both = (a: () => void, b: () => void) => (): void => {
  a();
  b();
};

export function enhanceStatic(main: HTMLElement, kind: RouteKind, requirements?: readonly PublicRequirement[]): (() => void) | undefined {
  switch (kind) {
    case 'SET_DETAIL': {
      const off = enhanceSetDetail(main, { requirements });
      trackSetView(main);
      return both(off, trackMerchantClicks(main));
    }
    case 'SET_BUY':
      return both(enhanceSetBuy(main, { requirements }), trackMerchantClicks(main));
    case 'ITEM_LIST':
      return trackMerchantClicks(main);
    case 'SEARCH':
      return enhanceSearch(main);
    default:
      return undefined;
  }
}
