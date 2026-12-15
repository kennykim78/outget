// 몰 구매 링크를 만드는 한 곳 — 링크 속성·버튼 문구·공급자별 제휴 고지 문안. 주소 자체는 피드 행의 url 그대로다.
//   HomeB 가 FeedCard 를 거쳐 import 하므로 copy 외에는 import 하지 않는다(compliance C10-AFF-IMPORT).
import { COPY } from '@ws/copy';

export type FeedProvider = 'COUPANG' | 'ALIEXPRESS';

/** 피드 몰 링크 rel — 프리렌더 FEED_REL 과 같은 토큰(sponsored 포함). */
export const FEED_REL = 'sponsored nofollow noopener noreferrer';

/**
 * 공급자별 제휴 고지 문안(원문은 copy.ts 한 곳). 문안이 null 인 공급자 행은 화면에 내지 않는다(fail-closed).
 */
export const feedDisclosure: Record<FeedProvider, string | null> = {
  COUPANG: COPY.affiliate.coupang,
  ALIEXPRESS: COPY.affiliate.aliexpress,
};

export function feedGoLabel(provider: FeedProvider): string {
  return provider === 'COUPANG' ? COPY.feed.goCoupang : COPY.feed.goAli;
}

/** 고지 id — 쿠팡은 접미 없음. 프리렌더 pages/feed.ts feedNoteId 와 같은 규칙. */
export const providerNoteId = (base: string, provider: FeedProvider): string => (provider === 'COUPANG' ? base : `${base}-ali`);

/** 몰 링크 a 태그 속성(새 창 · sponsored · 고지 연결). */
export function feedLinkProps(provider: FeedProvider, url: string, noteId: string) {
  return { href: url, target: '_blank', rel: FEED_REL, 'aria-describedby': noteId, 'data-ws-merchant': provider } as const;
}
