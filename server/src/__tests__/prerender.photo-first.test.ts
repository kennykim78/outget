// 홈 첫 시작 카드 사진은 모바일 LCP — 지연 로딩 대신 fetchpriority=high. 그 밖의 사진은 lazy 그대로.
import { describe, expect, it } from 'vitest';
import { photoTile } from '../prerender/pages/common.js';

const photo = { photoId: 'ph-03', asset: '/assets/photos/intro-3.webp' } as Parameters<typeof photoTile>[0];

describe('photoTile first', () => {
  it('first = fetchpriority high, lazy 없음', () => {
    const html = photoTile(photo, 'ws-starter-photo', true);
    expect(html).toContain('fetchpriority="high"');
    expect(html).not.toContain('loading="lazy"');
  });
  it('기본 = lazy', () => {
    const html = photoTile(photo, 'ws-starter-photo');
    expect(html).toContain('loading="lazy"');
    expect(html).not.toContain('fetchpriority');
  });
});
