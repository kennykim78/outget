// Public endpoint hardening (security audit 12/18): mail flood limits and error statuses.
import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../app.js';
import { makeInMemoryRepos } from '../db/repos.js';
import type { MailMessage, MailTransport } from '../save/mail.js';
import { emailThrottleKey, normalizeEmail } from '../save/email.js';

function setup(magicMails?: number) {
  const sent: MailMessage[] = [];
  const state = { fail: false };
  const transport: MailTransport = {
    async send(m) {
      if (state.fail) throw new Error('down');
      sent.push(m);
    },
  };
  const app = createApp(makeInMemoryRepos(), {
    save: { config: { publicOrigin: 'https://withsmall.test', transport, secureCookie: false } },
    ...(magicMails === undefined ? {} : { dailyCaps: { magicMails } }),
  });
  const ask = (email: string) => request(app).post('/auth/magic/request').send({ email, entry: 'home' });
  return { app, sent, state, ask };
}

describe('magic-link mail limits', () => {
  it('counts +tag and gmail dot variants as one inbox', async () => {
    const { ask, sent } = setup();
    for (const e of ['victim@gmail.com', 'victim+1@gmail.com', 'vic.tim+2@gmail.com']) expect((await ask(e)).status).toBe(202);
    expect((await ask('v.ictim@googlemail.com')).status).toBe(429);
    expect(sent.map((m) => m.to)).toEqual(['victim@gmail.com', 'victim+1@gmail.com', 'vic.tim+2@gmail.com']);
  });

  it('keeps dots significant outside gmail', () => {
    expect(emailThrottleKey('a.b+x@example.com')).toBe('a.b@example.com');
    expect(emailThrottleKey('+x@example.com')).toBe('+x@example.com');
  });

  it('stops at the daily cap; a failed send does not use it up', async () => {
    const { ask, sent, state } = setup(2);
    state.fail = true;
    expect((await ask('a@example.com')).status).toBe(503);
    state.fail = false;
    expect((await ask('b@example.com')).status).toBe(202);
    expect((await ask('c@example.com')).status).toBe(202);
    expect((await ask('d@example.com')).status).toBe(429);
    expect(sent).toHaveLength(2);
  });

  it('rejects address-list and display-name characters', () => {
    for (const bad of ['x<v@example.com>', 'a@example.com,b', 'a;b@example.com', '"a"@example.com', 'a(b)@example.com'])
      expect(normalizeEmail(bad)).toBeNull();
    expect(normalizeEmail("o'neil+tag@example.co.kr")).toBe("o'neil+tag@example.co.kr");
  });
});

describe('error statuses', () => {
  it('malformed percent-encoding in a route param is 400, not 500', async () => {
    const res = await request(setup().app).get('/api/vets/%E0');
    expect(res.status).toBe(400);
  });

  it('unmatched routes answer JSON 404 without the framework page', async () => {
    const { app } = setup();
    for (const res of [await request(app).get('/api/nope'), await request(app).put('/nope')]) {
      expect(res.status).toBe(404);
      expect(res.body).toEqual({ error: 'not_found' });
    }
  });
});
