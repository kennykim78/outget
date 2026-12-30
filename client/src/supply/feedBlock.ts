// 362 N10 — L4 아래층 「많이 찾는 상품」 피드 블록 읽기(364 §3.2 · 367 §1-1). 같은 오리진 정적 JSON 만(feedJsonPath) — 외부 호스트 fetch 0(불변식 ①).
//   읽는 조건: 이 문서 ws-data 에 data.feed 가 있고(피드 변형 페이지) items 에 그 품목이 있을 때만. 그 밖엔 fetch 0·블록 0.
//   FOOD/HEALTH 품목(engine FEED_EXCLUDED_CATEGORIES)은 items 에 있어도 읽지 않는다(서버 selectFeedRows 와 같은 규칙, 방어 심화).
//   응답 검사는 fail-closed(형식이 하나라도 어긋나면 블록 전체를 버린다 — 「실패」 상태, 행 0):
//     키 집합 정확 · 단계(noprice 면 priceCheckedOn·price 키 자체가 없어야) · 링크 isFeedLink · 이미지 isFeedImageUrl ·
//     GENERAL_INFO(398 불변식 7 — 블록·요구사항·타입 중 하나라도)면 블록 거부(배지 무관, 362 D-7 폐기)·요청 0 · 알리 행 거부(고지 문안 Kenny 결정 전, 프리렌더 feed.ts 와 같은 막음).
//   이 파일은 HomeB(클라 순서 모듈)가 import 하지 않는다(홈 상품 격자는 HomeBFeed 가 읽는다) — 홈 레일 데이터는 pageData isWsFeedData 가 이미 검사했다.
import { useCallback, useEffect, useState } from 'react';
import {
  FEED_EXCLUDED_CATEGORIES,
  FEED_SCREEN_ROWS,
  feedCheckedParts,
  feedJsonPath,
  isFeedImageUrl,
  isFeedLink,
  type PublicAnimalType,
  type PublicFeedBlock,
  type PublicFeedCatalog,
  type PublicFeedCatalogRow,
  type PublicFeedRow,
  type PublicRequirement,
  type WsPageData,
} from '@ws/engine';
import { feedDisclosure, type FeedProvider } from './feedLink';
import { resetFeedTitleForTest } from './feedTitle';

type Stage = 'full' | 'noprice';

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function exactKeys(o: Record<string, unknown>, keys: readonly string[]): boolean {
  const ks = Object.keys(o);
  return ks.length === keys.length && keys.every((k) => Object.prototype.hasOwnProperty.call(o, k));
}

const ROW_KEYS = ['provider', 'title', 'url', 'imageUrl', 'verdict', 'specValues'] as const;
const ROW_KEYS_PRICE = ['provider', 'title', 'url', 'imageUrl', 'price', 'verdict', 'specValues'] as const;
const BLOCK_KEYS = ['v', 'typeId', 'supplyItemId', 'badge', 'generalInfo', 'rows'] as const;
const BLOCK_KEYS_FULL = ['v', 'typeId', 'supplyItemId', 'badge', 'generalInfo', 'priceCheckedOn', 'rows'] as const;

function isPrice(v: unknown): boolean {
  if (v === null) return true;
  return isRecord(v) && exactKeys(v, ['amount', 'currency']) && Number.isSafeInteger(v.amount) && (v.amount as number) > 0 && v.currency === 'KRW';
}

function isSpecValues(v: unknown): boolean {
  if (v === null) return true;
  if (!isRecord(v)) return false;
  return Object.entries(v).every(
    ([k, x]) => /^[A-Za-z][A-Za-z0-9]*$/.test(k) && (typeof x === 'boolean' || typeof x === 'string' || (typeof x === 'number' && Number.isFinite(x))),
  );
}

function isRow(v: unknown, full: boolean): v is PublicFeedRow {
  if (!isRecord(v) || !exactKeys(v, full ? ROW_KEYS_PRICE : ROW_KEYS)) return false;
  if (v.provider !== 'COUPANG' && v.provider !== 'ALIEXPRESS') return false;
  // 고지 문안이 없는 공급자 행이 섞이면 블록 전체를 버린다.
  if (!feedDisclosure[v.provider]) return false;
  if (typeof v.title !== 'string' || v.title.trim() === '') return false;
  if (!isFeedLink(v.provider, v.url)) return false;
  if (v.imageUrl !== null && !isFeedImageUrl(v.provider, v.imageUrl)) return false;
  if (full && !isPrice(v.price)) return false;
  if (v.verdict !== null && v.verdict !== 'OK' && v.verdict !== 'BELOW_RECOMMENDED') return false;
  return isSpecValues(v.specValues);
}

export interface FeedExpect {
  typeId: string;
  itemId: string;
  stage: Stage;
  /** 요구사항·타입 중 하나라도 일반 참고 정보면 true — 블록 거부(398 불변식 7). */
  generalInfo: boolean;
}

/** 피드 JSON 검사(fail-closed). 맞으면 블록, 아니면 null. */
export function parseFeedBlock(raw: unknown, ex: FeedExpect): PublicFeedBlock | null {
  if (!isRecord(raw) || raw.v !== 1) return null;
  const full = ex.stage === 'full';
  // 380 S3: popular 는 있으면 true 만(없으면 키 자체가 없다).
  const keys: readonly string[] = full ? BLOCK_KEYS_FULL : BLOCK_KEYS;
  const hasPopular = Object.prototype.hasOwnProperty.call(raw, 'popular');
  if (hasPopular && raw.popular !== true) return null;
  if (!exactKeys(raw, hasPopular ? [...keys, 'popular'] : keys)) return null;
  if (raw.typeId !== ex.typeId || raw.supplyItemId !== ex.itemId) return null;
  if (raw.badge !== 'LISTED_PASS' && raw.badge !== 'CHECK_NEEDED') return null;
  if (raw.generalInfo !== false || ex.generalInfo) return null; // 398: GENERAL_INFO 체인 상품 노출 0(CHECK_NEEDED 도)
  if (full && feedCheckedParts(raw.priceCheckedOn) === null) return null;
  const rows = raw.rows;
  if (!Array.isArray(rows) || rows.length > FEED_SCREEN_ROWS) return null;
  if (!rows.every((r) => isRow(r, full))) return null;
  return raw as unknown as PublicFeedBlock;
}

const CAT_ROW_KEYS = ['provider', 'title', 'url', 'imageUrl', 'fit', 'tooSmall'] as const;
const CAT_ROW_KEYS_PRICE = ['provider', 'title', 'url', 'imageUrl', 'price', 'fit', 'tooSmall'] as const;
const CAT_KEYS = ['v', 'typeId', 'supplyItemId', 'generalInfo', 'rows'] as const;
const CAT_KEYS_FULL = ['v', 'typeId', 'supplyItemId', 'generalInfo', 'priceCheckedOn', 'rows'] as const;
const FITS: readonly unknown[] = ['MET', 'PARTIAL', 'UNKNOWN', 'BELOW'];

function isCatalogRow(v: unknown, full: boolean): v is PublicFeedCatalogRow {
  if (!isRecord(v) || !exactKeys(v, full ? CAT_ROW_KEYS_PRICE : CAT_ROW_KEYS)) return false;
  if (v.provider !== 'COUPANG' && v.provider !== 'ALIEXPRESS') return false;
  const provider: FeedProvider = v.provider;
  // 고지 문안이 없는 공급자 행이 섞이면 목록 전체를 버린다(지금의 거부 동작).
  if (!feedDisclosure[provider]) return false;
  if (typeof v.title !== 'string' || v.title.trim() === '') return false;
  if (!isFeedLink(provider, v.url)) return false;
  if (v.imageUrl !== null && !isFeedImageUrl(provider, v.imageUrl)) return false;
  if (full && !isPrice(v.price)) return false;
  // 「작아요」 표시는 BELOW 행에만 있을 수 있다.
  return FITS.includes(v.fit) && typeof v.tooSmall === 'boolean' && (!v.tooSmall || v.fit === 'BELOW');
}

/** 「전체 상품」 파일 검사(fail-closed, 키 집합 정확) — 행 순서는 파일 그대로, 행 수 상한 없음. */
export function parseFeedCatalog(raw: unknown, ex: FeedExpect): PublicFeedCatalog | null {
  if (!isRecord(raw) || raw.v !== 1) return null;
  const full = ex.stage === 'full';
  if (!exactKeys(raw, full ? CAT_KEYS_FULL : CAT_KEYS)) return null;
  if (raw.typeId !== ex.typeId || raw.supplyItemId !== ex.itemId) return null;
  if (raw.generalInfo !== false || ex.generalInfo) return null;
  if (full && feedCheckedParts(raw.priceCheckedOn) === null) return null;
  const rows = raw.rows;
  if (!Array.isArray(rows) || !rows.every((r) => isCatalogRow(r, full))) return null;
  return raw as unknown as PublicFeedCatalog;
}

/** 같은 오리진 상대 경로만(「/」 하나로 시작, 스킴·「//」·역슬래시 0). feedJsonPath 결과를 한 번 더 확인한다. */
export function isSameOriginPath(p: string): boolean {
  return /^\/[a-z0-9][a-z0-9/._-]*\.json$/.test(p) && !p.includes('//') && !p.includes('..');
}

/** 이 L4 가 피드 JSON 을 읽을 경로 — 읽지 않을 조건이면 null(fetch 0). */
export function feedPathFor(page: WsPageData, type: PublicAnimalType | null, r: PublicRequirement | null): string | null {
  const feed = page.data.feed;
  if (!feed || !type || !r) return null;
  if (r.generalInfo) return null; // 398(불변식 7): 이 품목 체인(타입 메타 포함)이 GENERAL_INFO → fetch 0. type.generalInfo 는 고지용(품목 하나만 걸려도 참)이라 보지 않는다
  if (!feed.items.includes(r.supplyItemId)) return null;
  if (FEED_EXCLUDED_CATEGORIES.includes(r.item.category)) return null;
  const p = feedJsonPath(type.slug, r.supplyItemId, feed.stage);
  return isSameOriginPath(p) ? p : null;
}

/** 「전체 상품」 파일 경로 — data.feed.all 에 있는 품목만. 그 밖의 조건은 추천 블록과 같다(아니면 null, fetch 0). */
export function feedCatalogPathFor(page: WsPageData, type: PublicAnimalType | null, r: PublicRequirement | null): string | null {
  const feed = page.data.feed;
  if (!feed || !type || !r) return null;
  if (r.generalInfo) return null;
  if (!feed.all.includes(r.supplyItemId)) return null;
  if (FEED_EXCLUDED_CATEGORIES.includes(r.item.category)) return null;
  const p = feedJsonPath(type.slug, `${r.supplyItemId}.all`, feed.stage);
  return isSameOriginPath(p) ? p : null;
}

/** 홈 A 상품 구역 — 고른 동물의 「전체 상품」 파일(data.feed.home 에 있는 품목만). 없으면 빈 목록(fetch 0). */
export function homeCatalogTargets(page: WsPageData, type: PublicAnimalType | null): { itemId: string; path: string }[] {
  const feed = page.data.feed;
  if (!feed || !type) return [];
  const ids = feed.home?.types.find((t) => t.typeId === type.id)?.all ?? [];
  return ids.flatMap((itemId) => {
    const path = feedJsonPath(type.slug, `${itemId}.all`, feed.stage);
    return isSameOriginPath(path) ? [{ itemId, path }] : [];
  });
}

/** 푸터 고지의 피드 몫(공급자별): 홈 레일 카드, 또는 열린 L4 품목의 행 공급자(data.feed.ali·aliOnly). */
function feedFooterFor(page: WsPageData, open: { kind: string; props: Readonly<Record<string, unknown>> } | null, provider: FeedProvider): boolean {
  const feed = page.data.feed;
  if (!feed) return false;
  if (feed.rail.some((c) => c.provider === provider)) return true;
  if (open === null || open.kind !== 'L4' || typeof open.props.itemId !== 'string') return false;
  const id = open.props.itemId;
  if (!feed.items.includes(id) && !feed.all.includes(id)) return false;
  return provider === 'ALIEXPRESS' ? (feed.ali?.includes(id) ?? false) : !(feed.aliOnly?.includes(id) ?? false);
}

export const feedFooterAli = (page: WsPageData, open: { kind: string; props: Readonly<Record<string, unknown>> } | null): boolean => feedFooterFor(page, open, 'ALIEXPRESS');

/** 푸터 고지 F 의 피드 몫: 홈 레일 카드 ≥ 1, 또는 열린 L4 품목이 data.feed.items(추천 블록)·all(전체 상품 목록)에 있음. */
export function feedFooterOn(page: WsPageData, open: { kind: string; props: Readonly<Record<string, unknown>> } | null): boolean {
  return feedFooterFor(page, open, 'COUPANG');
}

type Outcome<T> = { kind: 'none' } | { kind: 'error' } | { kind: 'ready'; block: T };
export type FeedState<T = PublicFeedBlock> = Outcome<T> | { kind: 'loading' };

/** 시험 주입 지점(네트워크 모의). 기본 = 전역 fetch(같은 오리진 상대 경로만 넘어온다). */
export const feedDeps = {
  fetch: (path: string): Promise<Response> => fetch(path, { credentials: 'same-origin' }),
};

const cache = new Map<string, Promise<Outcome<unknown>>>();

export function resetFeedCacheForTest(): void {
  cache.clear();
  resetFeedTitleForTest();
}

type Parse<T> = (raw: unknown, ex: FeedExpect) => T | null;

function load<T extends { rows: readonly unknown[] }>(path: string, ex: FeedExpect, parse: Parse<T>): Promise<Outcome<T>> {
  const key = `${path}|${ex.generalInfo ? 1 : 0}`;
  const hit = cache.get(key) as Promise<Outcome<T>> | undefined;
  if (hit) return hit;
  const p = (async (): Promise<Outcome<T>> => {
    let res: Response;
    try {
      res = await feedDeps.fetch(path);
    } catch {
      return { kind: 'error' };
    }
    // 404(만료·목록 밖) → 블록 통째로 제거(오류 표시 0, 364 §3.2).
    if (res.status === 404) return { kind: 'none' };
    if (!res.ok) return { kind: 'error' };
    let raw: unknown;
    try {
      raw = await res.json();
    } catch {
      return { kind: 'error' };
    }
    const block = parse(raw, ex);
    if (block === null) return { kind: 'error' };
    return block.rows.length === 0 ? { kind: 'none' } : { kind: 'ready', block };
  })();
  cache.set(key, p);
  // 실패는 캐시에 남기지 않는다(다시 시도하기가 새 요청을 보낸다).
  void p.then((o) => {
    if (o.kind === 'error') cache.delete(key);
  });
  return p;
}

type FeedHookExpect = Omit<FeedExpect, 'stage'> & { stage: Stage | null };

function useFeedFile<T extends { rows: readonly unknown[] }>(path: string | null, ex: FeedHookExpect, parse: Parse<T>): { state: FeedState<T>; retry(): void } {
  const [state, setState] = useState<FeedState<T>>(path === null ? { kind: 'none' } : { kind: 'loading' });
  const [nonce, setNonce] = useState(0);
  const { typeId, itemId, stage, generalInfo } = ex;
  useEffect(() => {
    if (path === null || stage === null) {
      setState({ kind: 'none' });
      return;
    }
    let live = true;
    setState({ kind: 'loading' });
    void load(path, { typeId, itemId, stage, generalInfo }, parse).then((o) => {
      if (live) setState(o);
    });
    return () => {
      live = false;
    };
  }, [path, typeId, itemId, stage, generalInfo, parse, nonce]);
  const retry = useCallback(() => setNonce((n) => n + 1), []);
  return { state, retry };
}

/**
 * 동물 홈 상품 격자 — 여러 품목의 「전체 상품」 파일을 한 번에 읽는다. 실패·404·형식 오류 품목은 그 품목만 빠진다.
 *   null = 아직(첫 렌더 포함 — 프리렌더와 같은 출력). 결과 순서 = targets 순서.
 */
export function useFeedCatalogs(
  targets: readonly { itemId: string; path: string }[],
  ex: Omit<FeedHookExpect, 'itemId'>,
): PublicFeedCatalog[] | null {
  const { typeId, stage, generalInfo } = ex;
  const key = JSON.stringify([typeId, stage, generalInfo, targets.map((t) => [t.itemId, t.path])]);
  const [result, setResult] = useState<{ key: string; catalogs: PublicFeedCatalog[] } | null>(null);
  useEffect(() => {
    if (stage === null || targets.length === 0) return;
    let live = true;
    void Promise.all(targets.map((t) => load(t.path, { typeId, itemId: t.itemId, stage, generalInfo }, parseFeedCatalog))).then((all) => {
      if (live) setResult({ key, catalogs: all.flatMap((o) => (o.kind === 'ready' ? [o.block] : [])) });
    });
    return () => {
      live = false;
    };
    // targets 는 key 에 들어 있다.
  }, [key]);
  return result !== null && result.key === key ? result.catalogs : null;
}

/** L4 피드 상태. path 가 null 이면 항상 none(요청 안 함). */
export function useFeedBlock(path: string | null, ex: FeedHookExpect): { state: FeedState; retry(): void } {
  return useFeedFile(path, ex, parseFeedBlock);
}

/** L4 「전체 상품」 상태. 실패는 호출부가 목록을 버린다. */
export function useFeedCatalog(path: string | null, ex: FeedHookExpect): FeedState<PublicFeedCatalog> {
  return useFeedFile(path, ex, parseFeedCatalog).state;
}
