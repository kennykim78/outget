import { defineConfig } from 'vitest/config';

// 전체 병렬 실행 중 부하가 걸리면 app.js 를 동적 import 하는 beforeAll 훅이
// 기본 10s 를 넘겨 hardening/report 스위트가 간헐 실패했다(R3 2회 관찰, 단독 실행은 통과).
export default defineConfig({
  test: {
    hookTimeout: 30_000,
    // vitest 5 는 동기 테스트에도 시간 제한을 건다(2 는 안 걸었다). 산출물 빌드·스캔을 도는 무거운 시험이 15~75초 걸린다.
    testTimeout: 180_000,
  },
});
