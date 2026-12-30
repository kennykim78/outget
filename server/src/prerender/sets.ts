// S7 — 세트 상세·구매 목록·공용 리스트 모델(프리렌더). 순수·결정론(시계·난수·I/O 0).
//   노출·규격 판정은 새로 만들지 않는다: 세트 = engine resolveSetPicks(isBundleExposable + orderExposableProducts/selectFeedRows),
//   리스트 = project.ts 가 이미 orderExposableProducts 로 거른 RequirementModel.products 순서 그대로(불변식 3·7).
//   기본 HTML 은 피드 없이(feed: null) 만든다 — 피드 행·피드 가격은 만료되는 값이라 만료 없는 기본 파일에 넣지 않는다.
//   CURATED 가격 = 운영자 offers.priceKrw(K9). 신선도는 빌드 기준일 asOf 로만 판정 → 같은 입력 = 같은 바이트. 현 시드는 전부 null → 금액 0.
import {
  SET_TIERS,
  curatedProductView,
  resolveSetPicks,
  shownFeedKeys,
  type CuratedProductRec,
  type PublicBundle,
  type ResolvedSetView,
  type SeedBundle,
  type SetPickRec,
  type SetProductView,
} from '../engine/index.js';
import type { FeedRowIn } from '../engine/feed-types.js';
import type { SiteModel } from './project.js';

export interface SetModel {
  bundle: PublicBundle;
  view: ResolvedSetView;
  /** set-picks.json 에 이 세트 행이 하나라도 있으면 true(05 §7). */
  hasPicks: boolean;
  /** 구매 목록 라우트·버튼 조건: 픽이 있거나(hasPicks), 피드로 채운 자리에 살 수 있는 링크가 하나라도 있음. */
  buyable: boolean;
}

/** 피드 변형용 입력(site.ts). 기본 HTML 은 넘기지 않는다. */
export interface SetsFeedInput {
  rows: readonly FeedRowIn[];
  generatedAt: string | null;
  buildAtMs: number;
  isTitleBanned: (title: string) => boolean;
  fixture: boolean;
}

export interface SiteSets {
  sets: Map<string, SetModel[]>;
  lists: Map<string, SetProductView[]>;
}

export const listKey = (typeId: string, itemId: string): string => `${typeId}|${itemId}`;

/**
 * 상품 상세(L7) 판매처 — 세트와 같은 curatedProductView 로 고른 offer 를 노출 상품(PublicProduct)에 붙인다(상품 객체는 타입·요구사항이 공유).
 *   대상은 이미 노출·최소 규격을 통과한 t.products 뿐. 보일 링크가 없으면 키를 만들지 않는다(출력 바이트 불변).
 */
export function attachProductOffers(seed: SeedBundle, types: SiteModel['types'], asOf: string, enabledOfferShops: readonly string[], aliNote: string | undefined): void {
  const recOf = new Map<string, CuratedProductRec>(seed.curatedProducts.map((p) => [p.id, p]));
  for (const t of types) {
    for (const p of t.products) {
      delete p.offer;
      const rec = recOf.get(p.id);
      if (!rec) continue;
      const { link, price } = curatedProductView(rec, p.verdict, asOf, enabledOfferShops);
      if (!link || (link.affiliate && !aliNote)) continue;
      p.offer = {
        shop: link.shop,
        url: link.url,
        affiliate: link.affiliate,
        priceKrw: price?.amountKrw ?? null,
        checkedOn: price?.checkedOn ?? null,
        stale: price?.stale ?? false,
        ...(link.affiliate ? { note: aliNote! } : {}),
      };
    }
  }
}

/**
 * 타입마다 SET_TIERS 순(추천 → 가성비, D-S3) 노출 구성안의 상세 모델 + 요구사항마다 공용 리스트 CURATED 행.
 *   picks 는 validate(SP00~SP08) 통과분(cli.ts setPicksOf). 엔진이 형식·AI_DRAFT·중복을 다시 본다(fail-closed).
 */
export function projectSets(seed: SeedBundle, m: Pick<SiteModel, 'cat' | 'types'>, asOf: string, picks: readonly SetPickRec[], enabledOfferShops: readonly string[] = [], feedIn: SetsFeedInput | null = null): SiteSets {
  const sets = new Map<string, SetModel[]>();
  const lists = new Map<string, SetProductView[]>();
  const recOf = new Map<string, CuratedProductRec>(seed.curatedProducts.map((p) => [p.id, p]));
  for (const t of m.types) {
    const out: SetModel[] = [];
    // 가성비를 먼저 풀어 균형이 같은 상품을 피하게 한다(Kenny 12/30). 화면 순서는 SET_TIERS 그대로.
    let shownElsewhere: ReturnType<typeof shownFeedKeys> | undefined;
    for (const tier of [...SET_TIERS].reverse()) {
      for (const b of t.bundles.filter((x) => x.tier === tier)) {
        const rec = seed.setupBundles.find((x) => x.id === b.id);
        if (!rec) continue;
        const view = resolveSetPicks(m.cat, {
          bundle: rec,
          animalTypeId: t.id,
          picks,
          products: seed.curatedProducts,
          feed: feedIn ? { rows: feedIn.rows, generatedAt: feedIn.generatedAt, fixture: feedIn.fixture } : null,
          asOf,
          buildAtMs: feedIn ? feedIn.buildAtMs : 0, // feed null — 피드 판정을 부르지 않는다
          isTitleBanned: feedIn ? feedIn.isTitleBanned : () => true,
          enabledOfferShops,
          shownElsewhere,
        });
        if (!view) continue;
        if (tier === 'BUDGET') shownElsewhere = shownFeedKeys(view);
        const hasPicks = picks.some((p) => p !== null && typeof p === 'object' && p.bundleId === b.id);
        out.push({ bundle: b, view, hasPicks, buyable: hasPicks || (feedIn !== null && view.totals.openOrder.length > 0) });
      }
    }
    out.sort((x, y) => SET_TIERS.indexOf(x.view.tier) - SET_TIERS.indexOf(y.view.tier));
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
