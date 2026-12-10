// S15 /vet 「주변 병원·소동물 샵 찾기」 문구(클라이언트 한정).
//   공통 문구 원본(@ws/copy = server/src/prerender/copy.ts)은 이번 범위 밖(서버 동시 편집 중)이라 여기 둔다 —
//   후속에서 COPY.vet 로 옮기고 프리렌더 renderVet 도 같은 마크업으로 맞출 것.
//   의료 판단 문구 0(불변식 ⑤): 진료 가능 여부·상태 판단을 말하지 않고, 「병원에 문의」 안내는 COPY.vet.visitNote 를 그대로 쓴다.
export const VET_SEARCH_COPY = {
  title: '주변 병원·소동물 샵 찾기',
  lead: '사는 곳의 시·군·구를 적으면 네이버 지도에서 바로 찾아볼 수 있어요.',
  regionLabel: '시·군·구',
  regionPlaceholder: '예: 서울 마포구',
  /** 입력값은 화면 안에서만 쓰고 어디에도 남기지 않는다(불변식 ⑧). */
  privacyNote: '적은 지역은 저장하지 않아요. 현재 위치도 쓰지 않아요.',
  vetLink: '특수동물 병원 찾기',
  shopLink: '소동물 용품점 찾기',
  /** 네이버 지도 검색어(지역 뒤에 붙는다). */
  vetQuery: '특수동물병원',
  shopQuery: '소동물 용품점',
} as const;
