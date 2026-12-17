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
for (const f of ['index.html', 'assets/index-DXr5Nk_u.js', 'assets/plain.js', 'assets/photos/hero-portrait.jpg', 'assets/hero-portrait.jpg', 'sw.js', 'workbox-27fa234e.js']) {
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

// 서비스워커는 자기 응답의 CSP 를 따른다. 기본값 default-src 'none' 이면 importScripts·fetch 가 막혀 캐시가 0이다.
describe('서비스워커 CSP', () => {
  const csp = async (p: string): Promise<string> => {
    const r = await request(app).get(p);
    expect(r.status, p).toBe(200);
    return String(r.headers['content-security-policy'] ?? '');
  };

  it('sw.js·workbox 는 같은 오리진 스크립트·연결만 허용', async () => {
    for (const p of ['/sw.js', '/workbox-27fa234e.js']) {
      expect(await csp(p), p).toBe("default-src 'none'; script-src 'self'; connect-src 'self'");
    }
  });

  it('그 밖의 js 에는 붙이지 않는다', async () => {
    expect(await csp('/assets/plain.js')).not.toContain('script-src');
  });
});
