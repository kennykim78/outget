// express-rate-limit 8: 앱 리미터가 설정 검증 경고(ERR_ERL_*) 없이 만들어지고 요청을 처리한다.
import express from 'express';
import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { makeLimiter } from '../middleware/rate-limit.js';

afterEach(() => vi.restoreAllMocks());

describe('rate-limit v8', () => {
  it('검증 경고 0 · 초과 시 429', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const app = express();
    app.use(makeLimiter({ windowMs: 60_000, limit: 1 }, true));
    app.get('/', (_req, res) => void res.send('ok'));
    expect((await request(app).get('/')).status).toBe(200);
    expect((await request(app).get('/')).status).toBe(429);
    expect([...error.mock.calls, ...warn.mock.calls].map(String)).toEqual([]);
  });
});
