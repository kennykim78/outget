// 직접 시험이 없던 작은 서버 모듈 — CORS 판정, 세션 쿠키, 이메일 정규화.
import { describe, expect, it } from 'vitest';
import type { Request } from 'express';
import { isSameOrigin, parseAllowedOrigins } from '../middleware/cors.js';
import { clearSessionCookie, readSessionId, serializeSessionCookie } from '../save/cookie.js';
import { EMAIL_MAX, normalizeEmail } from '../save/email.js';

const req = (host: string | undefined, protocol = 'http'): Request =>
  ({ protocol, get: (name: string) => (name === 'host' ? host : undefined) }) as unknown as Request;
const withCookie = (cookie: string | undefined): Request => ({ headers: { cookie } }) as unknown as Request;

describe('cors', () => {
  it('parseAllowedOrigins: 공백·빈 항목을 버린다', () => {
    expect(parseAllowedOrigins(undefined)).toEqual([]);
    expect(parseAllowedOrigins(' https://a.test , ,https://b.test,')).toEqual(['https://a.test', 'https://b.test']);
  });

  it('isSameOrigin: host 와 scheme 이 맞을 때만', () => {
    expect(isSameOrigin(req('a.test'), 'http://a.test')).toBe(true);
    expect(isSameOrigin(req('A.test:8080'), 'http://a.test:8080')).toBe(true);
    // TLS 종단 프록시 뒤
    expect(isSameOrigin(req('a.test', 'http'), 'https://a.test')).toBe(true);
    expect(isSameOrigin(req('a.test', 'https'), 'http://a.test')).toBe(false);
    expect(isSameOrigin(req('a.test'), 'http://b.test')).toBe(false);
    expect(isSameOrigin(req('a.test'), 'http://a.test.evil.test')).toBe(false);
    expect(isSameOrigin(req(undefined), 'http://a.test')).toBe(false);
  });

  it('isSameOrigin: Origin 모양이 아니면 거부', () => {
    for (const bad of ['null', 'a.test', 'http://a.test/', 'http://a.test/path', 'http://user@a.test']) {
      expect(isSameOrigin(req('a.test'), bad), bad).toBe(false);
    }
  });
});

describe('세션 쿠키', () => {
  const sid = 'A'.repeat(43);

  it('속성: HttpOnly·SameSite=Lax·Path=/, Secure 는 요청할 때만', () => {
    expect(serializeSessionCookie(sid, false)).toBe(`ws_sid=${sid}; Max-Age=7776000; Path=/; HttpOnly; SameSite=Lax`);
    expect(serializeSessionCookie(sid, true).endsWith('; Secure')).toBe(true);
    expect(clearSessionCookie(false)).toBe('ws_sid=; Max-Age=0; Path=/; HttpOnly; SameSite=Lax');
  });

  it('readSessionId: ws_sid 만, 형식이 다르면 없음', () => {
    expect(readSessionId(withCookie(`x=1; ws_sid=${sid}; y=2`))).toBe(sid);
    expect(readSessionId(withCookie(`ws_sid_old=${sid}`))).toBeNull();
    expect(readSessionId(withCookie('ws_sid=short'))).toBeNull();
    expect(readSessionId(withCookie(undefined))).toBeNull();
  });
});

describe('normalizeEmail', () => {
  it('trim·NFKC·소문자', () => {
    expect(normalizeEmail('  Ab@Example.COM ')).toBe('ab@example.com');
    expect(normalizeEmail('ａ＠example.com')).toBe('a@example.com');
  });

  it('형식·길이·제어 문자 거부', () => {
    const tail = '@example.com';
    expect(normalizeEmail('a'.repeat(EMAIL_MAX - tail.length) + tail)).not.toBeNull();
    for (const bad of [null, 1, '', 'a@b', 'a b@example.com', 'a@example.com\u0000', 'a'.repeat(EMAIL_MAX - tail.length + 1) + tail]) {
      expect(normalizeEmail(bad), String(bad)).toBeNull();
    }
  });
});
