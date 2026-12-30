// S6(01 architect plan D4·D5, 05 design spec §3.3~3.5) — 세트 상세·판매처별 구매 목록 표시 모델. 순수·결정론(시계·난수·I/O·네트워크 0).
//   입력: 서명된 SetupBundle + set-picks.json 행 + CuratedProduct(offers 포함) + 이미 검사된 피드 파일 행(외부 호출 0 — 불변식 1).
//   노출·규격 판정은 새로 만들지 않는다 — CURATED 는 orderExposableProducts(=isProductExposable, checkAnimalMinSpec 재계산),
//   FEED 는 selectFeedRows(규칙 ≥1 → LISTED_PASS 블록만, MIN 판정 OK 행만) 를 그대로 부른다(불변식 3·7, 엔진 의미 변경 0).
//   못 넘으면 그 자리는 빈자리(검색 링크) — 규격 미달·미검수 상품으로 채우지 않는다(불변식 3).
//   예외(Kenny 12/30): 가성비(BUDGET) 세트의 피드 행만 selectFeedBudget — 가격 낮은 순, 크기 미달 행도 「이 동물엔 작아요」를 붙여 담는다.
//   결제·장바구니·주문 0(불변식 4): 판매처 링크와 표시용 합계만 내고, 결제는 각 판매처에서 한다.
//   가격(K9, Kenny 12/11): 운영자 입력 offers[].priceKrw·priceCheckedAt 만 표시한다(CURATED, 링크와 같은 첫 유효 offer). FEED 행은 가격 0(칸 자체 없음).
//   확인일이 OFFER_PRICE_FRESH_DAYS 를 넘으면 stale(「가격 확인 필요」, 합계 제외). 기준일은 입력 asOf — 시계 0.
//   providers.ts·search-links.ts 를 import 하지 않는다(C10-AFF-IMPORT — 제휴 레지스트리와 분리). 제휴 호스트 리터럴 0(C10-AFF-HOST).
import { isBundleExposable, orderExposableProducts, selectFeedBudget, selectFeedRows, selectFeedUnknown, type FeedCatalogRow, type SelectedFeedRow } from './exposure.js';
import { FEED_BLOCK_HOURS, FEED_CLOCK_SKEW_MS, feedFreshAt, parseFeedInstant, type FeedProvider, type FeedRowIn } from './feed-types.js';
import { resolveRequirement } from './resolve.js';
import {
  OFFER_PRICE_FRESH_DAYS,
  OFFER_PRICE_MAX_KRW,
  SET_PICK_FEED_PRODUCT_ID_RE,
  SET_PICK_QTY_MAX,
  isAliAffiliateOffer, offerShown,
  offerUrlProblem,
  type CuratedOffer,
  type OfferShop,
  type SetPickRec,
} from './set-picks.js';
import { isAiDraftMarker } from './tips.js';
import { sha256Hex } from './sha256.js';
import { isoDayNumber, type BundleTier } from './domain.js';
import type { CuratedProductRec, EngineCatalog, SetupBundleRec, SpecValue } from './types.js';

/** 「다른 후보」 상한(05 §3.3 ⑧ — candidate 행 ≤3). */
export const SET_CANDIDATES_MAX = 3;
/** 세트 상세가 있는 등급(D2 — USED_MIX 는 카드·상세 제외). 순서 = 화면 순서(추천 → 가성비, D-S3). */
export const SET_TIERS: readonly BundleTier[] = Object.freeze(['BALANCED', 'BUDGET'] as const);

const HOUR_MS = 3_600_000;

/**
 * FEED 픽 키 — 피드 행에는 productId 자리가 없다(feed-types.ts: 표시 필드 title·url·imageUrl·price 만, 353 §2).
 *   선택: 행 url 의 마지막 경로 마디(공급자 단축 링크 코드). 근거(_workspace/06_backend_s6.md):
 *     ① url 은 로더가 공급자별 정확 형태(providers.ts FEED_LINK_RE — 호스트 + 한 마디 + 코드)로 이미 거른 값이라 행마다 유일하고 원문 그대로다.
 *     ② title 은 몰이 바꾸고 중복될 수 있고, rank 는 호출마다 바뀌며, imageUrl 은 쿠팡이 null(호스트 0)이라 키가 될 수 없다.
 *     ③ 표시 필드만 쓰므로 새 필드·외부 호출이 필요 없다(불변식 1).
 *   한계(fail-safe): 다음 피드 생성에서 코드가 바뀌면 픽이 어느 행과도 맞지 않아 빈자리(검색 링크)가 된다 — 다른 상품으로 바뀌지 않는다.
 *   공급자 구분은 키가 아니라 productRef.provider == 행 provider 로 한다(코드 이름공간이 공급자별).
 *   호스트는 보지 않는다(제휴 호스트 리터럴을 이 파일에 두지 않는다 — C10-AFF-HOST). 호스트 검사는 로더 몫.
 *   https ∧ userinfo·포트·쿼리·조각 없음 ∧ 경로 정확히 두 마디(/a|e|s/code) ∧ code 형식일 때만 키, 아니면 null.
 *
 *   키 이름공간(서로소 — 같은 공급자 안에서 다른 링크가 같은 productId 로 섞이지 않는다):
 *     코드 ≤ FEED_PICK_SHORT_CODE_MAX(64)자 — 기존 규칙 그대로(저장 픽 호환):
 *       /a/<영숫자만>   → 코드 그대로        (쿠팡 키. 영숫자뿐이라 `-`·`_` 0 → 아래 접두 키와 겹칠 수 없다)
 *       /e/_<코드>      → `_<코드>`           (선행 `_`)
 *       /s/<코드>       → `s-<코드>`
 *       /a/<`_`·`-` 포함> → `a-<코드>`        (12/11 신설 — 알리 /a/ 짧은 코드가 `_X`·`s-X` 키를 흉내 내지 못하게. 쿠팡 코드는 영숫자뿐이라 해당 없음)
 *     코드 65~FEED_PICK_LONG_CODE_MAX 자(실제 알리 API /a/ 코드 약 1060자) — `h-` + sha256(`<첫 마디>/<코드>`) 앞 32자 16진(총 34자).
 *       첫 마디를 해시 입력에 넣어 /a/X·/s/X·/e/X 가 같은 키가 되지 않는다. `h-` 로 시작하는 짧은 키는 위 규칙상 없다
 *       (영숫자 키엔 `-` 없음, 나머지는 `_`·`s-`·`a-` 로 시작). 128비트 절단 — 충돌 확률은 실무상 0(설령 나더라도 같은 공급자 행끼리이고 그 행도 노출 판정을 통과한 것뿐).
 */
const FEED_PICK_SHORT_CODE_MAX = 64;
/** 코드 마디 상한 = 알리 코드 상한 1200(providers.ts FEED_ALI_CODE_MAX) + /e/ 의 선행 `_` 1자. 호스트·형식의 정확 검사는 로더 몫. */
const FEED_PICK_LONG_CODE_MAX = 1201;
const FEED_PICK_HASH_HEX = 32;
export function feedRowPickKey(url: unknown): string | null {
  if (typeof url !== 'string') return null;
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  if (u.protocol !== 'https:' || u.username !== '' || u.password !== '' || u.port !== '' || u.search !== '' || u.hash !== '') return null;
  if (!url.startsWith(`https://${u.hostname}/`)) return null;
  const segs = u.pathname.split('/');
  if (segs.length !== 3) return null;
  const [, kind, code] = segs;
  if (kind !== 'a' && kind !== 'e' && kind !== 's') return null;
  if (!/^[A-Za-z0-9_-]+$/.test(code) || code.length > FEED_PICK_LONG_CODE_MAX) return null;
  if (kind === 'e' && !code.startsWith('_')) return null; // /e/ 는 선행 `_` 형식만(로더 FEED_LINK_RE 와 같음)
  let key: string;
  if (code.length > FEED_PICK_SHORT_CODE_MAX) key = `h-${sha256Hex(`${kind}/${code}`).slice(0, FEED_PICK_HASH_HEX)}`;
  else if (kind === 's') key = `s-${code}`;
  else if (kind === 'a' && !/^[A-Za-z0-9]+$/.test(code)) key = `a-${code}`;
  else key = code;
  return SET_PICK_FEED_PRODUCT_ID_RE.test(key) ? key : null;
}

// ── 표시 모델 ─────────────────────────────────────────────────
/** 판매처(묶음 키). 피드 공급자와 운영자 offers 판매처를 같은 이름으로 묶는다. */
export type SetShop = OfferShop;

export interface SetPriceView {
  /** 단가(원, 정수). 수량 곱은 setTotals 가 한다. */
  amountKrw: number;
  /** 가격 확인일 YYYY-MM-DD — 운영자가 offers.priceCheckedAt 에 입력한 날. */
  checkedOn: string;
  /** 확인일이 신선도 기준(OFFER_PRICE_FRESH_DAYS)을 넘음(또는 미래·기준일 불명) → 「가격 확인 필요」, 금액 미표시·합계 제외. */
  stale: boolean;
}

export interface SetLinkView {
  shop: SetShop;
  url: string;
  /** 피드 행 링크 = 제휴(rel sponsored + 고지), 운영자 offers 링크 = 일반. */
  affiliate: boolean;
}

export interface SetProductView {
  source: 'CURATED' | 'FEED';
  /** CURATED 상품 id(L7 링크·이미지 자산은 프리렌더가 이 id 로 찾는다). FEED 는 null. */
  productId: string | null;
  /** FEED 공급자(알리 행은 고지 문안 K4 전이라 마크업이 빌드 오류 — 엔진은 조용히 빼지 않는다). CURATED 는 null. */
  provider: FeedProvider | null;
  title: string;
  /** 배지: CURATED ○ 기준 충족(MEETS_MIN) · FEED 표기 규격 통과(LISTED_PASS) · 최소 규격 규칙 0 품목의 FEED △ 규격 확인 필요(CHECK_NEEDED, Kenny 12/30). */
  /** LISTED_UNKNOWN = 「규격 미확인」 피드 행(불변식 3 개정 12/15) — 통과가 아니며 verdict null·specValues {}. */
  /** TOO_SMALL = 최소 크기 미달 피드 행 「이 동물엔 작아요」 — 가성비 세트에만(Kenny 12/30). */
  badge: 'MEETS_MIN' | 'LISTED_PASS' | 'LISTED_UNKNOWN' | 'CHECK_NEEDED' | 'TOO_SMALL';
  /** 권장 단계 판정(최소 규격은 둘 다 통과한 것만 들어온다). */
  verdict: 'OK' | 'BELOW_RECOMMENDED' | null;
  specValues: Record<string, SpecValue>;
  /** FEED 허용 호스트 이미지(로더가 거른 값, 핫링크만) 또는 null. CURATED 는 null(자산은 프리렌더가 imageLicense 로 고른다). */
  imageUrl: string | null;
  link: SetLinkView | null;
  price: SetPriceView | null;
  /** 데모 픽스처 행(WS_DEMO_FIXTURE, 비운영) — 「예시」 칩, 가격·링크 0, 합계·구매 목록 제외. */
  fixture: boolean;
}

export interface SetItemView {
  supplyItemId: string;
  itemName: string;
  glyph: string;
  /** 고른 상품(노출 판정 통과) 또는 null = 빈자리. */
  picked: SetProductView | null;
  /** picked 있을 때만 의미(빈자리 1). */
  qty: number;
  /** 운영자 「넣은 이유」(set-picks.reason). 빈자리면 null. */
  reason: string | null;
  /** 다른 후보(CURATED 규격→검수→선호 순 → FEED 피드 순, 자동 채움 자리는 FEED 먼저), 고른 것 제외, ≤ SET_CANDIDATES_MAX. */
  candidates: SetProductView[];
  /** 후보 전체 수(상한 전). */
  candidateTotal: number;
  /** candidateTotal 중 FEED 후보 수(setPicksAt 강등 계산용). */
  candidateFeedCount: number;
}

export interface SetShopGroup {
  shop: SetShop;
  /** 세트 품목 순서 그대로. */
  itemIds: string[];
  /** 소계(신선한 가격 있는 품목만, 단가×수량). 그런 품목 0 이면 null(0원 표기 금지). */
  subtotalKrw: number | null;
  /** 이 묶음에서 가격 확인 필요 품목 수. */
  unknownCount: number;
}

export interface SetTotals {
  /** 상품 담긴 품목 수(픽스처 포함 — 화면 「m/n」). */
  filled: number;
  /** 세트 품목 수. */
  total: number;
  /** Σ(단가×수량) — 보유·빈자리·가격 없음·가격 확인 필요(stale)·픽스처 제외. 더할 것이 없으면 null(합계 0원 금지). */
  sumKrw: number | null;
  /** 가격 없음 또는 확인 필요로 합계에 못 든 품목 수(보유·빈자리·픽스처 제외). */
  unknownCount: number;
  /** 「가격 확인된 N/M개 합계」의 N — 합계에 든 품목 수. */
  pricedCount: number;
  /** 같은 문구의 M — 보유·빈자리·픽스처를 뺀, 상품이 담긴 품목 수(= pricedCount + unknownCount). */
  pricedOf: number;
  /** 합계에 들어간 가격 중 가장 이른 확인일(YYYY-MM-DD) 또는 null. */
  checkedOn: string | null;
  hasFixture: boolean;
  /** 보유 제외 뒤 남은 제휴 링크가 있으면 true(제휴 고지 한 줄). */
  hasAffiliate: boolean;
  /** 판매처 묶음 — 세트 품목 순서에서 판매처가 처음 나온 순(가격 정렬 0). 보유·빈자리·픽스처·링크 없음 제외. */
  shops: SetShopGroup[];
  /** 「다음 상품 열기」 순서 = 판매처 묶음 순서 → 묶음 안 세트 순서. 길이 = N. */
  openOrder: string[];
  /** 고른 상품은 있으나 판매처 링크가 없는 품목(픽스처 포함, 보유 제외). */
  unlinkedItemIds: string[];
  /** 빈자리 품목(보유 제외). */
  emptyItemIds: string[];
}

export interface ResolvedSetView {
  bundleId: string;
  tier: BundleTier;
  animalTypeId: string;
  items: SetItemView[];
  /** 보유 0 기준 합계(프리렌더 HTML). 클라는 setTotals(view, 보유)로 다시 낸다. */
  totals: SetTotals;
  /** 피드 신선도 기준 시각(ms, feedFreshAt) — setPicksAt 런타임 강등 입력. 피드 행을 쓰지 않았으면 null. */
  feedFreshMs: number | null;
}

export interface SetFeedInput {
  rows: readonly FeedRowIn[];
  generatedAt: string | null;
  /** 데모 픽스처 피드(prerender demoFixtureGate on)면 true — 실제 피드와 함께 켜지지 않는다. */
  fixture: boolean;
}

export interface ResolveSetPicksInput {
  bundle: SetupBundleRec;
  animalTypeId: string;
  /** set-picks.json 전체(이 세트 행만 쓴다). validate SP00~SP07 통과 전제지만 여기서도 형식을 다시 본다(fail-closed). */
  picks: readonly SetPickRec[];
  products: readonly CuratedProductRec[];
  /** 피드 꺼짐 = null(FEED 픽은 빈자리). */
  feed: SetFeedInput | null;
  /** 검수 기준일 YYYY-MM-DD. */
  asOf: string;
  /** 빌드 시각(ms). 엔진은 시계를 읽지 않는다. */
  buildAtMs: number;
  /** 콘텐츠 린트 금지어 판정(seed/lint.ts 주입 — selectFeedRows 와 같은 계약). */
  isTitleBanned: (title: string) => boolean;
  /**
   * 설정 승인(offer.enabled ∧ disclosure 승인 ∧ firstOn)이 확인된 게이트 판매처 집합(예: TEMU) — 로더(shops/offer-shops.ts)가 계산해 넘긴다.
   *   엔진은 파일을 읽지 않는다. 없음·빈 배열 = 게이트 몰 offer 는 전부 숨김(fail-closed, 기존 3몰은 영향 0).
   */
  enabledOfferShops?: readonly string[];
  /** 품목 → 같은 동물의 가성비 세트가 보여 주는 피드 상품 키(shownFeedKeys). 균형 세트가 그 행을 뒤로 미룬다. */
  shownElsewhere?: ReadonlyMap<string, ReadonlySet<string>>;
}

/** 운영자 입력 순서 그대로 첫 유효 offer(가격은 보지 않고 고르지도 않는다 — 불변식 3). 형식은 validate O01 과 같은 판정으로 다시 본다. 승인 전 게이트 몰 offer 는 건너뛴다. */
const firstOffer = (offers: readonly CuratedOffer[] | undefined, enabled?: readonly string[]): CuratedOffer | null => {
  if (!Array.isArray(offers)) return null;
  for (const o of offers) {
    if (o && offerUrlProblem(o.shop, o.url) === null && offerShown(o, enabled)) return o;
  }
  return null;
};

const linkOf = (o: CuratedOffer | null): SetLinkView | null => (o ? { shop: o.shop, url: o.url, affiliate: isAliAffiliateOffer(o.shop, o.url) } : null);

/**
 * 링크와 같은 offer 의 가격. 가격·확인일이 둘 다 형식에 맞을 때만(validate O01 과 같은 판정, fail-closed) — 아니면 null(가격 칸 없음).
 *   stale = 기준일 − 확인일 이 0 미만(미래)이거나 OFFER_PRICE_FRESH_DAYS 초과, 또는 기준일이 달력 날짜가 아님.
 */
function offerPrice(o: CuratedOffer | null, asOf: string | null): SetPriceView | null {
  if (!o) return null;
  const amount = o.priceKrw;
  const day = isoDayNumber(o.priceCheckedAt);
  if (typeof amount !== 'number' || !Number.isInteger(amount) || amount < 1 || amount > OFFER_PRICE_MAX_KRW || day === null) return null;
  const now = asOf === null ? null : isoDayNumber(asOf);
  const age = now === null ? null : now - day;
  const stale = age === null || age < 0 || age > OFFER_PRICE_FRESH_DAYS;
  return { amountKrw: amount, checkedOn: o.priceCheckedAt as string, stale };
}

/**
 * S7: 공용 상품 리스트(/{slug}/list/{item})가 세트와 같은 행 모델을 쓰도록 CURATED 표시 모델만 연다.
 *   노출 판정은 하지 않는다 — 호출부는 orderExposableProducts 를 통과한 상품(프리렌더 RequirementModel.products)만 넘긴다.
 */
export function curatedProductView(p: CuratedProductRec, verdict: 'OK' | 'BELOW_RECOMMENDED', asOf: string | null = null, enabledOfferShops?: readonly string[]): SetProductView {
  return curatedView(p, verdict, asOf, enabledOfferShops);
}

function curatedView(p: CuratedProductRec, verdict: 'OK' | 'BELOW_RECOMMENDED', asOf: string | null, enabledOfferShops?: readonly string[]): SetProductView {
  const offer = firstOffer(p.offers, enabledOfferShops);
  return {
    source: 'CURATED',
    productId: p.id,
    provider: null,
    title: p.title,
    badge: 'MEETS_MIN',
    verdict,
    specValues: { ...p.specValues },
    imageUrl: null,
    link: linkOf(offer),
    price: offerPrice(offer, asOf),
    fixture: false,
  };
}

function feedView(r: SelectedFeedRow, fixture: boolean): SetProductView | null {
  if (r.verdict === null || r.specValues === null) return null; // LISTED_PASS 행만
  return {
    source: 'FEED',
    productId: null,
    provider: r.provider,
    title: r.title,
    badge: 'LISTED_PASS',
    verdict: r.verdict,
    specValues: { ...r.specValues },
    imageUrl: fixture ? null : r.imageUrl,
    link: fixture ? null : { shop: r.provider, url: r.url, affiliate: true },
    price: null, // K9: 몰 피드 행은 가격 칸 자체를 그리지 않는다(가격은 운영자 입력 offers 만)
    fixture,
  };
}

/** 판정이 없는 피드 행: 「규격 미확인」(selectFeedUnknown) · 「△ 규격 확인 필요」(규칙 0 품목) · 「이 동물엔 작아요」(가성비). 판정·규격 값 0. */
function unreadView(r: SelectedFeedRow | FeedCatalogRow, fixture: boolean, badge: 'LISTED_UNKNOWN' | 'CHECK_NEEDED' | 'TOO_SMALL'): SetProductView {
  return {
    source: 'FEED',
    productId: null,
    provider: r.provider,
    title: r.title,
    badge,
    verdict: null,
    specValues: {},
    imageUrl: fixture ? null : r.imageUrl,
    link: fixture ? null : { shop: r.provider, url: r.url, affiliate: true },
    price: null,
    fixture,
  };
}

interface FeedOption {
  row: SelectedFeedRow | FeedCatalogRow;
  view: SetProductView;
}

/** 같은 상품으로 볼 키 = 링크와 사진 주소. */
const feedKeys = (row: { url: string | null; imageUrl: string | null }): string[] => [row.url, row.imageUrl].filter((x): x is string => x !== null);

/** 이 세트 화면에 실제로 보이는 피드 상품 키(품목별, 대표 + 후보). 빈자리는 후보도 그리지 않으므로 없음. */
export function shownFeedKeys(view: ResolvedSetView): Map<string, ReadonlySet<string>> {
  return new Map(
    view.items.map((it) => {
      const shown = it.picked ? [it.picked, ...it.candidates].filter((p) => p.source === 'FEED') : [];
      return [it.supplyItemId, new Set(shown.flatMap((p) => feedKeys({ url: p.link?.url ?? null, imageUrl: p.imageUrl })))];
    }),
  );
}

/** 가격 낮은 순, 가격 없는 행은 맨 뒤, 같으면 rank. 가격은 원본 피드 값(72h 뒤 빌드에서도 같은 결과). */
function byPrice(list: readonly FeedOption[], priceOf: ReadonlyMap<string, number>): FeedOption[] {
  const p = (x: FeedOption): number => priceOf.get(x.row.url) ?? Number.MAX_SAFE_INTEGER;
  return [...list].sort((a, b) => p(a) - p(b) || a.row.rank - b.row.rank);
}

/** 균형: 가성비가 보여 준 행을 빼고(남는 게 없으면 그대로), 중간값 0.5~1.5배 안의 첫 행 → 없으면 중간값에 가장 가까운 행을 맨 앞으로. */
function balancedOrder(pool: readonly FeedOption[], priceOf: ReadonlyMap<string, number>, avoid: ReadonlySet<string>): FeedOption[] {
  const left = pool.filter((x) => !feedKeys(x.row).some((k) => avoid.has(k)));
  const rest = left.length > 0 ? left : [...pool];
  const prices = pool.flatMap((x) => priceOf.get(x.row.url) ?? []).sort((a, b) => a - b);
  if (prices.length === 0) return rest;
  const mid = (prices[(prices.length - 1) >> 1]! + prices[prices.length >> 1]!) / 2;
  const gap = (x: FeedOption): number => Math.abs((priceOf.get(x.row.url) ?? Infinity) - mid);
  const rep = rest.find((x) => gap(x) <= mid * 0.5) ?? rest.reduce((best, x) => (gap(x) < gap(best) ? x : best));
  return [rep, ...rest.filter((x) => x !== rep)];
}

const validPick = (p: SetPickRec): boolean =>
  p !== null &&
  typeof p === 'object' &&
  typeof p.supplyItemId === 'string' &&
  Number.isInteger(p.qty) &&
  p.qty >= 1 &&
  p.qty <= SET_PICK_QTY_MAX &&
  typeof p.reason === 'string' &&
  p.reason.trim() !== '' &&
  typeof p.pickedBy === 'string' &&
  p.pickedBy.trim() !== '' &&
  !isAiDraftMarker(p.pickedBy) && // 불변식 7: AI 초안이 고른 상품은 싣지 않는다(validate SP05 와 이중)
  p.productRef !== null &&
  typeof p.productRef === 'object';

/**
 * 세트 상세·구매 목록 모델. null = 세트 비노출(isBundleExposable 거짓 — 미서명·강등·다른 프로필) ∨ USED_MIX(D2).
 *   품목 순서 = bundle.itemIds(재정렬 0). 자리마다:
 *     CURATED 픽 → 같은 품목 ∧ orderExposableProducts 통과(ACTIVE·meetsMinSpec·VERIFIED 유효·체인 엄격·checkAnimalMinSpec 재계산)일 때만.
 *     FEED 픽 → 피드 있음 ∧ selectFeedRows 블록 LISTED_PASS(규칙 ≥1, FOOD·HEALTH·GENERAL_INFO 체인 null) ∧ 같은 공급자·feedRowPickKey 행.
 *     그 밖(픽 없음·중복 픽·형식 밖·AI_DRAFT·판정 탈락) → 링크 있는 CURATED 가 없으면 피드 첫 행(통과 → 미확인 → 규칙 0 품목 △)으로 자동 채움, 없으면 빈자리.
 *     피드 행 순서(Kenny 12/30): 가성비 = 가격 낮은 순(크기 미달 포함), 균형 = 가성비와 겹치지 않는 중간 가격대 대표.
 *   입력은 바꾸지 않는다.
 */
export function resolveSetPicks(cat: EngineCatalog, input: ResolveSetPicksInput): ResolvedSetView | null {
  const { bundle, animalTypeId, asOf } = input;
  if (!SET_TIERS.includes(bundle.tier)) return null;
  if (!isBundleExposable(cat, animalTypeId, bundle, asOf)) return null;

  const feed = input.feed;
  const feedRows = feed ? feed.rows : [];
  const freshAt = feed ? feedFreshAt(feed.generatedAt, feedRows) : null;
  let usedFeed = false;

  const mine = input.picks.filter((p) => p && p.bundleId === bundle.id);
  const items: SetItemView[] = bundle.itemIds.map((itemId) => {
    const r = resolveRequirement(cat, animalTypeId, itemId);
    const itemName = r ? r.item.name : itemId;
    const glyph = r ? r.item.glyph : '';

    const ordered = orderExposableProducts(
      cat,
      animalTypeId,
      input.products.filter((p) => p && p.supplyItemId === itemId && p.status === 'ACTIVE'),
      asOf,
    );
    const feedOpts = { asOf, buildAtMs: input.buildAtMs, generatedAt: feed ? feed.generatedAt : null, isTitleBanned: input.isTitleBanned };
    const sel = feed ? selectFeedRows(cat, animalTypeId, itemId, feedRows, feedOpts) : null;

    const slot = mine.filter((p) => p.supplyItemId === itemId);
    const pick = slot.length === 1 && validPick(slot[0]) ? slot[0] : null; // 자리당 1개 — 중복은 모호하니 픽으로 보지 않는다(fail-closed)
    const ref = pick?.productRef;
    const curated = ordered.map((x) => curatedView(x.product, x.verdict, asOf, input.enabledOfferShops));
    const pickedCurated = ref?.kind === 'CURATED' ? (curated.find((x) => x.productId === ref.id) ?? null) : null;

    // 이 자리에 쓸 수 있는 피드 행(한 등급만, 섞지 않는다): 표기 규격 통과 → 없으면 「규격 미확인」 → 규칙 0 품목은 「△ 규격 확인 필요」.
    //   미달로 확실한 행·FOOD·HEALTH·GENERAL_INFO 는 selectFeedRows/selectFeedUnknown 이 이미 뺀다. 고른 운영자 상품이 있으면 통과 행만 후보가 된다.
    const isFixture = feed?.fixture === true;
    let feedList: FeedOption[] = [];
    if (feed && sel !== null) {
      if (sel.badge === 'LISTED_PASS') {
        feedList = sel.rows.flatMap((row) => {
          const view = feedView(row, isFixture);
          return view ? [{ row, view }] : [];
        });
        if (sel.rows.length === 0 && !pickedCurated) {
          const unknown = selectFeedUnknown(cat, animalTypeId, itemId, feedRows, feedOpts);
          feedList = (unknown?.rows ?? []).map((row) => ({ row, view: unreadView(row, isFixture, 'LISTED_UNKNOWN') }));
        }
      } else if (!pickedCurated) {
        feedList = sel.rows.map((row) => ({ row, view: unreadView(row, isFixture, 'CHECK_NEEDED') }));
      }
    }
    // 픽은 규격 규칙이 있는 품목만 받는다(validate SP04 와 같은 규칙).
    const chosen =
      ref?.kind === 'FEED' && sel?.badge === 'LISTED_PASS'
        ? feedList.find((x) => x.row.provider === ref.provider && feedRowPickKey(x.row.url) === ref.productId)
        : undefined;
    if (feed && sel !== null) {
      const priceOf = new Map(feedRows.flatMap((x) => (x && x.animalTypeId === animalTypeId && x.supplyItemId === itemId && x.price ? [[x.url, x.price.amount] as const] : [])));
      if (bundle.tier === 'BALANCED') feedList = balancedOrder(feedList, priceOf, input.shownElsewhere?.get(itemId) ?? new Set());
      else {
        if (!pickedCurated) {
          const passed = new Map(feedList.filter((x) => x.view.badge === 'LISTED_PASS').map((x) => [x.row.url, x.view]));
          const noRules = sel.badge === 'CHECK_NEEDED';
          feedList = selectFeedBudget(cat, animalTypeId, itemId, feedRows, feedOpts).map((row) => ({
            row,
            view: passed.get(row.url) ?? unreadView(row, isFixture, row.tooSmall ? 'TOO_SMALL' : noRules ? 'CHECK_NEEDED' : 'LISTED_UNKNOWN'),
          }));
        }
        feedList = byPrice(feedList, priceOf);
      }
    }
    // 자동 채움(Kenny 12/30 D1·D2): 살아 있는 픽이 없고, 판매처 링크가 있는 운영자 상품도 없을 때만 피드 첫 행을 대표로 올린다.
    const auto = !pickedCurated && !chosen && curated.every((x) => x.link === null) ? feedList[0] : undefined;
    const feedRep = chosen ?? auto;
    const picked = pickedCurated ?? feedRep?.view ?? null;
    const fromPick = pickedCurated !== null || chosen !== undefined;

    const curCands = curated.filter((x) => x !== pickedCurated);
    const feedCands = feedList.filter((x) => x.row.url !== feedRep?.row.url).map((x) => x.view);
    // 자동으로 채운 자리는 링크 없는 운영자 상품보다 살 수 있는 피드 후보가 먼저다(대표 1 + 후보 SET_CANDIDATES_MAX).
    const cands = auto ? [...feedCands, ...curCands] : [...curCands, ...feedCands];
    if (picked?.source === 'FEED' || feedCands.length > 0) usedFeed = true;

    return {
      supplyItemId: itemId,
      itemName,
      glyph,
      picked,
      // 자동으로 채운 행에는 픽의 수량·이유를 옮기지 않는다(다른 상품을 고른 픽이다).
      qty: pick && fromPick ? pick.qty : 1,
      reason: pick && fromPick ? pick.reason : null,
      candidates: cands.slice(0, SET_CANDIDATES_MAX),
      candidateTotal: cands.length,
      candidateFeedCount: feedCands.length,
    };
  });

  const view: ResolvedSetView = {
    bundleId: bundle.id,
    tier: bundle.tier,
    animalTypeId,
    items,
    totals: setTotals(items, []),
    feedFreshMs: usedFeed && freshAt !== null ? parseFeedInstant(freshAt) : null,
  };
  return view;
}

/**
 * 합계·판매처 묶음·열기 순서(05 §3.4·3.5). owned = 사용자가 「이미 있어요」로 체크한 supplyItemId(클라 setupStore — 저장은 클라 몫).
 *   프리렌더는 owned [] 로 부르고, 클라는 같은 함수로 다시 낸다(계산 한 곳).
 */
export function setTotals(items: readonly SetItemView[], owned: Iterable<string>): SetTotals {
  const own = new Set(owned);
  let filled = 0;
  let sum = 0;
  let priced = 0;
  let unknown = 0;
  let checkedOn: string | null = null;
  let hasFixture = false;
  let hasAffiliate = false;
  const groups = new Map<SetShop, SetShopGroup>();
  const unlinked: string[] = [];
  const empty: string[] = [];

  for (const it of items) {
    const p = it.picked;
    if (p) filled += 1;
    if (p?.fixture) hasFixture = true;
    if (own.has(it.supplyItemId)) continue;
    if (!p) {
      empty.push(it.supplyItemId);
      continue;
    }
    if (p.fixture) {
      unlinked.push(it.supplyItemId);
      continue;
    }
    const fresh = p.price !== null && !p.price.stale;
    if (p.price && fresh) {
      sum += p.price.amountKrw * it.qty;
      priced += 1;
      if (checkedOn === null || p.price.checkedOn < checkedOn) checkedOn = p.price.checkedOn;
    } else unknown += 1;
    if (!p.link) {
      unlinked.push(it.supplyItemId);
      continue;
    }
    if (p.link.affiliate) hasAffiliate = true;
    const g = groups.get(p.link.shop) ?? { shop: p.link.shop, itemIds: [], subtotalKrw: null, unknownCount: 0 };
    g.itemIds.push(it.supplyItemId);
    if (p.price && fresh) g.subtotalKrw = (g.subtotalKrw ?? 0) + p.price.amountKrw * it.qty;
    else g.unknownCount += 1;
    groups.set(p.link.shop, g);
  }
  const shops = [...groups.values()];
  return {
    filled,
    total: items.length,
    sumKrw: priced > 0 ? sum : null,
    unknownCount: unknown,
    pricedCount: priced,
    pricedOf: priced + unknown,
    checkedOn,
    hasFixture,
    hasAffiliate,
    shops,
    openOrder: shops.flatMap((g) => g.itemIds),
    unlinkedItemIds: unlinked,
    emptyItemIds: empty,
  };
}

/**
 * 런타임 강등(feedDataAt 와 같은 기준 — FEED_PRICE_HOURS·FEED_BLOCK_HOURS·FEED_CLOCK_SKEW_MS). 올리지 않는다.
 *   feedFreshMs 기준 ≤168h 그대로(K9: 피드 행은 가격이 없어 72h 단계 강등은 없다) · 그 뒤·미래 → 피드 상품(픽·후보) 제거(픽은 빈자리).
 *   바뀔 것 없으면 같은 객체. totals 는 owned [] 기준으로 다시 낸다.
 */
export function setPicksAt(view: ResolvedSetView, nowMs: number): ResolvedSetView {
  if (view.feedFreshMs === null) return view;
  const age = nowMs - view.feedFreshMs;
  const drop = !(age >= -FEED_CLOCK_SKEW_MS && age <= FEED_BLOCK_HOURS * HOUR_MS);
  if (!drop) return view;
  const fix = (p: SetProductView): SetProductView | null => (p.source !== 'FEED' ? p : null);
  const items = view.items.map((it): SetItemView => {
    const picked = it.picked ? fix(it.picked) : null;
    const cands = it.candidates.map(fix).filter((p): p is SetProductView => p !== null);
    return {
      ...it,
      picked,
      qty: picked ? it.qty : 1,
      reason: picked ? it.reason : null,
      // 고른 상품이 남는 자리(CURATED 픽)는 CURATED 후보가 앞이라 제거 뒤 상한 안에 들 CURATED 가 없다. 자동 채움 자리는 빈자리가 되어 후보를 그리지 않는다.
      candidates: cands,
      candidateTotal: drop ? it.candidateTotal - it.candidateFeedCount : it.candidateTotal,
      candidateFeedCount: drop ? 0 : it.candidateFeedCount,
    };
  });
  return { ...view, items, totals: setTotals(items, []), feedFreshMs: drop ? null : view.feedFreshMs };
}
