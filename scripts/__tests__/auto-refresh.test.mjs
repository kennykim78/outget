import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { FEED_PATH, feedAgeHours, judge, main, mask, takeLock } from '../dev/auto-refresh.mjs';
import { rowKey } from '../dev/feed-diff.mjs';

const NOW = Date.parse('2026-12-30T12:00:00+09:00');
const OLD = '2026-12-28T10:00:00+09:00';
const NEW = '2026-12-30T11:59:00+09:00';
const row = (img, over = {}) => ({ animalTypeId: 'a', supplyItemId: 'cage', title: `t ${img}`, imageUrl: `https://h/kf/${img}`, price: { amount: 1, currency: 'KRW' }, fetchedAt: OLD, ...over });
const rows = (n) => Array.from({ length: n }, (_, i) => row(`${i}.jpg`));
const gate = (trial, base, over = {}) => judge({ trial: { rows: trial }, base: { rows: base }, drops: [], hidden: () => false, unshown: () => false, ...over });

test('new rows are published and listed; hidden and dropped rows are not', () => {
  const base = rows(10);
  const trial = [...base.slice(0, 9), row('9.jpg', { title: 'changed' }), row('new.jpg'), row('bad.jpg'), row('drop.jpg')];
  const res = gate(trial, base, { hidden: (r) => r.imageUrl.endsWith('bad.jpg'), drops: [rowKey(row('drop.jpg'))] });
  assert.equal(res.publish.rows.length, 11);
  assert.deepEqual(res.added.map((r) => r.title), ['changed', 't new.jpg']);
  assert.deepEqual(res.problems, []);
});

test('a row whose item and photo were dropped for another animal is flagged, not held', () => {
  const res = judge({ trial: { rows: [row('x.jpg')] }, base: { rows: [] }, drops: ['b|cage|x.jpg'], hidden: () => false, unshown: () => false });
  assert.equal(res.publish.rows.length, 1);
  assert.equal(res.publish.rows[0].suspect, undefined);
  assert.equal(res.added[0].suspect, true);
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

const jobs = (build, deploy) => JSON.stringify({ jobs: [{ name: 'require main', conclusion: 'success' }, { name: 'build + push (GHCR)', conclusion: build }, { name: 'deploy (SSH forced command)', conclusion: deploy }] });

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
    if (line.startsWith('git diff')) return out(line.includes(' live ') && !committed ? '' : `${FEED_PATH}\n`);
    if (line.startsWith('git rev-list')) return out('merge base head');
    if (line.includes('gen-product-feed')) put('_workspace/feed-trial/aliexpress.json', { generatedAt: NEW, rows: base });
    if (line.includes('prerender.mjs')) put('client/dist/x/index.feed.html', '');
    if (line.startsWith('gh pr create')) return out('https://pr/1\n');
    if (line.startsWith('gh pr merge')) merged = true;
    if (line.startsWith('gh workflow run')) dispatched = true;
    if (line.startsWith('gh run list --workflow ci.yml')) return out(JSON.stringify([{ status: 'completed', conclusion: 'success' }]));
    const done = (databaseId, headSha) => ({ databaseId, headSha, status: 'completed', conclusion: 'success', updatedAt: `2026-12-2${databaseId}T00:00:00Z` });
    if (line.startsWith('gh run list --workflow deploy.yml')) return out(JSON.stringify([...(dispatched ? [done(2, 'merge')] : []), done(1, 'live')]));
    if (line.startsWith('gh run view')) return out(jobs('success', 'success'));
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
  assert.ok(w.has('gh workflow run deploy.yml --ref main -f action=deploy -f expected_sha=merge'));
  assert.ok(w.has('git diff --no-renames --name-only live merge'));
  assert.ok(w.has('live-check.mjs --launch --feed=2026-12-30'));
  assert.equal(w.state().failures, 0);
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

test('deploy.yml fails early when the dispatched commit is not expected_sha', () => {
  const yml = readFileSync(new URL('../../.github/workflows/deploy.yml', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
  assert.match(yml, /^ {6}expected_sha:$/m);
  const first = yml.slice(yml.indexOf('\n  require-main:'), yml.indexOf('\n  build-push:'));
  assert.match(first, /EXPECTED_SHA: \$\{\{ inputs\.expected_sha \}\}/);
  assert.match(first, /\[ -n "\$EXPECTED_SHA" \] && \[ "\$EXPECTED_SHA" != "\$GITHUB_SHA" \]/);
});

const liveStops = [
  ['main holds undeployed code', (l) => l.startsWith('git diff --no-renames --name-only live') && { stdout: 'server/src/app.ts\n' }, /undeployed changes/],
  ['last server run was a rollback', (l) => l.startsWith('gh run view') && { stdout: jobs('skipped', 'success') }, /deployed commit unknown/],
  ['last deploy failed', (l) => l.startsWith('gh run view') && { stdout: jobs('success', 'failure') }, /deployed commit unknown/],
  ['no deploy history', (l) => l.startsWith('gh run list --workflow deploy.yml') && { stdout: '[]' }, /deployed commit unknown/],
];
for (const [name, run, why] of liveStops) {
  test(`stops before generating: ${name}`, async () => {
    const w = world({ run });
    assert.equal(await main([], w.deps), 1);
    assert.match(w.logs.join('\n'), why);
    assert.equal(w.has('gen-product-feed'), false);
  });
}

test('a missing or unreadable time stops the run instead of counting as old', async () => {
  const good = row('a.jpg');
  for (const feed of [{ rows: [good] }, { generatedAt: NEW, rows: [{ ...good, fetchedAt: 'soon' }] }, { generatedAt: NEW, rows: [{ ...good, fetchedAt: undefined }] }, { generatedAt: '2026', rows: [good] }]) {
    assert.throws(() => feedAgeHours(feed, NOW), /timestamp/);
  }
  const w = world({ generatedAt: 'broken' });
  assert.equal(await main([], w.deps), 1);
  assert.equal(w.has('npm'), false);
});

test('a held lock blocks the run and --reset; --dry-run runs no command', async () => {
  const w = world();
  const release = await takeLock(w.root);
  assert.equal(await main([], w.deps), 3);
  assert.equal(await main(['--reset'], w.deps), 3);
  assert.equal(await main(['--dry-run'], w.deps), 0);
  assert.equal(w.calls.length, 0);
  await release();
});

test('the lock of a killed process and leftover lock files do not block', async () => {
  const w = world();
  const url = new URL('../dev/auto-refresh.mjs', import.meta.url).href;
  const code = `const m = await import(${JSON.stringify(url)}); await m.takeLock(${JSON.stringify(w.root)}); console.log('held'); setInterval(() => {}, 1000);`;
  const child = spawn(process.execPath, ['--input-type=module', '-e', code], { stdio: ['ignore', 'pipe', 'inherit'] });
  await new Promise((r) => child.stdout.once('data', r));
  assert.equal(await takeLock(w.root), null);
  const gone = new Promise((r) => child.once('exit', r));
  child.kill('SIGKILL');
  await gone;
  mkdirSync(join(w.root, '_workspace/auto-refresh'), { recursive: true });
  writeFileSync(join(w.root, '_workspace/auto-refresh/lock'), '');
  assert.equal(await main(['--reset'], w.deps), 0);
  assert.equal(await main([], w.deps), 0, w.logs.join('\n'));
});

test('child output is not logged, and secrets and URLs are masked', async () => {
  const secret = 'abcd1234abcd1234abcd1234abcd1234';
  const w = world({ run: (l) => l.includes('gen-product-feed') && { code: 1, stdout: `RAWOUT ${secret}`, stderr: 'https://u:pw@host/x?sign=zz' } });
  await main([], w.deps);
  const log = readFileSync(join(w.root, '_workspace/auto-refresh/auto-refresh.log'), 'utf8');
  assert.doesNotMatch(log, /RAWOUT|abcd1234|u:pw/);
  assert.match(log, /gen-product-feed\.mjs --live -> 1/);
  const masked = mask(`at https://u:pw@host/x APP_SECRET=hunter2 ${secret} ghp_abc123`);
  assert.doesNotMatch(masked, /u:pw|hunter2|abcd1234|ghp_abc/);
});

test('an undeployed drop-list change does not stop the run; another file beside it does', async () => {
  const live = (stdout) => world({ run: (l) => l.startsWith('git diff --no-renames --name-only live') && { stdout } });
  const ok = live(`scripts/dev/feed-drops.json\n${FEED_PATH}\n`);
  assert.equal(await main([], ok.deps), 0, ok.logs.join('\n'));
  const no = live('scripts/dev/feed-drops.json\nscripts/dev/auto-refresh.mjs\n');
  assert.equal(await main([], no.deps), 1);
  assert.equal(no.has('gen-product-feed'), false);
});

test('the live commit is the last completed deploy, and a later unsuccessful run stops', async () => {
  const history = (list) => world({
    run: (l, s) =>
      (l.startsWith('gh run list --workflow deploy.yml') && !s.merged && { stdout: JSON.stringify(list) }) ||
      (l.startsWith('git diff --no-renames --name-only other') && { stdout: 'server/src/app.ts\n' }),
  });
  const at = (databaseId, headSha, day, conclusion = 'success') => ({ databaseId, headSha, status: 'completed', conclusion, updatedAt: `2026-12-${day}T00:00:00Z` });
  // created later (listed first) but finished earlier than the re-run of an old run
  const rerun = history([at(9, 'other', 20), at(1, 'live', 27)]);
  assert.equal(await main([], rerun.deps), 0, rerun.logs.join('\n'));
  const failed = history([at(9, 'live', 20), at(1, 'other', 27, 'failure')]);
  assert.equal(await main([], failed.deps), 1);
  assert.match(failed.logs.join('\n'), /deployed commit unknown/);
});

const SH = spawnSync('sh', ['-c', 'true']).status === 0;
test('deploy.yml re-checks remote main right before SSH when expected_sha is given', { skip: !SH }, () => {
  const yml = readFileSync(new URL('../../.github/workflows/deploy.yml', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
  const steps = yml.slice(yml.indexOf('\n  deploy:\n')).split('\n      - name: ');
  const i = steps.findIndex((x) => x.startsWith('Run on server'));
  const step = steps[i - 1];
  assert.match(step, /EXPECTED_SHA: \$\{\{ inputs\.expected_sha \}\}/);
  const script = step.slice(step.indexOf('run: |\n') + 7).replace(/^ {10}/gm, '');
  const exit = (EXPECTED_SHA, FAKE_HEAD, FAKE_CODE = '0') =>
    spawnSync('sh', ['-c', `gh() { printf '%s\\n' "$FAKE_HEAD"; return "$FAKE_CODE"; }\n${script}`], { env: { ...process.env, GITHUB_REPOSITORY: 'o/r', EXPECTED_SHA, FAKE_HEAD, FAKE_CODE } }).status;
  assert.equal(exit('abc', 'abc'), 0);
  assert.notEqual(exit('abc', 'def'), 0);
  assert.notEqual(exit('abc', 'abc', '1'), 0);
  assert.equal(exit('', 'def', '1'), 0);
});
