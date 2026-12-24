// #50 /compare — 검수 완료(VERIFIED) 동물만, 값은 시드에서만, 2종 미만이면 라우트 0.
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { SeedBundle } from '../engine/index.js';
import { comparableTypes } from '../prerender/compare.js';
import { projectSite } from '../prerender/project.js';
import { buildSite } from '../prerender/site.js';
import { lintText } from '../seed/lint.js';
import { COPY } from '../prerender/copy.js';
import { realSeed } from './fixtures/prerender-seed.js';

const TEMPLATE = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', 'client', 'index.html'), 'utf8');
const build = (seed: SeedBundle) => buildSite(seed, { template: TEMPLATE, origin: 'http://localhost:3001', seedDigest: 'a'.repeat(64), asOf: '2026-12-10' });
const mainOf = (seed: SeedBundle, path: string): string | null => {
  const b = build(seed);
  const r = b.routes.find((x) => x.path === path);
  return r ? (/<main[\s\S]*<\/main>/.exec(b.files.get(r.file) as string)?.[0] ?? '') : null;
};
const row = (html: string, label: string): string => html.split(`<h2>${label}</h2>`)[1].split('</section>')[0];

describe('/compare', () => {
  it('shows the four verified animals with seed values and no general-info animal', () => {
    const html = mainOf(realSeed(), '/compare') as string;
    const life = row(html, COPY.compare.lifespan);
    expect([...life.matchAll(/<dt>([^<]+)<\/dt><dd>([^<]+)<\/dd>/g)].map((x) => x[2]).sort()).toEqual(['1.5~2년', '2~3년', '3~4년', '4~8년']);
    expect(row(html, COPY.compare.cage)).toContain('가로 106 × 세로 61 × 높이 46cm');
    const general = realSeed().animalTypes.filter((t) => t.reviewStatus === 'GENERAL_INFO');
    expect(general.length).toBeGreaterThan(0);
    for (const t of general) expect(html).not.toContain(`href="/${t.slug}"`);
  });

  it('is linked from the family page, and both go away when one verified animal is left', () => {
    expect(mainOf(realSeed(), '/hamster')).toContain('href="/compare"');
    const seed = structuredClone(realSeed());
    let kept = false;
    for (const p of seed.careProfiles) {
      if (p.reviewStatus !== 'VERIFIED') continue;
      if (kept) p.reviewStatus = 'DRAFT';
      kept = true;
    }
    expect(mainOf(seed, '/compare')).toBeNull();
    for (const html of build(seed).files.values()) expect(html).not.toContain('href="/compare"');
  });

  it('the picker rule (no general-info flag, 2+ in a group) never links to a missing page', () => {
    const pub = projectSite(realSeed(), '2026-12-10').types;
    const comparable = new Set(comparableTypes(projectSite(realSeed(), '2026-12-10')).map((t) => t.id));
    const plain = pub.filter((t) => !t.pub.generalInfo);
    expect(plain.length).toBeGreaterThanOrEqual(2);
    for (const t of plain) expect(comparable.has(t.id)).toBe(true);
    const html = build(realSeed()).files.get('pick/index.html') as string;
    expect(html.match(/href="\/compare"/g)).toHaveLength(1);
  });

  it('a missing fact drops the row instead of inventing a value', () => {
    const seed = structuredClone(realSeed());
    const p = seed.careProfiles.find((x) => x.id === 'cp-guineapig')!;
    p.facts = { ...p.facts, tempC: undefined };
    expect(row(mainOf(seed, '/compare') as string, COPY.compare.temp).match(/<dt>/g)).toHaveLength(3);
  });

  it('copy passes the banned-word lint', () => {
    for (const v of Object.values(COPY.compare)) expect(lintText(v)).toEqual([]);
  });
});
