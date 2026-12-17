import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BlockedError, CACHE_DAYS, DAILY_CAP, MIN_INTERVAL_MS, createSpecReader, extractSpecs } from '../lib/ali-spec-read.mjs';
import { allowedIds, isReadableTitle } from '../lib/ali-spec-pick.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const ID = '1005000000000001';
const HTML = '<div>지름 30cm 쳇바퀴. 귀여운 설명 문단</div><script>x={"attrName":"Diameter","attrValue":"30cm"}</script>';
const res = (status, body = '', location = null) => ({ status, text: async () => body, headers: { get: () => location } });
function setup(responses) {
  const clock = { t: Date.parse('2026-12-16T00:00:00Z') };
  const calls = [];
  const sleeps = [];
  const cacheDir = mkdtempSync(join(tmpdir(), 'ws-spec-'));
  const read = createSpecReader({
    cacheDir,
    now: () => clock.t,
    sleep: async (ms) => (sleeps.push(ms), (clock.t += ms)),
    fetch: async (url) => (calls.push(url), responses(calls.length, url)),
  });
  return { read, clock, calls, sleeps, cacheDir };
}

test('규격 낱말+치수만 남긴다', () => {
  assert.deepEqual(extractSpecs(HTML), [{ label: '지름', text: 'Diameter: 30cm' }]);
  // 본문·리뷰·설명 문장은 읽지 않는다 — 속성 표만.
  assert.deepEqual(extractSpecs('<div class="review">The diameter is 30cm and I love it</div><p>지름 30cm 설명</p>'), []);
  assert.deepEqual(extractSpecs('{"attrName":"Diameter","attrValue":"30.5cm"}'), [{ label: '지름', text: 'Diameter: 30.5cm' }]);
});

test('30일 캐시 — 다시 읽지 않고, 지나면 읽는다. 저장 파일에 HTML 없음', async () => {
  const s = setup(() => res(200, HTML));
  assert.equal((await s.read(ID)).cached, false);
  assert.equal((await s.read(ID)).cached, true);
  assert.equal(s.calls.length, 1);
  assert.ok(!readFileSync(join(s.cacheDir, `${ID}.json`), 'utf8').includes('설명 문단'));
  s.clock.t += (CACHE_DAYS + 1) * 86_400_000;
  await s.read(ID);
  assert.equal(s.calls.length, 2);
});

test('요청 간격 15초 — 리다이렉트 홉도 같다', async () => {
  const s = setup((n) => (n === 1 ? res(302, '', `https://ko.aliexpress.com/item/${ID}.html`) : res(200, HTML)));
  const r = await s.read(ID);
  assert.deepEqual(s.sleeps, [MIN_INTERVAL_MS]);
  assert.equal(r.url, `https://ko.aliexpress.com/item/${ID}.html`);
});

test('차단: 로그인 리다이렉트·403·캡차 → BlockedError, 따라가지 않고 캐시 안 남김', async () => {
  for (const bad of [res(302, '', 'https://login.aliexpress.com/x'), res(403), res(200, '<a href="/_____tmd_____/punish">')]) {
    const s = setup(() => bad);
    await assert.rejects(s.read(ID), BlockedError);
    assert.equal(s.calls.length, 1);
    assert.throws(() => readFileSync(join(s.cacheDir, `${ID}.json`)));
  }
});

test('하루 100 요청 상한', async () => {
  const s = setup(() => res(200, HTML));
  for (let i = 0; i < DAILY_CAP; i++) await s.read(String(2000000 + i));
  await assert.rejects(s.read(ID), BlockedError);
  assert.equal(s.calls.length, DAILY_CAP);
});

test('정책 수치: 15초 · 100건 · 30일', () => {
  assert.deepEqual([MIN_INTERVAL_MS, DAILY_CAP, CACHE_DAYS], [15_000, 100, 30]);
});

test('로그인 요구·상품 쪽이 아닌 200 → BlockedError, 캐시 안 남김', async () => {
  for (const body of [HTML + '<input type="password">', HTML + 'Sign in to continue', '<html>hello</html>', '']) {
    const s = setup(() => res(200, body));
    await assert.rejects(s.read(ID), BlockedError);
    assert.throws(() => readFileSync(join(s.cacheDir, `${ID}.json`)));
  }
});

test('동시에 두 번 읽으면 하나만 요청한다', async () => {
  const s = setup(() => res(200, HTML));
  const r = await Promise.allSettled([s.read(ID), s.read('2000001')]);
  assert.deepEqual(r.map((x) => x.status).sort(), ['fulfilled', 'rejected']);
  assert.equal(s.calls.length, 1);
  await s.read('2000002'); // 잠금은 풀린다
});

test('자정을 넘겨 기다린 요청은 새 날짜로 센다', async () => {
  const s = setup(() => res(200, HTML));
  s.clock.t = Date.parse('2026-12-16T14:59:59Z'); // 한국시간 23:59:59
  await s.read(ID);
  await s.read('2000001');
  assert.deepEqual(JSON.parse(readFileSync(join(s.cacheDir, 'usage.json'), 'utf8')).day, '2026-12-17');
  assert.equal(JSON.parse(readFileSync(join(s.cacheDir, 'usage.json'), 'utf8')).count, 1);
});

test('읽기 대상은 고른 목록의 품목별 상위 4개뿐', () => {
  const rows = [1, 2, 3, 4, 5].map((n) => ({ animalTypeId: 'a', supplyItemId: 's', productId: `10000${n}` }));
  assert.deepEqual([...allowedIds(rows)], ['100001', '100002', '100003', '100004']);
});

test('C1-FETCH: www.aliexpress.com 은 scripts/lib/ali-spec-read.mjs 에서만', () => {
  const root = mkdtempSync(join(tmpdir(), 'ws-spec-scan-'));
  mkdirSync(join(root, 'server', 'src', 'seed'), { recursive: true });
  copyFileSync(join(ROOT, 'server', 'src', 'seed', 'banned-words.json'), join(root, 'server', 'src', 'seed', 'banned-words.json'));
  const files = ['scripts/lib/ali-spec-read.mjs', 'scripts/dev/other.mjs', 'server/src/x.ts', 'client/src/x.ts'];
  const src = `fetch('${['https:', '', 'www.aliexpress.com', 'item', '1.html'].join('/')}');\n`;
  for (const rel of files) {
    mkdirSync(dirname(join(root, rel)), { recursive: true });
    writeFileSync(join(root, rel), src);
  }
  const res = spawnSync(process.execPath, [join(ROOT, 'scripts', 'compliance-scan.mjs'), '--root', root, '--json', '--now', '2026-12-16'], { encoding: 'utf8' });
  const fails = JSON.parse(res.stdout).findings.filter((f) => f.rule === 'C1-FETCH').map((f) => f.file);
  assert.deepEqual(fails.sort(), files.slice(1).sort());
});

test('읽기 대상에서 다른 품목·다른 동물용 제목을 뺀다', () => {
  // 품목 낱말 검사는 빌드 산출물(server/dist)의 것을 주입받는다 — 여기서는 대역.
  const isOffItem = (itemId, title) => itemId === 'bedding' && !title.includes('베딩');
  const keep = (title) => isReadableTitle(title, 'bedding', { banned: [], isOffItem });
  assert.equal(keep('햄스터 종이 베딩 500g'), true);
  assert.equal(keep('햄스터 쳇바퀴 27cm'), false);
  assert.equal(keep('파충류 베딩'), false);
});
