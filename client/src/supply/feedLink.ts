// 몰 구매 링크를 만드는 한 곳 — 링크 속성·버튼 문구·공급자별 제휴 고지 문안. 주소 자체는 피드 행의 url 그대로다.
//   HomeB 가 FeedCard 를 거쳐 import 하므로 copy 외에는 import 하지 않는다(compliance C10-AFF-IMPORT).
import { COPY } from '@ws/copy';

export type FeedProvider = 'COUPANG' | 'ALIEXPRESS';

/** 피드 몰 링크 rel — 프리렌더 FEED_REL 과 같은 토큰(sponsored 포함). */
export const FEED_REL = 'sponsored nofollow noopener noreferrer';

/**
 * 공급자별 제휴 고지 문안. 알리 문안은 Kenny 미확정 — null 인 동안 알리 행은 화면에 내지 않는다(지어 넣지 않는다).
 *   시험만 값을 주입한다.
 */
export const feedDisclosure: Record<FeedProvider, string | null> = {
  COUPANG: COPY.affiliate.coupang,
  ALIEXPRESS: null,
};

export function feedGoLabel(provider: FeedProvider): string {
  return provider === 'COUPANG' ? COPY.feed.goCoupang : COPY.feed.goAli;
}

/** 몰 링크 a 태그 속성(새 창 · sponsored · 고지 연결). */
export function feedLinkProps(provider: FeedProvider, url: string, noteId: string) {
  return { href: url, target: '_blank', rel: FEED_REL, 'aria-describedby': noteId, 'data-ws-merchant': provider } as const;
}
