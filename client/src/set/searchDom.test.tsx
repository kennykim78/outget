// S10 — /search 클라 거르기 + 공용 리스트(ITEM_LIST) 하이드레이션 동일. 서버 buildSite(실시드) 산출로 검사(prerenderParity 와 같은 import 예외).
import { act } from '@testing-library/react';
import type { Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { COPY, formatCopy } from '@ws/copy';
import { boot } from '../app/boot';
import { createStorage } from '../lib/storage';
import { applySearch, enhanceSearch, searchQuery } from './searchDom';

interface PageLite {
  route: { path: string; kind: string };
  html: string;
}
type BuildSite = (seed: unknown, opts: Record<string, unknown>) => { pages: PageLite[] };

const SERVER_MODULES = import.meta.glob(['../../../server/src/prerender/site.ts', '../../../server/src/__tests__/fixtures/prerender-seed.ts']);
async function serverModule<T>(rel: string): Promise<T> {
  const load = SERVER_MODULES[`../../../server/src/${rel}`];
  if (!load) throw new Error(`server module not globbed: ${rel}`);
  return (await load()) as T;
}
const TEMPLATE = '<!doctype html><html><head><!--ws:head--></head><body><div id="root"><!--ws:body--></div></body></html>';
const OPTS = { template: TEMPLATE, origin: 'http://localhost:3001', seedDigest: 'a'.repeat(64), asOf: '2026-12-10' };

let pages: PageLite[] = [];
beforeAll(async () => {
  const siteMod = await serverModule<{ buildSite: BuildSite }>('prerender/site.ts');
  const fx = await serverModule<{ realSeed: () => unknown }>('__tests__/fixtures/prerender-seed.ts');
  pages = siteMod.buildSite(fx.realSeed(), OPTS).pages;
}, 60_000);

let root: Root | null = null;
beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  vi.stubGlobal('matchMedia', (q: string) => ({ matches: false, media: q, onchange: null, addListener: () => undefined, removeListener: () => undefined, addEventListener: () => undefined, removeEventListener: () => undefined, dispatchEvent: () => false }));
});
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.innerHTML = '';
  vi.unstubAllGlobals();
});

function load(p: PageLite, search = ''): HTMLElement {
  const doc = new DOMParser().parseFromString(p.html, 'text/html');
  document.body.innerHTML = doc.body.innerHTML;
  window.history.replaceState(null, '', `${p.route.path}${search}`);
  return document.querySelector('main')!;
}
const searchPage = (): PageLite => pages.find((p) => p.route.kind === 'SEARCH')!;
const visible = (main: HTMLElement): string[] =>
  [...main.querySelectorAll<HTMLElement>('section.ws-search-type')]
    .filter((s) => !s.hidden)
    .flatMap((s) => [...s.querySelectorAll<HTMLElement>('li[data-ws-set-item]')].filter((li) => !li.hidden).map((li) => `${s.getAttribute('data-ws-type')}/${li.getAttribute('data-ws-set-item')}`));
const store = () => createStorage(() => localStorage);

describe('S10 프리렌더 ↔ 하이드레이션 — /search(q 없음)·공용 리스트 main 바이트 동일', () => {
  it('/search', () => {
    const p = searchPage();
    const before = load(p).outerHTML;
    act(() => {
      root = boot(document, { pathname: p.route.path });
    });
    expect(document.querySelectorAll('main')).toHaveLength(1);
    expect(document.querySelector('main')!.outerHTML).toBe(before);
  });
  it('ITEM_LIST 표본(운영자 상품 있는 것 + 없는 것)', () => {
    const lists = pages.filter((p) => p.route.kind === 'ITEM_LIST');
    const withRows = lists.find((p) => p.html.includes('ws-set-row--picked'));
    const empty = lists.find((p) => p.html.includes('ws-list-empty'));
    expect(withRows && empty).toBeTruthy();
    for (const p of [withRows!, empty!]) {
      const before = load(p).outerHTML;
      act(() => {
        root = boot(document, { pathname: p.route.path });
      });
      expect(document.querySelector('main')!.outerHTML, p.route.path).toBe(before);
      act(() => root?.unmount());
      root = null;
    }
  });
  it('ITEM_LIST 는 가격 표시 0·알리 0(불변식·K4 전)', () => {
    for (const p of pages.filter((x) => x.route.kind === 'ITEM_LIST')) {
      const main = /<main[\s\S]*<\/main>/.exec(p.html)?.[0] ?? '';
      expect(main, p.route.path).not.toMatch(/\d+,\d{3}원|data-ws-price=|aliexpress/i);
    }
  });
});

describe('S10 /search 거르기', () => {
  it('searchQuery: 주소 q 만, 앞뒤 공백 제거·40자 자름', () => {
    expect(searchQuery('?q=%20쳇바퀴%20')).toBe('쳇바퀴');
    expect(searchQuery('')).toBe('');
    expect(searchQuery(`?q=${'가'.repeat(50)}`)).toHaveLength(40);
  });
  it('q 로 이름 포함(공백 무시) 일치만, 입력칸 채움, 저장 0', () => {
    const main = load(searchPage(), '?q=쳇 바퀴');
    const all = visible(main);
    enhanceSearch(main, { storage: store(), search: '?q=쳇 바퀴' });
    const shown = visible(main);
    expect(shown.length).toBeGreaterThan(0);
    expect(shown.length).toBeLessThan(all.length);
    for (const li of main.querySelectorAll<HTMLElement>('li[data-ws-set-item]')) if (!li.hidden) expect(li.textContent!.replace(/\s/g, '')).toContain('쳇바퀴');
    expect(main.querySelector<HTMLInputElement>('input[name="q"]')!.value).toBe('쳇 바퀴');
    expect(main.querySelector('[data-ws-search-none]')).toBeNull();
    expect(Object.keys(localStorage).filter((k) => k.includes('search'))).toEqual([]);
  });
  it('선택 동물이 있으면 그 동물 범위만', () => {
    const main = load(searchPage());
    const types = [...main.querySelectorAll('section.ws-search-type')].map((s) => s.getAttribute('data-ws-type')!);
    expect(types.length).toBeGreaterThan(1);
    localStorage.setItem('ws.animalType', types[0]!);
    enhanceSearch(main, { storage: store(), search: '' });
    expect(new Set(visible(main).map((x) => x.split('/')[0]))).toEqual(new Set([types[0]]));
  });
  it('일치 0 → 「{q}」 안내 + 용품 찾기 링크, 입력 바꾸면 사라짐', () => {
    const main = load(searchPage());
    enhanceSearch(main, { storage: store(), search: '?q=없는준비물zz' });
    const none = main.querySelector('[data-ws-search-none]')!;
    expect(none.textContent).toContain(formatCopy(COPY.search.none, { q: '없는준비물zz' }));
    expect(none.querySelector('a')!.getAttribute('href')).toBe('/supplies');
    expect(none.textContent).toContain(COPY.search.covered);
    expect(visible(main)).toEqual([]);
    const input = main.querySelector<HTMLInputElement>('input[name="q"]')!;
    input.value = '';
    input.dispatchEvent(new Event('input'));
    expect(main.querySelector('[data-ws-search-none]')).toBeNull();
    expect(visible(main).length).toBeGreaterThan(0);
  });
  it('q 텍스트는 마크업으로 해석되지 않는다', () => {
    const main = load(searchPage());
    applySearch(main, '<img src=x>', null);
    expect(main.querySelector('[data-ws-search-none] img')).toBeNull();
  });
});

describe('S10 animal words in the query', () => {
  const heading = (main: HTMLElement): string[] => [...main.querySelectorAll<HTMLElement>('section.ws-search-type')].filter((s) => !s.hidden).map((s) => s.querySelector('h2')!.textContent!);
  const h = (animal: string): string => formatCopy(COPY.search.animalItems, { animal });
  const scopeOf = (main: HTMLElement, animal: string): string =>
    [...main.querySelectorAll<HTMLElement>('section.ws-search-type')].find((s) => s.querySelector('h2')!.textContent === h(animal))!.getAttribute('data-ws-type')!;

  it('an animal name alone lists the sections that carry it', () => {
    const main = load(searchPage());
    expect(applySearch(main, '햄스터', null)).toBeGreaterThan(0);
    expect(heading(main)).toEqual(['골든햄스터', '드워프햄스터', '로보로브스키햄스터'].map(h));
    expect(main.querySelector('[data-ws-search-none]')).toBeNull();
  });

  it('animal word + item word narrows both, and every animal word must match', () => {
    const main = load(searchPage());
    expect(applySearch(main, '햄스터 케이지', null)).toBe(3);
    expect(applySearch(main, '골든 햄스터 케이지', null)).toBe(1);
    expect(heading(main)).toEqual([h('골든햄스터')]);
    expect(applySearch(main, '햄스터 준비물', null)).toBeGreaterThan(3);
  });

  it('a typed animal wins over the selected one, a matching selection stays in scope', () => {
    const main = load(searchPage());
    const golden = scopeOf(main, '골든햄스터');
    applySearch(main, '햄스터', golden);
    expect(heading(main)).toEqual([h('골든햄스터')]);
    applySearch(main, '앵무', golden);
    expect(heading(main).length).toBeGreaterThan(0);
    expect(heading(main).join()).toContain('앵무');
  });

  it('item matches keep priority and unknown words still give the empty state', () => {
    const main = load(searchPage());
    applySearch(main, '새장', null);
    expect(visible(main).length).toBeGreaterThan(0);
    for (const q of ['햄스터 냉장고', '냉장고', '새 냉장고']) {
      expect(applySearch(main, q, null), q).toBe(0);
      expect(main.querySelector('[data-ws-search-none]'), q).not.toBeNull();
    }
  });
});

describe('S10 animal and item without a space', () => {
  it('splits a leading animal name from the item word', () => {
    const main = load(searchPage());
    expect(applySearch(main, '햄스터케이지', null)).toBe(3);
    expect(applySearch(main, '골든햄스터케이지', null)).toBe(1);
    for (const q of ['햄스터냉장고', '냉장고케이지']) expect(applySearch(main, q, null), q).toBe(0);
  });
});

describe('S10 「앵무새」', () => {
  const BIRDS = ['사랑앵무', '왕관앵무', '벚꽃모란앵무', '썬코뉴어'].map((animal) => formatCopy(COPY.search.animalItems, { animal }));
  const shownHeadings = (main: HTMLElement): string[] => [...main.querySelectorAll<HTMLElement>('section.ws-search-type')].filter((s) => !s.hidden).map((s) => s.querySelector('h2')!.textContent!);

  it('lists every parrot with all its items, sun conure included', () => {
    const main = load(searchPage());
    const all = [...main.querySelectorAll('section.ws-search-type')].filter((s) => BIRDS.includes(s.querySelector('h2')!.textContent!)).reduce((n, s) => n + s.querySelectorAll('li[data-ws-set-item]').length, 0);
    for (const q of ['앵무새', '앵무']) {
      expect(applySearch(main, q, null), q).toBe(all);
      expect([...shownHeadings(main)].sort(), q).toEqual([...BIRDS].sort());
    }
  });

  it('narrows by the item word, with or without spaces', () => {
    const main = load(searchPage());
    for (const q of ['앵무새 새장', '앵무새새장', '앵무새장']) {
      expect(applySearch(main, q, null), q).toBe(8);
      expect(shownHeadings(main).length, q).toBe(4);
    }
  });
});

describe('S10 other words for an item', () => {
  const rows = (q: string): string[] => {
    const main = load(searchPage());
    applySearch(main, q, null);
    return visible(main);
  };

  it.each([
    ['챗바퀴', '쳇바퀴'],
    ['휠', '쳇바퀴'],
    ['톱밥', '베딩'],
    ['바닥재', '베딩'],
    ['깔개', '베딩'],
    ['물통', '급수기'],
    ['물병', '급수기'],
    ['밥그릇', '사료 그릇'],
    ['사료통', '사료 그릇'],
    ['이동가방', '이동장'],
    ['햄스터 톱밥', '햄스터 베딩'],
    ['햄스터물통', '햄스터 급수기'],
  ])('%s lists the same rows as %s', (word, item) => {
    expect(rows(word).length).toBeGreaterThan(0);
    expect(rows(word)).toEqual(rows(item));
  });

  it('먹이 and 밥 list both 사료 and 새 모이', () => {
    for (const q of ['먹이', '밥']) {
      expect([...rows(q)].sort(), q).toEqual([...new Set([...rows('사료'), ...rows('새 모이')])].sort());
    }
    expect(rows('앵무새 먹이')).toEqual(expect.arrayContaining(rows('앵무새 새 모이')));
  });
});
