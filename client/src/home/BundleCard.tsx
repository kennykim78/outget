// 구성안 카드(스펙22 §2.6 · 시안 1단계 「이름·개수·합계만」). 이름 → 개수 → 범위 → 면책(범위 있으면). 사진·글리프·설명·「채우는 중」 문장 없음.
//   S8(05 spec §3.1, D-S1): 카드 전체가 세트 상세(/{slug}/setup/{bundleId}) 링크 — li > a.ws-bundle-link(프리렌더 type.ts bundleCard 와 같은 마크업).
import type { PublicBundle } from '@ws/engine';
import { COPY } from '@ws/copy';
import { copyFmt } from '../ui/copyText';

export interface BundleCardProps {
  bundle: PublicBundle;
  /** 세트 상세 경로(/{slug}/setup/{bundleId}). */
  href: string;
  /** 보유 항목 제외 개수(L3 후·보유 있을 때만). */
  remainingCount: number | null;
}

export default function BundleCard({ bundle, href, remainingCount }: BundleCardProps) {
  const count =
    remainingCount !== null
      ? copyFmt('bundle.newCount', { n: remainingCount })
      : copyFmt('bundle.itemCount', { n: bundle.itemIds.length });
  return (
    <li className="ws-bundle" data-ws-id={`setupBundles#${bundle.id}`} data-ws-tier={bundle.tier}>
      <a className="ws-bundle-link" href={href}>
        <h3 className="ws-t-section">{bundle.name}</h3>
        {count ? <p className="ws-t-spec">{count}</p> : null}
        {bundle.estimatedRangeText ? (
          <>
            <p className="ws-range ws-t-meta ws-muted">{bundle.estimatedRangeText}</p>
            <p className="ws-range-note ws-t-meta ws-muted">{COPY.setup.priceNote}</p>
          </>
        ) : null}
      </a>
    </li>
  );
}
