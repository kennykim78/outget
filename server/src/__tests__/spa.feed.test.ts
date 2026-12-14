// 362 N11 — spa.ts 피드 변형 선택(353 §6-3)·직접 요청 차단·피드 JSON 만료 404·WS_FEED_IMG_HOSTS CSP(353 §7).
//   dist 는 손으로 만든 최소 산출물(prerender-manifest·feed-manifest·변형 파일) — 서버는 파일 선택만 한다(외부 호출 0).
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import express, { type Express } from 'express';
import request from 'supertest';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { brotliCompressSync, gzipSync } from 'node:zlib';
import { securityHeaders } from '../middleware/security-headers.js';
import { cspForPath, mountSpa, parseFeedImgHosts, SPA_CSP, spaCsp, VET_CSP } from '../middleware/spa.js';

const temps: string[] = [];
afterEach(() => vi.unstubAllEnvs());
afterAll(() => {
  for (const d of temps) rmSync(d, { recursive: true, force: true });
});

const GEN = '2026-11-23T09:12:00+09:00';
const GEN_MS = Date.UTC(2026, 10, 23, 0, 12, 0);
const H = 3_600_000;
const T = 'hamster/golden';
const W = `${T}/supplies/wheel`;

function put(root: string, rel: string, body: string): void {
  const abs = join(root, rel);
  mkdirSync(join(abs, '..'), { recursive: true });
  writeFileSync(abs, body);
}

interface DistOpts {
  feedManifest?: string | null;
  full?: boolean;
}
function dist(o: DistOpts = {}): string {
  const d = mkdtempSync(join(tmpdir(), 'ws-spa-feed-'));
  temps.push(d);
  const full = o.full ?? true;
  put(d, 'index.html', 'HOME-DEFAULT');
  put(d, '404.html', 'NOT-FOUND-PAGE');
  put(d, `${T}/index.html`, 'TYPE-DEFAULT');
  put(d, `${W}/index.html`, 'WHEEL-DEFAULT');
  put(d, '/vet/index.html', 'VET-DEFAULT');
  const routes = [
    { path: '/', file: 'index.html', kind: 'HOME' },
    { path: '/hamster/golden', file: `${T}/index.html`, kind: 'TYPE' },
    { path: '/hamster/golden/supplies/wheel', file: `${W}/index.html`, kind: 'SUPPLY_ITEM_TYPE' },
    { path: '/vet', file: 'vet/index.html', kind: 'VET' },
    { path: '/404', file: '404.html', kind: 'NOT_FOUND' },
  ];
  put(d, 'prerender-manifest.json', JSON.stringify({ v: 1, routes }));
  if (full) {
    put(d, `${T}/index.feed.html`, 'TYPE-FULL');
    put(d, `${W}/index.feed.html`, 'WHEEL-FULL');
    put(d, `${T}/feed/wheel.json`, '{"stage":"full"}');
  }
  put(d, `${T}/index.feed-noprice.html`, 'TYPE-NOPRICE');
  put(d, `${W}/index.feed-noprice.html`, 'WHEEL-NOPRICE');
  put(d, `${T}/feed/wheel.noprice.json`, '{"stage":"noprice"}');
  put(d, `${T}/feed/stale.json`, '{"stage":"stale"}'); // manifest 목록 밖 잔재
  const man = {
    v: 1,
    generatedAt: GEN,
    priceUntil: '2026-11-26T09:12:00+09:00',
    blockUntil: '2026-11-30T09:12:00+09:00',
    variants: { full: full ? [`${T}/feed/wheel.json`] : [], noprice: [`${T}/feed/wheel.noprice.json`] },
    pages: { full: full ? [`${T}/index.feed.html`, `${W}/index.feed.html`] : [], noprice: [`${T}/index.feed-noprice.html`, `${W}/index.feed-noprice.html`] },
  };
  if (o.feedManifest !== null) put(d, 'feed-manifest.json', o.feedManifest ?? JSON.stringify(man));
  return d;
}

function appFor(d: string, now: number, env: Record<string, string | undefined> = { WS_PRODUCT_FEED: 'public' }): Express {
  const app = express();
  app.use(securityHeaders);
  mountSpa(app, { clientDist: d, nowMs: () => now, env });
  return app;
}

const get = async (app: Express, p: string): Promise<{ status: number; text: string; csp: string | undefined }> => {
  const r = await request(app).get(p);
  return { status: r.status, text: r.text, csp: r.headers['content-security-policy'] as string | undefined };
};

describe('N11 피드 변형 선택', () => {
  it('full 단계(≤72h) → full 변형, 홈은 기본(변형 없음)', async () => {
    const app = appFor(dist(), GEN_MS + H);
    expect((await get(app, '/hamster/golden')).text).toBe('TYPE-FULL');
    expect((await get(app, '/hamster/golden/supplies/wheel')).text).toBe('WHEEL-FULL');
    expect((await get(app, '/')).text).toBe('HOME-DEFAULT');
  });

  it('full 단계인데 full 변형 없음(빌드가 −80h) → noprice 로 대체', async () => {
    const app = appFor(dist({ full: false }), GEN_MS + H);
    expect((await get(app, '/hamster/golden')).text).toBe('TYPE-NOPRICE');
  });

  it('noprice 단계(72h<·≤168h) → noprice 변형, 경계 72h 는 full', async () => {
    const d = dist();
    expect((await get(appFor(d, GEN_MS + 72 * H), '/hamster/golden')).text).toBe('TYPE-FULL');
    expect((await get(appFor(d, GEN_MS + 72 * H + 1), '/hamster/golden')).text).toBe('TYPE-NOPRICE');
    expect((await get(appFor(d, GEN_MS + 168 * H), '/hamster/golden/supplies/wheel')).text).toBe('WHEEL-NOPRICE');
  });

  it('nofeed(168h 초과)·manifest 없음·손상 → 기본 파일(피드 꺼짐과 같은 응답)', async () => {
    expect((await get(appFor(dist(), GEN_MS + 168 * H + 1), '/hamster/golden')).text).toBe('TYPE-DEFAULT');
    expect((await get(appFor(dist({ feedManifest: null }), GEN_MS + H), '/hamster/golden')).text).toBe('TYPE-DEFAULT');
    for (const bad of ['{ not json', '{"v":2}', JSON.stringify({ v: 1, generatedAt: 'x', variants: { full: [], noprice: [] }, pages: { full: [], noprice: [] } }), JSON.stringify({ v: 1, generatedAt: GEN, variants: { full: [], noprice: [] }, pages: { full: ['../out.html'], noprice: [] } })]) {
      expect((await get(appFor(dist({ feedManifest: bad }), GEN_MS + H), '/hamster/golden')).text, bad).toBe('TYPE-DEFAULT');
    }
  });

  it('변형 HTML 직접 요청 → 404(대소문자·압축본·인코딩 우회 포함)', async () => {
    const app = appFor(dist(), GEN_MS + H);
    for (const p of [`/${T}/index.feed.html`, `/${T}/index.feed-noprice.html`, `/${T}/index.feed.html.br`, `/${T}/INDEX.FEED.HTML`, `/${T}/index%2efeed.html`, `/${T}/index.feed.html.`]) {
      const r = await get(app, p);
      expect(r.status, p).toBe(404);
      expect(r.text, p).not.toMatch(/FULL|NOPRICE/);
    }
  });

  it('피드 JSON: full 은 full 단계만, noprice 는 168h 까지, 목록 밖·만료·manifest 없음 → 404', async () => {
    const d = dist();
    const at = (h: number) => appFor(d, GEN_MS + h * H);
    expect((await get(at(1), `/${T}/feed/wheel.json`)).status).toBe(200);
    expect((await get(at(1), `/${T}/feed/wheel.noprice.json`)).status).toBe(200);
    expect((await get(at(80), `/${T}/feed/wheel.json`)).status).toBe(404);
    expect((await get(at(80), `/${T}/feed/wheel.noprice.json`)).status).toBe(200);
    expect((await get(at(169), `/${T}/feed/wheel.noprice.json`)).status).toBe(404);
    expect((await get(at(1), `/${T}/feed/stale.json`)).status).toBe(404);
    expect((await get(at(1), `/${T}/FEED/wheel.json`)).status).toBe(404);
    expect((await get(appFor(dist({ feedManifest: null }), GEN_MS + H), `/${T}/feed/wheel.noprice.json`)).status).toBe(404);
    expect((await get(appFor(dist({ feedManifest: '{ bad' }), GEN_MS + H), `/${T}/feed/wheel.noprice.json`)).status).toBe(404);
  });
});

// 377 S1 — 피드 변형 응답은 no-store: SW ws-html·브라우저 캐시가 만료 뒤의 가격·블록을 다시 내놓지 못하게.
describe('S1 피드 응답 Cache-Control', () => {
  const cc = async (app: Express, p: string): Promise<string> => String((await request(app).get(p)).headers['cache-control'] ?? '');

  it('변형 HTML(full·noprice)과 피드 JSON = no-store', async () => {
    const d = dist();
    for (const h of [1, 80]) {
      const app = appFor(d, GEN_MS + h * H);
      for (const p of ['/hamster/golden', '/hamster/golden/supplies/wheel', `/${T}/feed/wheel.noprice.json`]) {
        expect(await cc(app, p), `${p} +${h}h`).toBe('no-store');
      }
    }
    expect(await cc(appFor(d, GEN_MS + H), `/${T}/feed/wheel.json`)).toBe('no-store');
  });

  it('기본 파일(피드 꺼짐·만료·홈)은 no-store 를 붙이지 않는다', async () => {
    for (const [d, h, p] of [
      [dist(), 1, '/'],
      [dist(), 169, '/hamster/golden'],
      [dist({ feedManifest: null }), 1, '/hamster/golden'],
    ] as const) {
      expect(await cc(appFor(d, GEN_MS + h * H), p), `${p} +${h}h`).not.toContain('no-store');
    }
  });
});

describe('N11 WS_FEED_IMG_HOSTS', () => {
  it('빈 값(기본) → SPA_CSP 바이트 동일, VET_CSP 불변', async () => {
    expect(parseFeedImgHosts(undefined)).toEqual([]);
    expect(parseFeedImgHosts(' , ')).toEqual([]);
    expect(spaCsp([])).toBe(SPA_CSP);
    expect(cspForPath('/hamster/golden')).toBe(SPA_CSP);
    const app = appFor(dist(), GEN_MS + H);
    expect((await get(app, '/hamster/golden')).csp).toBe(SPA_CSP);
    expect((await get(app, '/vet')).csp).toBe(VET_CSP);
  });

  it('FEED_IMAGE_HOSTS 안 값 → SPA img-src 에만 https://호스트 추가, VET 불변', async () => {
    const app = appFor(dist(), GEN_MS + H, { WS_PRODUCT_FEED: 'public', WS_FEED_IMG_HOSTS: 'ae01.alicdn.com' });
    const csp = (await get(app, '/hamster/golden')).csp ?? '';
    expect(csp).toContain("img-src 'self' data: blob: https://ae01.alicdn.com;");
    expect(csp.replace(' https://ae01.alicdn.com', '')).toBe(SPA_CSP);
    expect((await get(app, '/vet')).csp).toBe(VET_CSP);
    expect((await get(app, '/nope')).csp).toBe(csp);
  });

  it('상수 밖 값 → 기동 거부(throw)', () => {
    for (const v of ['*', 'https:', 'evil.example', 'https://ae01.alicdn.com', 'ae01.alicdn.com:443', '*.alicdn.com', 'ae01.alicdn.com,evil.example']) {
      expect(() => parseFeedImgHosts(v), v).toThrow(/기동 거부/);
      expect(() => appFor(dist(), GEN_MS + H, { WS_FEED_IMG_HOSTS: v }), v).toThrow(/기동 거부/);
    }
  });
});

describe('feed-manifest.json 직접 요청 404(서버 내부 읽기는 유지)', () => {
  const paths = ['/feed-manifest.json', '/feed-manifest.json.br', '/feed-manifest.json.gz', '/FEED-MANIFEST.JSON', '/feed-manifest%2Ejson',
    '/feed-manifest.json.', '/feed-manifest.json%20', '/feed-manifest.json::$DATA', '//feed-manifest.json', '/%5Cfeed-manifest.json',
    `/${T}/..%2F..%2Ffeed-manifest.json`];

  it.each([['public'], ['']])('WS_PRODUCT_FEED=%j: GET/HEAD 전부 404', async (value) => {
    const d = dist();
    writeFileSync(join(d, 'feed-manifest.json.br'), brotliCompressSync(Buffer.from('MANIFEST')));
    writeFileSync(join(d, 'feed-manifest.json.gz'), gzipSync(Buffer.from('MANIFEST')));
    const app = appFor(d, GEN_MS + H, { WS_PRODUCT_FEED: value });
    for (const p of paths) {
      const r = await request(app).get(p).set('Accept-Encoding', 'br, gzip');
      expect(r.status, p).toBe(404);
      expect(r.text, p).toBe('NOT-FOUND-PAGE');
      expect((await request(app).head(p)).status, p).toBe(404);
    }
    // 서버는 계속 읽는다 — 켜짐이면 변형이 골라진다
    expect((await get(app, `/${T}`)).text).toBe(value === 'public' ? 'TYPE-FULL' : 'TYPE-DEFAULT');
  });

  it('prerender manifest 없는 fallback 도 404', async () => {
    const d = dist();
    rmSync(join(d, 'prerender-manifest.json'));
    expect((await get(appFor(d, GEN_MS + H), '/feed-manifest.json')).status).toBe(404);
  });
});

describe('408-A 런타임 피드 스위치', () => {
  const hosts = { WS_FEED_IMG_HOSTS: 'ae01.alicdn.com' };
  const offValues = [undefined, '', ' \t\n ', 'private', 'PUBLIC', 'Public', ' public x ', '1', 'pub lic', 'public\u200b'];

  it.each(offValues)('꺼짐(%j): 유효 manifest 가 있어도 기본 페이지·기본 CSP', async (value) => {
    const app = appFor(dist(), GEN_MS + H, { ...hosts, WS_PRODUCT_FEED: value });
    for (const [p, body] of [[`/${T}`, 'TYPE-DEFAULT'], [`/${W}`, 'WHEEL-DEFAULT'], ['/', 'HOME-DEFAULT']]) {
      const r = await get(app, p);
      expect(r.status).toBe(200);
      expect(r.text).toBe(body);
      expect(r.csp).toBe(SPA_CSP);
      expect((await request(app).head(p)).headers['content-security-policy']).toBe(SPA_CSP);
      expect((await request(app).get(p)).headers['cache-control']).not.toContain('no-store');
    }
    expect((await get(app, '/nope')).csp).toBe(SPA_CSP);
    expect((await get(app, '/vet')).csp).toBe(VET_CSP);
  });

  // 한 시험에 21경로×GET/HEAD 를 몰면 부하 때 5s 를 넘겨 경로 묶음별로 나눈다(경로·단정 동일).
  const offCases = offValues.flatMap((value) => ['원본', 'br', 'gz', '우회 표기'].map((group) => [value, group] as const));

  it.each(offCases)('꺼짐(%j) %s: GET/HEAD 404', async (value, group) => {
    const d = dist();
    const files = [`${T}/feed/wheel.json`, `${T}/feed/wheel.noprice.json`, `${T}/index.feed.html`, `${T}/index.feed-noprice.html`];
    for (const file of files) {
      writeFileSync(join(d, file + '.br'), brotliCompressSync(Buffer.from('FEED-COMPRESSED')));
      writeFileSync(join(d, file + '.gz'), gzipSync(Buffer.from('FEED-COMPRESSED')));
    }
    const app = appFor(d, GEN_MS + H, { ...hosts, WS_PRODUCT_FEED: value });
    const bypass = [`/${T}/feed//wheel.json`, `/${T}/FEED/wheel.json`, `/${T}/feed%5Cwheel.json`,
      `/${T}/feed/wheel.json%20`, `/${T}/feed/wheel.json.`, `/${T}/feed/wheel.json::$DATA`,
      `/${T}/%66eed/wheel%2Ejson`, `/${T}/INDEX.FEED.HTML`, `/${T}/index%2Efeed.html`];
    const suffix: Record<string, string> = { 원본: '', br: '.br', gz: '.gz' };
    const paths = group === '우회 표기' ? bypass : files.map((f) => `/${f}${suffix[group]}`);
    for (const p of paths) {
      const r = await request(app).get(p).set('Accept-Encoding', 'br, gzip');
      expect(r.status, p).toBe(404);
      expect(r.text, p).toBe('NOT-FOUND-PAGE');
      expect(r.headers['content-security-policy'], p).toBe(SPA_CSP);
      expect((await request(app).head(p)).status, p).toBe(404);
    }
  });

  it.each(['public', ' \tpublic\r\n '])('켜짐(%j): trim 후 정확한 public 만 허용', async (value) => {
    const app = appFor(dist(), GEN_MS + H, { ...hosts, WS_PRODUCT_FEED: value });
    expect((await get(app, `/${T}`)).text).toBe('TYPE-FULL');
    expect((await get(app, `/${T}/feed/wheel.json`)).status).toBe(200);
    expect((await get(app, `/${T}`)).csp).toBe(spaCsp(['ae01.alicdn.com']));
    expect((await get(app, '/vet')).csp).toBe(VET_CSP);
  });

  it.each([null, '{ bad', '"bad"', '{"v":2}'])('켜짐이어도 manifest 없음·bad(%j): 기본 CSP·JSON 404', async (feedManifest) => {
    const app = appFor(dist({ feedManifest }), GEN_MS + H, { ...hosts, WS_PRODUCT_FEED: 'public' });
    expect((await get(app, `/${T}`)).text).toBe('TYPE-DEFAULT');
    for (const p of [`/${T}`, '/nope', `/${T}/feed/wheel.json`]) expect((await get(app, p)).csp).toBe(SPA_CSP);
    expect((await get(app, `/${T}/feed/wheel.json`)).status).toBe(404);
    expect((await get(app, '/vet')).csp).toBe(VET_CSP);
  });

  it('prerender manifest 없는 fallback 도 꺼짐이면 기본 CSP·피드 404', async () => {
    const d = dist();
    rmSync(join(d, 'prerender-manifest.json'));
    const app = appFor(d, GEN_MS + H, hosts);
    expect((await get(app, `/${T}`)).text).toBe('HOME-DEFAULT');
    expect((await get(app, `/${T}`)).csp).toBe(SPA_CSP);
    expect((await get(app, `/${T}/feed/wheel.json`)).status).toBe(404);
    expect((await get(app, '/vet')).csp).toBe(VET_CSP);
  });

  it('허용 밖 호스트는 스위치·manifest 상태와 무관하게 기동 거부', () => {
    for (const value of [undefined, '', 'public']) {
      for (const feedManifest of [undefined, null, '{ bad']) {
        expect(() => appFor(dist({ feedManifest }), GEN_MS + H, {
          WS_PRODUCT_FEED: value, WS_FEED_IMG_HOSTS: 'evil.example',
        })).toThrow(/기동 거부/);
      }
    }
  });

  it('env 옵션 생략 시 process.env 스위치를 사용', async () => {
    const d = dist();
    vi.stubEnv('WS_FEED_IMG_HOSTS', hosts.WS_FEED_IMG_HOSTS);
    for (const [value, body, csp] of [['', 'TYPE-DEFAULT', SPA_CSP], ['public', 'TYPE-FULL', spaCsp(['ae01.alicdn.com'])]]) {
      vi.stubEnv('WS_PRODUCT_FEED', value);
      const app = express();
      mountSpa(app, { clientDist: d, nowMs: () => GEN_MS + H });
      expect((await get(app, `/${T}`)).text).toBe(body);
      expect((await get(app, `/${T}`)).csp).toBe(csp);
    }
  });
});
