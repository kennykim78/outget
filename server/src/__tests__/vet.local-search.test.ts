import { afterEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { createApp } from '../app.js';
import { NaverLocalTransport, transportFromEnv, type RawLocalItem, type VetSearchTransport } from '../vet/local-search.js';

process.env.JWT_ACCESS_SECRET ??= 'test-access-secret-do-not-use-in-prod-0000';
process.env.JWT_REFRESH_SECRET ??= 'test-refresh-secret-do-not-use-in-prod-000';

const ITEMS: RawLocalItem[] = [
  { title: '<b>마포</b> 동물병원', link: 'https://example.com/a', telephone: '02-123-4567', address: '서울 마포구 길 1', roadAddress: '서울 마포구 도로 2' },
  { title: '가게', link: 'javascript:alert(1)', telephone: '', address: '서울 마포구 길 3', roadAddress: '' },
  ...Array.from({ length: 6 }, (_, i) => ({ title: `더미${i}`, address: 'x', roadAddress: 'y' })),
];

function fake(items: RawLocalItem[] = ITEMS) {
  const seen: string[] = [];
  const t: VetSearchTransport = {
    search: (q) => {
      seen.push(q);
      return Promise.resolve(items);
    },
  };
  return { t, seen };
}

afterEach(() => vi.restoreAllMocks());

describe('K6 GET /api/vet/search', () => {
  it('ok: 최대 5건·사실 필드만·no-store, 태그 제거·http(s) 링크만', async () => {
    const { t, seen } = fake();
    const app = createApp(undefined, { vetSearch: { transport: t } });
    const res = await request(app).get('/api/vet/search').query({ q: '서울 마포구', kind: 'hospital' });
    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.body.enabled).toBe(true);
    expect(res.body.results).toHaveLength(5);
    expect(res.body.results[0]).toEqual({
      name: '마포 동물병원',
      address: '서울 마포구 길 1',
      roadAddress: '서울 마포구 도로 2',
      tel: '02-123-4567',
      link: 'https://example.com/a',
      mapUrl: expect.stringMatching(/^https:\/\/map\.naver\.com\/p\/search\//),
    });
    expect(res.body.results[1]).not.toHaveProperty('link');
    expect(res.body.results[1]).not.toHaveProperty('tel');
    expect(JSON.stringify(res.body)).not.toMatch(/진료 가능|추천/);
    expect(seen).toHaveLength(1);
    expect(seen[0]).toContain('서울 마포구');
  });

  it('shop 종류도 받는다', async () => {
    const { t, seen } = fake([]);
    const app = createApp(undefined, { vetSearch: { transport: t } });
    const res = await request(app).get('/api/vet/search').query({ q: '부산', kind: 'shop' });
    expect(res.body).toEqual({ enabled: true, results: [] });
    expect(seen[0]).toContain('부산');
  });

  it('키 없음: 호출 0 · {enabled:false}', async () => {
    const { t, seen } = fake();
    const app = createApp(undefined, { vetSearch: { transport: null } });
    const res = await request(app).get('/api/vet/search').query({ q: '서울' });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ enabled: false });
    expect(res.headers['cache-control']).toBe('no-store');
    expect(seen).toEqual([]);
    expect(t).toBeDefined();
  });

  it('transportFromEnv: 두 키가 모두 있을 때만 활성(값은 보지 않음)', () => {
    expect(transportFromEnv({})).toBeNull();
    expect(transportFromEnv({ NAVER_SEARCH_CLIENT_ID: 'a' })).toBeNull();
    expect(transportFromEnv({ NAVER_SEARCH_CLIENT_ID: 'a', NAVER_SEARCH_CLIENT_SECRET: ' ' })).toBeNull();
    expect(transportFromEnv({ NAVER_SEARCH_CLIENT_ID: 'a', NAVER_SEARCH_CLIENT_SECRET: 'b' })).toBeInstanceOf(NaverLocalTransport);
  });

  it('NaverLocalTransport: 주입 fetch 로 오픈API 형식 호출(네트워크 0)', async () => {
    const f = vi.fn().mockResolvedValue({ ok: true, json: () => Promise.resolve({ items: [{ title: 'a' }] }) });
    const t = new NaverLocalTransport('id', 'sec', f as unknown as typeof fetch);
    await expect(t.search('서울 병원')).resolves.toEqual([{ title: 'a' }]);
    const [url, init] = f.mock.calls[0] as [string, { headers: Record<string, string> }];
    expect(url).toMatch(/^https:\/\/openapi\.naver\.com\/v1\/search\/local\.json\?query=/);
    expect(Object.keys(init.headers)).toEqual(['X-Naver-Client-Id', 'X-Naver-Client-Secret']);
    const bad = new NaverLocalTransport('id', 'sec', vi.fn().mockResolvedValue({ ok: false, status: 500 }) as unknown as typeof fetch);
    await expect(bad.search('x')).rejects.toThrow();
  });

  it('업스트림 실패는 502, q 는 응답에 되돌리지 않는다', async () => {
    const t: VetSearchTransport = { search: () => Promise.reject(new Error('boom')) };
    const app = createApp(undefined, { vetSearch: { transport: t } });
    const res = await request(app).get('/api/vet/search').query({ q: '비밀지역' });
    expect(res.status).toBe(502);
    expect(JSON.stringify(res.body)).not.toContain('비밀지역');
  });

  it.each([
    ['빈 q', {}],
    ['빈 문자열', { q: '   ' }],
    ['31자', { q: '가'.repeat(31) }],
    ['특수문자', { q: '서울<script>' }],
    ['따옴표', { q: "서울'--" }],
    ['잘못된 kind', { q: '서울', kind: 'vet' }],
  ])('잘못된 입력 400: %s', async (_n, query) => {
    const { t, seen } = fake();
    const app = createApp(undefined, { vetSearch: { transport: t } });
    const res = await request(app).get('/api/vet/search').query(query);
    expect(res.status).toBe(400);
    expect(seen).toEqual([]);
  });

  it('rate-limit: 분당 20 초과 시 429', async () => {
    const { t } = fake([]);
    const app = createApp(undefined, { rateLimits: true, vetSearch: { transport: t } });
    const codes: number[] = [];
    for (let i = 0; i < 22; i++) codes.push((await request(app).get('/api/vet/search').query({ q: '서울' })).status);
    expect(codes.slice(0, 20).every((c) => c === 200)).toBe(true);
    expect(codes.slice(20)).toEqual([429, 429]);
  });

  it('로그 마스킹: 요청 처리 중 콘솔 출력 0(q 값 비노출)', async () => {
    const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((m) => vi.spyOn(console, m).mockImplementation(() => undefined));
    const { t } = fake();
    const app = createApp(undefined, { vetSearch: { transport: t } });
    await request(app).get('/api/vet/search').query({ q: '비밀지역마크' });
    await request(app).get('/api/vet/search').query({ q: '<bad>비밀지역마크' });
    const written = spies.flatMap((s) => s.mock.calls.map((c) => c.map(String).join(' ')));
    expect(written).toEqual([]);
  });
});
