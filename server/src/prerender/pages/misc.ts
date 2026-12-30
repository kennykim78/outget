// 홈 A(미선택 — 히어로·하단 CTA) · /{family} · /supplies · /supplies/{item}[/{type}] · /vet[/{region}] · /credits · 404.
import { hasSpecStandard,
  ANIMAL_GROUPS,
  PICK_PATH,
  SPEC_WORDS,
  SUPPLY_CATEGORIES,
  figureValueText,
  homeAExplainOf,
  homeARepType,
  homeAVetRows,
  naverMapSearchUrl,
  type HomeAExplain,
  type LinkedAction,
  type WsPageData,
} from '../../engine/index.js';
import { affiliateDisclosureOn } from '../affiliate.js';
import { COPY, aliasWithParticle, formatCopy } from '../copy.js';
import { escapeAttr as a, escapeHtml as h } from '../html.js';
import type { SiteModel, TypeModel } from '../project.js';
import {
  SCRIM,
  allTypes,
  emptyData,
  externalLink,
  hrefOf,
  layerClose,
  mainOpen,
  mascotAvatar,
  navCurrent,
  photoTile,
  railSection,
  renderFooter,
  renderHead,
  renderHeader,
  sortVets,
  wsData,
  type Crumb,
  type PageContext,
  type RenderedPage,
} from './common.js';
import { PRIVACY_POLICY, assertInternalHref, fillTokens, linkMailto, type PrivacyBlock, type PrivacyCell, type PrivacyPolicy } from '../privacy-content.js';
import { COMPARE_PATH, comparableTypes } from '../compare.js';
import { familyName } from './family.js';
import { generalInfoNote, layerL4, specCheckTestimonials, tipsHrefOf } from './type.js';
import { feedLinksOn, type PageFeed } from './feed.js';

const HOME: Crumb = { name: COPY.site.name, path: '/' };

export function page(
  ctx: PageContext,
  o: {
    title: string;
    description: string;
    crumbs: Crumb[];
    main: string[];
    aside?: string;
    typeId?: string;
    header?: TypeModel;
    mainAttrs?: Readonly<Record<string, string>>;
    /** main 에 덧붙일 클래스(client 와 같은 ws-home-a 등). */
    mainClass?: string;
    /** R4-3: 레이어 aside 에 제휴 링크가 그려지면 true — 푸터 고지 F. 생략 = 꺼짐(바이트 동일). */
    footerAff?: boolean;
    footerAli?: boolean;
    data: WsPageData['data'];
  },
): RenderedPage {
  return {
    head: renderHead(ctx, { title: o.title, description: o.description, crumbs: o.crumbs }),
    body: [
      renderHeader(o.header ? o.header.pub : null, navCurrent(ctx.route), o.data, ctx.route),
      mainOpen(ctx, o.typeId, o.mainAttrs, o.mainClass),
      ...o.main,
      '</main>',
      o.aside ? `${SCRIM}
${o.aside}` : '',
      renderFooter(o.footerAff === true, ctx.privacyPage !== false, o.footerAli === true),
    ]
      .filter((x) => x !== '')
      .join('\n'),
    data: wsData(ctx, o.data),
  };
}

function typeLink(t: TypeModel): string {
  return `<li data-ws-id="animalTypes#${a(t.id)}"><a href="${a(hrefOf(`/${t.slug}`))}">${h(t.pub.displayName)}</a></li>`;
}

/** 홈 ws-data 병원 상한 — ws-data ≤ 32KB 유지(병원 1건 ≈ 300B). 넘치면 /vet 이 전체 목록. */
export const HOME_VETS_MAX = 20;

/**
 * 홈 ws-data vets: 목록 노출 병원(isVetListed — /vet 과 같은 PublicVet 투영) 중 지역 → 이름 → id 순 최대 HOME_VETS_MAX.
 *   전체 공개 병원의 진료 타입 집계는 homeTypes 의 homeVetListed 로 따로 전달한다.
 */
function homeVets(m: SiteModel): SiteModel['vets'] {
  return sortVets(m.vets).slice(0, HOME_VETS_MAX);
}

/** 헤더 「크기 확인」 대상 = 견줄 기준(최소·권장 규칙)이 있는 첫 노출 요구사항. */
const checkTargetId = (t: Pick<TypeModel, 'requirements'>): string | undefined =>
  t.requirements.find((x) => hasSpecStandard(x.pub))?.item.id;

/** /supplies·/vet 의 ws-data types — 홈과 같은 specCheckItemId 를 실어 헤더 「크기 확인」이 종 페이지로 빠지지 않게 한다. */
function headerTypes(m: SiteModel): WsPageData['data']['types'] {
  return allTypes(m).map((pub, i) => {
    const itemId = checkTargetId(m.types[i]);
    return itemId ? { ...pub, specCheckItemId: itemId } : pub;
  });
}

/**
 * 홈 ws-data types(R6 G3b) — 노출 타입 전체 + 타입별 specCheckItemId: 노출 요구사항(t.requirements — 이미 엔진 순서
 *   orderHint → priority → 시드 순) 중 specSchema.fields 가 있는 첫 항목 id. 요구사항 전체는 싣지 않는다(LCP·ws-data 크기).
 *   없으면 키 없음(클라이언트는 /{slug} 폴백).
 *   286 U3c·U3d: 대표 타입(시드 순 첫 노출 타입, D11 ①)에만 homeExplain(엔진 homeAExplainOf — 시드 값 그대로). 요구사항은 여전히 싣지 않는다
 *   (홈 문서에 부분 요구사항이 실리면 layerLinks·L2·L8 의 판정이 바뀐다).
 */
export function homeTypes(m: {
  types: readonly Pick<TypeModel, 'pub' | 'requirements' | 'bundles' | 'homeScenes'>[];
  vets: SiteModel['vets'];
}, includeVetSummary = true): WsPageData['data']['types'] {
  // L-4: 목록 상한을 적용하기 전의 공개 병원만 집계한다(비공개 시드 행은 projectSite 에서 제외됨).
  const treated = new Set((includeVetSummary ? m.vets : []).flatMap((v) => (Array.isArray(v.treats) ? v.treats : [])));
  return m.types.map((t, i) => {
    const itemId = checkTargetId(t);
    const explain = i === 0 ? homeAExplainOf(t.requirements.map((x) => x.pub)) : null;
    // 286 U3b: /{slug}/setup 이 있는 타입(routes.ts 와 같은 조건 — 노출 구성안 1개 이상)만 setupAvailable.
    return {
      ...t.pub,
      ...(treated.has(t.pub.id) ? { homeVetListed: true as const } : {}),
      ...(itemId ? { specCheckItemId: itemId } : {}),
      ...(t.bundles.length > 0 ? { setupAvailable: true as const } : {}),
      ...(explain ? { homeExplain: explain } : {}),
      // 359 D-3: 대표 타입에만, 그 타입이 장면 허용 종일 때만(project.ts — engine publicHomeScenes). 없으면 키 없음.
      ...(i === 0 && t.homeScenes ? { homeScenes: t.homeScenes } : {}),
    };
  });
}

/** 시작 카드 순서(286 U3b, R3 시안 v1b) — client home/StartCards.tsx STARTER_ACTIONS 와 같은 값. */
export const STARTER_ACTIONS = ['CHECKLIST', 'SPEC_CHECK', 'SETUP'] as const satisfies readonly LinkedAction[];
export type StarterAction = (typeof STARTER_ACTIONS)[number];

/**
 * 시작 카드 노출 판정(fail-closed, 286 D12 ①) — 노출 타입이 0이면 전부 숨김. CHECKLIST = 노출 타입 1↑,
 *   SPEC_CHECK = specCheckItemId 가 있는 타입 1↑, SETUP = setupAvailable 타입 1↑. 대상이 없는 카드는 자리표시 없이 빠진다.
 *   client home/StartCards.tsx starterActions 와 같은 규칙(같은 ws-data types 입력).
 */
export function starterActions(types: WsPageData['data']['types']): StarterAction[] {
  if (types.length === 0) return [];
  return STARTER_ACTIONS.filter((x) =>
    x === 'SPEC_CHECK' ? types.some((t) => typeof t.specCheckItemId === 'string' && t.specCheckItemId !== '') : x === 'SETUP' ? types.some((t) => t.setupAvailable === true) : true,
  );
}

/**
 * 「처음 준비, 여기서 시작해요」(286 U3b) — client home/StartCards.tsx 와 같은 마크업. RailSection kind=starter layout=grid3.
 *   카드 = li > a.ws-starter(사진 자리 + 제목·화살표 + 한 줄). 정적 href = /pick(무JS: L1 → 타입 홈), 하이드레이션 후 의도 보존(intent.ts).
 *   카드 안 카드·상태 칩·수치 없음. 카드 0개면 섹션 자체가 없다.
 */
/** 시작 카드 → 홈 A 장면 키(engine HOME_A_SCENE_PHOTOS) — 359 D-3. */
const STARTER_SCENE: Readonly<Record<StarterAction, 'startChecklist' | 'startSpecCheck' | 'startSetup'>> = {
  CHECKLIST: 'startChecklist',
  SPEC_CHECK: 'startSpecCheck',
  SETUP: 'startSetup',
};

function homeStarters(types: WsPageData['data']['types']): string[] {
  const acts = starterActions(types);
  if (acts.length === 0) return [];
  // 359 D-3: 장면 사진은 대표 타입(types[0])의 homeScenes 에서만 — 장면 허용 종이 아니면 키가 없어 빈 자리.
  const scenes = types[0]?.homeScenes;
  const items = acts.map((x) => {
    const c = COPY.homeA.starters[x];
    return [
      `<li class="ws-starter-item"><a class="ws-starter" data-ws-action="start-card" data-ws-intent="${x}" href="${PICK_PATH}">`,
      // 사진 자리 — 사용 가능 사진이 없으면 지금 그대로 빈 블록(photoTile, 359 단계 4).
      photoTile(scenes?.[STARTER_SCENE[x]], 'ws-starter-photo', x === acts[0]), // 첫 카드 = 모바일 LCP
      `<span class="ws-starter-head"><span class="ws-t-cta ws-starter-title">${h(c.title)}</span><span class="ws-starter-go">${PICK_BAR_ARROW}</span></span>`,
      `<span class="ws-t-meta ws-muted ws-starter-sub">${h(c.sub)}</span>`,
      '</a></li>',
    ].join('');
  });
  return [railSection({ id: 'starters', kind: 'starter', layout: 'grid3', titleHtml: h(COPY.homeA.startersTitle), items })];
}

/** 홈 A 설명 섹션 화살표 링크 꼬리(장식) — client home/Explain.tsx Arrow 와 같은 마크업. */
const HOME_ARROW = '<span aria-hidden="true"> →</span>';

/** 설명 섹션 머리(h2 display + 리드 문단) — client home/Explain.tsx ExplainHead 와 같은 마크업. */
function explainHead(id: string, title: string, lead: string): string {
  return `<div class="ws-home-sec-head"><h2 id="${a(id)}" class="ws-t-display ws-home-sec-title">${h(title)}</h2><p class="ws-t-body ws-muted ws-home-sec-lead">${h(lead)}</p></div>`;
}

/**
 * 홈 A 설명 섹션(286 U3c·U3d·U3e, R3 시안 v1b 순서: 필요/불필요 → 숫자 → 함께 살 집 → 병원) — client home/Explain.tsx 와 같은 태그·클래스·id·aria.
 *   데이터 = 대표 타입(노출 타입 시드 순 첫 번째, D11 ①)의 ws-data types[0].homeExplain(엔진 homeAExplainOf) · 노출 타입 · 노출 병원 — 시드 값 그대로(숫자·이름 창작 0).
 *   노출 타입이 0이면 전부 없음(D12 ①). 사진 = 빈 자리표시(photos.json 전부 SLOT). 병원 = 그룹별 진료 타입 집계만 — 지도 그림 없음(사용권 자산 없음, D14),
 *   이름·주소·위치 0(불변식 ⑧). 확인된 병원 0이면 「확인된 병원이 아직 없어요」(허구 0).
 */
function homeExplain(data: WsPageData['data']): string[] {
  const rep = homeARepType(data.types);
  if (!rep) return [];
  const out: string[] = [];
  const ex = rep.homeExplain;
  if (ex && ex.need.length > 0 && ex.notNow.length > 0) {
    const col = (key: string, title: string, rs: HomeAExplain['need']): string =>
      `<div class="ws-need-col" data-ws-col="${a(key)}"><h3 class="ws-t-cta ws-need-col-title">${h(title)}</h3><ul class="ws-need-list" role="list">${rs
        .map((r) => `<li class="ws-t-body" data-ws-id="supplyRequirements#${a(r.requirementId)}">${h(r.name)}</li>`)
        .join('')}</ul></div>`;
    out.push(
      [
        '<section class="ws-home-sec ws-explain ws-need-split" data-ws-section="need-split" aria-labelledby="ws-sec-need-split-title">',
        '<div class="ws-explain-text">',
        `<p class="ws-t-meta ws-eyebrow ws-explain-eyebrow">${h(formatCopy(COPY.homeA.needEyebrow, { animal: rep.displayName }))}</p>`,
        explainHead('ws-sec-need-split-title', COPY.homeA.needTitle, COPY.homeA.needBody),
        `<a class="ws-home-link" href="${a(hrefOf(`/${rep.slug}`))}">${h(COPY.homeA.needLink)}${HOME_ARROW}</a>`,
        '</div>',
        '<div class="ws-explain-side">',
        photoTile(rep.homeScenes?.explainNeed, 'ws-explain-photo'),
        `<div class="ws-need-cols">${col('need', COPY.homeA.needCol, ex.need)}${col('not-now', COPY.homeA.notNowCol, ex.notNow)}</div>`,
        '</div>',
        '</section>',
      ].join(''),
    );
  }
  const figures = ex ? ex.figures : [];
  if (figures.length > 0) {
    out.push(
      [
        '<section class="ws-home-sec ws-explain ws-figures" data-ws-section="figures" aria-labelledby="ws-sec-figures-title">',
        photoTile(rep.homeScenes?.explainFigures, 'ws-explain-photo'),
        '<div class="ws-explain-text">',
        explainHead('ws-sec-figures-title', COPY.homeA.figuresTitle, COPY.homeA.figuresSub),
        `<p class="ws-t-meta ws-eyebrow ws-explain-eyebrow">${h(formatCopy(COPY.homeA.figuresEyebrow, { animal: rep.displayName }))}</p>`,
        `<ul class="ws-figure-list" role="list">${figures
          .map(
            (figure) =>
              `<li class="ws-figure" data-ws-id="supplyRequirements#${a(figure.requirementId)}"><p class="ws-t-section ws-figure-label">${h(
                figure.base !== null ? `${figure.itemName} ${figure.base}` : figure.itemName,
              )}</p><p class="ws-figure-num"><span class="ws-figure-value">${h(figureValueText(figure))}</span><span class="ws-figure-unit">${h(
                figure.unit ? `${figure.unit} ${SPEC_WORDS.gte}` : SPEC_WORDS.gte,
              )}</span></p></li>`,
          )
          .join('')}</ul>`,
        `<a class="ws-home-link" href="${a(hrefOf(`/${rep.slug}/check/${figures[0].itemId}`))}">${h(COPY.homeA.figuresLink)}${HOME_ARROW}</a>`,
        '</div>',
        '</section>',
      ].join(''),
    );
  }
  // 함께 살 집(D4) — 노출 타입 카드만(PLANNED 는 노출 타입이 아니라 data.types 에 없다), 카드 → 타입 홈. 한 줄 = 시드 oneLiner(없으면 줄 없음).
  out.push(
    railSection({
      id: 'habitats',
      kind: 'habitat',
      layout: 'grid3',
      tone: 'home',
      titleHtml: h(COPY.homeA.habitatsTitle),
      lead: [COPY.homeA.habitatsLead],
      // 소동물 먼저, 앵무새 뒤(묶음 안은 시드 순서) — client Explain 과 같은 규칙.
      items: [...data.types].sort((x, y) => Number(x.group === 'PARROT') - Number(y.group === 'PARROT')).map((t) =>
        [
          `<li class="ws-starter-item"><a class="ws-starter ws-habitat" href="${a(hrefOf(`/${t.slug}`))}" data-ws-id="animalTypes#${a(t.id)}">`,
          // 359: 종별 종 자리 사진(engine resolvePhoto habitat) — 다른 종 장면 대체 없음(D-1 A).
          photoTile(t.photos?.habitat, 'ws-starter-photo'),
          `<span class="ws-starter-head"><span class="ws-t-cta ws-starter-title">${h(t.displayName)}</span><span class="ws-starter-go">${PICK_BAR_ARROW}</span></span>`,
          t.oneLiner ? `<span class="ws-t-meta ws-muted ws-starter-sub">${h(t.oneLiner)}</span>` : '',
          '</a></li>',
        ].join(''),
      ),
    }),
  );
  const rows = homeAVetRows(data.types, data.vets);
  out.push(
    [
      '<section class="ws-home-sec ws-explain ws-vet-split" data-ws-section="vet-split" aria-labelledby="ws-sec-vet-split-title">',
      '<div class="ws-explain-text">',
      explainHead('ws-sec-vet-split-title', rows.length > 0 ? COPY.homeA.vetTitle : COPY.homeA.vetTitleEmpty, COPY.homeA.vetSub),
      `<a class="ws-home-link" href="/vet">${h(COPY.homeB.vetLink)}${HOME_ARROW}</a>`,
      '</div>',
      '<div class="ws-explain-side">',
      rows.length > 0
        ? `<ul class="ws-vet-rows" role="list">${rows
            .map(
              (row) =>
                `<li data-ws-group="${a(row.group)}"><span class="ws-t-cta ws-vet-row-name">${h(
                  formatCopy(COPY.homeA.vetRow, { name: COPY.groups[row.group] }),
                )}</span><span class="ws-t-body ws-muted ws-vet-row-types">${h(row.types.map((t) => t.displayName).join(' · '))}</span></li>`,
            )
            .join('')}</ul>`
        : `<p class="ws-t-body ws-muted ws-vet-rows-empty">${h(COPY.homeB.vetEmpty)}</p>`,
      '</div>',
      '</section>',
    ].join(''),
  );
  return out;
}

/** 홈 A — 히어로 · 시작 카드 · 설명 섹션(U3c~e) · 하단 CTA. */
export function renderHome(m: SiteModel, ctx: PageContext): RenderedPage {
  return page(ctx, { title: COPY.site.homeTitle, description: COPY.site.description, crumbs: [HOME], ...homeParts(m, ctx.feed) });
}

/**
 * /save(R5 C-R5-6, D11) — 부모 = 홈 A(저장 타입은 클라이언트만 앎) + L8 정적 본문. noindex(라우트 indexable false).
 *   ws-data 는 홈 부모 화면과 homeVetListed 집계를 공유한다(닫기는 URL만 /로 변경). 입력 폼은 하이드레이션 후(JS 필요).
 */
export function renderSave(m: SiteModel, ctx: PageContext): RenderedPage {
  const aside = [
    '<aside class="ws-layer" id="ws-layer" data-ws-layer="L8" role="dialog" aria-labelledby="ws-layer-title">',
    `<h2 id="ws-layer-title">${h(COPY.save.title)}</h2>`,
    layerClose('/'),
    `<p>${h(COPY.save.description)}</p>`,
    `<p class="ws-meta">${h(COPY.save.noAds)}</p>`,
    `<noscript><p>${h(COPY.checkLayer.noScript)}</p></noscript>`,
    '</aside>',
  ].join('\n');
  return page(ctx, {
    title: `${COPY.save.title}${COPY.site.titleSuffix}`,
    description: COPY.save.description,
    crumbs: [HOME, { name: COPY.save.title, path: '/save' }],
    ...homeParts(m, ctx.feed),
    aside,
  });
}

/** 친구 선택 CTA(K1, 51 레인 A ③) — JS 없이 /pick, 하이드레이션 후 client 가 L1 로 가로챈다. client StartBand 와 같은 클래스. */
export function pickCta(label: string): string {
  return `<a class="ws-btn ws-btn--fill" data-ws-action="pick-animal" href="${PICK_PATH}">${h(label)}</a>`;
}

/** 히어로 선택 바 화살표(장식) — client home/Hero.tsx PICK_BAR_ARROW 와 같은 SVG. */
export const PICK_BAR_ARROW =
  '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M5 12h14M13 6l6 6-6 6"/></svg>';

/**
 * 홈 A 상품 구역(피드 변형만) — client home/HomeProducts.tsx 의 첫 렌더(목록 읽기 전)와 같은 마크업.
 *   동물 탭 + 읽는 중 줄 + 그 동물 홈 링크. 상품 행·제휴 링크는 여기 없다(클라가 고른 동물의 파일만 읽는다).
 */
function homeProducts(types: WsPageData['data']['types'], feed?: PageFeed): string[] {
  const shown = (feed?.data.home?.types ?? []).flatMap((x) => types.filter((t) => t.id === x.typeId));
  if (shown.length === 0) return [];
  const tabs = shown.map((t, i) => `<li><button type="button" class="ws-home-tab" aria-pressed="${i === 0}">${h(t.displayName)}</button></li>`).join('');
  return [
    '<section class="ws-home-products" data-ws-section="products" aria-labelledby="ws-home-products-title">',
    `<h2 id="ws-home-products-title" class="ws-t-section">${h(COPY.homeA.productsTitle)}</h2>`,
    `<ul class="ws-home-tabs" role="list" aria-label="${a(COPY.homeA.productsTabs)}">${tabs}</ul>`,
    `<p class="ws-t-body ws-muted ws-home-products-wait" role="status">${h(COPY.feed.loadingTitle)}</p>`,
    `<p class="ws-home-products-more"><a class="ws-home-link" href="${a(hrefOf(`/${shown[0].slug}`))}">${h(formatCopy(COPY.homeA.productsLink, { animal: shown[0].displayName }))}${HOME_ARROW}</a></p>`,
    '</section>',
  ];
}

/**
 * 홈 A 본문(R3 시안 v1b, 286 U3a) — client home/HomeA.tsx(Hero · StartBand)와 같은 태그·클래스·id·aria.
 *   히어로 = h1 + 부제 + 선택 바(a href=/pick — 입력 아님, 하이드레이션 후 L1) · 하단 CTA = 문장 + 채운 버튼 1(a href=/pick).
 *   후기 섹션 없음(D6: 홈 후기 비노출, ws-data testimonials 도 싣지 않는다 — 노출 경로 0 일치). 저장 타입("이어서")은 클라이언트만 알므로 정적 0.
 *   U3b(시작 카드)·U3c~e(설명 섹션 homeExplain) 는 히어로와 하단 CTA 사이.
 */
function homeParts(m: SiteModel, feed?: PageFeed): { main: string[]; mainClass: string; data: WsPageData['data'] } {
  const vets = homeVets(m);
  const types = homeTypes(m);
  const data: WsPageData['data'] = { ...emptyData(), types, vets };
  if (feed) data.feed = feed.data;
  return {
    main: [
      '<section class="ws-hero" data-ws-section="hero" aria-labelledby="ws-hero-title">',
      `<h1 id="ws-hero-title" class="ws-t-display ws-hero-title">${h(COPY.homeA.heroTitle)}</h1>`,
      `<p class="ws-t-body ws-muted ws-hero-sub">${h(COPY.homeA.heroSub)}</p>`,
      `<a class="ws-pick-bar" data-ws-action="pick-animal" href="${PICK_PATH}"><span class="ws-pick-bar-label">${h(COPY.homeA.heroBar)}</span><span class="ws-pick-bar-go">${PICK_BAR_ARROW}</span></a>`,
      '</section>',
      ...homeProducts(types, feed),
      ...homeStarters(types),
      ...homeExplain(data),
      '<section class="ws-start" data-ws-section="start" aria-labelledby="ws-start-title">',
      `<div class="ws-start-text"><h2 id="ws-start-title" class="ws-t-display ws-start-title">${h(COPY.homeA.startTitle)}</h2><p class="ws-t-body ws-muted">${h(COPY.homeA.startBody)}</p></div>`,
      pickCta(COPY.homeA.startCta),
      '</section>',
    ],
    mainClass: 'ws-home-a',
    data,
  };
}

/** 타입 카드 li — /pick(L1 정적 본문)·/{group} 공유 단일 헬퍼(56 G3 D4). */
function typeCard(ctx: PageContext, t: TypeModel): string {
  const alias = t.pub.aliases[0] ? `<span class="ws-t-meta ws-picker-muted">${h(formatCopy(COPY.homeB.aliasLine, { alias: aliasWithParticle(t.pub.aliases[0]) }))}</span>` : '';
  return `<li><a class="ws-type-card" href="${a(hrefOf(`/${t.slug}`))}" data-ws-id="animalTypes#${a(t.id)}">${mascotAvatar(ctx, t.pub.mascot, 'brand-soft', 'type')}<span class="ws-t-cta">${h(t.pub.displayName)}</span>${alias}</a></li>`;
}

/**
 * /pick(K1, 51 레인 A ④) — 부모 = 홈 A + L1(친구 선택) 정적 본문. noindex·sitemap 제외·canonical /. ws-data = 홈과 같은 값, route.kind PICK, layer null
 *   (/save 의 L8 딥링크와 같은 방식 — 클라이언트가 route.kind/경로로 L1 을 연다). 타입 카드는 /{slug} 문서 링크(JS 없이 선택 = 이동).
 *   "잘 모르겠어요"(검색)는 JS 필요 — 정적으로는 별명 목록을 같은 링크로 보여 준다(후보 안내 문구 포함, 종 확정 아님).
 *   286 U4: 제목 = picker.title(홈 선택 바와 같은 문장) + 그룹 부제. 클라이언트 L1 의 그룹 「선택 → 주 버튼」은 JS 상호작용이라
 *   정적 본문은 그룹별 노출 타입 링크를 그대로 펼친다(하이드레이션 때 걷힘 — removePrerenderedLayer).
 */
export function renderPick(m: SiteModel, ctx: PageContext): RenderedPage {
  const card = (t: TypeModel): string => typeCard(ctx, t);
  const groups = ANIMAL_GROUPS.flatMap((g) => {
    const ts = m.types.filter((t) => t.pub.group === g);
    if (ts.length === 0) return [];
    // 클라이언트 AnimalPicker 종류 단계와 같은 조건(일반 참고 정보가 없는 종 2 이상 → /compare 존재).
    const compare = ts.filter((t) => !t.pub.generalInfo).length >= 2 ? `<p class="ws-compare-link"><a href="${a(COMPARE_PATH)}">${h(COPY.compare.title)}</a></p>` : '';
    return [`<section class="ws-picker-group" data-ws-group="${a(g)}"><h3 class="ws-t-section">${h(COPY.groups[g])}</h3><ul class="ws-picker-grid">${ts.map(card).join('')}</ul>${compare}</section>`];
  });
  const aliased = m.types.filter((t) => t.pub.aliases.length > 0);
  const unsure = aliased.length
    ? [
        '<section class="ws-picker-unsure-static" data-ws-step="unsure">',
        `<h3 class="ws-t-section">${h(COPY.picker.unsure)}</h3>`,
        `<p class="ws-t-meta ws-picker-muted" data-ws-note="candidate">${h(COPY.picker.candidateNote)}</p>`,
        `<ul class="ws-picker-cands">${aliased
          .map(
            (t) =>
              `<li class="ws-picker-cand"><a href="${a(hrefOf(`/${t.slug}`))}" data-ws-id="animalTypes#${a(t.id)}"><span class="ws-t-cta">${h(t.pub.displayName)}</span> <span class="ws-t-meta ws-picker-muted">${h(formatCopy(COPY.homeB.aliasLine, { alias: aliasWithParticle(t.pub.aliases.join(', ')) }))}</span></a></li>`,
          )
          .join('')}</ul>`,
        '</section>',
      ].join('\n')
    : '';
  const aside = [
    '<aside class="ws-layer" id="ws-layer" data-ws-layer="L1" role="dialog" aria-labelledby="ws-layer-title">',
    `<h2 id="ws-layer-title">${h(COPY.picker.title)}</h2>`,
    layerClose('/'),
    '<div class="ws-layer-body ws-picker" data-ws-step="groups">',
    `<p class="ws-t-body ws-picker-muted">${h(COPY.picker.groupsLead)}</p>`,
    ...(groups.length ? groups : [`<p class="ws-t-body ws-picker-muted" data-ws-empty="types">${h(COPY.planned.title)}</p>`]),
    unsure,
    '</div>',
    '</aside>',
  ]
    .filter((x) => x !== '')
    .join('\n');
  return page(ctx, {
    title: `${COPY.picker.title}${COPY.site.titleSuffix}`,
    description: `${COPY.picker.title}. ${COPY.site.description}`,
    crumbs: [HOME, { name: COPY.picker.title, path: PICK_PATH }],
    ...homeParts(m, ctx.feed),
    aside,
  });
}

/** /{family} — 그룹 표시명 h1 + 안내 + 같은 첫 세그먼트를 쓰는 노출 타입 카드(시드 순, 56 G3). */
export function renderFamily(m: SiteModel, ctx: PageContext): RenderedPage {
  const ts = m.types.filter((t) => t.family === ctx.route.family);
  const name = familyName(ctx.route.family ?? '');
  return page(ctx, {
    title: `${name}${COPY.site.titleSuffix}`,
    description: `${name}. ${COPY.site.description}`,
    crumbs: [HOME, { name, path: ctx.route.path }],
    main: [
      `<h1>${h(name)}</h1>`,
      `<p class="ws-t-body ws-family-intro">${h(COPY.group.intro)}</p>`,
      '<ul class="ws-picker-grid ws-family-grid">',
      ...ts.map((t) => typeCard(ctx, t)),
      '</ul>',
      ...(comparableTypes(m).filter((t) => t.family === ctx.route.family).length >= 2
        ? [`<p class="ws-compare-link"><a href="${a(COMPARE_PATH)}">${h(COPY.compare.title)}</a></p>`]
        : []),
    ],
    data: { ...emptyData(), types: allTypes(m) },
  });
}

/**
 * /supplies — SupplyCategory 순서, 노출 항목 ≥1 카테고리만(스펙33 §5.6 D-49), 그룹 section + SupplyRow(글리프 + 이름 + ›, D-48).
 *   노출 항목이 없으면 그룹 0 + 빈 상태. 상품·가격·마스코트 0.
 */
export function renderSupplies(m: SiteModel, ctx: PageContext): RenderedPage {
  const row = (i: SiteModel['items'][number]): string => {
    const glyph = m.cat.supplyItems.get(i.id)?.glyph;
    const g = typeof glyph === 'string' && glyph.trim() !== '' ? `<span class="ws-supply-glyph" aria-hidden="true">${h(glyph)}</span>` : '';
    return `<li data-ws-id="supplyItems#${a(i.id)}"><a class="ws-supply-row" href="${a(hrefOf(`/supplies/${i.id}`))}">${g}<span class="ws-supply-name">${h(i.name)}</span><span class="ws-supply-chevron" aria-hidden="true">›</span></a></li>`;
  };
  const cells = SUPPLY_CATEGORIES.flatMap((c) => {
    const items = m.items.filter((i) => i.category === c);
    if (items.length === 0) return [];
    return [`<section class="ws-category" data-ws-category="${a(c)}"><h2>${h(COPY.categories[c])}</h2><ul class="ws-supply-rows">${items.map(row).join('')}</ul></section>`];
  });
  return page(ctx, {
    title: `${COPY.supplies.title}${COPY.site.titleSuffix}`,
    description: COPY.supplies.intro,
    crumbs: [HOME, { name: COPY.supplies.title, path: '/supplies' }],
    main: [
      `<h1>${h(COPY.supplies.title)}</h1>`,
      `<p>${h(m.items.length ? COPY.supplies.intro : COPY.supplies.empty)}</p>`,
      ...cells,
    ],
    data: { ...emptyData(), types: headerTypes(m) },
  });
}

/** /supplies/{item} — "어떤 친구의 기준을 볼까요?" + 이 항목을 노출하는 타입. /supplies/{item}/{type} 은 같은 부모 + L4. */
/** 엔진 ownedItems 키 = 케이지 SupplyItem id(client context/cageStore CAGE_ITEM_ID 와 같은 값). */
const CAGE_ITEM_ID = 'cage';

/**
 * 387(384 D1·D2): /supplies/{item}/{type} ws-data 요구사항·상품 — 이 문서에서 여는 L4·L5·L6 이 대조 타입 문서(/{slug}/supplies/{item})와
 *   같은 판정을 내도록 같은 종의 필요한 것만 싣는다. 노출 경로는 타입 문서와 같다: t.requirements(노출 요구사항, 엔진 순서) · t.products
 *   (규격 → 검수 → 선호, 미달 0 · VERIFIED 만). 그 안에서 고르기만 한다(재정렬·추가 노출 0).
 *     ① 이 품목 ② 대안 품목(대안의 대안까지 — 이 문서에서 push 로 여는 대안 L4 가 같은 대안 목록을 그리게)
 *     ③ 케이지(L4 호환 서브카드·L5 케이지 줄·L6 자체 최소 규격) ④ 케이지와 호환 규칙이 있는 품목(L6 용품 간 호환 — 공개 카탈로그 규칙, 이 종 프로필 범위)
 *   ③④도 L5에서 L4로 열 수 있으므로 모두 재귀 대안과 상품까지 싣는다(L4 「기준에 맞는 준비물」·L7).
 */
function supplyItemTypeData(m: SiteModel, t: TypeModel, r: TypeModel['requirements'][number]): Pick<WsPageData['data'], 'requirements' | 'products'> {
  const byItem = new Map(t.requirements.map((x) => [x.item.id, x]));
  const layered = new Set<string>();
  const queue = [r.item.id, CAGE_ITEM_ID];
  for (const c of m.catalog.compatibilityRules) {
    if (c.careProfileId && c.careProfileId !== t.pub.careProfileId) continue;
    const other = c.a === CAGE_ITEM_ID ? c.b : c.b === CAGE_ITEM_ID ? c.a : null;
    if (other !== null) queue.push(other);
  }
  while (queue.length > 0) {
    const id = queue.shift() as string;
    const x = byItem.get(id);
    if (!x || layered.has(id)) continue;
    layered.add(id);
    queue.push(...x.pub.item.alternativeIds);
  }
  return {
    requirements: t.requirements.filter((x) => layered.has(x.item.id)).map((x) => x.pub),
    products: t.products.filter((p) => layered.has(p.supplyItemId)),
  };
}

export function renderSupplyItem(m: SiteModel, ctx: PageContext): RenderedPage {
  const it = m.items.find((i) => i.id === ctx.route.itemId);
  if (!it) throw new Error(`pages: 노출 항목 ${ctx.route.itemId} 없음`);
  const ts = m.types.filter((t) => it.typeIds.includes(t.id));
  const crumbs: Crumb[] = [HOME, { name: COPY.supplies.title, path: '/supplies' }, { name: it.name, path: `/supplies/${it.id}` }];
  let aside: string | undefined;
  let typeId: string | undefined;
  let header: TypeModel | undefined;
  let footerAff = false;
  let footerAli = false;
  let itemWhy = '';
  const data: WsPageData['data'] = { ...emptyData(), types: allTypes(m) };
  if (ctx.route.kind === 'SUPPLY_ITEM_TYPE') {
    const t = ts.find((x) => x.id === ctx.route.typeId);
    const r = t?.requirements.find((x) => x.item.id === it.id);
    if (!t || !r) throw new Error(`pages: ${ctx.route.typeId} × ${it.id} 노출 요구사항 없음`);
    aside = layerL4(t, r, `/supplies/${it.id}`, ctx.feed);
    footerAff = affiliateDisclosureOn(r.pub.searchLinks) || feedLinksOn(ctx.feed, it.id);
    footerAli = feedLinksOn(ctx.feed, it.id, 'ALIEXPRESS');
    typeId = t.id;
    header = t;
    itemWhy = r.pub.why;
    crumbs.push({ name: t.pub.displayName, path: ctx.route.path });
    const sit = supplyItemTypeData(m, t, r);
    data.requirements = sit.requirements;
    data.products = sit.products;
    data.testimonials = specCheckTestimonials(m, t.id); // D6-B: 여기서 연 L4 → L5 결과 아래 후기(타입 페이지와 같은 1건)
    // 387: 피드 변형은 이 문서 요구사항 중 블록 있는 품목 모두. 정적 L4·고지는 위에서 원래 품목만 판정, 레일은 0.
    if (ctx.feed) data.feed = ctx.feed.data;
  }
  // 301: 이 항목 팁이 있는 타입만 — /{slug}/tips#ws-tips-{cat}. 없으면 0줄.
  const tipLinks = ts.flatMap((t) => {
    const href = tipsHrefOf(t, it.id);
    return href === null ? [] : [`<li data-ws-id="animalTypes#${a(t.id)}"><a href="${a(href)}">${h(t.pub.displayName)} · ${h(COPY.tips.entry)}</a></li>`];
  });
  const tipEntries = tipLinks.length ? ['<ul class="ws-tips-entries">', ...tipLinks, '</ul>'] : [];
  return page(ctx, {
    title: `${it.name}${header ? ` · ${header.pub.displayName}` : ''}${COPY.site.titleSuffix}`,
    // 설명문이 겹치지 않게 항목명(·친구 이름)을 앞에 둔다.
    description: header && itemWhy ? `${header.pub.displayName} ${it.name}. ${itemWhy}` : `${it.name}. ${COPY.supplies.intro}`,
    crumbs,
    main: [
      `<h1 data-ws-id="supplyItems#${a(it.id)}">${h(it.name)}</h1>`,
      // 356: /supplies/{item}/{type} 는 종 라우트(L4 딥링크) — 일반 참고 정보 타입이면 고지 1회(main 머리), L4 는 출처 라벨만.
      ...(header && header.pub.generalInfo ? [generalInfoNote(header)] : []),
      `<p>${h(COPY.supplies.chooseAnimal)}</p>`,
      '<ul class="ws-types">',
      ...ts.map(
        (t) =>
          `<li data-ws-id="animalTypes#${a(t.id)}"><a href="${a(hrefOf(`/supplies/${it.id}/${t.id}`))}">${h(t.pub.displayName)}</a></li>`,
      ),
      '</ul>',
      ...tipEntries,
    ],
    aside,
    typeId,
    header,
    footerAff,
    footerAli,
    data,
  });
}

/**
 * S15 /vet · /vet/{region} — 「주변 병원·소동물 샵 찾기」(client vet/VetPage.tsx 와 같은 태그·클래스·id·문구, 하이드레이션 전후 동일).
 *   시·군·구 텍스트 입력 + 네이버 지도 검색 딥링크 2개(engine naverMapSearchUrl, 새 창, 키 0 — 외부 요청 0).
 *   불변식 ⑧: 위치 권한·현재 위치 0, 입력값 저장 0. /vet/{region} 은 지역 이름을 입력칸 처음 값과 링크 검색어에만 쓴다.
 *   불변식 ⑤: 「병원에 문의」(COPY.vet.visitNote)까지만. 기존 병원 목록·지역 칩·필터·지도 블록은 그리지 않는다(데이터·라우트는 보존 —
 *   ws-data vets 는 이전과 같다). 지도 키 유무(ctx.vetMap)와 관계없이 data-ws-vet-layout="list"(클라 고정값).
 */
export const VET_REGION_INPUT_ID = 'ws-vet-region';

/** 지역(앞뒤 공백 정리·연속 공백 1칸) + 검색어 → 네이버 지도 검색 URL(client vetSearchUrl 과 같은 규칙). */
export function vetSearchUrl(region: string, query: string): string {
  const r = region.trim().replace(/\s+/g, ' ');
  return naverMapSearchUrl(r ? `${r} ${query}` : query);
}

/** 새 창 지도 링크(client VetPage link() 와 같은 마크업). */
function vetSearchLink(href: string, label: string, variant: 'fill' | 'outline'): string {
  return `<a class="ws-btn ws-btn--${variant}" href="${a(href)}" target="_blank" rel="noopener noreferrer">${h(label)}<span class="ws-visually-hidden">${h(` ${COPY.a11y.newWindow}`)}</span></a>`;
}

export function renderVet(m: SiteModel, ctx: PageContext): RenderedPage {
  const region = ctx.route.region;
  const vets = sortVets(region === undefined ? m.vets : m.vets.filter((v) => v.region === region));
  const text = region ?? '';
  const crumbs: Crumb[] = [HOME, { name: COPY.vet.searchTitle, path: '/vet' }];
  if (region !== undefined) crumbs.push({ name: region, path: ctx.route.path });
  // React 출력과 같게 요소 사이 공백 0(한 줄).
  const search = [
    '<div class="ws-vet-search">',
    `<p class="ws-vet-search-field"><label for="${VET_REGION_INPUT_ID}">${h(COPY.vet.regionLabel)}</label><input id="${VET_REGION_INPUT_ID}" type="text" name="region" value="${a(text)}" placeholder="${a(COPY.vet.regionPlaceholder)}" autocomplete="off" maxlength="40"></p>`,
    `<noscript><p class="ws-vet-hint">${h(COPY.vet.noScript)}</p></noscript>`,
    `<p class="ws-vet-search-links">${vetSearchLink(vetSearchUrl(text, COPY.vet.vetQuery), COPY.vet.vetLink, 'fill')}${vetSearchLink(vetSearchUrl(text, COPY.vet.shopQuery), COPY.vet.shopLink, 'outline')}</p>`,
    `<p class="ws-vet-hint">${h(COPY.vet.searchPrivacy)}</p>`,
    `<p class="ws-vet-hint">${h(COPY.vet.visitNote)}</p>`,
    '</div>',
  ].join('');
  return page(ctx, {
    title: `${region ? `${region} · ` : ''}${COPY.vet.searchTitle}${COPY.site.titleSuffix}`,
    description: COPY.vet.searchLead,
    crumbs,
    main: [`<h1>${h(COPY.vet.searchTitle)}</h1><p class="ws-vet-note">${h(COPY.vet.searchLead)}</p>${search}`],
    mainAttrs: { 'data-ws-vet-layout': 'list' },
    mainClass: 'ws-vet-page',
    data: { ...emptyData(), types: headerTypes(m), vets },
  });
}

/**
 * /credits — CC BY 계열 사진 저작자 표시(C6, S1 M-3). R4 D6: 항상 생성(noindex·sitemap 제외), 0건이면 빈 상태.
 *   항목마다 장면 · 저작자 · 라이선스명(증서 링크) · 수정 여부 · 원본 링크(출처 사이트명).
 */
/** 사진 source 코드 → "표시명 · "(copy credits.sourceName). 이름 없는 코드는 원시 코드 대신 생략(원본 링크만). */
function sourceLabel(code: string): string {
  const names: Readonly<Record<string, string>> = COPY.credits.sourceName;
  const name = Object.prototype.hasOwnProperty.call(names, code) ? names[code] : undefined;
  return typeof name === 'string' && name !== '' ? `${h(name)} · ` : '';
}

export function renderCredits(m: SiteModel, ctx: PageContext): RenderedPage {
  const items = m.credits.map((c) =>
    [
      `<li class="ws-credit" data-ws-id="photos#${a(c.id)}">`,
      `<p class="ws-credit-scene">${h(c.scene)}</p>`,
      c.author ? `<p>${h(COPY.credits.author)}: <span class="ws-credit-author">${h(c.author)}</span></p>` : '',
      `<p>${h(COPY.credits.license)}: ${externalLink(c.licenseUrl, c.licenseName)}</p>`,
      `<p>${h(COPY.credits.modified)}: ${h(c.modified ? COPY.credits.modifiedYes : COPY.credits.modifiedNo)}</p>`,
      `<p>${h(COPY.credits.source)}: ${sourceLabel(c.source)}${externalLink(c.sourceUrl, COPY.credits.original)}</p>`,
      '</li>',
    ]
      .filter((x) => x !== '')
      .join(''),
  );
  return page(ctx, {
    title: `${COPY.credits.title}${COPY.site.titleSuffix}`,
    description: COPY.credits.intro,
    crumbs: [HOME, { name: COPY.credits.title, path: '/credits' }],
    main: [
      `<h1>${h(COPY.credits.title)}</h1>`,
      `<p>${h(COPY.credits.intro)}</p>`,
      items.length ? ['<ul class="ws-credits">', ...items, '</ul>'].join('\n') : `<p class="ws-empty">${h(COPY.credits.empty)}</p>`,
    ],
    data: { ...emptyData(), types: allTypes(m) },
  });
}

function privacyBlock(b: PrivacyBlock): string {
  const t = (s: string): string => linkMailto(fillTokens(h(s)));
  // 96 S2: 셀 둘째 줄 보조(받는 때) — 같은 셀 안 span(block), 열은 늘리지 않는다.
  const cell = (c: PrivacyCell): string => (typeof c === 'string' ? t(c) : `${t(c.text)}<span class="ws-t-meta ws-privacy-meta">${t(c.meta)}</span>`);
  if ('p' in b) {
    // 96 N2: 문단 끝 내부 텍스트 링크(외부 링크 0 — assertInternalHref).
    const link = b.link ? ` <a href="${a(assertInternalHref(b.link.href))}">${h(b.link.text)}</a>` : '';
    return `<p>${t(b.p)}${link}</p>`;
  }
  if ('ul' in b) return `<ul>${b.ul.map((x) => `<li>${t(x)}</li>`).join('')}</ul>`;
  const { caption, head, rows } = b.table;
  // 96 S3: 가로 스크롤 래퍼 없음 — 390 에서 표가 폭 안에 들어오는 것은 e2e/static.spec 이 검사.
  return [
    `<table class="ws-privacy-table"><caption>${t(caption)}</caption>`,
    `<thead><tr>${head.map((c) => `<th scope="col">${t(c)}</th>`).join('')}</tr></thead>`,
    `<tbody>${rows.map((r) => `<tr>${r.map((c, i) => (i === 0 ? `<th scope="row">${cell(c)}</th>` : `<td>${cell(c)}</td>`)).join('')}</tr>`).join('')}</tbody>`,
    '</table>',
  ].join('');
}

/**
 * /privacy(계획 86 P8) — 개인정보 처리방침. 항상 생성, 색인·sitemap 포함(오케스트레이터 2026-10-25). /credits 와 같은 page() 틀.
 *   본문 = privacy-content.ts(구조화 섹션). 기간 숫자는 privacy/policy.ts 단일 출처 → span[data-ws-policy](compliance C9-PRIVACY 대조).
 *   Kenny 미정 값은 {{KENNY:키}} 그대로 — production 산출물이면 compliance FAIL.
 */
export function renderPrivacy(m: SiteModel, ctx: PageContext, policy: PrivacyPolicy = PRIVACY_POLICY): RenderedPage {
  const p = policy;
  const anchor = (id: string): string => `privacy-${id}`;
  const toc = [
    '<nav class="ws-privacy-toc" aria-labelledby="ws-privacy-toc-title">',
    `<h2 id="ws-privacy-toc-title">${h(COPY.privacy.toc)}</h2>`,
    `<ol>${p.sections.map((s) => `<li><a href="#${a(anchor(s.id))}">${h(s.title)}</a></li>`).join('')}</ol>`,
    '</nav>',
  ].join('\n');
  const sections = p.sections.map((s, i) =>
    [
      `<section class="ws-privacy-section" id="${a(anchor(s.id))}" data-ws-privacy-section="${a(s.id)}" aria-labelledby="${a(`${anchor(s.id)}-title`)}">`,
      `<h2 id="${a(`${anchor(s.id)}-title`)}">${h(`${i + 1}. ${s.title}`)}${s.notApplicable ? ` <span class="ws-pill-chip">${h(COPY.privacy.notApplicable)}</span>` : ''}</h2>`,
      ...s.blocks.map(privacyBlock),
      '</section>',
    ].join('\n'),
  );
  const previous = [
    '<section class="ws-privacy-section" id="privacy-previous" data-ws-privacy-section="previous" aria-labelledby="privacy-previous-title">',
    `<h2 id="privacy-previous-title">${h(COPY.privacy.previousTitle)}</h2>`,
    p.previousVersions.length
      ? `<ul>${p.previousVersions.map((v) => `<li>${h(`${COPY.privacy.version} ${v.version} · ${COPY.privacy.effectiveDate} `)}${fillTokens(h(v.effectiveDate))}</li>`).join('')}</ul>`
      : `<p>${h(COPY.privacy.previousNone)}</p>`,
    '</section>',
  ].join('\n');
  return page(ctx, {
    title: `${COPY.privacy.title}${COPY.site.titleSuffix}`,
    description: COPY.privacy.description,
    crumbs: [HOME, { name: COPY.privacy.title, path: '/privacy' }],
    main: [
      `<h1>${h(COPY.privacy.title)}</h1>`,
      `<p class="ws-privacy-meta ws-t-meta" data-ws-privacy-version="${a(p.version)}">${h(`${COPY.privacy.version} ${p.version} · ${COPY.privacy.effectiveDate} `)}${fillTokens(h(p.effectiveDate))}</p>`,
      ...p.intro.map((x) => `<p>${fillTokens(h(x))}</p>`),
      toc,
      ...sections,
      previous,
    ],
    data: { ...emptyData(), types: allTypes(m) },
  });
}

/** 404 — 동물별 진입 링크(US-001). 한 단계(종)만 — 그룹과 종을 섞지 않는다. */
export function renderNotFound(m: SiteModel, ctx: PageContext): RenderedPage {
  return page(ctx, {
    title: `${COPY.notFound.title}${COPY.site.titleSuffix}`,
    description: COPY.notFound.body,
    crumbs: [HOME],
    main: [
      `<h1>${h(COPY.notFound.title)}</h1>`,
      `<p>${h(COPY.notFound.body)}</p>`,
      '<ul class="ws-groups">',
      ...m.types.map(typeLink),
      '</ul>',
      // 51 레인 A ⑦: 복귀 링크 — 홈·용품·병원(병원 라벨 notFound.vetLink).
      '<ul class="ws-notfound-links">',
      `<li><a href="/">${h(COPY.notFound.home)}</a></li>`,
      `<li><a href="/supplies">${h(COPY.nav.supplies)}</a></li>`,
      `<li><a href="/vet">${h(COPY.notFound.vetLink)}</a></li>`,
      '</ul>',
    ],
    data: { ...emptyData(), types: allTypes(m) },
  });
}
