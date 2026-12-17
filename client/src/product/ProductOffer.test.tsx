// L7 판매처 — 서버 pages/offer.ts 와 같은 규칙: 일반 주소 = 고지 0, 제휴 = 고지+sponsored, 고지 문안 없으면 링크 0, 오래된 가격 = 금액 0.
import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { PublicOffer } from '@ws/engine';
import ProductOffer from './ProductOffer';

const base: PublicOffer = { shop: 'ALIEXPRESS', url: 'https://ko.aliexpress.com/item/1.html', affiliate: false, priceKrw: 12000, checkedOn: '2026-12-01', stale: false };
const AFF = 'https://s.click.aliexpress.com/e/_AbCd1234';
const draw = (o: Partial<PublicOffer>) => render(<ProductOffer offer={{ ...base, ...o }} animalTypeId="hamster-golden" supplyItemId="cage" />).container;

describe('ProductOffer', () => {
  it('일반 주소: 버튼·가격·「최종 결제액」, 고지 0', () => {
    const c = draw({});
    expect(c.querySelector('a.ws-set-go')).toHaveAttribute('rel', 'noopener noreferrer');
    expect(c.querySelector('.ws-set-price')).toHaveAttribute('data-ws-price', '12000');
    expect(c.textContent).toContain('최종 결제액과 다를 수 있어요');
    expect(c.querySelector('[data-ws-aff]')).toBeNull();
  });
  it('제휴: 링크 앞 고지 + aria-describedby + sponsored', () => {
    const c = draw({ url: AFF, affiliate: true, note: '제휴 고지(시험)' });
    const a = c.querySelector('a.ws-set-go')!;
    expect(a).toHaveAttribute('rel', 'sponsored nofollow noopener noreferrer');
    expect(c.querySelector(`#${a.getAttribute('aria-describedby')}`)).toHaveTextContent('제휴 고지(시험)');
  });
  it('제휴인데 문안 없음 → 링크 0', () => {
    expect(draw({ url: AFF, affiliate: true }).querySelector('a')).toBeNull();
  });
  it('오래된 가격: 금액·「최종 결제액」 0', () => {
    const c = draw({ stale: true });
    expect(c.querySelector('.ws-set-price')).toHaveAttribute('data-ws-stale', '1');
    expect(c.textContent).not.toContain('12,000');
    expect(c.textContent).not.toContain('최종 결제액');
  });
});
