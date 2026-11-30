import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { isPhotoUsable } from '../engine/index.js';
import { ALL_PHOTOS_RELEASED, ITEM_PHOTO_FILES, ITEM_PHOTOS_RELEASED, photosBeforeRelease, realSeed } from './fixtures/prerender-seed.js';

describe('품목 공개 고정 목록과 공개 전 fixture', () => {
  it('89개 id·36개 파일·프롬프트·판정 기록을 정확히 고정한다', () => {
    const rows = realSeed().photos;
    expect(ITEM_PHOTOS_RELEASED).toHaveLength(89);
    expect(new Set(ITEM_PHOTOS_RELEASED).size).toBe(89);
    expect(Object.keys(ITEM_PHOTO_FILES)).toHaveLength(36);
    expect(readdirSync(new URL('../../../client/public/assets/items/', import.meta.url)).sort()).toEqual(
      Object.keys(ITEM_PHOTO_FILES).map((asset) => asset.split('/').pop()).sort(),
    );
    expect(rows.filter((p) => p.asset?.startsWith('/assets/items/')).map((p) => p.id).sort()).toEqual([...ITEM_PHOTOS_RELEASED].sort());
    for (const [asset, ids] of Object.entries(ITEM_PHOTO_FILES)) {
      const promptPath = `docs/assets/prompts/${asset.split('/').pop()!.replace(/\.webp$/, '.md')}`;
      expect(readFileSync(new URL(`../../../client/public${asset}`, import.meta.url)).subarray(8, 12).toString()).toBe('WEBP');
      expect(readFileSync(new URL(`../../../${promptPath}`, import.meta.url), 'utf8').trim().length).toBeGreaterThan(0);
      for (const id of ids) {
        const row = rows.find((p) => p.id === id)!;
        expect(row, id).toMatchObject({ asset, promptPath, status: 'READY', license: 'AI_GENERATED', source: 'CODEX', generatedAt: '2026-11-30', speciesCheck: { checkedBy: 'Kenny(총괄 위임 2026-11-30)', checkedAt: '2026-11-30' } });
        expect(isPhotoUsable(row), id).toBe(true);
      }
    }
  });

  it('원본 무변경·공개 전 SLOT 복원·재적용 가능', () => {
    const rows = realSeed().photos;
    const before = JSON.stringify(rows);
    const restored = photosBeforeRelease(rows);
    expect(JSON.stringify(rows)).toBe(before);
    expect(rows.filter((p) => p.status === 'READY')).toHaveLength(124);
    expect(restored.every((p) => p.status === 'SLOT' && !isPhotoUsable(p))).toBe(true);
    for (const p of restored.filter((p) => ALL_PHOTOS_RELEASED.includes(p.id))) {
      expect(p).toMatchObject({ source: null, license: null, modified: false });
      for (const key of ['asset', 'promptPath', 'generatedAt', 'speciesCheck']) expect(p).not.toHaveProperty(key);
    }
    expect(photosBeforeRelease(restored)).toEqual(restored);
  });

  it.each(['missing', 'duplicate', 'extra-ready', 'asset', 'signer'] as const)('목록 변이 %s 는 가드가 거부한다', (kind) => {
    const rows = realSeed().photos;
    const index = rows.findIndex((p) => p.id === ITEM_PHOTOS_RELEASED[0]);
    if (kind === 'missing') rows.splice(index, 1);
    if (kind === 'duplicate') rows[index] = { ...rows.find((p) => p.id === ITEM_PHOTOS_RELEASED[1])! };
    if (kind === 'extra-ready') rows.push({ ...rows[index], id: 'ph-unlisted' });
    if (kind === 'asset') rows[index].asset = '/assets/items/unknown.webp';
    if (kind === 'signer') rows[index].speciesCheck!.checkedBy = 'Codex';
    expect(() => photosBeforeRelease(rows)).toThrow(/fixture:/);
  });
});
