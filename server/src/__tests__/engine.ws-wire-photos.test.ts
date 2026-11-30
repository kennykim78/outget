// 순수 코덱 시험: buildSite·prerender·시드 I/O 없음.
import { describe, expect, it } from 'vitest';
import { encodeWsPage, decodeWsPage, toWsPageV1 } from '../engine/ws-wire.js';
import { buildSearchLinks } from '../engine/search-links.js';
import type { PublicRequirement, WsPageData } from '../engine/public.js';

const photo = (asset = '/assets/items/wheel.webp') => ({ photoId: 'ph-hamster-dwarf-wheel', asset, aiGenerated: true as const });
function page(v: 2 | 3): WsPageData {
  const searchKeyword = '햄스터 쳇바퀴';
  const requirement: PublicRequirement = {
    requirementId: 'req-wheel', animalTypeId: 'hamster-dwarf', supplyItemId: 'wheel',
    priority: 'REQUIRED', orderHint: 'BEFORE_ARRIVAL', notNowReason: null,
    minSpec: { rules: [] }, recommendedSpec: { rules: [] }, why: '달려요', caution: null, avoid: null,
    searchKeyword, searchLinks: buildSearchLinks(searchKeyword, v === 3 ? { COUPANG: 'FAKE0001' } : null),
    item: { id: 'wheel', name: '쳇바퀴', category: 'WHEEL', glyph: 'wheel', specSchema: { fields: [] }, alternativeIds: [] },
    source: [], lastVerifiedAt: '', photo: photo(),
  };
  return { v: 1, route: { kind: 'TYPE', path: '/hamster/dwarf', typeId: 'hamster-dwarf' }, layer: null,
    catalogUrl: '/data/catalog.json', data: { types: [], requirements: [requirement], products: [], bundles: [], vets: [], testimonials: [] } };
}
const invalid = ['', 'wheel', '/assets/items/wheel.webp', 'items/wheel.webp', 'items/../wheel',
  'items/a/b', 'items/Wheel', 'items/wheel?x', 'items/wheel#x', 'items/wheel%20',
  'items/wheel---cp', 'photos/a_b', 'other/wheel', 'items/wheel\n'];

describe.each([2, 3] as const)('ws-wire photo v%s', (version) => {
  it.each(['items/wheel', 'items/wheel--cp-dwarf', 'photos/dwarf-wheel'])('압축 %s: JSON 왕복·키 순서·입력 불변·감량', (s) => {
    const p = page(version);
    p.data.requirements[0].photo = photo(`/assets/${s}.webp`);
    const before = JSON.stringify(p);
    const w = encodeWsPage(p);
    expect(w.v).toBe(version);
    expect(w.data.requirements[0].photo).toBe(s);
    expect(JSON.stringify(decodeWsPage(JSON.parse(JSON.stringify(w))))).toBe(before);
    expect(JSON.stringify(p)).toBe(before);
    expect(Object.keys(decodeWsPage(w)!.data.requirements[0].photo!)).toEqual(['photoId', 'asset', 'aiGenerated']);
    expect(JSON.stringify(w).length).toBeLessThan(JSON.stringify({ ...w, data: { ...w.data, requirements: [{ ...w.data.requirements[0], photo: p.data.requirements[0].photo }] } }).length);
  });

  it.each([
    { ...photo(), photoId: 'ph-other-wheel' }, { ...photo(), aiGenerated: false },
    { photoId: photo().photoId, asset: photo().asset }, { ...photo(), extra: true },
    ...invalid.map((s) => photo(`/assets/${s}.webp`)),
  ])('조건 밖 객체는 무손실 통과: %j', (pht) => {
    const p = page(version);
    p.data.requirements[0].photo = pht as PublicRequirement['photo'];
    const w = encodeWsPage(p);
    expect(w.data.requirements[0].photo).toEqual(pht);
    expect(JSON.stringify(decodeWsPage(w))).toBe(JSON.stringify(p));
  });

  it.each(invalid)('형식 위반 문자열 %j → null', (s) => {
    const w = encodeWsPage(page(version));
    (w.data.requirements[0] as unknown as Record<string, unknown>).photo = s;
    expect(decodeWsPage(w)).toBeNull();
  });

  it.each(['animalTypeId', 'supplyItemId'])('복원 문맥 %s 누락·비문자열 → null', (key) => {
    for (const val of [undefined, null, 1, {}]) {
      const w = encodeWsPage(page(version));
      Object.assign(w.data.requirements[0], { photo: 'items/wheel', [key]: val });
      expect(decodeWsPage(w)).toBeNull();
    }
  });

  it('구 HTML 객체형·사진 없는 요구사항·v1 통과', () => {
    const p = page(version);
    const w = encodeWsPage(p);
    w.data.requirements[0].photo = photo();
    expect(JSON.stringify(decodeWsPage(w))).toBe(JSON.stringify(p));
    expect(decodeWsPage(p)).toBe(p);
    expect(toWsPageV1(p).data.requirements[0].photo).toEqual(photo());
    delete p.data.requirements[0].photo;
    expect(JSON.stringify(decodeWsPage(encodeWsPage(p)))).toBe(JSON.stringify(p));
  });
});
