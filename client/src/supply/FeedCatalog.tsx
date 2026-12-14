// L4 「전체 상품」 격자(불변식 3·7 개정 12/14) — 파일 순서 그대로(충족 > 일부 > 미확인 > 미달), 재정렬·재판정 없음.
//   운영자 확인 표식(○ · .ws-badge · li.ws-product · ♥) 0. 카드 전체가 몰 링크 하나. 가격은 단계 full 에서만, 확인일 병기.
//   긴 목록은 PAGE 개씩 「더 보기」.
import { useState } from 'react';
import { COPY } from '@ws/copy';
import { feedPriceText, shortFeedTitle, type PublicFeedCatalog, type PublicFeedCatalogRow, type PublicRequirement } from '@ws/engine';
import { FeedNote, FeedThumb, feedCheckedLine, feedNoteId } from '../home/FeedCard';
import StateBlock from '../ui/StateBlock';
import { feedGoLabel, feedLinkProps, type FeedProvider } from './feedLink';

export const CATALOG_PAGE = 8;

/**
 * BELOW 의 사유가 치수라고 확정되는 품목 — 최소 규격이 cm 값의 「이상」 조건뿐이면 미달은 작다는 뜻밖에 없다.
 *   다른 조건(재질·간격 이하 등)이 섞이면 파일만으로 사유를 알 수 없어 문구를 붙이지 않는다.
 */
export function belowMeansSmall(r: PublicRequirement): boolean {
  const rules = r.minSpec.rules;
  return rules.length > 0 && rules.every((x) => x.op === 'gte' && /Cm$/.test(x.key));
}

function FitLine({ fit, small }: { fit: PublicFeedCatalogRow['fit']; small: boolean }) {
  if (fit === 'MET') return <span className="ws-t-label ws-feed-badge ws-feed-badge--listed">{COPY.feed.badgeListed}</span>;
  if (fit === 'UNKNOWN') return <span className="ws-t-meta ws-muted">{COPY.feed.fitUnknown}</span>;
  if (fit === 'BELOW' && small) return <span className="ws-t-meta ws-catalog-small">{COPY.feed.tooSmall}</span>;
  return null;
}

const noteIdFor = (itemId: string, provider: FeedProvider): string => (provider === 'COUPANG' ? feedNoteId(itemId) : `${feedNoteId(itemId)}-ali`);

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
  const small = belowMeansSmall(requirement);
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
            <FeedNote key={p} id={noteIdFor(itemId, p)} provider={p} />
          ))}
          {checked ? <p className="ws-t-meta ws-muted">{COPY.feed.priceMayDiffer}</p> : null}
          <ul className="ws-catalog-grid" role="list">
            {catalog.rows.slice(0, limit).map((row) => (
              <li key={row.url} className="ws-catalog-card" data-ws-fit={row.fit}>
                <a className="ws-catalog-link" {...feedLinkProps(row.provider, row.url, noteIdFor(itemId, row.provider))}>
                  <FeedThumb imageUrl={row.imageUrl} fallback={requirement.photo} />
                  <span className="ws-t-meta ws-feed-title">{shortFeedTitle(row.title, itemId)}</span>
                  {checked !== null && row.price ? (
                    <>
                      <span className="ws-t-cta ws-feed-amount">{feedPriceText(row.price.amount)}</span>
                      <span className="ws-t-meta ws-muted ws-catalog-checked">{checked}</span>
                    </>
                  ) : null}
                  <FitLine fit={row.fit} small={small} />
                  <span className="ws-t-label ws-muted">{`${COPY.feed.affLabel} · ${feedGoLabel(row.provider)}`}</span>
                  <span className="ws-visually-hidden">{` ${COPY.a11y.newWindow}`}</span>
                </a>
              </li>
            ))}
          </ul>
          {catalog.rows.length > limit ? (
            <button type="button" className="ws-btn ws-btn--outline ws-catalog-more" onClick={() => setLimit((n) => n + CATALOG_PAGE)}>
              {COPY.feed.more}
            </button>
          ) : null}
        </>
      )}
    </section>
  );
}
