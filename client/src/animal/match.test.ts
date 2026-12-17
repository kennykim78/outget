// PRD US-002 "잘 모르겠어요" 후보 — 이름 일치 먼저, 별칭 일치 다음, 최대 5개.
import { describe, expect, it } from 'vitest';
import type { PublicAnimalType } from '@ws/engine';
import { findCandidates } from './match';

const type = (id: string, displayName: string, aliases: string[] = []): PublicAnimalType => ({ id, displayName, aliases }) as unknown as PublicAnimalType;

const TYPES = [type('golden', '골든햄스터', ['시리안 햄스터']), type('robo', '로보로브스키', ['로보 햄스터']), type('budgie', '사랑앵무', ['잉꼬'])];
const ids = (raw: string): string[] => findCandidates(TYPES, raw).map((c) => c.type.id);

describe('findCandidates', () => {
  it('빈 입력·공백만이면 후보 없음', () => {
    expect(ids('')).toEqual([]);
    expect(ids('   ')).toEqual([]);
  });

  it('이름 일치를 별칭 일치보다 먼저 놓고 맞은 별칭을 알려 준다', () => {
    expect(findCandidates(TYPES, '햄스터').map((c) => [c.type.id, c.matchedAlias])).toEqual([
      ['golden', null],
      ['robo', '로보 햄스터'],
    ]);
  });

  it('공백과 대소문자를 무시한다', () => {
    expect(ids('골 든 햄')).toEqual(['golden']);
    expect(ids('시리안햄스터')).toEqual(['golden']);
  });

  it('맞는 것이 없으면 빈 배열', () => {
    expect(ids('고양이')).toEqual([]);
  });

  it('최대 5개', () => {
    const many = Array.from({ length: 8 }, (_, i) => type(`h${i}`, `햄스터 ${i}`));
    expect(findCandidates(many, '햄스터')).toHaveLength(5);
  });
});
