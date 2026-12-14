// scripts/set-readiness.mjs 시험 — 읽기 전용 보고. 실제 시드 + server/dist 엔진(없으면 건너뜀), 네트워크·쓰기 0.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { slotBlockers } from '../set-readiness.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const SCRIPT = join(ROOT, 'scripts', 'set-readiness.mjs');
const DIST = join(ROOT, 'server', 'dist', 'engine', 'index.js');

const picked = (over = {}) => ({ source: 'CURATED', fixture: false, link: { shop: 'COUPANG', url: 'x', affiliate: false }, ...over });

test('slotBlockers: 픽 없음 · 사료는 K3', () => {
  assert.deepEqual(slotBlockers({ item: { category: 'CAGE' }, pickRows: [], picked: null, feeds: {} }), ['픽 없음']);
  const f = slotBlockers({ item: { category: 'FOOD' }, pickRows: [], picked: null, feeds: {} });
  assert.ok(f[0].startsWith('K3'));
  assert.ok(f.includes('픽 없음'));
});

test('slotBlockers: 알리 픽은 약관 확인일 없으면 K4, 있으면 통과', () => {
  const rows = [{ productRef: { kind: 'FEED', provider: 'ALIEXPRESS', productId: 'abc' } }];
  const p = picked({ source: 'FEED', provider: 'ALIEXPRESS' });
  const blocked = slotBlockers({ item: { category: 'WHEEL' }, pickRows: rows, picked: p, feeds: { ALIEXPRESS: { checkedAt: null } } });
  assert.deepEqual(blocked, ['K4 알리 약관 checkedAt 없음']);
  const ok = slotBlockers({ item: { category: 'WHEEL' }, pickRows: rows, picked: p, feeds: { ALIEXPRESS: { checkedAt: '2026-12-01' } } });
  assert.deepEqual(ok, []);
});

test('slotBlockers: 픽 탈락 · 링크 없음 · 데모 예시 행', () => {
  const rows = [{ productRef: { kind: 'CURATED', id: 'p1' } }];
  assert.ok(slotBlockers({ item: { category: 'CAGE' }, pickRows: rows, picked: null, feeds: {} })[0].startsWith('픽 탈락'));
  assert.deepEqual(slotBlockers({ item: { category: 'CAGE' }, pickRows: rows, picked: picked({ link: null }), feeds: {} }), ['판매처 링크 없음']);
  assert.deepEqual(slotBlockers({ item: { category: 'CAGE' }, pickRows: rows, picked: picked({ fixture: true }), feeds: {} }), ['데모 예시 행']);
  assert.deepEqual(slotBlockers({ item: { category: 'CAGE' }, pickRows: rows, picked: picked(), feeds: {} }), []);
});

test('CLI: 실제 시드 → exit 0, 시연/구매 구분 보고, 키 값 출력 0', { skip: !existsSync(DIST) && 'server/dist 없음(npm run build -w server)' }, () => {
  const r = spawnSync(process.execPath, [SCRIPT, '--now', '2026-12-11'], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /화면 시연/);
  assert.match(r.stdout, /구매 가능 세트/);
  assert.match(r.stdout, /요약: 화면 시연 가능 \d+개 · 구매 가능 세트 \d+개/);
  // 키 값 출력 0: 스크립트는 환경변수를 읽지 않고(소스 정적 확인), 출력에 키 변수 이름도 없다.
  assert.ok(!/process\.env/.test(readFileSync(SCRIPT, 'utf8')), '스크립트가 process.env 를 읽으면 안 된다');
  assert.ok(!/APP_?SECRET|APP_?KEY/i.test(r.stdout + r.stderr));
  // 픽 0 이면 구매 가능 세트도 0 — 시연 가능과 분리돼 있어야 한다.
  const j = spawnSync(process.execPath, [SCRIPT, '--now', '2026-12-11', '--json'], { encoding: 'utf8' });
  assert.equal(j.status, 0, j.stderr);
  const sets = JSON.parse(j.stdout).sets;
  assert.ok(sets.some((s) => s.demo), '시연 가능 세트 ≥ 1');
  for (const s of sets) if (s.purchasable) assert.ok(s.demo && s.blockerCount === 0);
});

test('CLI: 잘못된 인수 → exit 2', () => {
  const r = spawnSync(process.execPath, [SCRIPT, '--bogus'], { encoding: 'utf8' });
  assert.equal(r.status, 2);
});
