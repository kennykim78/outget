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

/** 묶음 제목에서 동물 이름만("골든햄스터 준비물" → "골든햄스터"). */
const SUFFIX = norm(formatCopy(COPY.search.animalItems, { animal: '' }));
const animalOf = (sec: HTMLElement): string => norm(sec.querySelector('h2')?.textContent ?? '').replace(SUFFIX, '');

/** 묶음 이름에는 「앵무새」가 없고 썬코뉴어는 「앵무」도 없다. 「앵무장」(앵무새장)은 건드리지 않는다. */
const parrot = (w: string): string => w.replace(/앵무새(?!장)/g, '앵무');
const isAnimal = (name: string, w: string): boolean => name.includes(w) || (w === '앵무' && name.includes('코뉴어'));

/** 준비물 이름과 다르게 흔히 쓰는 말. 낱말 전체가 같을 때만 바꾼다(「밥」이 「톱밥」에 걸리지 않게). */
const ALIASES: ReadonlyMap<string, readonly string[]> = new Map(
  Object.entries({
    챗바퀴: ['쳇바퀴'],
    휠: ['쳇바퀴'],
    톱밥: ['베딩'],
    바닥재: ['베딩'],
    깔개: ['베딩'],
    물통: ['급수기'],
    물병: ['급수기'],
    먹이: ['사료', '새모이'],
    밥: ['사료', '새모이'],
    밥그릇: ['사료그릇'],
    사료통: ['사료그릇'],
    이동가방: ['이동장'],
  }),
);

/** 붙여 쓴 말("햄스터케이지")은 앞쪽의 가장 긴 동물 이름 조각(2자 이상)에서 끊는다. */
function unglue(w: string, names: readonly string[]): string[] {
  for (let i = w.length; i > 1; i -= 1) {
    if (names.some((n) => n.includes(w.slice(0, i)))) return [w.slice(0, i), w.slice(i)];
  }
  return [w];
}

/** 동물 이름 조각(2자 이상)과 준비물 말로 나눔. 동물 조각이 없으면 null. */
function splitAnimal(q: string, names: readonly string[]): { animals: string[]; rest: string } | null {
  const words = q.split(/\s+/).map((w) => parrot(norm(w))).flatMap((w) => unglue(w, names)).filter((w) => w !== '' && w !== SUFFIX);
  const animals = words.filter((w) => w.length > 1 && names.some((n) => isAnimal(n, w)));
  return animals.length ? { animals, rest: words.filter((w) => !animals.includes(w)).join('') } : null;
}

/** 거르기 적용. 반환 = 보이는 준비물 수. 준비물 이름에 없으면 동물 이름 조각으로 묶음을 고른다. */
export function applySearch(main: HTMLElement, q: string, scopeTypeId: string | null): number {
  const sections = [...main.querySelectorAll<HTMLElement>('section.ws-search-type[data-ws-type]')];
  const scoped = scopeTypeId !== null ? sections.find((s) => s.getAttribute('data-ws-type') === scopeTypeId) : undefined;
  const key = norm(q);
  const filter = (secs: readonly HTMLElement[], word: string): number => {
    let shown = 0;
    for (const sec of sections) {
      const inScope = secs.includes(sec);
      let n = 0;
      const terms = ALIASES.get(word) ?? [word];
      for (const li of sec.querySelectorAll<HTMLElement>('li[data-ws-set-item]')) {
        const hit = inScope && (word === '' || terms.some((t) => norm(li.textContent ?? '').includes(t)));
        setHidden(li, !hit);
        if (hit) n += 1;
      }
      setHidden(sec, n === 0);
      shown += n;
    }
    return shown;
  };
  let shown = filter(scoped ? [scoped] : sections, key);
  const split = shown === 0 ? splitAnimal(q, sections.map(animalOf)) : null;
  if (split) {
    const named = sections.filter((sec) => split.animals.every((w) => isAnimal(animalOf(sec), w)));
    // 적은 동물이 우선, 선택한 동물이 그 안에 있으면 그 묶음만.
    shown = filter(scoped && named.includes(scoped) ? [scoped] : named, split.rest);
  }
  const none = main.querySelector('[data-ws-search-none]');
  if (shown === 0 && key !== '') {
    const box = document.createElement('div');
    box.className = 'ws-search-none';
    box.setAttribute('role', 'status');
    box.setAttribute('data-ws-search-none', '');
    const p = document.createElement('p');
    p.textContent = formatCopy(COPY.search.none, { q });
    const covered = document.createElement('p');
    covered.textContent = COPY.search.covered;
    const more = document.createElement('p');
    const a = document.createElement('a');
    a.href = '/supplies';
    a.textContent = `${COPY.supplies.title} ›`;
    more.append(a);
    box.append(p, covered, more);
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
