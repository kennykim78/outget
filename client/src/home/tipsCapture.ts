// S14 「참고 글」 목록 데이터 — 팁(budgetTips REFERENCE)은 ws-data 에 싣지 않는다(302 r2 · ws-data 키 고정).
//   그래서 홈 B 는 같은 문서의 프리렌더 목록(section[data-ws-section=tips], captureStatic 보관분)에서 값만 읽어 React 로 다시 그린다
//   — vet/regionChips.ts 와 같은 방식(같은 문서·빌드 산출물만, 불변식 ①). 서버 마크업: server/src/prerender/pages/type.ts tipListSection.
//   읽은 값은 다시 거른다(fail-closed): 원문 URL = 엔진 tipReferenceUrlProblem 통과분만, 서로 다른 도메인 ≥ TIP_LIST_MIN_DOMAINS,
//   위험 태그 = 엔진 TIP_HAZARDS 만(문구는 COPY 고정), 최대 TIP_LIST_MAX 줄. 새 노출을 만들지 않는다(서버가 그린 것 ⊇ 이 결과).
import { TIP_HAZARDS, TIP_LIST_MAX, TIP_LIST_MIN_DOMAINS, isTipHazard, tipDistinctDomainCount, tipReferenceUrlProblem, type TipHazard } from '@ws/engine';

export interface CapturedTipRef {
  url: string;
  siteName: string;
}

export interface CapturedTip {
  id: string;
  supplyItemId: string;
  substitute: string;
  hazards: TipHazard[];
  materials: number;
  steps: number;
  refs: CapturedTipRef[];
}

const ID_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

function count(v: string | null): number | null {
  if (v === null || !/^\d{1,3}$/.test(v)) return null;
  return Number(v);
}

/** 보관한 프리렌더 main HTML 에서 참고 글 목록을 읽는다. 없거나 형식이 다르면 []. */
export function tipsFromCaptured(html: string | null): CapturedTip[] {
  if (!html || typeof DOMParser === 'undefined') return [];
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const out: CapturedTip[] = [];
  for (const li of Array.from(doc.querySelectorAll('section[data-ws-section="tips"] li[data-ws-tip]'))) {
    if (out.length >= TIP_LIST_MAX) break;
    const id = li.getAttribute('data-ws-tip') ?? '';
    const supplyItemId = li.getAttribute('data-ws-item') ?? '';
    const substitute = (li.querySelector(':scope > .ws-tiplist-title')?.textContent ?? '').trim();
    const materials = count(li.getAttribute('data-ws-tip-materials'));
    const steps = count(li.getAttribute('data-ws-tip-steps'));
    if (!ID_RE.test(id) || !ID_RE.test(supplyItemId) || substitute === '' || materials === null || steps === null) continue;
    const tags = Array.from(li.querySelectorAll('[data-ws-hazard]')).map((x) => x.getAttribute('data-ws-hazard'));
    if (!tags.every((z): z is TipHazard => isTipHazard(z))) continue; // 모르는 태그가 섞이면 줄 전체를 버린다(라벨·문구를 빼먹지 않게)
    const hazards = TIP_HAZARDS.filter((z) => tags.includes(z));
    const refs: CapturedTipRef[] = [];
    for (const row of Array.from(li.querySelectorAll(':scope > ul.ws-tiplist-refs > li'))) {
      const url = row.querySelector('a.ws-tip-source')?.getAttribute('href') ?? '';
      const siteName = (row.querySelector('.ws-tiplist-site')?.textContent ?? '').trim();
      if (tipReferenceUrlProblem(url) === null && siteName !== '') refs.push({ url, siteName });
    }
    if (tipDistinctDomainCount(refs) < TIP_LIST_MIN_DOMAINS) continue;
    out.push({ id, supplyItemId, substitute, hazards, materials, steps, refs });
  }
  return out;
}
