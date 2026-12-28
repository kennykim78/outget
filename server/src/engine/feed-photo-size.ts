// 상품 사진에 찍힌 크기(불변식 1·3 개정, Kenny 12/25) — 운영자가 눈으로 읽은 값만 적는다. 자동 글자 읽기 0.
//   쓰임은 「최소보다 작다」 표시와 추천 제외뿐이다. 이 값으로 통과·충족이 되는 일은 없다.
//   키: 품목|사진 파일 이름. 피드를 갱신할 때 새 사진에서 크기가 보이면 한 줄 더한다(docs/ops/feed-refresh.md).
import type { SpecValue } from './types.js';

export interface PhotoSize {
  /** 사진(또는 제목)에 적힌 글자 그대로. */
  text: string;
  /** 읽은 날짜 YYYY-MM-DD. */
  readAt: string;
  spec: Readonly<Record<string, SpecValue>>;
}

export const FEED_PHOTO_SIZES: ReadonlyMap<string, PhotoSize> = new Map<string, PhotoSize>([
  ['cage|S23292ca0e9374777ab4b333a3848d2e53.jpg', { text: '60*40*40cm', readAt: '2026-12-25', spec: { floorWcm: 60, floorDcm: 40, heightCm: 40 } }],
  // 제목에 인치로만 적힌 크기(17.7×11.8×13.5인치) — 제목 읽기는 cm 만 알아서 여기 적는다.
  ['cage|S698078df66e7460284fc704bb676a5d18.jpg', { text: '17.7x11.8x13.5인치', readAt: '2026-12-25', spec: { floorWcm: 45, floorDcm: 30, heightCm: 34 } }],
  ['cage|S7c4537b3f61b45b5b9b11c06ce6908940.jpg', { text: '47cm 대형 히어로 케이트', readAt: '2026-12-28', spec: { floorWcm: 47 } }],
]);

export function feedPhotoSize(supplyItemId: string, imageUrl: string | null): PhotoSize | null {
  const file = typeof imageUrl === 'string' ? imageUrl.split(/[?#]/)[0]!.split('/').pop() : '';
  return file ? (FEED_PHOTO_SIZES.get(`${supplyItemId}|${file}`) ?? null) : null;
}
