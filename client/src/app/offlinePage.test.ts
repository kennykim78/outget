// 오프라인에서 처음 여는 페이지 → 브라우저 오류 화면 대신 안내 페이지(offline.html).
import { describe, expect, it } from 'vitest';
import page from '../../public/offline.html?raw';
import viteConfig from '../../vite.config.ts?raw';

describe('offline.html', () => {
  it('스크립트·ws-data 0, noindex, 홈 링크 하나, 외부 주소 0', () => {
    expect(page).not.toMatch(/<script|ws-data|https?:\/\//i);
    expect(page).toMatch(/<meta name="robots" content="noindex"/);
    expect(page.match(/<a /g)).toHaveLength(1);
    expect(page).toContain('<a href="/">');
  });

  it('SW: 프리캐시하고, 문서 이동 실패 때의 대체 문서로 건다', () => {
    expect(viteConfig).toMatch(/globPatterns: \[[^\]]*'offline\.html'/);
    expect(viteConfig).toMatch(/cacheName: 'ws-html',[\s\S]{0,400}precacheFallback: \{ fallbackURL: '\/offline\.html' \}/);
  });
});
