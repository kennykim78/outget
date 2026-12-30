// 프리렌더 라우트 계획(계획 §4, D3·D4·D11·D12). 순수 — 사이트 모델 → 결정론적 라우트 목록.
//   노출 가능한 것만 만든다. /, /supplies, /vet, /credits, /privacy(294: 운영 빌드 ∧ 자리표시 남음이면 제외), 404 는 항상. 비면 noindex + sitemap 제외.
//   URL 세그먼트 규칙은 seed/validate-slug.ts 단일 소스. 위반 값은 조용히 건너뛰지 않고 throw(검증 우회 방지).
import { PICK_PATH, type RouteKind, type WsLayer } from '../engine/index.js';
import { RESERVED_FIRST_SEGMENTS, RESERVED_SECOND_SEGMENTS, SLUG_RE, VET_REGION_RE } from '../seed/validate-slug.js';
import { COMPARE_PATH, comparableTypes } from './compare.js';
import { lastmodOf, maxDate, type SiteModel } from './project.js';

export interface RoutePlan {
  /** 디코드된 경로(한글 그대로). 파일·sitemap 인코딩은 쓰는 쪽에서. */
  path: string;
  /** dist 상대 파일 경로. */
  file: string;
  kind: RouteKind;
  indexable: boolean;
  /** canonical 경로(D11: /supplies/{item}/{type} → /{slug}/supplies/{item}). */
  canonicalPath: string;
  /** sitemap lastmod(기여 레코드 verifiedAt 최댓값, D19 — 356 M12: verifiedAt 없는 GENERAL_INFO 행은 draftedAt). */
  lastmod: string | null;
  typeId?: string;
  family?: string;
  itemId?: string;
  productId?: string;
  region?: string;
  /** S7: 세트 상세·구매 목록의 SetupBundle id. */
  bundleId?: string;
  layer: WsLayer;
}

/** id 가 URL 세그먼트로 안전한지(소문자·숫자 kebab). */
const ID_SEGMENT_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

function segment(id: string, what: string): string {
  if (!ID_SEGMENT_RE.test(id)) throw new Error(`routes: ${what} id "${id}" 는 URL 세그먼트로 쓸 수 없다`);
  return id;
}

function checkSlug(slug: string, typeId: string): void {
  const segs = slug.split('/');
  if (!SLUG_RE.test(slug) || RESERVED_FIRST_SEGMENTS.includes(segs[0]) || (segs.length === 2 && RESERVED_SECOND_SEGMENTS.includes(segs[1]))) {
    throw new Error(`routes: ${typeId} 의 slug "${slug}" 가 규칙(SL01·SL03·SL05) 위반 — seed:validate 를 먼저 통과시킬 것`);
  }
}

/** "서울 마포구" → "서울-마포구"(D12). */
export function regionSegment(region: string): string {
  if (!VET_REGION_RE.test(region)) throw new Error(`routes: 병원 지역 "${region}" 형식 위반(VC03)`);
  return region.replace(/ /g, '-');
}

export function fileOf(path: string): string {
  return path === '/' ? 'index.html' : `${path.slice(1)}/index.html`;
}

export interface PlanRoutesOptions {
  /** 294: false 면 /privacy 라우트를 만들지 않는다(운영 빌드 ∧ 처리방침 자리표시 남음 — privacy-content.ts privacyPagePublished). 기본 true. */
  privacyPage?: boolean;
  /** 구매 목록 라우트를 만들 세트 id 추가분(피드로 채워 살 수 있게 된 세트, site.ts). 기본 파일은 빈 상태, 상품은 피드 변형에만. */
  buyableSets?: ReadonlySet<string>;
}

export function planRoutes(m: SiteModel, opts: PlanRoutesOptions = {}): RoutePlan[] {
  const out: RoutePlan[] = [];
  const seen = new Set<string>();
  const add = (r: Omit<RoutePlan, 'file' | 'canonicalPath'> & { file?: string; canonicalPath?: string }): void => {
    if (seen.has(r.path)) throw new Error(`routes: 경로 충돌 ${r.path}`);
    seen.add(r.path);
    out.push({ ...r, file: r.file ?? fileOf(r.path), canonicalPath: r.canonicalPath ?? r.path });
  };

  add({ path: '/', kind: 'HOME', indexable: true, lastmod: maxDate(m.types.map((t) => lastmodOf(t.rec))), layer: null });

  // /{family} — 2 세그먼트 slug 의 공통 첫 세그먼트(D3).
  const families = new Map<string, string[]>();
  for (const t of m.types) {
    checkSlug(t.slug, t.id);
    if (t.family) families.set(t.family, [...(families.get(t.family) ?? []), t.id]);
  }
  for (const [family, ids] of families) {
    const lm = maxDate(m.types.filter((t) => ids.includes(t.id)).map((t) => lastmodOf(t.rec)));
    add({ path: `/${family}`, kind: 'FAMILY', indexable: true, lastmod: lm, family, layer: null });
  }

  for (const t of m.types) {
    const base = `/${t.slug}`;
    const typeId = t.id;
    add({ path: base, kind: 'TYPE', indexable: true, lastmod: t.lastmod, typeId, layer: null });
    if (t.bundles.length > 0) add({ path: `${base}/setup`, kind: 'SETUP', indexable: true, lastmod: t.lastmod, typeId, layer: null });
    // 301: 노출 팁 ≥ 1 일 때만(0건 = 라우트·링크·sitemap 0). 색인 포함 — lastmod 는 타입 것(팁은 검수일이 없다).
    if (t.tips.length > 0) add({ path: `${base}/tips`, kind: 'TIPS', indexable: true, lastmod: t.lastmod, typeId, layer: null });
    // S7(05 §4.2·4.3·§7): 세트 상세 = 노출 구성안 중 SET_TIERS(sets.ts — resolveSetPicks 가 null 이 아닌 것). 색인 포함.
    //   구매 목록 = set-picks 행이 있거나 피드로 살 수 있는 세트만(피드 꺼짐 ∧ 서명 전 = 0), noindex·sitemap 제외(개인 진행 화면).
    for (const s of m.sets?.get(typeId) ?? []) {
      const bundleId = segment(s.bundle.id, 'SetupBundle');
      add({ path: `${base}/setup/${bundleId}`, kind: 'SET_DETAIL', indexable: true, lastmod: t.lastmod, typeId, bundleId, layer: null });
      if (s.buyable || opts.buyableSets?.has(`${typeId}|${s.bundle.id}`)) add({ path: `${base}/setup/${bundleId}/buy`, kind: 'SET_BUY', indexable: false, lastmod: null, typeId, bundleId, layer: null });
    }
    for (const r of t.requirements) {
      const itemId = segment(r.item.id, 'SupplyItem');
      add({ path: `${base}/supplies/${itemId}`, kind: 'TYPE', indexable: true, lastmod: t.lastmod, typeId, itemId, layer: { kind: 'L4', typeId, itemId } });
      add({ path: `${base}/check/${itemId}`, kind: 'TYPE', indexable: true, lastmod: t.lastmod, typeId, itemId, layer: { kind: 'L5', typeId, itemId } });
      // S7(05 §4.4): 공용 상품 리스트 — 노출 요구사항마다. 운영자 확인 상품 0 이면 빈 상태 + 검색 블록뿐이라 noindex·sitemap 제외.
      add({ path: `${base}/list/${itemId}`, kind: 'ITEM_LIST', indexable: r.products.length > 0, lastmod: t.lastmod, typeId, itemId, layer: null });
    }
    for (const p of t.products) {
      const productId = segment(p.id, 'CuratedProduct');
      add({ path: `${base}/products/${productId}`, kind: 'TYPE', indexable: true, lastmod: t.lastmod, typeId, productId, layer: { kind: 'L7', typeId, productId } });
    }
  }

  add({ path: '/supplies', kind: 'SUPPLIES', indexable: m.items.length > 0, lastmod: maxDate(m.items.map((i) => i.lastmod)), layer: null });
  for (const it of m.items) {
    const itemId = segment(it.id, 'SupplyItem');
    add({ path: `/supplies/${itemId}`, kind: 'SUPPLY_ITEM', indexable: true, lastmod: it.lastmod, itemId, layer: null });
    for (const typeId of it.typeIds) {
      const t = m.types.find((x) => x.id === typeId);
      if (!t) continue;
      add({
        path: `/supplies/${itemId}/${segment(typeId, 'AnimalType')}`,
        kind: 'SUPPLY_ITEM_TYPE',
        indexable: false, // D11: canonical 은 타입 레이어, sitemap 제외
        canonicalPath: `/${t.slug}/supplies/${itemId}`,
        lastmod: t.lastmod,
        typeId,
        itemId,
        layer: { kind: 'L4', typeId, itemId },
      });
    }
  }

  // #50: /compare — 검수 완료(VERIFIED) 동물이 2종 이상일 때만. 일반 참고 정보 종은 넣지 않는다.
  const compared = comparableTypes(m);
  if (compared.length >= 2) add({ path: COMPARE_PATH, kind: 'COMPARE', indexable: true, lastmod: maxDate(compared.map((t) => t.lastmod)), layer: null });

  // S7(05 §4.4): /search 준비물 찾기 — 항상(헤더·홈 B 검색 폼 action). 쿼리 결과는 정적 파일 하나라 noindex·sitemap 제외.
  add({ path: '/search', kind: 'SEARCH', indexable: false, lastmod: null, layer: null });

  add({ path: '/vet', kind: 'VET', indexable: m.vets.length > 0, lastmod: maxDate(m.vets.map((v) => v.verifiedAt)), layer: null });
  const regions = [...new Set(m.vets.map((v) => v.region))].sort();
  for (const region of regions) {
    const vs = m.vets.filter((v) => v.region === region);
    add({ path: `/vet/${regionSegment(region)}`, kind: 'VET_REGION', indexable: true, lastmod: maxDate(vs.map((v) => v.verifiedAt)), region, layer: null });
  }

  // R5 D11: /save 는 항상 — L8 딥링크(매직링크 복귀 /save#t=). noindex·sitemap 제외, robots Disallow(색인 허용 시에도).
  add({ path: '/save', kind: 'SAVE', indexable: false, lastmod: null, layer: null });
  // K1(51 레인 A): /pick 은 항상 — 친구 선택 CTA·헤더 칩의 no-JS 대상(홈 A 부모 + L1 정적 본문). noindex·sitemap 제외, canonical /.
  add({ path: PICK_PATH, kind: 'PICK', indexable: false, canonicalPath: '/', lastmod: null, layer: null });
  // R4 D6: /credits 는 항상(푸터 링크 항상, 사진 0이면 빈 상태). noindex·sitemap 제외.
  add({ path: '/credits', kind: 'CREDITS', indexable: false, lastmod: null, layer: null });
  // 계획 86 P8: /privacy 는 항상(푸터 링크 항상). 색인·sitemap 포함(오케스트레이터 2026-10-25). lastmod 없음(시행일은 본문).
  //   294(Kenny 2026-11-16): 운영 빌드에서 자리표시가 남았으면 만들지 않는다(→ sitemap 제외, 서버 manifest 모드 404).
  if (opts.privacyPage !== false) add({ path: '/privacy', kind: 'PRIVACY', indexable: true, lastmod: null, layer: null });
  add({ path: '/404', file: '404.html', kind: 'NOT_FOUND', indexable: false, lastmod: null, layer: null });
  return out;
}
