// US-006 · US-012 — 정적 본문(세트 상세·구매 목록·리스트) 이벤트. 서버 set.ts 가 이미 심은 data-ws-* 만 읽는다(프리렌더 HTML 변화 0).
//   bundle_viewed{animalTypeId, tier}: 세트 상세를 열 때 1회(main[data-ws-type][data-ws-tier]).
//   external_product_clicked{animalTypeId, supplyItemId, merchant}: 행(li[data-ws-set-item]) 안 몰 버튼(a[data-ws-shop][href]) 클릭 위임.
//     구매 목록 「다음 상품 열기」(행 밖)는 지금 열 품목을 아는 setDom enhanceSetBuy 가 기록한다.
import { trackMerchantClick } from '../events/merchantClick';
import { track } from '../events/track';

export function trackSetView(main: HTMLElement): void {
  const animalTypeId = main.getAttribute('data-ws-type');
  const tier = main.getAttribute('data-ws-tier');
  if (!animalTypeId || !tier) return;
  track('bundle_viewed', { animalTypeId, tier });
}

/** 몰 버튼 클릭 위임. 반환 = 해제. */
export function trackMerchantClicks(main: HTMLElement): () => void {
  const onClick = (e: MouseEvent): void => {
    const t = e.target instanceof Element ? e.target : null;
    const a = t?.closest('a[data-ws-shop][href]');
    if (!a || !main.contains(a)) return;
    const row = a.closest('[data-ws-set-item]');
    const animalTypeId = main.getAttribute('data-ws-type');
    const supplyItemId = row?.getAttribute('data-ws-set-item');
    const merchant = a.getAttribute('data-ws-shop');
    if (!row || !main.contains(row) || !animalTypeId || !supplyItemId || !merchant) return;
    trackMerchantClick(animalTypeId, supplyItemId, merchant);
  };
  main.addEventListener('click', onClick);
  return () => main.removeEventListener('click', onClick);
}
