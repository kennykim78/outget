// US-018 운영자 지표 — 권한, days 검증, 손계산 값, 세션 키 비노출.
import { randomBytes } from 'node:crypto';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../app.js';
import { signAccess } from '../auth/jwt.js';
import { makeInMemoryRepos } from '../db/repos.js';
import { seoulDate } from '../analytics/events.routes.js';

process.env.JWT_ACCESS_SECRET = randomBytes(32).toString('hex');

const bearer = (role: 'USER' | 'OPERATOR') => `Bearer ${signAccess({ sub: '1', role })}`;
let n = 0;
const row = (sessionKey: string, name: string, sec: number, receivedDate = seoulDate(new Date())) => ({
  id: `e${++n}`,
  name,
  ts: new Date(Date.UTC(2026, 0, 1) + sec * 1000).toISOString(),
  animalTypeId: null,
  props: '{}',
  sessionKey,
  receivedDate,
});

async function setup() {
  const repos = makeInMemoryRepos();
  await repos.event.append([
    row('secret-a', 'species_selected', 0),
    row('secret-a', 'item_checked', 10),
    row('secret-a', 'setup_100_reached', 60),
    row('secret-b', 'species_selected', 0),
    row('secret-b', 'external_product_clicked', 30),
    row('secret-c', 'species_selected', 0),
    row('secret-c', 'item_checked', 90_000), // 24시간 초과 → 중앙값 제외
    row('secret-d', 'item_checked', 1), // species_selected 없음 → 분모 제외
    row('secret-old', 'species_selected', 0, '2000-01-01'),
  ]);
  return createApp(repos);
}

describe('GET /api/admin/metrics', () => {
  it('토큰 없음 401, 운영자 아님 403', async () => {
    const app = await setup();
    expect((await request(app).get('/api/admin/metrics')).status).toBe(401);
    expect((await request(app).get('/api/admin/metrics').set('Authorization', bearer('USER'))).status).toBe(403);
  });

  it('days 범위 밖은 400', async () => {
    const app = await setup();
    for (const q of ['0', '91', 'abc', '1.5', '']) {
      const res = await request(app).get(`/api/admin/metrics?days=${q}`).set('Authorization', bearer('OPERATOR'));
      expect(res.status, q).toBe(400);
    }
  });

  it('집계 수치만 내고 세션 키는 싣지 않는다', async () => {
    const app = await setup();
    const res = await request(app).get('/api/admin/metrics').set('Authorization', bearer('OPERATOR'));
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      days: 30,
      sessions: 4,
      setupCompletion: { numerator: 1, denominator: 3, rate: 1 / 3 },
      supplyAction: { numerator: 1, denominator: 3, rate: 1 / 3 },
      ttfuaMedianMs: 20_000,
    });
    expect(res.text).not.toContain('secret-');
  });
});
