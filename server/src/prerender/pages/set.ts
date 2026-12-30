// S7 — 세트 상세(/{slug}/setup/{id}) · 구매 목록(/{slug}/setup/{id}/buy) · 공용 리스트(/{slug}/list/{item}) · /search 프리렌더.
//   모델은 sets.ts(engine resolveSetPicks · RequirementModel.products 순서)만 쓴다 — 노출·규격 판정을 여기서 다시 만들지 않는다(불변식 3·6·7).
//   가격: 기본 파일은 피드 없이 만든다(CURATED 가격 null) → 금액 0. 금액은 SetPriceView 가 있을 때만(피드 행).
//   구매 목록은 판매처 묶음 + 「다음 상품 열기 1/N」 한 개씩(타이머 0 — 동작은 클라 S9, 여기서는 data-* 훅만).
//   결제·장바구니·담기 0(불변식 4). 위치 0(불변식 8): 주변 찾기는 지역 없는 네이버 지도 검색 링크만.
//   ws-data 키는 6개 고정(C3-OUT-ID) — 세트 모델은 ws-data 에 싣지 않고 마크업 data-* 로만 둔다.
import { ALI_AFFILIATE_GATE, buildSearchLinks, feedCheckedParts, feedPriceText, figureValueText, minSpecFigure, specLine, type ResolvedSetView, type SetItemView, type SetProductView, type WsPageData } from '../../engine/index.js';
import { COPY, feedCheckedText, formatCopy } from '../copy.js';
import { escapeAttr as a, escapeHtml as h } from '../html.js';
import type { RequirementModel, SiteModel, TypeModel } from '../project.js';
import { listKey, type SetModel } from '../sets.js';
import {
  affNote,
  allTypes,
  externalLink,
  emptyData,
  hrefOf,
  imageTile,
  mainOpen,
  meetsBadge,
  navCurrent,
  photoTile,
  renderFooter,
  renderHead,
  renderHeader,
  ruleText,
  wsData,
  type PageContext,
  type RenderedPage,
} from './common.js';
import { badge as feedBadge, unknownBadge } from './feed.js';
import { ALI_NOTE_MARK, NEW_WINDOW, SET_AFF_NOTE_ID, aliNoteLine, goLink, openerLink, priceLine, shopName } from './offer.js';
import { feedNoteId } from './feed.js';
import { vetSearchUrl } from './misc.js';
import { base, bundlePurpose, crumbsOf, generalInfoNote, tipListSection, tipsEntry, typeData } from './type.js';

function typeOf(m: SiteModel, ctx: PageContext): TypeModel {
  const t = m.types.find((x) => x.id === ctx.route.typeId);
  if (!t) throw new Error(`pages/set: 라우트 ${ctx.route.path} 의 타입 ${String(ctx.route.typeId)} 없음`);
  return t;
}

function setOf(m: SiteModel, ctx: PageContext, t: TypeModel): SetModel {
  const s = (m.sets?.get(t.id) ?? []).find((x) => x.bundle.id === ctx.route.bundleId);
  if (!s) throw new Error(`pages/set: ${t.id} 에 세트 ${String(ctx.route.bundleId)} 없음`);
  return s;
}

function reqOf(t: TypeModel, itemId: string): RequirementModel {
  const r = t.requirements.find((x) => x.item.id === itemId);
  if (!r) throw new Error(`pages/set: ${t.id} 에 노출 요구사항 ${itemId} 없음`);
  return r;
}

/** 상품 한 칸(세트 행·후보·리스트 공용). CURATED 제목은 L7 이 있을 때만 링크. */
function productBody(t: TypeModel, r: RequirementModel, p: SetProductView, where: string, aliNote: string | undefined, listPage = false): string {
  const pub = p.productId ? t.products.find((x) => x.id === p.productId) : undefined;
  const img =
    p.source === 'FEED'
      ? photoTile(r.pub.photo, 'ws-set-photo') // 몰 이미지 핫링크는 피드 블록(L4·홈) 안에만 — 세트 화면은 품목 사진
      : pub?.imageAsset
        ? `<img class="ws-set-thumb" src="${a(pub.imageAsset)}" alt="${a(p.title)}" loading="lazy" decoding="async" width="160" height="160">`
        : imageTile(r.item.glyph);
  const title = pub
    ? `<a class="ws-set-title" href="${a(hrefOf(`${base(t)}/products/${pub.id}`))}">${h(p.title)}</a>`
    : `<span class="ws-set-title">${h(p.title)}</span>`;
  const spec = specLine(r.item.specSchema, p.specValues);
  const specText = spec ? (p.source === 'FEED' ? `${COPY.feed.specPrefix} · ${spec}` : spec) : '';
  return [
    img,
    `<p class="ws-set-name">${title}${p.fixture ? ` <span class="ws-t-label ws-set-fixture">${h(COPY.set.fixtureChip)}</span>` : ''}</p>`,
    specText ? `<p class="ws-t-meta ws-spec">${h(specText)}</p>` : '',
    p.badge === 'LISTED_UNKNOWN'
      ? `<div class="ws-set-badge">${unknownBadge().join('')}</div>`
      : p.badge === 'TOO_SMALL'
        ? `<p class="ws-set-badge"><span class="ws-t-meta ws-catalog-small">${h(COPY.feed.tooSmall)}</span></p>`
        : `<p class="ws-set-badge">${p.badge === 'MEETS_MIN' ? meetsBadge() : feedBadge(p.badge)}</p>`,
    priceLine(p, listPage),
    goLink(p, where, aliNote, p.productId ?? ''),
  ]
    .filter((x) => x !== '')
    .join('');
}

function rowAttrs(it: Pick<SetItemView, 'supplyItemId' | 'picked' | 'qty'>, openIndex: number | null): string {
  const p = it.picked;
  const attrs: string[] = [`data-ws-set-item="${a(it.supplyItemId)}"`];
  if (p) {
    attrs.push(`data-ws-source="${p.source}"`);
    if (p.link && !p.fixture) attrs.push(`data-ws-shop="${a(p.link.shop)}"`);
    attrs.push(`data-ws-qty="${it.qty}"`);
  }
  if (openIndex !== null) attrs.push(`data-ws-open-index="${openIndex}"`);
  return attrs.join(' ');
}

/** 「이미 있어요」 보유 체크(세트 상세·구매 목록 행 공용) — 동작은 클라 S9(setupStore checks, 합계는 setTotals). */
function ownedLine(it: SetItemView): string {
  return `<p class="ws-set-owned"><label><input type="checkbox" name="owned" value="${a(it.supplyItemId)}" data-ws-owned="${a(it.supplyItemId)}"> ${h(COPY.set.owned)}</label> <span class="ws-t-meta">${h(COPY.set.ownedNote)}</span></p>`;
}

/** S9 런타임 강등용 훅 — 피드 후보가 있을 때만(없으면 속성 0, 기존 바이트 그대로). */
function candAttrs(it: SetItemView): string {
  return it.candidateFeedCount > 0 ? ` data-ws-cand-total="${it.candidateTotal}" data-ws-cand-feed="${it.candidateFeedCount}"` : '';
}

/** S9 setPicksAt 입력 — 피드 행을 쓴 세트만(없으면 속성 0). */
function feedFreshAttr(v: ResolvedSetView): Record<string, string> {
  return v.feedFreshMs !== null ? { 'data-ws-feed-fresh': String(v.feedFreshMs) } : {};
}

function setRow(t: TypeModel, it: SetItemView, aliNote: string | undefined, listed: ReadonlySet<string> | undefined): string {
  const r = reqOf(t, it.supplyItemId);
  const head = `<h2 class="ws-set-row-item"><span class="ws-set-glyph" aria-hidden="true">${h(it.glyph)}</span>${h(it.itemName)}${it.qty > 1 ? ` × ${it.qty}` : ''}</h2>`;
  const listHref = hrefOf(`${base(t)}/list/${it.supplyItemId}`);
  // 피드 변형: 상품 목록이 있는 품목은 그 목록이 있는 준비물 화면으로 보낸다.
  const findHref = listed?.has(it.supplyItemId) ? hrefOf(`${base(t)}/supplies/${it.supplyItemId}`) : listHref;
  if (!it.picked) {
    // 빈자리 = 한 줄(품목 · 찾기). 검색어·몰 검색 링크는 리스트 화면(/list/{item})에 있다. 묶음 접힘은 renderSetDetail.
    return [
      `<li class="ws-set-row ws-set-row--empty" ${rowAttrs(it, null)}>`,
      head,
      `<p class="ws-set-all"><a href="${a(findHref)}" aria-label="${a(`${it.itemName} ${COPY.set.findItem}`)}">${h(COPY.set.findItem)} ›</a></p>`,
      '</li>',
    ].join('\n');
  }
  // 제휴 링크는 접힘 안에 두지 않는다(compliance: 숨김·접힘 요소 안 FAIL) — 피드 후보가 보이는 자리는 펼친 목록.
  const open = it.candidates.some((c) => c.source === 'FEED');
  const candHead = h(formatCopy(COPY.set.candidates, { n: it.candidateTotal }));
  const cands =
    it.candidateTotal > 0
      ? [
          `<${open ? 'div' : 'details'} class="ws-set-cands"${candAttrs(it)}>`,
          open ? `<p class="ws-t-label ws-set-cands-head">${candHead}</p>` : `<summary>${candHead}</summary>`,
          `<ul class="ws-set-cand-list">${it.candidates
            .map((c) => `<li class="ws-set-cand" data-ws-source="${c.source}">${productBody(t, r, c, `${t.id}/${it.supplyItemId} 후보`, aliNote)}</li>`)
            .join('')}</ul>`,
          `<p class="ws-set-all"><a href="${a(open ? findHref : listHref)}">${h(formatCopy(COPY.set.candidatesAll, { item: it.itemName }))}</a></p>`,
          open ? '</div>' : '</details>',
        ].join('\n')
      : '';
  return [
    `<li class="ws-set-row ws-set-row--picked" ${rowAttrs(it, null)}>`,
    head,
    `<div class="ws-set-product">${productBody(t, r, it.picked, `${t.id}/${it.supplyItemId}`, aliNote)}</div>`,
    it.reason ? `<p class="ws-set-reason"><span class="ws-t-label">${h(COPY.set.reasonLabel)}</span> ${h(it.reason)}</p>` : '',
    ownedLine(it),
    cands,
    '</li>',
  ]
    .filter((x) => x !== '')
    .join('\n');
}

/** 합계 블록(보유 0 기준). 더할 가격이 없으면 금액 줄 0(0원 금지). */
export function totalsBlock(v: Pick<ResolvedSetView, 'totals'>, withFilled: boolean): string {
  const tt = v.totals;
  return [
    '<div class="ws-set-summary" data-ws-set-summary>',
    withFilled ? `<p class="ws-set-filled">${h(formatCopy(COPY.set.itemsFilled, { n: tt.filled, total: tt.total }))}</p>` : '',
    tt.sumKrw !== null ? `<p class="ws-set-total" data-ws-total="${tt.sumKrw}">${h(formatCopy(COPY.set.total, { amount: feedPriceText(tt.sumKrw) }))}</p>` : '',
    tt.sumKrw !== null ? `<p class="ws-t-meta ws-set-unknown">${h(formatCopy(COPY.set.totalCount, { n: tt.pricedCount, total: tt.pricedOf }))}</p>` : '',
    tt.sumKrw !== null ? `<p class="ws-t-meta">${h(COPY.set.finalDiffers)}</p>` : '',
    `<p class="ws-t-meta">${h(COPY.set.payAtShop)}</p>`,
    '</div>',
  ]
    .filter((x) => x !== '')
    .join('\n');
}

/**
 * 승인된 게이트 판매처(TEMU 등) 링크가 화면에 있으면 설정 disclosure.ko 한 줄씩(SiteModel.shopNotes 는 로더가 승인 완비 몰만 채운다).
 *   꺼짐이면 shopNotes 가 비어 있어 항상 빈 문자열 → DOM 변화 0. 몰 id 정렬 순 — 같은 입력 = 같은 바이트.
 */
function shopNoteLines(m: SiteModel, products: ReadonlyArray<SetProductView | null | undefined>): string[] {
  const notes = m.shopNotes;
  if (!notes) return [];
  const shown = new Set<string>();
  for (const p of products) if (p && !p.fixture && p.link && Object.hasOwn(notes, p.link.shop)) shown.add(p.link.shop);
  return [...shown].sort().map((id) => `<p class="ws-t-meta ws-aff-note" data-ws-aff="note-shop" data-ws-shop-note="${a(id)}">${h(notes[id] ?? '')}</p>`);
}

/** 피드 제휴 링크가 있는 공급자 — 화면 고지·푸터 고지 대상(공급자별 1회). 운영자 offers 의 알리 제휴는 링크 옆 고지(offer.ts)가 따로 있다. */
function feedAffiliates(products: ReadonlyArray<SetProductView | null | undefined>): { coupang: boolean; ali: boolean } {
  const has = (provider: 'COUPANG' | 'ALIEXPRESS'): boolean =>
    products.some((p) => !!p && !p.fixture && p.source === 'FEED' && p.provider === provider && p.link?.affiliate === true);
  return { coupang: has('COUPANG'), ali: has('ALIEXPRESS') };
}

/** 세트·구매 목록 머리의 피드 고지(쿠팡 → 알리). 알리 피드 고지가 있으면 같은 판매처의 설정 고지 줄은 겹쳐 쓰지 않는다. */
function headNotes(m: SiteModel, aff: { coupang: boolean; ali: boolean }, products: ReadonlyArray<SetProductView | null | undefined>): string[] {
  const shopNotes = shopNoteLines(m, products);
  return [
    aff.coupang ? affNote('a', SET_AFF_NOTE_ID) : '',
    aff.ali ? aliNoteLine(COPY.affiliate.aliexpress, feedNoteId(SET_AFF_NOTE_ID, 'ALIEXPRESS')) : '',
    ...(aff.ali ? shopNotes.filter((x) => !x.includes(ALI_NOTE_MARK)) : shopNotes),
  ].filter((x) => x !== '');
}

function nearbyFind(): string {
  return [
    '<section class="ws-set-find">',
    '<details class="ws-fold">',
    `<summary><h2>${h(COPY.find.title)}</h2></summary>`,
    `<p class="ws-vet-search-links"><a class="ws-btn ws-btn--outline" href="${a(vetSearchUrl('', COPY.vet.vetQuery))}" target="_blank" rel="noopener noreferrer">${h(COPY.vet.vetLink)}${NEW_WINDOW}</a><a class="ws-btn ws-btn--outline" href="${a(vetSearchUrl('', COPY.vet.shopQuery))}" target="_blank" rel="noopener noreferrer">${h(COPY.vet.shopLink)}${NEW_WINDOW}</a></p>`,
    `<p class="ws-t-meta">${h(COPY.find.note)}</p>`,
    `<p class="ws-t-meta"><a href="${a(hrefOf('/vet'))}">${h(COPY.vet.searchTitle)} ›</a></p>`,
    '</details>',
    '</section>',
  ].join('\n');
}

/** 하단 공통(헤더·푸터·ws-data) — 세트·리스트는 타입 ws-data(상품 0, /setup 과 같은 규칙). */
function typePage(m: SiteModel, ctx: PageContext, t: TypeModel, o: { title: string; description: string; crumbName: string; main: string[]; aff: { coupang: boolean; ali: boolean } }): RenderedPage {
  const data: WsPageData['data'] = { ...typeData(m, t), products: [] };
  if (ctx.feed) data.feed = ctx.feed.data;
  return {
    head: renderHead(ctx, { title: o.title, description: o.description, crumbs: [...crumbsOf(t), { name: o.crumbName, path: ctx.route.path }] }),
    body: [renderHeader(t.pub, navCurrent(ctx.route), data), ...o.main, renderFooter(o.aff.coupang, ctx.privacyPage !== false, o.aff.ali)].join('\n'),
    data: wsData(ctx, data),
  };
}

/** /{slug}/setup/{id} — 세트 상세(05 §4.2). */
export function renderSetDetail(m: SiteModel, ctx: PageContext): RenderedPage {
  const t = typeOf(m, ctx);
  const s = setOf(m, ctx, t);
  const b = s.bundle;
  const v = s.view;
  const shown = v.items.flatMap((it) => (it.picked ? [it.picked, ...it.candidates] : [])); // 빈자리 행은 후보를 그리지 않는다 — 실제 렌더되는 행만
  const aff = feedAffiliates(shown);
  const buyHref = hrefOf(`${base(t)}/setup/${b.id}/buy`);
  // 담긴 품목 먼저, 빈 품목은 한 접힘(네이티브 details — 내용은 HTML 에 남는다).
  const rows = (items: readonly SetItemView[]): string =>
    items.length ? `<ol class="ws-set-items">\n${items.map((it) => setRow(t, it, m.shopNotes?.[ALI_AFFILIATE_GATE], ctx.feed?.listed)).join('\n')}\n</ol>` : '';
  const empties = v.items.filter((it) => !it.picked);
  const main = [
    mainOpen(ctx, t.id, { 'data-ws-set': b.id, 'data-ws-tier': b.tier, ...feedFreshAttr(v) }, 'ws-set-page'),
    `<h1>${h(t.pub.displayName)} · ${h(b.name)}</h1>`,
    `<p class="ws-set-purpose">${h(bundlePurpose(b))}</p>`,
    ...(generalInfoNote(t) ? [generalInfoNote(t)] : []),
    v.totals.hasFixture ? `<p class="ws-set-fixture-banner" role="note">${h(COPY.set.fixtureBanner)}</p>` : '',
    s.hasPicks || v.totals.filled > 0 ? '' : `<p class="ws-set-unsigned">${h(COPY.set.unsigned)}</p>`,
    !s.hasPicks && b.estimatedRangeText
      ? `<p class="ws-set-range"><span class="ws-t-label">${h(COPY.setup.rangeTitle)}</span> ${h(b.estimatedRangeText)}</p><p class="ws-range-note">${h(COPY.setup.priceNote)}</p>`
      : '',
    totalsBlock(v, true),
    ...headNotes(m, aff, shown),
    rows(v.items.filter((it) => it.picked)),
    empties.length
      ? `<details class="ws-fold ws-set-empties">\n<summary class="ws-t-body">${h(formatCopy(COPY.homeB.emptyItems, { n: empties.length }))}</summary>\n${rows(empties)}\n</details>`
      : '',
    s.buyable ? `<p class="ws-set-cta"><a class="ws-btn ws-btn--fill" href="${a(buyHref)}" data-ws-set-buy>${h(COPY.set.toBuy)}</a></p>` : '',
    b.note ? `<details class="ws-fold">\n<summary class="ws-t-label">${h(COPY.product.foldDetail)}</summary>\n<p class="ws-bundle-note">${h(b.note)}</p>\n</details>` : '',
    // S14(05 §4.2 · §3.7): 참고 글 목록 = 이 세트 품목의 노출 팁(도메인 ≥ 2, ≤ 3). 목록에 올릴 팁이 없으면 이전 진입 줄 그대로(팁 0 이면 그것도 0).
    tipListSection(t, 'set', b.itemIds) || (t.tips.length > 0 ? tipsEntry(t) : ''),
    nearbyFind(),
    '</main>',
  ].filter((x) => x !== '');
  return typePage(m, ctx, t, {
    title: `${t.pub.displayName} ${b.name}${COPY.site.titleSuffix}`,
    description: bundlePurpose(b),
    crumbName: b.name,
    main,
    aff,
  });
}

/** /{slug}/setup/{id}/buy — 구매 목록(05 §4.3). 판매처 묶음 → 묶음 안 세트 순. 「다음 상품 열기」 1개(타이머 0). */
export function renderSetBuy(m: SiteModel, ctx: PageContext): RenderedPage {
  const t = typeOf(m, ctx);
  const s = setOf(m, ctx, t);
  const b = s.bundle;
  const v = s.view;
  const tt = v.totals;
  const byId = new Map(v.items.map((it) => [it.supplyItemId, it]));
  const at = (id: string): SetItemView => {
    const it = byId.get(id);
    if (!it) throw new Error(`pages/set: ${b.id} 구매 목록 품목 ${id} 없음`);
    return it;
  };
  const back = `<p class="ws-buy-back"><a href="${a(hrefOf(`${base(t)}/setup/${b.id}`))}">${h(formatCopy(COPY.buy.back, { name: b.name }))}</a></p>`;
  const n = tt.openOrder.length;
  const aff = feedAffiliates(tt.openOrder.map((id) => at(id).picked));
  const nameList = (ids: readonly string[], cls: string, title: string): string =>
    ids.length === 0
      ? ''
      : [
          `<section class="ws-buy-group ${cls}">`,
          `<h2>${h(title)}</h2>`,
          `<ul>${ids.map((id) => `<li data-ws-set-item="${a(id)}"><a href="${a(hrefOf(`${base(t)}/list/${id}`))}">${h(at(id).itemName)}</a></li>`).join('')}</ul>`,
          '</section>',
        ].join('\n');
  let main: string[];
  if (n === 0) {
    main = [`<p class="ws-buy-empty">${h(COPY.buy.empty)}</p>`, nameList(tt.emptyItemIds, 'ws-buy-group--empty', COPY.buy.emptyGroup), nameList(tt.unlinkedItemIds, 'ws-buy-group--unlinked', COPY.buy.unlinkedGroup)];
  } else {
    const first = at(tt.openOrder[0]!);
    const fp = first.picked!;
    const index = new Map(tt.openOrder.map((id, i) => [id, i]));
    const opener = [
      '<div class="ws-buy-opener" data-ws-buy-opener>',
      openerLink(fp, `${t.id}/${first.supplyItemId} 구매 목록`, formatCopy(COPY.buy.openNext, { n: 1, total: n }), m.shopNotes?.[ALI_AFFILIATE_GATE]),
      `<p class="ws-t-meta ws-buy-next" data-ws-buy-next>${h(formatCopy(COPY.buy.nextIs, { shop: shopName(fp.link!.shop), item: first.itemName }))}</p>`,
      '</div>',
    ].join('\n');
    const groups = tt.shops.map((g) => {
      // K9 후속: 소계 머리에 묶음 안 가격 확인일 중 가장 오래된 날 1개 병기(feedCheckedText 재사용, 클라 setDom groupHead 와 같은 규칙).
      const days = g.itemIds.flatMap((id) => {
        const pr = at(id).picked?.price;
        return pr && !pr.stale && feedCheckedParts(pr.checkedOn) ? [pr.checkedOn] : [];
      });
      const oldest = days.length ? [...days].sort()[0]! : null;
      const op = oldest ? feedCheckedParts(oldest) : null;
      const head =
        g.subtotalKrw !== null
          ? formatCopy(COPY.buy.shopHead, { shop: shopName(g.shop), n: g.itemIds.length, amount: feedPriceText(g.subtotalKrw) }) +
            // 소계가 묶음 일부 합이면 머리에도 합계 상자와 같은 「가격 확인 n/m」(클라 setDom groupHead 와 같은 규칙).
            (g.unknownCount > 0 ? ` · ${formatCopy(COPY.set.totalCount, { n: g.itemIds.length - g.unknownCount, total: g.itemIds.length })}` : '') +
            (op ? ` · ${feedCheckedText(op.month, op.day)}` : '')
          : formatCopy(COPY.buy.shopHeadNoPrice, { shop: shopName(g.shop), n: g.itemIds.length });
      return [
        `<section class="ws-buy-group" data-ws-shop="${a(g.shop)}">`,
        `<h2>${h(head)}</h2>`,
        `<ul class="ws-set-items">\n${g.itemIds
          .map((id) => {
            const it = at(id);
            const r = reqOf(t, id);
            return `<li class="ws-set-row ws-set-row--picked" ${rowAttrs(it, index.get(id) ?? null)}><p class="ws-set-row-item">${h(it.itemName)}${it.qty > 1 ? ` × ${it.qty}` : ''}</p>${productBody(t, r, it.picked!, `${t.id}/${id} 구매 목록`, m.shopNotes?.[ALI_AFFILIATE_GATE])}${ownedLine(it)}</li>`;
          })
          .join('\n')}\n</ul>`,
        '</section>',
      ].join('\n');
    });
    main = [
      ...headNotes(m, aff, tt.openOrder.map((id) => at(id).picked)),
      opener,
      ...groups,
      nameList(tt.unlinkedItemIds, 'ws-buy-group--unlinked', COPY.buy.unlinkedGroup),
      nameList(tt.emptyItemIds, 'ws-buy-group--empty', COPY.buy.emptyGroup),
      totalsBlock(v, false),
    ];
  }
  return typePage(m, ctx, t, {
    title: `${b.name} ${COPY.buy.title}${COPY.site.titleSuffix}`,
    description: COPY.set.payAtShop,
    crumbName: COPY.buy.title,
    main: [
      mainOpen(ctx, t.id, { 'data-ws-set': b.id, ...feedFreshAttr(v) }, 'ws-buy-page'),
      `<h1>${h(COPY.buy.title)}</h1>`,
      `<p class="ws-buy-set">${h(t.pub.displayName)} · ${h(b.name)}</p>`,
      ...(generalInfoNote(t) ? [generalInfoNote(t)] : []), // compliance C9-GENERAL: typeId 라우트마다 1회
      ...main.filter((x) => x !== ''),
      back,
      '</main>',
    ],
    aff,
  });
}

/** 리스트 끝 보조 「이 조건으로 찾기」 — buildSearchLinks 를 제휴 코드 없이 호출해 일반 검색 링크(쿠팡·네이버)만. 고지 0(제휴 링크 없음). 검색어 없으면 생략. */
function plainSearch(r: RequirementModel): string {
  const kw = r.pub.searchKeyword;
  const text = { COUPANG: COPY.supplyLayer.findCoupang, NAVER: COPY.supplyLayer.findNaver } as const;
  const links = buildSearchLinks(kw).flatMap((l) => (l.kind === 'SEARCH' && (l.provider === 'COUPANG' || l.provider === 'NAVER') ? [externalLink(l.href, text[l.provider])] : []));
  if (links.length === 0) return '';
  return ['<div class="ws-search">', `<h3>${h(COPY.supplyLayer.findWithCondition)}</h3>`, `<p>${h(COPY.supplyLayer.searchKeyword)}: <span class="ws-keyword">${h(kw)}</span></p>`, ...links, '</div>'].join('\n');
}

/** /{slug}/list/{item} — 공용 상품 리스트(05 §4.4): 최소 규격 → 운영자 확인 상품(규격→검수→선호 순) → 조건 검색. */
export function renderItemList(m: SiteModel, ctx: PageContext): RenderedPage {
  const t = typeOf(m, ctx);
  const itemId = ctx.route.itemId ?? '';
  const r = reqOf(t, itemId);
  const rows = m.lists?.get(listKey(t.id, itemId)) ?? [];
  const minRows = r.pub.minSpec.rules.flatMap((x) => {
    const text = ruleText(r.item.specSchema, x);
    return text === null ? [] : [`<li>${h(text)}${x.reason ? ` — ${h(x.reason)}` : ''}</li>`];
  });
  const title = formatCopy(COPY.list.title, { animal: t.pub.displayName, item: r.item.name });
  // 제휴 링크·고지 a 는 L4/L7 에만 둔다(prerender.affiliate-toggle) — 목록 페이지의 「이 조건으로 찾기」는 제휴 코드 없는 일반 검색 링크만(항상 같은 출력).
  const fig = minSpecFigure(r.item.specSchema, r.pub.minSpec);
  const figureLine = fig
    ? [
        `<p class="ws-list-base"><span class="ws-t-meta">${h(fig.base ? formatCopy(COPY.list.minBase, { name: fig.base }) : COPY.list.minOnly)}</span> <span class="ws-t-spec-lg ws-list-figure">${h(`${figureValueText(fig)}${fig.unit}`)}</span></p>`,
        `<p class="ws-list-check"><a href="${a(hrefOf(`${base(t)}/check/${r.item.id}`))}">${h(formatCopy(COPY.list.checkMine, { item: r.item.name }))}<span aria-hidden="true"> →</span></a></p>`,
      ].join('\n')
    : '';
  const main = [
    mainOpen(ctx, t.id, { 'data-ws-item': r.item.id }, 'ws-list-page'),
    `<h1>${h(title)}</h1>`,
    ...(generalInfoNote(t) ? [generalInfoNote(t)] : []),
    figureLine,
    minRows.length ? `<h2>${h(COPY.supplyLayer.min)}</h2>\n<ul class="ws-list-rules">\n${minRows.join('\n')}\n</ul>` : '',
    `<h2>${h(COPY.list.curatedHead)}</h2>`,
    ...shopNoteLines(m, rows),
    rows.length
      ? `<ul class="ws-set-items">\n${rows.map((p) => `<li class="ws-set-row ws-set-row--picked" data-ws-set-item="${a(r.item.id)}" data-ws-source="${p.source}">${productBody(t, r, p, `${t.id}/${r.item.id} 리스트`, m.shopNotes?.[ALI_AFFILIATE_GATE], true)}</li>`).join('\n')}\n</ul>`
      : `<p class="ws-list-empty">${h(COPY.list.empty)}</p>`,
    // 금액이 하나라도 보이는 목록에만 한 번(가격 없음·만료·예시 행만이면 없음).
    rows.some((p) => !p.fixture && p.price !== null && !p.price.stale) ? `<p class="ws-t-meta">${h(COPY.set.finalDiffers)}</p>` : '',
    `<p class="ws-list-more"><a href="${a(hrefOf(`${base(t)}/supplies/${r.item.id}`))}">${h(r.item.name)} ›</a></p>`,
    plainSearch(r),
    '</main>',
  ].filter((x) => x !== '');
  return typePage(m, ctx, t, { title: `${formatCopy(COPY.list.metaTitle, { animal: t.pub.displayName, item: r.item.name })}${COPY.site.titleSuffix}`, description: `${formatCopy(COPY.list.metaDescription, { animal: t.pub.displayName, item: r.item.name })} ${r.pub.why}`, crumbName: r.item.name, main, aff: { coupang: false, ali: false } }); // 리스트 행은 운영자 offers 만 — 피드 고지 대상 0
}

/** /search — 준비물 찾기(05 §4.4). 정적 파일 하나: 폼(GET /search?q=) + 타입별 준비물 → 공용 리스트 링크. 결과 거르기는 클라(S9). */
export function renderSearch(m: SiteModel, ctx: PageContext): RenderedPage {
  const sections = m.types
    .filter((t) => t.requirements.length > 0)
    .map((t) =>
      [
        `<section class="ws-search-type" data-ws-type="${a(t.id)}">`,
        `<h2>${h(formatCopy(COPY.search.animalItems, { animal: t.pub.displayName }))}</h2>`,
        `<ul class="ws-search-items">${t.requirements
          .map((r) => `<li data-ws-set-item="${a(r.item.id)}"><a href="${a(hrefOf(`${base(t)}/list/${r.item.id}`))}">${h(r.item.name)}</a></li>`)
          .join('')}</ul>`,
        '</section>',
      ].join('\n'),
    );
  const data = { ...emptyData(), types: allTypes(m) };
  const body = [
    renderHeader(null, navCurrent(ctx.route), data),
    mainOpen(ctx, undefined, {}, 'ws-search-page'),
    `<h1>${h(COPY.search.title)}</h1>`,
    `<form class="ws-search-form" role="search" action="${a(hrefOf('/search'))}" method="get"><label for="ws-search-q">${h(COPY.search.label)}</label><input id="ws-search-q" type="search" name="q" placeholder="${a(COPY.search.placeholder)}" autocomplete="off" maxlength="40"><button type="submit" class="ws-btn ws-btn--outline">${h(COPY.search.submit)}</button></form>`,
    ...sections,
    '</main>',
    renderFooter(false, ctx.privacyPage !== false),
  ].join('\n');
  return {
    head: renderHead(ctx, { title: `${COPY.search.title}${COPY.site.titleSuffix}`, description: COPY.search.placeholder, crumbs: [{ name: COPY.site.name, path: '/' }, { name: COPY.search.title, path: '/search' }] }),
    body,
    data: wsData(ctx, data),
  };
}
