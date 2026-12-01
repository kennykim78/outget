// L-4: 순수 홈 데이터 투영·집계만 실행한다(사이트 빌드·프리렌더·서버·DB 없음).
import { describe, expect, it } from 'vitest';
import { homeAVetRows } from '../engine/home-a.js';
import type { PublicAnimalType, PublicVet } from '../engine/public.js';
import { HOME_VETS_MAX, homeTypes } from '../prerender/pages/misc.js';

const type = (id: string, group: PublicAnimalType['group']): PublicAnimalType => ({
  id, group, slug: id, displayName: id, aliases: [], oneLiner: null, mascot: null, careProfileId: `care-${id}`,
});
const types = [type('fixture-small', 'SMALL_MAMMAL'), type('fixture-bird', 'PARROT'), type('fixture-untreated', 'PARROT')];
const vet = (id: string, treats: string[]): PublicVet => ({
  id, name: id, address: '', phone: '', region: '', treats,
  night: null, emergency: null, lat: null, lng: null, verifiedAt: null,
});
const vets = [
  ...Array.from({ length: HOME_VETS_MAX }, (_, i) => vet(`vet-${String(i).padStart(2, '0')}`, ['fixture-small'])),
  vet('vet-20', ['fixture-bird', 'fixture-hidden']),
];
const model = (listed: PublicVet[]) => ({
  types: types.map((pub) => ({ pub, requirements: [], bundles: [] })),
  vets: listed,
});
const ids = (rows: ReturnType<typeof homeAVetRows>) => rows.map((row) => [row.group, row.types.map((t) => t.id)]);

describe('L-4 홈 병원 진료 동물 집계', () => {
  it('21번째 병원만 진료하는 동물도 20곳 목록·JSON 왕복 뒤 표시한다', () => {
    const data = JSON.parse(JSON.stringify({ types: homeTypes(model(vets)), vets: vets.slice(0, HOME_VETS_MAX) }));
    expect(data.vets).toHaveLength(20);
    expect(ids(homeAVetRows(data.types, data.vets))).toEqual([
      ['SMALL_MAMMAL', ['fixture-small']],
      ['PARROT', ['fixture-bird']],
    ]);
    // 홈 투영은 원본 타입·병원을 변형하지 않는다.
    expect(types.every((t) => !('homeVetListed' in t))).toBe(true);
    expect(vets).toHaveLength(21);
  });

  it('공개 병원이 없으면 요약도 진료 행도 없고, 목록 밖 타입을 만들지 않는다', () => {
    const projected = homeTypes(model([]));
    expect(projected.every((t) => !('homeVetListed' in t))).toBe(true);
    expect(homeAVetRows(projected, [])).toEqual([]);
    expect(homeAVetRows([], vets)).toEqual([]);
  });

  it('요약 필드 없는 기존 문서는 목록 병원으로 집계한다', () => {
    expect(ids(homeAVetRows(types, vets))).toEqual([
      ['SMALL_MAMMAL', ['fixture-small']],
      ['PARROT', ['fixture-bird']],
    ]);
  });

  it.each([false, 'true', 1, null])('true 이외의 요약 값 %s는 진료 근거가 아니다', (value) => {
    const invalid = JSON.parse(JSON.stringify([{ ...types[1], homeVetListed: value }]));
    expect(homeAVetRows(invalid, [])).toEqual([]);
  });
});
