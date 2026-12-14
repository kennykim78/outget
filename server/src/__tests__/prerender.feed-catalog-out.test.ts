// 1214 「전체 상품」 정적 JSON(불변식 3·7 개정 12/14) — {slug}/feed/{item}.all(.noprice).json. 선택은 selectFeedCatalog, 만료 단계·manifest·런타임 가드는 기존 피드 JSON 과 같다.
//   추천 영역(블록 JSON·ws-data·홈 레일·HTML 변형)에는 전체 목록 행이 닿지 않는다. 화면(클라) 배선 없음.
import express from 'express';
import request from 'supertest';
import { afterAll, describe, expect, it } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { buildSearchKeyword, createCatalog, resolveRequirement, type AnimalTypeRec, type PublicFeedCatalog } from '../engine/index.js';
import type { FeedRowIn } from '../engine/feed-types.js';
import { securityHeaders } from '../middleware/security-headers.js';
import { mountSpa } from '../middleware/spa.js';
import { buildSite, type BuildSiteOptions } from '../prerender/site.js';
import { lintText } from '../seed/lint.js';
import { realSeed } from './fixtures/prerender-seed.js';
import { REAL_AS_OF, baseOptions } from './fixtures/affiliate/baseline.js';

const seed = realSeed();
const cat = createCatalog(seed);
const GEN = '2026-11-23T09:12:00+09:00';
const GEN_MS = Date.UTC(2026, 10, 23, 0, 12, 0);
const H = 3_600_000;
const G = 'hamster-golden';

let seq = 0;
function row(i: string, title: string): FeedRowIn {
  seq += 1;
  const at = seed.animalTypes.find((a) => a.id === G) as AnimalTypeRec;
  const r = resolveRequirement(cat, G, i);
  if (!r) throw new Error(`no requirement ${i}`);
  return {
    provider: 'COUPANG',
    animalTypeId: G,
    supplyItemId: i,
    keyword: buildSearchKeyword(at, r),
    rank: seq,
    title,
    url: `https://link.coupang.com/a/Ct${seq}x`,
    imageUrl: null,
    price: { amount: 12900, currency: 'KRW' },
    fetchedAt: GEN,
  };
}

const BELOW = '햄스터 쳇바퀴 20cm 통면';
const MET = '햄스터 쳇바퀴 30cm 통면';
const UNKNOWN = '햄스터 쳇바퀴';
const CONTACT = '햄스터 쳇바퀴 30cm 통면 010-1234-5678';
const ROWS: FeedRowIn[] = [row('wheel', BELOW), row('wheel', UNKNOWN), row('wheel', MET), row('wheel', CONTACT), row('food', '햄스터 사료')];

const opts = (buildAtMs: number, rows = ROWS): BuildSiteOptions => ({
  ...baseOptions(REAL_AS_OF),
  productFeed: { rows, generatedAt: GEN, buildAtMs, isTitleBanned: (t) => lintText(t).length > 0 },
});
const FULL = 'hamster/golden/feed/wheel.all.json';
const NOPRICE = 'hamster/golden/feed/wheel.all.noprice.json';
const off = buildSite(seed, baseOptions(REAL_AS_OF));
const read = (files: Map<string, string>, f: string) => JSON.parse(files.get(f) as string) as PublicFeedCatalog;
const catalogKeys = (files: Map<string, string>) => [...files.keys()].filter((k) => /\.all(\.noprice)?\.json$/.test(k)).sort();

describe('전체 상품 JSON 산출', () => {
  const on = buildSite(seed, opts(GEN_MS + H));

  it('충족 > 미확인 > 미달 순, 미달도 남고 연락처 행은 없다. FOOD 0', () => {
    expect(catalogKeys(on.files)).toEqual([FULL, NOPRICE]);
    const j = read(on.files, FULL);
    expect(Object.keys(j)).toEqual(['v', 'typeId', 'supplyItemId', 'generalInfo', 'priceCheckedOn', 'rows']);
    expect(j).toMatchObject({ v: 1, typeId: G, supplyItemId: 'wheel', generalInfo: false, priceCheckedOn: '2026-11-23' });
    expect(j.rows.map((r) => [r.title, r.fit])).toEqual([[MET, 'MET'], [UNKNOWN, 'UNKNOWN'], [BELOW, 'BELOW']]);
    expect(Object.keys(j.rows[0])).toEqual(['provider', 'title', 'url', 'imageUrl', 'price', 'fit']);
    expect(on.files.get(FULL)).not.toMatch(/"rank"|"keyword"|"fetchedAt"|"dropped"|"verdict"|010-1234/);
  });

  it('noprice 변형은 가격·확인일 키 0, 행·순서는 같다', () => {
    expect(on.files.get(NOPRICE)).not.toMatch(/price|원/i);
    expect(read(on.files, NOPRICE).rows.map((r) => r.title)).toEqual(read(on.files, FULL).rows.map((r) => r.title));
  });

  it('manifest.variants 에 단계별로 실린다', () => {
    const m = JSON.parse(on.files.get('feed-manifest.json') as string);
    expect(m.variants.full).toContain(FULL);
    expect(m.variants.noprice).toContain(NOPRICE);
  });

  it('추천 영역(블록 JSON·HTML·홈 레일)에 미달·미확인 행 0', () => {
    for (const [k, v] of on.files) if (!catalogKeys(on.files).includes(k)) expect(v.includes(BELOW), k).toBe(false);
    expect(on.files.get('hamster/golden/feed/wheel.json')).not.toContain(`"title":"${UNKNOWN}"`);
    expect((on.feedRail.get(G) ?? []).map((c) => c.title)).toEqual([MET]);
  });

  it('미달 행만 있는 품목: 전체 목록만 — 블록·HTML 변형·레일 0, 나머지 파일은 off 와 바이트 동일', () => {
    const b = buildSite(seed, opts(GEN_MS + H, [row('wheel', BELOW)]));
    expect([...b.files.keys()].filter((k) => !off.files.has(k)).sort()).toEqual(['feed-manifest.json', FULL, NOPRICE]);
    for (const [k, v] of off.files) expect(b.files.get(k), k).toBe(v);
    expect(b.feedPages).toEqual([]);
    expect(b.feedRail.size).toBe(0);
  });

  it('−80h 는 noprice 만, −170h 는 0', () => {
    expect(catalogKeys(buildSite(seed, opts(GEN_MS + 80 * H)).files)).toEqual([NOPRICE]);
    expect(catalogKeys(buildSite(seed, opts(GEN_MS + 170 * H)).files)).toEqual([]);
  });
});

describe('런타임 만료(spa 가드) — 기존 피드 JSON 과 같은 규칙', () => {
  const temps: string[] = [];
  afterAll(() => {
    for (const d of temps) rmSync(d, { recursive: true, force: true });
  });
  const b = buildSite(seed, opts(GEN_MS + H));
  const dist = mkdtempSync(join(tmpdir(), 'ws-catalog-spa-'));
  temps.push(dist);
  for (const [rel, body] of b.files) {
    const abs = join(dist, ...rel.split('/'));
    mkdirSync(dirname(abs), { recursive: true });
    writeFileSync(abs, body);
  }
  const status = async (at: number, f: string, env: Record<string, string> = { WS_PRODUCT_FEED: 'public' }) => {
    const app = express();
    app.use(securityHeaders);
    mountSpa(app, { clientDist: dist, nowMs: () => at, env });
    return (await request(app).get(`/${f}`)).status;
  };

  it.each([
    [1, 200, 200],
    [80, 404, 200],
    [170, 404, 404],
  ])('+%ih → full %i · noprice %i', async (h, full, noprice) => {
    expect(await status(GEN_MS + h * H, FULL)).toBe(full);
    expect(await status(GEN_MS + h * H, NOPRICE)).toBe(noprice);
  });

  it('런타임 피드 꺼짐 → 404', async () => {
    expect(await status(GEN_MS + H, FULL, {})).toBe(404);
    expect(await status(GEN_MS + H, NOPRICE, {})).toBe(404);
  });
});
