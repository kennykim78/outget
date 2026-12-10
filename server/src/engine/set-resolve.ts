// S6(01 architect plan D4·D5, 05 design spec §3.3~3.5) — 세트 상세·판매처별 구매 목록 표시 모델. 순수·결정론(시계·난수·I/O·네트워크 0).
//   입력: 서명된 SetupBundle + set-picks.json 행 + CuratedProduct(offers 포함) + 이미 검사된 피드 파일 행(외부 호출 0 — 불변식 1).
//   노출·규격 판정은 새로 만들지 않는다 — CURATED 는 orderExposableProducts(=isProductExposable, checkAnimalMinSpec 재계산),
//   FEED 는 selectFeedRows(규칙 ≥1 → LISTED_PASS 블록만, MIN 판정 OK 행만) 를 그대로 부른다(불변식 3·7, 엔진 의미 변경 0).
//   못 넘으면 그 자리는 빈자리(검색 링크) — 규격 미달·미검수 상품으로 채우지 않는다(불변식 3).
//   결제·장바구니·주문 0(불변식 4): 판매처 링크와 표시용 합계만 내고, 결제는 각 판매처에서 한다.
//   offers[].priceKrw·priceCheckedAt 은 스키마에만 있고 이 모델에 싣지 않는다(S6 지시 — 보류). CURATED 행 가격은 늘 null(「가격 확인 필요」).
//   providers.ts·search-links.ts 를 import 하지 않는다(C10-AFF-IMPORT — 제휴 레지스트리와 분리). 제휴 호스트 리터럴 0(C10-AFF-HOST).
import { isBundleExposable, orderExposableProducts, selectFeedRows, type SelectedFeedRow } from './exposure.js';
import {
  FEED_BLOCK_HOURS,
  FEED_CLOCK_SKEW_MS,
  FEED_PRICE_HOURS,
  feedFreshAt,
  parseFeedInstant,
  seoulDate,
  type FeedProvider,
  type FeedRowIn,
} from './feed-types.js';
import { resolveRequirement } from './resolve.js';
import { SET_PICK_FEED_PRODUCT_ID_RE, SET_PICK_QTY_MAX, offerUrlProblem, type CuratedOffer, type OfferShop, type SetPickRec } from './set-picks.js';
import { isAiDraftMarker } from './tips.js';
import type { BundleTier } from './domain.js';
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
 *   https ∧ userinfo·포트·쿼리·조각 없음 ∧ 경로 정확히 두 마디(/x/code) ∧ code 가 SET_PICK_FEED_PRODUCT_ID_RE 형식일 때만 키, 아니면 null.
 */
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
  if (segs.length !== 3 || segs[1] === '') return null;
  const key = segs[2];
  return SET_PICK_FEED_PRODUCT_ID_RE.test(key) ? key : null;
}

// ── 표시 모델 ─────────────────────────────────────────────────
/** 판매처(묶음 키). 피드 공급자와 운영자 offers 판매처를 같은 이름으로 묶는다. */
export type SetShop = OfferShop;

export interface SetPriceView {
  /** 단가(원, 정수). 수량 곱은 setTotals 가 한다. */
  amountKrw: number;
  /** 가격 확인일 YYYY-MM-DD(Asia/Seoul) — 피드 행 fetchedAt 날짜. */
  checkedOn: string;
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
  /** 배지: CURATED ○ 기준 충족(MEETS_MIN) · FEED 표기 규격 통과(LISTED_PASS). 둘 다 동시 0, △ 0. */
  badge: 'MEETS_MIN' | 'LISTED_PASS';
  /** 권장 단계 판정(최소 규격은 둘 다 통과한 것만 들어온다). */
  verdict: 'OK' | 'BELOW_RECOMMENDED';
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
  /** 다른 후보(CURATED 규격→검수→선호 순 → FEED 피드 순), 고른 것 제외, ≤ SET_CANDIDATES_MAX. */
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
  /** 소계(가격 있는 품목만, 단가×수량). 가격 있는 품목 0 이면 null(0원 표기 금지). */
  subtotalKrw: number | null;
  /** 이 묶음에서 가격 확인 필요 품목 수. */
  unknownCount: number;
}

export interface SetTotals {
  /** 상품 담긴 품목 수(픽스처 포함 — 화면 「m/n」). */
  filled: number;
  /** 세트 품목 수. */
  total: number;
  /** Σ(단가×수량) — 보유·빈자리·가격 미확인·픽스처 제외. 더할 것이 없으면 null(합계 0원 금지). */
  sumKrw: number | null;
  /** 가격 확인 필요 품목 수(보유·빈자리·픽스처 제외). */
  unknownCount: number;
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
}

const firstOfferLink = (offers: readonly CuratedOffer[] | undefined): SetLinkView | null => {
  if (!Array.isArray(offers)) return null;
  for (const o of offers) {
    // 운영자 입력 순서 그대로 첫 유효 링크(가격은 보지 않는다 — 불변식 3, 보류). 형식은 validate O01 과 같은 판정으로 다시 본다.
    if (o && offerUrlProblem(o.shop, o.url) === null) return { shop: o.shop, url: o.url, affiliate: false };
  }
  return null;
};

const ymdOf = (ms: number): string => {
  const d = seoulDate(ms);
  return `${String(d.year).padStart(4, '0')}-${String(d.month).padStart(2, '0')}-${String(d.day).padStart(2, '0')}`;
};

/**
 * S7: 공용 상품 리스트(/{slug}/list/{item})가 세트와 같은 행 모델을 쓰도록 CURATED 표시 모델만 연다.
 *   노출 판정은 하지 않는다 — 호출부는 orderExposableProducts 를 통과한 상품(프리렌더 RequirementModel.products)만 넘긴다.
 */
export function curatedProductView(p: CuratedProductRec, verdict: 'OK' | 'BELOW_RECOMMENDED'): SetProductView {
  return curatedView(p, verdict);
}

function curatedView(p: CuratedProductRec, verdict: 'OK' | 'BELOW_RECOMMENDED'): SetProductView {
  return {
    source: 'CURATED',
    productId: p.id,
    provider: null,
    title: p.title,
    badge: 'MEETS_MIN',
    verdict,
    specValues: { ...p.specValues },
    imageUrl: null,
    link: firstOfferLink(p.offers),
    price: null, // offers.priceKrw 는 표시 모델에 싣지 않는다(S6 — 보류)
    fixture: false,
  };
}

function feedView(r: SelectedFeedRow, fixture: boolean): SetProductView | null {
  if (r.verdict === null || r.specValues === null) return null; // LISTED_PASS 행만(CHECK_NEEDED △ 는 세트에 0)
  const f = parseFeedInstant(r.fetchedAt);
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
    price: !fixture && r.price && f !== null ? { amountKrw: r.price.amount, checkedOn: ymdOf(f) } : null,
    fixture,
  };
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
 *     그 밖(픽 없음·중복 픽·형식 밖·AI_DRAFT·판정 탈락) → 빈자리.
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
    const sel = feed
      ? selectFeedRows(cat, animalTypeId, itemId, feedRows, {
          asOf,
          buildAtMs: input.buildAtMs,
          generatedAt: feed.generatedAt,
          isTitleBanned: input.isTitleBanned,
        })
      : null;
    const feedOk = sel !== null && sel.badge === 'LISTED_PASS' ? sel.rows : [];

    const slot = mine.filter((p) => p.supplyItemId === itemId);
    let picked: SetProductView | null = null;
    let pickedCurated: string | null = null;
    let pickedFeed: { provider: FeedProvider; key: string } | null = null;
    const pick = slot.length === 1 && validPick(slot[0]) ? slot[0] : null; // 자리당 1개 — 중복은 모호하니 빈자리(fail-closed)
    if (pick) {
      const ref = pick.productRef;
      if (ref.kind === 'CURATED' && typeof ref.id === 'string') {
        const hit = ordered.find((x) => x.product.id === ref.id);
        if (hit) {
          picked = curatedView(hit.product, hit.verdict);
          pickedCurated = hit.product.id;
        }
      } else if (ref.kind === 'FEED' && typeof ref.productId === 'string') {
        const row = feedOk.find((x) => x.provider === ref.provider && feedRowPickKey(x.url) === ref.productId);
        const v = row ? feedView(row, feed?.fixture === true) : null;
        if (v) {
          picked = v;
          pickedFeed = { provider: ref.provider, key: ref.productId };
        }
      }
    }

    const curCands = ordered.filter((x) => x.product.id !== pickedCurated).map((x) => curatedView(x.product, x.verdict));
    const feedCands = feedOk
      .filter((x) => !(pickedFeed && x.provider === pickedFeed.provider && feedRowPickKey(x.url) === pickedFeed.key))
      .map((x) => feedView(x, feed?.fixture === true))
      .filter((v): v is SetProductView => v !== null);
    const cands = [...curCands, ...feedCands];
    if (picked?.source === 'FEED' || feedCands.length > 0) usedFeed = true;

    return {
      supplyItemId: itemId,
      itemName,
      glyph,
      picked,
      qty: picked && pick ? pick.qty : 1,
      reason: picked && pick ? pick.reason : null,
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
    if (p.price) {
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
    if (p.price) g.subtotalKrw = (g.subtotalKrw ?? 0) + p.price.amountKrw * it.qty;
    else g.unknownCount += 1;
    groups.set(p.link.shop, g);
  }
  const shops = [...groups.values()];
  return {
    filled,
    total: items.length,
    sumKrw: priced > 0 ? sum : null,
    unknownCount: unknown,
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
 *   feedFreshMs 기준 ≤72h 그대로 · ≤168h 피드 가격 null · 그 뒤·미래 → 피드 상품(픽·후보) 제거(픽은 빈자리).
 *   바뀔 것 없으면 같은 객체. totals 는 owned [] 기준으로 다시 낸다.
 */
export function setPicksAt(view: ResolvedSetView, nowMs: number): ResolvedSetView {
  if (view.feedFreshMs === null) return view;
  const age = nowMs - view.feedFreshMs;
  const drop = !(age >= -FEED_CLOCK_SKEW_MS && age <= FEED_BLOCK_HOURS * HOUR_MS);
  const noPrice = !drop && age > FEED_PRICE_HOURS * HOUR_MS;
  if (!drop && !noPrice) return view;
  const fix = (p: SetProductView): SetProductView | null => {
    if (p.source !== 'FEED') return p;
    if (drop) return null;
    return p.price ? { ...p, price: null } : p;
  };
  const items = view.items.map((it): SetItemView => {
    const picked = it.picked ? fix(it.picked) : null;
    const cands = it.candidates.map(fix).filter((p): p is SetProductView => p !== null);
    return {
      ...it,
      picked,
      qty: picked ? it.qty : 1,
      reason: picked ? it.reason : null,
      // 후보는 CURATED 가 앞이라, 피드 후보가 하나라도 보였다면 CURATED 후보는 모두 보이는 중 — 제거 뒤 상한 안에 들 CURATED 는 없다.
      candidates: cands,
      candidateTotal: drop ? it.candidateTotal - it.candidateFeedCount : it.candidateTotal,
      candidateFeedCount: drop ? 0 : it.candidateFeedCount,
    };
  });
  return { ...view, items, totals: setTotals(items, []), feedFreshMs: drop ? null : view.feedFreshMs };
}
