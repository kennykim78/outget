// S14 「참고 글」 목록 고르기(pickTipList) — 노출을 넓히지 않고 좁히기만: 순서 유지 · 품목 필터 · 서로 다른 도메인 ≥ 2 · 최대 3.
import { describe, expect, it } from 'vitest';
import { TIP_LIST_MAX, TIP_LIST_MIN_DOMAINS, pickTipList } from '../engine/index.js';

const ref = (url: string) => ({ url, siteName: 'x', title: 'x' });
const two = [ref('https://brunch.co.kr/@a/1'), ref('https://namu.wiki/w/a')];
const tip = (id: string, supplyItemId: string, references: unknown[]) => ({ id, supplyItemId, references });

describe('pickTipList', () => {
  it('상수: 최대 3 줄, 위험 태그 없는 행은 도메인 1곳(K5 예외 1-2)', () => {
    expect(TIP_LIST_MAX).toBe(3);
    expect(TIP_LIST_MIN_DOMAINS).toBe(1);
  });

  it('도메인 1곳 팁은 위험 태그 없을 때만 포함, 위험 태그 + 1곳은 뺀다(2곳은 유지)', () => {
    const xs = [
      { ...tip('a', 'cage', [ref('https://brunch.co.kr/@a/1')]), hazards: [] },
      { ...tip('h1', 'cage', [ref('https://brunch.co.kr/@a/1')]), hazards: ['ESCAPE'] },
      { ...tip('b', 'cage', [ref('https://brunch.co.kr/@a/1'), ref('https://brunch.co.kr/@b/2')]), hazards: ['ESCAPE'] },
      { ...tip('c', 'cage', two), hazards: ['ESCAPE'] },
    ];
    expect(pickTipList(xs).map((x) => x.id)).toEqual(['a', 'c']);
  });

  it('허용 목록 밖 URL 은 도메인으로 세지 않는다', () => {
    const xs = [tip('a', 'cage', [ref('https://www.coupang.com/a')])];
    expect(pickTipList(xs)).toEqual([]);
  });

  it('입력 순서 유지 · 최대 3 · 품목 필터', () => {
    const xs = ['a', 'b', 'c', 'd'].map((id, i) => tip(id, i % 2 === 0 ? 'cage' : 'hide', two));
    expect(pickTipList(xs).map((x) => x.id)).toEqual(['a', 'b', 'c']);
    expect(pickTipList(xs, ['hide']).map((x) => x.id)).toEqual(['b', 'd']);
    expect(pickTipList(xs, [])).toEqual([]);
  });
});
