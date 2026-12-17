// L4 「전체 상품」 격자(불변식 3·7 개정 12/14) — 파일 순서 그대로(충족 > 일부 > 미확인 > 미달), 재정렬·재판정 없음.
//   운영자 확인 표식(○ · .ws-badge · li.ws-product · ♥) 0. 카드 전체가 몰 링크 하나. 가격은 단계 full 에서만, 확인일 병기.
//   긴 목록은 PAGE 개씩 「더 보기」.
import { useState, type MouseEvent } from 'react';
import { flushSync } from 'react-dom';
import { COPY } from '@ws/copy';
import { feedPriceText, shortFeedTitle, type PublicFeedCatalog, type PublicFeedCatalogRow, type PublicRequirement } from '@ws/engine';
import { FeedNote, FeedThumb, feedCheckedLine, feedNoteId } from '../home/FeedCard';
import { trackMerchantClick } from '../events/merchantClick';
import StateBlock from '../ui/StateBlock';
import { feedGoLabel, feedLinkProps, providerNoteId } from './feedLink';

export const CATALOG_PAGE = 8;

function FitLine({ fit, tooSmall }: { fit: PublicFeedCatalogRow['fit']; tooSmall: boolean }) {
  if (fit === 'MET') return <span className="ws-t-label ws-feed-badge ws-feed-badge--listed">{COPY.feed.badgeListed}</span>;
  if (fit === 'UNKNOWN') return <span className="ws-t-meta ws-muted">{COPY.feed.fitUnknown}</span>;
  // 판정 사유는 서버가 정한다(크기 하한 미달일 때만 tooSmall) — 클라 재판정 0.
  if (fit === 'BELOW' && tooSmall) return <span className="ws-t-meta ws-catalog-small">{COPY.feed.tooSmall}</span>;
  return null;
}

/** 「더 보기」 — 버튼 바로 앞 목록에서 새로 보인 첫 카드로 초점을 옮긴다(버튼이 사라져도 키보드 위치 유지). */
export function showMore(e: MouseEvent<HTMLButtonElement>, grow: () => void): void {
  const list = e.currentTarget.previousElementSibling;
  const at = list?.children.length ?? 0;
  flushSync(grow);
  list?.children[at]?.querySelector('a')?.focus();
}

export const catalogNoteId = providerNoteId;

/** 격자용 제목 — 짧은 표시형이 원문을 줄였으면 말줄임표를 붙인다. */
export function catalogTitle(title: string, itemId: string): string {
  const short = shortFeedTitle(title, itemId);
  return short === title ? title : `${short}…`;
}

/** 「전체 상품」 카드 — L4 목록과 동물 홈 격자가 같이 쓴다. 카드 전체가 몰 링크 하나. */
export function CatalogCard({
  animalTypeId,
  row,
  itemId,
  fallback,
  noteId,
  checked,
}: {
  /** 이벤트용(US-012) — 이 카드가 속한 동물 id. */
  animalTypeId: string;
  row: PublicFeedCatalogRow;
  itemId: string;
  fallback: PublicRequirement['photo'];
  noteId: string;
  /** 확인일 줄 — null 이면 가격도 내지 않는다. */
  checked: string | null;
}) {
  return (
    <li className="ws-catalog-card" data-ws-fit={row.fit}>
      <a className="ws-catalog-link" {...feedLinkProps(row.provider, row.url, noteId)} onClick={() => trackMerchantClick(animalTypeId, itemId, row.provider)}>
        <FeedThumb imageUrl={row.imageUrl} fallback={fallback} />
        <span className="ws-t-meta ws-feed-title">{catalogTitle(row.title, itemId)}</span>
        {checked !== null && row.price ? (
          <>
            <span className="ws-t-cta ws-feed-amount">{feedPriceText(row.price.amount)}</span>
            <span className="ws-t-meta ws-muted ws-catalog-checked">{checked}</span>
          </>
        ) : null}
        <FitLine fit={row.fit} tooSmall={row.tooSmall} />
        <span className="ws-t-label ws-muted">{`${COPY.feed.affLabel} · ${feedGoLabel(row.provider)}`}</span>
        <span className="ws-visually-hidden">{` ${COPY.a11y.newWindow}`}</span>
      </a>
    </li>
  );
}

export default function FeedCatalog({
  requirement,
  catalog,
  showPrice,
}: {
  requirement: PublicRequirement;
  /** null = 읽는 중. */
  catalog: PublicFeedCatalog | null;
  /** 지금 단계가 full 일 때만 참(옛 탭의 full 파일이 남아 있어도 가격을 내지 않는다). */
  showPrice: boolean;
}) {
  const [limit, setLimit] = useState(CATALOG_PAGE);
  const itemId = requirement.supplyItemId;
  const titleId = 'ws-catalog-title';
  const checked = catalog && showPrice && catalog.priceCheckedOn !== undefined ? feedCheckedLine(catalog.priceCheckedOn) : null;
  const providers = catalog ? Array.from(new Set(catalog.rows.map((x) => x.provider))) : [];

  return (
    <section className="ws-supply-part ws-catalog" data-ws-part="catalog" aria-labelledby={titleId}>
      <div className="ws-catalog-head">
        <h3 id={titleId} className="ws-t-section">
          {COPY.feed.allTitle}
        </h3>
        {catalog ? <span className="ws-t-meta ws-muted ws-catalog-count">{COPY.feed.allCount.replace('{n}', String(catalog.rows.length))}</span> : null}
      </div>
      {catalog === null ? (
        <StateBlock kind="loading" level={4} title={COPY.feed.loadingTitle} />
      ) : (
        <>
          {providers.map((p) => (
            <FeedNote key={p} id={catalogNoteId(feedNoteId(itemId), p)} provider={p} />
          ))}
          {checked ? <p className="ws-t-meta ws-muted">{COPY.feed.priceMayDiffer}</p> : null}
          <ul className="ws-catalog-grid" role="list">
            {catalog.rows.slice(0, limit).map((row) => (
              <CatalogCard
                key={row.url}
                animalTypeId={requirement.animalTypeId}
                row={row}
                itemId={itemId}
                fallback={requirement.photo}
                noteId={catalogNoteId(feedNoteId(itemId), row.provider)}
                checked={checked}
              />
            ))}
          </ul>
          {catalog.rows.length > limit ? (
            <button type="button" className="ws-btn ws-btn--outline ws-catalog-more" onClick={(e) => showMore(e, () => setLimit((n) => n + CATALOG_PAGE))}>
              {COPY.feed.more}
            </button>
          ) : null}
        </>
      )}
    </section>
  );
}
