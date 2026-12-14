// 12/11 16:3x — 엔진 순수 SHA-256(feedRowPickKey 긴 코드 키)이 node:crypto 와 같은 값을 내는지(패딩 경계·여러 블록·UTF-8).
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { sha256Hex } from '../engine/sha256.js';

const ref = (s: string): string => createHash('sha256').update(s, 'utf8').digest('hex');

describe('sha256Hex', () => {
  it('알려진 값', () => {
    expect(sha256Hex('')).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
    expect(sha256Hex('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  });
  it('패딩 경계(55·56·63·64·65·119·120자)·긴 입력·UTF-8 이 node:crypto 와 같다', () => {
    for (const n of [1, 54, 55, 56, 57, 63, 64, 65, 119, 120, 128, 1201, 5000]) {
      const s = 'Ab9_-'.repeat(Math.ceil(n / 5)).slice(0, n);
      expect(sha256Hex(s), String(n)).toBe(ref(s));
    }
    expect(sha256Hex('햄스터 쳇바퀴')).toBe(ref('햄스터 쳇바퀴'));
  });
});
