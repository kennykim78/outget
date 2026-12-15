// 판매처 버튼·가격 줄 — 세트 상세·구매 목록·공용 리스트(set.ts)와 상품 상세 L7(type.ts)이 같은 부품을 쓴다.
//   클라 대응: client/src/product/ProductOffer.tsx(L7), client/src/set/setDom.ts(구매 목록 여는 버튼).
import { feedCheckedParts, feedPriceText, type SetProductView, type SetShop } from '../../engine/index.js';
import { COPY, feedCheckedText, formatCopy } from '../copy.js';
import { escapeAttr as a, escapeHtml as h } from '../html.js';
import { glyphSpan } from './common.js';
import { FEED_REL, coupangOnly } from './feed.js';

/** 세트 화면 쿠팡 제휴 고지 id(페이지당 1개). 피드 제휴 링크가 aria-describedby 로 잇는다. */
export const SET_AFF_NOTE_ID = 'ws-aff-set';
export const NEW_WINDOW = `<span class="ws-visually-hidden">${h(` ${COPY.a11y.newWindow}`)}</span>`;

export const shopName = (s: SetShop): string => COPY.set.shops[s];

/** 알리 고지 한 줄의 표지 — 이 표지가 있는 화면만 푸터 고지를 더한다(site.ts). */
export const ALI_NOTE_MARK = 'data-ws-shop-note="ALIEXPRESS"';

/** 알리 제휴 고지 한 줄(문안 = 설정 disclosure.ko). id 는 링크가 aria-describedby 로 가리킬 때만. */
export const aliNoteLine = (note: string, id?: string): string =>
  `<p class="ws-t-meta ws-aff-note"${id ? ` id="${a(id)}"` : ''} data-ws-aff="note-shop" ${ALI_NOTE_MARK}>${h(note)}</p>`;

/** 링크의 제휴 속성 — 피드 행 = 쿠팡 고지(SET_AFF_NOTE_ID), 운영자 offers 의 제휴 = 알리 고지 한 줄(문안 없으면 링크 0, fail-closed). */
function affiliateParts(p: SetProductView, aliNote: string | undefined, noteKey: string): { rel: string; desc: string; before: string } | null {
  if (!p.link!.affiliate) return { rel: 'noopener noreferrer', desc: '', before: '' };
  if (p.source === 'FEED') return { rel: FEED_REL, desc: ` aria-describedby="${SET_AFF_NOTE_ID}"`, before: '' };
  if (!aliNote) return null;
  const id = `ws-aff-ali-${noteKey}`;
  return { rel: FEED_REL, desc: ` aria-describedby="${a(id)}"`, before: aliNoteLine(aliNote, id) };
}

/** 몰 링크 하나. 알리 피드 행은 K4 전 빌드 오류(feed.ts coupangOnly). noteKey = 알리 고지 id 접미(페이지 안에서 유일). */
export function goLink(p: SetProductView, where: string, aliNote: string | undefined, noteKey: string, extra = '', tone: 'outline' | 'fill' = 'outline'): string {
  if (!p.link || p.fixture) return '';
  if (p.source === 'FEED') coupangOnly(p.provider ?? 'UNKNOWN', where);
  const x = affiliateParts(p, aliNote, noteKey);
  if (!x) return '';
  return `${x.before}<a class="ws-btn ws-btn--${tone} ws-set-go" href="${a(p.link.url)}" target="_blank" rel="${x.rel}"${x.desc} data-ws-shop="${a(p.link.shop)}"${extra}>${h(formatCopy(COPY.set.goShop, { shop: shopName(p.link.shop) }))}${NEW_WINDOW}</a>`;
}

/** 「다음 상품 열기 1/N」 — 첫 품목 링크(클라 S9 가 href·번호를 넘긴다). openOrder 품목은 링크가 늘 있다(엔진 계약). */
export function openerLink(p: SetProductView, where: string, label: string, aliNote: string | undefined): string {
  if (!p.link || p.fixture) throw new Error(`pages/set: ${where} — 여는 순서 품목에 판매처 링크 없음`);
  if (p.source === 'FEED') coupangOnly(p.provider ?? 'UNKNOWN', where);
  const x = affiliateParts(p, aliNote, 'open');
  if (!x) throw new Error(`pages/set: ${where} — 제휴 링크 고지 문안 없음`);
  const before = x.before ? `${x.before}\n` : '';
  return `${before}<a class="ws-btn ws-btn--fill ws-buy-open" href="${a(p.link.url)}" target="_blank" rel="${x.rel}"${x.desc} data-ws-shop="${a(p.link.shop)}" data-ws-open-index="0">${h(label)}${NEW_WINDOW}</a>`;
}

export function priceLine(p: Pick<SetProductView, 'fixture' | 'price'>, listPage: boolean): string {
  // K9: 가격이 없는 행·FEED 행·예시 행은 가격 칸 자체를 그리지 않는다(「없음」 대체 문구 0).
  if (p.fixture) return '';
  // 상품 목록(/list) 한정: 가격 없는 행은 옛 「가격 확인 필요」 줄 유지(실시드 프리렌더 바이트 불변, PM 결정 (b)). 세트 상세·구매 목록은 칸 없음.
  if (p.price === null) return listPage ? `<p class="ws-t-meta ws-set-price ws-set-price--unknown">${glyphSpan('check')}${h(COPY.set.priceNeeded)}</p>` : '';
  const parts = feedCheckedParts(p.price.checkedOn);
  const checked = parts ? ` · ${feedCheckedText(parts.month, parts.day)}` : '';
  const attrs = `data-ws-price="${p.price.amountKrw}" data-ws-checked-on="${a(p.price.checkedOn)}"`;
  // 확인일이 신선도 기준(엔진 OFFER_PRICE_FRESH_DAYS)을 넘으면 금액 없이 「가격 확인 필요」 + 확인일.
  if (p.price.stale) return `<p class="ws-t-meta ws-set-price ws-set-price--unknown" ${attrs} data-ws-stale="1">${glyphSpan('check')}${h(`${COPY.set.priceNeeded}${checked}`)}</p>`;
  return `<p class="ws-set-price" ${attrs}>${h(`${feedPriceText(p.price.amountKrw)}${checked}`)}</p>`;
}
