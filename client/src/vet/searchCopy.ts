// S15 /vet 「주변 병원·소동물 샵 찾기」 문구 — 원본은 @ws/copy(server/src/prerender/copy.ts COPY.vet, S7 QA S15 이관).
//   프리렌더 renderVet 와 같은 원본을 쓴다(한국어 하드코딩 0). 이 모듈은 기존 import 경로 호환용 별칭이다.
//   의료 판단 문구 0(불변식 ⑤): 진료 가능 여부·상태 판단을 말하지 않고, 「병원에 문의」 안내는 COPY.vet.visitNote 를 그대로 쓴다.
import { COPY } from '@ws/copy';

export const VET_SEARCH_COPY = {
  title: COPY.vet.searchTitle,
  lead: COPY.vet.searchLead,
  regionLabel: COPY.vet.regionLabel,
  regionPlaceholder: COPY.vet.regionPlaceholder,
  /** 입력값은 화면 안에서만 쓰고 어디에도 남기지 않는다(불변식 ⑧). */
  privacyNote: COPY.vet.searchPrivacy,
  noScript: COPY.vet.noScript,
  vetLink: COPY.vet.vetLink,
  shopLink: COPY.vet.shopLink,
  /** 네이버 지도 검색어(지역 뒤에 붙는다). */
  vetQuery: COPY.vet.vetQuery,
  shopQuery: COPY.vet.shopQuery,
  resultsVetTitle: COPY.vet.resultsVetTitle,
  resultsShopTitle: COPY.vet.resultsShopTitle,
  resultsNote: COPY.vet.resultsNote,
  resultsNone: COPY.vet.resultsNone,
  resultMapLink: COPY.vet.resultMapLink,
  resultSiteLink: COPY.vet.resultSiteLink,
} as const;
