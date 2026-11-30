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
  ])('압축 조건 밖 객체는 인코더에서 무손실 보존: %j', (pht) => {
    const p = page(version);
    p.data.requirements[0].photo = pht as PublicRequirement['photo'];
    const w = encodeWsPage(p);
    expect(w.data.requirements[0].photo).toEqual(pht);
    const valid = pht.aiGenerated !== false && !invalid.some((s) => pht.asset === `/assets/${s}.webp`);
    if (valid) expect(JSON.stringify(decodeWsPage(w))).toBe(JSON.stringify(p));
    else expect(decodeWsPage(w)).toBeNull();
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

describe.each([1, 2, 3] as const)('ws-wire photo shape v%s', (version) => {
  const input = () => version === 1 ? page(2) : encodeWsPage(page(version));

  it.each([
    7, false, [], {}, null, undefined,
    { asset: '/assets/items/unknown.webp', aiGenerated: true },
    { ...photo(), photoId: undefined }, { ...photo(), photoId: 7 },
    { ...photo(), photoId: '' }, { ...photo(), photoId: ' ' },
    { photoId: photo().photoId }, { ...photo(), asset: 7 }, { ...photo(), asset: '' },
    { ...photo(), asset: '/assets/items/../unknown.webp' },
    { ...photo(), aiGenerated: false }, { ...photo(), aiGenerated: 'true' },
    { ...photo(), aiGenerated: null }, { ...photo(), aiGenerated: undefined },
  ])('잘못된 photo %j → null', (value) => {
    const p = input();
    Object.assign(p.data.requirements[0], { photo: value });
    expect(decodeWsPage(p)).toBeNull();
  });

  it.each([photo(), { photoId: photo().photoId, asset: photo().asset }, { ...photo(), extra: true }])(
    '필수 필드를 갖춘 객체 %j → 보존', (value) => {
      const p = input();
      p.data.requirements[0].photo = value;
      expect(decodeWsPage(p)?.data.requirements[0].photo).toEqual(value);
    },
  );

  it('photo 키 없음 → 허용', () => {
    const p = input();
    delete p.data.requirements[0].photo;
    const decoded = decodeWsPage(p);
    expect(decoded).not.toBeNull();
    expect(Object.hasOwn(decoded!.data.requirements[0], 'photo')).toBe(false);
  });
});

describe.each([1, 2, 3] as const)('ws-wire requirements v%s', (version) => {
  const input = () => version === 1 ? page(2) : encodeWsPage(page(version));

  it('정상 객체 원소 → 허용', () => {
    expect(decodeWsPage(input())).not.toBeNull();
  });

  for (const [label, value] of [['null', null], ['숫자', 7], ['불리언', false], ['배열', []]] as const) {
    it.each(['단독', '정상 앞', '정상 뒤'])(`비객체 ${label} (%s) → null`, (position) => {
      const p = input();
      const valid = p.data.requirements[0];
      Object.assign(p.data, { requirements: position === '단독' ? [value]
        : position === '정상 앞' ? [value, valid] : [valid, value] });
      expect(decodeWsPage(p)).toBeNull();
    });
  }

  it.each([null, 7, false, {}, 'requirements', undefined])('배열 아닌 requirements %j → 기존 동작 보존', (value) => {
    const p = input();
    Object.assign(p.data, { requirements: value });
    expect(decodeWsPage(p)).toBe(version === 1 ? p : null);
  });

  it('requirements 키 없음 → 기존 동작 보존', () => {
    const p = input();
    Reflect.deleteProperty(p.data, 'requirements');
    expect(decodeWsPage(p)).toBe(version === 1 ? p : null);
  });
});

it.each(['items/wheel', 'photos/dwarf-wheel', 'items/wheel--cp-dwarf'])('ws-wire photo v1 문자열 %s → null', (value) => {
  const p = page(2);
  Object.assign(p.data.requirements[0], { photo: value });
  expect(decodeWsPage(p)).toBeNull();
});
