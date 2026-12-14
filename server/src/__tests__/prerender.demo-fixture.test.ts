// 01 plan D6(S4) — 데모 픽스처 피드 구분 + C10-FIXTURE.
//   픽스처 = server/product-feed/__fixture__/aliexpress.json(source FIXTURE·price null·imageUrl null·제목 「예시」).
//   읽는 조건 WS_DEMO_FIXTURE=1 ∧ NODE_ENV≠production. production 에서 켜면 cli exit 2(시드·파일 읽기 전).
//   불변식 3: 픽스처도 selectFeedRows(실제 피드와 같은 경로)를 지난다 — 규격 규칙 있는 품목은 제목 허용 목록(399 R-1)에 「예시」가 없어 0행.
import { afterAll, describe, expect, it } from 'vitest';
import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createCatalog, selectFeedRows } from '../engine/index.js';
import { runPrerenderCli, type PrerenderIo } from '../prerender/cli.js';
import {
  DEFAULT_PRODUCT_FEED_DIR,
  FIXTURE_FEED_SUBDIR,
  demoFixtureGate,
  feedRowsOf,
  parseFixtureFeedText,
} from '../prerender/product-feed.js';
import { readSeedDirRaw, asSeedBundle } from '../seed/read.js';
import { lintText } from '../seed/lint.js';
import { SEED_DIR } from './fixtures/prerender-seed.js';
import { TEMPLATE } from './fixtures/affiliate/baseline.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
type Add = (rule: string, sev: string, file: string, line: number | null, msg: string) => void;
const out = (await import(pathToFileURL(join(ROOT, 'scripts', 'lib', 'rules-output.mjs')).href)) as {
  FIXTURE_FEED_FILE: string;
  fixtureNeedles: (root: string) => string[];
  checkFixtureOut: (o: { root: string; dist: string; m: unknown; all: string[]; add: Add }) => void;
};
const aff = (await import(pathToFileURL(join(ROOT, 'scripts', 'lib', 'rules-affiliate.mjs')).href)) as {
  FIXTURE_FEED_NAME: string;
  checkFixtureFeedFile: (rel: string, abs: string, add: Add, bw: unknown) => void;
};

const FIXTURE_PATH = join(DEFAULT_PRODUCT_FEED_DIR, FIXTURE_FEED_SUBDIR, 'aliexpress.json');
const FIXTURE_TEXT = readFileSync(FIXTURE_PATH, 'utf8');
const NOW_MS = Date.UTC(2026, 11, 14, 3, 0, 0);
const AS_OF = '2026-12-14'; // cp-dw-101 확인일(2026-12-14) 이상

const temps: string[] = [];
afterAll(() => {
  for (const d of temps) rmSync(d, { recursive: true, force: true });
});
const tmp = (p: string): string => {
  const d = mkdtempSync(join(tmpdir(), `ws-fixture-${p}-`));
  temps.push(d);
  return d;
};
function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
}
const mutate = (f: (o: Record<string, unknown> & { rows: Record<string, unknown>[] }) => void): string => {
  const o = JSON.parse(FIXTURE_TEXT);
  f(o);
  return JSON.stringify(o);
};

describe('픽스처 파일·파서', () => {
  it('경로 상수 3곳(서버·rules-output·rules-affiliate)이 같다', () => {
    expect(out.FIXTURE_FEED_FILE).toBe(`server/product-feed/${aff.FIXTURE_FEED_NAME}`);
    expect(join(ROOT, ...out.FIXTURE_FEED_FILE.split('/'))).toBe(FIXTURE_PATH);
  });
  it('디스크 픽스처: source FIXTURE·checkedAt null·모든 행 price·imageUrl null·제목 「예시」', () => {
    const o = JSON.parse(FIXTURE_TEXT);
    expect(o.source).toBe('FIXTURE');
    expect(o.terms.checkedAt).toBeNull();
    expect(o.rows.length).toBeGreaterThan(0);
    for (const r of o.rows) {
      expect(r.price).toBeNull();
      expect(r.imageUrl).toBeNull();
      expect(r.title).toContain('예시');
      expect(lintText(r.title)).toEqual([]);
    }
  });
  it('parseFixtureFeedText: 시각을 빌드 시각으로 옮기고 실제 피드 검사기를 통과', () => {
    const f = parseFixtureFeedText(FIXTURE_TEXT, NOW_MS);
    expect(f.generatedAt).toBe('2026-12-14T03:00:00Z');
    expect(f.terms.checkedAt).toBe('2026-12-14');
    expect(f.rows.every((r) => r.fetchedAt === '2026-12-14T03:00:00Z' && r.price === null)).toBe(true);
  });
  it.each([
    ['source OFFICIAL_API', (o: Record<string, unknown>) => void (o.source = 'OFFICIAL_API'), 'source'],
    ['checkedAt 값', (o: Record<string, unknown>) => void ((o.terms as Record<string, unknown>).checkedAt = '2026-12-01'), 'checkedAt'],
    ['price 값', (o: { rows: Record<string, unknown>[] }) => void (o.rows[0].price = { amount: 1000, currency: 'KRW' }), 'price'],
    ['imageUrl 값', (o: { rows: Record<string, unknown>[] }) => void (o.rows[0].imageUrl = 'https://ae01.alicdn.com/kf/x.jpg'), 'imageUrl'],
    ['제목 「예시」 없음', (o: { rows: Record<string, unknown>[] }) => void (o.rows[0].title = '햄스터 나무 은신처'), '예시'],
    ['링크 형태', (o: { rows: Record<string, unknown>[] }) => void (o.rows[0].url = 'https://example.com/x'), 'url'],
  ] as const)('거부: %s', (_n, f, word) => {
    expect(() => parseFixtureFeedText(mutate(f as never), NOW_MS)).toThrow(word);
  });
});

describe('게이트', () => {
  it('WS_DEMO_FIXTURE=1 ∧ 비운영만 켜짐, 운영이면 problem', () => {
    expect(demoFixtureGate({ WS_DEMO_FIXTURE: '1' }, false)).toEqual({ on: true, problem: null });
    expect(demoFixtureGate({ WS_DEMO_FIXTURE: '1' }, true).problem).toMatch(/production/);
    expect(demoFixtureGate({ WS_DEMO_FIXTURE: 'true' }, false)).toEqual({ on: false, problem: null });
    expect(demoFixtureGate({}, true)).toEqual({ on: false, problem: null });
  });
});

describe('노출 경로(불변식 3)', () => {
  const cat = createCatalog(asSeedBundle(readSeedDirRaw(SEED_DIR).raw));
  const rows = feedRowsOf([parseFixtureFeedText(FIXTURE_TEXT, NOW_MS)]);
  const sel = (item: string) =>
    selectFeedRows(cat, 'hamster-golden', item, rows, { asOf: AS_OF, buildAtMs: NOW_MS, generatedAt: '2026-12-14T03:00:00Z', isTitleBanned: (t) => lintText(t).length > 0 });
  it('규칙 0개 품목(hideout·chew) = △ 규격 확인 필요 행, 가격 없음', () => {
    for (const item of ['hideout', 'chew']) {
      const s = sel(item);
      expect(s?.badge, item).toBe('CHECK_NEEDED');
      expect(s?.rows.length, item).toBeGreaterThan(0);
      expect(s?.rows.every((r) => r.price === null && r.verdict === null)).toBe(true);
    }
  });
  it('규칙 있는 품목(wheel) = 제목 허용 목록 밖(「예시」) → 0행(픽스처도 표기 규격 통과를 우회하지 못한다)', () => {
    const s = sel('wheel');
    expect(s?.badge).toBe('LISTED_PASS');
    expect(s?.rows).toEqual([]);
  });
});

async function run(env: Record<string, string>, dist: string): Promise<{ code: number; err: string[] }> {
  writeFileSync(join(dist, 'index.html'), TEMPLATE);
  const err: string[] = [];
  const io: PrerenderIo = { stdout: () => undefined, stderr: (l) => err.push(l), env, today: () => AS_OF, nowMs: () => NOW_MS };
  const code = await runPrerenderCli(['--out', dist, '--seed-dir', SEED_DIR, '--product-feed-dir', DEFAULT_PRODUCT_FEED_DIR, '--now', AS_OF, '--allow-past-now'], io);
  return { code, err };
}

describe('CLI', () => {
  it('NODE_ENV=production + WS_DEMO_FIXTURE=1 → exit 2, 산출물 0', async () => {
    const dist = tmp('prod');
    const r = await run({ NODE_ENV: 'production', SITE_ORIGIN: 'https://withsmall.example', WS_DEMO_FIXTURE: '1' }, dist);
    expect(r.code).toBe(2);
    expect(r.err.join('\n')).toContain('WS_DEMO_FIXTURE');
    expect(walk(dist).map((f) => f.slice(dist.length + 1))).toEqual(['index.html']);
  });

  it('비운영 + WS_DEMO_FIXTURE=1 → 알리 고지 문안 Kenny 결정 전(364 §9 K2)이라 빌드가 멈춘다(조용히 빼지 않음, 산출물 0)', async () => {
    const on = tmp('on');
    const r = await run({ WS_DEMO_FIXTURE: '1' }, on);
    expect(r.code).not.toBe(0);
    expect(r.err.join('\n')).toContain('364 §9 K2');
    expect(walk(on).map((f) => f.slice(on.length + 1))).toEqual(['index.html']);
  }, 180_000);

  it('C10-FIXTURE 산출물: manifest.demoFixture·픽스처 url/title 있으면 FAIL, 꺼진 실제 빌드는 0건', async () => {
    const syn = tmp('syn');
    const row = JSON.parse(FIXTURE_TEXT).rows[0];
    writeFileSync(join(syn, 'prerender-manifest.json'), JSON.stringify({ demoFixture: true }));
    writeFileSync(join(syn, 'a.html'), `<a href="${row.url}">${row.title}</a>`);
    const hits: string[] = [];
    out.checkFixtureOut({ root: ROOT, dist: syn, m: { demoFixture: true }, all: walk(syn), add: (rule, sev, file) => hits.push(`${rule}|${sev}|${file.split('/').pop()}`) });
    expect(hits).toEqual(['C10-FIXTURE|FAIL|prerender-manifest.json', 'C10-FIXTURE|FAIL|a.html']);

    const off = tmp('off');
    expect((await run({}, off)).code).toBe(0);
    const m2 = JSON.parse(readFileSync(join(off, 'prerender-manifest.json'), 'utf8'));
    expect(Object.hasOwn(m2, 'demoFixture')).toBe(false);
    const hits2: string[] = [];
    out.checkFixtureOut({ root: ROOT, dist: off, m: m2, all: walk(off), add: (rule) => hits2.push(rule) });
    expect(hits2).toEqual([]);
  }, 180_000);
});

describe('C10-FIXTURE 소스(rules-affiliate checkFixtureFeedFile)', () => {
  const check = (text: string): string[] => {
    const d = tmp('src');
    const p = join(d, 'aliexpress.json');
    writeFileSync(p, text);
    const hits: string[] = [];
    aff.checkFixtureFeedFile('server/product-feed/__fixture__/aliexpress.json', p, (rule, _s, _f, _l, msg) => hits.push(`${rule} ${msg}`), null);
    return hits;
  };
  it('디스크 픽스처는 0건', () => {
    expect(check(FIXTURE_TEXT)).toEqual([]);
  });
  it('source·price·imageUrl·「예시」 위반은 FAIL', () => {
    expect(check(mutate((o) => void (o.source = 'OFFICIAL_API'))).join()).toContain('source');
    expect(check(mutate((o) => void (o.rows[0].price = { amount: 1, currency: 'KRW' }))).join()).toContain('price');
    expect(check(mutate((o) => void (o.rows[0].imageUrl = 'https://ae01.alicdn.com/kf/x.jpg'))).join()).toContain('imageUrl');
    expect(check(mutate((o) => void (o.rows[0].title = '햄스터 은신처'))).join()).toContain('예시');
  });
  it('산출물 바늘 = 픽스처 행 url·title', () => {
    const n = out.fixtureNeedles(ROOT);
    const o = JSON.parse(FIXTURE_TEXT);
    for (const r of o.rows) {
      expect(n).toContain(r.url);
      expect(n).toContain(r.title);
    }
  });
});
