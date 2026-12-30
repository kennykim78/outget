// WithSmall 앱 루트(계약 C-2 · C-R5-5). 셸(GlobalHeader · 화면 · Footer) + LayerHost. 하단 탭바 없음(U2b, Kenny D2 — ≤767 헤더 메뉴).
//   화면: HOME·SAVE = 홈 A(F4), TYPE = 홈 B(F5), 나머지 = StaticMain(F8, 보관 프리렌더 본문).
//   레이어 딥링크(L4·L5·L7 URL, /save)는 ws-data 로 같은 React 레이어를 마운트(app/deepLink) — 정적 aside 는 레이어 마운트와
//   같은 useLayoutEffect 에서 걷힌다(이중 aside 0). 문서 안 레이어 URL 링크는 app/layerLinks 가 push 로 가로챈다.
//   데이터는 page(ws-data)만 — 재노출·재정렬 없음(불변식 ③). 인증 컨텍스트 없음(D10).
import { Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { COPY } from '@ws/copy';
import type { WsPageData } from '@ws/engine';
import { useAnimalSelection } from './animal/selection';
import { deepLinkFor } from './app/deepLink';
import { useLivePage } from './app/feedClock';
import { installLayerLinks } from './app/layerLinks';
import { LayerPageProvider } from './app/layerPage';
import { installLayerWarmup, layerRegistry, layerWsId } from './app/layerRegistry';
import { routeView } from './app/routeView';
import StaticMain from './app/StaticMain';
import { Setup100Watcher } from './checklist/reached100';
import type { CapturedStatic } from './app/staticCapture';
import HomeA from './home/HomeA';
import HomeBFeed from './home/HomeBFeed';
import HomeProducts from './home/HomeProducts';
import { tipsFromCaptured } from './home/tipsCapture';
import Footer from './shell/Footer';
import { feedFooterAli, feedFooterOn } from './supply/feedBlock';
import { layerAffiliateOn } from './supply/searchLinks';
import GlobalHeader from './shell/GlobalHeader';
import { navCurrentFor, pickShellType } from './shell/shellType';
import { usePickIntent } from './shell/usePickIntent';
import { removePrerenderedLayer } from './ui/layer/Layer';
import LayerHost from './ui/layer/LayerHost';
import { layerStore, useLayer, useOpenLayer } from './ui/layer/useLayer';
import { vetPageChunk } from './app/pageChunks';
import { ChunkBoundary } from './app/preloadable';

// /vet 는 지연 청크(R7 O1). 대기·청크 오류 시 같은 문서의 프리렌더 main(StaticMain) — boot 가 첫 렌더 전에 청크를 기다리므로 보통 보이지 않는다.
const VetPage = vetPageChunk.Component;

export interface AppProps {
  page: WsPageData;
  captured: CapturedStatic;
  /** 저장된 ws.animalType 덮어쓰기(테스트용). 생략하면 animal/selection(F2a)의 값. */
  storedTypeId?: string | null;
}

/** 프리렌더 escapeHtml 되돌리기(고지 문안 한 줄). */
const unescapeText = (s: string): string => new DOMParser().parseFromString(s, 'text/html').documentElement.textContent ?? '';

export default function App({ page, captured, storedTypeId }: AppProps) {
  // 377 S1: 피드를 보여 주는 화면(홈 B·푸터·레이어)은 지금 시각 기준 page 를 받는다.
  const livePage = useLivePage(page);
  const layer = useLayer();
  const open = useOpenLayer();
  const selection = useAnimalSelection(page.data.types);
  const stored = storedTypeId !== undefined ? storedTypeId : selection.typeId;
  const type = pickShellType(page.data.types, page.route.typeId, stored);
  const continueType = pickShellType(page.data.types, null, stored);
  const current = navCurrentFor(page.route.kind);
  // 동물 홈 격자만 제휴 상품을 보이는 경우의 푸터 고지(레일·L4 와 같은 문안).
  const [gridAff, setGridAff] = useState(false);
  const [gridAli, setGridAli] = useState(false);
  const rv = routeView(page);
  // S14 참고 글: 팁은 ws-data 밖(302 r2) — 같은 문서 프리렌더 main 의 목록에서 1회 읽는다(home/tipsCapture). TYPE 문서에만 있다.
  const capturedTips = useMemo(() => (page.route.kind === 'TYPE' ? tipsFromCaptured(captured.main) : []), [page.route.kind, captured.main]);

  // 딥링크: 문서 부팅 1회 — 레이어 URL 이면 depth 0 레이어 항목으로, 아니면 이전 문서가 남긴 레이어 state 정리.
  const deepLink = useRef(deepLinkFor(page, captured.layer, continueType));
  useLayoutEffect(() => {
    removePrerenderedLayer(document);
    const d = deepLink.current;
    if (d) layerStore.initDeepLink(d.kind, d.props, d.parent, { documentParent: d.documentParent, wsId: d.wsId, parentTitle: d.parentTitle, backToParent: d.backToParent });
    else layerStore.clearStaleState();
  }, []);

  // 문서 안 레이어 URL 링크 → 같은 문서 ws-data 에 대상이 있으면 push(C-R5-5).
  const pageRef = useRef(page);
  pageRef.current = page;
  useEffect(() => installLayerLinks(document, () => pageRef.current), []);

  // R7 O1 미리 불러오기: 첫 사용자 움직임(포인터 올림·터치·키보드 포커스) 때 자주 여는 레이어 청크를 한 번 받는다.
  //   부팅·측정(무입력) 구간에는 아무것도 받지 않는다 — 진입 청크·TBT 에 영향 0. 트리거별 매핑 없이 한 곳(단순).
  useEffect(() => installLayerWarmup(document), []);

  // 알리 제휴 고지(푸터): 정적 화면은 프리렌더 main 에 링크 옆 고지가 있을 때, 상품 상세(L7)는 열린 상품의 offer 가 제휴일 때.
  const mainAliNote = useMemo(() => /<p[^>]*data-ws-shop-note="ALIEXPRESS"[^>]*>([^<]*)</.exec(captured.main ?? '')?.[1], [captured.main]);
  const openOffer = open?.kind === 'L7' ? livePage.data.products.find((p) => p.id === open.props.productId)?.offer : undefined;
  const openL1 = () => layer.open('L1');
  const openL2 = () => layer.open('L2');
  const openL8 = () => layer.open('L8', {}, { url: '/save' });
  // 헤더 「크기 확인」 미선택 — L1 경유 후 의도 대상(U2b, D3 ①).
  const startIntent = usePickIntent(page, openL1);

  let view;
  if (rv.view === 'homeA') {
    view = <HomeA page={page} continueType={continueType} onPick={openL1} products={<HomeProducts page={livePage} onGridAffiliate={setGridAff} onGridAli={setGridAli} />} />;
  } else if (rv.view === 'homeB') {
    view = <HomeBFeed page={livePage} type={rv.type} tips={capturedTips} onGridAffiliate={setGridAff} onGridAli={setGridAli} onOpenL1={openL1} onOpenL2={openL2} onOpenL8={openL8} />;
  } else if (rv.view === 'vet') {
    const fallback = <StaticMain kind={page.route.kind} html={captured.main} />;
    view = (
      <ChunkBoundary fallback={fallback}>
        <Suspense fallback={fallback}>
          <VetPage page={page} capturedMain={captured.main} />
        </Suspense>
      </ChunkBoundary>
    );
  } else {
    view = <StaticMain kind={page.route.kind} html={captured.main} requirements={page.data.requirements} />;
  }

  return (
    <>
      <GlobalHeader
        type={type}
        current={current}
        page={page}
        chipExpanded={open?.kind === 'L1'}
        onChipOpen={openL1}
        onSpecCheckIntent={() => startIntent('SPEC_CHECK')}
      />
      {view}
      <Footer
        affNote={layerAffiliateOn(page, open) || feedFooterOn(livePage, open) || gridAff}
        aliNote={
          openOffer?.note ??
          (rv.view === 'static' && mainAliNote ? unescapeText(mainAliNote) : undefined) ??
          (feedFooterAli(livePage, open) || gridAli ? COPY.affiliate.aliexpress : undefined)
        }
      />
      <Setup100Watcher page={page} typeId={type?.id ?? null} />
      <LayerPageProvider page={livePage}>
        <LayerHost registry={layerRegistry} wsIdFor={(k, p) => layerWsId(page, k, p)} />
      </LayerPageProvider>
    </>
  );
}
