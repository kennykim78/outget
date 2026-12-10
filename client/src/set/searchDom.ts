// S10 — /search 클라 거르기(05 §4.4). 정적 본문(타입별 준비물 → 공용 리스트 링크)을 q 로 거른다.
//   범위 = 선택한 동물(ws.animalType, 그 타입 묶음이 있을 때) · 없으면 전체. 일치 = 준비물 이름 포함(공백·대소문자 무시).
//   q 는 주소(GET)에서만 읽고 저장하지 않는다(불변식 ⑧ — 자유 질의 저장 0). 외부 요청 0.
//   q 가 비고 선택 동물도 없으면 DOM 변화 0(프리렌더 = 하이드레이션 후).
import { COPY, formatCopy } from '@ws/copy';
import { ANIMAL_TYPE_KEY } from '../animal/selection';
import { isWsId, wsStorage, type WsStorage } from '../lib/storage';

export const SEARCH_Q_MAX = 40;
const norm = (s: string): string => s.replace(/\s+/g, '').toLowerCase();

export function searchQuery(search: string): string {
  return (new URLSearchParams(search).get('q') ?? '').trim().slice(0, SEARCH_Q_MAX);
}

function selectedType(storage: WsStorage): string | null {
  try {
    const v = storage.get(ANIMAL_TYPE_KEY);
    return isWsId(v) ? v : null;
  } catch {
    return null;
  }
}

function setHidden(el: HTMLElement, on: boolean): void {
  if (el.hidden !== on) el.hidden = on;
}

/** 거르기 적용. 반환 = 보이는 준비물 수. */
export function applySearch(main: HTMLElement, q: string, scopeTypeId: string | null): number {
  const sections = [...main.querySelectorAll<HTMLElement>('section.ws-search-type[data-ws-type]')];
  const scoped = scopeTypeId !== null && sections.some((s) => s.getAttribute('data-ws-type') === scopeTypeId) ? scopeTypeId : null;
  const key = norm(q);
  let shown = 0;
  for (const sec of sections) {
    const inScope = scoped === null || sec.getAttribute('data-ws-type') === scoped;
    let n = 0;
    for (const li of sec.querySelectorAll<HTMLElement>('li[data-ws-set-item]')) {
      const hit = inScope && (key === '' || norm(li.textContent ?? '').includes(key));
      setHidden(li, !hit);
      if (hit) n += 1;
    }
    setHidden(sec, n === 0);
    shown += n;
  }
  const none = main.querySelector('[data-ws-search-none]');
  if (shown === 0 && key !== '') {
    const box = document.createElement('div');
    box.className = 'ws-search-none';
    box.setAttribute('role', 'status');
    box.setAttribute('data-ws-search-none', '');
    const p = document.createElement('p');
    p.textContent = formatCopy(COPY.search.none, { q });
    const more = document.createElement('p');
    const a = document.createElement('a');
    a.href = '/supplies';
    a.textContent = `${COPY.supplies.title} ›`;
    more.append(a);
    box.append(p, more);
    if (none) none.replaceWith(box);
    else main.querySelector('form.ws-search-form')?.after(box);
  } else none?.remove();
  return shown;
}

export interface SearchEnhanceOptions {
  storage?: WsStorage;
  search?: string;
}

/** /search 진입: 주소 q 로 입력칸 채우고 거른 뒤, 입력할 때마다 다시 거른다(제출은 기존 GET). 반환 = 해제. */
export function enhanceSearch(main: HTMLElement, o: SearchEnhanceOptions = {}): () => void {
  const scope = selectedType(o.storage ?? wsStorage);
  const q = searchQuery(o.search ?? window.location.search);
  const input = main.querySelector<HTMLInputElement>('form.ws-search-form input[name="q"]');
  if (input && q !== '') input.value = q;
  applySearch(main, q, scope);
  const onInput = (): void => {
    applySearch(main, (input?.value ?? '').trim().slice(0, SEARCH_Q_MAX), scope);
  };
  input?.addEventListener('input', onInput);
  return () => input?.removeEventListener('input', onInput);
}
