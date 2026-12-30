// 공개 투영 타입(계획 §6-3) — 프리렌더 ws-data·공개 카탈로그와 클라이언트 하이드레이션이 공유하는 계약.
//   노출 행만 담는다. 검수자 이름(verifiedBy)·운영 메모(상품 note·병원 verification.note)는 어디에도 싣지 않는다
//   (SetupBundle.note 는 운영 메모가 아니라 공개 설명 문구라 bundles[].note 로 싣는다).
//   출처 접근일(source[].accessedAt): ws-data(PublicRequirement.source = {url,title})에는 없고, 공개 카탈로그(PublicCatalog —
//   createCatalog 입력 형태, project.ts publicMeta 키 허용목록 url·title·accessedAt)에는 있다(보안 79 L-5).
//   타입·상수만 있는 순수 모듈(값 계산은 server/src/prerender/project.ts).
import type { SetShop } from './set-resolve.js';
import type {
  AnimalGroup,
  BundleTier,
  ContentKind,
  ImageLicense,
  LinkedAction,
  OrderHint,
  Priority,
  ReviewerType,
  ReviewStatus,
  Situation,
  SupplyCategory,
} from './domain.js';
import type { SearchLink } from './search-links.js';
import type { CatalogInput } from './catalog.js';
import type { RuleSet, SpecSchema, SpecValue } from './types.js';

export const ROUTE_KINDS = [
  'HOME',
  'FAMILY',
  'TYPE',
  'SETUP',
  // 301(Kenny 2026-11-22): /{slug}/tips — 저렴 대체 팁(REFERENCE). 노출 팁 ≥ 1 일 때만. 클라이언트는 정적 본문(StaticMain).
  'TIPS',
  'SUPPLIES',
  'SUPPLY_ITEM',
  'SUPPLY_ITEM_TYPE',
  'VET',
  'VET_REGION',
  'CREDITS',
  // #50: /compare — 검수 완료 동물의 기준 나란히 보기(2종 이상일 때만). 클라이언트는 정적 본문(StaticMain).
  'COMPARE',
  // 계획 86 P8: /privacy — 개인정보 처리방침(항상, 색인·sitemap 포함). 클라이언트는 정적 본문(StaticMain).
  'PRIVACY',
  // R5 C-R5-6(D11): /save — 홈 셸 + L8(이메일 저장) 정적 본문, noindex·sitemap 제외·robots Disallow.
  'SAVE',
  // K1(51 레인 A): /pick — 홈 셸 + L1(친구 선택) 정적 본문, noindex·sitemap 제외, canonical /.
  'PICK',
  // S7(01 plan · 05 spec §4.2~4.4): /{slug}/setup/{bundleId} 상세 · …/buy 판매처별 목록 · /{slug}/list/{item} 공용 상품 리스트 · /search.
  //   클라이언트는 정적 본문(StaticMain) — 세트 동작(보유 체크·다음 상품 열기)은 마크업 훅만(S9).
  'SET_DETAIL',
  'SET_BUY',
  'ITEM_LIST',
  'SEARCH',
  'NOT_FOUND',
] as const;
export type RouteKind = (typeof ROUTE_KINDS)[number];

/** ws-data `data` 의 키(정확히 이 6개 — compliance C3-OUT-ID). */
export const WS_DATA_KEYS = ['types', 'requirements', 'products', 'bundles', 'vets', 'testimonials'] as const;

export interface PublicReview {
  verifiedAt: string;
  reviewerType: ReviewerType;
}

export interface PublicAnimalType {
  id: string;
  slug: string;
  group: AnimalGroup;
  displayName: string;
  aliases: string[];
  oneLiner: string | null;
  mascot: string | null;
  careProfileId: string;
  /**
   * 검수 기록(VERIFIED 타입만). 356 M11: 타입 자기 메타가 GENERAL_INFO(일반 참고 정보, 코드 고정 6종)면 키 자체가 없다 —
   *   검수가 아니므로 검수일·검수자 유형을 싣지 않는다(reviewerType AI_DRAFT 문자열이 ws-data 에 나가지 않게).
   */
  review?: PublicReview;
  /**
   * 356 M11: 이 타입 페이지에 GENERAL_INFO 체인(타입·케어프로필·노출 요구사항의 type·profile·requirement·item 메타)이
   *   하나라도 있으면 true — 종 페이지 고지(「일반 참고 정보」) 대상. 전부 VERIFIED 면 키 자체가 없다(기존 ws-data 바이트 불변).
   */
  generalInfo?: true;
  /**
   * R6 G3b — 홈(HOME·PICK·SAVE) ws-data 에서만: 이 타입의 "규격 확인 가능한 첫 항목" SupplyItem id
   *   (노출 요구사항 중 item.specSchema.fields.length > 0, 엔진 순서 orderHint → priority → 시드 순 첫 항목, 불변식 7).
   *   후기 행동 SPEC_CHECK → /{slug}/check/{id}. 해당 항목이 없거나 홈이 아닌 페이지면 키 자체가 없다.
   */
  specCheckItemId?: string;
  /**
   * 286 U3b — 홈(HOME·PICK·SAVE) ws-data 에서만: 이 타입에 /{slug}/setup(구성안) 페이지가 있으면 true
   *   (routes.ts 와 같은 조건 = 노출 구성안 1개 이상). 시작 카드 「구성안」 대상·노출 판정. 없거나 홈이 아닌 페이지면 키 자체가 없다.
   */
  setupAvailable?: true;
  /**
   * 286 U3c·U3d — 홈(HOME·PICK·SAVE) ws-data 에서만, 대표 타입(노출 타입 시드 순 첫 번째, D11 ①)에만: 홈 A 설명 섹션 데이터
   *   (engine home-a.ts homeAExplainOf — 노출 요구사항의 시드 값 그대로). 숫자·이름이 하나도 없거나 홈이 아닌 페이지면 키 자체가 없다.
   */
  homeExplain?: HomeAExplain;
  /** 홈(HOME·PICK·SAVE) 전용: 전체 공개 병원 중 이 타입을 진료하는 곳이 있음. vets 목록 상한과 독립적으로 집계한다. */
  homeVetListed?: true;
  /**
   * 359(감사 356r M2, D-2): 이 종의 종 자리 사진(engine resolvePhoto → publicPhotoOf). 사용 가능(usable ∧ asset) 자리만 키,
   *   하나도 없으면 키 자체가 없다(SLOT 동안 ws-data 바이트 불변). 사진 고르기는 엔진 한 곳 — 클라이언트는 재판정하지 않는다.
   */
  photos?: PublicTypePhotos;
  /**
   * 359 D-3 — 홈(HOME·PICK·SAVE) ws-data 에서만, 대표 타입에만, 그 타입이 장면 행 허용 종(engine SCENE_PHOTO_TYPE_IDS)일 때만:
   *   홈 A 시작 카드·설명 장면 사진. 사용 가능 장면이 없거나 홈이 아닌 페이지면 키 자체가 없다.
   */
  homeScenes?: PublicHomeScenes;
  /** 타입 홈 제목. 원문이 비어 있거나 공백뿐이면 키를 싣지 않는다. */
  seoTitle?: string;
}

/**
 * 359 공개 사진(ws-data) — 자리 하나의 고른 결과. id 키 이름은 photoId(C3-OUT-ID 의 타입 id 검사와 섞이지 않게).
 *   speciesCheck(사람 이름)·promptPath·source·author 는 싣지 않는다. aiGenerated 는 생성 이미지일 때만 키(화면 표기 없음, Kenny 12/11).
 */
export interface PublicPhoto {
  photoId: string;
  asset: string;
  aiGenerated?: true;
}

/** 종 자리 3개(habitat·now-lead·spec) — 있을 때만 키. */
export interface PublicTypePhotos {
  habitat?: PublicPhoto;
  nowLead?: PublicPhoto;
  spec?: PublicPhoto;
}

/** 홈 A 장면 자리(engine HOME_A_SCENE_PHOTOS 키와 같다) — 있을 때만 키. */
export interface PublicHomeScenes {
  startChecklist?: PublicPhoto;
  startSpecCheck?: PublicPhoto;
  startSetup?: PublicPhoto;
  explainNeed?: PublicPhoto;
  explainFigures?: PublicPhoto;
}

/** 홈 A 설명 섹션 데이터(286 U3c·U3d) — 값은 노출 요구사항의 시드 값 그대로(minSpecFigure·item.name). */
export interface HomeAExplain {
  /** 「숫자로 알려 드려요」 행 — values·unit·base = 엔진 minSpecFigure 결과. */
  figures: Array<{ requirementId: string; itemId: string; itemName: string; values: number[]; unit: string; base: string | null }>;
  /** 「필요해요」 열(REQUIRED 앞 N) — notNow 와 함께 둘 다 있거나 둘 다 []. */
  need: Array<{ requirementId: string; name: string }>;
  /** 「지금은 필요 없어요」 열(NOT_NOW 시드 레코드 앞 N). */
  notNow: Array<{ requirementId: string; name: string }>;
}

export interface PublicRequirement {
  /** SupplyRequirement id(R5 계약 확장) — 클라이언트 L4/L5 가 data-ws-id="supplyRequirements#…" 를 달 때 쓴다. 노출 요구사항만. */
  requirementId: string;
  animalTypeId: string;
  supplyItemId: string;
  priority: Priority;
  orderHint: OrderHint;
  notNowReason: string | null;
  minSpec: RuleSet;
  recommendedSpec: RuleSet;
  why: string;
  /**
   * D9 ②: 이유 한 줄(resolveRequirement 최종값). 값이 있을 때만 키 — 없으면 키 자체가 없다(null 을 싣지 않는다).
   *   화면은 engine reasonLine(whyShort ?? firstSentence(why)). 와이어(ws-wire) 는 이 키를 그대로 통과(버전 불변).
   */
  whyShort?: string;
  caution: string | null;
  avoid: string | null;
  searchKeyword: string;
  searchLinks: SearchLink[];
  /** glyph: SupplyItem.glyph(이미지 대체 타일·용품 목록, 스펙22 §4-2 G5). */
  item: { id: string; name: string; category: SupplyCategory; glyph: string; specSchema: SpecSchema; alternativeIds: string[] };
  source: Array<{ url: string; title: string }>;
  /**
   * 체인(type·profile·requirement·item) verifiedAt 최솟값. 356 M11: 체인에 GENERAL_INFO 가 있으면 '' —
   *   검수하지 않은 칸이 섞인 행에 검수일(「마지막 검수」)을 붙이지 않는다(화면은 yearMonth('') = null → 표기 0).
   */
  lastVerifiedAt: string;
  /** 356 M11: 체인 메타 중 GENERAL_INFO 가 하나라도 있으면 true(lastVerifiedAt 뒤). 없으면 키 자체가 없다. */
  generalInfo?: true;
  /** 359 D-2: 품목 자리 사진(engine resolvePhoto use=item → publicPhotoOf). 사용 가능할 때만 키(맨 뒤). */
  photo?: PublicPhoto;
}

export interface PublicProduct {
  id: string;
  supplyItemId: string;
  title: string;
  imageAsset: string | null;
  imageLicense: ImageLicense;
  specValues: Record<string, SpecValue>;
  verdict: 'OK' | 'BELOW_RECOMMENDED';
  reasonCodes: Array<'SPEC_MET' | 'PROFILE_MATCH'>;
  specVerifiedAt: string | null;
  /** 상품 상세(L7) 판매처 — 운영자 offers 중 지금 보일 링크가 있을 때만(site.ts attachProductOffers). 없으면 키 자체가 없다. */
  offer?: PublicOffer;
}

/** 키 이름 price·amount·currency 는 쓰지 않는다(compliance C2-PRICE — 피드 밖 가격 키). */
export interface PublicOffer {
  shop: SetShop;
  url: string;
  affiliate: boolean;
  priceKrw: number | null;
  checkedOn: string | null;
  stale: boolean;
  /** 알리 제휴 고지 문안(affiliate 일 때만). */
  note?: string;
}

export interface PublicBundle {
  id: string;
  tier: BundleTier;
  name: string;
  purpose: string;
  itemIds: string[];
  estimatedRangeText: string | null;
  note: string | null;
  /** 세트 카드 사진 자리: itemIds 중 첫 사진 있는 품목의 PublicItem.photo(resolvePhoto use=item) 재사용. 없으면 키 없음(맨 뒤). */
  photo?: PublicPhoto;
  /** 이 구성안의 세트에 담긴 상품이 1개 이상이면 true(홈 카드가 「채우는 중」 줄을 뺀다). 0 이면 키 없음. */
  hasItems?: true;
}

export interface PublicVet {
  id: string;
  name: string;
  address: string;
  phone: string;
  region: string;
  treats: string[];
  night: boolean | null;
  emergency: boolean | null;
  lat: number | null;
  lng: number | null;
  verifiedAt: string | null;
}

export interface PublicTestimonial {
  id: string;
  quote: string;
  animalTypeId: string;
  situation: Situation;
  linkedAction: LinkedAction;
  reviewerImage: string | null;
}

export type WsLayer =
  | null
  | { kind: 'L4' | 'L5'; typeId: string; itemId: string }
  | { kind: 'L7'; typeId: string; productId: string };

export interface WsRoute {
  kind: RouteKind;
  path: string;
  typeId?: string;
  family?: string;
  itemId?: string;
  region?: string;
}

export interface WsPageData {
  v: 1;
  route: WsRoute;
  layer: WsLayer;
  /** "/data/catalog.v1.<sha8>.json" */
  catalogUrl: string;
  data: {
    types: PublicAnimalType[];
    requirements: PublicRequirement[];
    products: PublicProduct[];
    bundles: PublicBundle[];
    vets: PublicVet[];
    testimonials: PublicTestimonial[];
    /**
     * 362 N9 — 피드 HTML 변형(index.feed.html·index.feed-noprice.html)에만 있는 7번째 키. 기본 파일(피드 없음)에는 키 자체가 없다(바이트 동일).
     *   클라 검증: engine/feed-wire.ts isWsFeedData(실패면 페이지 데이터 전체 null — fail-closed).
     */
    feed?: WsFeedData;
  };
}

/** ws-data `data` 의 선택 키(WS_DATA_KEYS 6개 밖, 피드 변형에만). */
export const WS_DATA_FEED_KEY = 'feed';

/**
 * 362 N9 ws-data data.feed(C1 ③ 「홈 레일 최소 필드만」). 라우트당 증가 ≤ FEED_WS_DATA_MAX_BYTES(1.5KB) — 넘으면 레일 카드를 뒤에서부터 덜어 낸다(결정론).
 *   items·all 은 자르지 않는다(둘만으로 넘으면 빌드 실패) — 잘린 목록은 「목록 없음」이라는 거짓 정보가 된다.
 *   items: 이 페이지에서 피드 JSON 이 있는 품목 id(요구사항 순서). 레이어 L4 는 여기 있는 품목만 feedJsonPath(slug, item, stage) 를 읽는다(그 밖 fetch 0).
 *   all: 「전체 상품」 파일({item}.all(.noprice).json)이 있는 품목 id(요구사항 순서). items 가 비어도 있을 수 있다(추천 0 종). 화면 배선 전 — 읽는 곳 없음.
 *   rail: 홈 B 「기준에 맞는 준비물」 레일 뒤에 붙는 피드 카드(D-2 LISTED_PASS ∧ 비 GENERAL_INFO, 품목당 1장). GENERAL_INFO 종 = [].
 *   stage 'noprice' 면 priceCheckedOn·rail[].price 키 자체가 없다.
 *   freshMs: 신선도 기준 시각(epoch ms, feedFreshAt — manifest.generatedAt 과 같은 시각). 클라가 자기 시계로 단계를 다시 잰다(377 S1, feedDataAt).
 */
export interface WsFeedData {
  v: 1;
  stage: 'full' | 'noprice';
  freshMs: number;
  priceCheckedOn?: string;
  items: string[];
  all: string[];
  rail: PublicFeedRailCard[];
  /** 알리 행이 있는 품목 id(items·all 안) — 푸터 알리 고지 판정. 없으면 키 자체가 없다(쿠팡뿐이면 바이트 불변). */
  ali?: string[];
  /** ali 중 쿠팡 행이 하나도 없는 품목 — 이 품목 화면에는 쿠팡 고지를 두지 않는다. */
  aliOnly?: string[];
  /**
   * 홈 A(HOME·SAVE·PICK) 변형만 — 상품 구역의 동물 탭. 이때 items·all·rail 은 빈 배열이고 ali·aliOnly 는 없다.
   *   types: 최소 규격 미달이 아닌 「전체 상품」 행이 1개 이상인 타입만(노출 순서). all = 그 타입의 품목 id(요구사항 순서).
   *   names: 위 품목 전부의 이름(품목 칩) — 정확히 그 집합만.
   */
  home?: { types: { typeId: string; all: string[] }[]; names: Record<string, string> };
}

/**
 * 공개 카탈로그 행 메타의 런타임 형태(356 단계 10, 총괄 결정): 검수자 이름 없음(verifiedBy null).
 *   - GENERAL_INFO 행: reviewerType 키 없음 + generalInfo: true(검수 기록이 아니다 — `"reviewerType":"AI_DRAFT"` 미노출).
 *   - 그 밖 행: reviewerType 있음, generalInfo 키 없음.
 *   compliance C3-OUT-REVIEWMETA 가 산출물 카탈로그에서 이 형태를 검사한다(scripts/lib/rules-output.mjs checkCatalogMeta).
 *   PublicCatalog 의 정적 타입은 CatalogInput 호환(클라 createCatalog 입력)이라 reviewerType 이 필수로 보이지만,
 *   카탈로그 소비처(규격 판정)는 reviewerType 을 읽지 않는다 — 노출 재판정에 쓰면 안 된다.
 */
export type PublicCatalogMeta = {
  verifiedBy: null;
  verifiedAt: string | null;
  contentKind: ContentKind;
  source: Array<{ url: string; title: string; accessedAt: string }>;
} & ({ reviewStatus: 'GENERAL_INFO'; generalInfo: true } | { reviewStatus: ReviewStatus; reviewerType: ReviewerType });

/** 공개 카탈로그 = createCatalog 입력 형태(노출 행만) + 결속값. 클라이언트 specCheck 입력. 행 메타 런타임 형태는 PublicCatalogMeta. */
export interface PublicCatalog extends CatalogInput {
  v: 1;
  seedDigest: string;
}

/**
 * 362 N6(C1): 정적 피드 JSON /{slug}/feed/{item}.json(full)·{item}.noprice.json — ws-data 밖, 같은 오리진 빌드 산출물(외부 호출 0).
 *   값은 엔진 selectFeedRows 결과만(노출 결정 한 곳). 수집 메타(rank·keyword·fetchedAt)는 싣지 않는다.
 *   noprice 변형: priceCheckedOn·rows[].price 키 자체가 없다(72h 초과, N7). nofeed(168h 초과)는 파일 0.
 */
export interface PublicFeedRow {
  provider: 'COUPANG' | 'ALIEXPRESS';
  title: string;
  url: string;
  imageUrl: string | null;
  price?: { amount: number; currency: 'KRW' } | null;
  verdict: 'OK' | 'BELOW_RECOMMENDED' | null;
  specValues: Record<string, SpecValue> | null;
}

export interface PublicFeedBlock {
  v: 1;
  typeId: string;
  supplyItemId: string;
  badge: 'LISTED_PASS' | 'CHECK_NEEDED';
  /** 398(불변식 7): 서버는 항상 false 만 싣는다(GENERAL_INFO 체인은 블록 0). 클라는 false 가 아니면 블록 거부. */
  generalInfo: boolean;
  /** 380 S3: 보이는 행이 모두 인기순 확인 sort(FEED_POPULAR_SORTS)에서 온 블록만 true. 그 밖엔 키 없음. */
  popular?: true;
  /** 가격 확인일(Asia/Seoul YYYY-MM-DD, generatedAt 기준). noprice 변형엔 키 없음. */
  priceCheckedOn?: string;
  rows: PublicFeedRow[];
}

/**
 * 「전체 상품」 목록(불변식 3·7 개정 12/14): 정적 JSON /{slug}/feed/{item}.all.json(full)·{item}.all.noprice.json.
 *   값은 엔진 selectFeedCatalog 결과만 — 추천 영역(PublicFeedBlock·홈 레일)과 섞지 않는다. 행 순서 = MET > PARTIAL > UNKNOWN > BELOW(상한 없음).
 *   fit 은 표기 값 분류이지 판정 배지가 아니다. 수집 메타(rank·keyword·fetchedAt)·제외 집계(dropped)는 싣지 않는다.
 *   noprice 변형: priceCheckedOn·rows[].price 키 자체가 없다.
 */
export interface PublicFeedCatalogRow {
  provider: 'COUPANG' | 'ALIEXPRESS';
  title: string;
  url: string;
  imageUrl: string | null;
  price?: { amount: number; currency: 'KRW' } | null;
  fit: 'MET' | 'PARTIAL' | 'UNKNOWN' | 'BELOW';
  /** 크기 하한 조건에서의 미달일 때만 참(fit === 'BELOW' 안에서). */
  tooSmall: boolean;
}

export interface PublicFeedCatalog {
  v: 1;
  typeId: string;
  supplyItemId: string;
  /** 398(불변식 7): 항상 false(GENERAL_INFO 체인은 파일 0). */
  generalInfo: boolean;
  priceCheckedOn?: string;
  rows: PublicFeedCatalogRow[];
}

/**
 * 362 N6 홈 B 레일 최소 카드(D-2: LISTED_PASS ∧ 비 GENERAL_INFO, 품목당 1장 = 정렬 첫 행). N9 프리렌더·N10 클라가 그린다.
 *   verdict·specValues 는 규격 한 줄(engine specLine)과 클라 방어 검사용 — LISTED_PASS 카드라 null 이 없다.
 */
export interface PublicFeedRailCard {
  supplyItemId: string;
  provider: 'COUPANG' | 'ALIEXPRESS';
  title: string;
  url: string;
  imageUrl: string | null;
  price?: { amount: number; currency: 'KRW' } | null;
  /** null = 「규격 미확인」 카드(불변식 3 개정 12/15 — 통과 행이 없는 품목). 이때 specValues 는 {}. */
  verdict: 'OK' | 'BELOW_RECOMMENDED' | null;
  specValues: Record<string, SpecValue>;
}

/**
 * 362 N7 feed-manifest.json — 만료 시각(+09:00)과 변형별 파일 목록(N11 spa 가 시각으로 고른다, 빌드 시각은 싣지 않는다).
 *   pages(N9): 피드 마크업이 든 HTML 변형 파일(dist 상대). 기본 파일은 피드 없음 — spa 가 단계별로 변형을 고르고, 변형 직접 요청은 막는다.
 */
export interface FeedManifest {
  v: 1;
  generatedAt: string;
  priceUntil: string;
  blockUntil: string;
  variants: { full: string[]; noprice: string[] };
  pages: { full: string[]; noprice: string[] };
}
