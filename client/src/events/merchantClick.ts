// US-012 몰 링크 클릭 기록 한 곳 — external_product_clicked{animalTypeId, supplyItemId, merchant}(이벤트 계약 그대로).
//   URL·상품명·가격은 싣지 않는다. merchant = 공급자 토큰(COUPANG·NAVER·ALIEXPRESS…), 계약 밖 값은 track 의 validateEvent 가 버린다.
import { track } from './track';

export function trackMerchantClick(animalTypeId: string, supplyItemId: string, merchant: string): void {
  track('external_product_clicked', { animalTypeId, supplyItemId, merchant });
}
