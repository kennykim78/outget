// L7 판매처 — 마크업·순서는 서버 pages/offer.ts(priceLine·goLink)·type.ts offerLines 와 같아야 한다(가격+확인일 → (제휴면 고지) → 버튼 → 「최종 결제액…」).
import { COPY, feedCheckedText, formatCopy } from '@ws/copy';
import { feedCheckedParts, feedPriceText, type PublicOffer } from '@ws/engine';
import { trackMerchantClick } from '../events/merchantClick';
import Glyph from '../ui/Glyph';

/** animalTypeId·supplyItemId = 판매처 버튼 클릭 기록(US-012 external_product_clicked)용. */
export default function ProductOffer({ offer, animalTypeId, supplyItemId }: { offer: PublicOffer; animalTypeId: string; supplyItemId: string }) {
  const { priceKrw, checkedOn, stale, affiliate, note } = offer;
  // 제휴 링크는 고지 문안이 있을 때만(fail-closed, 서버 affiliateParts 와 같다).
  const parts = checkedOn === null ? null : feedCheckedParts(checkedOn);
  const checked = parts ? ` · ${feedCheckedText(parts.month, parts.day)}` : '';
  const priced = priceKrw !== null && checkedOn !== null;
  const noteId = 'ws-aff-ali-l7';
  return (
    <>
      {priced ? (
        <p
          className={stale ? 'ws-t-meta ws-set-price ws-set-price--unknown' : 'ws-set-price'}
          data-ws-price={priceKrw}
          data-ws-checked-on={checkedOn}
          data-ws-stale={stale ? '1' : undefined}
        >
          {stale ? <Glyph kind="check" /> : null}
          {stale ? `${COPY.set.priceNeeded}${checked}` : `${feedPriceText(priceKrw)}${checked}`}
        </p>
      ) : null}
      {affiliate && !note ? null : (
        <>
          {affiliate ? (
            <p className="ws-t-meta ws-aff-note" id={noteId} data-ws-aff="note-shop" data-ws-shop-note="ALIEXPRESS">
              {note}
            </p>
          ) : null}
          <a
            className="ws-btn ws-btn--fill ws-set-go"
            href={offer.url}
            target="_blank"
            rel={affiliate ? 'sponsored nofollow noopener noreferrer' : 'noopener noreferrer'}
            aria-describedby={affiliate ? noteId : undefined}
            data-ws-shop={offer.shop}
            onClick={() => trackMerchantClick(animalTypeId, supplyItemId, offer.shop)}
          >
            {formatCopy(COPY.set.goShop, { shop: COPY.set.shops[offer.shop] })}
            <span className="ws-visually-hidden">{` ${COPY.a11y.newWindow}`}</span>
          </a>
          <p className="ws-t-meta">{COPY.set.payAtShop}</p>
        </>
      )}
      {priced && !stale ? <p className="ws-t-meta">{COPY.set.finalDiffers}</p> : null}
    </>
  );
}
