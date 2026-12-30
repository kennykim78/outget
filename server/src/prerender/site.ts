// 사이트 빌드(메모리) — 시드 묶음 + client/dist/index.html 템플릿 → 파일 목록. 디스크 쓰기는 F3 cli.ts.
//   결정론: 같은 입력이면 같은 바이트(빌드 시각·난수 없음, D19). seedDigest 는 호출부가 계산해 넘긴다(lane E 계약).
import { renderCompare } from './pages/compare.js';
import { createHash } from 'node:crypto';
import { ALI_AFFILIATE_GATE,
  encodeWsPage,
  feedVariantFile,
  isWsFeedData,
  toWsPageV1,
  type AffiliateCodes,
  type FeedLiveStage,
  type PublicCatalog,
  type PublicFeedBlock,
  type PublicFeedRailCard,
  type RouteKind,
  type SeedBundle,
  type SetPickRec,
  type WsFeedData,
  type WsLayer,
  type WsPageData,
} from '../engine/index.js';
import { feedAliItems, FEED_MANIFEST_FILE, buildFeedOutputs, type FeedOutput, type ProductFeedInput } from './feed-out.js';
import type { PageFeed } from './pages/feed.js';
import { jsonForScript } from './html.js';
import { projectSite, type SiteModel } from './project.js';
import { planRoutes, type RoutePlan } from './routes.js';
import { PRIVACY_POLICY, privacyPagePublished, withGaNotice, type PrivacyPolicy } from './privacy-content.js';
import { buildRobots } from './robots.js';
import { buildSitemap, normalizeOrigin } from './sitemap.js';
import { injectTemplate } from './template.js';
import { COLOR_SCHEME_META, type PageContext, type RenderedPage } from './pages/common.js';
import { renderCredits, renderFamily, renderHome, renderNotFound, renderPick, renderPrivacy, renderSave, renderSupplies, renderSupplyItem, renderVet } from './pages/misc.js';
import { renderSetupPage, renderTipsPage, renderTypePage } from './pages/type.js';
import { renderItemList, renderSearch, renderSetBuy, renderSetDetail } from './pages/set.js';
import { ALI_NOTE_MARK, aliNoteLine } from './pages/offer.js';
import { attachProductOffers, projectSets } from './sets.js';

export interface BuildSiteOptions {
  /** client/dist/index.html 원문(마커 2개). */
  template: string;
  /** SITE_ORIGIN(기본 http://localhost:3001, D7). */
  origin: string;
  /** 사이트 수준 색인 허용(WS_INDEXABLE=1). 기본 false → robots Disallow: /. */
  indexable?: boolean;
  /** server/seed/*.json digest(lane E seedDigest 알고리즘). */
  seedDigest: string;
  /** 노출 기준일 YYYY-MM-DD(필수, M-1 검수 나이). CLI --now. 산출물에는 쓰지 않는다. */
  asOf: string;
  /** 자산 이름 → 정제된 인라인 SVG(mascot.ts loadMascots). 없으면 마스코트 없이 렌더. */
  mascots?: ReadonlyMap<string, string>;
  /** /vet 지도 레이아웃 예약(G-4): 빌드 시 지도 키가 "있는지"만. 키 값은 받지도 싣지도 않는다. 기본 false(목록 전용). */
  vetMap?: boolean;
  /**
   * ws-data 와이어 버전(기본 2 = engine/ws-wire encodeWsPage — searchLinks 제거·출처 표, 제휴 링크가 있는 페이지는 3).
   *   1 = 구 형식(engine/ws-wire toWsPageV1 — 메모리 객체에서 SEARCH 링크의 kind 키만 뺀 것, 273). 제휴 꺼짐이면 제휴 코드 이전 v1 바이트와 같다
   *   (fixtures/affiliate/off-baseline-v1.sha256.json). 메모리 객체 그대로가 아니다 — 259 의 kind:'SEARCH' 는 v1 에 싣지 않는다.
   *   1 은 구·신 빌드 대조 테스트와 긴급 롤백용 — ws-data 밖 HTML 바이트는 두 값에서 같다.
   */
  wsDataWire?: 1 | 2;
  /**
   * 259 제휴 링크 맵(검색어 → 공급자 코드, prerender/affiliate.ts toAffiliateLinkMap). 없으면 꺼짐 — 산출물은 제휴 코드 이전과 바이트 동일.
   *   cli.ts 는 게이트(affiliateGate)가 켜졌을 때만 넘긴다. 링크 href·고지에만 쓰이고 노출·순서에는 영향 0(불변식 ③).
   *   와이어: 제휴 링크가 있는 페이지만 v3(aff), 나머지는 v2 그대로.
   */
  affiliate?: ReadonlyMap<string, AffiliateCodes>;
  /**
   * 운영 빌드(NODE_ENV=production 프리렌더, cli.ts)면 true → manifest.mode 'production'. 기본 false('development').
   *   compliance C9-PRIVACY 가 이 값으로 /privacy 자리표시({{KENNY:})를 FAIL(운영)·WARN(개발)으로 가른다 — 'development' 가 아니면 운영으로 본다.
   */
  production?: boolean;
  /** 처리방침 데이터(테스트 주입용 — 기본 privacy-content.ts PRIVACY_POLICY). 294: 운영 빌드에서 자리표시가 남았으면 /privacy 를 내보내지 않는다. */
  privacyPolicy?: PrivacyPolicy;
  /** GA4 켜짐(cli.ts: WS_GA_ID 형식 일치)이면 처리방침에 방문 통계 문구. 없으면 산출물 불변. */
  analytics?: boolean;
  /**
   * 362 N6·N7 상품 피드(cli.ts 는 productFeedGate 가 켜졌을 때만 넘긴다). 없으면 피드 산출물 0 — 나머지 파일 바이트 불변.
   *   피드는 ws-data 에 싣지 않는다(C1) — 정적 JSON {slug}/feed/{item}(.noprice).json + feed-manifest.json(feed-out.ts).
   */
  productFeed?: ProductFeedInput;
  /** 01 plan D6(S4): 데모 픽스처 피드로 만든 비운영 빌드 → manifest.demoFixture true(compliance C10-FIXTURE 가 운영 dist 에서 FAIL). 기본 키 없음(바이트 불변). */
  demoFixture?: boolean;
  /**
   * S7 set-picks.json(validate SP00~SP08 통과분, cli.ts setPicksOf). 없으면 빈 목록 — 세트 상세는 그대로(빈자리 + 참고 범위),
   *   구매 목록 라우트 0(서명 전). 기본 세트 화면은 피드 없이 그리고, 피드로 채운 화면은 변형 파일에만 둔다.
   */
  setPicks?: readonly SetPickRec[];
  /**
   * 승인 완비로 켜진 게이트 판매처(TEMU 등)와 고지 문안(cli.ts 가 shops/offer-shops.ts loadEnabledOfferShops 로 계산).
   *   없음 = 전부 꺼짐 — 시드 offers 에 게이트 몰이 있어도 숨기고 고지 DOM 도 0(산출물 바이트 불변).
   */
  enabledOfferShops?: { shops: readonly string[]; disclosures: Readonly<Record<string, string>> };
}

/** 294: /privacy 비노출 빌드의 #root 표식 — 클라이언트(client/src/app/privacyPage.ts)가 푸터·L8 처리방침 링크를 숨긴다. */
export const PRIVACY_OFF_ATTR = 'data-ws-privacy';
export const PRIVACY_OFF_VALUE = 'off';

export interface ManifestRoute {
  path: string;
  file: string;
  kind: RouteKind;
  indexable: boolean;
  typeId?: string;
  family?: string;
  itemId?: string;
  productId?: string;
  region?: string;
  bundleId?: string;
  layer?: Exclude<WsLayer, null>;
}

export interface PrerenderManifest {
  v: 1;
  seedDigest: string;
  indexable: boolean;
  /** 빌드 모드(계획 86 P11, compliance C9-PRIVACY). */
  mode: 'production' | 'development';
  /** 294: /privacy 를 내보내지 않은 빌드만 false(내보낸 빌드는 키 없음 — 기존 manifest 바이트 그대로). 기동 검사(config/env.ts)·compliance C9 가 읽는다. */
  privacyPage?: false;
  /** 01 plan D6: 데모 픽스처 빌드만 true(그 밖은 키 없음). */
  demoFixture?: true;
  routes: ManifestRoute[];
}

export interface BuiltPage {
  route: RoutePlan;
  html: string;
  data: WsPageData;
  /** HTML 에 실린 ws-data JSON(와이어, 기본 v2) 바이트 수(F3 가 ≤ 32KB 단언). data 는 메모리(v1) 객체. */
  wsDataBytes: number;
}

export interface SiteBuild {
  model: SiteModel;
  routes: RoutePlan[];
  pages: BuiltPage[];
  manifest: PrerenderManifest;
  catalog: PublicCatalog;
  catalogFile: string;
  /** dist 상대 경로 → 내용(UTF-8). 페이지·sitemap.xml·robots.txt·prerender-manifest.json·카탈로그. */
  files: Map<string, string>;
  /** 294: /privacy 를 내보냈는가(privacy-content.ts privacyPagePublished). */
  privacyPage: boolean;
  /** 362 N6 홈 B 레일 피드 카드(타입 id → 품목당 1장, D-2). 피드 꺼짐이면 빈 Map. 마크업·ws-data 는 feedPages(1.5KB 예산 뒤 목록). */
  feedRail: Map<string, PublicFeedRailCard[]>;
  /**
   * 362 N9 피드 HTML 변형(dist {dir}/index.feed.html · index.feed-noprice.html). 기본 파일(pages)은 피드 없음 그대로.
   *   대상: 피드 블록이 1개 이상인 타입의 TYPE 라우트 전부(홈 B 레일·L4/L5/L7 — 같은 main) + 문서 요구사항 중 블록이 있는 /supplies/{item}/{type}. 홈 A(/·/save·/pick)는 상품 구역 껍데기 + data.feed.home. 그 밖 라우트는 변형 0.
   */
  feedPages: BuiltFeedPage[];
}

export interface BuiltFeedPage extends BuiltPage {
  stage: FeedLiveStage;
  /** 변형 파일(dist 상대). 기본 파일은 route.file. */
  file: string;
}

/** 이 라우트의 피드 변형 입력(없으면 null — 변형 파일 0). */
function pageFeedFor(page: BuiltPage, feed: FeedOutput, stage: FeedLiveStage, feedSets: SiteModel['sets']): PageFeed | null {
  const { route } = page;
  // 홈 A 를 그리는 세 라우트(본문 공유, misc.ts homeParts) — 상품 구역의 탭 정보만, 블록·카드 0.
  if (route.kind === 'HOME' || route.kind === 'SAVE' || route.kind === 'PICK') {
    const home = feed.home[stage];
    return home ? { blocks: new Map(), data: home } : null;
  }
  if (route.typeId === undefined) return null;
  const tf = feed.types.get(route.typeId);
  const data = tf?.data[stage];
  if (!tf || !data) return null;
  if (route.kind === 'SET_DETAIL' || route.kind === 'SET_BUY') {
    // 상품은 정적 본문에만 싣는다 — ws-data 에는 단계·신선도·확인일만(목록·카드·가격 0).
    const view = feedSets?.get(route.typeId)?.find((s) => s.bundle.id === route.bundleId)?.view;
    if (!view) return null;
    const listed = new Set([...data.items, ...data.all]);
    const linked = route.kind === 'SET_DETAIL' && view.items.some((it) => !it.picked && listed.has(it.supplyItemId));
    if (view.feedFreshMs === null && !linked) return null;
    // 세트가 쓴 행의 신선도(feedFreshAt)는 타입 데이터와 같은 피드 전체 기준이다.
    return { blocks: new Map(), data: { v: 1, stage, freshMs: data.freshMs, ...(stage === 'full' ? { priceCheckedOn: data.priceCheckedOn } : {}), items: [], all: [], rail: [] }, listed };
  }
  const blockOf = (id: string) => tf.blocks.get(id)?.[stage];
  if (route.kind === 'TYPE') {
    const blocks = new Map<string, PublicFeedBlock>();
    for (const id of data.items) {
      const b = blockOf(id);
      if (b) blocks.set(id, b);
    }
    return { blocks, data };
  }
  if (route.kind === 'SUPPLY_ITEM_TYPE' && route.itemId !== undefined) {
    // 387: supplyItemTypeData 가 기본 문서에 실은 결과를 그대로 사용한다(대안·케이지·호환 대상 중복 계산 0).
    const included = new Set(page.data.data.requirements.map((r) => r.supplyItemId));
    const blocks = new Map<string, PublicFeedBlock>();
    for (const id of data.items) {
      const b = blockOf(id);
      if (included.has(id) && b) blocks.set(id, b);
    }
    const all = data.all.filter((id) => included.has(id));
    if (blocks.size === 0 && all.length === 0) return null;
    const items = [...blocks.keys()];
    const ali = feedAliItems(data.ali ?? [], data.aliOnly ?? [], new Set([...items, ...all]));
    const sit: WsFeedData =
      stage === 'full' && data.priceCheckedOn !== undefined
        ? { v: 1, stage, freshMs: data.freshMs, priceCheckedOn: data.priceCheckedOn, items, all, rail: [], ...ali }
        : { v: 1, stage, freshMs: data.freshMs, items, all, rail: [], ...ali };
    return { blocks, data: sit };
  }
  return null;
}

function render(m: SiteModel, ctx: PageContext, policy: PrivacyPolicy): RenderedPage {
  const r = ctx.route;
  const typeOf = () => {
    const t = m.types.find((x) => x.id === r.typeId);
    if (!t) throw new Error(`site: 노출 타입 ${r.typeId} 없음(${r.path})`);
    return t;
  };
  switch (r.kind) {
    case 'HOME':
      return renderHome(m, ctx);
    case 'FAMILY':
      return renderFamily(m, ctx);
    case 'TYPE':
      return renderTypePage(m, ctx, typeOf());
    case 'SETUP':
      return renderSetupPage(m, ctx, typeOf());
    case 'TIPS':
      return renderTipsPage(m, ctx, typeOf());
    case 'SUPPLIES':
      return renderSupplies(m, ctx);
    case 'SUPPLY_ITEM':
    case 'SUPPLY_ITEM_TYPE':
      return renderSupplyItem(m, ctx);
    case 'VET':
    case 'VET_REGION':
      return renderVet(m, ctx);
    case 'COMPARE':
      return renderCompare(m, ctx);
    case 'CREDITS':
      return renderCredits(m, ctx);
    case 'PRIVACY':
      return renderPrivacy(m, ctx, policy);
    case 'SAVE':
      return renderSave(m, ctx);
    case 'PICK':
      return renderPick(m, ctx);
    case 'SET_DETAIL':
      return renderSetDetail(m, ctx);
    case 'SET_BUY':
      return renderSetBuy(m, ctx);
    case 'ITEM_LIST':
      return renderItemList(m, ctx);
    case 'SEARCH':
      return renderSearch(m, ctx);
    case 'NOT_FOUND':
      return renderNotFound(m, ctx);
  }
}

function manifestRoute(r: RoutePlan): ManifestRoute {
  const out: ManifestRoute = { path: r.path, file: r.file, kind: r.kind, indexable: r.indexable };
  if (r.typeId !== undefined) out.typeId = r.typeId;
  if (r.family !== undefined) out.family = r.family;
  if (r.itemId !== undefined) out.itemId = r.itemId;
  if (r.productId !== undefined) out.productId = r.productId;
  if (r.region !== undefined) out.region = r.region;
  if (r.bundleId !== undefined) out.bundleId = r.bundleId;
  if (r.layer) out.layer = r.layer;
  return out;
}

export function buildSite(seed: SeedBundle, opts: BuildSiteOptions): SiteBuild {
  if (!/^[0-9a-f]{64}$/.test(opts.seedDigest)) throw new Error('site: seedDigest 는 sha256 hex 64자');
  const origin = normalizeOrigin(opts.origin);
  const siteIndexable = opts.indexable === true;
  const model = projectSite(seed, opts.asOf, opts.affiliate);
  const enabledShops = opts.enabledOfferShops?.shops ?? [];
  const ss = projectSets(seed, model, opts.asOf, opts.setPicks ?? [], enabledShops);
  if (enabledShops.length > 0) {
    const notes: Record<string, string> = {};
    for (const id of enabledShops) {
      const ko = opts.enabledOfferShops?.disclosures[id];
      if (ko) notes[id] = ko; // 고지 문안 없는 몰은 링크도 못 보이게 하려면 엔진 쪽 enabled 에서 빠져야 한다 — 로더가 둘을 같이 채운다
    }
    model.shopNotes = notes;
  }
  const aliNote = model.shopNotes?.[ALI_AFFILIATE_GATE];
  attachProductOffers(seed, model.types, opts.asOf, enabledShops, aliNote);
  model.sets = ss.sets;
  model.lists = ss.lists;
  const basePolicy = opts.privacyPolicy ?? PRIVACY_POLICY;
  const policy = opts.analytics ? withGaNotice(basePolicy) : basePolicy;
  const privacyPage = privacyPagePublished(opts.production === true, policy);
  // 피드로 채운 세트는 변형 파일에만 쓴다. model.sets 는 기본(피드 없음) 그대로 — 기본 파일·TYPE 변형 바이트 불변.
  const pfIn = opts.productFeed;
  const feedSets = pfIn
    ? projectSets(seed, model, opts.asOf, opts.setPicks ?? [], enabledShops, { rows: pfIn.rows, generatedAt: pfIn.generatedAt, buildAtMs: pfIn.buildAtMs, isTitleBanned: pfIn.isTitleBanned, fixture: opts.demoFixture === true }).sets
    : undefined;
  const buyableSets = new Set([...(feedSets ?? [])].flatMap(([typeId, list]) => list.filter((s) => s.buyable).map((s) => `${typeId}|${s.bundle.id}`)));
  const routes = planRoutes(model, { privacyPage, buyableSets });

  const catalog: PublicCatalog = { v: 1, seedDigest: opts.seedDigest, ...model.catalog };
  const catalogJson = `${JSON.stringify(catalog)}\n`;
  const sha8 = createHash('sha256').update(catalogJson, 'utf8').digest('hex').slice(0, 8);
  const catalogFile = `data/catalog.v1.${sha8}.json`;
  const catalogUrl = `/${catalogFile}`;
  const mascots: ReadonlyMap<string, string> = opts.mascots ?? new Map();
  const templateHasColorScheme = /<meta\s+name="color-scheme"/i.test(opts.template);

  const files = new Map<string, string>();
  const OG_DEFAULT_CARD = '/og-default.png'; // neutral brand card (mascot + name), client/public
  const renderOne = (route: RoutePlan, feed?: PageFeed, mdl: SiteModel = model): BuiltPage => {
    const ctx: PageContext = { origin, route, catalogUrl, mascots, vetMap: opts.vetMap === true, privacyPage };
    if (feed) ctx.feed = feed;
    // Only this route's own animal; other pages without a type get the neutral brand card, never a species photo (C6-IMG-SPECIES).
    const ogImage =
      route.path === '/' // the home page has no type: it uses the home explain scene
        ? model.types[0]?.homeScenes?.explainNeed?.asset
        : route.typeId
          ? model.types.find((t) => t.pub.id === route.typeId)?.pub.photos?.habitat?.asset
          : model.types.length > 0 ? OG_DEFAULT_CARD : undefined;
    if (ogImage) ctx.ogImage = ogImage;
    const p = render(mdl, ctx, policy);
    const json = jsonForScript(opts.wsDataWire === 1 ? toWsPageV1(p.data) : encodeWsPage(p.data));
    const html = injectTemplate(opts.template, {
      head: templateHasColorScheme ? p.head.replace(`${COLOR_SCHEME_META}\n`, '') : p.head,
      // 알리 제휴 링크가 실린 화면(링크 옆 고지가 나온 화면)만 푸터에도 고지(© 바로 앞, 고지 F 자리). 그 밖은 body 그대로.
      body: aliNote && p.body.includes(ALI_NOTE_MARK) && !p.body.slice(p.body.lastIndexOf('<footer')).includes(ALI_NOTE_MARK) ? p.body.replace('<p class="ws-footer-copy">', () => `${aliNoteLine(aliNote)}\n<p class="ws-footer-copy">`) : p.body,
      rootAttrs: privacyPage ? { 'data-ws-prerendered': '1' } : { 'data-ws-prerendered': '1', [PRIVACY_OFF_ATTR]: PRIVACY_OFF_VALUE },
      afterRoot: `<script id="ws-data" type="application/json">${json}</script>`,
    });
    return { route, html, data: p.data, wsDataBytes: Buffer.byteLength(json, 'utf8') };
  };
  const pages: BuiltPage[] = routes.map((route) => {
    const b = renderOne(route);
    files.set(route.file, b.html);
    return b;
  });

  const manifest: PrerenderManifest = {
    v: 1,
    seedDigest: opts.seedDigest,
    indexable: siteIndexable,
    mode: opts.production === true ? 'production' : 'development',
    ...(privacyPage ? {} : { privacyPage: false as const }),
    ...(opts.demoFixture === true && opts.production !== true ? { demoFixture: true as const } : {}),
    routes: routes.map(manifestRoute),
  };
  files.set(
    'sitemap.xml',
    buildSitemap(
      origin,
      routes.filter((r) => r.indexable).map((r) => ({ path: r.path, lastmod: opts.asOf })), // #115: build date, not the review date
    ),
  );
  files.set('robots.txt', buildRobots({ indexable: siteIndexable, origin }));
  files.set('prerender-manifest.json', `${JSON.stringify(manifest, null, 2)}\n`);
  files.set(catalogFile, catalogJson);
  let feedRail = new Map<string, PublicFeedRailCard[]>();
  const feedPages: BuiltFeedPage[] = [];
  if (opts.productFeed) {
    const feed = buildFeedOutputs(seed, model, opts.asOf, opts.productFeed);
    const put = (k: string, v: string): void => {
      if (files.has(k)) throw new Error(`site: 피드 산출물 경로 충돌 ${k}`);
      files.set(k, v);
    };
    for (const [k, v] of feed.files) put(k, v);
    feedRail = feed.rail;
    if (feed.manifest) {
      for (const stage of feed.stages) {
        for (const base of pages) {
          const { route } = base;
          const pf = pageFeedFor(base, feed, stage, feedSets);
          if (!pf) continue;
          const file = feedVariantFile(route.file, stage);
          if (file === null) throw new Error(`site: 피드 변형 파일 이름을 만들 수 없다 ${route.file}`);
          const isSet = route.kind === 'SET_DETAIL' || route.kind === 'SET_BUY';
          const b = renderOne(route, pf, isSet && feedSets ? { ...model, sets: feedSets } : model);
          const wire = b.data.data.feed;
          if (!isWsFeedData(wire)) throw new Error(`site: 피드 변형 ${file} data.feed 형식 위반`);
          put(file, b.html);
          feedPages.push({ ...b, stage, file });
          feed.manifest.pages[stage].push(file);
        }
        feed.manifest.pages[stage].sort();
      }
      put(FEED_MANIFEST_FILE, `${JSON.stringify(feed.manifest, null, 2)}\n`);
    }
  }
  return { model, routes, pages, manifest, catalog, catalogFile, files, privacyPage, feedRail, feedPages };
}
