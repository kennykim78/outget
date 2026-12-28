// 동물 홈 = HomeB + 「전체 상품」 격자(시안 1214). 피드 파일 읽기는 여기 — HomeB(클라 순서 모듈)의 import 폐포에 제휴 모듈이 들어가지 않는다(C10-AFF-IMPORT).
//   data.feed.all 품목의 파일만 읽는다. 피드 꺼짐·대상 0 이면 요청 0·격자 0. 읽는 동안·못 읽었을 때는 한 화면 높이의 안내 줄로
//   아래 섹션이 밀리지 않게 한다(첫 렌더 = 프리렌더 type.ts gridWait 와 같은 마크업).
import { useEffect, useMemo } from 'react';
import { COPY } from '@ws/copy';
import { feedCatalogPathFor, useFeedCatalogs } from '../supply/feedBlock';
import HomeB, { type HomeBProps } from './HomeB';
import HomeFeedGrid, { gridBelow, gridGroups } from './HomeFeedGrid';

export default function HomeBFeed({
  onGridAffiliate,
  onGridAli,
  ...props
}: Omit<HomeBProps, 'feedGrid'> & {
  /** 격자에 쿠팡 카드가 보이는 동안 true — 푸터 제휴 고지(App). */
  onGridAffiliate?(on: boolean): void;
  onGridAli?(on: boolean): void;
}) {
  const { page, type } = props;
  const reqs = useMemo(() => page.data.requirements.filter((r) => r.animalTypeId === type.id), [page.data.requirements, type.id]);
  const targets = reqs.flatMap((r) => {
    const path = feedCatalogPathFor(page, type, r);
    return path === null ? [] : [{ itemId: r.supplyItemId, path }];
  });
  const stage = page.data.feed?.stage ?? null;
  const catalogs = useFeedCatalogs(targets, { typeId: type.id, stage, generalInfo: false }); // 일반 참고 정보 품목은 targets 에서 이미 빠진다(feedCatalogPathFor)
  const waiting = targets.length > 0;
  const feedGrid = useMemo(() => {
    const groups = gridGroups(catalogs ?? [], reqs);
    const below = gridBelow(catalogs ?? [], reqs);
    return {
      node:
        groups.length > 0 || below.size > 0 ? (
          <HomeFeedGrid key={type.id} groups={groups} below={below} showPrice={stage === 'full'} />
        ) : waiting ? (
          <p className="ws-t-body ws-muted ws-home-products-wait" role="status">
            {catalogs === null ? COPY.feed.loadingTitle : COPY.feed.errorTitle}
          </p>
        ) : null,
      itemIds: new Set(groups.map((g) => g.requirement.supplyItemId)),
    };
  }, [catalogs, reqs, type.id, stage, waiting]);
  const affiliate = gridGroups(catalogs ?? [], reqs).some((g) => g.rows.some((r) => r.provider === 'COUPANG'));
  const ali = gridGroups(catalogs ?? [], reqs).some((g) => g.rows.some((r) => r.provider === 'ALIEXPRESS'));
  useEffect(() => {
    onGridAli?.(ali);
    return () => onGridAli?.(false);
  }, [ali, onGridAli]);
  useEffect(() => {
    onGridAffiliate?.(affiliate);
    return () => onGridAffiliate?.(false);
  }, [affiliate, onGridAffiliate]);
  return <HomeB {...props} feedGrid={feedGrid} />;
}
