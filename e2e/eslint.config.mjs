// E2E eslint flat config (ESLint 10) — npm run lint:e2e 가 -c 로 지정해 e2e/ 와 playwright.config.ts 에 쓴다.
import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import globals from 'globals';

export default tseslint.config(
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    languageOptions: { ecmaVersion: 2022, sourceType: 'module', globals: { ...globals.node, ...globals.es2021 } },
    rules: {
      // 플레이라이트 픽스처 시그니처는 첫 인자 구조 분해가 필수다(`async ({}, use) => …`).
      'no-empty-pattern': 'off',
    },
  },
);
