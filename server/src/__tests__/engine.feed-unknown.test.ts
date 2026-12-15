// 「미확인」 추천(불변식 3 개정 12/15) — selectFeedUnknown: 값을 다 못 읽은 행은 넣고, 읽은 값이 하나라도 기준에 걸리면 뺀다. 손으로 만든 행만.
import { describe, expect, it } from 'vitest';
import { buildSearchKeyword, createCatalog, resolveRequirement, selectFeedRows, selectFeedUnknown, type AnimalTypeRec } from '../engine/index.js';
import type { FeedRowIn } from '../engine/feed-types.js';
import { lintText } from '../seed/lint.js';
import { realSeed } from './fixtures/prerender-seed.js';

const seed = realSeed();
const cat = createCatalog(seed);
const AS_OF = '2026-11-25';
const GEN = '2026-11-23T09:12:00+09:00';
const opts = { asOf: AS_OF, buildAtMs: Date.UTC(2026, 10, 23, 1, 12, 0), generatedAt: GEN, isTitleBanned: (t: string) => lintText(t).length > 0 };
let seq = 0;
function row(animalTypeId: string, supplyItemId: string, title: string): FeedRowIn {
  seq += 1;
  const at = seed.animalTypes.find((a) => a.id === animalTypeId) as AnimalTypeRec;
  const r = resolveRequirement(cat, animalTypeId, supplyItemId);
  if (!r) throw new Error(`no requirement ${animalTypeId}/${supplyItemId}`);
  return {
    provider: 'COUPANG', animalTypeId, supplyItemId, keyword: buildSearchKeyword(at, r), rank: seq, title,
    url: `https://link.coupang.com/a/Un${seq}x`, imageUrl: null, price: { amount: 12900, currency: 'KRW' }, fetchedAt: GEN,
  };
}
const G = 'hamster-golden';
const picked = (t: string, i: string, title: string): boolean => (selectFeedUnknown(cat, t, i, [row(t, i, title)], opts)?.rows.length ?? 0) === 1;

describe('selectFeedUnknown — 못 읽은 행은 넣는다', () => {
  it.each([
    ['wheel', '햄스터 쳇바퀴'],
    ['wheel', '햄스터 무소음 쳇바퀴 원목 인테리어'],
    ['wheel', '햄스터 쳇바퀴 30cm'],
    ['wheel', '햄스터 쳇바퀴 통면'],
    ['cage', '햄스터 케이지 대형 아크릴'],
    ['bedding', '햄스터 종이 베딩 1kg'],
    ['bedding', '햄스터 베딩 무향 방향 걱정 없는'],
  ])('%s 「%s」', (item, title) => {
    expect(picked(G, item, title)).toBe(true);
  });

  it('갉기용품: 재질을 못 읽으면 넣고, 도색 표기면 뺀다', () => {
    expect(picked('guinea-pig', 'chew', '기니피그 갉기 장난감')).toBe(true);
    expect(picked('guinea-pig', 'chew', '기니피그 무도색 갉기 장난감')).toBe(true);
    expect(picked('guinea-pig', 'chew', '기니피그 컬러 갉기 장난감')).toBe(false);
  });

  it('행에는 판정·규격 값이 없고 badge 는 통과가 아니다', () => {
    const s = selectFeedUnknown(cat, G, 'wheel', [row(G, 'wheel', '햄스터 쳇바퀴')], opts);
    expect(s?.badge).toBe('CHECK_NEEDED');
    expect(s?.rows[0]).toMatchObject({ verdict: null, specValues: null });
  });
});

describe('selectFeedUnknown — 기준에 걸리는 값·무관 상품은 넣지 않는다', () => {
  it.each([
    [G, 'wheel', '햄스터 쳇바퀴 20cm'],
    [G, 'wheel', '햄스터 쳇바퀴 21/27/30cm'],
    [G, 'wheel', '햄스터 쳇바퀴 8인치'],
    [G, 'wheel', '햄스터 쳇바퀴 메쉬'],
    [G, 'wheel', '햄스터 쳇바퀴 30cm 살대형'],
    [G, 'wheel', '햄스터 와이어 쳇바퀴'],
    [G, 'cage', '햄스터 케이지 45x30x30cm'],
    [G, 'cage', '햄스터 케이지 40cm'],
    [G, 'cage', '햄스터 케이지 창살 간격 12mm'],
    [G, 'bedding', '햄스터 소나무 베딩'],
    [G, 'bedding', '햄스터 라벤더향 베딩'],
    [G, 'bedding', '햄스터 향기 베딩'],
    ['gerbil-mongolian', 'cage', '저빌 케이지 철망'],
    ['gerbil-mongolian', 'hideout', '저빌 플라스틱 은신처'],
    [G, 'wheel', '햄스터 쳇바퀴 스티커'],
    [G, 'wheel', '강아지 쳇바퀴'],
    [G, 'wheel', '햄스터 급수기'],
  ])('%s %s 「%s」', (t, item, title) => {
    expect(picked(t, item, title)).toBe(false);
  });

  it('통과 행은 미확인 목록에 없고, 규칙 0·FOOD·GENERAL_INFO 는 null', () => {
    const pass = row(G, 'wheel', '햄스터 쳇바퀴 30cm 통면');
    expect(selectFeedRows(cat, G, 'wheel', [pass], opts)?.rows).toHaveLength(1);
    expect(selectFeedUnknown(cat, G, 'wheel', [pass], opts)?.rows).toEqual([]);
    expect(selectFeedUnknown(cat, G, 'food', [row(G, 'food', '햄스터 사료')], opts)).toBeNull();
    expect(selectFeedUnknown(cat, 'hamster-robo', 'wheel', [row('hamster-robo', 'wheel', '쳇바퀴')], { ...opts, asOf: '2026-11-23' })).toBeNull();
  });
});
