// 홈 A 상품 구역(Kenny 12/28 「메인에 상품 추천·목록을 앞에」) — 동물 탭 + 고른 동물의 「전체 상품」 격자(HomeFeedGrid 재사용) + 그 동물 홈 링크.
//   data.feed.home 이 있을 때만(피드 HTML 변형) 그린다 — 피드 꺼짐·만료면 구역 0·요청 0. 고른 동물의 파일만 읽는다.
//   HomeA 는 이 파일을 import 하지 않는다 — App 이 노드로 넘긴다(HomeBFeed 와 같은 분리, C10-AFF-IMPORT).
//   첫 렌더(읽기 전) = 서버 프리렌더 misc.ts homeProducts 와 같은 마크업. 미달 행은 gridGroups 가 뺀다(불변식 ③).
import { useEffect, useMemo, useState } from 'react';
import { COPY, formatCopy } from '@ws/copy';
import type { WsPageData } from '@ws/engine';
import { typeHomeHref } from '../shell/shellType';
import { homeCatalogTargets, useFeedCatalogs } from '../supply/feedBlock';
import HomeFeedGrid, { gridBelow, gridGroups } from './HomeFeedGrid';

export default function HomeProducts({
  page,
  onGridAffiliate,
  onGridAli,
}: {
  /** 지금 시각 기준 page(useLivePage) — 가격 기한이 지나면 noprice 파일을 읽는다. */
  page: WsPageData;
  onGridAffiliate(on: boolean): void;
  onGridAli(on: boolean): void;
}) {
  const [picked, setPicked] = useState<string | null>(null);
  const home = page.data.feed?.home;
  const stage = page.data.feed?.stage ?? null;
  const tabs = (home?.types ?? []).flatMap((x) => page.data.types.filter((t) => t.id === x.typeId));
  const type = tabs.find((t) => t.id === picked) ?? tabs[0] ?? null;
  const catalogs = useFeedCatalogs(homeCatalogTargets(page, type), { typeId: type?.id ?? '', stage, generalInfo: false });
  const { groups, below } = useMemo(() => {
    const reqs = (catalogs ?? []).map((c) => ({ animalTypeId: c.typeId, supplyItemId: c.supplyItemId, item: { name: home?.names[c.supplyItemId] ?? '' } }));
    return { groups: gridGroups(catalogs ?? [], reqs), below: gridBelow(catalogs ?? [], reqs) };
  }, [catalogs, home]);
  const has = (provider: string) => groups.some((g) => g.rows.some((r) => r.provider === provider));
  const affiliate = has('COUPANG');
  const ali = has('ALIEXPRESS');
  useEffect(() => {
    onGridAffiliate(affiliate);
    return () => onGridAffiliate(false);
  }, [affiliate, onGridAffiliate]);
  useEffect(() => {
    onGridAli(ali);
    return () => onGridAli(false);
  }, [ali, onGridAli]);
  if (!type) return null;

  let body;
  if (groups.length > 0) {
    body = <HomeFeedGrid key={type.id} groups={groups} below={below} showPrice={stage === 'full'} />;
  } else {
    body = (
      <p className={catalogs === null ? 'ws-t-body ws-muted ws-home-products-wait' : 'ws-t-body ws-muted'} role="status">
        {catalogs === null ? COPY.feed.loadingTitle : COPY.feed.errorTitle}
      </p>
    );
  }
  return (
    <section className="ws-home-products" data-ws-section="products" aria-labelledby="ws-home-products-title">
      <h2 id="ws-home-products-title" className="ws-t-section">
        {COPY.homeA.productsTitle}
      </h2>
      <ul className="ws-home-tabs" role="list" aria-label={COPY.homeA.productsTabs}>
        {tabs.map((t) => (
          <li key={t.id}>
            <button type="button" className="ws-home-tab" aria-pressed={t.id === type.id} onClick={() => setPicked(t.id)}>
              {t.displayName}
            </button>
          </li>
        ))}
      </ul>
      {body}
      <p className="ws-home-products-more">
        <a className="ws-home-link" href={typeHomeHref(type)}>
          {formatCopy(COPY.homeA.productsLink, { animal: type.displayName })}
          <span aria-hidden="true"> →</span>
        </a>
      </p>
    </section>
  );
}
