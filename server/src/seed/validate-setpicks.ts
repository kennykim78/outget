// 세트 고르기(set-picks.json, 01 plan D1) SP00~SP08 + 운영자 판매처 링크(CuratedProduct.offers, D3) O01. 순수(fs 없음 — read.ts 가 읽는다).
//   set-picks.json 은 콘텐츠 파일(SEED_KEYS)이 아니라 서명 매니페스트처럼 별도 입력이다 — 서명된 SetupBundle 행·review-signatures 해시를 건드리지 않는다.
//   불변식 3: CURATED 참조는 meetsMinSpec=true 상품만, FEED 참조는 FOOD·HEALTH 품목·최소 규격 규칙 0개 품목 금지(표기 규격 판정이 불가능).
//   불변식 6: 규칙 수는 resolveRequirement(엔진 한 곳)로 본다. 불변식 7: pickedBy=AI_DRAFT 표지 → ERROR.
//   노출(VERIFIED·유효기간·selectFeedRows) 판정은 여기서 하지 않는다 — S6 resolveSetPicks 가 exposure 경로로(못 넘으면 빈자리).
import {
  createCatalog,
  isAiDraftMarker,
  OFFER_KEYS,
  OFFER_PRICE_MAX_KRW,
  offerUrlProblem,
  resolveRequirement,
  SET_PICK_FEED_PRODUCT_ID_RE,
  SET_PICK_FEED_PROVIDERS,
  SET_PICK_QTY_MAX,
  SET_PICK_REASON_MAX,
  type SetPickRec,
} from '../engine/index.js';
import { asRec, asSeedBundle, daysBetween, ID_RE, isIsoDate, isNonEmptyStr, isSlotRow, type RawSeed, type Rec } from './common.js';
import type { Ctx } from './context.js';
import { lintText, numbersWithoutUnit } from './lint.js';
import { tipTextProblems } from './validate-tips.js';
import { reservedIdProblem } from './validate-structure.js';

export const SET_PICKS_FILE = 'set-picks.json';

/** 읽기 결과. missing = 파일 없음(고른 상품 0으로 본다 — 세트 자리는 검색 링크로 비움, fail-safe). */
export type SetPicksInput = { missing: true } | { missing: false; data: unknown };

const PICK_KEYS = ['id', 'bundleId', 'supplyItemId', 'productRef', 'qty', 'reason', 'pickedBy', 'pickedAt'] as const;
const FEED_EXCLUDED = ['FOOD', 'HEALTH'];

const exactKeys = (r: Rec, keys: readonly string[]): string[] => [
  ...Object.keys(r).filter((k) => !keys.includes(k)).map((k) => `알 수 없는 키 ${k}`),
  ...keys.filter((k) => !Object.prototype.hasOwnProperty.call(r, k)).map((k) => `필수 키 누락 ${k}`),
];

/** 검증을 통과한 입력 → 엔진 행(호출 전 validateSeed errors 0 이어야 한다). 없음·배열 아님 = []. */
export function setPicksOf(input: SetPicksInput | undefined): SetPickRec[] {
  if (!input || input.missing || !Array.isArray(input.data)) return [];
  return input.data as SetPickRec[];
}

/**
 * set-picks.json 검사. input 생략 = 건너뜀(메모리 픽스처 단위 시험 전용 — CLI 는 항상 넘긴다).
 *   sound = 구조·참조 오류 없음(엔진 resolveRequirement 를 돌려도 되는가).
 */
export function checkSetPicks(ctx: Ctx, raw: RawSeed, input: SetPicksInput | undefined, sound: boolean): void {
  if (!input || input.missing) return;
  const { out } = ctx;
  const F = null; // Collector 파일 키 — set-picks 는 SEED_KEYS 밖이라 메시지 path 앞에 파일명을 둔다.
  const at = (id: string, path: string): string => `${SET_PICKS_FILE}#${id}${path ? ` ${path}` : ''}`;
  const err = (rule: string, id: string, path: string, msg: string): void => out.error(rule, F, null, at(id, path), msg);
  const warn = (rule: string, id: string, path: string, msg: string): void => out.warn(rule, F, null, at(id, path), msg);

  if (!Array.isArray(input.data)) {
    out.error('SP00', F, null, SET_PICKS_FILE, '최상위가 JSON 배열이 아니다');
    return;
  }
  const cat = sound ? createCatalog(asSeedBundle(raw)) : null;
  const seenIds = new Set<string>();
  const seenSlots = new Set<string>();

  input.data.forEach((v, index) => {
    const r = asRec(v);
    if (!r) return err('SP00', `[${index}]`, '', '배열 원소가 객체가 아니다');
    const id = isNonEmptyStr(r.id) ? r.id : `[${index}]`;

    // SP00 형식
    for (const p of exactKeys(r, PICK_KEYS)) err('SP00', id, '', p);
    if (typeof r.id !== 'string' || !ID_RE.test(r.id)) err('SP00', id, 'id', 'id 는 kebab-case 문자열');
    else if (seenIds.has(r.id)) err('SP00', id, 'id', '중복 id');
    else seenIds.add(r.id);
    for (const k of ['id', 'bundleId', 'supplyItemId'] as const) {
      const why = reservedIdProblem(r[k]);
      if (why) err('SP00', id, k, why);
    }

    // SP01 세트 참조
    const bundle = typeof r.bundleId === 'string' ? ctx.byId.setupBundles.get(r.bundleId) : undefined;
    if (!bundle) err('SP01', id, 'bundleId', `SetupBundle ${String(r.bundleId)} 없음`);
    else if (bundle.tier === 'USED_MIX') warn('SP01', id, 'bundleId', 'USED_MIX 세트는 카드에서 제외(D2) — 고른 상품이 표시되지 않는다');

    // SP02 품목 ∈ bundle.itemIds
    const itemId = typeof r.supplyItemId === 'string' ? r.supplyItemId : null;
    const item = itemId ? ctx.byId.supplyItems.get(itemId) : undefined;
    if (!item) err('SP02', id, 'supplyItemId', `SupplyItem ${String(r.supplyItemId)} 없음`);
    if (bundle && itemId && !(Array.isArray(bundle.itemIds) && bundle.itemIds.includes(itemId))) {
      err('SP02', id, 'supplyItemId', `${itemId} 는 ${String(bundle.id)} 의 itemIds 밖 — 세트 구성 밖 품목은 고를 수 없다`);
    }
    if (bundle && itemId) {
      const slot = `${String(bundle.id)}|${itemId}`;
      if (seenSlots.has(slot)) err('SP02', id, 'supplyItemId', `같은 세트·품목(${String(bundle.id)}·${itemId}) 고르기 중복 — 자리당 1개`);
      seenSlots.add(slot);
    }

    // SP03 상품 참조
    const ref = asRec(r.productRef);
    const profileId = bundle && typeof bundle.careProfileId === 'string' ? bundle.careProfileId : null;
    if (!ref) err('SP03', id, 'productRef', '{kind, …} 객체');
    else if (ref.kind === 'CURATED') {
      for (const p of exactKeys(ref, ['kind', 'id'])) err('SP03', id, 'productRef', p);
      const prod = typeof ref.id === 'string' ? ctx.byId.curatedProducts.get(ref.id) : undefined;
      if (!prod) err('SP03', id, 'productRef.id', `CuratedProduct ${String(ref.id)} 없음`);
      else {
        if (isSlotRow('curatedProducts', prod)) err('SP03', id, 'productRef.id', `${String(ref.id)} 는 SLOT(빈 자리) — 고를 수 없다`);
        if (itemId && prod.supplyItemId !== itemId) err('SP03', id, 'productRef.id', `상품 품목 ${String(prod.supplyItemId)} ≠ 고르기 품목 ${itemId}`);
        if (profileId && !(Array.isArray(prod.careProfileIds) && prod.careProfileIds.includes(profileId))) {
          err('SP03', id, 'productRef.id', `상품 careProfileIds 에 세트 프로필 ${profileId} 없음`);
        }
        // 불변식 3: 최소 규격 미달·미확인 상품은 세트(추천 영역)에 넣지 않는다(meetsMinSpec 은 P01 이 재계산 일치를 보장).
        if (prod.meetsMinSpec !== true) err('SP04', id, 'productRef.id', `${String(ref.id)} meetsMinSpec≠true — 최소 규격 미달·미확인 상품은 세트에 넣지 않는다(불변식 3)`);
        if (prod.status !== 'ACTIVE' || prod.reviewStatus !== 'VERIFIED') {
          warn('SP03', id, 'productRef.id', `${String(ref.id)} 는 ACTIVE·VERIFIED 아님 — 노출 판정에서 빈자리(검색 링크)`);
        }
      }
    } else if (ref.kind === 'FEED') {
      for (const p of exactKeys(ref, ['kind', 'provider', 'productId'])) err('SP03', id, 'productRef', p);
      if (!(SET_PICK_FEED_PROVIDERS as readonly unknown[]).includes(ref.provider)) {
        err('SP03', id, 'productRef.provider', `${SET_PICK_FEED_PROVIDERS.join('·')} 중 하나`);
      }
      if (typeof ref.productId !== 'string' || !SET_PICK_FEED_PRODUCT_ID_RE.test(ref.productId)) {
        err('SP03', id, 'productRef.productId', '피드 링크 키(영숫자·_·-, 1~66자 — 코드 ≤64자는 코드 그대로·알리 /s/ 는 s-·/a/ 의 _·- 포함 코드는 a- 접두, 코드 65자 이상은 h-+sha256 32자)');
      }
      // SP04 FEED 제한(불변식 3·5): FOOD·HEALTH 품목, 최소 규격 규칙 0개 품목은 CURATED 만.
      if (item && FEED_EXCLUDED.includes(item.category as string)) {
        err('SP04', id, 'productRef.kind', `${itemId}(${String(item.category)}) 는 FOOD·HEALTH — 피드 상품 불가, CURATED 만`);
      }
      if (cat && profileId && itemId && item) {
        const types = [...cat.animalTypes.values()].filter((t) => t.careProfileId === profileId);
        const counts = types.map((t) => {
          const res = resolveRequirement(cat, t.id, itemId);
          return res === null ? null : Array.isArray(res.minSpec?.rules) ? res.minSpec.rules.length : 0;
        });
        if (types.length === 0 || counts.some((c) => c === null || c === 0)) {
          err('SP04', id, 'productRef.kind', `${profileId}·${itemId} 최소 규격 규칙 0개(또는 요구사항 없음) — 표기 규격 판정 불가, 피드 상품 불가·CURATED 만(불변식 3)`);
        }
      }
    } else {
      err('SP03', id, 'productRef.kind', 'CURATED 또는 FEED');
    }

    // SP05 고른 사람·날짜(불변식 7)
    if (!isNonEmptyStr(r.pickedBy)) err('SP05', id, 'pickedBy', '고른 사람 필수');
    else if (isAiDraftMarker(r.pickedBy)) err('SP05', id, 'pickedBy', 'AI_DRAFT 는 세트 상품을 고를 수 없다(불변식 7 — 사람 기록만)');
    if (!isIsoDate(r.pickedAt)) err('SP05', id, 'pickedAt', 'YYYY-MM-DD');
    else if (daysBetween(ctx.now, r.pickedAt) > 0) err('SP05', id, 'pickedAt', `기준일(${ctx.now})보다 미래`);

    // SP06 수량
    if (typeof r.qty !== 'number' || !Number.isInteger(r.qty) || r.qty < 1 || r.qty > SET_PICK_QTY_MAX) {
      err('SP06', id, 'qty', `정수 1~${SET_PICK_QTY_MAX}`);
    }

    // SP07 이유(불변식 5 린트·길이·URL·가격·상호명)
    if (!isNonEmptyStr(r.reason)) err('SP07', id, 'reason', '고른 이유 한 줄 필수');
    else {
      const len = [...r.reason].length;
      if (len > SET_PICK_REASON_MAX) err('SP07', id, 'reason', `${len}자 > ${SET_PICK_REASON_MAX}자`);
      for (const h of lintText(r.reason)) {
        if (h.rule === 'L01') err('SP07', id, 'reason', `금지어 "${h.term}"(불변식 5)`);
        else warn('SP07', id, 'reason', `금지어 어간·공백 우회 의심 "${h.term}"`);
      }
      for (const msg of tipTextProblems(r.reason)) err('SP07', id, 'reason', msg);
      const bare = numbersWithoutUnit(r.reason);
      if (bare.length > 0) warn('SP07', id, 'reason', `단위 없는 숫자 ${bare.join(', ')}`);
    }
  });
}

/** O01 — CuratedProduct.offers(운영자 직접 입력 판매처 링크, D3). SLOT 행은 offers 비어 있어야 한다. */
export function checkOffers(ctx: Ctx): void {
  const { out } = ctx;
  for (const { rec, id } of ctx.rows.curatedProducts) {
    if (!Array.isArray(rec.offers)) continue; // 없음 = [] · 타입 오류는 S03
    if (isSlotRow('curatedProducts', rec) && rec.offers.length > 0) out.error('O01', 'curatedProducts', id, 'offers', 'SLOT(빈 자리) 행은 판매처 링크를 가질 수 없다');
    const seen = new Set<string>();
    rec.offers.forEach((v, i) => {
      const p = `offers[${i}]`;
      const o = asRec(v);
      if (!o) return out.error('O01', 'curatedProducts', id, p, `{${OFFER_KEYS.join(',')}} 객체`);
      for (const msg of exactKeys(o, OFFER_KEYS)) out.error('O01', 'curatedProducts', id, p, msg);
      const why = offerUrlProblem(o.shop, o.url);
      if (why) out.error('O01', 'curatedProducts', id, `${p}.url`, `판매처 링크 거부: ${why}(불변식 1)`);
      const key = `${String(o.shop)}|${String(o.url)}`;
      if (seen.has(key)) out.error('O01', 'curatedProducts', id, p, '같은 판매처·링크 중복');
      seen.add(key);
      const price = o.priceKrw;
      if (price !== null && !(typeof price === 'number' && Number.isSafeInteger(price) && price > 0 && price <= OFFER_PRICE_MAX_KRW)) {
        out.error('O01', 'curatedProducts', id, `${p}.priceKrw`, `null 또는 1~${OFFER_PRICE_MAX_KRW} 정수(원)`);
      }
      const d = o.priceCheckedAt;
      if (d !== null && !isIsoDate(d)) out.error('O01', 'curatedProducts', id, `${p}.priceCheckedAt`, 'null 또는 YYYY-MM-DD');
      else if (typeof d === 'string' && daysBetween(ctx.now, d) > 0) out.error('O01', 'curatedProducts', id, `${p}.priceCheckedAt`, `기준일(${ctx.now})보다 미래`);
      if ((price === null) !== (d === null)) out.error('O01', 'curatedProducts', id, p, 'priceKrw 와 priceCheckedAt 은 함께 null 이거나 함께 값(가격엔 확인일 필수)');
    });
  }
}
