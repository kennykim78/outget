// bcryptjs 판 올림: 2.4.3 이 만든 저장 해시($2a$)가 계속 검증되고, 새 해시($2b$)도 왕복된다.
import { describe, expect, it } from 'vitest';
import { DUMMY_PASSWORD_HASH, hashPassword, verifyPassword } from '../auth/user.repo.js';

// bcryptjs 2.4.3 hashSync('legacy-test-password', 10) — 시험 전용 값.
const LEGACY = '$2a$10$XFyFVYMJGE11/P4sbTkN.uhXqjag5aeCQAjB1wzD7DmjKHWmqvaoK';

describe('bcrypt 저장 해시 호환', () => {
  it('2.4.3 해시를 검증한다', async () => {
    expect(await verifyPassword('legacy-test-password', LEGACY)).toBe(true);
    expect(await verifyPassword('wrong-password', LEGACY)).toBe(false);
  });
  it('새 해시 왕복 · 더미 해시 비교는 예외 없이 false', async () => {
    expect(await verifyPassword('legacy-test-password', await hashPassword('legacy-test-password'))).toBe(true);
    expect(await verifyPassword('anything', DUMMY_PASSWORD_HASH)).toBe(false);
  });
});
