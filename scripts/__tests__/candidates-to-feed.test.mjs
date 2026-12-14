// 1214 단계 3 — 후보 파일 → 시험 피드 변환. server/dist 필요(npm run build -w server). 네트워크 0.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, linkSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { DISPLAY_FIELDS, FEED_API, main } from '../dev/candidates-to-feed.mjs';
import { AE_METHOD, AE_SORT_LABEL } from '../lib/shop-transport-aliexpress.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const AT = '2026-12-14T15:20:00+09:00';
const cand = (n, supplyItemId, animalTypeIds, title) => ({
  n,
  supplyItemId,
  animalTypeIds,
  title,
  url: `https://s.click.aliexpress.com/e/_Fake${n}abc`,
  priceKrw: 1000 + n,
  priceCheckedAt: '2026-12-14',
  imageUrl: `https://ae-pic-a1.aliexpress-media.com/kf/F${n}.jpg`,
  fit: 'MET',
  specEvidence: null,
});
const CANDIDATES = [
  cand(3, 'wheel', ['hamster-golden', 'hamster-robo'], '햄스터 쳇바퀴 30cm 통면'),
  cand(1, 'wheel', ['hamster-golden'], '햄스터 쳇바퀴 20cm 통면'),
  cand(2, 'wheel', ['hamster-golden'], '햄스터 쳇바퀴 카톡 문의'),
  cand(4, 'food', ['hamster-golden'], '햄스터 사료'),
  cand(5, 'bird-cage', ['hamster-golden'], '새장'),
];

async function run(extra, outDir) {
  const dir = mkdtempSync(join(tmpdir(), 'ws-c2f-'));
  const input = join(dir, 'candidates.json');
  writeFileSync(input, JSON.stringify(CANDIDATES));
  const out = [];
  const code = await main(['--input', input, '--out-dir', outDir ?? join(dir, 'out'), ...extra], { stdout: (l) => out.push(l), stderr: (l) => out.push(l) });
  const file = join(dir, 'out', 'aliexpress.json');
  const text = existsSync(file) ? readFileSync(file, 'utf8') : null;
  rmSync(dir, { recursive: true, force: true });
  return { code, text, log: out.join('\n') };
}

test('GI·FOOD·없는 요구사항·연락처 제외, n 순 rank, 로더 통과, 로그에 링크 0', async () => {
  const r = await run(['--fetched-at', AT, '--terms-checked-at', '2026-12-14']);
  assert.equal(r.code, 0, r.log);
  const { parseProductFeedText } = await import(pathToFileURL(join(ROOT, 'server', 'dist', 'prerender', 'product-feed.js')).href);
  const file = parseProductFeedText(r.text, 'ALIEXPRESS', { nowMs: Date.parse(AT) });
  assert.deepEqual(file.rows.map((x) => [x.animalTypeId, x.supplyItemId, x.rank, x.title]), [
    ['hamster-golden', 'wheel', 1, '햄스터 쳇바퀴 20cm 통면'],
    ['hamster-golden', 'wheel', 2, '햄스터 쳇바퀴 30cm 통면'],
  ]);
  assert.match(r.log, /MET 1 · PARTIAL 0 · UNKNOWN 0 · BELOW 1/);
  for (const why of ['CONTACT 1', 'FOOD_HEALTH 1', 'CHAIN_NOT_VERIFIED 1', 'NO_REQUIREMENT 1']) assert.ok(r.log.includes(why), why);
  assert.ok(!r.log.includes('s.click'));
});

test('약관 확인일 인자가 없으면 null 로 두고 로더가 거부한다', async () => {
  const r = await run(['--fetched-at', AT]);
  assert.equal(r.code, 0, r.log);
  assert.equal(JSON.parse(r.text).terms.checkedAt, null);
  const { parseProductFeedText } = await import(pathToFileURL(join(ROOT, 'server', 'dist', 'prerender', 'product-feed.js')).href);
  assert.throws(() => parseProductFeedText(r.text, 'ALIEXPRESS'), /checkedAt/);
});

test('server/product-feed 출력은 exit 5, --fetched-at 없으면 exit 2', async () => {
  const before = readFileSync(join(ROOT, 'server', 'product-feed', 'aliexpress.json'), 'utf8');
  assert.equal((await run(['--fetched-at', AT], join(ROOT, 'server', 'product-feed'))).code, 5);
  assert.equal(readFileSync(join(ROOT, 'server', 'product-feed', 'aliexpress.json'), 'utf8'), before);
  assert.equal((await run([])).code, 2);
});

test('api 상수는 transport 와 같다', () => {
  assert.deepEqual(FEED_API, { method: AE_METHOD, sort: AE_SORT_LABEL });
  assert.equal(DISPLAY_FIELDS.length, 4);
});

test("설명 연락처 행 제외 · 가격 확인일 보존(이르면 그 날, 없거나 뒤면 가격 없음) · 링크 대상은 exit 5", async () => {
  const dir = mkdtempSync(join(tmpdir(), "ws-c2f-"));
  const input = join(dir, "candidates.json");
  const w = (n, extra) => ({ ...cand(n, "wheel", ["hamster-golden"], "햄스터 쳇바퀴 " + (20 + n) + "cm 통면"), ...extra });
  writeFileSync(input, JSON.stringify([w(1, { priceCheckedAt: "2026-12-13" }), w(2, { priceCheckedAt: undefined }), w(3, { priceCheckedAt: "2026-12-15" }), w(4, { description: "카톡 문의" })]));
  const argv = ["--input", input, "--out-dir", join(dir, "out"), "--fetched-at", AT, "--terms-checked-at", "2026-12-14"];
  const io = { stdout: () => {}, stderr: () => {} };
  assert.equal(await main(argv, io), 0);
  const out = join(dir, "out", "aliexpress.json");
  const rows = JSON.parse(readFileSync(out, "utf8")).rows;
  assert.equal(rows.length, 3);
  assert.deepEqual(rows.map((r) => [r.fetchedAt, r.price?.amount ?? null]), [["2026-12-13T00:00:00+09:00", 1001], [AT, null], [AT, null]]);
  linkSync(out, join(dir, "other.json"));
  assert.equal(await main(argv, io), 5);
  rmSync(dir, { recursive: true, force: true });
});
