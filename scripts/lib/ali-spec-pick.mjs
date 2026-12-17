// 규격 읽기 대상 고르기 — 최소 규격 규칙이 있는 품목만, 검색어마다 화면에 낼 수 있는 상위 4개(총괄 한도 「상위 3~4」).
//   공식 API 검색(피드 생성과 같은 거르기·순서). 결과에는 상품 id·품목만 담고 키 값은 없다. 운영자 개발 도구 전용.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { DEFAULT_ENV_FILE, collectTargets, readEnvNames, seoulIsoOf } from '../dev/gen-product-feed.mjs';
import { feedQueryEn } from './feed-query-en.mjs';
import { feedTitleHasPriceOrDate } from './rules-affiliate.mjs';
import { createAliexpressTransport } from './shop-transport-aliexpress.mjs';
import { FEED_ROW_CAP, PROVIDER_KEY_ENV, createShopApi, providerCreds, titleBanned } from './shop-api.mjs';

export const PICK_PER_QUERY = 4;
/** 다른 동물용 상품(총괄 12/16 10:2x) — 읽기 대상에서 뺀다. */
export const UNRELATED_RE = /파충류|개구리|도마뱀|거북|뱀|타란툴라|수족관|어항|reptile|frog|lizard|turtle|snake|aquarium/i;

/** 고른 목록에서 품목별 상위 PICK_PER_QUERY 개의 상품 id 만. 실행기는 이 밖의 id 를 읽지 않는다. */
export function allowedIds(targets) {
  const count = new Map();
  const out = new Set();
  for (const t of targets) {
    const k = `${t.animalTypeId}|${t.supplyItemId}`;
    const n = count.get(k) ?? 0;
    if (n < PICK_PER_QUERY) out.add(String(t.productId));
    count.set(k, n + 1);
  }
  return out;
}

/** 규격을 읽을 만한 제목인가 — 금지어·가격/날짜·다른 동물·다른 품목(피드 화면과 같은 낱말 검사) 제외. */
export function isReadableTitle(title, supplyItemId, { banned, isOffItem }) {
  return typeof title === 'string' && !titleBanned(title, banned) && !feedTitleHasPriceOrDate(title) && !UNRELATED_RE.test(title) && !isOffItem(supplyItemId, title);
}

export async function pickTargets({ root }) {
  const load = (p) => import(pathToFileURL(join(root, 'server', 'dist', ...p)).href);
  const engine = await load(['engine', 'index.js']);
  const { isOffItemTitle: isOffItem } = await load(['engine', 'feed-item-words.js']);
  const { readSeedDir } = await load(['seed', 'read.js']);
  const seed = readSeedDir(join(root, 'server', 'seed'));
  const cat = engine.createCatalog(seed);
  const creds = providerCreds('ALIEXPRESS', readEnvNames(DEFAULT_ENV_FILE, PROVIDER_KEY_ENV.ALIEXPRESS));
  if (!creds.ok) throw new Error(`키 없음(${creds.missing.join(', ')})`);
  const banned = JSON.parse(readFileSync(join(root, 'server', 'src', 'seed', 'banned-words.json'), 'utf8'));
  const api = createShopApi({ provider: 'ALIEXPRESS', creds: creds.creds, transport: createAliexpressTransport({ keepProductId: true }) });
  const done = new Set();
  const out = [];
  for (const t of collectTargets(seed, engine, seoulIsoOf(Date.now()).slice(0, 10))) {
    const r = engine.listResolvedRequirements(cat, t.animalTypeId).find((x) => x.supplyItemId === t.supplyItemId);
    if (!(r?.minSpec?.rules?.length > 0)) continue;
    const query = feedQueryEn(t.animalTypeId, t.supplyItemId);
    if (!query || done.has(query)) continue;
    done.add(query);
    const { items } = await api.search(query, FEED_ROW_CAP);
    const ok = items.filter((i) => /^\d{6,20}$/.test(i.product_id) && isReadableTitle(i.product_title, t.supplyItemId, { banned, isOffItem }));
    for (const i of ok.slice(0, PICK_PER_QUERY)) out.push({ animalTypeId: t.animalTypeId, supplyItemId: t.supplyItemId, productId: i.product_id, title: i.product_title.slice(0, 120) });
  }
  return out;
}
