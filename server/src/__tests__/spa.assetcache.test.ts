// 해시 이름 빌드 자산만 1년 immutable — 이름이 고정인 파일(HTML·사진·해시 없는 이름)과 없는 파일은 종전 헤더.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import express from 'express';
import request from 'supertest';
import { afterAll, describe, expect, it } from 'vitest';
import { mountSpa } from '../middleware/spa.js';

const dir = mkdtempSync(path.join(tmpdir(), 'ws-assetcache-'));
mkdirSync(path.join(dir, 'assets', 'photos'), { recursive: true });
for (const f of ['index.html', 'assets/index-DXr5Nk_u.js', 'assets/plain.js', 'assets/photos/hero-portrait.jpg', 'assets/hero-portrait.jpg']) {
  writeFileSync(path.join(dir, f), 'x');
}
const app = express();
mountSpa(app, { clientDist: dir });
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const cc = async (p: string): Promise<string> => String((await request(app).get(p)).headers['cache-control'] ?? '');

describe('해시 자산 캐시', () => {
  it('해시 이름 js = 1년 immutable', async () => {
    expect(await cc('/assets/index-DXr5Nk_u.js')).toBe('public, max-age=31536000, immutable');
  });

  it('그 밖(해시 없음·하위 폴더·그림·HTML·없는 파일)은 immutable 아님', async () => {
    for (const p of ['/', '/assets/plain.js', '/assets/photos/hero-portrait.jpg', '/assets/hero-portrait.jpg', '/assets/gone-AAAAAAAA.js']) {
      expect(await cc(p), p).not.toContain('immutable');
    }
  });
});
