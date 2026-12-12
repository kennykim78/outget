// S8 홈 B 준비물 찾기(05 spec §3.2, D-S14) — 컨텍스트 헤더 안 폼. 섹션·카드가 아니다. 채운 버튼 아님(화면당 채움 1 = 「지금 필요한 것」 CTA).
//   JS 없이도 GET /search?q= 로 이동(프리렌더 type.ts homeSearch 와 같은 마크업). 입력값은 저장하지 않는다(상태도 두지 않는다 — 비제어 입력).
import { COPY } from '@ws/copy';

/** 프리렌더 HOME_SEARCH_INPUT_ID 와 같은 고정 값(홈 B 페이지당 1개). */
export const HOME_SEARCH_INPUT_ID = 'ws-home-search-q';

export default function HomeSearch() {
  return (
    <form className="ws-home-search" role="search" action="/search" method="get">
      <label className="ws-visually-hidden" htmlFor={HOME_SEARCH_INPUT_ID}>
        {COPY.search.label}
      </label>
      <input
        id={HOME_SEARCH_INPUT_ID}
        className="ws-home-search-input"
        type="search"
        name="q"
        placeholder={COPY.search.placeholder}
        maxLength={40}
        autoComplete="off"
      />
      <button type="submit" className="ws-btn ws-btn--outline">
        {COPY.search.submit}
      </button>
    </form>
  );
}
