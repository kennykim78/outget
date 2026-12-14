/* eslint-disable @typescript-eslint/no-explicit-any -- 변이 시험용 느슨한 문서 형 */
// C10-AFF-SHOPS(mjs 독립 구현) — TS 검증기와 같은 판정·같은 정규 문자열·해시 고정·맵 검사 제외.
import { afterAll, describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { hostBindingDigestInput, validateShopsConfig, type ShopConfig } from '../shops/shops-schema.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
type Add = (rule: string, sev: string, file: string, line: number | null, msg: string) => void;
const aff = (await import(pathToFileURL(join(ROOT, 'scripts', 'lib', 'rules-affiliate.mjs')).href)) as {
  SHOPS_FILE: string;
  APPROVED_SHOP_HOST_DIGEST: string;
  shopsProblems: (raw: string, digest?: string) => string[];
  shopsDigestInput: (doc: unknown) => string;
  scanAffiliateSources: (root: string, add: Add, bw?: unknown) => void;
};

const REAL = readFileSync(join(ROOT, aff.SHOPS_FILE), 'utf8');
type Doc = { version: number; shops: Record<string, any>[] };
const real = (): Doc => JSON.parse(REAL);
// 해시는 호스트를 바꾸는 시험에서 걸리지 않게, 변형본의 자기 해시를 승인값으로 넘겨 구조 규칙만 본다.
const digestOf = (d: unknown): string => createHash('sha256').update(aff.shopsDigestInput(d), 'utf8').digest('hex');
const probs = (d: Doc | string): string[] => {
  if (typeof d === 'string') return aff.shopsProblems(d);
  let h = '';
  try {
    h = digestOf(d);
  } catch {
    /* 구조가 깨진 문서 */
  }
  return aff.shopsProblems(JSON.stringify(d), h);
};
const mut = (f: (d: Doc) => void): string[] => {
  const d = real();
  f(d);
  return probs(d);
};

const temps: string[] = [];
afterAll(() => {
  for (const d of temps) rmSync(d, { recursive: true, force: true });
});
// anchor: 저장소 앵커(server/src/index.ts) 존재 여부. schema: shops-schema.ts 존재 여부(기본 앵커와 함께).
function tree(files: Record<string, string>, anchor = true, schema = anchor): string {
  const root = mkdtempSync(join(tmpdir(), 'ws-shops-'));
  temps.push(root);
  if (anchor) {
    mkdirSync(join(root, 'server', 'src'), { recursive: true });
    writeFileSync(join(root, 'server', 'src', 'index.ts'), '// anchor\n');
    mkdirSync(join(root, 'scripts'), { recursive: true });
    writeFileSync(join(root, 'scripts', 'prerender.mjs'), '// anchor\n');
  }
  if (schema) {
    mkdirSync(join(root, 'server', 'src', 'shops'), { recursive: true });
    writeFileSync(join(root, 'server', 'src', 'shops', 'shops-schema.ts'), '// anchor\n');
  }
  for (const [rel, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, rel)), { recursive: true });
    writeFileSync(join(root, rel), text);
  }
  return root;
}
const scan = (root: string): { rule: string; msg: string }[] => {
  const out: { rule: string; msg: string }[] = [];
  aff.scanAffiliateSources(root, (rule, sev, _f, _l, msg) => {
    if (sev === 'FAIL') out.push({ rule, msg });
  });
  return out;
};

describe('C10-AFF-SHOPS 실제 설정', () => {
  it('실제 JSON 통과', () => expect(probs(REAL)).toEqual([]));
  it('BOM·CRLF 는 정규화 후 통과', () => expect(probs('﻿' + REAL.replace(/\n/g, '\r\n'))).toEqual([]));
  it('TS 검증기도 통과', () => expect(validateShopsConfig(real()).ok).toBe(true));
  it('mjs 정규 문자열 = TS hostBindingDigestInput, sha256 = 상수', () => {
    const v = validateShopsConfig(real());
    if (!v.ok) throw new Error('invalid');
    const ts = hostBindingDigestInput(v.shops as ShopConfig[]);
    expect(aff.shopsDigestInput(real())).toBe(ts);
    expect(createHash('sha256').update(ts, 'utf8').digest('hex')).toBe(aff.APPROVED_SHOP_HOST_DIGEST);
  });
});

describe('C10-AFF-SHOPS 거부', () => {
  const hostCases: [string, string][] = [
    ['와일드카드', '*.coupang.com'],
    ['http 스킴', 'http://www.coupang.com'],
    ['포트', 'www.coupang.com:8080'],
    ['경로', 'www.coupang.com/x'],
    ['공백', 'www.coupang.com '],
    ['IP', '127.0.0.1'],
    ['대문자', 'WWW.coupang.com'],
  ];
  for (const [name, h] of hostCases)
    it(`호스트 ${name}`, () => expect(mut((d) => (d.shops[0].offer.hosts = [h])).length).toBeGreaterThan(0));
  for (const f of ['../x.json', 'a/b.json', 'a\\b.json', '/abs.json', 'C:x.json', '\\\\srv\\x.json', '.hidden.json', 'x.txt'])
    it(`feed.file ${f}`, () => expect(mut((d) => (d.shops[0].feed.file = f)).length).toBeGreaterThan(0));
  it('imageRehost true', () => expect(mut((d) => (d.shops[2].feed.imageRehost = true)).length).toBeGreaterThan(0));
  it('requirePath false', () => expect(mut((d) => (d.shops[1].offer.requirePath = false)).length).toBeGreaterThan(0));
  it('linkForm 미지', () => expect(mut((d) => (d.shops[0].feed.linkForm = 'X')).length).toBeGreaterThan(0));
  it('feed.enabled 인데 firstOn 없음', () => {
    const p = mut((d) => {
      d.shops[0].feed.enabled = true;
      d.shops[0].disclosure = { ko: 'k', source: 's', checkedAt: '2026-12-01', approvedBy: 'a', approvedAt: '2026-12-01' };
    });
    expect(p.some((m) => m.includes('firstOn'))).toBe(true);
  });
  it('feed.enabled 인데 disclosure 승인 필드 빈 문자열', () => {
    const p = mut((d) => {
      d.shops[0].feed.enabled = true;
      d.shops[0].firstOn = { approvedBy: 'a', approvedAt: '2026-12-01' };
    });
    expect(p.some((m) => m.includes('disclosure'))).toBe(true);
  });
  it('feed 꺼짐이면 disclosure 빈 승인 필드 허용', () => expect(probs(REAL)).toEqual([]));
  it('호스트 중복(몰 사이)', () => expect(mut((d) => d.shops[1].offer.hosts.push('www.coupang.com')).some((m) => m.includes('중복'))).toBe(true));
  it('shopId 중복', () => expect(mut((d) => (d.shops[1].shopId = 'COUPANG')).some((m) => m.includes('중복'))).toBe(true));
  it('feed.file 중복', () => expect(mut((d) => (d.shops[2].feed.file = 'coupang.json')).some((m) => m.includes('중복'))).toBe(true));
  it('미지 키', () => expect(mut((d) => (d.shops[0].extra = 1)).some((m) => m.includes('알 수 없는 키'))).toBe(true));
  it('JSON 깨짐', () => expect(probs('{ "version": 1,').some((m) => m.includes('JSON 파싱 실패'))).toBe(true));
  it('해시 불일치(호스트 하나 추가)', () => {
    const d = real();
    d.shops[1].offer.hosts.push('m.naver.com');
    const p = aff.shopsProblems(JSON.stringify(d));
    expect(p.length).toBe(1);
    expect(p[0]).toContain('승인 해시 갱신은 총괄 승인 필요');
  });
});

describe('트리 검사 — 맵 검사 제외·누락', () => {
  it('affiliate-shops.json 은 C10-AFF-FIELD 에 안 걸린다', () => {
    expect(scan(tree({ [aff.SHOPS_FILE]: REAL }))).toEqual([]);
  });
  it('다른 이름 server/affiliate/foo.json 은 여전히 걸린다', () => {
    const r = scan(tree({ [aff.SHOPS_FILE]: REAL, 'server/affiliate/foo.json': '{}' }));
    expect(r.some((x) => x.rule === 'C10-AFF-FIELD')).toBe(true);
  });
  it('affiliate-shops2.json 같은 변형 이름도 걸린다', () => {
    const r = scan(tree({ [aff.SHOPS_FILE]: REAL, 'server/affiliate/affiliate-shops2.json': REAL }));
    expect(r.some((x) => x.rule === 'C10-AFF-FIELD')).toBe(true);
  });
  it('규칙이 켜진 트리(앵커 있음)에서 설정 파일 누락은 FAIL', () => {
    expect(scan(tree({})).some((x) => x.rule === 'C10-AFF-SHOPS' && x.msg.includes('설정 파일이 없다'))).toBe(true);
  });
  it('앵커 있고 검증기·설정 둘 다 없음 → 각각 별도 FAIL', () => {
    const r = scan(tree({}, true, false)).filter((x) => x.rule === 'C10-AFF-SHOPS');
    expect(r.some((x) => x.msg.includes('검증기 파일이 없다'))).toBe(true);
    expect(r.some((x) => x.msg.includes('설정 파일이 없다'))).toBe(true);
  });
  it('앵커 있고 설정만 있고 검증기 없음 → FAIL', () => {
    const r = scan(tree({ [aff.SHOPS_FILE]: REAL }, true, false));
    expect(r.some((x) => x.msg.includes('검증기 파일이 없다'))).toBe(true);
  });
  it('prerender.mjs·ci.yml 앵커만 있어도 필수, Dockerfile 만으로는 앵커 아님(C7 픽스처가 만든다)', () => {
    const root = tree({ 'scripts/prerender.mjs': '// p\n' }, false, false);
    const ci = tree({ '.github/workflows/ci.yml': 'a: 1\n' }, false, false);
    expect(scan(ci).filter((x) => x.rule === 'C10-AFF-SHOPS').length).toBe(2);
    expect(scan(tree({ Dockerfile: '# d\n' }, false, false)).filter((x) => x.rule === 'C10-AFF-SHOPS').length).toBe(0);
    expect(scan(root).filter((x) => x.rule === 'C10-AFF-SHOPS').length).toBe(2);
  });
  it('앵커 없는 축소 트리는 무관', () => {
    expect(scan(tree({}, false))).toEqual([]);
  });
  it('server/affiliate 하위 폴더(빈 폴더) 거부', () => {
    const root = tree({ [aff.SHOPS_FILE]: REAL });
    mkdirSync(join(root, 'server', 'affiliate', 'sub'), { recursive: true });
    expect(scan(root).some((x) => x.rule === 'C10-AFF-FIELD' && x.msg.includes('하위 폴더'))).toBe(true);
  });
  it('server/affiliate 심볼릭 링크 거부(권한 없으면 건너뜀)', () => {
    const root = tree({ [aff.SHOPS_FILE]: REAL });
    try {
      symlinkSync(join(root, aff.SHOPS_FILE), join(root, 'server', 'affiliate', 'foo.json'));
    } catch {
      console.warn('심볼릭 링크 생성 불가 — 시험 건너뜀');
      return;
    }
    expect(scan(root).some((x) => x.rule === 'C10-AFF-FIELD' && x.msg.includes('심볼릭'))).toBe(true);
  });
  it('트리의 깨진 JSON·해시 불일치는 C10-AFF-SHOPS FAIL', () => {
    expect(scan(tree({ [aff.SHOPS_FILE]: '{' })).some((x) => x.rule === 'C10-AFF-SHOPS')).toBe(true);
    const d = real();
    d.shops[1].offer.hosts.push('m.naver.com');
    expect(scan(tree({ [aff.SHOPS_FILE]: JSON.stringify(d) })).some((x) => x.rule === 'C10-AFF-SHOPS')).toBe(true);
  });
});

describe('C10-AFF-SHOPS 기본 승인 해시로 대응 변경 거부', () => {
  const withDefault = (f: (d: Doc) => void): string[] => {
    const d = real();
    f(d);
    return aff.shopsProblems(JSON.stringify(d));
  };
  const hashFail = (p: string[]) => expect(p.some((m) => m.includes('해시 불일치'))).toBe(true);
  it('원본은 통과', () => expect(aff.shopsProblems(REAL)).toEqual([]));
  it('COUPANG linkForm 변경', () => hashFail(withDefault((d) => (d.shops[0].feed.linkForm = 'ALIEXPRESS_SELECT'))));
  it('쿠팡·알리 feed.file 맞바꿈', () =>
    hashFail(
      withDefault((d) => {
        const a = d.shops[0].feed.file;
        d.shops[0].feed.file = d.shops[2].feed.file;
        d.shops[2].feed.file = a;
      }),
    ));
  it('호스트 빈 새 몰 추가', () =>
    hashFail(
      withDefault((d) =>
        d.shops.push({
          shopId: 'NEWSHOP',
          strictOffer: true,
          displayNameKo: '새',
          buttonLabelKo: '새',
          offer: { enabled: false, hosts: [], requirePath: true },
          feed: null,
          disclosure: null,
          firstOn: null,
        }),
      ),
    ));
  it('COUPANG feed 를 null 로', () => hashFail(withDefault((d) => (d.shops[0].feed = null))));
});

describe('C10-AFF-SHOPS TEMU(둘째 몰, offer 꺼짐)', () => {
  const temu = () => real().shops.find((s) => s.shopId === 'TEMU')!;
  it('TEMU 항목이 스키마·mjs 통과, offer 꺼짐·피드 없음', () => {
    const t = temu();
    expect(t.offer).toEqual({ enabled: false, hosts: ['www.temu.com'], requirePath: true });
    expect(t.feed).toBeNull();
    expect(t.disclosure).toBeNull();
    expect(t.firstOn).toBeNull();
    expect(validateShopsConfig(real()).ok).toBe(true);
    expect(aff.shopsProblems(REAL)).toEqual([]);
  });
  for (const h of ['temu.com.evil.com', '*.temu.com', 'temu.*', 'evil-www.temu.com.evil.com'])
    it(`호스트 ${h} 는 거부(구조 또는 해시 — www.temu.com 정확 일치만 통과)`, () => {
      const d = real();
      d.shops.find((s) => s.shopId === 'TEMU')!.offer.hosts = [h];
      const p = aff.shopsProblems(JSON.stringify(d));
      expect(p.length).toBeGreaterThan(0);
    });
  it('와일드카드 호스트는 구조 검사에서도 거부', () => expect(mut((d) => (d.shops[3].offer.hosts = ['*.temu.com'])).length).toBeGreaterThan(0));
  it('TEMU 호스트가 다른 몰과 겹치면 거부', () => expect(mut((d) => d.shops[3].offer.hosts.push('www.coupang.com')).some((m) => m.includes('중복'))).toBe(true));
});

describe('C10-AFF-SHOPS strictOffer(TEMU)', () => {
  const withDefault = (f: (d: Doc) => void): string[] => {
    const d = real();
    f(d);
    return aff.shopsProblems(JSON.stringify(d));
  };
  const tm = (d: Doc) => d.shops.find((s) => s.shopId === 'TEMU')!;
  it('TEMU strictOffer=true, 기존 3몰은 키 없음', () => {
    expect(tm(real()).strictOffer).toBe(true);
    for (const s of real().shops.filter((x) => x.shopId !== 'TEMU')) expect(Object.hasOwn(s, 'strictOffer')).toBe(false);
  });
  it('TEMU offer.enabled=true 만 켜면 거부(구조 규칙)', () => {
    const p = mut((d) => (tm(d).offer.enabled = true));
    expect(p.some((m) => m.includes('strictOffer'))).toBe(true);
  });
  it('disclosure·firstOn 다 채우면 구조 통과(feed null 유지)', () => {
    const p = mut((d) => {
      const t = tm(d);
      t.offer.enabled = true;
      t.disclosure = { ko: '고지', source: '약관', checkedAt: '2026-12-12', approvedBy: 'Kenny', approvedAt: '2026-12-12' };
      t.firstOn = { approvedBy: 'Kenny', approvedAt: '2026-12-12' };
    });
    expect(p).toEqual([]);
  });
  it('TS·mjs 판정 일치(켜기만 / 다 채움)', () => {
    const a = real();
    tm(a).offer.enabled = true;
    expect(validateShopsConfig(a).ok).toBe(false);
    expect(aff.shopsProblems(JSON.stringify(a), digestOf(a)).length).toBeGreaterThan(0);
    tm(a).disclosure = { ko: '고지', source: '약관', checkedAt: '2026-12-12', approvedBy: 'Kenny', approvedAt: '2026-12-12' };
    tm(a).firstOn = { approvedBy: 'Kenny', approvedAt: '2026-12-12' };
    expect(validateShopsConfig(a).ok).toBe(true);
    expect(aff.shopsProblems(JSON.stringify(a), digestOf(a))).toEqual([]);
  });
  const newShopMsg = (p: string[]) => expect(p.some((m) => m.includes('신규 몰'))).toBe(true);
  it('TEMU strictOffer 를 지우면 신규 몰 규칙 거부(TS·mjs)', () => {
    const d = real();
    delete tm(d).strictOffer;
    newShopMsg(aff.shopsProblems(JSON.stringify(d), digestOf(d)));
    expect(validateShopsConfig(d).ok).toBe(false);
  });
  it('TEMU strictOffer=false 명시도 신규 몰 규칙 거부(TS·mjs)', () => {
    const d = real();
    tm(d).strictOffer = false;
    newShopMsg(aff.shopsProblems(JSON.stringify(d), digestOf(d)));
    expect(validateShopsConfig(d).ok).toBe(false);
  });
  it('strictOffer 변경은 어떻게든 통과 못 함(해시 또는 신규 몰 규칙)', () => {
    expect(withDefault((d) => delete tm(d).strictOffer).length).toBeGreaterThan(0);
    expect(withDefault((d) => (tm(d).strictOffer = false)).length).toBeGreaterThan(0);
  });
  it('새 몰(NEWSHOP) 추가 시 strictOffer 없으면 거부, true 면 통과', () => {
    const mk = (strict: boolean | undefined) => {
      const d = real();
      const n = JSON.parse(JSON.stringify(tm(d)));
      n.shopId = 'NEWSHOP';
      n.offer.hosts = ['www.newshop.com'];
      if (strict === undefined) delete n.strictOffer;
      else n.strictOffer = strict;
      d.shops.push(n);
      return d;
    };
    for (const v of [undefined, false] as const) {
      const d = mk(v);
      newShopMsg(aff.shopsProblems(JSON.stringify(d), digestOf(d)));
      expect(validateShopsConfig(d).ok).toBe(false);
    }
    const ok = mk(true);
    expect(aff.shopsProblems(JSON.stringify(ok), digestOf(ok))).toEqual([]);
    expect(validateShopsConfig(ok).ok).toBe(true);
  });
  describe('strictOffer ON 문서 필드 하나씩 누락·변형 — TS·mjs 판정 일치', () => {
    const fullOn = (): Doc => {
      const d = real();
      const t = tm(d);
      t.offer.enabled = true;
      t.disclosure = { ko: '고지', source: '약관', checkedAt: '2026-12-12', approvedBy: 'Kenny', approvedAt: '2026-12-12' };
      t.firstOn = { approvedBy: 'Kenny', approvedAt: '2026-12-12' };
      return d;
    };
    const cases: Array<[string, (t: any) => void]> = [];
    for (const k of ['ko', 'source', 'checkedAt', 'approvedBy', 'approvedAt'])
      for (const [n, v] of [['빈 문자열', ''], ['공백', '  '], ['비문자열', 7], ['null', null]] as const)
        cases.push([`disclosure.${k}=${n}`, (t) => (t.disclosure[k] = v)]);
    for (const k of ['checkedAt', 'approvedAt']) for (const v of ['2026-13-40', '2026-02-30', '12/12/2026']) cases.push([`disclosure.${k}=${v}`, (t) => (t.disclosure[k] = v)]);
    for (const k of ['approvedBy', 'approvedAt'])
      for (const [n, v] of [['빈 문자열', ''], ['공백', '  '], ['비문자열', 7], ['잘못된 날짜', '2026-02-30']] as const)
        if (!(k === 'approvedBy' && n === '잘못된 날짜')) cases.push([`firstOn.${k}=${n}`, (t) => (t.firstOn[k] = v)]);
    cases.push(['disclosure=null', (t) => (t.disclosure = null)], ['firstOn=null', (t) => (t.firstOn = null)]);
    it('기준 문서는 통과', () => {
      const d = fullOn();
      expect(aff.shopsProblems(JSON.stringify(d), digestOf(d))).toEqual([]);
      expect(validateShopsConfig(d).ok).toBe(true);
    });
    for (const [name, f] of cases)
      it(`${name} 거부`, () => {
        const d = fullOn();
        f(tm(d));
        expect(aff.shopsProblems(JSON.stringify(d), digestOf(d)).length).toBeGreaterThan(0);
        expect(validateShopsConfig(d).ok).toBe(false);
      });
  });
  it('기존 몰에 strictOffer=true 를 붙이면 정규 문자열이 달라지고(해시 변경) 승인 없는 offer 는 구조 거부', () => {
    const d = real();
    d.shops[0].strictOffer = true;
    expect(aff.shopsDigestInput(d)).not.toBe(aff.shopsDigestInput(real()));
    expect(aff.shopsProblems(JSON.stringify(d)).length).toBeGreaterThan(0);
  });
  it('기존 몰 strictOffer=false 명시는 없음과 같은 정규 문자열', () => {
    const a = real();
    const b = real();
    b.shops[0].strictOffer = false;
    expect(aff.shopsDigestInput(b)).toBe(aff.shopsDigestInput(a));
  });
  it('기존 3몰 판정 불변: 원본 통과, offer.enabled 켠 상태 그대로 통과', () => {
    expect(aff.shopsProblems(REAL)).toEqual([]);
    for (const id of ['COUPANG', 'NAVER', 'ALIEXPRESS']) expect(real().shops.find((s) => s.shopId === id)!.offer.enabled).toBe(true);
  });
  for (const v of ['true', 1, null, 'yes'])
    it(`비 boolean strictOffer ${JSON.stringify(v)} 거부`, () => {
      expect(mut((d) => (tm(d).strictOffer = v)).some((m) => m.includes('strictOffer: boolean'))).toBe(true);
      const d = real();
      tm(d).strictOffer = v;
      expect(validateShopsConfig(d).ok).toBe(false);
    });
});

describe('C10-AFF-SHOPS 중복 키 원문', () => {
  const dupMsg = (p: string[]) => expect(p.some((m) => m.includes('중복 키'))).toBe(true);
  it('중복 version', () => dupMsg(aff.shopsProblems(REAL.replace('"version": 1,', '"version": 2, "version": 1,'))));
  it('중복 hosts', () =>
    dupMsg(aff.shopsProblems(REAL.replace('"hosts": ["www.coupang.com"],', '"hosts": ["evil.example.com"], "hosts": ["www.coupang.com"],'))));
  it('중복 feed', () => dupMsg(aff.shopsProblems(REAL.replace('"feed": null,', '"feed": {"enabled": true}, "feed": null,'))));
  it('이스케이프로 같아지는 키', () => dupMsg(aff.shopsProblems(REAL.replace('"version": 1,', '"version": 1, "vers\\u0069on": 1,'))));
});

describe('날짜·feed.file TS/mjs 같은 판정', () => {
  const both = (approvedAt: string): [boolean, boolean] => {
    const d = real();
    d.shops[0].feed.enabled = true;
    d.shops[0].disclosure = { ko: 'k', source: 's', checkedAt: '2026-12-01', approvedBy: 'a', approvedAt: '2026-12-01' };
    d.shops[0].firstOn = { approvedBy: 'a', approvedAt };
    return [validateShopsConfig(d).ok, aff.shopsProblems(JSON.stringify(d), digestOf(d)).length === 0];
  };
  for (const [date, ok] of [
    ['0099-12-12', false],
    ['0000-02-29', false],
    ['1999-12-31', false],
    ['2101-01-01', false],
    ['2024-02-29', true],
    ['2023-02-29', false],
    ['2000-01-01', true],
    ['2100-12-31', true],
  ] as [string, boolean][])
    it(`firstOn.approvedAt ${date} → ${ok}`, () => expect(both(date)).toEqual([ok, ok]));
  it('feed.file 대문자·중복(대소문자 무시) 거부, 양쪽 동일', () => {
    for (const f of ['COUPANG.json', 'Aliexpress.json']) {
      const d = real();
      d.shops[2].feed.file = f;
      expect(validateShopsConfig(d).ok).toBe(false);
      expect(probs(d).length).toBeGreaterThan(0);
    }
  });
});
