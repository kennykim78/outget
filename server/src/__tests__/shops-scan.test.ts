// C10-AFF-SHOPS(mjs 독립 구현) — TS 검증기와 같은 판정·같은 정규 문자열·해시 고정·맵 검사 제외.
import { afterAll, describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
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
function tree(files: Record<string, string>, anchor = true): string {
  const root = mkdtempSync(join(tmpdir(), 'ws-shops-'));
  temps.push(root);
  if (anchor) {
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
  it('규칙이 켜진 트리(앵커 있음)에서 파일 누락은 FAIL', () => {
    expect(scan(tree({})).some((x) => x.rule === 'C10-AFF-SHOPS')).toBe(true);
  });
  it('앵커·파일 모두 없는 트리는 무관', () => {
    expect(scan(tree({}, false))).toEqual([]);
  });
  it('트리의 깨진 JSON·해시 불일치는 C10-AFF-SHOPS FAIL', () => {
    expect(scan(tree({ [aff.SHOPS_FILE]: '{' })).some((x) => x.rule === 'C10-AFF-SHOPS')).toBe(true);
    const d = real();
    d.shops[1].offer.hosts.push('m.naver.com');
    expect(scan(tree({ [aff.SHOPS_FILE]: JSON.stringify(d) })).some((x) => x.rule === 'C10-AFF-SHOPS')).toBe(true);
  });
});
