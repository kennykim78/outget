// WCAG 1.4.11 — a filled button keeps an outline in forced colors (the fill itself is dropped there).
import { describe, expect, it } from 'vitest';
import css from './app.css?raw';
import speccheck from './speccheck.css?raw';

describe('filled button in forced colors', () => {
  it('has a transparent border', () => {
    expect(/\.ws-btn--fill\s*\{[^}]*border:\s*1px solid transparent/.test(css)).toBe(true);
  });

  it('the spec check submit button does not remove it', () => {
    expect(/\.ws-spec-submit\.ws-btn--fill,\s*\.ws-cage-save,\s*\.ws-cage-edit\.ws-btn--fill\s*\{\s*border:\s*1px solid transparent/.test(speccheck)).toBe(true);
  });
});
