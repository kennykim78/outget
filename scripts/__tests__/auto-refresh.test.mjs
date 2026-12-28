import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { FEED_PATH, feedAgeHours, judge, main } from '../dev/auto-refresh.mjs';
import { rowKey } from '../dev/feed-diff.mjs';

const NOW = Date.parse('2026-12-30T12:00:00+09:00');
const OLD = '2026-12-28T10:00:00+09:00';
const NEW = '2026-12-30T11:59:00+09:00';
const row = (img, over = {}) => ({ animalTypeId: 'a', supplyItemId: 'cage', title: `t ${img}`, imageUrl: `https://h/kf/${img}`, price: { amount: 1, currency: 'KRW' }, fetchedAt: OLD, ...over });
const rows = (n) => Array.from({ length: n }, (_, i) => row(`${i}.jpg`));
const approve = (list) => list.map((r) => ({ key: rowKey(r), title: r.title }));
const gate = (trial, base, over = {}) => judge({ trial: { rows: trial }, base: { rows: base }, drops: [], approved: approve(base), hidden: () => false, unshown: () => false, ...over });

test('only rows with an approved key and the exact title are published; the rest are held', () => {
  const base = rows(10);
  const res = gate([...base.slice(0, 9), row('9.jpg', { title: 'changed' }), row('new.jpg')], base);
  assert.equal(res.publish.rows.length, 9);
  assert.deepEqual(res.held.map((r) => r.title), ['changed', 't new.jpg']);
  assert.deepEqual(res.problems, []);
});

test('gates: emptied slot, slot down over half, total under 70%, missing price', () => {
  const two = [...rows(8), row('x.jpg', { supplyItemId: 'wheel' })];
  assert.match(gate(rows(8), two).problems.join(), /a\|wheel: 1 rows before, 0 now/);
  assert.match(gate(rows(4), rows(10)).problems.join(), /4 rows before|10 rows before, 4 now/);
  assert.match(gate(rows(6), rows(10)).problems.join(), /under 70% of 10/);
  assert.deepEqual(gate(rows(7), rows(10)).problems, []);
  assert.match(gate([...rows(9), row('9.jpg', { price: null })], rows(10)).problems.join(), /1 rows without a price/);
});

test('age is counted from the oldest time in the file', () => {
  assert.equal(feedAgeHours({ generatedAt: NEW, rows: [row('a.jpg', { fetchedAt: '2026-12-28T12:00:00+09:00' })] }, NOW), 48);
});

/** A temp repo with fake git/npm/node/gh. `over` changes single answers. */
function world(over = {}) {
  const root = mkdtempSync(join(tmpdir(), 'auto-refresh-'));
  const put = (p, v) => {
    mkdirSync(dirname(join(root, p)), { recursive: true });
    writeFileSync(join(root, p), typeof v === 'string' ? v : JSON.stringify(v));
  };
  const base = rows(10);
  const stamp = over.generatedAt ?? OLD;
  const feed = { generatedAt: stamp, rows: base.map((r) => ({ ...r, fetchedAt: stamp })) };
  put(FEED_PATH, feed);
  put('server/seed/animal-types.json', []);
  put('scripts/dev/feed-drops.json', { drops: [] });
  put('scripts/dev/feed-approved.json', { rows: approve(base) });
  const calls = [];
  const logs = [];
  let merged = false;
  let dispatched = false;
  let committed = false;
  const run = (cmd, args) => {
    const line = `${cmd} ${args.join(' ')}`;
    calls.push(line);
    const out = (stdout = '', code = 0, stderr = '') => ({ code, stdout, stderr });
    const custom = over.run?.(line, { merged, committed });
    if (custom) return out(custom.stdout, custom.code, custom.stderr);
    if (line === 'git rev-parse origin/main') return out(merged ? 'merge' : 'base');
    if (line === 'git rev-parse HEAD') return out('head');
    if (line === 'git rev-parse --abbrev-ref HEAD') return out('main');
    if (line.startsWith('git show')) return out(JSON.stringify(feed));
    if (line === 'git status --porcelain') return out(calls.some((c) => c.includes('compliance-scan')) && !committed ? ` M ${FEED_PATH}\n` : '');
    if (line.startsWith('git commit')) committed = true;
    if (line.startsWith('git diff')) return out(`${FEED_PATH}\n`);
    if (line.startsWith('git rev-list')) return out('merge base head');
    if (line.includes('gen-product-feed')) put('_workspace/feed-trial/aliexpress.json', { generatedAt: NEW, rows: base });
    if (line.includes('prerender.mjs')) put('client/dist/x/index.feed.html', '');
    if (line.startsWith('gh pr create')) return out('https://pr/1\n');
    if (line.startsWith('gh pr merge')) merged = true;
    if (line.startsWith('gh workflow run')) dispatched = true;
    if (line.startsWith('gh run list --workflow ci.yml')) return out(JSON.stringify([{ status: 'completed', conclusion: 'success' }]));
    if (line.startsWith('gh run list --workflow deploy.yml')) return out(JSON.stringify(dispatched ? [{ databaseId: 2, headSha: 'merge', status: 'completed', conclusion: 'success' }] : []));
    return out();
  };
  const deps = { root, run, now: () => NOW, sleep: async () => {}, log: (l) => logs.push(l), loadHidden: async () => () => false };
  const has = (part) => calls.some((c) => c.includes(part));
  return { root, deps, calls, logs, has, state: () => JSON.parse(readFileSync(join(root, '_workspace/auto-refresh/state.json'), 'utf8')) };
}

test('a clean run goes through PR, CI, merge, main CI, deploy and live check', async () => {
  const w = world();
  assert.equal(await main([], w.deps), 0, w.logs.join('\n'));
  assert.ok(w.has('gh pr merge https://pr/1 --merge --match-head-commit head'));
  assert.ok(w.has('gh workflow run deploy.yml --ref main'));
  assert.ok(w.has('live-check.mjs --launch --feed=2026-12-30'));
  assert.equal(w.state().failures, 0);
  assert.equal(existsSync(join(w.root, '_workspace/auto-refresh/lock')), false);
});

test('a fresh feed does nothing', async () => {
  const w = world({ generatedAt: NEW });
  assert.equal(await main([], w.deps), 0);
  assert.equal(w.has('npm'), false);
});

const stops = [
  ['tree dirty', (l) => l === 'git status --porcelain' && { stdout: ' M x' }, /tree dirty/, 'npm'],
  ['skipped call', (l) => l.includes('gen-product-feed') && { stderr: '호출 실패 — 건너뜀' }, /skipped a call/, 'git push'],
  ['scan FAIL', (l) => l.includes('compliance-scan') && { code: 1 }, /compliance-scan.*exited 1/, 'git push'],
  ['PR CI red', (l) => l.includes('--event pull_request') && { stdout: '[{"status":"completed","conclusion":"failure"}]' }, /PR CI not green/, 'gh pr merge'],
  ['main moved', (l, s) => l === 'git rev-parse origin/main' && s.committed && { stdout: 'other' }, /main moved/, 'gh pr merge'],
  ['main CI red', (l) => l.includes('--event push') && { stdout: '[{"status":"completed","conclusion":"failure"}]' }, /main CI not green/, 'gh workflow run'],
];
for (const [name, run, why, never] of stops) {
  test(`stops: ${name}`, async () => {
    const w = world({ run });
    assert.equal(await main([], w.deps), 1);
    assert.match(w.logs.join('\n'), why);
    assert.equal(w.has(never), false, `${never} must not run`);
    assert.equal(w.has('gh workflow run'), false);
    assert.equal(w.state().failures, 1);
  });
}

test('a failed live check is not retried or rolled back, and two failures pause until reset', async () => {
  const w = world({ run: (l) => l.includes('live-check') && { code: 1 } });
  assert.equal(await main([], w.deps), 1);
  assert.equal(w.calls.filter((c) => c.includes('live-check')).length, 1);
  assert.equal(w.has('rollback'), false);
  const again = world({ run: (l) => l.includes('gen-product-feed') && { code: 3 } });
  await main([], again.deps);
  await main([], again.deps);
  const before = again.calls.length;
  assert.equal(await main([], again.deps), 4);
  assert.equal(again.calls.length, before);
  assert.equal(await main(['--reset'], again.deps), 0);
  assert.equal(again.state().failures, 0);
});

test('a live lock blocks the run; --dry-run runs no command', async () => {
  const w = world();
  mkdirSync(join(w.root, '_workspace/auto-refresh'), { recursive: true });
  writeFileSync(join(w.root, '_workspace/auto-refresh/lock'), String(process.pid));
  assert.equal(await main([], w.deps), 3);
  assert.equal(await main(['--dry-run'], w.deps), 0);
  assert.equal(w.calls.length, 0);
});

test('the seeded approved list is well formed', () => {
  const { rows: list } = JSON.parse(readFileSync(new URL('../dev/feed-approved.json', import.meta.url), 'utf8'));
  assert.ok(list.length > 0);
  assert.ok(list.every((r) => r.key.split('|').length === 3 && typeof r.title === 'string' && r.title !== ''));
});
