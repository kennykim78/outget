// US-017 — 페이지 메타(title·description·canonical·OG·JSON-LD)가 모든 프리렌더 페이지에 있다.
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildSite } from '../prerender/site.js';
import { FIXTURE_AS_OF, promoted } from './fixtures/prerender-seed.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const TEMPLATE = readFileSync(join(ROOT, 'client', 'index.html'), 'utf8');
const ORIGIN = 'https://withsmall.test';
const site = buildSite(promoted(), { template: TEMPLATE, origin: ORIGIN, seedDigest: 'a'.repeat(64), indexable: true, asOf: FIXTURE_AS_OF });

const all = (html: string, re: RegExp): string[] => [...html.matchAll(re)].map((m) => m[1] as string);
const one = (html: string, re: RegExp, label: string): string => {
  const found = all(html, re);
  expect(found, label).toHaveLength(1);
  return found[0] as string;
};
type Ld = { '@type': string; itemListElement: unknown[] };

describe('US-017 페이지 메타', () => {
  it('모든 페이지: title·description·canonical·OG 가 하나씩이고 서로 같은 값', () => {
    expect(site.pages.length).toBeGreaterThan(10);
    for (const { route, html } of site.pages) {
      const p = route.path;
      const title = one(html, /<title>([^<]+)<\/title>/g, `${p} title`);
      const desc = one(html, /<meta name="description" content="([^"]+)">/g, `${p} description`);
      const canonical = one(html, /<link rel="canonical" href="([^"]+)">/g, `${p} canonical`);
      expect(canonical.startsWith(ORIGIN), p).toBe(true);
      expect(one(html, /<meta property="og:title" content="([^"]+)">/g, `${p} og:title`), p).toBe(title);
      expect(one(html, /<meta property="og:description" content="([^"]+)">/g, `${p} og:description`), p).toBe(desc);
      expect(one(html, /<meta property="og:url" content="([^"]+)">/g, `${p} og:url`), p).toBe(canonical);
    }
  });

  it('색인 대상 페이지의 title 은 서로 다르다', () => {
    const titles = site.pages.filter((x) => x.route.indexable).map((x) => /<title>([^<]+)<\/title>/.exec(x.html)?.[1]);
    expect(titles.length).toBeGreaterThan(1);
    expect(new Set(titles).size).toBe(titles.length);
  });

  it('색인 대상 페이지의 description 은 전체 상품 목록과 용품 레이어가 서로 다르다', () => {
    const desc = new Map(site.pages.map((x) => [x.route.path, /<meta name="description" content="([^"]+)">/.exec(x.html)?.[1]]));
    const lists = [...desc.keys()].filter((p) => p.includes('/list/'));
    expect(lists.length).toBeGreaterThan(0);
    for (const p of lists) {
      const supplies = p.replace('/list/', '/supplies/');
      expect(desc.has(supplies), supplies).toBe(true);
      expect(desc.get(p), p).not.toBe(desc.get(supplies));
    }
  });

  it('규격 확인 페이지의 description 은 용품 레이어와 다르다', () => {
    const desc = new Map(site.pages.map((x) => [x.route.path, /<meta name="description" content="([^"]+)">/.exec(x.html)?.[1]]));
    const checks = [...desc.keys()].filter((p) => p.includes('/check/'));
    expect(checks.length).toBeGreaterThan(0);
    for (const p of checks) {
      const supplies = p.replace('/check/', '/supplies/');
      expect(desc.has(supplies), supplies).toBe(true);
      expect(desc.get(p), p).not.toBe(desc.get(supplies));
    }
  });

  it('JSON-LD 는 파싱되고 BreadcrumbList 가 모든 페이지에, ItemList 는 내용이 있는 것만', () => {
    let itemLists = 0;
    for (const { route, html } of site.pages) {
      const raw = one(html, /<script type="application\/ld\+json">([\s\S]*?)<\/script>/g, `${route.path} ld+json`);
      const parsed = JSON.parse(raw) as Ld | Ld[];
      const list = Array.isArray(parsed) ? parsed : [parsed];
      expect(list[0]?.['@type'], route.path).toBe('BreadcrumbList');
      expect(list[0]?.itemListElement.length, route.path).toBeGreaterThan(0);
      for (const item of list.slice(1)) {
        expect(item['@type'], route.path).toBe('ItemList');
        expect(item.itemListElement.length, route.path).toBeGreaterThan(0);
        itemLists += 1;
      }
    }
    expect(itemLists).toBeGreaterThan(0);
  });
});
