// Shared by the compliance.feed-output*.test.ts files. They are separate files so that vitest can run them in parallel.
// 362 N12 — 피드 있는 실제 프리렌더 산출물(변형 HTML·피드 JSON·feed-manifest)을 compliance 산출물 규칙
//   (scanOutputs·scanAffiliateOutputs)에 통과시키고, 변이(○ 배지·카드 표지 삭제·기본 파일 피드·noprice 가격·외부 img·수수료 키)는 FAIL 로 잡히는지 본다.
import { afterAll, expect } from 'vitest';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { buildSearchKeyword, createCatalog, resolveRequirement, type AnimalTypeRec, type SeedBundle } from '../../engine/index.js';
import type { FeedRowIn } from '../../engine/feed-types.js';
import { lintText } from '../../seed/lint.js';
import { buildSite } from '../../prerender/site.js';
import { SEED_FILES } from '../../seed/common.js';
import { realSeed } from './prerender-seed.js';
import { baseOptions } from './affiliate/baseline.js';

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..');
export const imp = async <T>(rel: string): Promise<T> => (await import(pathToFileURL(join(ROOT, ...rel.split('/'))).href)) as T;
export type Finding = { rule: string; severity: string; file: string; message: string };
export type Add = (rule: string, severity: string, file: string, line: number | null, message: string) => void;
export const out = await imp<{ scanOutputs: (o: Record<string, unknown>) => string }>('scripts/lib/rules-output.mjs');
export const aff = await imp<{
  scanAffiliateOutputs: (o: Record<string, unknown>) => void;
  FEED_LINK_RES: Record<string, RegExp>;
  FEED_IMG_HOSTS: Record<string, readonly string[]>;
}>('scripts/lib/rules-affiliate.mjs');
export const exm = await imp<{ computeExposure: (s: Record<string, unknown[]>, asOf: string) => unknown }>('scripts/lib/seed-exposure.mjs');
export const norm = await imp<{ loadBannedWords: (p: string) => unknown }>('scripts/lib/normalize.mjs');
export const BW = norm.loadBannedWords(join(ROOT, 'server', 'src', 'seed', 'banned-words.json'));

export const seed = realSeed();
export const cat = createCatalog(seed);
export const GEN = '2026-11-23T09:12:00+09:00';
export const GEN_MS = Date.UTC(2026, 10, 23, 0, 12, 0);
export const H = 3_600_000;
export const G = 'hamster-golden';
export const DIGEST = 'a'.repeat(64);
export const AS_OF = '2026-11-23'; // 9타입 전부 노출(compliance.tips-output 과 같은 기준일)
export const opt = () => ({ ...baseOptions(AS_OF), production: true, indexable: false }); // 처리방침 6값 없는 시험 빌드 — 비공개(C9-PRIVACY)

export function kw(t: string, i: string): string {
  const at = seed.animalTypes.find((a) => a.id === t) as AnimalTypeRec;
  const r = resolveRequirement(cat, t, i);
  if (!r) throw new Error(`no requirement ${t}/${i}`);
  return buildSearchKeyword(at, r);
}
let seq = 0;
export const row = (t: string, i: string, title: string): FeedRowIn => {
  seq += 1;
  return { provider: 'COUPANG', animalTypeId: t, supplyItemId: i, keyword: kw(t, i), rank: seq, title, url: `https://link.coupang.com/a/Mk${seq}x`, imageUrl: null, price: { amount: 12900, currency: 'KRW' }, fetchedAt: GEN };
};
export const ROWS: FeedRowIn[] = [row(G, 'wheel', '햄스터 쳇바퀴 30cm 통면'), row(G, 'wheel', '햄스터 쳇바퀴 32cm 통면'), row(G, 'hideout', '햄스터 나무 은신처'), row(G, 'wheel', '햄스터 쳇바퀴 20cm 통면')]; // 마지막 = 미달(전체 상품 JSON 에만)

export const temps: string[] = [];
afterAll(() => {
  for (const d of temps) rmSync(d, { recursive: true, force: true });
});
export const raw = (s: SeedBundle): Record<string, unknown[]> => Object.fromEntries(Object.keys(SEED_FILES).map((k) => [k, (s[k as keyof SeedBundle] ?? []) as unknown[]]));

export type Popular = { COUPANG: string[]; ALIEXPRESS: string[] };
// Building and writing the whole site takes longer than changing one page, so each distinct build is written once.
//   A case writes only the files it changes and puts the built bytes back afterwards. Every case still scans the full output.
export type Built = { root: string; files: ReadonlyMap<string, string> };
export const builds = new Map<string, Built>();
export function put(dist: string, rel: string, c: string): void {
  const abs = join(dist, ...rel.split('/'));
  mkdirSync(dirname(abs), { recursive: true });
  writeFileSync(abs, c);
}
export function built(buildAtMs: number, rows: FeedRowIn[], build?: Popular): Built {
  const key = JSON.stringify([buildAtMs, rows, build ?? null]);
  let hit = builds.get(key);
  if (hit === undefined) {
    const sorting = build ? { sorts: { COUPANG: 'S' }, popularSorts: build } : {};
    const { files } = buildSite(seed, { ...opt(), productFeed: { rows, generatedAt: GEN, buildAtMs, isTitleBanned: (t) => lintText(t).length > 0, ...sorting } });
    const root = mkdtempSync(join(tmpdir(), 'ws-362-'));
    temps.push(root);
    mkdirSync(join(root, 'server', 'src', 'privacy'), { recursive: true });
    writeFileSync(join(root, 'server', 'src', 'privacy', 'policy.ts'), readFileSync(join(ROOT, 'server', 'src', 'privacy', 'policy.ts')));
    for (const [rel, c] of files) put(join(root, 'dist'), rel, c);
    builds.set(key, (hit = { root, files: new Map(files) }));
  }
  return hit;
}
export function scanBuilt(buildAtMs: number, mutate: (files: Map<string, string>) => void = () => {}, inject: { build?: Popular; scan?: Popular; rows?: FeedRowIn[] } = {}): Finding[] {
  const { root, files: base } = built(buildAtMs, inject.rows ?? ROWS, inject.build);
  const files = new Map(base);
  mutate(files);
  const dist = join(root, 'dist');
  const changed = [...new Set([...base.keys(), ...files.keys()])].filter((rel) => files.get(rel) !== base.get(rel));
  const sync = (to: ReadonlyMap<string, string>): void => {
    for (const rel of changed) {
      const c = to.get(rel);
      if (c === undefined) rmSync(join(dist, ...rel.split('/')), { force: true });
      else put(dist, rel, c);
    }
  };
  try {
    sync(files);
    return scanDist(root, dist, inject.scan);
  } finally {
    sync(base);
  }
}
export function scanDist(root: string, dist: string, scan?: Popular): Finding[] {
  const findings: Finding[] = [];
  const add: Add = (rule, severity, file, _line, message) => findings.push({ rule, severity, file, message });
  const ex = exm.computeExposure(raw(seed), AS_OF);
  expect(out.scanOutputs({ root, dist, ex, digest: DIGEST, bw: BW, add, requireOutput: true, seed: raw(seed) })).toBe('RUN');
  aff.scanAffiliateOutputs({ root, dist, add, ...(scan ? { popularSorts: scan } : {}) });
  return findings.filter((f) => f.severity === 'FAIL');
}
export const edit = (path: string, f: (s: string) => string) => (files: Map<string, string>) => {
  const s = files.get(path);
  if (s === undefined) throw new Error(`no file ${path}`);
  const n = f(s);
  if (n === s) throw new Error(`mutation no-op ${path}`);
  files.set(path, n);
};
export const T_FULL = 'hamster/golden/supplies/wheel/index.feed.html';
export const T_NP = 'hamster/golden/supplies/wheel/index.feed-noprice.html';
export const HOME_FULL = 'index.feed.html';
