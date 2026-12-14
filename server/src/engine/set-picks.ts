// 세트 고르기(set-picks.json)·운영자 판매처 링크(CuratedProduct.offers) 공용 상수·순수 판정(01 architect plan D1·D3).
//   시계·난수·I/O·네트워크 0. 노출 판정(exposure.ts)·규격 판정(spec-check.ts)은 이 파일을 import 하지 않는다 —
//   여기는 형식(모양·호스트)만, 노출·규격 결정은 S6 resolveSetPicks 가 exposure 경로로 한다(불변식 3·7).
//   providers.ts 를 import 하지 않는다(C10-AFF-IMPORT — 제휴 레지스트리와 분리).

/** 세트 고르기 상품 참조 종류. CURATED = curated-products.json 행, FEED = 공식 API 피드 행(공급자+상품 식별자). */
export const SET_PICK_REF_KINDS = Object.freeze(['CURATED', 'FEED'] as const);
export type SetPickRefKind = (typeof SET_PICK_REF_KINDS)[number];

/** FEED 참조 공급자 — engine/feed-types.ts FEED_PROVIDERS 와 같은 값(시험으로 패리티 고정). */
export const SET_PICK_FEED_PROVIDERS = Object.freeze(['COUPANG', 'ALIEXPRESS'] as const);
export type SetPickFeedProvider = (typeof SET_PICK_FEED_PROVIDERS)[number];

/** 고른 이유 상한(글자 수, D1). */
export const SET_PICK_REASON_MAX = 40;
/** 수량 상한(정수 1~). */
export const SET_PICK_QTY_MAX = 20;
/**
 * FEED productId 형식(영숫자·_·-), 값 자체는 표시하지 않는다.
 *   S6: 피드 행엔 상품 번호 필드가 없어 이 값은 행 url 의 단축 링크 코드(set-resolve.ts feedRowPickKey — 근거는 그 주석)와 맞춘다.
 */
// 66 = 짧은 코드(≤64) 키의 `s-`·`a-` 접두. 긴 코드(65~)는 `h-`+sha256 32자(34자)라 이 상한 안(set-resolve.ts feedRowPickKey 주석).
export const SET_PICK_FEED_PRODUCT_ID_RE = /^[A-Za-z0-9_-]{1,66}$/;

export type SetPickProductRef =
  | { kind: 'CURATED'; id: string }
  | { kind: 'FEED'; provider: SetPickFeedProvider; productId: string };

/** server/seed/set-picks.json 한 행(서명된 SetupBundle 행은 고치지 않는다 — D1). */
export interface SetPickRec {
  id: string;
  bundleId: string;
  supplyItemId: string;
  productRef: SetPickProductRef;
  qty: number;
  /** 고른 이유 한 줄(≤ SET_PICK_REASON_MAX 자). */
  reason: string;
  /** 고른 사람(운영자). AI_DRAFT 표지는 validate SP05 ERROR(불변식 7). */
  pickedBy: string;
  /** YYYY-MM-DD. */
  pickedAt: string;
}

// ── 운영자 판매처 링크(D3) ─────────────────────────────────────
/** 판매처(운영자가 직접 확인해 입력 — 자동 수집 0, 불변식 1). */
export const OFFER_SHOPS = Object.freeze(['COUPANG', 'NAVER', 'ALIEXPRESS', 'TEMU'] as const);
export type OfferShop = (typeof OFFER_SHOPS)[number];

/**
 * 설정(server/affiliate/affiliate-shops.json) 승인이 있어야만 화면·프리렌더에 나오는 판매처(strictOffer 몰).
 *   시드 형식 검증(offerUrlProblem)은 통과해도, 켜진 몰 집합(enabledOfferShops — 로더가 계산해 인자로 넘김)에 없으면 조용히 숨긴다(fail-closed).
 *   기존 3몰은 항상 표시(동작 불변).
 */
export const GATED_OFFER_SHOPS: readonly OfferShop[] = Object.freeze(['TEMU'] as const);

/** 이 판매처의 offer 를 지금 보여도 되는가. 게이트 몰은 enabled 에 있을 때만. */
export function offerShopShown(shop: OfferShop, enabled: readonly string[] | undefined): boolean {
  if (!GATED_OFFER_SHOPS.includes(shop)) return true;
  return Array.isArray(enabled) && enabled.includes(shop);
}

/**
 * 알리 제휴 링크 형태 — providers.ts FEED_LINK_RE.ALIEXPRESS 와 같은 정규식(이 파일은 providers.ts 를 import 하지 않는다, 시험으로 원문 대조).
 */
export const ALI_AFFILIATE_LINK_RE =
  /^(?=[\s\S]{1,1300}$)https:\/\/s\.click\.aliexpress\.com\/(?:a\/[A-Za-z0-9_-]{4,1200}|s\/[A-Za-z0-9_-]{4,1200}|e\/_[A-Za-z0-9_-]{4,1200})$/;

/** 알리 제휴 링크 승인 토큰(enabledOfferShops 원소) — ALIEXPRESS offer 자체는 늘 보이고, s.click 링크만 이 토큰이 있어야 보인다. */
export const ALI_AFFILIATE_GATE = 'ALIEXPRESS_AFFILIATE';

export const isAliAffiliateOffer = (shop: unknown, url: unknown): boolean => shop === 'ALIEXPRESS' && typeof url === 'string' && ALI_AFFILIATE_LINK_RE.test(url);

/** 이 offer 를 지금 보여도 되는가: s.click 은 승인 토큰, 그 밖은 판매처 게이트(offerShopShown). */
export function offerShown(o: { shop: OfferShop; url: string }, enabled: readonly string[] | undefined): boolean {
  if (isAliAffiliateOffer(o.shop, o.url)) return Array.isArray(enabled) && enabled.includes(ALI_AFFILIATE_GATE);
  return offerShopShown(o.shop, enabled);
}

/** 알리 일반 상품 주소에 붙으면 고지 없는 제휴 링크가 되는 추적 쿼리(aff_* 외). */
const ALI_TRACKING_KEYS = ['sk', 'tracking_id', 'trackingid', 'terminal_id', 'afsmartredirect'];

/**
 *   상품 페이지 호스트만 — 제휴 리디렉터·단축 링크·검색 결과는 받지 않는다(제휴 링크는 PROVIDERS 경로, C10-AFF-HOST).
 *   검색 결과·리디렉터·단축 URL 외 호스트는 받지 않는다.
 */
export const OFFER_HOSTS: Readonly<Record<OfferShop, readonly string[]>> = Object.freeze({
  COUPANG: Object.freeze(['www.coupang.com']),
  NAVER: Object.freeze(['smartstore.naver.com', 'brand.naver.com']),
  ALIEXPRESS: Object.freeze(['ko.aliexpress.com', 'www.aliexpress.com']),
  TEMU: Object.freeze(['www.temu.com']),
});

/** 가격 상한(원) — 오타 방어(형식 검사용, 표시·정렬 입력 아님). */
export const OFFER_PRICE_MAX_KRW = 10_000_000;

/**
 * 운영자 입력 가격 신선도 기준(일) — 코드 상수 한 곳(K9). 빌드 기준일(asOf) − priceCheckedAt 이 이 값을 넘거나 미래면 「가격 확인 필요」.
 *   시계를 읽지 않는다(호출자가 asOf 를 넣는다) → 같은 입력 = 같은 바이트(프리렌더 안정).
 */
export const OFFER_PRICE_FRESH_DAYS = 30;

export interface CuratedOffer {
  shop: OfferShop;
  url: string;
  /** 운영자가 확인한 가격(원) 또는 null. 정렬·노출 판정 입력 아님(불변식 3). */
  priceKrw: number | null;
  /** 가격 확인일 YYYY-MM-DD 또는 null(priceKrw 와 함께 null/비null). */
  priceCheckedAt: string | null;
}

export const OFFER_KEYS = Object.freeze(['shop', 'url', 'priceKrw', 'priceCheckedAt'] as const);

/** 판매처 링크 문제(없으면 null). https ∧ 자격증명·포트 없음 ∧ 호스트 정확 일치 ∧ 경로 있음. */
export function offerUrlProblem(shop: unknown, url: unknown): string | null {
  if (typeof shop !== 'string' || !(OFFER_SHOPS as readonly string[]).includes(shop)) return `shop 은 ${OFFER_SHOPS.join('·')} 중 하나`;
  if (typeof url !== 'string') return 'url 은 문자열';
  if (isAliAffiliateOffer(shop, url)) return null; // 형식만 통과 — 노출은 offerShown(승인 게이트)
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return 'url 파싱 실패';
  }
  if (u.protocol !== 'https:') return 'https 만';
  if (u.username !== '' || u.password !== '') return '사용자 정보(userinfo) 금지';
  if (u.port !== '') return '포트 지정 금지';
  const hosts = OFFER_HOSTS[shop as OfferShop];
  if (!hosts.includes(u.hostname) || !url.startsWith(`https://${u.hostname}/`)) return `${shop} 허용 호스트(${hosts.join('·')}) 밖`;
  if (u.pathname === '/' || u.pathname === '') return '상품 경로 없음(호스트만)';
  if (shop === 'ALIEXPRESS') {
    const bad = [...u.searchParams.keys()].find((k) => k.toLowerCase().startsWith('aff') || ALI_TRACKING_KEYS.includes(k.toLowerCase()));
    if (bad !== undefined) return '제휴 추적 꼬리표(aff_ 등)가 붙은 상품 주소 금지 — 제휴 링크는 https://s.click.aliexpress.com 형식만';
  }
  return null;
}
