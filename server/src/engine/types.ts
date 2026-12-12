// 엔진·시드 계약 타입 (R2 계획 §C.1 — 이름 binding).
//   순수 타입 모듈: Prisma·Node 의존 없음. 클라이언트·프리렌더·시드 검증이 공용으로 import 한다.
//   *Rec 인터페이스 = server/seed/*.json 실제 형태(A-4 라벨 편집 후). 형태 변환은 로더(map.ts)에서만.
import type {
  Verdict,
  SpecOp,
  ReviewStatus,
  ReviewerType,
  ContentKind,
  Priority,
  OrderHint,
  AnimalGroup,
  AnimalTypeStatus,
  SupplyCategory,
  Lifecycle,
  BundleTier,
  ImageLicense,
  ProductStatus,
  TestimonialStatus,
  Situation,
  LinkedAction,
} from './domain.js';
import type { CuratedOffer } from './set-picks.js';

// ── 규격(부록 A) ──────────────────────────────────────────────
export type SpecValue = number | boolean | string;
export type SpecValues = Readonly<Record<string, SpecValue | undefined>>;

/**
 * ruleScoped(기니피그 S3·S5, 계획 107): true 면 해석된 요구사항의 minSpec·recommendedSpec 규칙(key 또는 when key)이
 *   이 필드를 참조할 때만 L5 폼에 보인다(visibleSpecFields — client·prerender 공용). 판정 엔진은 이 표지를 보지 않는다.
 */
export type SpecField =
  | { key: string; label: string; type: 'number'; min: number; max: number; optional?: boolean; ruleScoped?: boolean }
  | { key: string; label: string; type: 'boolean'; optional?: boolean; ruleScoped?: boolean }
  | {
      key: string;
      label: string;
      type: 'enum';
      options: string[];
      optional?: boolean;
      ruleScoped?: boolean;
      optionLabels?: Record<string, string>;
    };

export interface SpecSchema {
  fields: SpecField[];
}

export interface RuleCond {
  key: string;
  op: SpecOp;
  value: SpecValue | SpecValue[];
}

export interface SpecRule extends RuleCond {
  reason: string;
  /** A-17: 모든 조건이 참일 때만 규칙 적용(AND). 거짓 → 규칙 n/a, 키 누락 → CHECK. */
  when?: RuleCond[];
}

export interface RuleSet {
  rules: SpecRule[];
}

export type CompatOnFail = 'BELOW_MIN' | 'CHECK';
export type CompatVerdict = 'OK' | 'CHECK' | 'BELOW_MIN' | 'NONE';

export interface UserContext {
  /** supplyItemId → 사용자가 이미 가진 용품의 규격 값. */
  ownedItems: Readonly<Record<string, SpecValues>>;
}

export interface Reason {
  stage: 'PRODUCT' | 'COMPAT';
  kind: 'MIN' | 'RECOMMENDED' | 'INPUT' | 'RULE' | 'NO_CRITERIA';
  verdict: Verdict;
  key?: string;
  /** `${compatRuleId}#${index}` */
  ruleId?: string;
  expected?: SpecValue | SpecValue[];
  actual?: SpecValue;
  message: string;
}

export interface Alternative {
  supplyItemId: string;
  name: string;
}

export interface SpecCheckResult {
  /** worst(product, compat≠NONE) */
  verdict: Verdict;
  product: { verdict: Verdict; reasons: Reason[] };
  /**
   * usedRecommended(155 안 A, requirementCompat 전용): 판정된 항목 중 권장 규격으로 채운 가상 입력 키를 참조한 것이 있을 때만 true.
   *   그 밖(specCheck 실제 입력 경로 포함)에는 필드 자체를 생략한다.
   */
  compat: { verdict: CompatVerdict; reasons: Reason[]; checkedRuleIds: string[]; usedRecommended?: true };
  /** product ++ compat */
  reasons: Reason[];
  /** compatibleAlternativeIds, verdict !== 'OK' 일 때만 */
  alternatives: Alternative[];
}

// ── 콘텐츠 메타(부록 B) ───────────────────────────────────────
export interface SourceRef {
  url: string;
  title: string;
  accessedAt: string;
}

export interface ContentMeta {
  reviewStatus: ReviewStatus;
  reviewerType: ReviewerType;
  verifiedBy: string | null;
  verifiedAt: string | null;
  /**
   * 검수 방식(보안 79 H-1, Kenny 2026-10-25) — 시드 전용 메타. seed:validate 가 필수·VERIFIED 전용·서명 매니페스트 일치를 검사한다.
   *   엔진·DB·공개 산출물은 읽지 않는다(불변식 7 — 산출물 0, compliance C3-OUT-REVIEWMETA). 타입상 생략 가능(메모리 픽스처).
   */
  reviewBasis?: 'ROW_CHECKED' | 'AI_RESEARCH_BULK' | null;
  contentKind: ContentKind;
  source: SourceRef[];
  /**
   * 356 GENERAL_INFO 전용(engine/general-info.ts isGeneralInfoMeta): 초안 작성일 YYYY-MM-DD — 노출은 0~180일.
   *   GENERAL_INFO 가 아닌 행은 생략·null(validate V12).
   */
  draftedAt?: string | null;
  /** 356 GENERAL_INFO ∧ FOOD·HEALTH 필수: 위험 수치 교차 확인 기록(그 밖은 생략·null). */
  crossCheck?: CrossCheck | null;
}

/** 356: 교차 확인 기록 — 키 3개 정확히. */
export interface CrossCheck {
  tool: 'CODEX_DISCUSS';
  checkedAt: string;
  result: 'AGREE' | 'REVISED';
}

// ── careOverrides(A-11) ───────────────────────────────────────
export interface RequirementOverride {
  priority?: Priority;
  orderHint?: OrderHint;
  notNowReason?: string | null;
  why?: string;
  /**
   * D9 ②: 이유 한 줄 override(문자열만, null 불허 — validate-refs). why 만 덮고 whyShort 를 주지 않으면
   *   resolveRequirement 가 whyShort 를 null 로 둔다(옛 요약이 새 why 와 어긋나지 않게).
   */
  whyShort?: string;
  caution?: string | null;
  avoid?: string | null;
  searchKeyword?: string | null;
  minSpec?: RuleSet;
  recommendedSpec?: RuleSet;
}

export interface CareOverrides {
  /** supplyItemId → 기본 요구사항 위에 덮어쓸 값(기존 요구사항이 있는 항목만). */
  requirements?: Record<string, RequirementOverride>;
}

// ── 시드 레코드(server/seed/*.json) ───────────────────────────
export interface AnimalTypeRec extends ContentMeta {
  id: string;
  group: AnimalGroup;
  displayName: string;
  status: AnimalTypeStatus;
  aliases: string[];
  taxonId: string | null;
  careProfileId: string | null;
  careOverrides: CareOverrides;
  mascot?: string | null;
  oneLiner?: string | null;
  /** A-16: 라우트 세그먼트 /{slug}(1~2개, D3). 형태·예약어·충돌은 seed/validate-slug.ts SL00~SL05. */
  slug?: string | null;
  seoTitle?: string | null;
  seoDescription?: string | null;
}

/** A-8: 시드 키 유지(§5 키 매핑은 후속 마이그레이션). */
export interface TaxonLegalRec {
  animalProtectionAct6?: boolean | null;
  cites?: boolean | null;
  designatedWildlifeWhitelist?: boolean | null;
  note?: string | null;
  [key: string]: unknown;
}

export interface TaxonRec extends ContentMeta {
  id: string;
  scientificName: string;
  koreanName: string;
  legal: TaxonLegalRec;
  revisionOf: string | null;
}

export interface CareProfileRec extends ContentMeta {
  id: string;
  name: string;
  taxonIds: string[];
  facts: Record<string, unknown>;
  careNotes: string[];
}

export interface SupplyItemRec extends ContentMeta {
  id: string;
  name: string;
  category: SupplyCategory;
  glyph: string;
  lifecycle: Lifecycle;
  specSchema: SpecSchema;
  compatibleAlternativeIds: string[];
  description: string;
  /** 시드엔 아직 없음(§5 선택 필드). */
  replaceCycleDays?: number | null;
  inspectCycleDays?: number | null;
}

export interface SupplyRequirementRec extends ContentMeta {
  id: string;
  careProfileId: string;
  supplyItemId: string;
  priority: Priority;
  orderHint: OrderHint;
  why: string;
  /**
   * D9 ②: 이유 한 줄(6~30자·한 문장, validate W01·W02). 선택 키 — 미작성이면 키 자체가 없다(null 불허, 서명 해시 안정).
   *   SupplyRequirement 소유(동물별 이유) — SupplyItem 에는 두지 않는다(S08, 불변식 6). 표시 전용.
   */
  whyShort?: string;
  caution: string | null;
  avoid: string | null;
  minSpec: RuleSet;
  recommendedSpec: RuleSet;
  notNowReason: string | null;
  /** A-5: override 슬롯. `{animal}` → AnimalType.displayName. 비어 있으면 생성기. */
  searchKeyword: string | null;
}

export interface CompatRuleEntry {
  /** a=왼쪽 항목, b=오른쪽 항목 참조(expr.ts 화이트리스트 문법). */
  expr: string;
  onFail: CompatOnFail;
  message: string;
}

export interface CompatibilityRuleRec extends ContentMeta {
  id: string;
  a: string;
  b: string;
  careProfileId?: string | null;
  rules: CompatRuleEntry[];
}

export interface SetupBundleRec extends ContentMeta {
  id: string;
  careProfileId: string;
  tier: BundleTier;
  name: string;
  glyph: string;
  purpose: string;
  itemIds: string[];
  estimatedRangeText: string | null;
  note: string | null;
}

export interface CuratedProductRec extends ContentMeta {
  id: string;
  supplyItemId: string;
  careProfileIds: string[];
  title: string;
  imageAsset: string | null;
  specValues: Record<string, SpecValue>;
  /** 시드 초안 메모 — 로더가 버린다(A-3). */
  targetSpecLabel?: string | null;
  meetsMinSpec: boolean | null;
  specVerifiedBy: string | null;
  specVerifiedAt: string | null;
  status: ProductStatus | 'SLOT';
  imageLicense: ImageLicense;
  /** 01 plan D3: 운영자 직접 입력 판매처 링크(선택, 없으면 []). 형식·허용 호스트는 validate O01. */
  offers?: CuratedOffer[];
  /** 시드 초안 — 비어 있어야 함(S08). 로더가 버린다. */
  curationReasons?: string[];
  note?: string | null;
}

export interface TestimonialRec {
  id: string;
  quote: string;
  animalTypeId: string;
  situation: Situation;
  linkedAction: LinkedAction;
  verifiedUsage: boolean;
  /** A-18: 평문 라벨(BETA_YYYY_MM | IN_APP). */
  source: string;
  consentAt: string | null;
  status: TestimonialStatus | 'SLOT';
  reviewerImage: string | null;
  reviewerImageConsent: boolean;
}

export interface VetVerificationRec {
  status: 'VERIFIED' | 'REPORTED' | 'BLINDED' | 'SLOT';
  method: string;
  verifiedAt: string | null;
  note: string | null;
}

export interface VetClinicSeedRec {
  id: string;
  name: string;
  region: string;
  treats: string[];
  night: boolean | null;
  emergency: boolean | null;
  phone: string;
  address: string;
  lat: number | null;
  lng: number | null;
  verification: VetVerificationRec;
}

export interface PhotoRec {
  id: string;
  scene: string;
  slot: string;
  query: string;
  source: string | null;
  license: string | null;
  author: string | null;
  sourceUrl: string | null;
  /** R4 A2(S1 M-3): 라이선스 증서 URL — CC_BY·CC_BY_SA 필수(https://creativecommons.org/licenses/by|by-sa/N.N/). */
  licenseUrl?: string | null;
  downloadedAt: string | null;
  modified: boolean;
  status: string;
  /**
   * 354(Kenny 2026-11-23 「빈 이미지 칸 0」) — 배포 파일 경로 `/assets/(photos|items)/<kebab>[--<kebab>].webp`.
   *   AI_GENERATED 는 필수, 그 밖은 선택(있으면 같은 형식).
   */
  asset?: string | null;
  /** AI_GENERATED 필수 — 프롬프트 파일 `docs/assets/prompts/<kebab>[--<kebab>].md`(저장소 상대). */
  promptPath?: string | null;
  /** AI_GENERATED 필수 — 생성일 YYYY-MM-DD. */
  generatedAt?: string | null;
  /** AI_GENERATED 필수 — 종·용품 정확성 확인 서명(사람, AI_DRAFT·생성 도구 이름 불가 — 불변식 7). */
  speciesCheck?: PhotoSpeciesCheck | null;
  /** 종·품목 단위 사진(resolvePhoto). 없으면 장면 행(photo id 로 고른다). */
  scope?: PhotoScope | null;
}

export interface PhotoSpeciesCheck {
  checkedBy: string;
  checkedAt: string;
}

/**
 * 사진 범위(resolvePhoto 대체 순서의 키). use = 화면 자리 종류(engine/photo-resolve.ts PHOTO_USES).
 *   item 자리: (animalTypeId, supplyItemId) | (careProfileId, supplyItemId) | (supplyItemId).
 *   종 자리(habitat·now-lead·spec): (animalTypeId) | (careProfileId).
 */
export interface PhotoScope {
  use: string;
  animalTypeId?: string;
  careProfileId?: string;
  supplyItemId?: string;
}

export interface SeedBundle {
  animalTypes: AnimalTypeRec[];
  taxa: TaxonRec[];
  careProfiles: CareProfileRec[];
  supplyItems: SupplyItemRec[];
  supplyRequirements: SupplyRequirementRec[];
  compatibilityRules: CompatibilityRuleRec[];
  setupBundles: SetupBundleRec[];
  curatedProducts: CuratedProductRec[];
  testimonials: TestimonialRec[];
  vetClinics: VetClinicSeedRec[];
  photos: PhotoRec[];
  /** 저렴 대체 팁(REFERENCE — 외부 글 모음). 선택(구 픽스처 호환) — 없으면 0건. */
  budgetTips?: BudgetTipRec[];
}

// ── 저렴 대체 팁(budget-tips.json, Kenny 2026-11-22) ───────────
/** 외부 글 참조 — 외부 URL 은 이 필드에만(자유 텍스트 URL 금지 V-TIP-2). */
export interface TipReference {
  title: string;
  url: string;
  siteName: string;
  checkedAt: string;
}

/**
 * kind=REFERENCE: 외부 글을 모아 안내하는 행 — 사람 검수·VERIFIED 없이 노출되는 별도 경로(isBudgetTipExposable).
 *   ContentMeta 는 기록용(대개 DRAFT·AI_DRAFT) — 노출 판정에 쓰지 않는다. VERIFIED 규칙(V01 등)은 그대로 적용.
 */
export interface BudgetTipRec extends ContentMeta {
  id: string;
  kind: 'REFERENCE';
  careProfileId: string;
  supplyItemId: string;
  /** 프로필 안 일부 타입 한정(없으면 프로필의 모든 노출 타입). */
  animalTypeIds?: string[];
  /** 대체 물품 일반명(상호명 금지). */
  substitute: string;
  sourceHint: 'LIVING_GOODS_STORE' | 'ONLINE_GENERAL_MARKET' | 'HARDWARE_STORE' | 'AT_HOME';
  /** 운영자 요약 개요(302 r2): 필요한 물품 → 만드는 순서 → 치수와 개수(글쓴이 기준) → 주의점. */
  materials: string[];
  steps: string[];
  dimensions: string[];
  cautions: string[];
  hazards: Array<'TOXIC_MATERIAL' | 'INGESTION' | 'ENTRAPMENT' | 'ESCAPE' | 'VENTILATION' | 'HEAT' | 'TIP_OVER'>;
  /** 「꼭 확인할 것」 밴드 — 사용자가 직접 확인할 문장. */
  mustCheck: string[];
  specExample?: SpecValues | null;
  references: TipReference[];
  /** 총괄 ①(ORDERS 11/22 18:4x): 수의 검수 표시 — HEALTH·섭취 위험 팁은 유효할 때만 노출(TIP_VET_REVIEW_REQUIRED). 없으면 숨김. */
  vetReview?: TipVetReview | null;
  /** 총괄 ②: AI 요약 원문 대조 기록 — 없거나 형식이 틀리면 팁(요약) 비노출. */
  summaryCheck?: TipSummaryCheck | null;
}

/** 수의 검수 표시(검수자 유형·검수일·출처). reviewerType ∈ TIP_VET_REVIEWER_TYPES. */
export interface TipVetReview {
  reviewerType: 'VET_PUBLISHED_SOURCE' | 'OFFICIAL_SOURCE' | 'VET';
  reviewedAt: string;
  /** 출처 표기(문헌·기관명 — URL 아님, compliance C1-SEEDURL). */
  source: string;
}

/** 요약 원문 대조 기록 — sources 는 이 행 references[].url 전부(확인한 참조 주소), checkedBy 는 사람(AI_DRAFT 불가). */
export interface TipSummaryCheck {
  sources: string[];
  checkedAt: string;
  checkedBy: string;
}

// ── 엔진 카탈로그 ─────────────────────────────────────────────
export interface EngineCatalog {
  readonly animalTypes: ReadonlyMap<string, AnimalTypeRec>;
  /** Taxon 참조·법 정보 공개 판정용(isTaxonExposable). 타입 노출은 보지 않는다(Kenny 2026-10-24 K-4 되돌림). 입력에 없으면 빈 Map. */
  readonly taxa: ReadonlyMap<string, TaxonRec>;
  readonly careProfiles: ReadonlyMap<string, CareProfileRec>;
  readonly supplyItems: ReadonlyMap<string, SupplyItemRec>;
  /** careProfileId → (supplyItemId → requirement), 시드 순서 유지. */
  readonly requirementsByProfile: ReadonlyMap<string, ReadonlyMap<string, SupplyRequirementRec>>;
  readonly compatibilityRules: readonly CompatibilityRuleRec[];
  /** requirement id → 시드 내 위치(정렬 tie-break). */
  readonly requirementOrder: ReadonlyMap<string, number>;
}

export interface ResolvedRequirement {
  animalTypeId: string;
  careProfileId: string;
  supplyItemId: string;
  item: Pick<
    SupplyItemRec,
    | 'id'
    | 'name'
    | 'category'
    | 'glyph'
    | 'description'
    | 'lifecycle'
    | 'specSchema'
    | 'compatibleAlternativeIds'
    | 'replaceCycleDays'
    | 'inspectCycleDays'
  >;
  priority: Priority;
  orderHint: OrderHint;
  notNowReason: string | null;
  minSpec: RuleSet;
  recommendedSpec: RuleSet;
  why: string;
  /** D9 ②: 최종 이유 한 줄(없으면 null → 화면은 reasonLine 폴백 firstSentence(why)). */
  whyShort: string | null;
  caution: string | null;
  avoid: string | null;
  searchKeyword: string | null;
  contentKind: ContentKind;
  review: {
    requirement: ContentMeta;
    item: ContentMeta;
    careProfile: ContentMeta;
    animalType: ContentMeta;
  };
  provenance: Partial<Record<keyof RequirementOverride, 'REQUIREMENT' | 'OVERRIDE'>>;
}
