// /vet · /vet/{region} — S15 「주변 병원·소동물 샵 찾기」(01_architect_plan S15).
//   시·군·구 텍스트 입력 → 네이버 지도 웹 검색 딥링크(engine naverMapSearchUrl 단일 헬퍼, 새 창, 키 0).
//   불변식 ⑧: 위치 권한·현재 위치 조회 0, 입력값 저장 0(상태로만 들고 있다 — localStorage·쿼리·서버 전송 0).
//   불변식 ⑤: 의료 판단 문구 0 — 안내는 「병원에 문의」(COPY.vet.visitNote)까지만.
//   기존 병원 목록·지도·필터·제보(vets 데이터, VetMap, VetReportForm)는 화면에서 쓰지 않는다(데이터·모듈은 보존).
//   /vet/{region} 은 그 지역 이름을 입력칸 처음 값으로만 채운다(URL 텍스트, 저장 아님).
import { useState } from 'react';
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

export default function VetPage({ page }: VetPageProps) {
  const { kind, region } = page.route;
  const [text, setText] = useState(region ?? '');
  const newWindow = copyAt('a11y.newWindow');
  const visitNote = copyAt('vet.visitNote');

  const link = (href: string, label: string, variant: 'fill' | 'outline') => (
    <a className={`ws-btn ws-btn--${variant}`} href={href} target="_blank" rel="noopener noreferrer">
      {label}
      {newWindow ? <span className="ws-visually-hidden">{` ${newWindow}`}</span> : null}
    </a>
  );

  return (
    <main id="main" className="ws-page ws-vet-page" data-ws-route={kind} data-ws-vet-layout="list">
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
            onChange={(e) => setText(e.target.value)}
          />
        </p>
        <p className="ws-vet-search-links">
          {link(vetSearchUrl(text, C.vetQuery), C.vetLink, 'fill')}
          {link(vetSearchUrl(text, C.shopQuery), C.shopLink, 'outline')}
        </p>
        <p className="ws-vet-hint">{C.privacyNote}</p>
        {visitNote ? <p className="ws-vet-hint">{visitNote}</p> : null}
      </div>
    </main>
  );
}
