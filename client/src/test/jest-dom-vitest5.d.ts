/* eslint-disable @typescript-eslint/no-empty-object-type, @typescript-eslint/no-unused-vars, @typescript-eslint/no-explicit-any -- 타입 병합 선언 전용 */
// vitest 5 의 Assertion 은 제네릭 2개(R, T) — @testing-library/jest-dom 6.9 의 vitest.d.ts(1개)와 병합되지 않아 직접 확장한다.
// 런타임 등록은 setup.ts 의 '@testing-library/jest-dom/vitest'.
import 'vitest';
import type { TestingLibraryMatchers } from '@testing-library/jest-dom/matchers';

declare module 'vitest' {
  interface Assertion<R, T> extends TestingLibraryMatchers<any, T> {}
  interface AsymmetricMatchersContaining extends TestingLibraryMatchers<any, any> {}
}
