import { describe, expect, it } from 'vitest';
import { hostBindingDigestInput, validateShopsConfig } from '../shops/shops-schema.js';

const shop = (id: string, host: string, file: string) => ({
  shopId: id,
  displayNameKo: '시험몰',
  buttonLabelKo: '시험몰에서 보기',
  offer: { enabled: false, hosts: [host], requirePath: true },
  feed: { enabled: false, file, linkForm: 'COUPANG_A', imageHosts: [`img.${host}`], imageRehost: false },
  disclosure: { ko: '고지 문구', source: '약관', checkedAt: '2026-12-11', approvedBy: '', approvedAt: '' },
  firstOn: null,
});
const cfg = (...shops: unknown[]) => ({ version: 1, shops });
const base = () => shop('TESTA', 'a.example.com', 'a.json');
const errs = (c: unknown) => {
  const r = validateShopsConfig(c);
  expect(r.ok).toBe(false);
  return r.ok ? [] : r.errors.join('\n');
};
const mut = (f: (s: any) => void) => {
  const s: any = base();
  f(s);
  return cfg(s);
};

describe('shops-schema', () => {
  it('통과: 올바른 설정 + 정규 문자열', () => {
    const r = validateShopsConfig(cfg(base(), shop('TESTB', 'b.example.org', 'b.json')));
    expect(r.ok).toBe(true);
    if (r.ok)
      expect(hostBindingDigestInput(r.shops)).toBe(
        [
          'TESTA|feedImage|img.a.example.com',
          'TESTA|offer|a.example.com',
          'TESTB|feedImage|img.b.example.org',
          'TESTB|offer|b.example.org',
        ].join('\n'),
      );
  });
  it('와일드카드 거부', () => expect(errs(mut((s) => (s.offer.hosts = ['*.example.com'])))).toContain('FQDN'));
  it('http 스킴 거부', () => expect(errs(mut((s) => (s.offer.hosts = ['http://a.example.com'])))).toContain('FQDN'));
  it('포트 거부', () => expect(errs(mut((s) => (s.offer.hosts = ['a.example.com:8080'])))).toContain('FQDN'));
  it('경로 포함 호스트 거부', () => expect(errs(mut((s) => (s.offer.hosts = ['a.example.com/x'])))).toContain('FQDN'));
  it('대문자 호스트 거부', () => expect(errs(mut((s) => (s.offer.hosts = ['A.Example.com'])))).toContain('FQDN'));
  it('한 글자 TLD·IP 거부', () => {
    expect(errs(mut((s) => (s.offer.hosts = ['a.b'])))).toContain('FQDN');
    expect(errs(mut((s) => (s.offer.hosts = ['10.0.0.1'])))).toContain('FQDN');
  });
  it('경로 이탈 file 거부', () => {
    for (const f of ['../x.json', 'a/b.json', 'a\\b.json', 'C:x.json', '/abs.json', '\\\\srv\\x.json', 'a.txt'])
      expect(errs(mut((s) => (s.feed.file = f)))).toContain('feed.file');
  });
  it('imageRehost true 거부', () => expect(errs(mut((s) => (s.feed.imageRehost = true)))).toContain('imageRehost'));
  it('requirePath false 거부', () => expect(errs(mut((s) => (s.offer.requirePath = false)))).toContain('requirePath'));
  it('firstOn 없는 enabled 거부(고지 승인이 있어도)', () => {
    const e = errs(
      mut((s) => {
        s.offer.enabled = true;
        s.disclosure.approvedBy = 'Kenny';
        s.disclosure.approvedAt = '2026-12-11';
      }),
    );
    expect(e).toContain('firstOn');
  });
  it('고지 승인 없는 enabled 거부', () => {
    const e = errs(
      mut((s) => {
        s.feed.enabled = true;
        s.firstOn = { approvedBy: 'Kenny', approvedAt: '2026-12-11' };
      }),
    );
    expect(e).toContain('disclosure');
  });
  it('enabled + 승인 전부 있으면 통과', () => {
    const s: any = base();
    s.offer.enabled = true;
    s.disclosure.approvedBy = 'Kenny';
    s.disclosure.approvedAt = '2026-12-11';
    s.firstOn = { approvedBy: 'Kenny', approvedAt: '2026-12-11' };
    expect(validateShopsConfig(cfg(s)).ok).toBe(true);
  });
  it('중복 shopId 거부', () =>
    expect(errs(cfg(base(), shop('TESTA', 'b.example.org', 'b.json')))).toContain('shopId: 중복'));
  it('중복 호스트 거부(몰 간)', () =>
    expect(errs(cfg(base(), shop('TESTB', 'a.example.com', 'b.json')))).toContain('호스트 중복'));
  it('중복 feed.file 거부', () =>
    expect(errs(cfg(base(), shop('TESTB', 'b.example.org', 'a.json')))).toContain('feed.file: 중복'));
  it('미지 키 거부', () => {
    expect(errs(mut((s) => (s.extra = 1)))).toContain('알 수 없는 키');
    expect(errs({ version: 1, shops: [], x: 1 })).toContain('알 수 없는 키');
  });
  it('정규식·미등록 linkForm 거부', () => {
    expect(errs(mut((s) => (s.feed.linkForm = '^https://a\\.com/.*$')))).toContain('linkForm');
    expect(errs(mut((s) => (s.feed.linkForm = 'OTHER')))).toContain('linkForm');
  });
});
