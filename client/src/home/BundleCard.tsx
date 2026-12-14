// 구성안 카드(스펙22 §2.6). 글리프(🌿 BUDGET · ☁ BALANCED · ♻ USED_MIX) → 이름 → 목적 → 개수 → 범위 → 면책(범위 있으면).
//   묶음 판매 표현·상품 이미지 없음. 개수 문구는 copy(bundle.itemCount / bundle.newCount) — 없으면 줄 생략.
//   S8(05 spec §3.1, D-S1): 카드 전체가 세트 상세(/{slug}/setup/{bundleId}) 링크 — li > a.ws-bundle-link(프리렌더 type.ts bundleCard 와 같은 마크업).
//   세트 요약 줄(상품 담긴 품목·합계)은 세트 서명(K2) 전이라 그리지 않는다 — 숫자를 만들지 않는다. 대신 사진 슬롯(빈 블록, 05 §3.1) + 한 줄 set.unsigned(담긴 상품 0 일 때만).
import type { PublicBundle } from '@ws/engine';
import { COPY } from '@ws/copy';
import PhotoTile from '../ui/PhotoTile';
import { copyFmt } from '../ui/copyText';

const TIER_GLYPH: Record<PublicBundle['tier'], string> = { BUDGET: '\u{1F33F}', BALANCED: '☁', USED_MIX: '♻' };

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
        <PhotoTile photo={bundle.photo} className="ws-bundle-photo" />
        <span className="ws-bundle-glyph" aria-hidden="true">
          {TIER_GLYPH[bundle.tier]}
        </span>
        <h3 className="ws-t-section">{bundle.name}</h3>
        <p className="ws-t-meta ws-muted">{bundle.purpose}</p>
        {count ? <p className="ws-t-spec">{count}</p> : null}
        {bundle.estimatedRangeText ? (
          <>
            <p className="ws-range ws-t-meta ws-muted">{bundle.estimatedRangeText}</p>
            <p className="ws-range-note ws-t-meta ws-muted">{COPY.setup.priceNote}</p>
          </>
        ) : null}
        {bundle.hasItems ? null : <p className="ws-bundle-unsigned ws-t-meta ws-muted">{COPY.set.unsigned}</p>}
      </a>
    </li>
  );
}
