#!/usr/bin/env node
// 세트 준비도 보고(S13) — 읽기 전용 CLI. 파일 쓰기 0 · 외부 호출 0 · 환경변수(키) 읽기 0.
//   세트(구성안)마다 두 가지를 따로 보고한다.
//     「화면 시연 가능」 = 세트 카드·상세 화면이 나온다(isBundleExposable 통과 — 빈자리는 검색 링크로 남는다).
//     「구매 가능 세트」 = 시연 가능 ∧ 모든 자리에 노출 판정을 통과한 실상품 ∧ 판매처 링크 ∧ 막힌 사유 0.
//   판정은 새로 만들지 않는다 — server/dist 엔진 resolveSetPicks(set-resolve)·isBundleExposable·isRequirementExposable 을 그대로 부른다.
//   막힌 사유: 픽 없음 · 픽 탈락(규격·검수·노출) · K3(사료·건강 실상품은 CURATED 만) · K4(알리 약관 checkedAt 없음) · 링크 없음 · 데모 예시 행.
//
//   사용: node scripts/set-readiness.mjs [--seed-dir dir] [--feed-dir dir] [--now YYYY-MM-DD] [--json]
//   선행: npm run build -w server (server/dist 필요, scripts/prerender.mjs 와 같은 컴파일 산출물 import 패턴)
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { seoulToday } from './lib/dates.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const FEED_EXCLUDED = ['FOOD', 'HEALTH'];
const DASH = '-';

/** 알리(ALIEXPRESS) 약관 확인일이 없으면 K4 로 막힌다. feeds = { ALIEXPRESS: {checkedAt, rows}, COUPANG: {...} } */
export function slotBlockers({ item, pickRows, picked, feeds }) {
  const out = [];
  const cat = item.category;
  if (FEED_EXCLUDED.includes(cat)) out.push('K3 사료·건강 품목은 검수된 실상품(CURATED)만 — 실상품 미확정');
  if (pickRows.length === 0) {
    out.push('픽 없음');
    return out;
  }
  if (pickRows.length > 1) out.push('픽 중복(자리당 1개)');
  const ref = pickRows[0].productRef ?? {};
  if (ref.kind === 'FEED' && ref.provider === 'ALIEXPRESS' && !feeds.ALIEXPRESS?.checkedAt) out.push('K4 알리 약관 checkedAt 없음');
  if (ref.kind === 'FEED' && FEED_EXCLUDED.includes(cat)) out.push('FEED 픽은 사료·건강 불가');
  if (!picked) {
    out.push('픽 탈락(규격·검수·노출 판정 미통과 또는 피드 행 없음)');
    return out;
  }
  if (picked.fixture) out.push('데모 예시 행');
  else if (!picked.link) out.push('판매처 링크 없음');
  if (picked.source === 'FEED' && picked.provider === 'ALIEXPRESS' && !feeds.ALIEXPRESS?.checkedAt && !out.some((x) => x.startsWith('K4'))) out.push('K4 알리 약관 checkedAt 없음');
  return out;
}

function readFeedMeta(feedDir) {
  const out = {};
  for (const [provider, file] of [['COUPANG', 'coupang.json'], ['ALIEXPRESS', 'aliexpress.json']]) {
    const p = join(feedDir, file);
    if (!existsSync(p)) {
      out[provider] = { present: false, checkedAt: null, rows: 0 };
      continue;
    }
    try {
      const j = JSON.parse(readFileSync(p, 'utf8'));
      out[provider] = { present: true, checkedAt: typeof j?.terms?.checkedAt === 'string' ? j.terms.checkedAt : null, rows: Array.isArray(j?.rows) ? j.rows.length : 0 };
    } catch {
      out[provider] = { present: true, checkedAt: null, rows: 0, broken: true };
    }
  }
  return out;
}

/** 순수 분석 — engine·시드·피드 메타를 받아 세트별 보고 객체를 만든다. 입력은 바꾸지 않는다. */
export function analyze({ engine, seed, picks, feeds, feedInput, asOf }) {
  const cat = engine.createCatalog(seed);
  const productById = new Map(seed.curatedProducts.map((p) => [p.id, p]));
  const sets = [];
  for (const bundle of seed.setupBundles) {
    const types = seed.animalTypes.filter((t) => t.careProfileId === bundle.careProfileId);
    const typeId = types.find((t) => t.status === 'ACTIVE')?.id ?? types[0]?.id ?? null;
    const rec = { bundleId: bundle.id, tier: bundle.tier, animalTypeId: typeId, review: `${bundle.reviewStatus}/${bundle.reviewerType}/${bundle.verifiedAt ?? DASH}`, skipped: null, demo: false, demoReasons: [], purchasable: false, slots: [], blockerCount: 0 };
    if (!engine.SET_TIERS.includes(bundle.tier)) {
      rec.skipped = '세트 카드 제외 등급(USED_MIX)';
      sets.push(rec);
      continue;
    }
    if (typeId === null) {
      rec.demoReasons.push('이 구성안의 CareProfile 에 연결된 AnimalType 없음');
      sets.push(rec);
      continue;
    }
    const view = engine.resolveSetPicks(cat, {
      bundle,
      animalTypeId: typeId,
      picks,
      products: seed.curatedProducts,
      feed: feedInput,
      asOf,
      buildAtMs: feedInput ? Date.now() : 0,
      isTitleBanned: engine.isTitleBanned,
    });
    rec.demo = view !== null;
    if (!rec.demo) {
      if (!(engine.isVerified(bundle) && engine.isFresh(bundle, asOf))) rec.demoReasons.push(`구성안 검수 미통과(${rec.review})`);
      const at = cat.animalTypes.get(typeId);
      if (!at || at.careProfileId !== bundle.careProfileId) rec.demoReasons.push('AnimalType·CareProfile 불일치');
      for (const id of bundle.itemIds) {
        const r = engine.resolveRequirement(cat, typeId, id);
        if (r === null) rec.demoReasons.push(`품목 ${id}: 요구사항 없음`);
        else if (!engine.isRequirementExposable(cat, r, asOf)) rec.demoReasons.push(`품목 ${id}: 체인 검수·유효기간 미통과`);
      }
      if (rec.demoReasons.length === 0) rec.demoReasons.push('노출 판정 미통과(원인 미분류)');
    }
    for (const itemId of bundle.itemIds) {
      const item = seed.supplyItems.find((x) => x.id === itemId) ?? { id: itemId, name: itemId, category: '?' };
      const pickRows = picks.filter((p) => p.bundleId === bundle.id && p.supplyItemId === itemId);
      const vItem = view?.items.find((x) => x.supplyItemId === itemId) ?? null;
      const picked = vItem?.picked ?? null;
      const ref = pickRows[0]?.productRef;
      const prod = ref?.kind === 'CURATED' ? productById.get(ref.id) : null;
      const blockers = slotBlockers({ item, pickRows, picked, feeds });
      rec.slots.push({
        itemId,
        itemName: item.name,
        category: item.category,
        pick: pickRows.length === 0 ? DASH : ref?.kind === 'CURATED' ? `CURATED:${ref.id}` : `FEED:${ref?.provider ?? '?'}`,
        shown: picked !== null,
        spec: picked ? (picked.badge === 'MEETS_MIN' ? '○ 기준 충족' : picked.badge === 'LISTED_UNKNOWN' ? '규격 미확인' : picked.badge === 'TOO_SMALL' ? '최소 크기 미달' : picked.badge === 'CHECK_NEEDED' ? '△ 규격 확인 필요' : '표기 규격 통과') : DASH,
        review: prod ? `${prod.reviewStatus}/${prod.reviewerType}${prod.status !== 'ACTIVE' ? `/${prod.status}` : ''}` : ref?.kind === 'FEED' ? '피드(검수 아님)' : DASH,
        link: picked ? (picked.link ? picked.link.shop : DASH) : DASH,
        candidates: vItem ? vItem.candidateTotal : 0,
        blockers,
      });
    }
    rec.blockerCount = rec.slots.reduce((n, s) => n + s.blockers.length, 0);
    rec.purchasable = rec.demo && rec.blockerCount === 0;
    sets.push(rec);
  }
  return sets;
}

const pad = (s, n) => {
  const t = String(s);
  // 한글 폭 2 근사
  let w = 0;
  for (const ch of t) w += ch.charCodeAt(0) > 0x2e80 ? 2 : 1;
  return t + ' '.repeat(Math.max(0, n - w));
};

export function renderText(sets, ctx) {
  const L = [];
  L.push(`세트 준비도 — 기준일 ${ctx.asOf} · 피드 약관 확인일 COUPANG=${ctx.feeds.COUPANG?.checkedAt ?? '없음'} ALIEXPRESS=${ctx.feeds.ALIEXPRESS?.checkedAt ?? '없음'} · 피드 행 ${ctx.feedRows} · 픽 ${ctx.pickCount}`);
  L.push('');
  L.push(`${pad('세트', 22)}${pad('등급', 10)}${pad('화면 시연', 10)}${pad('구매 가능 세트', 16)}막힌 사유 수`);
  for (const s of sets) {
    if (s.skipped) L.push(`${pad(s.bundleId, 22)}${pad(s.tier, 10)}${pad(DASH, 10)}${pad(DASH, 16)}${s.skipped}`);
    else L.push(`${pad(s.bundleId, 22)}${pad(s.tier, 10)}${pad(s.demo ? '가능' : '불가', 10)}${pad(s.purchasable ? '가능' : '아직', 16)}${s.blockerCount}`);
  }
  for (const s of sets) {
    if (s.skipped) continue;
    L.push('');
    L.push(`■ ${s.bundleId} (${s.tier}, ${s.review}) — 시연 ${s.demo ? '가능' : '불가'} · 구매 가능 세트 ${s.purchasable ? '가능' : '아직'}`);
    if (!s.demo) for (const r of s.demoReasons) L.push(`  ! 시연 불가 사유: ${r}`);
    if (s.slots.length === 0) continue;
    L.push(`  ${pad('품목', 22)}${pad('분류', 10)}${pad('픽', 24)}${pad('노출', 6)}${pad('규격', 16)}${pad('검수', 30)}${pad('링크', 12)}후보  막힌 사유`);
    for (const t of s.slots) {
      L.push(`  ${pad(t.itemName, 22)}${pad(t.category, 10)}${pad(t.pick, 24)}${pad(t.shown ? 'Y' : 'N', 6)}${pad(t.spec, 16)}${pad(t.review, 30)}${pad(t.link, 12)}${pad(t.candidates, 6)}${t.blockers.length ? t.blockers.join(' / ') : DASH}`);
    }
  }
  const demo = sets.filter((s) => s.demo).length;
  const buy = sets.filter((s) => s.purchasable).length;
  L.push('');
  L.push(`요약: 화면 시연 가능 ${demo}개 · 구매 가능 세트 ${buy}개 / 대상 ${sets.filter((s) => !s.skipped).length}개`);
  return L.join('\n');
}

function parseArgs(argv) {
  const a = { seedDir: join(ROOT, 'server', 'seed'), feedDir: join(ROOT, 'server', 'product-feed'), now: null, json: false };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
    if (k === '--json') a.json = true;
    else if ((k === '--seed-dir' || k === '--feed-dir' || k === '--now') && argv[i + 1] !== undefined) {
      const v = argv[++i];
      if (k === '--seed-dir') a.seedDir = resolve(v);
      else if (k === '--feed-dir') a.feedDir = resolve(v);
      else a.now = v;
    } else return null;
  }
  if (a.now !== null && !/^\d{4}-\d{2}-\d{2}$/.test(a.now)) return null;
  return a;
}

export async function main(argv, io = { stdout: (l) => console.log(l), stderr: (l) => console.error(l) }) {
  const args = parseArgs(argv);
  if (!args) {
    io.stderr('사용: node scripts/set-readiness.mjs [--seed-dir dir] [--feed-dir dir] [--now YYYY-MM-DD] [--json]');
    return 2;
  }
  const d = (rel) => join(ROOT, 'server', 'dist', rel);
  const need = ['engine/index.js', 'seed/read.js', 'seed/lint.js', 'seed/validate-setpicks.js', 'prerender/product-feed.js'].map(d);
  if (need.some((p) => !existsSync(p))) {
    io.stderr('server/dist 없음 — npm run build -w server 먼저');
    return 2;
  }
  const engine = await import(pathToFileURL(d('engine/index.js')).href);
  const { readSeedDirRaw, asSeedBundle } = await import(pathToFileURL(d('seed/read.js')).href);
  const { lintText } = await import(pathToFileURL(d('seed/lint.js')).href);
  const { setPicksOf } = await import(pathToFileURL(d('seed/validate-setpicks.js')).href);
  const pf = await import(pathToFileURL(d('prerender/product-feed.js')).href);

  const asOf = args.now ?? seoulToday();
  const { raw, signatures, setPicks } = readSeedDirRaw(args.seedDir);
  void signatures;
  const seed = asSeedBundle(raw);
  const picks = setPicksOf(setPicks);
  const feeds = readFeedMeta(args.feedDir);

  // 실제 피드 파일 행(있을 때만, 검증 통과분). 게이트(운영 전용)와 무관한 시뮬레이션이며 읽기만 한다.
  let feedInput = null;
  let feedRows = 0;
  try {
    const buildAtMs = Date.now();
    const files = pf.loadProductFeeds((name) => readFileSync(join(args.feedDir, name), 'utf8'), buildAtMs);
    const rows = pf.feedRowsOf(files);
    feedRows = rows.length;
    if (rows.length > 0) feedInput = { rows, generatedAt: pf.feedGeneratedAt(files), fixture: false };
  } catch (e) {
    io.stderr(`피드 로드 건너뜀: ${e.message}`);
  }

  const sets = analyze({ engine: { ...engine, isTitleBanned: (t) => lintText(t).length > 0 }, seed, picks, feeds, feedInput, asOf });
  if (args.json) io.stdout(JSON.stringify({ asOf, feeds, feedRows, pickCount: picks.length, sets }, null, 2));
  else io.stdout(renderText(sets, { asOf, feeds, feedRows, pickCount: picks.length }));
  return 0;
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  process.exitCode = await main(process.argv.slice(2));
}
