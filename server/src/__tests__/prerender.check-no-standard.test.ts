// 규격 확인 직접 주소 — 견줄 기준(최소·권장 규칙)이 없는 용품은 치수를 묻기 전에 알린다.
import { describe, expect, it } from 'vitest';
import { hasSpecStandard } from '../engine/index.js';
import { COPY, formatCopy } from '../prerender/copy.js';
import { buildSite } from '../prerender/site.js';
import { BASELINE_CASES, baseOptions } from './fixtures/affiliate/baseline.js';

describe('정적 L5 — 기준 없는 용품 안내', () => {
  it('규칙이 없는 용품의 /check 문서에만 폼 앞에 안내가 있다', () => {
    const c = BASELINE_CASES[0];
    const site = buildSite(c.seed(), baseOptions(c.asOf));
    const seen = new Set<boolean>();
    for (const t of site.model.types) {
      const note = formatCopy(COPY.verdict.titleNoCriteria, { animal: t.pub.displayName });
      for (const r of t.requirements) {
        const p = site.pages.find((x) => x.route.path === `/${t.pub.slug}/check/${r.item.id}`);
        if (!p) continue;
        const aside = p.html.slice(p.html.indexOf('data-ws-layer="L5"'), p.html.indexOf('data-ws-form="spec-check"'));
        expect(aside.includes(note), p.route.path).toBe(!hasSpecStandard(r.pub));
        seen.add(hasSpecStandard(r.pub));
      }
    }
    expect([...seen].sort()).toEqual([false, true]);
  });
});
