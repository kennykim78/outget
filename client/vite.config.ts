/// <reference types="vitest/config" />
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
// 성능 P1(font2 + jslate) — 진입 module·전체 글꼴 CSS 를 첫 페인트 뒤로(빌드 전용). 사양은 build/wsAfterPaint.ts 머리말.
import { wsAfterPaint } from './build/wsAfterPaint';
import { wsHtmlNoStore } from './build/swNoStore';

// R6 F2b ③ 첫 화면 글꼴 preload(빌드 전용). Pretendard dynamic-subset 중 첫 화면 제목·헤더·히어로 글자의 대부분이
//   들어 있는 조각 90(한글 최빈)·91(라틴+한글 최빈) 둘만 — 빌드 산출 해시명을 번들에서 찾아 head 에 주입.
//   프리렌더는 이 index.html 을 템플릿으로 쓰므로 모든 정적 페이지에 그대로 실린다. font-display: swap 유지(CSS 원본 불변).
//   조각 번호는 pretendard 패키지 unicode-range 기준(1.3.x) — 패키지 판이 바뀌면 재측정(scratch subsets.mjs).
const PRELOAD_FONT_SUBSETS = /^assets\/PretendardVariable\.subset\.(?:90|91)-[A-Za-z0-9_-]+\.woff2$/;
function preloadFirstScreenFonts(): Plugin {
  return {
    name: 'ws-preload-first-screen-fonts',
    apply: 'build',
    transformIndexHtml: {
      order: 'post',
      handler(_html, ctx) {
        const files = Object.keys(ctx.bundle ?? {}).filter((f) => PRELOAD_FONT_SUBSETS.test(f)).sort();
        return files.map((f) => ({
          tag: 'link',
          attrs: { rel: 'preload', href: `/${f}`, as: 'font', type: 'font/woff2', crossorigin: '' },
          injectTo: 'head' as const,
        }));
      },
    },
  };
}

// 리포 기준 상대 경로 → 절대 파일 경로(node 타입 없이 — 클라 tsconfig 에 node 전역을 들이지 않는다).
// Windows 의 '/C:/...' 앞 슬래시를 떼어 낸다.
function fromHere(rel: string): string {
  return decodeURIComponent(new URL(rel, import.meta.url).pathname).replace(/^\/(?=[A-Za-z]:)/, '');
}

declare const process: { env: Record<string, string | undefined> };

// 모바일우선 PWA. 외부 사이트 수집(크롤링) 코드 없음 — 프록시는 자사 API(/api)만.
export default defineConfig({
  define: { __WS_GA_ID__: JSON.stringify((process.env.WS_GA_ID ?? '').trim()) },
  // 클라이언트 회귀 테스트. 테스트는 로컬(외부 출처 0, 불변식 ①).
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: './src/test/setup.ts',
    // styles/*.css 는 ?raw 로 읽어 jsdom 에 주입하는 레이아웃 회귀 테스트용(F8 — 레이어 머리 가림 방지).
    css: { include: [/src\/styles\/.+\.css/] },
  },
  // 서버 공용 순수 모듈 별칭(tsconfig.json paths 와 1:1). 클라 코드는 이 별칭으로만 서버 파일을 import 한다.
  resolve: {
    alias: {
      '@ws/engine': fromHere('../server/src/engine/index.ts'),
      '@ws/copy': fromHere('../server/src/prerender/copy.ts'),
      '@ws/events': fromHere('../server/src/shared/event-contract.ts'),
      '@ws/forbidden-keys': fromHere('../server/src/shared/forbidden-keys.ts'),
      '@ws/save-validate': fromHere('../server/src/shared/save-validate.ts'),
    },
  },
  plugins: [
    react(),
    preloadFirstScreenFonts(),
    wsAfterPaint(),
    VitePWA({
      registerType: 'autoUpdate',
      // R6 F2b ①: registerSW.js 를 defer 로 — head 동기 스크립트가 첫 렌더를 막지 않게(F1 렌더 차단 306ms).
      //   등록 자체는 registerSW.js 안에서 window load 이후라 동작 동일.
      injectRegister: 'script-defer',
      manifest: {
        name: 'WithSmall',
        short_name: 'WithSmall',
        description: '작은 반려동물을 처음 맞을 때, 지금 필요한 것과 아직 필요 없는 것을 종별 기준으로 정리해 드려요.',
        theme_color: '#ffffff',
        background_color: '#ffffff',
        display: 'standalone',
        start_url: '/',
        lang: 'ko',
        icons: [],
      },
      // D9: HTML 은 프리캐시하지 않는다(페이지마다 ws-data 가 달라 셸 하나로 대체 불가). navigateFallback 끔.
      //   문서 이동 → NetworkFirst(시간 제한 없음 — 느린 망에서 옛 HTML 을 내놓지 않는다. 오프라인일 때만 마지막 본 페이지), 카탈로그(내용 해시 파일명) → CacheFirst,
      //   /api → NetworkOnly(사용자·이벤트 응답 캐시 0).
      workbox: {
        navigateFallback: null,
        // woff2 는 프리캐시하지 않는다 — dynamic-subset(D-1) 조각 92개를 설치 때 전부 받지 않고, 쓴 조각만 런타임 캐시.
        globPatterns: ['**/*.{js,css,svg,png,webmanifest}', 'offline.html'],
        cleanupOutdatedCaches: true,
        runtimeCaching: [
          {
            // 문서 이동만, 단 /api·/auth·/admin 최상위 이동은 캐시하지 않는다(SEC). 7일 지난 페이지는 오프라인에서도 버린다
            // (회수·강등된 페이지가 무기한 남지 않게).
            urlPattern: ({ request, url }) =>
              request.mode === 'navigate' && !/^\/(?:api|auth|admin|save|search)(?:\/|$)/.test(url.pathname), // save: #t= 토큰이 캐시 요청 키에 남지 않게(perf-sec L2)
            handler: 'NetworkFirst',
            options: {
              cacheName: 'ws-html',
              expiration: { maxEntries: 50, maxAgeSeconds: 7 * 24 * 60 * 60 },
              // 377 S1: no-store(피드 변형 HTML)는 담지도 내놓지도 않는다.
              plugins: [wsHtmlNoStore],
              // 네트워크도 캐시도 없을 때(처음 여는 페이지) 브라우저 오류 화면 대신 안내 페이지.
              precacheFallback: { fallbackURL: '/offline.html' },
            },
          },
          {
            urlPattern: ({ url, sameOrigin }) => sameOrigin && /^\/data\/catalog\.v1\./.test(url.pathname),
            handler: 'CacheFirst',
            options: {
              cacheName: 'ws-catalog',
              expiration: { maxEntries: 4 },
            },
          },
          {
            urlPattern: ({ url, sameOrigin }) => sameOrigin && /^\/assets\/.+\.woff2$/.test(url.pathname),
            handler: 'CacheFirst',
            options: {
              cacheName: 'ws-font',
              expiration: { maxEntries: 100 },
            },
          },
          {
            urlPattern: ({ url, sameOrigin }) => sameOrigin && /^\/api\//.test(url.pathname),
            handler: 'NetworkOnly',
          },
        ],
      },
    }),
  ],
  // iOS Safari < 16.4 ignores range media queries (width>=768px) and would get no breakpoints.
  build: { cssTarget: ['safari15', 'chrome107', 'firefox104', 'edge107'] },
  server: {
    port: 5173,
    proxy: {
      '/api': {
        target: 'http://localhost:3001',
        changeOrigin: true,
      },
      '/auth': {
        target: 'http://localhost:3001',
        changeOrigin: true,
      },
    },
  },
});
