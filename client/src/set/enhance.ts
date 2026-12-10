// 정적 본문(StaticMain) 점진 향상 진입점 — 라우트 종류별로 한 함수. 반환 = 해제(없으면 undefined).
//   ITEM_LIST(/{slug}/list/{item})는 프리렌더 본문 그대로(상태·거르기 없음 — 순서는 서버 규격→검수→선호 고정).
import type { RouteKind } from '@ws/engine';
import { enhanceSearch } from './searchDom';
import { enhanceSetBuy, enhanceSetDetail } from './setDom';

export function enhanceStatic(main: HTMLElement, kind: RouteKind): (() => void) | undefined {
  switch (kind) {
    case 'SET_DETAIL':
      return enhanceSetDetail(main);
    case 'SET_BUY':
      return enhanceSetBuy(main);
    case 'SEARCH':
      return enhanceSearch(main);
    default:
      return undefined;
  }
}
