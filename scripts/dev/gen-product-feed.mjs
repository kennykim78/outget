#!/usr/bin/env node
// 362 N13 — 상품 피드 생성기(개발 도구, 수동 실행). 공식 API 만, 크롤링 0(불변식 ①).
//   대상 = 노출 타입 × 노출 요구사항(FOOD·HEALTH 품목 제외, D-3/C5), 행 keyword = engine buildSearchKeyword(대상 식별값),
//     API 에 보내는 검색어 = scripts/lib/feed-query-en.mjs(영문 — 한글은 무관 상품이 온다).
//   기본 실행은 대상 조합 수만 출력하고 파일을 쓰지 않는다(네트워크 0).
//   S2: --live 는 AliExpress 공식 API(scripts/lib/shop-transport-aliexpress.mjs)를 실호출해 시험 피드를 --out-dir(기본 _workspace/feed-trial/)에만 쓴다.
//     server/product-feed/ 와 그 아래로는 절대 쓰지 않는다(운영 피드 반영은 별도 승인 — K8). 키는 server/.env 의 ALIEXPRESS_APP_KEY·
//     ALIEXPRESS_APP_SECRET·ALIEXPRESS_TRACKING_ID 에서 읽고 값은 출력·로그·파일 어디에도 쓰지 않는다(있음/없음만). 하나라도 없으면 호출 0·exit 3.
//     약관 확인(server/product-feed/aliexpress.json terms.checkedAt — K4)이 없으면 호출 0·exit 4.
//   키 값·수수료·판매량·평점은 어떤 출력에도 없다.
//   사용: node scripts/dev/gen-product-feed.mjs [--seed-dir DIR] [--feed-dir DIR] [--as-of YYYY-MM-DD] [--live [--out-dir DIR] [--env-file FILE]]
import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { FEED_ROW_CAP, PROVIDER_KEY_ENV, createShopApi, normalizeItem, providerCreds, titleBanned } from '../lib/shop-api.mjs';
import { feedQueryEn } from '../lib/feed-query-en.mjs';
import { feedTitleHasPriceOrDate } from '../lib/rules-affiliate.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
export const DEFAULT_TRIAL_OUT_DIR = join(ROOT, '_workspace', 'feed-trial');
export const DEFAULT_ENV_FILE = join(ROOT, 'server', '.env');
const PROTECTED_FEED_DIR = join(ROOT, 'server', 'product-feed');
export const FEED_EXCLUDED_CATEGORIES = Object.freeze(new Set(['FOOD', 'HEALTH']));
const PROVIDER_FILE = Object.freeze({ COUPANG: 'coupang.json', ALIEXPRESS: 'aliexpress.json' });
const H = 3_600_000;

/** ms → 'YYYY-MM-DDTHH:MM:SS+09:00' (실행 TZ 무관). */
export function seoulIsoOf(ms) {
  const d = new Date(ms + 9 * H);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())}T${p(d.getUTCHours())}:${p(d.getUTCMinutes())}:${p(d.getUTCSeconds())}+09:00`;
}

/** 피드 파일(키 순서 고정). 행이 없으면 generatedAt null — 로더 규칙과 같다. */
export function buildFeedFile({ provider, api, terms, generatedAt, rows }) {
  return {
    v: 1,
    provider,
    source: 'OFFICIAL_API',
    api: { method: api?.method ?? null, sort: api?.sort ?? null },
    terms: { checkedAt: terms?.checkedAt ?? null, displayFields: [...(terms?.displayFields ?? [])] },
    generatedAt: rows.length > 0 ? generatedAt : null,
    rows,
  };
}

/**
 * 대상 조합(노출 타입 × 노출 요구사항, FOOD·HEALTH 제외). exposableOnly=false 면 노출 판정 없이 전 조합(조합 수 보고용).
 * @returns {{animalTypeId:string, supplyItemId:string, keyword:string}[]}
 */
export function collectTargets(seed, engine, asOf, { exposableOnly = true } = {}) {
  const cat = engine.createCatalog(seed);
  const out = [];
  for (const at of seed.animalTypes ?? []) {
    if (exposableOnly && !engine.isAnimalTypeExposable(cat, at.id, asOf)) continue;
    for (const r of engine.listResolvedRequirements(cat, at.id)) {
      if (FEED_EXCLUDED_CATEGORIES.has(r.item?.category)) continue;
      if (exposableOnly && !engine.isRequirementExposable(cat, r, asOf)) continue;
      const keyword = engine.buildSearchKeyword(at, r);
      if (typeof keyword !== 'string' || keyword.trim() === '') continue;
      out.push({ animalTypeId: at.id, supplyItemId: r.supplyItemId, keyword });
    }
  }
  return out;
}

/** 실호출 한 번에 받는 결과 수 — 호출 횟수는 그대로다. */
export const LIVE_SEARCH_LIMIT = 30;

/**
 * 공급자별 피드 생성(transport 주입). rules[provider] = { linkRe, imageHosts } — 실행 시 server/dist engine 의
 *   FEED_LINK_RE·FEED_IMAGE_HOSTS 를 넘긴다(단일 소스). 키가 없으면 그 공급자는 건너뛰고 오류에 키 이름만 남긴다.
 * @returns {Promise<{ files: object[], log: string[], errors: string[] }>}
 */
export async function generateFeeds({ targets, env, transport, providers = ['COUPANG', 'ALIEXPRESS'], nowMs, banned, existingTerms, rules = {}, titleDrop = null, searchLimit = FEED_ROW_CAP, queryFor = null }) {
  const files = [];
  const log = [];
  const errors = [];
  for (const provider of providers) {
    const terms = existingTerms?.[provider];
    if (!terms?.checkedAt) {
      errors.push(`${provider}: terms.checkedAt 없음(약관 확인 전) — 건너뜀`);
      continue;
    }
    const c = providerCreds(provider, env);
    if (!c.ok) {
      errors.push(`${provider}: 키 미설정 ${c.missing.join(', ')} — 건너뜀`);
      continue;
    }
    const api = createShopApi({ provider, creds: c.creds, transport });
    const rows = [];
    let meta = { method: null, sort: null };
    const generatedAt = seoulIsoOf(nowMs);
    for (const t of targets) {
      const query = queryFor ? queryFor(t.animalTypeId, t.supplyItemId) : t.keyword;
      if (!query) {
        errors.push(`${provider}: ${t.animalTypeId}/${t.supplyItemId} 영문 검색어 없음 — 건너뜀`);
        continue;
      }
      let res;
      try {
        res = await api.search(query, searchLimit);
      } catch (e) {
        // transport 가 만든 오류(단계·코드만, 키 값 없음)만 이유로 붙인다. 그 밖 예외 문구는 옮기지 않는다.
        const why = typeof e?.message === 'string' && /^aliexpress: [^\n]{1,80}$/.test(e.message) ? ` (${e.message})` : '';
        errors.push(`${provider}: ${t.animalTypeId}/${t.supplyItemId} 호출 실패${why} — 건너뜀`);
        continue;
      }
      if (meta.method === null) meta = { method: res.method, sort: res.sort };
      let rank = 0;
      let dropped = 0;
      for (const item of res.items) {
        if (rank >= FEED_ROW_CAP) break;
        const n = normalizeItem(provider, item, terms.displayFields, rules[provider] ?? {});
        if (n === null || titleBanned(n.title, banned) || (typeof titleDrop === 'function' && titleDrop(n.title, t))) {
          dropped++;
          continue;
        }
        rank++;
        rows.push({ animalTypeId: t.animalTypeId, supplyItemId: t.supplyItemId, keyword: t.keyword, rank, title: n.title, url: n.url, imageUrl: n.imageUrl, price: n.price, fetchedAt: generatedAt });
      }
      log.push(`${provider}: ${t.animalTypeId}/${t.supplyItemId} 행 ${rank} · 제외 ${dropped}`);
    }
    files.push(buildFeedFile({ provider, api: meta, terms, generatedAt, rows }));
  }
  return { files, log, errors };
}

export function parseArgs(argv) {
  const a = { seedDir: join(ROOT, 'server', 'seed'), feedDir: PROTECTED_FEED_DIR, asOf: null, live: false, outDir: DEFAULT_TRIAL_OUT_DIR, envFile: DEFAULT_ENV_FILE, bad: null };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
    const v = argv[i + 1];
    const takes = ['--seed-dir', '--feed-dir', '--as-of', '--out-dir', '--env-file'].includes(k);
    if (takes && (typeof v !== 'string' || v === '' || v.startsWith('--'))) {
      a.bad = `${k} 값 없음`;
      break;
    }
    if (k === '--seed-dir') (a.seedDir = resolve(v)), i++;
    else if (k === '--feed-dir') (a.feedDir = resolve(v)), i++;
    else if (k === '--as-of') (a.asOf = v), i++;
    else if (k === '--out-dir') (a.outDir = resolve(v)), i++;
    else if (k === '--env-file') (a.envFile = resolve(v)), i++;
    else if (k === '--live') a.live = true;
  }
  return a;
}

const sameOrInside = (dir, parent) => {
  const r = relative(parent, dir);
  return r === '' || (!r.startsWith('..') && !isAbsolute(r));
};
const lcPath = (p) => (process.platform === 'win32' ? p.toLowerCase() : p);
/** 가장 가까운 존재하는 조상의 실제 경로 + 나머지(심볼릭 링크·정션으로 보호 디렉터리에 닿는 우회 차단). */
function realish(p) {
  let cur = resolve(p);
  const rest = [];
  while (!existsSync(cur)) {
    const up = dirname(cur);
    if (up === cur) break;
    rest.unshift(cur.slice(up.length).replace(/^[\\/]/, ''));
    cur = up;
  }
  let real = cur;
  try {
    real = realpathSync.native(cur);
  } catch {
    real = cur;
  }
  return join(real, ...rest);
}
/**
 * 시험 출력 디렉터리 검사 — server/product-feed(와 --feed-dir) 자신·하위면 거부(운영 피드 직접 쓰기 0). 문제 없으면 null.
 * @param {string} outDir @param {string[]} protectedDirs
 */
export function outDirProblem(outDir, protectedDirs = [PROTECTED_FEED_DIR]) {
  for (const cand of [resolve(outDir), realish(outDir)]) {
    for (const pd of protectedDirs) {
      for (const p of [resolve(pd), realish(pd)]) {
        if (sameOrInside(lcPath(cand), lcPath(p))) return '출력 디렉터리가 server/product-feed(또는 --feed-dir) 안 — 운영 피드에는 쓰지 않는다';
      }
    }
  }
  return null;
}

/**
 * env 파일에서 지정한 이름만 읽는다(값은 돌려주되 출력하지 않는다). 파일이 없으면 빈 객체.
 *   형식: NAME=value · export NAME=value · 값 앞뒤 따옴표('·") 한 쌍 제거. 주석(#)·빈 줄 무시.
 */
export function readEnvNames(file, names) {
  const out = {};
  if (!existsSync(file)) return out;
  const want = new Set(names);
  for (const raw of readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = /^\s*(?:export\s+)?([A-Z][A-Z0-9_]*)\s*=\s*(.*)$/.exec(raw);
    if (!m || !want.has(m[1])) continue;
    let v = m[2].trim();
    if (v.length >= 2 && (v[0] === '"' || v[0] === "'") && v.endsWith(v[0])) v = v.slice(1, -1);
    out[m[1]] = v;
  }
  return out;
}

/** 키 상태 줄(이름: 있음/없음 — 값 0). */
export function keyStatusLines(provider, env) {
  return PROVIDER_KEY_ENV[provider].map((n) => `${n}: ${typeof env[n] === 'string' && env[n].trim() !== '' ? 'present' : 'missing'}`);
}

async function loadServerDefault() {
  const engineJs = join(ROOT, 'server', 'dist', 'engine', 'index.js');
  const readJs = join(ROOT, 'server', 'dist', 'seed', 'read.js');
  const providersJs = join(ROOT, 'server', 'dist', 'engine', 'providers.js');
  if (!existsSync(engineJs) || !existsSync(readJs) || !existsSync(providersJs)) return null;
  const engine = await import(pathToFileURL(engineJs).href);
  const { readSeedDir } = await import(pathToFileURL(readJs).href);
  const providers = await import(pathToFileURL(providersJs).href);
  const { isOffItemTitle } = await import(pathToFileURL(join(ROOT, 'server', 'dist', 'engine', 'feed-item-words.js')).href);
  return { engine, readSeedDir, providers, isOffItemTitle };
}

/**
 * --live(ALIEXPRESS 만). 순서: 출력 디렉터리 검사 → 키 있음/없음(없으면 호출 0, exit 3) → 약관 확인(없으면 호출 0, exit 4)
 *   → server/dist 로드(없으면 exit 2) → 대상 조합(FOOD·HEALTH 제외) → 실호출 → outDir/aliexpress.json.
 * deps: { fetch, now, loadServer } — 시험 주입용(기본 = 전역 fetch·Date.now·server/dist).
 */
async function runLive(args, io, deps) {
  const provider = 'ALIEXPRESS';
  const outProblem = outDirProblem(args.outDir, [PROTECTED_FEED_DIR, args.feedDir]);
  if (outProblem) {
    io.stderr(`gen-product-feed: ${outProblem}`);
    return 5;
  }
  const env = readEnvNames(args.envFile, PROVIDER_KEY_ENV[provider]);
  for (const l of keyStatusLines(provider, env)) io.stdout(`gen-product-feed: ${l}`);
  const creds = providerCreds(provider, env);
  if (!creds.ok) {
    io.stderr(`gen-product-feed: --live 중단 — 키 없음(${creds.missing.join(', ')}). 실호출 0. 키 발급·입력은 Kenny(K1).`);
    return 3;
  }
  const feedFile = join(args.feedDir, PROVIDER_FILE[provider]);
  const terms = existsSync(feedFile) ? JSON.parse(readFileSync(feedFile, 'utf8')).terms : null;
  if (!terms?.checkedAt) {
    io.stderr(`gen-product-feed: --live 중단 — ${PROVIDER_FILE[provider]} terms.checkedAt 없음(약관 확인 전, K4). 실호출 0.`);
    return 4;
  }
  const srv = await (deps.loadServer ?? loadServerDefault)();
  if (!srv) {
    io.stderr('gen-product-feed: server/dist 없음 — npm run build -w server 먼저');
    return 2;
  }
  const asOf = args.asOf ?? seoulIsoOf((deps.now ?? Date.now)()).slice(0, 10);
  const targets = collectTargets(srv.readSeedDir(args.seedDir), srv.engine, asOf);
  const banned = JSON.parse(readFileSync(join(ROOT, 'server', 'src', 'seed', 'banned-words.json'), 'utf8'));
  const { createAliexpressTransport } = await import('../lib/shop-transport-aliexpress.mjs');
  const transport = createAliexpressTransport({ fetch: deps.fetch, now: deps.now });
  const rules = { [provider]: { linkRe: srv.providers.FEED_LINK_RE[provider], imageHosts: [...srv.providers.FEED_IMAGE_HOSTS[provider]] } };
  io.stdout(`gen-product-feed: --live ${provider} 대상 조합 ${targets.length} (기준일 ${asOf})`);
  // 화면이 어차피 숨길 다른 품목 행은 여기서 빼고 다음 결과로 10칸을 채운다(12/25: 목욕 모래 10건 중 8건이 모래통).
  const titleDrop = (title, t) => feedTitleHasPriceOrDate(title) || (srv.isOffItemTitle?.(t.supplyItemId, title, t.animalTypeId) ?? false);
  const res = await generateFeeds({ targets, env, transport, providers: [provider], nowMs: (deps.now ?? Date.now)(), banned, existingTerms: { [provider]: terms }, rules, titleDrop, searchLimit: LIVE_SEARCH_LIMIT, queryFor: feedQueryEn });
  for (const l of res.log) io.stdout(`gen-product-feed: ${l}`);
  for (const l of res.errors) io.stderr(`gen-product-feed: ${l}`);
  if (res.files.length === 0) return 1;
  mkdirSync(args.outDir, { recursive: true });
  const again = outDirProblem(args.outDir, [PROTECTED_FEED_DIR, args.feedDir]); // 만든 뒤 실제 경로로 한 번 더
  if (again) {
    io.stderr(`gen-product-feed: ${again}`);
    return 5;
  }
  const out = join(args.outDir, PROVIDER_FILE[provider]);
  writeFileSync(out, `${JSON.stringify(res.files[0], null, 2)}\n`);
  io.stdout(`gen-product-feed: 시험 피드 ${res.files[0].rows.length}행 → ${out}`);
  return res.files[0].rows.length > 0 ? 0 : 1;
}

export async function main(argv = process.argv.slice(2), io = { stdout: (l) => process.stdout.write(`${l}\n`), stderr: (l) => process.stderr.write(`${l}\n`) }, deps = {}) {
  const args = parseArgs(argv);
  if (args.bad) {
    io.stderr(`gen-product-feed: ${args.bad}`);
    return 2;
  }
  if (args.live) return runLive(args, io, deps);
  const srv = await (deps.loadServer ?? loadServerDefault)();
  if (!srv) {
    io.stderr('gen-product-feed: server/dist 없음 — npm run build -w server 먼저');
    return 2;
  }
  const { engine, readSeedDir } = srv;
  const seed = readSeedDir(args.seedDir);
  const asOf = args.asOf ?? seoulIsoOf(Date.now()).slice(0, 10);
  const all = collectTargets(seed, engine, asOf, { exposableOnly: false });
  const targets = collectTargets(seed, engine, asOf);
  const types = new Set(all.map((t) => t.animalTypeId)).size;
  io.stdout(`gen-product-feed: 전 조합 ${all.length}(타입 ${types} × 비 FOOD·HEALTH 품목) · 노출 조합 ${targets.length} (기준일 ${asOf})`);
  for (const p of Object.keys(PROVIDER_FILE)) {
    const terms = JSON.parse(readFileSync(join(args.feedDir, PROVIDER_FILE[p]), 'utf8')).terms;
    io.stdout(`gen-product-feed: ${p} 약관 확인 ${terms?.checkedAt ?? '없음'}`);
  }
  io.stdout('gen-product-feed: 실호출은 --live(ALIEXPRESS, 키·약관 확인 필요) — 이 실행은 파일 쓰기 0');
  return 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = await main();
}
