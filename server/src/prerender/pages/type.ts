// 타입 홈 B(R4 시안 home_selected 톤 + PRD US-003 섹션 — 컨텍스트 헤더 + 지금·나중·처음 준비·규격·준비물·병원·저장) · 구성안(/setup)
//   · 레이어 L4/L5/L7(부모 페이지 + 레이어 본문, UX §2.2).
//   D18: ① 은 L3 이전 상태 — 숫자 없이 "필수 준비를 먼저 확인해요" + REQUIRED 항목 카드(neutral).
import { PICK_PATH, hasSpecStandard, SET_TIERS, FEED_EXCLUDED_CATEGORIES, pickTipList, chipSpecText, figureValueText, minSpecFigure, reasonLine, hasCompleteOptionLabels, isFieldOptionalForDisplay, optionLabel, splitLabel, visibleSpecFields, type MinSpecFigure, type PublicBundle, type PublicProduct, type PublicVet, type SetProductView, type WsPageData } from '../../engine/index.js';
import { affiliateDisclosureOn, renderableSearchLinks } from '../affiliate.js';
import { COPY, aliasWithParticle, formatCopy, objectParticle } from '../copy.js';
import { escapeAttr as a, escapeHtml as h } from '../html.js';
import type { RequirementModel, SiteModel, TipModel, TypeModel } from '../project.js';
import {
  LIKE_PLACEHOLDER,
  SCRIM,
  affNote,
  affiliateLink,
  allTypes,
  externalLink,
  hrefOf,
  glyphSpan,
  imageTile,
  layerClose,
  mainOpen,
  meetsBadge,
  navCurrent,
  photoTile,
  renderFooter,
  renderHead,
  renderHeader,
  ruleText,
  conditionLine,
  railSection,
  sortVets,
  specLine,
  wsData,
  yearMonth,
  type Crumb,
  type PageContext,
  type RenderedPage,
} from './common.js';
import { familyName } from './family.js';
import { goLink, priceLine } from './offer.js';
import { feedBlockL4, feedLinksOn, feedRailCard, feedRailLead, type PageFeed } from './feed.js';

const LINK_TEXT = { COUPANG: COPY.supplyLayer.findCoupang, NAVER: COPY.supplyLayer.findNaver } as const;

export function base(t: TypeModel): string {
  return `/${t.slug}`;
}

export function crumbsOf(t: TypeModel): Crumb[] {
  const out: Crumb[] = [{ name: COPY.site.name, path: '/' }];
  if (t.family) {
    out.push({ name: familyName(t.family), path: `/${t.family}` });
  }
  out.push({ name: t.pub.displayName, path: base(t) });
  return out;
}

type ItemOf = RequirementModel['item'];

/** 스펙22 §2.7 — li.ws-product > a > img|span.ws-tile, .ws-product-title, .ws-spec(비면 생략), .ws-badge(○ 기준 충족, R4-1). 가격·판매처 없음. */
/** brief = 홈 격자(규격 핵심 1개만 — client HomeB 와 같은 자름). */
function productCard(t: TypeModel, p: PublicProduct, item: ItemOf | undefined, brief = false): string {
  const img = p.imageAsset
    ? `<img src="${a(p.imageAsset)}" alt="${a(p.title)}" loading="lazy" decoding="async" width="160" height="160">`
    : imageTile(item?.glyph);
  const line = item ? specLine(item.specSchema, p.specValues) : '';
  const spec = brief ? line.split(' · ')[0] : line;
  return [
    `<li class="ws-product" data-ws-id="curatedProducts#${a(p.id)}">`,
    `<a href="${a(hrefOf(`${base(t)}/products/${p.id}`))}">`,
    img,
    `<span class="ws-product-title">${h(p.title)}</span>`,
    spec ? `<span class="ws-spec">${h(spec)}</span>` : '',
    `<span class="ws-product-foot">${meetsBadge()}</span>`,
    '</a>',
    LIKE_PLACEHOLDER,
    '</li>',
  ]
    .filter((x) => x !== '')
    .join('\n');
}

function itemFor(t: TypeModel, itemId: string): ItemOf | undefined {
  return t.requirements.find((r) => r.item.id === itemId)?.item;
}

/**
 * S8(05 spec §3.1·§4.1, D-S1·D-S3): 홈 B 세트 카드 = 노출 구성안 중 SET_TIERS(추천 → 가성비) 순, USED_MIX 제외.
 *   client home/HomeB.tsx homeSetBundles 와 같은 규칙. 세트 상세 라우트(routes.ts SET_DETAIL)는 같은 구성안마다 생긴다(sets.ts).
 */
export function homeSetBundles<B extends { tier: string }>(bundles: readonly B[]): B[] {
  return SET_TIERS.flatMap((tier) => bundles.filter((b) => b.tier === tier));
}

/** 세트에 담긴 상품이 있는 구성안만 hasItems 표지(홈 마크업·ws-data 공용). 없으면 같은 객체 → 바이트 불변. */
function bundlesWithItems(m: Pick<SiteModel, 'sets'>, t: TypeModel): TypeModel['bundles'] {
  const filled = new Set((m.sets?.get(t.id) ?? []).filter((s) => s.view.totals.filled > 0).map((s) => s.bundle.id));
  return t.bundles.map((b) => (filled.has(b.id) ? { ...b, hasItems: true as const } : b));
}

/** 구성안 카드 — client home/BundleCard.tsx 의 빈 저장소 출력(개수 = bundle.itemCount)과 같은 마크업. S8: 카드 전체가 세트 상세 링크. */
function bundleCard(t: TypeModel, b: TypeModel['bundles'][number]): string {
  return [
    `<li class="ws-bundle" data-ws-id="setupBundles#${a(b.id)}" data-ws-tier="${a(b.tier)}">`,
    `<a class="ws-bundle-link" href="${a(hrefOf(`${base(t)}/setup/${b.id}`))}">`,
    `<h3 class="ws-t-section">${h(b.name)}</h3>`,
    `<p class="ws-t-spec">${h(formatCopy(COPY.bundle.itemCount, { n: b.itemIds.length }))}</p>`,
    b.estimatedRangeText
      ? `<p class="ws-range ws-t-meta ws-muted">${h(b.estimatedRangeText)}</p><p class="ws-range-note ws-t-meta ws-muted">${h(COPY.setup.priceNote)}</p>`
      : '',
    '</a>',
    '</li>',
  ]
    .filter((x) => x !== '')
    .join('\n');
}

/** S8(05 spec §3.2, D-S14): 홈 B 컨텍스트 헤더 안 준비물 찾기 — JS 없이 GET /search?q=. client home/HomeSearch.tsx 와 같은 마크업. */
export const HOME_SEARCH_INPUT_ID = 'ws-home-search-q';
export function homeSearch(): string {
  return [
    `<form class="ws-home-search" role="search" action="/search" method="get">`,
    `<label class="ws-visually-hidden" for="${HOME_SEARCH_INPUT_ID}">${h(COPY.search.label)}</label>`,
    `<input id="${HOME_SEARCH_INPUT_ID}" class="ws-home-search-input" type="search" name="q" placeholder="${a(COPY.search.placeholder)}" maxlength="40" autocomplete="off">`,
    `<button type="submit" class="ws-btn ws-btn--outline">${h(COPY.search.submit)}</button>`,
    '</form>',
  ].join('');
}

/** 타입 페이지 ws-data 병원 상한(D16) — ws-data ≤ 32KB 유지. */
export const TYPE_VETS_MAX = 20;

/** 타입 페이지 ws-data vets(C-R5-6, D16): 노출 병원 중 treats ∋ typeId, 지역 → 이름 → id, 최대 TYPE_VETS_MAX. */
export function typeVets(m: Pick<SiteModel, 'vets'>, typeId: string): PublicVet[] {
  return sortVets(m.vets.filter((v) => Array.isArray(v.treats) && v.treats.includes(typeId))).slice(0, TYPE_VETS_MAX);
}

/** 홈 B 화살표 링크 꼬리(장식) — client HomeB Arrow 와 같은 마크업. */
const ARROW = '<span aria-hidden="true"> →</span>';

function homeSecHead(id: string, title: string, lead?: string | null): string {
  return `<div class="ws-home-sec-head"><h2 id="${a(id)}" class="ws-t-display ws-home-sec-title">${h(title)}</h2>${
    lead ? `<p class="ws-t-body ws-muted ws-home-sec-lead">${h(lead)}</p>` : ''
  }</div>`;
}

/** 접히는 섹션 — client HomeB FoldSection 과 같은 마크업. action(행동 링크)은 접힘 밖에 늘 보인다. */
function foldSection(o: { section: string; className: string; titleId: string; title: string; dataId?: string; body: readonly string[]; action?: string }): string[] {
  return [
    `<section class="ws-home-sec ${o.className}" data-ws-section="${a(o.section)}"${o.dataId ? ` data-ws-id="${a(o.dataId)}"` : ''} aria-labelledby="${a(o.titleId)}">`,
    '<details class="ws-fold">',
    `<summary><h2 id="${a(o.titleId)}" class="ws-t-section ws-home-sec-title">${h(o.title)}</h2></summary>`,
    ...o.body,
    '</details>',
    ...(o.action ? [o.action] : []),
    '</section>',
  ];
}

/**
 * 「{용품} 규격 확인」 대상 — t.requirements(= ws-data 순서)에서 처음 나오는 REQUIRED 중 최소 규격 숫자(엔진 minSpecFigure)가 있는 것.
 *   client home/HomeB.tsx specTarget 과 같은 규칙. 없으면 null(섹션 없음 — 숫자를 만들지 않는다, 불변식 ⑥·⑦).
 */
function specTarget(t: TypeModel): { r: RequirementModel; figure: MinSpecFigure } | null {
  for (const r of t.requirements) {
    if (r.pub.priority !== 'REQUIRED') continue;
    const figure = minSpecFigure(r.item.specSchema, r.pub.minSpec);
    if (figure) return { r, figure };
  }
  return null;
}

/** US-003 별칭 한 줄(첫 별칭). 별칭이 없으면 빈 문자열 — client HomeB 와 같은 마크업. */
function contextAlias(t: Pick<TypeModel, 'pub'>): string {
  const alias = t.pub.aliases[0];
  return alias ? `<p class="ws-t-meta ws-muted ws-context-alias">${h(formatCopy(COPY.homeB.aliasLine, { alias: aliasWithParticle(alias) }))}</p>` : '';
}

/**
 * 타입 홈 본문(부모 페이지, R4 시안 home_selected 톤 · R4-2b PRD US-003 섹션 복원) — client home/HomeB.tsx 의 빈 저장소(2질문 전·내 케이지 없음·이메일 미연결)
 *   출력과 같은 태그·클래스·id·aria. 12/14 홈 시안 순서: 컨텍스트 헤더(+ S8 준비물 찾기 폼) → 지금 필요한 것(항목 칩 + 텍스트 링크)
 *   → 기준에 맞는 준비물(상품 레일, 노출 순서 그대로 — 불변식 ③) → 몰 상품 → 아직 빈 품목(접힘) → 처음 준비한다면(간략 세트 카드)
 *   → 나중에 필요한 것(접힘) → {용품} 규격 확인(접힘, 엔진 minSpecFigure) → 참고 팁 → 병원(접힘) → 저장 링크.
 *   데이터 없는 구획은 섹션 없음. 접힘은 네이티브 details — JS 없이 열리고 내용은 HTML 에 있다.
 *   하이드레이션 후에만 동작하는 버튼(① → L2)은 정적에서 같은 클래스의 링크(첫 필수 항목 L4 문서).
 */
/**
 * 356(Kenny 11/23 예외 2 · K4): 일반 참고 정보 고지 — 타입 표지(pub.generalInfo)가 있으면 종 페이지 머리(h1 다음) 1회, 없으면 ''(바이트 동일).
 *   클라 HomeB 와 같은 마크업. 레이어(L4·L5)는 고지 문장을 다시 쓰지 않고 출처 라벨만(compliance C9-GENERAL: 라우트당 정확히 1회).
 */
export function generalInfoNote(t: Pick<TypeModel, 'pub'>): string {
  return t.pub.generalInfo ? `<p class="ws-t-meta ws-muted ws-context-note" data-ws-notice="general-info">${h(COPY.generalInfo.notice)}</p>` : '';
}

/** 「전체 상품」 격자 자리(피드 변형만) — client home/HomeBFeed.tsx 의 첫 렌더(읽는 중)와 같은 마크업·같은 대상 조건(feedCatalogPathFor). */
function gridWait(ctx: PageContext, t: TypeModel): string {
  const all = ctx.feed?.data.all ?? [];
  const has = t.requirements.some((r) => !r.pub.generalInfo && all.includes(r.pub.supplyItemId) && !FEED_EXCLUDED_CATEGORIES.includes(r.item.category));
  return has ? `<p class="ws-t-body ws-muted ws-home-products-wait" role="status">${h(COPY.feed.loadingTitle)}</p>` : '';
}

function typeMain(m: Pick<SiteModel, 'sets'>, ctx: PageContext, t: TypeModel): string {
  const required = t.requirements.filter((r) => r.pub.priority === 'REQUIRED');
  const later = t.requirements.filter((r) => r.pub.priority === 'NOT_NOW');
  const itemHref = (r: RequirementModel): string => hrefOf(`${base(t)}/supplies/${r.item.id}`);
  const chip = (r: RequirementModel): string =>
    `<li data-ws-now-link="${a(r.item.id)}"><a class="ws-now-link" href="${a(itemHref(r))}" data-ws-state="neutral"><span class="ws-now-link-name">${h(r.item.name)}</span></a></li>`;
  const nowSection = [
    '<section class="ws-home-sec ws-now" data-ws-section="now" data-ws-answered="0" aria-labelledby="ws-sec-now-title">',
    `<h2 id="ws-sec-now-title" class="ws-visually-hidden">${h(COPY.homeB.nowTitle)}</h2>`,
    // 항목 칩 한 줄. 정적 = L3 전 → 상태 표시 없음(neutral).
    required.length
      ? `<div class="ws-now-lines"><div class="ws-t-body ws-now-line" data-ws-line="all"><ul class="ws-now-links" role="list">${required.map(chip).join('')}</ul></div></div>`
      : '',
    '<div class="ws-now-foot">',
    `<p class="ws-t-meta ws-muted ws-now-count">${h(required.length ? COPY.homeB.nowBeforeSetup : COPY.homeB.nowEmpty)}</p>`,
    // React 는 L2 를 여는 button. 정적(무JS)은 첫 필수 항목 문서(L4) — 없으면 타입 홈.
    `<a class="ws-home-link ws-now-cta" data-ws-action="open-checklist" href="${a(required.length ? itemHref(required[0]) : hrefOf(base(t)))}">${h(COPY.homeB.nowCtaStart)}${ARROW}</a>`,
    '</div>',
    '</section>',
  ];
  const laterSection = later.length
    ? foldSection({
        section: 'later',
        className: 'ws-later',
        titleId: 'ws-sec-later-title',
        title: COPY.homeB.laterTitle,
        body: [
          '<ul class="ws-later-list" role="list">',
          ...later.map((r) => {
            const reason = r.pub.notNowReason ?? reasonLine(r.pub);
            return `<li data-ws-item="${a(r.item.id)}" data-ws-id="supplyRequirements#${a(r.requirementId)}"><span class="ws-t-cta ws-later-name">${h(r.item.name)}</span>${
              reason ? `<span class="ws-t-body ws-muted ws-later-reason">${h(reason)}</span>` : ''
            }</li>`;
          }),
          '</ul>',
        ],
      })
    : [];
  const spec = specTarget(t);
  const specSection = spec
    ? foldSection({
        section: 'spec',
        className: 'ws-spec-sec',
        titleId: 'ws-sec-spec-title',
        title: formatCopy(COPY.homeB.specTitle, { name: spec.r.item.name }),
        dataId: `supplyRequirements#${spec.r.requirementId}`,
        action: `<a class="ws-home-link" href="${a(hrefOf(`${base(t)}/check/${spec.r.item.id}`))}">${h(formatCopy(COPY.homeB.specMine, { name: spec.r.item.name }))}${ARROW}</a>`,
        body: [
          '<div class="ws-spec-sec-body">',
          '<div class="ws-spec-sec-text">',
          `<p class="ws-t-meta ws-muted ws-spec-sec-basis">${h(formatCopy(COPY.homeB.specBasis, { animal: t.pub.displayName }))}</p>`,
          `<p class="ws-t-section ws-spec-sec-label">${h(spec.figure.base !== null ? formatCopy(COPY.verdict.minOf, { name: spec.figure.base }) : COPY.verdict.minSpecLabel)}</p>`,
          `<p class="ws-spec-sec-num"><span class="ws-spec-sec-value">${h(figureValueText(spec.figure))}</span>${
            spec.figure.unit ? `<span class="ws-spec-sec-unit">${h(spec.figure.unit)}</span>` : ''
          }</p>`,
          '</div>',
          photoTile(t.pub.photos?.spec, 'ws-spec-sec-photo'),
          '</div>',
        ],
      })
    : [];
  // 처음 준비한다면 — S8(05 §4.1, D-S2): 컨텍스트 헤더 바로 아래로 옮긴 세트 카드 레일. 노출 구성안 중 SET_TIERS(추천 → 가성비)만,
  //   카드 자체가 세트 상세 링크라 레일 아래 「구성안 자세히 보기」 링크는 없다(/setup 3안 비교 페이지는 그대로 생성 — routes.ts). 0 이면 섹션 없음.
  const setBundles = homeSetBundles(bundlesWithItems(m, t));
  const bundlesSection = setBundles.length
    ? railSection({
        id: 'bundles',
        kind: 'bundle',
        tone: 'home',
        titleHtml: h(COPY.homeB.bundlesTitle),
        items: setBundles.map((b) => bundleCard(t, b)),
      })
    : '';
  // 기준에 맞는 준비물 — t.products = 요구사항 순서 × orderExposableProducts(규격 → 검수 → 선호, 미달 0 · VERIFIED 만) 그대로. 0 이면 섹션 없음.
  //   상품 표면 표식 유지(client staticCapture PRODUCT_SURFACE_SELECTOR): section[data-ws-section=products|mall] · ul.ws-products · li.ws-product.
  const productsSection = t.products.length
    ? railSection({
        id: 'products',
        kind: 'product',
        tone: 'home',
        titleHtml: h(COPY.homeB.productsTitle),
        items: t.products.map((p) => productCard(t, p, itemFor(t, p.supplyItemId), true)),
      })
    : '';
  // 362 N9(D-2) · 380 S2: 피드 변형이면 상품 레일 바로 아래 「몰에 올라온 상품」 레일(품목당 1장, LISTED_PASS 만 — GENERAL_INFO 종 0장).
  //   운영자 확인 카드와 섞지 않는다. 피드 카드 0 이면 섹션 없음. lead 안내(full 만)·고지 1회.
  const feedCards = ctx.feed?.data.rail ?? [];
  const feedLead = feedRailLead(ctx.feed);
  const mallSection = feedCards.length
    ? railSection({
        id: 'mall',
        kind: 'product',
        tone: 'home',
        titleHtml: h(COPY.homeB.mallTitle),
        ...(feedLead.lead.length ? { lead: feedLead.lead } : {}),
        leadHtml: feedLead.leadHtml,
        items: feedCards.map((c) => feedRailCard(t, c, ctx.feed as PageFeed)),
      })
    : '';
  // 병원 — S8 정리(S15 「병원은 지도 분리」와 맞춤): /vet 이 시·군·구 → 네이버 지도 검색 페이지가 되어 홈의 병원 카드 레일·「확인된 병원」 문장을 걷어낸다.
  //   제목 + /vet 안내 한 줄(COPY.vet.searchLead) + /vet 링크만. 병원 데이터(ws-data vets)는 그대로 둔다(데이터 보존 — S15 와 같은 방침).
  const vetTitle = formatCopy(COPY.homeB.vetTitle, { animal: objectParticle(t.pub.displayName) });
  const vetSection = foldSection({
    section: 'vet',
    className: 'ws-vet-sec',
    titleId: 'ws-sec-vet-title',
    title: vetTitle,
    body: [
      `<p class="ws-t-body ws-muted ws-home-sec-lead">${h(COPY.vet.searchLead)}</p>`,
      `<p class="ws-t-meta ws-muted">${h(COPY.find.note)}</p>`,
    ],
    action: `<a class="ws-home-link" href="/vet">${h(COPY.homeB.vetLink)}${ARROW}</a>`,
  });
  // 격자에 카드가 하나라도 있을 때만 「아직 비어 있는 품목」(접힘) — client HomeB 와 같은 규칙.
  const carded = new Set([...t.products.map((p) => p.supplyItemId), ...feedCards.map((c) => c.supplyItemId)]);
  const emptyReqs = carded.size > 0 ? t.requirements.filter((r) => r.pub.priority !== 'NOT_NOW' && !carded.has(r.item.id)) : [];
  const emptySection = emptyReqs.length
    ? [
        '<section class="ws-home-sec ws-empty-items" data-ws-section="empty-items">',
        '<details class="ws-fold">',
        `<summary class="ws-t-body">${h(formatCopy(COPY.homeB.emptyItems, { n: emptyReqs.length }))}</summary>`,
        `<ul class="ws-now-links" role="list">${emptyReqs.map((r) => `<li><a class="ws-now-link" href="${a(itemHref(r))}">${h(r.item.name)}</a></li>`).join('')}</ul>`,
        '</details>',
        '</section>',
      ]
    : [];
  return [
    mainOpen(ctx, t.id, {}, 'ws-home-b'),
    `<section class="ws-context" data-ws-id="animalTypes#${a(t.id)}" aria-labelledby="ws-context-title">`,
    `<div class="ws-context-text"><h1 id="ws-context-title" class="ws-t-display">${h(t.pub.displayName)}</h1>${generalInfoNote(t)}${contextAlias(t)}</div>`,
    `<a class="ws-context-change" data-ws-action="change-animal" href="${PICK_PATH}" aria-label="${a(COPY.nav.changeFriend)}">${h(COPY.homeB.change)}</a>`,
    homeSearch(),
    '</section>',
    gridWait(ctx, t),
    ...nowSection,
    productsSection,
    mallSection,
    ...emptySection,
    bundlesSection,
    ...laterSection,
    ...specSection,
    tipListSection(t, 'home'),
    ...vetSection,
    '<section class="ws-home-sec ws-save-sec" data-ws-section="save" aria-labelledby="ws-save-title">',
    `<h2 id="ws-save-title" class="ws-visually-hidden">${h(COPY.homeB.saveTitle)}</h2>`,
    `<a class="ws-home-link ws-save-link" href="/save">${h(COPY.homeB.saveLink)}${ARROW}</a>`,
    '</section>',
    '</main>',
  ]
    .filter((x) => x !== '')
    .join('\n');
}

/** 259 고지 A 의 id(261 §1: ws-aff-a-{supplyItemId} — 페이지당 레이어 aside 1개라 유일, 빌드마다 같다). */
const affNoteId = (r: RequirementModel): string => `ws-aff-a-${r.item.id}`;

/* 259 제휴 고지 마크업(note-a·note-b·note-f)은 common.ts affNote 한 곳(R4-3 — 푸터 고지 F 와 같은 원문·마크업). */

/** 고지 B — A 와 같은 판정(affiliateDisclosureOn: 렌더 필터 통과 AFFILIATE ≥ 1). 아니면 ''(꺼짐 = 바이트 동일). */
function affNoteB(r: RequirementModel): string {
  return affiliateDisclosureOn(r.pub.searchLinks) ? affNote('b') : '';
}

export function searchBlock(r: RequirementModel): string {
  const links = renderableSearchLinks(r.pub.searchLinks);
  if (links.length === 0) {
    // R4-3(R4 시안 affiliate_candidates): 그릴 상인 링크(URL)가 0 → 비활성 상인 버튼 「상인 링크 준비 중」 1개(클라 SearchBlock 과 같은 판정).
    //   검색어도 없으면 블록 없음(이전과 같음). 엔진은 검색어가 있으면 링크 ≥ 1 이라 정상 빌드에서는 그려지지 않는다(off 기준선 불변).
    if (r.pub.searchKeyword.trim() === '') return '';
    return [
      '<div class="ws-search">',
      `<h3>${h(COPY.supplyLayer.findWithCondition)}</h3>`,
      `<p>${h(COPY.supplyLayer.searchKeyword)}: <span class="ws-keyword">${h(r.pub.searchKeyword)}</span></p>`,
      `<button type="button" disabled>${h(COPY.supplyLayer.merchantPending)}</button>`,
      '</div>',
    ].join('\n');
  }
  const on = affiliateDisclosureOn(r.pub.searchLinks);
  return [
    '<div class="ws-search">',
    `<h3>${h(COPY.supplyLayer.findWithCondition)}</h3>`,
    `<p>${h(COPY.supplyLayer.searchKeyword)}: <span class="ws-keyword">${h(r.pub.searchKeyword)}</span></p>`,
    on ? affNote('a', affNoteId(r)) : '',
    ...links.map((l) =>
      l.kind === 'AFFILIATE' ? affiliateLink(l.href, LINK_TEXT[l.provider], affNoteId(r)) : externalLink(l.href, LINK_TEXT[l.provider]),
    ),
    '</div>',
  ]
    .filter((x) => x !== '')
    .join('\n');
}

/**
 * L4 용품 상세 — R4-4(R4 시안 l4_supply: 규격 → 검수 → 상인 링크, client SupplyLayer 와 같은 순서):
 *   (고지 B) → 「{동물} · {용품}」 → 메타 → 사진 자리(빈 블록) → (지금은 필요 없어요) → 왜 → 조건(최소/권장) → 주의 → 피할 것 → 대안
 *   → 상품 2~3 → 검수 내용(마지막 검수 · 출처) → [규격 확인] + 찾기(상인 링크).
 */
/**
 * 313(311 S-3): 팁 진입 링크는 L4 안에 넣지 않는다 → 본문(main) 「ws-tips-entries」 한 곳만(renderSupplyItem).
 *   383: /supplies/{item}/{type} 도 하이드레이션 뒤 React L4 가 같은 내용을 연다(client app/deepLink) — React L4 에도 팁 링크는 없다.
 */
export function layerL4(t: TypeModel, r: RequirementModel, parentPath: string = base(t), feed?: PageFeed): string {
  const p = r.pub;
  const schema = r.item.specSchema;
  // 스펙22 §4-3: 라벨 없는 enum 값(규칙·when)이 들어간 조건 행은 숨긴다 — 원시 코드 비노출.
  const rules = (title: string, rs: typeof p.minSpec.rules): string => {
    const rows = rs.flatMap((x) => {
      const line = conditionLine(schema, x);
      return line === null ? [] : [`<li>${h(line)}</li>`];
    });
    return rows.length ? `<h4>${h(title)}</h4>\n<ul>\n${rows.join('\n')}\n</ul>` : '';
  };
  const minRules = rules(COPY.supplyLayer.min, p.minSpec.rules);
  const recommendedRules = rules(COPY.supplyLayer.recommended, p.recommendedSpec.rules);
  const alts = p.item.alternativeIds
    .map((id) => t.requirements.find((x) => x.item.id === id))
    .filter((x): x is RequirementModel => x !== undefined);
  const lm = yearMonth(p.lastVerifiedAt);
  // 「전체 상품」이 있는 품목(data.feed.all — client SupplyLayer listOn 과 같은 조건): 상품 먼저, 설명·출처·검색은 접힘.
  //   전체 목록 행은 HTML 에 싣지 않는다(feed-out 계약) — 그 자리에는 추천 블록을 둔다(무JS 의 몰 상품).
  const listOn = !p.generalInfo && feed?.data.all.includes(r.item.id) === true;
  const fold = (id: string, title: string, body: readonly string[]): string[] =>
    listOn
      ? [`<details class="ws-fold" data-ws-fold="${a(id)}">`, `<summary class="ws-t-label">${h(title)}</summary>`, ...body.filter((x) => x !== ''), '</details>']
      : [...body];
  const minChip = listOn ? chipSpecText(schema, p.minSpec) : null;
  const photo = photoTile(p.photo, 'ws-supply-photo');
  const notNow = p.priority === 'NOT_NOW' ? `<p>${h(COPY.supplyLayer.notNow)}${p.notNowReason ? ` — ${h(p.notNowReason)}` : ''}</p>` : '';
  const info = [
    `<section data-ws-part="why"><h3>${h(COPY.supplyLayer.why)}</h3><p>${h(p.why)}</p></section>`,
    ...(minRules || recommendedRules
      ? [`<section data-ws-part="conditions"><h3>${h(COPY.supplyLayer.conditions)}</h3>`, minRules, recommendedRules, '</section>']
      : []),
    p.caution ? `<section data-ws-part="caution"><h3>${h(COPY.supplyLayer.caution)}</h3><p>${h(p.caution)}</p></section>` : '',
    p.avoid ? `<section data-ws-part="avoid"><h3>${h(COPY.supplyLayer.avoid)}</h3><p>${h(p.avoid)}</p></section>` : '',
    alts.length
      ? `<section data-ws-part="alternatives"><h3>${h(COPY.supplyLayer.alternatives)}</h3><p>${h(COPY.supplyLayer.alternativesNote)}</p><ul>\n${alts
          .map((x) => `<li data-ws-id="supplyItems#${a(x.item.id)}"><a href="${a(hrefOf(`${base(t)}/supplies/${x.item.id}`))}">${h(x.item.name)}</a></li>`)
          .join('\n')}\n</ul></section>`
      : '',
  ];
  const products = r.products.length
    ? `<section data-ws-part="products"><h3>${h(COPY.supplyLayer.matchingProducts)}</h3><ul>\n${r.products
        .slice(0, 3)
        .map((x) => productCard(t, x, r.item))
        .join('\n')}\n</ul></section>`
    : '';
  // 356 K4: 일반 참고 정보 요구사항 — 「검수 내용」·마지막 검수 대신 「출처」 + 「관련 참고 링크」(실제 출처가 있으면 뒤에). 고지 문장은 main 머리 1회.
  const verified = p.generalInfo
    ? [
        `<section data-ws-part="verified"><h3>${h(COPY.supplyLayer.source)}</h3>`,
        `<p class="ws-source" data-ws-source="general-info">${h(p.source.length ? COPY.generalInfo.sourceLabel : COPY.generalInfo.sourceLabelNone)}${p.source.length ? ` · ${p.source.map((s) => externalLink(s.url, s.title)).join(' · ')}` : ''}</p>`,
        '</section>',
      ].join('\n')
    : lm || p.source.length
      ? [
          `<section data-ws-part="verified"><h3>${h(COPY.supplyLayer.reviewTitle)}</h3>`,
          lm ? `<p class="ws-verified">${h(COPY.supplyLayer.lastVerified)} ${h(lm)}</p>` : '',
          p.source.length
            ? `<p class="ws-source">${h(COPY.supplyLayer.source)}: ${p.source.map((s) => externalLink(s.url, s.title)).join(' · ')}</p>`
            : '',
          '</section>',
        ]
          .filter((x) => x !== '')
          .join('\n')
      : '';
  // 제휴 검색 링크·고지가 그려지는 검색 블록은 접지 않는다(고지·제휴 링크는 접힘 금지 — compliance C10-AFF).
  const search = searchBlock(r);
  return [
    `<aside class="ws-layer" id="ws-layer" data-ws-layer="L4" role="dialog" aria-labelledby="ws-layer-title" data-ws-id="supplyRequirements#${a(r.requirementId)}">`,
    `<h2 id="ws-layer-title" data-ws-id="supplyItems#${a(r.item.id)}">${h(r.item.name)}</h2>`,
    layerClose(parentPath),
    affNoteB(r),
    `<p class="ws-supply-eyebrow">${h(t.pub.displayName)} · ${h(r.item.name)}</p>`,
    `<p class="ws-meta">${h(COPY.priority[p.priority])} · ${h(COPY.orderHint[p.orderHint])}</p>`,
    // 사진 자리 — 품목 자리 사진(engine resolvePhoto use=item, 359). 사용 가능 사진이 없으면 지금 그대로 빈 블록.
    ...(listOn
      ? [
          minChip ? `<p class="ws-supply-min" data-ws-part="min">${h(`${COPY.supplyLayer.min} ${minChip}`)}</p>` : '',
          notNow,
          products,
          feedBlockL4(r, feed),
          ...fold('why', COPY.supplyLayer.foldWhy, [photo, ...info]),
        ]
      : [
          photo,
          notNow,
          ...info,
          products,
          // 362 N9 아래층 「많이 찾는 상품」 — 항상 products 뒤(products 0 이어도 같은 자리). 피드 변형이 아니거나 블록·행 0 이면 ''.
          feedBlockL4(r, feed),
        ]),
    ...(verified ? fold('source', COPY.supplyLayer.source, [verified]) : []),
    '<div class="ws-actions">',
    ...(hasSpecStandard(r.pub) ? [`<a href="${a(hrefOf(`${base(t)}/check/${r.item.id}`))}">${h(COPY.supplyLayer.checkSpec)}</a>`] : []),
    ...(search ? (affiliateDisclosureOn(r.pub.searchLinks) ? [search] : fold('search', COPY.supplyLayer.findWithCondition, [search])) : []),
    '</div>',
    '</aside>',
  ]
    .filter((x) => x !== '')
    .join('\n');
}

/** 숫자 속성(보안 L-3): 유한수만 String(Number(v)) → escapeAttr, 아니면 속성 생략. */
function numAttr(name: string, v: unknown): string {
  const n = typeof v === 'number' || typeof v === 'string' ? Number(v) : NaN;
  return Number.isFinite(n) ? ` ${name}="${a(String(n))}"` : '';
}

/**
 * L5 규격 확인 — 정적 폼(판정 없음, 하이드레이션 후 활성).
 *   스펙22 §4-3·§4-4: optionLabels 가 불완전한 enum 필드는 렌더하지 않는다(엔진은 값 없음 → CHECK, fail-closed).
 *   specSchema optional 필드는 라벨 뒤 " · 선택"(copy checkLayer.optional) — 단 minSpec 이 참조하면 생략(isFieldOptionalForDisplay, client 와 같은 판정).
 *   ruleScoped 필드는 해석된 규칙이 참조할 때만 렌더(visibleSpecFields).
 */
function layerL5(t: TypeModel, r: RequirementModel): string {
  // 기니피그 S5: ruleScoped 필드는 이 요구사항(해석 후 min·rec)의 규칙이 참조할 때만(visibleSpecFields, client 와 같은 헬퍼).
  const schema = r.item.specSchema;
  const all = visibleSpecFields(schema, r.pub.minSpec, r.pub.recommendedSpec);
  const fields = all.filter(hasCompleteOptionLabels).map((f) => {
    const id = `ws-f-${f.key}`;
    const opt = isFieldOptionalForDisplay(f, r.pub.minSpec) ? `<span class="ws-optional"> · ${h(COPY.checkLayer.optional)}</span>` : '';
    if (f.type === 'number') {
      // 286 U5a(client SpecForm unitInside 와 같은 규칙): 라벨은 이름만, 단위는 칸 안(aria-describedby). 단위 없는 라벨은 그대로.
      const { base, unit } = splitLabel(f.label);
      const input = (described: string): string =>
        `<input class="ws-spec-input" id="${a(id)}" name="${a(f.key)}" type="number"${numAttr('min', f.min)}${numAttr('max', f.max)} inputmode="decimal"${described}>`;
      if (unit === '') return `<label for="${a(id)}">${h(f.label)}${opt}</label>${input('')}`;
      const unitId = `${id}-unit`;
      return `<label for="${a(id)}">${h(base)}${opt}</label><span class="ws-spec-inputwrap">${input(` aria-describedby="${a(unitId)}"`)}<span class="ws-spec-unit" id="${a(unitId)}">${h(unit)}</span></span>`;
    }
    const label = `<label for="${a(id)}">${h(f.label)}${opt}</label>`;
    if (f.type === 'boolean') {
      // 스펙33 §4 SpecForm(G-6): 라디오 카드 "예"/"아니오" 2개, 기본값 없음.
      const radio = (v: 'true' | 'false', text: string): string =>
        `<label class="ws-radio-card"><input type="radio" name="${a(f.key)}" value="${v}">${h(text)}</label>`;
      return `<fieldset class="ws-radio-cards" role="radiogroup"><legend>${h(f.label)}${opt}</legend>${radio('true', COPY.verdict.yes)}${radio('false', COPY.verdict.no)}</fieldset>`;
    }
    const opts = f.options.map((o) => `<option value="${a(o)}">${h(optionLabel(f, o) as string)}</option>`).join('');
    return `${label}<select id="${a(id)}" name="${a(f.key)}"><option value=""></option>${opts}</select>`;
  });
  // 286 U5a 입력 상태(client SpecCheckLayer 와 같은 조립): 「{동물} · {용품}」 → 질문 문장 → 기준 보조줄(chipSpecText 만, 수치 재계산 없음).
  const minText = chipSpecText(schema, r.pub.minSpec);
  const recText = chipSpecText(schema, r.pub.recommendedSpec);
  const headMeta = [
    `${t.pub.displayName} ${COPY.verdict.basisSuffix}`,
    minText ? `${COPY.verdict.min} ${minText}` : null,
    recText ? `${COPY.verdict.recommended} ${recText}` : null,
  ]
    .filter((x): x is string => x !== null)
    .join(' · ');
  return [
    `<aside class="ws-layer" id="ws-layer" data-ws-layer="L5" role="dialog" aria-labelledby="ws-layer-title" aria-describedby="ws-layer-desc" data-ws-id="supplyRequirements#${a(r.requirementId)}">`,
    `<h2 id="ws-layer-title">${h(COPY.checkLayer.title)}</h2>`,
    layerClose(base(t)),
    `<p id="ws-layer-desc" class="ws-meta">${h(t.pub.displayName)} · ${h(r.item.name)}</p>`,
    `<h3 class="ws-spec-ask">${h(formatCopy(COPY.checkLayer.ask, { name: r.item.name }))}</h3>`,
    `<p class="ws-meta">${h(headMeta)}</p>`,
    ...(hasSpecStandard(r.pub) ? [] : [`<p class="ws-t-body">${h(formatCopy(COPY.verdict.titleNoCriteria, { animal: t.pub.displayName }))}</p>`]),
    '<form class="ws-check" data-ws-form="spec-check"><fieldset disabled>',
    ...fields.map((x) => `<div class="ws-field">${x}</div>`),
    `<button type="submit">${h(COPY.checkLayer.submit)}</button>`,
    '</fieldset></form>',
    `<noscript><p>${h(COPY.checkLayer.noScript)}</p></noscript>`,
    '</aside>',
  ].join('\n');
}

/** L7 판매처 — 세트 상세와 같은 부품(offer.ts): 가격+확인일 → 버튼(제휴면 고지 한 줄 먼저) → 「최종 결제액과 다를 수 있어요」. offers 없으면 []. */
function offerLines(p: PublicProduct, where: string): string[] {
  const o = p.offer;
  if (!o) return [];
  const view: SetProductView = {
    source: 'CURATED',
    productId: p.id,
    provider: null,
    verdict: p.verdict,
    title: p.title,
    imageUrl: null,
    specValues: p.specValues,
    badge: 'MEETS_MIN',
    link: { shop: o.shop, url: o.url, affiliate: o.affiliate },
    price: o.priceKrw !== null && o.checkedOn !== null ? { amountKrw: o.priceKrw, checkedOn: o.checkedOn, stale: o.stale } : null,
    fixture: false,
  };
  const go = goLink(view, where, o.note, 'l7', '', 'fill');
  return [priceLine(view, false), go, go ? `<p class="ws-t-meta">${h(COPY.set.payAtShop)}</p>` : '', view.price && !view.price.stale ? `<p class="ws-t-meta">${h(COPY.set.finalDiffers)}</p>` : ''];
}

/** L7 「같은 항목 다른 상품」 상한 — client ProductLayer 와 같은 값. */
const SAME_ITEM_MAX = 6;

/**
 * L7 상품 상세 — R4-9(client ProductLayer 와 같은 순서, L4 시안의 규격 → 검수 → 상인 링크 짜임): 제목(상품명) → (고지 B) → 「{동물} · {용품}」
 *   → 이미지 → ○ 기준 충족 → 규격 한 줄 → 마지막 검수 → 추천 이유(자동 조립) → 용품 기준 링크 → [이 조건으로 찾기]. 가격·판매처는 운영자 offers 가 있을 때만(offerLines).
 */
function layerL7(t: TypeModel, p: PublicProduct): string {
  const r = t.requirements.find((x) => x.item.id === p.supplyItemId) as RequirementModel;
  const lm = yearMonth(p.specVerifiedAt);
  // 스펙33 §5.4(G-6): 추천 이유 = 템플릿만(상품별 자유 문구 0). SPEC_MET 은 verdict 로 권장/최소를 가른다.
  const reasons = p.reasonCodes.map((c) =>
    c === 'SPEC_MET'
      ? formatCopy(p.verdict === 'OK' ? COPY.product.reasonSpecRecommended : COPY.product.reasonSpecMinimum, { animal: t.pub.displayName })
      : formatCopy(COPY.product.reasonProfileTpl, { name: r.item.name }),
  );
  // 늘 보임 = 핵심 규격 1개(첫 항목). 전체 규격·검수일·추천 이유·기준 보기는 「자세히 보기」.
  const spec = specLine(r.item.specSchema, p.specValues);
  const core = spec.split(' · ')[0] ?? '';
  // 판매처 버튼이 있으면 검색 블록은 접는다. 없으면 늘 보임. 제휴 검색 링크·고지는 접지 않는다(compliance C10-AFF).
  const offer = offerLines(p, `${t.id}/${p.supplyItemId} 상품 상세`);
  const search = searchBlock(r);
  const foldSearch = Boolean(p.offer) && !affiliateDisclosureOn(r.pub.searchLinks);
  // 같은 항목 다른 상품 — 이 타입의 노출 상품(VERIFIED ∧ 최소 규격, 규격 → 검수 → 선호 순 그대로, 불변식 ③). 몰 피드 행은 넣지 않는다.
  const others = t.products.filter((x) => x.supplyItemId === p.supplyItemId && x.id !== p.id).slice(0, SAME_ITEM_MAX);
  return [
    `<aside class="ws-layer" id="ws-layer" data-ws-layer="L7" role="dialog" aria-labelledby="ws-layer-title" data-ws-id="curatedProducts#${a(p.id)}">`,
    `<h2 id="ws-layer-title">${h(p.title)}</h2>`,
    layerClose(base(t)),
    affNoteB(r),
    `<p class="ws-supply-eyebrow" data-ws-id="supplyItems#${a(r.item.id)}">${h(t.pub.displayName)} · ${h(r.item.name)}</p>`,
    p.imageAsset ? `<img src="${a(p.imageAsset)}" alt="${a(p.title)}" decoding="async" width="160" height="160">` : imageTile(r.item.glyph),
    `<p>${meetsBadge()}</p>`,
    core ? `<p class="ws-spec">${h(core)}</p>` : '',
    ...offer,
    '<details class="ws-fold" data-ws-fold="detail">',
    `<summary class="ws-t-label">${h(COPY.product.foldDetail)}</summary>`,
    spec && spec !== core ? `<p class="ws-spec ws-spec-full">${h(spec)}</p>` : '',
    lm ? `<p class="ws-verified">${h(COPY.supplyLayer.lastVerified)} ${h(lm)}</p>` : '',
    `<h3>${h(COPY.product.reasonsTitle)}</h3>`,
    `<ul class="ws-reasons">${reasons.map((x) => `<li>${glyphSpan('ok')}${h(x)}</li>`).join('')}</ul>`,
    `<p><a href="${a(hrefOf(`${base(t)}/supplies/${r.item.id}`))}">${h(formatCopy(COPY.product.supplyBasisLink, { name: r.item.name }))}</a></p>`,
    '</details>',
    ...(search && foldSearch
      ? ['<details class="ws-fold" data-ws-fold="search">', `<summary class="ws-t-label">${h(COPY.supplyLayer.findWithCondition)}</summary>`, search, '</details>']
      : [search]),
    others.length
      ? `<section data-ws-part="products"><h3>${h(formatCopy(COPY.product.sameItem, { name: r.item.name }))}</h3><ul class="ws-supply-products" role="list">\n${others
          .map((x) => productCard(t, x, r.item, true))
          .join('\n')}\n</ul></section>`
      : '',
    '</aside>',
  ]
    .filter((x) => x !== '')
    .join('\n');
}

/**
 * D6-B(Kenny 2026-11-14): L5 결과 아래 「크기 확인에 도움 된 점」 후보 — 서버 투영(m.testimonials = isTestimonialPublic:
 *   APPROVED ∧ verifiedUsage ∧ 노출 타입, 불변식 ⑦) 중 이 타입 ∧ linkedAction=SPEC_CHECK 만, 시드 순서 첫 1건.
 *   용품 단위 연결 필드가 없어 용품까지는 거르지 않는다(「같은 규격」 표기 없음). 0건이면 [] — 클라이언트는 영역째 그리지 않는다.
 *   선정 순서(여러 건일 때)는 운영 결정 전까지 시드 순서 첫 건 — 별점·인기·판매 지표 없음.
 *   정적 L5 는 입력 상태만 그리므로(판정 없음) 후기 마크업은 정적 HTML 에 없다 — ws-data 로만 싣는다.
 */
export function specCheckTestimonials(m: Pick<SiteModel, 'testimonials'>, typeId: string): WsPageData['data']['testimonials'] {
  // L5 후기는 선 1개 + 텍스트(사진 없음) — 리뷰어 사진 경로는 싣지 않는다(쓰지 않는 자산 참조 0).
  return m.testimonials
    .filter((x) => x.animalTypeId === typeId && x.linkedAction === 'SPEC_CHECK')
    .slice(0, 1)
    .map((x) => ({ ...x, reviewerImage: null }));
}

/** ws-data — types 는 노출 타입 전체(R4 A2(a)), 나머지는 이 타입의 것. */
export function typeData(m: SiteModel, t: TypeModel): WsPageData['data'] {
  return {
    // 359 D-2: 종 자리 사진은 이 타입 것만(다른 타입 pub.photos 는 뺀다).
    types: allTypes(m, t.id),
    requirements: t.requirements.map((r) => r.pub),
    products: t.products,
    bundles: bundlesWithItems(m, t),
    vets: typeVets(m, t.id),
    testimonials: specCheckTestimonials(m, t.id),
  };
}

/** 362 N9 ws-data data.feed — site.ts 가 만든 단계 값(feed-out fitWsFeed)을 그대로(마크업 레일과 같은 목록). */
function typeFeedData(feed: PageFeed, t: TypeModel): NonNullable<WsPageData['data']['feed']> {
  for (const id of [...feed.data.items, ...feed.data.all]) if (!t.requirements.some((r) => r.item.id === id)) throw new Error(`pages: ${t.id} data.feed 품목 ${id} 이 노출 요구사항에 없다`);
  return feed.data;
}

/** /{slug} 와 레이어 딥링크(/supplies/{item} L4, /check/{item} L5, /products/{id} L7). */
export function renderTypePage(m: SiteModel, ctx: PageContext, t: TypeModel): RenderedPage {
  const layer = ctx.route.layer;
  let aside = '';
  const seoTitle = typeof t.rec.seoTitle === 'string' && t.rec.seoTitle.trim() !== '' ? t.rec.seoTitle : null;
  const seoDesc = typeof t.rec.seoDescription === 'string' && t.rec.seoDescription.trim() !== '' ? t.rec.seoDescription : null;
  let title = seoTitle ?? formatCopy(COPY.site.typeTitle, { animal: t.pub.displayName }) + COPY.site.titleSuffix;
  let description = seoDesc ?? formatCopy(COPY.site.typeDescription, { animal: t.pub.displayName });
  const crumbs = crumbsOf(t);
  // R4-3: 푸터 고지 F 판정 대상 — 검색 블록을 그리는 레이어(L4·L7)의 요구사항. L5 정적판은 검색 블록이 없다(판정 없음).
  let affReq: RequirementModel | null = null;
  if (layer && (layer.kind === 'L4' || layer.kind === 'L5')) {
    const r = t.requirements.find((x) => x.item.id === layer.itemId);
    if (!r) throw new Error(`pages: ${t.id} 에 노출 요구사항 ${layer.itemId} 없음`);
    aside = layer.kind === 'L4' ? layerL4(t, r, base(t), ctx.feed) : layerL5(t, r);
    if (layer.kind === 'L4') affReq = r;
    const label = layer.kind === 'L4' ? r.item.name : `${COPY.checkLayer.title} · ${r.item.name}`;
    title = `${t.pub.displayName} ${label}${COPY.site.titleSuffix}`;
    // /check/{item} 은 /supplies/{item} 과 설명문이 겹치지 않게 앞에 화면 이름을 둔다.
    description = layer.kind === 'L4' ? `${t.pub.displayName} ${r.item.name}. ${r.pub.why}` : `${formatCopy(COPY.checkLayer.metaDescription, { animal: t.pub.displayName, item: r.item.name })} ${r.pub.why}`;
    crumbs.push({ name: label, path: ctx.route.path });
  } else if (layer && layer.kind === 'L7') {
    const p = t.products.find((x) => x.id === layer.productId);
    if (!p) throw new Error(`pages: ${t.id} 에 노출 상품 ${layer.productId} 없음`);
    aside = layerL7(t, p);
    affReq = t.requirements.find((x) => x.item.id === p.supplyItemId) ?? null;
    title = `${p.title}${COPY.site.titleSuffix}`;
    description = `${p.title}. ${description}`;
    crumbs.push({ name: p.title, path: ctx.route.path });
  }
  const data = typeData(m, t);
  if (ctx.feed) data.feed = typeFeedData(ctx.feed, t);
  const itemList = t.requirements
    .filter((r) => r.pub.priority === 'REQUIRED')
    .map((r) => ({ name: r.item.name, path: `${base(t)}/supplies/${r.item.id}` }));
  return {
    head: renderHead(ctx, { title, description, crumbs, itemList: layer ? undefined : itemList }),
    body: [
      renderHeader(t.pub, navCurrent(ctx.route), data),
      typeMain(m, ctx, t),
      aside ? `${SCRIM}\n${aside}` : '',
      // 362 N9: 피드 몰 링크가 그려진 변형도 고지 F(D-5). 피드 없는 기본 파일은 이전 판정 그대로.
      renderFooter(
        (affReq !== null && affiliateDisclosureOn(affReq.pub.searchLinks)) || feedLinksOn(ctx.feed, layer?.kind === 'L4' ? layer.itemId : undefined),
        ctx.privacyPage !== false,
        feedLinksOn(ctx.feed, layer?.kind === 'L4' ? layer.itemId : undefined, 'ALIEXPRESS'),
      ),
    ]
      .filter((x) => x !== '')
      .join('\n'),
    data: wsData(ctx, data),
  };
}

/** 세트 설명 — 가성비는 화면 문구(copy)로, 그 밖은 서명된 시드 문구 그대로. */
export const bundlePurpose = (b: Pick<PublicBundle, 'tier' | 'purpose'>): string => (b.tier === 'BUDGET' ? COPY.set.budgetPurpose : b.purpose);

/** /{slug}/setup — 구성안 3안 상세(노출 번들 ≥ 1 일 때만 생성). */
export function renderSetupPage(m: SiteModel, ctx: PageContext, t: TypeModel): RenderedPage {
  const crumbs = [...crumbsOf(t), { name: COPY.homeB.bundlesTitle, path: ctx.route.path }];
  // S7(05 §4.2 끝): 세트 상세가 있는 안(SET_TIERS ∧ resolveSetPicks ≠ null)은 제목을 상세로 잇는다. 없으면 이전 마크업 그대로.
  const detailOf = new Set((m.sets?.get(t.id) ?? []).map((s) => s.bundle.id));
  const cards = t.bundles.map((b) =>
    [
      `<section class="ws-bundle" data-ws-id="setupBundles#${a(b.id)}">`,
      detailOf.has(b.id) ? `<h2><a href="${a(hrefOf(`${base(t)}/setup/${b.id}`))}">${h(b.name)}</a></h2>` : `<h2>${h(b.name)}</h2>`,
      `<p>${h(bundlePurpose(b))}</p>`,
      `<h3>${h(COPY.setup.itemsTitle)}</h3>`,
      `<ul>\n${b.itemIds
        .map((id) => t.requirements.find((r) => r.item.id === id))
        .filter((r): r is RequirementModel => r !== undefined)
        .map(
          (r) =>
            `<li data-ws-id="supplyItems#${a(r.item.id)}"><a href="${a(hrefOf(`${base(t)}/supplies/${r.item.id}`))}">${h(r.item.name)}<span class="ws-row-priority">${h(COPY.priority[r.pub.priority])}</span><span class="ws-row-chevron" aria-hidden="true">›</span></a></li>`,
        )
        .join('\n')}\n</ul>`,
      b.estimatedRangeText
        ? `<h3>${h(COPY.setup.rangeTitle)}</h3><p>${h(b.estimatedRangeText)}</p><p class="ws-range-note">${h(COPY.setup.priceNote)}</p>`
        : '',
      b.note ? `<p class="ws-bundle-note">${h(b.note)}</p>` : '',
      '</section>',
    ]
      .filter((x) => x !== '')
      .join('\n'),
  );
  const setupData = { ...typeData(m, t), products: [] };
  const body = [
    renderHeader(t.pub, navCurrent(ctx.route), setupData),
    mainOpen(ctx, t.id),
    `<h1>${h(t.pub.displayName)} · ${h(COPY.homeB.bundlesTitle)}</h1>`,
    ...(generalInfoNote(t) ? [generalInfoNote(t)] : []), // VERIFIED 종은 '' — 빈 줄 0(출력 바이트 불변)
    ...(t.tips.length > 0 ? [tipsEntry(t)] : []), // 301: 팁 0 이면 줄 자체를 넣지 않는다(기존 바이트 동일)
    ...cards,
    '</main>',
    renderFooter(false, ctx.privacyPage !== false),
  ].join('\n');
  return {
    head: renderHead(ctx, {
      title: `${t.pub.displayName} ${COPY.homeB.bundlesTitle}${COPY.site.titleSuffix}`,
      description: `${t.pub.displayName} ${COPY.homeB.bundlesTitle}. ${formatCopy(COPY.site.typeDescription, { animal: t.pub.displayName })}`,
      crumbs,
    }),
    body,
    data: wsData(ctx, setupData),
  };
}

// ── 301 /{slug}/tips — 저렴 대체 팁(REFERENCE, Kenny 2026-11-22 · 302 r2) ──────────────────────────
//   검수 라벨·검수일 0 · 이미지 0 · 외부 요청 0(<a href> 만) · ws-data 에 팁 없음(HTML 전용) · 상단 고정 고지.

/** 팁 페이지 경로(노출 팁 0 이면 null — 링크를 만들지 않는다). anchorCat 이 있으면 그 섹션 앵커. */
export function tipsHrefOf(t: TypeModel, itemId?: string): string | null {
  if (t.tips.length === 0) return null;
  if (itemId === undefined) return hrefOf(`${base(t)}/tips`);
  const tip = t.tips.find((x) => x.supplyItemId === itemId);
  return tip ? `${hrefOf(`${base(t)}/tips`)}#ws-tips-${tip.category.toLowerCase()}` : null;
}

/** /setup 등 진입 링크(팁 0 이면 빈 문자열). */
export function tipsEntry(t: TypeModel): string {
  const href = tipsHrefOf(t);
  return href === null ? '' : `<p class="ws-tips-entry"><a href="${a(href)}">${h(COPY.tips.entry)}</a></p>`;
}

/** 팁 전용 외부 링크(공용 externalLink 와 별개 — rel 에 ugc, ↗ 는 aria-hidden, 스크린리더 「새 창, 외부 사이트」). */
export function tipSourceLink(href: string, text: string): string {
  return `<a class="ws-tip-source" href="${a(href)}" target="_blank" rel="noopener noreferrer nofollow ugc">${h(text)}<span aria-hidden="true"> ↗</span><span class="ws-visually-hidden">${h(` ${COPY.tips.externalNewWindow}`)}</span></a>`;
}

/**
 * S14 「참고 글」 목록(05 spec §3.7 · D-S11 — 레일 대신 텍스트 목록 ≤ 3). 홈 B(typeMain, client home/TipList.tsx 와 같은 마크업)·세트 상세(StaticMain).
 *   데이터 = t.tips(isBudgetTipExposable 통과 REFERENCE 행)를 engine pickTipList 로 좁힌 것만(위험 태그 없으면 도메인 ≥1(예외 1-2), 있으면 ≥2, 세트는 세트 품목만).
 *   요약 작성 주체(summaryCheck.checkedBy)는 이 목록 마크업에 표기하지 않는다(요약문 자체를 싣지 않고 원문 링크만 — 표기는 /tips 본문 tipArticle). 불변식 7 예외 조건을 /tips 와 같이 지킨다:
 *   - 상단 고지 = COPY.tips.disclaimer 원문(외부 글·글쓴이 책임·우리 기준과 다를 수 있음).
 *   - 위험 태그 팁 = 라벨 「수의사가 확인하지 않은 참고 정보」(△ 글리프 + 단어) + 태그별 고정 한 줄(COPY.tips.hazardNotes — 시드 문구 아님).
 *   - 최소 규격 병기 = 품목 기준 링크(/{slug}/supplies/{item} — L4 최소 규격) 한 줄.
 *   - 원문 링크 = tipSourceLink(새 창, rel noopener noreferrer nofollow ugc) · 사이트명. 글 제목·요약문 창작 0, 검수 라벨·날짜 0.
 *   - data-ws-id budgetTips# 는 /tips 전용(compliance C9-TIPS ⑤) — 여기선 data-ws-tip 만.
 *   클라 home/tipsCapture.ts 가 이 마크업(data-ws-tip·data-ws-tip-materials/steps·data-ws-hazard·a.ws-tip-source·span.ws-tiplist-site)을 읽는다.
 */
export function tipListSection(t: TypeModel, variant: 'home' | 'set', itemIds?: readonly string[]): string {
  const href = tipsHrefOf(t);
  const picks = pickTipList(t.tips, itemIds).flatMap((x) => {
    const r = t.requirements.find((q) => q.item.id === x.supplyItemId);
    return r ? [{ x, r }] : [];
  });
  if (href === null || picks.length === 0) return '';
  const titleId = 'ws-sec-tips-title';
  const head =
    variant === 'home'
      ? homeSecHead(titleId, COPY.tipsRail.title, COPY.tips.disclaimer)
      : `<h2 id="${titleId}">${h(COPY.tipsRail.title)}</h2><p class="ws-t-meta ws-muted ws-tiplist-lead">${h(COPY.tips.disclaimer)}</p>`;
  const items = picks.map(({ x, r }) => {
    const meta = [
      x.materials.length > 0 ? formatCopy(COPY.tipsRail.materials, { n: x.materials.length }) : '',
      x.steps.length > 0 ? formatCopy(COPY.tipsRail.steps, { n: x.steps.length }) : '',
    ].filter((s0) => s0 !== '');
    return [
      `<li class="ws-tiplist-item" data-ws-tip="${a(x.id)}" data-ws-item="${a(x.supplyItemId)}" data-ws-tip-materials="${x.materials.length}" data-ws-tip-steps="${x.steps.length}">`,
      `<p class="ws-t-body ws-tiplist-title">${h(x.substitute)}</p>`,
      x.hazards.length
        ? `<div class="ws-tiplist-hazard" data-ws-tip-part="hazard"><p class="ws-t-label ws-tiplist-hazard-label">${glyphSpan('check')}${h(COPY.tips.hazardLabel)}</p><ul class="ws-tiplist-hazard-notes">${x.hazards
            .map((z) => `<li data-ws-hazard="${a(z)}">${h(COPY.tips.hazardNotes[z])}</li>`)
            .join('')}</ul></div>`
        : '',
      meta.length ? `<p class="ws-t-meta ws-muted ws-tiplist-meta">${h(meta.join(' · '))}</p>` : '',
      `<p class="ws-t-meta ws-tiplist-std"><a href="${a(hrefOf(`${base(t)}/supplies/${r.item.id}`))}">${h(formatCopy(COPY.tips.sectionLink, { name: r.item.name }))}</a></p>`,
      `<ul class="ws-tiplist-refs" role="list">${x.references
        .map((ref) => `<li>${tipSourceLink(ref.url, COPY.tips.original)} · <span class="ws-tiplist-site">${h(ref.siteName)}</span></li>`)
        .join('')}</ul>`,
      '</li>',
    ].join('');
  });
  const cls = variant === 'home' ? 'ws-home-sec ws-tiplist' : 'ws-set-tips ws-tiplist';
  return [
    `<section class="${cls}" data-ws-section="tips" aria-labelledby="${titleId}">`,
    head,
    `<ul class="ws-tiplist-items" role="list">${items.join('')}</ul>`,
    `<a class="ws-home-link ws-tiplist-all" href="${a(href)}">${h(COPY.tipsRail.all)}<span aria-hidden="true"> ›</span></a>`,
    '</section>',
  ].join('\n');
}

function tipList(tag: 'ul' | 'ol', title: string, xs: readonly string[], part: string, meta?: string): string {
  if (xs.length === 0) return '';
  const m = meta === undefined ? '' : `<span class="ws-t-meta"> · ${h(meta)}</span>`;
  return `<section data-ws-tip-part="${a(part)}"><h4>${h(title)}${m}</h4>
<${tag}>
${xs.map((x) => `<li>${h(x)}</li>`).join('\n')}
</${tag}></section>`;
}

/** 총괄 ② — 위험 태그 팁 상단 고정 주의 상자: 라벨 「수의사가 확인하지 않은 참고 정보」 + 태그별 고정 한 줄(COPY, 시드 문구 아님). */
function tipHazardBox(x: TipModel): string {
  if (x.hazards.length === 0) return '';
  return `<section class="ws-tip-hazard" data-ws-tip-part="hazard"><p class="ws-tip-hazard-label">${h(COPY.tips.hazardLabel)}</p><h4>${h(COPY.tips.hazardTitle)}</h4>
<ul>
${x.hazards.map((z) => `<li data-ws-hazard="${a(z)}">${h(COPY.tips.hazardNotes[z])}</li>`).join('\n')}
</ul></section>`;
}

function tipArticle(t: TypeModel, x: TipModel, r: RequirementModel): string {
  const fieldType = (key: string): string | undefined => r.item.specSchema.fields.find((f) => f.key === key)?.type;
  const shown = r.pub.minSpec.rules.flatMap((rule) => {
    const text = ruleText(r.item.specSchema, rule);
    if (text === null) return [];
    // 311 N-2: 조건 접두(「형태 철망일 때 — 」)는 본문 굵기로 떼고, spec 18/700 은 숫자 규칙 본문에만(D-T9). 같은 ruleText 의 when 없는 꼴로 나눈다.
    const main = rule.when === undefined ? text : ruleText(r.item.specSchema, { ...rule, when: undefined });
    const cut = main !== null && main !== text && text.endsWith(main) ? text.length - main.length : 0;
    return [{ when: text.slice(0, cut), main: text.slice(cut), numeric: fieldType(rule.key) === 'number' }];
  });
  const mins = shown.map((m0) => {
    const when = m0.when ? `<span class="ws-tip-when">${h(m0.when)}</span>` : '';
    return `<li>${when}${m0.numeric ? `<span class="ws-t-spec">${h(m0.main)}</span>` : h(m0.main)}</li>`;
  });
  // 306 D6: 숫자 규칙이 있으면 「크기」, 재질·종류 규칙만이면 「조건」, 보여 줄 규칙이 없으면 판정 링크 없음.
  const checkCopy = shown.some((m0) => m0.numeric) ? COPY.tips.checkSize : shown.length > 0 ? COPY.tips.checkSpec : null;
  const band =
    mins.length + x.mustCheck.length === 0
      ? [] // 302 r2 #7: 둘 다 비면 밴드 생략
      : [
          `<section class="ws-tip-check" data-ws-tip-part="must-check"><h4>${h(COPY.tips.mustCheck)}</h4>`,
          mins.length ? `<p class="ws-tip-min">${h(COPY.tips.ourMin)}</p>
<ul>
${mins.join('\n')}
</ul>` : '',
          x.mustCheck.length ? `<p class="ws-tip-writer">${h(COPY.tips.writerCaution)}</p>
<ul>
${x.mustCheck.map((c) => `<li>${h(c)}</li>`).join('\n')}
</ul>` : '',
          checkCopy === null ? '' : `<p><a href="${a(hrefOf(`${base(t)}/check/${r.item.id}`))}">${h(formatCopy(checkCopy, { name: r.item.name }))}</a></p>`,
          '</section>',
        ];
  return [
    `<article class="ws-tip" data-ws-id="budgetTips#${a(x.id)}">`,
    `<h3>${h(x.substitute)}</h3>`,
    tipHazardBox(x),
    `<p class="ws-tip-source-hint">${h(COPY.tips.sourceHint)} · ${h(COPY.tips.sourceHints[x.sourceHint])}</p>`,
    x.summaryBy === '' ? '' : `<p class="ws-t-meta ws-tip-summary-by">${h(formatCopy(COPY.tips.summaryBy, { name: x.summaryBy }))}</p>`,
    tipList('ul', COPY.tips.materials, x.materials, 'materials'),
    tipList('ol', COPY.tips.steps, x.steps, 'steps'),
    tipList('ul', COPY.tips.dimensions, x.dimensions, 'dimensions', COPY.tips.dimensionsBasis),
    tipList('ul', COPY.tips.cautions, x.cautions, 'cautions'),
    ...band,
    `<ul class="ws-tip-refs">
${x.references
      .map((ref) => `<li>${tipSourceLink(ref.url, COPY.tips.original)} · ${h(ref.siteName)}</li>`)
      .join('\n')}
</ul>`,
    '</article>',
  ]
    .filter((s0) => s0 !== '')
    .join('\n');
}

/** /{slug}/tips — 노출 팁 ≥ 1 일 때만 생성(routes.ts). 섹션 순서 CAGE→HIDE→WATER→BEDDING→TOY(project.ts 정렬). */
export function renderTipsPage(m: SiteModel, ctx: PageContext, t: TypeModel): RenderedPage {
  const crumbs = [...crumbsOf(t), { name: COPY.tips.title, path: ctx.route.path }];
  const cats = [...new Set(t.tips.map((x) => x.category))];
  const sections = cats.map((c) => {
    const tips = t.tips.filter((x) => x.category === c);
    const items = [...new Set(tips.map((x) => x.supplyItemId))]
      .map((id) => t.requirements.find((r) => r.item.id === id))
      .filter((r): r is RequirementModel => r !== undefined);
    return [
      `<section class="ws-tips-sec" id="ws-tips-${a(c.toLowerCase())}" data-ws-tips-cat="${a(c)}">`,
      `<h2>${h(COPY.categories[c])}</h2>`,
      ...items.map(
        (r) => `<p class="ws-tips-std"><a href="${a(hrefOf(`${base(t)}/supplies/${r.item.id}`))}">${h(formatCopy(COPY.tips.sectionLink, { name: r.item.name }))}</a></p>`,
      ),
      ...tips.flatMap((x) => {
        const r = t.requirements.find((q) => q.item.id === x.supplyItemId);
        return r ? [tipArticle(t, x, r)] : [];
      }),
      '</section>',
    ].join('\n');
  });
  const tipsData = { ...typeData(m, t), products: [] };
  const body = [
    renderHeader(t.pub, navCurrent(ctx.route), tipsData),
    mainOpen(ctx, t.id),
    `<h1>${h(t.pub.displayName)} · ${h(COPY.tips.title)}</h1>`,
    ...(generalInfoNote(t) ? [generalInfoNote(t)] : []), // VERIFIED 종은 '' — 빈 줄 0(출력 바이트 불변)
    `<p class="ws-tips-disclaimer">${h(COPY.tips.disclaimer)}</p>`,
    `<p>${h(COPY.tips.lead)}</p>`,
    ...sections,
    `<p class="ws-tips-closing">${h(COPY.tips.closing)} <a href="${a(`/vet?treats=${encodeURIComponent(t.id)}`)}">${h(formatCopy(COPY.tips.vetLink, { animal: t.pub.displayName }))}</a></p>`,
    '</main>',
    renderFooter(false, ctx.privacyPage !== false),
  ].join('\n');
  return {
    head: renderHead(ctx, {
      title: `${t.pub.displayName} ${COPY.tips.title}${COPY.site.titleSuffix}`,
      description: COPY.tips.disclaimer,
      crumbs,
    }),
    body,
    data: wsData(ctx, tipsData),
  };
}
