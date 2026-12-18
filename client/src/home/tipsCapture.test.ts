// S14 「참고 글」 — 프리렌더 목록을 다시 읽을 때 형식·URL·위험 태그가 어긋난 줄은 버린다(fail-closed).
import { describe, expect, it } from 'vitest';
import { TIP_LIST_MAX } from '@ws/engine';
import { tipsFromCaptured } from './tipsCapture';

// 원문 링크는 허용 글 사이트(TIP_ARTICLE_HOSTS)만 통과한다.
const A = 'https://brunch.co.kr/@writer/1';
const B = 'https://namu.wiki/w/hamster';

interface Li {
  id?: string;
  item?: string;
  title?: string;
  materials?: string;
  steps?: string;
  hazards?: string[];
  refs?: Array<[string, string]>;
}

const li = ({ id = 'tip-1', item = 'cage', title = '리빙박스 케이지', materials = '2', steps = '3', hazards = [], refs = [[A, '블로그']] }: Li = {}): string =>
  `<li data-ws-tip="${id}" data-ws-item="${item}" data-ws-tip-materials="${materials}" data-ws-tip-steps="${steps}"><p class="ws-tiplist-title">${title}</p>` +
  hazards.map((z) => `<span data-ws-hazard="${z}">주의</span>`).join('') +
  `<ul class="ws-tiplist-refs">${refs.map(([url, site]) => `<li><a class="ws-tip-source" href="${url}">원문</a> · <span class="ws-tiplist-site">${site}</span></li>`).join('')}</ul></li>`;

const page = (...rows: string[]): string => `<main><section data-ws-section="tips"><ul>${rows.join('')}</ul></section></main>`;

describe('tipsFromCaptured', () => {
  it('보관분이 없거나 목록이 없으면 빈 배열', () => {
    expect(tipsFromCaptured(null)).toEqual([]);
    expect(tipsFromCaptured('')).toEqual([]);
    expect(tipsFromCaptured(`<main><ul>${li()}</ul></main>`)).toEqual([]);
  });

  it('형식이 맞는 줄은 값 그대로 읽는다', () => {
    expect(tipsFromCaptured(page(li()))).toEqual([
      { id: 'tip-1', supplyItemId: 'cage', substitute: '리빙박스 케이지', hazards: [], materials: 2, steps: 3, refs: [{ url: A, siteName: '블로그' }] },
    ]);
  });

  it('id·제목·개수가 어긋난 줄은 버린다', () => {
    const bad = [li({ id: 'Tip 1' }), li({ item: '' }), li({ title: ' ' }), li({ materials: '-1' }), li({ steps: 'x' })];
    for (const row of bad) expect(tipsFromCaptured(page(row)), row).toEqual([]);
  });

  it('https 가 아닌 원문이나 사이트명 없는 원문은 세지 않고, 남는 원문이 없으면 줄을 버린다', () => {
    expect(tipsFromCaptured(page(li({ refs: [['javascript:alert(1)', '블로그']] })))).toEqual([]);
    expect(tipsFromCaptured(page(li({ refs: [['https://blog.example.com/1', '블로그']] })))).toEqual([]);
    expect(tipsFromCaptured(page(li({ refs: [[A, ' ']] })))).toEqual([]);
    expect(tipsFromCaptured(page(li({ refs: [['http://brunch.co.kr/@writer/1', '가'], [B, '나']] })))[0]?.refs).toEqual([{ url: B, siteName: '나' }]);
  });

  it('위험 태그: 모르는 태그는 줄째 버리고, 있으면 서로 다른 도메인 2곳이 필요하다', () => {
    expect(tipsFromCaptured(page(li({ hazards: ['UNKNOWN'] })))).toEqual([]);
    expect(tipsFromCaptured(page(li({ hazards: ['ESCAPE'] })))).toEqual([]);
    expect(tipsFromCaptured(page(li({ hazards: ['ESCAPE'], refs: [[A, '가'], [B, '나']] })))[0]?.hazards).toEqual(['ESCAPE']);
  });

  it(`최대 ${TIP_LIST_MAX} 줄`, () => {
    const rows = Array.from({ length: TIP_LIST_MAX + 2 }, (_, i) => li({ id: `tip-${i}` }));
    expect(tipsFromCaptured(page(...rows))).toHaveLength(TIP_LIST_MAX);
  });
});
