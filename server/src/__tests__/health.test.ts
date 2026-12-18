// /health 는 DB 까지 확인한다 — DB 를 못 읽는 컨테이너가 healthy 로 남지 않게.
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../app.js';

describe('GET /health', () => {
  it('DB 확인 성공(또는 미지정) → 200 ok', async () => {
    for (const app of [createApp(), createApp(undefined, { dbPing: async () => 1 })]) {
      const res = await request(app).get('/health');
      expect([res.status, res.body]).toEqual([200, { ok: true }]);
    }
  });

  it('DB 확인 실패 → 503, 오류 내용은 응답에 싣지 않음', async () => {
    const app = createApp(undefined, {
      dbPing: async () => {
        throw new Error('SQLITE_CANTOPEN /data/prod.db');
      },
    });
    const res = await request(app).get('/health');
    expect([res.status, res.body]).toEqual([503, { ok: false }]);
  });
});
