// /vet · /vet/{region} — S15 「주변 병원·소동물 샵 찾기」(01_architect_plan S15).
//   시·군·구 텍스트 입력 → 네이버 지도 웹 검색 딥링크(engine naverMapSearchUrl 단일 헬퍼, 새 창, 키 0).
//   불변식 ⑧: 위치 권한·현재 위치 조회 0, 입력값 저장 0(상태로만 들고 있다 — localStorage·sessionStorage·쿼리 0).
//   K6: 서버 /api/vet/search(네이버 지역검색 프록시)가 enabled:true 일 때만 입력 뒤 700ms(또는 Enter)에 결과 목록을 화면에 표시.
//   결과가 있으면 딥링크는 결과 아래로 내려간다. enabled:false·오류·이 모듈 첫 렌더에는 서버 호출 0, 마크업은 현행 그대로(프리렌더·하이드레이션 불변). 서버는 입력을 저장·기록하지 않는다.
//   불변식 ⑤: 의료 판단 문구 0 — 안내는 「병원에 문의」(COPY.vet.visitNote)까지만.
//   기존 병원 목록·지도·필터·제보(vets 데이터, VetMap, VetReportForm)는 화면에서 쓰지 않는다(데이터·모듈은 보존).
//   /vet/{region} 은 그 지역 이름을 입력칸 처음 값으로만 채운다(URL 텍스트, 저장 아님).
import { useEffect, useRef, useState } from 'react';
import { naverMapSearchUrl, type WsPageData } from '@ws/engine';
import { copyAt } from '../ui/copyText';
import { VET_SEARCH_COPY as C } from './searchCopy';
import '../styles/vet.css';

export interface VetPageProps {
  page: WsPageData;
  /** 같은 문서의 프리렌더 main(S15 이후 사용 0 — 호출부 호환용). */
  capturedMain: string | null;
}

/** 지역(앞뒤 공백 정리·연속 공백 1칸) + 검색어 → 네이버 지도 검색 URL. 지역이 비면 검색어만. */
export function vetSearchUrl(region: string, query: string): string {
  const r = region.trim().replace(/\s+/g, ' ');
  return naverMapSearchUrl(r ? `${r} ${query}` : query);
}

/** 지역 입력칸 id — 프리렌더 renderVet 와 같은 고정 값(페이지당 1개, 하이드레이션 전후 마크업 동일). */
export const VET_REGION_INPUT_ID = 'ws-vet-region';

/** K6 지역검색 프록시 결과 한 건(사실 필드만). */
export interface VetSearchResult {
  name: string;
  address: string;
  roadAddress: string;
  tel?: string;
  link?: string;
  mapUrl: string;
}

/** 시험 주입 지점(네트워크 모의). 기본 = 전역 fetch(같은 오리진 상대 경로). 응답은 저장·캐시하지 않는다(no-store). */
export const vetSearchDeps = {
  fetch: (path: string): Promise<Response> => fetch(path, { credentials: 'same-origin', cache: 'no-store' }),
  debounceMs: 700,
};

const SEARCH_Q_RE = /^[가-힣ㄱ-ㅎㅏ-ㅣA-Za-z0-9 ]{2,30}$/;
const safeHref = (u: string | undefined): string | null => (u && /^https?:\/\//i.test(u) ? u : null);

type Found = { hospital: VetSearchResult[]; shop: VetSearchResult[] };

/** enabled:true 일 때만 결과를 돌려준다. 비활성·오류·형식 불일치는 null(= 현행 딥링크만). */
async function fetchOne(kind: 'hospital' | 'shop', q: string): Promise<VetSearchResult[] | null | 'off'> {
  const res = await vetSearchDeps.fetch(`/api/vet/search?q=${encodeURIComponent(q)}&kind=${kind}`);
  if (!res.ok) return null;
  const body = (await res.json()) as { enabled?: unknown; results?: unknown };
  if (body.enabled === false) return 'off';
  if (body.enabled !== true || !Array.isArray(body.results)) return null;
  return (body.results as VetSearchResult[]).filter((r) => r && typeof r.name === 'string' && typeof r.mapUrl === 'string').slice(0, 5);
}

export default function VetPage({ page }: VetPageProps) {
  const { kind, region } = page.route;
  const [text, setText] = useState(region ?? '');
  // 결과는 화면 상태로만(저장 0). 서버가 enabled:false 를 주면 세션 동안 더 부르지 않는다(메모리 ref).
  const [found, setFound] = useState<Found | null>(null);
  const off = useRef(false);
  const shown = useRef(false);
  const linksRef = useRef<HTMLParagraphElement>(null);
  // 입력칸 Enter 가 기다리지 않고 부르는 현재 검색어의 조회(검색어 1개당 1회). 검색 불가·비활성이면 null.
  const search = useRef<(() => Promise<Found | null>) | null>(null);
  const put = (v: Found | null) => {
    if (v === null && !shown.current) return;
    shown.current = v !== null;
    setFound(v);
  };

  useEffect(() => {
    const q = text.trim().replace(/\s+/g, ' ');
    if (off.current || !SEARCH_Q_RE.test(q)) {
      put(null);
      return undefined;
    }
    let alive = true;
    let pending: Promise<Found | null> | null = null;
    const run = () =>
      (pending ??= Promise.all([fetchOne('hospital', q), fetchOne('shop', q)])
        .then(([hospital, shop]) => {
          if (!alive) return null;
          if (hospital === 'off' || shop === 'off') off.current = true;
          const h = Array.isArray(hospital) ? hospital : null;
          const s = Array.isArray(shop) ? shop : null;
          const next = h === null && s === null ? null : { hospital: h ?? [], shop: s ?? [] };
          put(next);
          return next;
        })
        .catch(() => {
          if (alive) put(null);
          return null;
        }));
    const timer = setTimeout(run, vetSearchDeps.debounceMs);
    search.current = () => {
      clearTimeout(timer);
      return run();
    };
    return () => {
      alive = false;
      search.current = null;
      clearTimeout(timer);
    };
  }, [text]);
  const newWindow = copyAt('a11y.newWindow');
  const visitNote = copyAt('vet.visitNote');
  // 화면에 결과가 있으면 지도 검색 링크는 그 아래 보조 버튼이 된다(Kenny 12/30: 결과를 화면 안에서).
  const listed = found !== null && found.hospital.length + found.shop.length > 0;
  // 입력한 뒤에만 status 를 둔다(첫 화면은 프리렌더와 같게). 결과보다 먼저 있어야 읽어 준다.
  const [typed, setTyped] = useState(false);
  const openMap = () => linksRef.current?.querySelector('a')?.click();
  const onEnter = () => {
    const go = search.current;
    if (!go || off.current) {
      openMap();
      return;
    }
    // 화면 안 검색 먼저. 결과를 못 얻었고 검색어가 그대로일 때만 지도 검색을 연다.
    void go().then((v) => {
      if (search.current === go && (!v || v.hospital.length + v.shop.length === 0)) openMap();
    });
  };

  const link = (href: string, label: string, variant: 'fill' | 'outline') => (
    <a className={`ws-btn ws-btn--${variant}`} href={href} target="_blank" rel="noopener noreferrer">
      {label}
      {newWindow ? <span className="ws-visually-hidden">{` ${newWindow}`}</span> : null}
    </a>
  );

  return (
    <main id="main" tabIndex={-1} className="ws-page ws-vet-page" data-ws-route={kind} data-ws-vet-layout="list">
      <h1>{C.title}</h1>
      <p className="ws-vet-note">{C.lead}</p>
      <div className="ws-vet-search">
        <p className="ws-vet-search-field">
          <label htmlFor={VET_REGION_INPUT_ID}>{C.regionLabel}</label>
          <input
            id={VET_REGION_INPUT_ID}
            type="text"
            name="region"
            value={text}
            placeholder={C.regionPlaceholder}
            autoComplete="off"
            maxLength={40}
            onChange={(e) => {
              setText(e.target.value);
              setTyped(true);
            }}
            onKeyDown={(e) => {
              // Enter = 화면 안 검색(꺼져 있으면 첫 번째 지도 검색 링크). 한글 조합 확정용 Enter 는 건너뛴다.
              if (e.key === 'Enter' && !e.nativeEvent.isComposing) onEnter();
            }}
          />
        </p>
        <noscript>
          <p className="ws-vet-hint">{C.noScript}</p>
        </noscript>
        {typed ? (
          <p className="ws-vet-hint" role="status">
            {found && !listed ? C.resultsNone : ''}
          </p>
        ) : null}
        {found && listed ? (
          <div className="ws-vet-results" data-ws-vet-results="">
            {([[C.resultsVetTitle, found.hospital], [C.resultsShopTitle, found.shop]] as const).map(([title, list]) =>
              list.length === 0 ? null : (
                <section key={title}>
                  <h2>{title}</h2>
                  <ul>
                    {list.map((r, i) => (
                      <li key={`${r.name}-${i}`} className="ws-vet-result">
                        <strong>{r.name}</strong>
                        <span className="ws-vet-address"> {r.roadAddress || r.address}</span>
                        {r.tel ? (
                          <span className="ws-vet-phone"> <a href={`tel:${r.tel.replace(/[^0-9+]/g, '')}`}>{r.tel}</a></span>
                        ) : null}
                        {' '}
                        {safeHref(r.mapUrl) ? link(safeHref(r.mapUrl) as string, C.resultMapLink, 'outline') : null}
                        {safeHref(r.link) ? <> {link(safeHref(r.link) as string, C.resultSiteLink, 'outline')}</> : null}
                      </li>
                    ))}
                  </ul>
                </section>
              ),
            )}
            <p className="ws-vet-hint">{C.resultsNote}</p>
          </div>
        ) : null}
        <p className="ws-vet-search-links" ref={linksRef}>
          {link(vetSearchUrl(text, C.vetQuery), C.vetLink, listed ? 'outline' : 'fill')}
          {link(vetSearchUrl(text, C.shopQuery), C.shopLink, 'outline')}
        </p>
        <p className="ws-vet-hint">{C.privacyNote}</p>
        {visitNote ? <p className="ws-vet-hint">{visitNote}</p> : null}
      </div>
    </main>
  );
}
