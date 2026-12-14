/* eslint-disable @typescript-eslint/no-explicit-any -- 변이 시험용 느슨한 문서 형 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { hostBindingDigestInput, validateShopsConfig } from '../shops/shops-schema.js';

const shop = (id: string, host: string, file: string) => ({
  shopId: id,
  strictOffer: true, // 신규 몰(비 기존 3몰)은 필수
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
          'TESTA|feed|COUPANG_A|a.json',
          'TESTA|offer|a.example.com',
          'TESTA|shop',
          'TESTA|strictOffer|true',
          'TESTB|feedImage|img.b.example.org',
          'TESTB|feed|COUPANG_A|b.json',
          'TESTB|offer|b.example.org',
          'TESTB|shop',
          'TESTB|strictOffer|true',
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
        s.feed.enabled = true;
        s.disclosure.approvedBy = 'Kenny';
        s.disclosure.approvedAt = '2026-12-11';
      }),
    );
    expect(e).toContain('firstOn');
  });
  it('feed:null + disclosure:null 통과(digest 에 feed|null 줄)', () => {
    const s: any = base();
    s.feed = null;
    s.disclosure = null;
    const r = validateShopsConfig(cfg(s));
    expect(r.ok).toBe(true);
    if (r.ok) expect(hostBindingDigestInput(r.shops)).toBe(['TESTA|feed|null', 'TESTA|offer|a.example.com', 'TESTA|shop', 'TESTA|strictOffer|true'].join('\n'));
  });
  it('offer 만 있는 NAVER 모양(호스트 2개, offer.enabled=true, 승인 없음) 통과', () => {
    const s: any = {
      shopId: 'NAVER',
      displayNameKo: '네이버',
      buttonLabelKo: '네이버에서 보기',
      offer: { enabled: true, hosts: ['search.naver.com', 'smartstore.naver.com'], requirePath: true },
      feed: null,
      disclosure: null,
      firstOn: null,
    };
    expect(validateShopsConfig(cfg(s)).ok).toBe(true);
  });
  it('feed.enabled=false 이면 firstOn null·미승인 고지로 통과', () => {
    const s: any = base();
    s.shopId = 'COUPANG'; // 기존 몰(strictOffer 면제)의 동작
    delete s.strictOffer;
    s.offer.enabled = true;
    expect(validateShopsConfig(cfg(s)).ok).toBe(true);
  });
  it('feed null 이면 enabled 관련 거부 없음(offer.enabled=true, firstOn null)', () => {
    const s: any = base();
    s.shopId = 'COUPANG';
    delete s.strictOffer;
    s.feed = null;
    s.offer.enabled = true;
    const r = validateShopsConfig(cfg(s));
    expect(r.ok).toBe(true);
  });
  it('feed.enabled=true 인데 disclosure null 이면 거부', () => {
    const e = errs(
      mut((s) => {
        s.feed.enabled = true;
        s.disclosure = null;
        s.firstOn = { approvedBy: 'Kenny', approvedAt: '2026-12-11' };
      }),
    );
    expect(e).toContain('disclosure');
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

describe('strictOffer 몰', () => {
  const strict = (f: (s: any) => void = () => {}) => {
    const s: any = base();
    s.feed = null;
    s.disclosure = null;
    s.strictOffer = true;
    f(s);
    return cfg(s);
  };
  it('offer 꺼짐이면 승인 없이 통과, 정규 문자열에 strictOffer|true', () => {
    const r = validateShopsConfig(strict());
    expect(r.ok).toBe(true);
    if (r.ok) expect(hostBindingDigestInput(r.shops)).toContain('TESTA|strictOffer|true');
  });
  it('offer.enabled=true 만 켜면 거부', () => {
    const e = errs(strict((s) => (s.offer.enabled = true)));
    expect(e).toContain('strictOffer');
    expect(e).toContain('disclosure');
    expect(e).toContain('firstOn');
  });
  it('disclosure 만 있고 firstOn 없으면 거부', () => {
    const e = errs(
      strict((s) => {
        s.offer.enabled = true;
        s.disclosure = { ko: '고지', source: '약관', checkedAt: '2026-12-12', approvedBy: 'Kenny', approvedAt: '2026-12-12' };
      }),
    );
    expect(e).toContain('firstOn');
  });
  it('disclosure·firstOn 다 채우면 통과(feed null)', () => {
    const r = validateShopsConfig(
      strict((s) => {
        s.offer.enabled = true;
        s.disclosure = { ko: '고지', source: '약관', checkedAt: '2026-12-12', approvedBy: 'Kenny', approvedAt: '2026-12-12' };
        s.firstOn = { approvedBy: 'Kenny', approvedAt: '2026-12-12' };
      }),
    );
    expect(r.ok).toBe(true);
  });
  it('strictOffer false·없음이면 offer.enabled=true 가 승인 없이 통과(기존 몰 동작)', () => {
    expect(validateShopsConfig(strict((s) => ((s.shopId = 'NAVER'), (s.strictOffer = false), (s.offer.enabled = true)))).ok).toBe(true);
    const s: any = base();
    s.shopId = 'NAVER';
    delete s.strictOffer;
    s.offer.enabled = true;
    expect(validateShopsConfig(cfg(s)).ok).toBe(true);
  });
  it('비 boolean 거부', () => {
    for (const v of ['true', 1, null, 'yes']) expect(errs(strict((s) => (s.strictOffer = v)))).toContain('strictOffer: boolean');
  });
});

describe('disclosure 빈 승인 필드 (피드 꺼짐)', () => {
  it('feed.enabled=true 이면 checkedAt 빈 문자열은 거부', () => {
    const cfg = JSON.parse(readFileSync(new URL('../../affiliate/affiliate-shops.json', import.meta.url), 'utf8'));
    cfg.shops[0].feed.enabled = true;
    cfg.shops[0].firstOn = { approvedBy: 'x', approvedAt: '2026-12-12' };
    const r = validateShopsConfig(cfg);
    expect(r.ok).toBe(false);
  });
  it('실제 affiliate-shops.json 이 스키마를 통과', () => {
    const cfg = JSON.parse(readFileSync(new URL('../../affiliate/affiliate-shops.json', import.meta.url), 'utf8'));
    expect(validateShopsConfig(cfg)).toEqual(expect.objectContaining({ ok: true }));
  });
});
