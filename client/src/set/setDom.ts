// S9 — 세트 상세·구매 목록 정적 본문(StaticMain) 점진 향상. 서버 set.ts 가 심은 data-ws-set-* 훅만 읽는다.
//   금액 계산은 엔진 setTotals 한 곳(자체 합산 0), 런타임 강등은 엔진 setPicksAt 한 곳. 화면은 결과만 그린다.
//   새 창: 사용자 클릭 1회당 window.open 1회(자동 연쇄·타이머 0). 위치·결제·장바구니 0(불변식 ④⑧).
//   보유 체크 = setupStore checks(OWNED, L2·L3 와 같은 사실 — 05 D-S7). 진행(열어 본 품목)은 sessionStorage(세트 id 키).
//   저장소가 비어 있고 피드 강등이 없으면 DOM 을 바꾸지 않는다(프리렌더 = 하이드레이션 후).
import { COPY, feedCheckedText, formatCopy } from '@ws/copy';
import { feedCheckedParts, feedPriceText, setPicksAt, setTotals, type PublicRequirement, type ResolvedSetView, type SetItemView, type SetProductView, type SetShop, type SetTotals } from '@ws/engine';
import { readSetup, setOwnedCheck } from '../checklist/setupStore';
import { trackMerchantClick } from '../events/merchantClick';
import { track } from '../events/track';
import { wsSessionStorage, wsStorage, type WsStorage } from '../lib/storage';

const ESC: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
/** 서버 html.ts escapeHtml 과 같은 규칙. */
export const esc = (s: string): string => String(s).replace(/[&<>"']/g, (c) => ESC[c] ?? c);

const SHOPS = new Set<string>(Object.keys(COPY.set.shops));
const isShop = (x: string | null): x is SetShop => x !== null && SHOPS.has(x);

/** 서버 set.ts totalsBlock 과 같은 마크업(시험으로 고정). */
export function summaryHtml(tt: SetTotals, withFilled: boolean): string {
  return [
    '<div class="ws-set-summary" data-ws-set-summary="">',
    withFilled ? `<p class="ws-set-filled">${esc(formatCopy(COPY.set.itemsFilled, { n: tt.filled, total: tt.total }))}</p>` : '',
    tt.sumKrw !== null ? `<p class="ws-set-total" data-ws-total="${tt.sumKrw}">${esc(formatCopy(COPY.set.total, { amount: feedPriceText(tt.sumKrw) }))}</p>` : '',
    tt.sumKrw !== null ? `<p class="ws-t-meta ws-set-unknown">${esc(formatCopy(COPY.set.totalCount, { n: tt.pricedCount, total: tt.pricedOf }))}</p>` : '',
    tt.sumKrw !== null ? `<p class="ws-t-meta">${esc(COPY.set.finalDiffers)}</p>` : '',
    `<p class="ws-t-meta">${esc(COPY.set.payAtShop)}</p>`,
    '</div>',
  ]
    .filter((x) => x !== '')
    .join('\n');
}

/** 행 머리(세트 상세 h2 / 구매 목록 p)에서 품목 이름 — 글리프·「× n」 제외. */
function itemNameOf(row: Element): string {
  const head = row.querySelector(':scope > .ws-set-row-item');
  if (!head) return '';
  let s = '';
  for (const n of head.childNodes) {
    if (n instanceof Element && n.classList.contains('ws-set-glyph')) continue;
    s += n.textContent ?? '';
  }
  return s.replace(/ × \d+$/, '').trim();
}

/** 상품 칸(세트 상세 = .ws-set-product, 구매 목록 = 행 자체)에서 SetProductView 를 다시 읽는다(합계·강등 입력용 최소 필드). */
function productOf(row: Element, scope: Element): SetProductView | null {
  const source = row.getAttribute('data-ws-source');
  if (source !== 'CURATED' && source !== 'FEED') return null;
  const go = scope.querySelector('a.ws-set-go');
  const shop = go?.getAttribute('data-ws-shop') ?? null;
  const priceEl = scope.querySelector('.ws-set-price[data-ws-price]');
  const amount = priceEl ? Number(priceEl.getAttribute('data-ws-price')) : NaN;
  const unknown = source === 'FEED' && scope.querySelector('.ws-feed-unknown') !== null;
  // 「△ 규격 확인 필요」(규칙 0 품목) — 「규격 미확인」도 같은 배지 클래스라 안내 줄로 먼저 가른다.
  const check = source === 'FEED' && !unknown && scope.querySelector('.ws-feed-badge--check') !== null;
  const small = source === 'FEED' && scope.querySelector('.ws-catalog-small') !== null;
  return {
    source,
    productId: null,
    provider: null,
    title: scope.querySelector('.ws-set-title')?.textContent ?? '',
    badge: small ? 'TOO_SMALL' : unknown ? 'LISTED_UNKNOWN' : check ? 'CHECK_NEEDED' : source === 'FEED' ? 'LISTED_PASS' : 'MEETS_MIN',
    verdict: small || unknown || check ? null : 'OK',
    specValues: {},
    imageUrl: null,
    link: go && isShop(shop) ? { shop, url: go.getAttribute('href') ?? '', affiliate: (go.getAttribute('rel') ?? '').split(/\s+/).includes('sponsored') } : null,
    price: priceEl && Number.isInteger(amount) && amount >= 0 ? { amountKrw: amount, checkedOn: priceEl.getAttribute('data-ws-checked-on') ?? '', stale: priceEl.hasAttribute('data-ws-stale') } : null,
    fixture: scope.querySelector('.ws-set-fixture') !== null,
  };
}

/** 세트 행(li.ws-set-row[data-ws-set-item]) 목록. 후보 행(.ws-set-cand)·이름 목록은 제외. */
export function setRows(main: Element): HTMLElement[] {
  return [...main.querySelectorAll<HTMLElement>('li.ws-set-row[data-ws-set-item]')];
}

export function readSetItems(main: Element): SetItemView[] {
  return setRows(main).map((row) => {
    const scope = row.querySelector(':scope > .ws-set-product') ?? row;
    const picked = row.classList.contains('ws-set-row--empty') ? null : productOf(row, scope);
    const qty = Number(row.getAttribute('data-ws-qty') ?? '1');
    return {
      supplyItemId: row.getAttribute('data-ws-set-item') ?? '',
      itemName: itemNameOf(row),
      glyph: '',
      picked,
      qty: Number.isInteger(qty) && qty > 0 ? qty : 1,
      reason: null,
      candidates: [],
      candidateTotal: 0,
      candidateFeedCount: 0,
    };
  });
}

function setView(main: Element, items: SetItemView[]): ResolvedSetView {
  const fresh = Number(main.getAttribute('data-ws-feed-fresh'));
  return {
    bundleId: main.getAttribute('data-ws-set') ?? '',
    tier: 'BALANCED',
    animalTypeId: main.getAttribute('data-ws-type') ?? '',
    items,
    totals: setTotals(items, []),
    feedFreshMs: main.hasAttribute('data-ws-feed-fresh') && Number.isFinite(fresh) ? fresh : null,
  };
}

function fromHtml(html: string): Element {
  const t = document.createElement('template');
  t.innerHTML = html;
  return t.content.firstElementChild as Element;
}

/**
 * 런타임 강등(엔진 setPicksAt): 피드 만료·미래 → FEED 상품을 빼고 빈자리로(K9: 피드 행은 가격 칸이 없어 가격 단계 강등 0).
 *   data-ws-feed-fresh 가 없으면(피드 미사용 — 기본 HTML) 아무것도 하지 않는다. 반환 = DOM 을 바꿨는지.
 */
export function applyDemotion(main: HTMLElement, nowMs: number): boolean {
  const before = setView(main, readSetItems(main));
  if (before.feedFreshMs === null) return false;
  const after = setPicksAt(before, nowMs);
  if (after === before) return false;
  const drop = after.feedFreshMs === null;
  const rows = setRows(main);
  after.items.forEach((it, i) => {
    const row = rows[i];
    const was = before.items[i]?.picked ?? null;
    if (!row || !was) return;
    if (was.source === 'FEED' && it.picked === null) toEmptyRow(main, row);
  });
  for (const d of main.querySelectorAll<HTMLElement>('.ws-set-cands[data-ws-cand-feed]')) {
    if (drop) {
      d.querySelectorAll('li.ws-set-cand[data-ws-source="FEED"]').forEach((x) => x.remove());
      const n = Number(d.getAttribute('data-ws-cand-total')) - Number(d.getAttribute('data-ws-cand-feed'));
      if (!(n > 0)) d.remove();
      else {
        const s = d.querySelector(':scope > summary, :scope > .ws-set-cands-head');
        if (s) s.textContent = formatCopy(COPY.set.candidates, { n });
      }
    }
  }
  return true;
}

/** 피드 만료로 상품이 빠진 행 → 빈자리(서버 빈자리 행의 머리·문장·리스트 링크). 구매 목록에서는 행을 뺀다(열 수 없는 품목). */
function toEmptyRow(main: HTMLElement, row: HTMLElement): void {
  const id = row.getAttribute('data-ws-set-item') ?? '';
  if (main.getAttribute('data-ws-route') === 'SET_BUY') {
    row.remove();
    return;
  }
  const head = row.querySelector(':scope > .ws-set-row-item');
  const listHref = main.querySelector<HTMLAnchorElement>(`li[data-ws-set-item="${CSS.escape(id)}"] .ws-set-all a`)?.getAttribute('href') ?? null;
  row.className = 'ws-set-row ws-set-row--empty';
  for (const a of ['data-ws-source', 'data-ws-shop', 'data-ws-qty']) row.removeAttribute(a);
  row.replaceChildren(...(head ? [head] : []));
  row.append(fromHtml(`<p class="ws-set-empty">${esc(COPY.set.emptySlot)}</p>`));
  if (listHref) row.append(fromHtml(`<p class="ws-set-all"><a href="${esc(listHref)}">${esc(formatCopy(COPY.set.candidatesAll, { item: itemNameOf(row) }))}</a></p>`));
}

// ── 보유 체크 ─────────────────────────────────────────────────
function ownedIds(storage: WsStorage, typeId: string): Set<string> {
  try {
    const s = readSetup(storage, typeId);
    return new Set(s ? Object.keys(s.checks) : []);
  } catch {
    return new Set();
  }
}

/** 보유 표시(체크·행 흐림·가격 줄 숨김). 보유 0 이면 프리렌더 그대로(속성·클래스 추가 0). */
function paintOwned(main: HTMLElement, owned: ReadonlySet<string>): void {
  for (const row of setRows(main)) {
    const id = row.getAttribute('data-ws-set-item') ?? '';
    const on = owned.has(id);
    const box = row.querySelector<HTMLInputElement>('input[data-ws-owned]');
    if (box) box.checked = on;
    if (on !== row.classList.contains('ws-set-row--owned')) row.classList.toggle('ws-set-row--owned', on);
    const price = (row.querySelector(':scope > .ws-set-product') ?? row).querySelector<HTMLElement>('.ws-set-price');
    if (price && price.hidden !== on) price.hidden = on;
  }
}

function replaceSummary(main: HTMLElement, tt: SetTotals, withFilled: boolean): void {
  const cur = main.querySelector('[data-ws-set-summary]');
  if (!cur) return;
  const el = fromHtml(summaryHtml(tt, withFilled));
  if (cur.outerHTML === el.outerHTML) return;
  cur.replaceWith(el);
}

export interface EnhanceOptions {
  storage?: WsStorage;
  session?: WsStorage;
  nowMs?: () => number;
  open?: (url: string) => void;
  /** ws-data requirements of this page — priority for item_checked / item_unchecked (US-005). Missing item = no event. */
  requirements?: readonly PublicRequirement[];
}

/**
 * 「이미 있어요」 → setupStore OWNED ✓ (or un-check) + US-005 item event when the stored state really changed
 *   (same props as L2: animalTypeId · supplyItemId · priority · readySource — un-check sends the source it had).
 */
function applyOwnedBox(typeId: string, box: HTMLInputElement, storage: WsStorage, reqs: readonly PublicRequirement[] | undefined): void {
  const itemId = box.getAttribute('data-ws-owned') ?? '';
  const sourceOf = (): string | null => {
    try {
      const c = readSetup(storage, typeId)?.checks;
      return c && Object.prototype.hasOwnProperty.call(c, itemId) ? c[itemId].source : null;
    } catch {
      return null; // invalid typeId — setOwnedCheck ignores it too
    }
  };
  const before = sourceOf();
  setOwnedCheck(typeId, itemId, box.checked, storage);
  const after = sourceOf();
  if ((before === null) === (after === null)) return;
  const r = reqs?.find((x) => x.animalTypeId === typeId && x.supplyItemId === itemId);
  if (!r) return;
  track(after ? 'item_checked' : 'item_unchecked', { animalTypeId: typeId, supplyItemId: itemId, priority: r.priority, readySource: after ?? before ?? 'OWNED' });
}

const defaultOpen = (url: string): void => {
  window.open(url, '_blank', 'noopener,noreferrer');
};

/** /{slug}/setup/{id} — 보유 체크 → setTotals 로 요약 다시 그리기 + 런타임 강등. 반환 = 해제. */
export function enhanceSetDetail(main: HTMLElement, o: EnhanceOptions = {}): () => void {
  const storage = o.storage ?? wsStorage;
  const typeId = main.getAttribute('data-ws-type') ?? '';
  applyDemotion(main, (o.nowMs ?? Date.now)());
  const render = (): void => {
    const owned = ownedIds(storage, typeId);
    paintOwned(main, owned);
    replaceSummary(main, setTotals(readSetItems(main), owned), true);
  };
  render();
  const onChange = (e: Event): void => {
    const box = e.target;
    if (!(box instanceof HTMLInputElement) || !box.hasAttribute('data-ws-owned')) return;
    applyOwnedBox(typeId, box, storage, o.requirements);
    render();
  };
  main.addEventListener('change', onChange);
  return () => main.removeEventListener('change', onChange);
}

// ── 구매 목록: 판매처 묶음 머리 · 「다음 상품 열기 n/N」 ─────────────────
const progressKey = (setId: string): string => `ws.buy.${setId}`;

function readProgress(session: WsStorage, setId: string): string[] {
  try {
    const raw = session.get(progressKey(setId));
    const v: unknown = raw === null ? [] : JSON.parse(raw);
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

function writeProgress(session: WsStorage, setId: string, ids: readonly string[]): void {
  try {
    if (ids.length === 0) session.remove(progressKey(setId));
    else session.set(progressKey(setId), JSON.stringify(ids));
  } catch {
    // 저장 불가 — 이 화면 안에서만 진행(메모리 대체는 storage 가 한다).
  }
}

/** 프리렌더 FEED_REL·SET_AFF_NOTE_ID 와 같은 값(pages/feed.ts·set.ts). */
const FEED_REL = 'sponsored nofollow noopener noreferrer';
const SET_AFF_NOTE_ID = 'ws-aff-set';
/** pages/offer.ts openerLink 의 알리 고지 id. */
const ALI_OPEN_NOTE_ID = 'ws-aff-ali-open';
const NEW_WINDOW_HTML = `<span class="ws-visually-hidden">${esc(` ${COPY.a11y.newWindow}`)}</span>`;
const shopName = (s: SetShop): string => COPY.set.shops[s];

function groupHead(g: { shop: SetShop; itemIds: readonly string[]; subtotalKrw: number | null; unknownCount: number }, checkedOn: readonly string[] = []): string {
  if (g.subtotalKrw === null) return formatCopy(COPY.buy.shopHeadNoPrice, { shop: shopName(g.shop), n: g.itemIds.length });
  // 서버 set.ts 와 같은 규칙: 묶음 안 가격 확인일 중 가장 오래된 날 1개(feedCheckedText 재사용).
  const op = [...checkedOn].sort().map((d) => feedCheckedParts(d)).find((x) => x !== null) ?? null;
  // 소계가 묶음 일부 합이면 합계 상자와 같은 「가격 확인 n/m」.
  const partial = g.unknownCount > 0 ? ` · ${formatCopy(COPY.set.totalCount, { n: g.itemIds.length - g.unknownCount, total: g.itemIds.length })}` : '';
  return formatCopy(COPY.buy.shopHead, { shop: shopName(g.shop), n: g.itemIds.length, amount: feedPriceText(g.subtotalKrw) }) + partial + (op ? ` · ${feedCheckedText(op.month, op.day)}` : '');
}

/** /{slug}/setup/{id}/buy — 보유 반영(묶음 머리·합계·N) + 클릭당 한 개씩 열기. 반환 = 해제. */
export function enhanceSetBuy(main: HTMLElement, o: EnhanceOptions = {}): () => void {
  const storage = o.storage ?? wsStorage;
  const session = o.session ?? wsSessionStorage();
  const open = o.open ?? defaultOpen;
  const typeId = main.getAttribute('data-ws-type') ?? '';
  const setId = main.getAttribute('data-ws-set') ?? '';
  const initialOrder = setTotals(readSetItems(main), []).openOrder;
  const demoted = applyDemotion(main, (o.nowMs ?? Date.now)());
  const opener = main.querySelector<HTMLElement>('[data-ws-buy-opener]');
  const initialOpener = opener?.innerHTML ?? null;
  const aliText = main.querySelector('[data-ws-shop-note="ALIEXPRESS"]')?.textContent ?? null;
  let order: string[] = [];
  let next: string | null = null;

  const render = (): void => {
    const owned = ownedIds(storage, typeId);
    paintOwned(main, owned);
    const items = readSetItems(main);
    const tt = setTotals(items, owned);
    replaceSummary(main, tt, false);
    for (const sec of main.querySelectorAll<HTMLElement>('section.ws-buy-group[data-ws-shop]')) {
      const shop = sec.getAttribute('data-ws-shop');
      if (!isShop(shop)) continue;
      const g = tt.shops.find((x) => x.shop === shop) ?? { shop, itemIds: [], subtotalKrw: null, unknownCount: 0 };
      const h2 = sec.querySelector(':scope > h2');
      const days = [...sec.querySelectorAll('.ws-set-price[data-ws-price]:not([data-ws-stale])')].map((x) => x.getAttribute('data-ws-checked-on') ?? '');
      const text = groupHead(g, days);
      if (h2 && h2.textContent !== text) h2.textContent = text;
    }
    order = tt.openOrder;
    const opened = new Set(readProgress(session, setId));
    for (const row of setRows(main)) {
      const id = row.getAttribute('data-ws-set-item') ?? '';
      const mark = row.querySelector(':scope > .ws-buy-opened');
      if (opened.has(id) && order.includes(id)) {
        if (!mark) row.append(fromHtml(`<p class="ws-t-meta ws-buy-opened">${esc(COPY.buy.opened)}</p>`));
      } else mark?.remove();
    }
    if (!opener || initialOpener === null) return;
    const done = order.filter((id) => opened.has(id)).length;
    next = order.find((id) => !opened.has(id)) ?? null;
    if (order.length === 0) {
      opener.hidden = true;
      return;
    }
    if (opener.hidden) opener.hidden = false;
    if (next === null) {
      opener.innerHTML = [
        `<a class="ws-btn ws-btn--fill ws-buy-open" aria-disabled="true" data-ws-open-index="${order.length}">${esc(COPY.buy.allOpened)}</a>`,
        `<button type="button" class="ws-btn ws-btn--outline ws-buy-restart" data-ws-buy-restart="">${esc(COPY.buy.restart)}</button>`,
      ].join('\n');
      return;
    }
    // 처음 상태(열어 본 것 0, 순서가 프리렌더와 같음) = 프리렌더 블록 그대로.
    if (done === 0 && !demoted && order.join('|') === initialOrder.join('|')) {
      if (opener.innerHTML !== initialOpener) opener.innerHTML = initialOpener;
      return;
    }
    const item = items.find((x) => x.supplyItemId === next);
    const link = item?.picked?.link;
    if (!item || !link) return;
    // 알리 제휴 링크 = 링크 옆 고지(문안은 같은 화면의 프리렌더 고지에서) — 문안이 없으면 버튼을 바꾸지 않는다(fail-closed).
    const ali = link.affiliate && item.picked?.source === 'CURATED';
    if (ali && !aliText) return;
    const a = document.createElement('a');
    a.className = 'ws-btn ws-btn--fill ws-buy-open';
    a.href = link.url;
    a.target = '_blank';
    a.rel = link.affiliate ? FEED_REL : 'noopener noreferrer';
    if (link.affiliate) a.setAttribute('aria-describedby', ali ? ALI_OPEN_NOTE_ID : link.shop === 'ALIEXPRESS' ? `${SET_AFF_NOTE_ID}-ali` : SET_AFF_NOTE_ID);
    a.setAttribute('data-ws-shop', link.shop);
    a.setAttribute('data-ws-open-index', String(done));
    a.innerHTML = `${esc(formatCopy(COPY.buy.openNext, { n: done + 1, total: order.length }))}${NEW_WINDOW_HTML}`;
    const meta = document.createElement('p');
    meta.className = 'ws-t-meta ws-buy-next';
    meta.setAttribute('data-ws-buy-next', '');
    meta.textContent = formatCopy(COPY.buy.nextIs, { shop: shopName(link.shop), item: item.itemName });
    const before: Node[] = [];
    if (ali) {
      const note = document.createElement('p');
      note.className = 'ws-t-meta ws-aff-note';
      note.id = ALI_OPEN_NOTE_ID;
      note.setAttribute('data-ws-aff', 'note-shop');
      note.setAttribute('data-ws-shop-note', 'ALIEXPRESS');
      note.textContent = aliText;
      before.push(note, document.createTextNode('\n'));
    }
    opener.replaceChildren(...before, a, document.createTextNode('\n'), meta);
  };
  render();

  const onClick = (e: MouseEvent): void => {
    const t = e.target instanceof Element ? e.target : null;
    if (!t || !opener) return;
    if (t.closest('[data-ws-buy-restart]')) {
      writeProgress(session, setId, []);
      render();
      opener.querySelector<HTMLElement>('a.ws-buy-open')?.focus();
      return;
    }
    const a = t.closest('a.ws-buy-open');
    if (!a || !opener.contains(a)) return;
    // US-012: 열리는 링크(= 지금 열 품목 next) 1클릭 1건 — 수정 키 클릭도 브라우저가 연다. 모두 연 뒤(비활성)는 0.
    const shop = a.getAttribute('data-ws-shop');
    if (next !== null && a.getAttribute('aria-disabled') !== 'true' && a.hasAttribute('href') && shop) trackMerchantClick(typeId, next, shop);
    // 수정 키·가운데 단추는 브라우저 기본 동작(진행 변화 0).
    if (e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    if (next === null || a.getAttribute('aria-disabled') === 'true') return;
    const url = a.getAttribute('href');
    if (!url) return;
    open(url); // 클릭 1회 = 새 창 1개
    writeProgress(session, setId, [...readProgress(session, setId).filter((x) => order.includes(x)), next]);
    render();
    opener.querySelector<HTMLElement>('a.ws-buy-open')?.focus();
  };
  const onChange = (e: Event): void => {
    const box = e.target;
    if (!(box instanceof HTMLInputElement) || !box.hasAttribute('data-ws-owned')) return;
    applyOwnedBox(typeId, box, storage, o.requirements);
    render();
  };
  main.addEventListener('click', onClick);
  main.addEventListener('change', onChange);
  return () => {
    main.removeEventListener('click', onClick);
    main.removeEventListener('change', onChange);
  };
}
