// S7 — 세트 상세·구매 목록·공용 리스트 모델(프리렌더). 순수·결정론(시계·난수·I/O 0).
//   노출·규격 판정은 새로 만들지 않는다: 세트 = engine resolveSetPicks(isBundleExposable + orderExposableProducts/selectFeedRows),
//   리스트 = project.ts 가 이미 orderExposableProducts 로 거른 RequirementModel.products 순서 그대로(불변식 3·7).
//   기본 HTML 은 피드 없이(feed: null) 만든다 — 피드 행·피드 가격은 만료되는 값이라 만료 없는 기본 파일에 넣지 않는다.
//   CURATED 가격 = 운영자 offers.priceKrw(K9). 신선도는 빌드 기준일 asOf 로만 판정 → 같은 입력 = 같은 바이트. 현 시드는 전부 null → 금액 0.
import {
  SET_TIERS,
  curatedProductView,
  resolveSetPicks,
  type CuratedProductRec,
  type PublicBundle,
  type ResolvedSetView,
  type SeedBundle,
  type SetPickRec,
  type SetProductView,
} from '../engine/index.js';
import type { SiteModel } from './project.js';

export interface SetModel {
  bundle: PublicBundle;
  view: ResolvedSetView;
  /** set-picks.json 에 이 세트 행이 하나라도 있으면 true(05 §7: 서명 전 = 구매 목록 라우트 0, set.unsigned 문장). */
  hasPicks: boolean;
}

export interface SiteSets {
  sets: Map<string, SetModel[]>;
  lists: Map<string, SetProductView[]>;
}

export const listKey = (typeId: string, itemId: string): string => `${typeId}|${itemId}`;

/**
 * 타입마다 SET_TIERS 순(추천 → 가성비, D-S3) 노출 구성안의 상세 모델 + 요구사항마다 공용 리스트 CURATED 행.
 *   picks 는 validate(SP00~SP08) 통과분(cli.ts setPicksOf). 엔진이 형식·AI_DRAFT·중복을 다시 본다(fail-closed).
 */
export function projectSets(seed: SeedBundle, m: Pick<SiteModel, 'cat' | 'types'>, asOf: string, picks: readonly SetPickRec[], enabledOfferShops: readonly string[] = []): SiteSets {
  const sets = new Map<string, SetModel[]>();
  const lists = new Map<string, SetProductView[]>();
  const recOf = new Map<string, CuratedProductRec>(seed.curatedProducts.map((p) => [p.id, p]));
  for (const t of m.types) {
    const out: SetModel[] = [];
    for (const tier of SET_TIERS) {
      for (const b of t.bundles.filter((x) => x.tier === tier)) {
        const rec = seed.setupBundles.find((x) => x.id === b.id);
        if (!rec) continue;
        const view = resolveSetPicks(m.cat, {
          bundle: rec,
          animalTypeId: t.id,
          picks,
          products: seed.curatedProducts,
          feed: null,
          asOf,
          buildAtMs: 0, // feed null — 피드 판정을 부르지 않는다
          isTitleBanned: () => true,
          enabledOfferShops,
        });
        if (view) out.push({ bundle: b, view, hasPicks: picks.some((p) => p !== null && typeof p === 'object' && p.bundleId === b.id) });
      }
    }
    if (out.length > 0) sets.set(t.id, out);
    for (const r of t.requirements) {
      const rows = r.products.flatMap((p) => {
        const rec = recOf.get(p.id);
        return rec ? [curatedProductView(rec, p.verdict, asOf, enabledOfferShops)] : [];
      });
      lists.set(listKey(t.id, r.item.id), rows);
    }
  }
  return { sets, lists };
}
