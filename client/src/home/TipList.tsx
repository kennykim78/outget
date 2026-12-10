// S14 「참고 글」 목록(05 spec §3.7 · D-S11) — 홈 B. 서버 server/src/prerender/pages/type.ts tipListSection('home') 과 같은 마크업(prerenderParity).
//   데이터는 tipsCapture.ts 가 프리렌더 목록에서 읽은 값(budgetTips REFERENCE 재사용) — 새 노출 경로 없음([KENNY K5] 글 1건 소개 보류).
//   고지·위험 라벨·태그별 주의 문구·원문 링크 문구는 COPY 고정, 글 요약문 창작 0. 원문 = 새 창 + rel noopener noreferrer nofollow ugc.
import { COPY, formatCopy } from '@ws/copy';
import type { PublicRequirement } from '@ws/engine';
import Glyph from '../ui/Glyph';
import type { CapturedTip } from './tipsCapture';

export interface TipListProps {
  slug: string;
  tips: readonly CapturedTip[];
  reqs: readonly PublicRequirement[];
}

export default function TipList({ slug, tips, reqs }: TipListProps) {
  const rows = tips.flatMap((x) => {
    const r = reqs.find((q) => q.supplyItemId === x.supplyItemId);
    return r ? [{ x, r }] : [];
  });
  if (rows.length === 0) return null;
  return (
    <section className="ws-home-sec ws-tiplist" data-ws-section="tips" aria-labelledby="ws-sec-tips-title">
      <div className="ws-home-sec-head">
        <h2 id="ws-sec-tips-title" className="ws-t-display ws-home-sec-title">
          {COPY.tipsRail.title}
        </h2>
        <p className="ws-t-body ws-muted ws-home-sec-lead">{COPY.tips.disclaimer}</p>
      </div>
      <ul className="ws-tiplist-items" role="list">
        {rows.map(({ x, r }) => {
          const meta = [
            x.materials > 0 ? formatCopy(COPY.tipsRail.materials, { n: x.materials }) : '',
            x.steps > 0 ? formatCopy(COPY.tipsRail.steps, { n: x.steps }) : '',
          ].filter((s) => s !== '');
          return (
            <li
              key={x.id}
              className="ws-tiplist-item"
              data-ws-tip={x.id}
              data-ws-item={x.supplyItemId}
              data-ws-tip-materials={x.materials}
              data-ws-tip-steps={x.steps}
            >
              <p className="ws-t-body ws-tiplist-title">{x.substitute}</p>
              {x.hazards.length > 0 ? (
                <div className="ws-tiplist-hazard" data-ws-tip-part="hazard">
                  <p className="ws-t-label ws-tiplist-hazard-label">
                    <Glyph kind="check" />
                    {COPY.tips.hazardLabel}
                  </p>
                  <ul className="ws-tiplist-hazard-notes">
                    {x.hazards.map((z) => (
                      <li key={z} data-ws-hazard={z}>
                        {COPY.tips.hazardNotes[z]}
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
              {meta.length > 0 ? <p className="ws-t-meta ws-muted ws-tiplist-meta">{meta.join(' · ')}</p> : null}
              <p className="ws-t-meta ws-tiplist-std">
                <a href={encodeURI(`/${slug}/supplies/${r.item.id}`)}>{formatCopy(COPY.tips.sectionLink, { name: r.item.name })}</a>
              </p>
              <ul className="ws-tiplist-refs" role="list">
                {x.refs.map((ref) => (
                  <li key={ref.url}>
                    <a className="ws-tip-source" href={ref.url} target="_blank" rel="noopener noreferrer nofollow ugc">
                      {COPY.tips.original}
                      <span aria-hidden="true"> ↗</span>
                      <span className="ws-visually-hidden">{` ${COPY.tips.externalNewWindow}`}</span>
                    </a>
                    {' · '}
                    <span className="ws-tiplist-site">{ref.siteName}</span>
                  </li>
                ))}
              </ul>
            </li>
          );
        })}
      </ul>
      <a className="ws-home-link ws-tiplist-all" href={encodeURI(`/${slug}/tips`)}>
        {COPY.tipsRail.all}
        <span aria-hidden="true"> ›</span>
      </a>
    </section>
  );
}
