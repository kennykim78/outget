// 1214 「전체 상품」 정적 JSON(불변식 3·7 개정 12/14) — {slug}/feed/{item}.all(.noprice).json. 선택은 selectFeedCatalog, 만료 단계·manifest·런타임 가드는 기존 피드 JSON 과 같다.
//   추천 영역(블록 JSON·ws-data·홈 레일·HTML 변형)에는 전체 목록 행이 닿지 않는다. 화면(클라) 배선 없음.
import express from 'express';
import request from 'supertest';
import { afterAll, describe, expect, it } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { buildSearchKeyword, createCatalog, FEED_EXCLUDED_CATEGORIES, isWsFeedData, resolveRequirement, type AnimalTypeRec, type PublicFeedCatalog, type PublicFeedRailCard } from '../engine/index.js';
import type { FeedRowIn } from '../engine/feed-types.js';
import { securityHeaders } from '../middleware/security-headers.js';
import { mountSpa } from '../middleware/spa.js';
import { FEED_WS_DATA_MAX_BYTES, feedWsDataBytes, fitWsFeed } from '../prerender/feed-out.js';
import { buildSite, type BuildSiteOptions, type SiteBuild } from '../prerender/site.js';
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
    expect(Object.keys(j.rows[0])).toEqual(['provider', 'title', 'url', 'imageUrl', 'price', 'fit', 'tooSmall']);
    expect(j.rows.map((r) => r.tooSmall)).toEqual([false, false, true]);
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

  it('−80h 는 noprice 만, −170h 는 0', () => {
    expect(catalogKeys(buildSite(seed, opts(GEN_MS + 80 * H)).files)).toEqual([NOPRICE]);
    expect(catalogKeys(buildSite(seed, opts(GEN_MS + 170 * H)).files)).toEqual([]);
  });
});

const WS_DATA_RE = /<script id="ws-data" type="application\/json">[\s\S]*?<\/script>/;
const feedOf = (b: SiteBuild, file: string) => b.feedPages.find((p) => p.file === file)?.data.data.feed;

describe('data.feed.all — 추천 0 + 전체 ≥1', () => {
  const b = buildSite(seed, opts(GEN_MS + H, [row('wheel', BELOW)]));

  it('전체 목록·manifest·HTML 변형만 더해지고 블록·레일 0, 기본 파일은 off 와 바이트 동일', () => {
    const added = [...b.files.keys()].filter((k) => !off.files.has(k));
    expect(added.filter((k) => k.endsWith('.json')).sort()).toEqual(['feed-manifest.json', FULL, NOPRICE]);
    expect(added).not.toContain('index.feed.html'); // 전부 미달이면 홈 A 상품 구역 없음
    for (const k of added.filter((x) => !x.endsWith('.json'))) expect(k).toMatch(/\/index\.feed(-noprice)?\.html$/);
    for (const [k, v] of off.files) expect(b.files.get(k), k).toBe(v);
    expect(b.feedRail.size).toBe(0);
  });

  it('TYPE·SIT 변형의 data.feed = items·rail 빈 배열 + all, 마크업은 타입 홈은 격자 자리 한 줄만 다르고 그 항목의 L4 는 상품 먼저·접힘 구조', () => {
    const want = { v: 1, stage: 'full', freshMs: GEN_MS, priceCheckedOn: '2026-11-23', items: [], all: ['wheel'], rail: [] };
    for (const f of ['hamster/golden/index.feed.html', 'hamster/golden/supplies/wheel/index.feed.html', 'supplies/wheel/hamster-golden/index.feed.html']) {
      expect(feedOf(b, f), f).toEqual(want);
      expect(isWsFeedData(feedOf(b, f))).toBe(true);
      const base = b.files.get(f.replace('index.feed.html', 'index.html')) as string;
      const variant = (b.files.get(f) as string).replace(WS_DATA_RE, '');
      if (!f.includes('wheel')) {
        // 타입 홈은 상품 격자 자리(읽는 중 줄) 한 줄만 다르다.
        const wait = /<p class="ws-t-body ws-muted ws-home-products-wait" role="status">[^<]*<\/p>\n?/;
        expect(variant, f).toMatch(wait);
        expect(variant.replace(wait, ''), f).toBe(base.replace(WS_DATA_RE, ''));
        continue;
      }
      // client SupplyLayer(listOn)와 같은 구조 — 설명·검수는 접힘(HTML 에 남는다), 전체 목록 행은 싣지 않는다.
      for (const fold of ['why', 'source']) {
        expect(variant, f).toContain(`<details class="ws-fold" data-ws-fold="${fold}">`);
        expect(base, f).not.toContain(`data-ws-fold="${fold}"`);
      }
      expect(variant, f).toContain('data-ws-part="why"');
      expect(variant, f).not.toContain(BELOW);
    }
    const m = JSON.parse(b.files.get('feed-manifest.json') as string);
    expect(m.pages.full).toContain('hamster/golden/index.feed.html');
  });

  it('noprice 쪽 data.feed 는 가격·확인일 키 0', () => {
    const pages = b.feedPages.filter((p) => p.stage === 'noprice');
    expect(pages.length).toBeGreaterThan(0);
    for (const p of pages) expect(JSON.stringify(p.data.data.feed), p.file).not.toMatch(/"price"|priceCheckedOn/);
    expect(feedOf(b, 'hamster/golden/index.feed-noprice.html')).toEqual({ v: 1, stage: 'noprice', freshMs: GEN_MS, items: [], all: ['wheel'], rail: [] });
  });

  it('추천이 있으면 all 은 items 를 포함하고 요구사항 순서, FOOD 0', () => {
    const on = buildSite(seed, opts(GEN_MS + H, [...ROWS, row('hideout', '햄스터 나무 은신처')]));
    const f = feedOf(on, 'hamster/golden/index.feed.html');
    const order = on.model.types.find((t) => t.id === G)!.requirements.map((r) => r.item.id);
    expect(f?.all).toEqual(order.filter((id) => id === 'wheel' || id === 'hideout'));
    for (const id of f?.items ?? []) expect(f?.all).toContain(id);
  });
});

describe('홈 A data.feed.home', () => {
  it('미달만 있는 품목·FOOD 는 빠지고 이름은 쓰인 품목만, noprice 는 가격 키 0', () => {
    const b = buildSite(seed, opts(GEN_MS + H, [...ROWS, row('hideout', '햄스터 나무 은신처')]));
    const f = feedOf(b, 'index.feed.html');
    expect(f?.home?.types.map((t) => t.typeId)).toEqual([G]);
    expect([...(f?.home?.types[0].all ?? [])].sort()).toEqual(['hideout', 'wheel']);
    expect(Object.keys(f?.home?.names ?? {}).sort()).toEqual(['hideout', 'wheel']);
    expect(isWsFeedData(f)).toBe(true);
    expect(JSON.stringify(feedOf(b, 'index.feed-noprice.html'))).not.toMatch(/"price"|priceCheckedOn/);
  });
});

describe('data.feed 없음', () => {
  const noFeed = (x: SiteBuild) => {
    expect(x.feedPages).toEqual([]);
    expect([...x.files.keys()].filter((k) => !off.files.has(k))).toEqual([]);
    for (const p of x.pages) expect(p.data.data.feed, p.route.path).toBeUndefined();
  };
  it('피드 꺼짐', () => noFeed(off));
  it('만료(−170h)', () => noFeed(buildSite(seed, opts(GEN_MS + 170 * H, [row('wheel', BELOW)]))));
  it('FOOD/HEALTH 행만', () => noFeed(buildSite(seed, opts(GEN_MS + H, [row('food', '햄스터 사료')]))));
  it('GENERAL_INFO 체인 행만', () => {
    const asOf = '2026-11-25';
    const robo = 'hamster-robo';
    const at = seed.animalTypes.find((a) => a.id === robo) as AnimalTypeRec;
    const r = resolveRequirement(cat, robo, 'wheel')!;
    const giOff = buildSite(seed, baseOptions(asOf));
    const x = buildSite(seed, {
      ...baseOptions(asOf),
      productFeed: { rows: [{ ...row('wheel', MET), animalTypeId: robo, keyword: buildSearchKeyword(at, r) }], generatedAt: GEN, buildAtMs: GEN_MS + H, isTitleBanned: () => false },
    });
    expect([...giOff.files.keys()].some((k) => k.startsWith('hamster/robo'))).toBe(true);
    expect(x.feedPages).toEqual([]);
    expect([...x.files.keys()].filter((k) => !giOff.files.has(k))).toEqual([]);
  });
});

describe('data.feed 예산(1.5KB)', () => {
  const card = (id: string): PublicFeedRailCard => ({
    supplyItemId: id,
    provider: 'COUPANG',
    title: '햄스터 '.repeat(20),
    url: 'https://link.coupang.com/a/Abcd12',
    imageUrl: null,
    verdict: 'OK',
    specValues: { diameterCm: 30 },
  });

  it('넘치면 레일 카드만 뒤에서 빠지고 items·all 은 그대로', () => {
    const ids = Array.from({ length: 12 }, (_, i) => `item-${i}`);
    const f = fitWsFeed('noprice', GEN_MS, '2026-11-23', ids, ids, ids.map(card));
    expect(f.items).toEqual(ids);
    expect(f.all).toEqual(ids);
    expect(f.rail.length).toBeGreaterThan(0);
    expect(f.rail.length).toBeLessThan(ids.length);
    expect(f.rail.map((c) => c.supplyItemId)).toEqual(ids.slice(0, f.rail.length));
    expect(feedWsDataBytes(f)).toBeLessThanOrEqual(FEED_WS_DATA_MAX_BYTES);
  });

  it('목록만으로 넘치면 잘라 내지 않고 빌드 실패', () => {
    const all = Array.from({ length: 60 }, (_, i) => `long-supply-item-id-${i}`);
    expect(() => fitWsFeed('full', GEN_MS, '2026-11-23', [], all, [])).toThrow(/품목 목록만으로/);
  });

  it('실시드 최악(모든 타입의 비 FOOD/HEALTH 품목 전부가 items·all)도 예산 안', () => {
    for (const t of off.model.types) {
      const ids = t.requirements.filter((r) => !FEED_EXCLUDED_CATEGORIES.includes(r.item.category)).map((r) => r.item.id);
      const f = { v: 1 as const, stage: 'full' as const, freshMs: GEN_MS, priceCheckedOn: '2026-11-23', items: ids, all: ids, rail: [] };
      expect(feedWsDataBytes(f), `${t.id} ${ids.length}품목`).toBeLessThanOrEqual(FEED_WS_DATA_MAX_BYTES);
    }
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
