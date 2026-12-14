#!/usr/bin/env node
// 1214 계획 단계 3 — 운영자가 이미 모은 알리 후보 파일(candidates.json) → 시험 피드 파일. 개발 도구, 수동 실행, 네트워크 0.
//   출력은 --out-dir(기본 _workspace/feed-trial/)에만. server/product-feed 와 그 아래로는 쓰지 않는다(exit 5).
//   대상·제외·분류는 엔진 selectFeedCatalog 한 곳(체인 VERIFIED·FOOD·HEALTH 제외·연락처·URL·금지어·의료어·avoid). 후보의 fit·specEvidence 는 버린다.
//   keyword 는 엔진 buildSearchKeyword(대상 식별값) — 실제 수집 검색어가 아니다. 관련성은 후보 파일의 품목 분류에 의존한다.
//   rank = (타입·품목) 안에서 후보 n 순(가격 무관). fetchedAt·generatedAt = --fetched-at(수집 시각 근거를 아는 사람이 준다).
//   terms.checkedAt 은 --terms-checked-at 으로만 받는다. 없으면 null 로 두며, 그 파일은 로더가 거부한다(약관 확인 전 노출 금지).
//   title 개작 0. 링크·추적 ID 는 산출 파일에만 있고 로그에는 쓰지 않는다.
//   사용: node scripts/dev/candidates-to-feed.mjs --fetched-at ISO [--input FILE] [--out-dir DIR] [--seed-dir DIR] [--as-of YYYY-MM-DD] [--terms-checked-at YYYY-MM-DD]
import { existsSync, lstatSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { buildFeedFile, collectTargets, outDirProblem, seoulIsoOf } from './gen-product-feed.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
export const DEFAULT_INPUT = join(ROOT, '_workspace', 'ali_review_1214', 'candidates.json');
/** shop-transport-aliexpress.mjs 의 AE_METHOD·AE_SORT_LABEL 과 같은 값(시험 대조) — transport 는 import 하지 않는다. */
export const FEED_API = Object.freeze({ method: 'aliexpress.affiliate.product.query', sort: 'API_DEFAULT' });
export const DISPLAY_FIELDS = Object.freeze(['title', 'url', 'imageUrl', 'price']);
const FITS = ['MET', 'PARTIAL', 'UNKNOWN', 'BELOW'];

const bump = (o, k, n = 1) => {
  o[k] = (o[k] ?? 0) + n;
};

/**
 * 행의 가격 확인 시각 — 후보의 priceCheckedAt(날짜)을 보존한다. 수집일과 같으면 fetchedAt, 더 이르면 그 날 00:00(KST),
 * 없음·형식 밖·더 뒤면 null(가격을 싣지 않는다 — 확인일을 지어내지 않는다).
 */
function priceCheckedOf(c, fetchedAt) {
  const d = c.priceCheckedAt;
  if (typeof d !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(d)) return null;
  const day = seoulIsoOf(Date.parse(fetchedAt)).slice(0, 10);
  if (d === day) return fetchedAt;
  return d < day ? `${d}T00:00:00+09:00` : null;
}

/**
 * 후보 → 피드 파일. srv = { engine, lintText, fileRowCap }.
 * @returns {{ file: object, stats: { rows:number, fit:Record<string,number>, excluded:Record<string,number>, pairs:Record<string,Record<string,number>> } }}
 */
export function convertCandidates({ candidates, seed, srv, asOf, fetchedAt, termsCheckedAt = null }) {
  const { engine, lintText, fileRowCap } = srv;
  const cat = engine.createCatalog(seed);
  const targets = new Map(collectTargets(seed, engine, asOf).map((t) => [`${t.animalTypeId}/${t.supplyItemId}`, t]));
  const groups = new Map();
  const excluded = {};
  for (const c of [...candidates].sort((a, b) => a.n - b.n)) {
    // 설명은 산출에 싣지 않지만, 연락처·URL 이 있으면 행째 버린다(불변식 3 개정 12/14).
    const contact = typeof c.description === 'string' && engine.feedTitleHasContact(c.description);
    for (const animalTypeId of c.animalTypeIds) {
      if (contact) {
        bump(excluded, 'CONTACT');
        continue;
      }
      const key = `${animalTypeId}/${c.supplyItemId}`;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(c);
    }
  }
  const fit = Object.fromEntries(FITS.map((f) => [f, 0]));
  const pairs = {};
  const rows = [];
  const buildAtMs = Date.parse(fetchedAt);
  for (const [key, list] of groups) {
    const [animalTypeId, supplyItemId] = key.split('/');
    const target = targets.get(key);
    const input = list.map((c, i) => {
      const checked = priceCheckedOf(c, fetchedAt);
      return {
      provider: 'ALIEXPRESS',
      animalTypeId,
      supplyItemId,
      keyword: target?.keyword ?? '',
      rank: i + 1,
      title: c.title,
      url: c.url,
      imageUrl: c.imageUrl ?? null,
      price: checked && Number.isSafeInteger(c.priceKrw) && c.priceKrw > 0 ? { amount: c.priceKrw, currency: 'KRW' } : null,
      fetchedAt: checked ?? fetchedAt,
      };
    });
    const got = target
      ? engine.selectFeedCatalog(cat, animalTypeId, supplyItemId, input, { asOf, buildAtMs, generatedAt: fetchedAt, isTitleBanned: (t) => lintText(t).length > 0 })
      : null;
    if (got === null) {
      const r = engine.resolveRequirement(cat, animalTypeId, supplyItemId);
      const why = !r ? 'NO_REQUIREMENT' : ['FOOD', 'HEALTH'].includes(r.item.category) ? 'FOOD_HEALTH' : 'CHAIN_NOT_VERIFIED';
      bump(excluded, why, list.length);
      continue;
    }
    for (const [why, n] of Object.entries(got.dropped)) bump(excluded, why, n);
    const fitByRank = new Map(got.rows.map((r) => [r.rank, r.fit]));
    const kept = input.filter((r) => fitByRank.has(r.rank));
    if (kept.length > fileRowCap) bump(excluded, 'FILE_CAP', kept.length - fileRowCap);
    kept.slice(0, fileRowCap).forEach((r, i) => {
      const f = fitByRank.get(r.rank);
      bump(fit, f);
      pairs[key] ??= Object.fromEntries(FITS.map((x) => [x, 0]));
      bump(pairs[key], f);
      const { provider: _provider, ...row } = r;
      rows.push({ ...row, rank: i + 1 });
    });
  }
  const file = buildFeedFile({
    provider: 'ALIEXPRESS',
    api: FEED_API,
    terms: { checkedAt: termsCheckedAt, displayFields: DISPLAY_FIELDS },
    generatedAt: fetchedAt,
    rows,
  });
  return { file, stats: { rows: rows.length, fit, excluded, pairs } };
}

export function parseArgs(argv) {
  const a = { input: DEFAULT_INPUT, outDir: join(ROOT, '_workspace', 'feed-trial'), seedDir: join(ROOT, 'server', 'seed'), asOf: null, fetchedAt: null, termsCheckedAt: null, bad: null };
  const names = { '--input': 'input', '--out-dir': 'outDir', '--seed-dir': 'seedDir', '--as-of': 'asOf', '--fetched-at': 'fetchedAt', '--terms-checked-at': 'termsCheckedAt' };
  for (let i = 0; i < argv.length; i += 2) {
    const key = names[argv[i]];
    const v = argv[i + 1];
    if (!key || typeof v !== 'string' || v === '' || v.startsWith('--')) {
      a.bad = `인자 오류: ${argv[i]}`;
      break;
    }
    a[key] = ['input', 'outDir', 'seedDir'].includes(key) ? resolve(v) : v;
  }
  if (!a.bad && !a.fetchedAt) a.bad = '--fetched-at 필요(수집 시각, 예: 2026-01-01T09:00:00+09:00)';
  return a;
}

async function loadServerDefault() {
  const dist = (...p) => join(ROOT, 'server', 'dist', ...p);
  const files = [dist('engine', 'index.js'), dist('seed', 'read.js'), dist('seed', 'lint.js'), dist('engine', 'feed-types.js'), dist('prerender', 'product-feed.js')];
  if (!files.every((f) => existsSync(f))) return null;
  const [engine, read, lint, types, loader] = await Promise.all(files.map((f) => import(pathToFileURL(f).href)));
  if (typeof engine.selectFeedCatalog !== 'function') return null;
  return { engine, readSeedDir: read.readSeedDir, lintText: lint.lintText, fileRowCap: types.FEED_FILE_ROW_CAP, parseFeedTime: types.parseFeedInstant, parseProductFeed: loader.parseProductFeed };
}

export async function main(argv = process.argv.slice(2), io = { stdout: (l) => process.stdout.write(`${l}\n`), stderr: (l) => process.stderr.write(`${l}\n`) }, deps = {}) {
  const say = (l) => io.stdout(`candidates-to-feed: ${l}`);
  const stop = (code, why) => {
    io.stderr(`candidates-to-feed: ${why}`);
    return code;
  };
  const args = parseArgs(argv);
  if (args.bad) return stop(2, args.bad);
  const blocked = outDirProblem(args.outDir);
  if (blocked) return stop(5, blocked);
  const srv = await (deps.loadServer ?? loadServerDefault)();
  if (!srv) return stop(2, 'server/dist 없음·옛 빌드 — npm run build -w server 먼저');
  const at = srv.parseFeedTime(args.fetchedAt);
  if (at === null) return stop(2, '--fetched-at 은 ISO 시각(초·오프셋 포함)');
  if (!existsSync(args.input)) return stop(2, '입력 파일 없음');
  const candidates = JSON.parse(readFileSync(args.input, 'utf8'));
  const asOf = args.asOf ?? seoulIsoOf(at).slice(0, 10);
  const { file, stats } = convertCandidates({ candidates, seed: srv.readSeedDir(args.seedDir), srv, asOf, fetchedAt: args.fetchedAt, termsCheckedAt: args.termsCheckedAt });
  // 로더 형식 검사 — 약관 확인일이 비면 그 한 칸만 메모리에서 채워 나머지를 검사한다(파일에는 null 그대로).
  const probe = file.terms.checkedAt === null ? { ...file, terms: { ...file.terms, checkedAt: asOf } } : file;
  srv.parseProductFeed(probe, 'ALIEXPRESS', { nowMs: at });
  mkdirSync(args.outDir, { recursive: true });
  const again = outDirProblem(args.outDir); // 만든 뒤 실제 경로로 한 번 더
  if (again) return stop(5, again);
  const out = join(args.outDir, 'aliexpress.json');
  // 대상 파일이 링크면 운영 피드 폴더로 새어 나갈 수 있다 — 심볼릭·하드 링크는 쓰지 않는다.
  const st = lstatSync(out, { throwIfNoEntry: false });
  if (st && (!st.isFile() || st.nlink > 1)) return stop(5, '출력 파일이 링크이거나 일반 파일이 아니다');
  writeFileSync(out, `${JSON.stringify(file, null, 2)}\n`);
  for (const [key, v] of Object.entries(stats.pairs)) say(`${key} 행 ${FITS.reduce((s, f) => s + v[f], 0)} (${FITS.map((f) => `${f} ${v[f]}`).join(' · ')})`);
  say(`합계 ${stats.rows}행 (${FITS.map((f) => `${f} ${stats.fit[f]}`).join(' · ')})`);
  say(`제외(동물×상품) ${Object.entries(stats.excluded).map(([k, n]) => `${k} ${n}`).join(' · ') || '0'}`);
  if (file.terms.checkedAt === null) say('terms.checkedAt 비어 있음 — 로더가 거부한다(약관 확인일을 받아 --terms-checked-at 으로 다시 실행)');
  say(`출력 → ${out}`);
  return 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = await main();
}
