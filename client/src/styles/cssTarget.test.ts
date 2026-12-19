// iOS Safari < 16.4 ignores range media queries (width>=768px): the build must lower them.
import { describe, expect, it } from 'vitest';
import config from '../../vite.config.ts?raw';

describe('css build target', () => {
  it('lowers range media queries for Safari 15', () => {
    expect(config).toMatch(/cssTarget:\s*\[\s*'safari15'/);
  });
});
