#!/usr/bin/env node
// Unattended product feed refresh (docs/ops/feed-refresh.md, deploy.md). Run it in a clone that nobody else works in.
//   Acts only when the feed on origin/main is 44 h old or more. Publishes only rows listed in feed-approved.json
//   (same key AND same title); new rows are held for an eye check. Any doubt stops the run: no retry, no rollback.
//   Two failed runs in a row pause it until --reset.
//   Usage: node scripts/dev/auto-refresh.mjs [--dry-run [--trial FILE]] [--reset] [--env-file FILE]
//   --dry-run: no API call, no git/gh/deploy command; judges an existing trial file against the local feed.
//   This script never reads the env file; it only passes its path to gen-product-feed.mjs.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { diffFeed, rowKey } from './feed-diff.mjs';

const HERE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
export const FEED_PATH = 'server/product-feed/aliexpress.json';
// not served by the site, so an undeployed change to it ships nothing new
const NOT_SERVED = 'scripts/dev/feed-approved.json';
export const MIN_AGE_HOURS = 44;
export const MIN_TOTAL_RATIO = 0.7;
export const MAX_FAILURES = 2;
const MINUTE = 60_000;
export const FEED_ENV = Object.freeze({
  NODE_ENV: 'production',
  SITE_ORIGIN: 'https://withsmall.kr',
  WS_INDEXABLE: '1',
  WS_PRODUCT_FEED: 'public',
  WS_AFFILIATE_ORIGINS: 'https://withsmall.kr',
});

class Stop extends Error {}
const readJson = (f) => JSON.parse(readFileSync(f, 'utf8'));
const approvalId = (key, title) => `${key}\n${title}`;

const ISO_TIME = /^\d{4}-\d\d-\d\dT\d\d:\d\d(:\d\d(\.\d+)?)?(Z|[+-]\d\d:\d\d)$/;

export function feedAgeHours(feed, nowMs) {
  const stamps = [feed.generatedAt, ...(feed.rows ?? []).map((r) => r.fetchedAt)].map((s) => (typeof s === 'string' && ISO_TIME.test(s) ? Date.parse(s) : NaN));
  // an unknown age must never count as old
  if (stamps.some(Number.isNaN)) throw new Stop('missing or unreadable timestamp in the feed');
  return (nowMs - Math.min(...stamps)) / 3_600_000;
}

/** Keeps URLs and credential-like text out of the log and the state file. 40-hex commit ids stay. */
export const mask = (text) =>
  String(text)
    .replace(/\b[a-z][a-z0-9+.-]*:\/\/[^\s'"]+/gi, '<url>')
    .replace(/\b(\w*(?:key|secret|token|password|sign)\w*)(\s*[=:]\s*)\S+/gi, '$1$2<secret>')
    .replace(/\b(?:gh[pousr]_|github_pat_)\w+/g, '<secret>')
    .replace(/[A-Za-z0-9_+=]{32,}/g, (m) => (/^[0-9a-f]{40}$/.test(m) ? m : '<secret>'));

/** Splits a trial file into the rows to publish and the new rows to hold, and lists every reason not to publish. */
export function judge({ trial, base, drops, approved, hidden, unshown }) {
  const ok = new Set(approved.map((a) => approvalId(a.key, a.title)));
  const diff = diffFeed(trial, base, drops, hidden, unshown);
  const isApproved = (r) => ok.has(approvalId(rowKey(r), r.title));
  const rows = diff.clean.rows.filter(isApproved);
  const notApproved = diff.clean.rows.filter((r) => !isApproved(r));
  const publish = { ...diff.clean, rows };
  const problems = diffFeed(publish, base, [], hidden, unshown).lost.map((l) => `slot ${l.slot}: ${l.before} rows before, ${l.after} now`);
  const last = (base.rows ?? []).length;
  if (rows.length === 0 || rows.length < last * MIN_TOTAL_RATIO) problems.push(`total ${rows.length} rows is under 70% of ${last}`);
  const noPrice = rows.filter((r) => !r.price).length;
  if (noPrice > 0) problems.push(`${noPrice} rows without a price`);
  return { publish, held: notApproved.filter((r) => !hidden(r)), heldHidden: notApproved.filter(hidden).length, problems };
}

export const heldReport = (held) =>
  `${JSON.stringify(
    held.map((r) => ({ key: rowKey(r), title: r.title, imageUrl: r.imageUrl, price: r.price?.amount ?? null })),
    null,
    2,
  )}\n`;

export function countFeedPages(dir) {
  if (!existsSync(dir)) return 0;
  return readdirSync(dir, { withFileTypes: true }).reduce(
    (n, e) => n + (e.isDirectory() ? countFeedPages(join(dir, e.name)) : e.name === 'index.feed.html' ? 1 : 0),
    0,
  );
}

function defaultRun(cmd, args, { cwd, env }) {
  let file = cmd;
  let argv = args;
  if (cmd === 'node') file = process.execPath;
  if (cmd === 'npm' && process.platform === 'win32') {
    file = process.execPath;
    argv = [join(dirname(process.execPath), 'node_modules', 'npm', 'bin', 'npm-cli.js'), ...args];
  }
  const r = spawnSync(file, argv, { cwd, env, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, timeout: 30 * MINUTE });
  return { code: r.status ?? 1, stdout: r.stdout ?? '', stderr: `${r.stderr ?? ''}${r.error ? r.error.message : ''}` };
}

async function defaultLoadHidden(root) {
  const { isOffItemTitle } = await import(pathToFileURL(join(root, 'server', 'src', 'engine', 'feed-item-words.ts')).href);
  return (r) => isOffItemTitle(r.supplyItemId, String(r.title), r.animalTypeId);
}

async function judgeAt(root, trial, base, loadHidden) {
  const generalInfo = new Set(
    readJson(join(root, 'server', 'seed', 'animal-types.json'))
      .filter((a) => a.reviewStatus === 'GENERAL_INFO')
      .map((a) => a.id),
  );
  return judge({
    trial,
    base,
    drops: readJson(join(root, 'scripts', 'dev', 'feed-drops.json')).drops,
    approved: readJson(join(root, 'scripts', 'dev', 'feed-approved.json')).rows,
    hidden: await loadHidden(root),
    unshown: (r) => generalInfo.has(r.animalTypeId),
  });
}

/**
 * One run per clone, held by the OS (named pipe, abstract socket or loopback port) so that it ends with the process.
 * Resolves to a release function, or null when another process holds it.
 */
export function takeLock(root) {
  const win = process.platform === 'win32';
  const id = createHash('sha256').update(win ? resolve(root).toLowerCase() : resolve(root)).digest('hex').slice(0, 16);
  const name = `ws-auto-refresh-${id}`;
  const at = win
    ? { path: `\\\\.\\pipe\\${name}` }
    : process.platform === 'linux'
      ? { path: `\0${name}` }
      : { host: '127.0.0.1', port: 20_000 + (parseInt(id.slice(0, 8), 16) % 20_000) };
  return new Promise((done, fail) => {
    const server = createServer((socket) => socket.destroy());
    server.once('error', (e) => (e.code === 'EADDRINUSE' ? done(null) : fail(e)));
    server.listen({ ...at, exclusive: true }, () => {
      server.unref();
      done(() => new Promise((closed) => server.close(closed)));
    });
  });
}

/** Fetch, build, gate, PR, merge, deploy, live check. Throws Stop on the first doubt. */
async function refresh(ctx) {
  const { root, run, now, sleep, log, dir, envFile, loadHidden, base } = ctx;
  const must = (cmd, args, opts = {}) => {
    const r = run(cmd, args, opts);
    if (r.code !== 0) throw new Stop(`${cmd} ${args.join(' ')} exited ${r.code}`);
    return r;
  };
  const git = (...args) => must('git', args).stdout.trim();
  const originMain = () => {
    git('fetch', '--quiet', 'origin', 'main');
    return git('rev-parse', 'origin/main');
  };
  const mainStill = (sha) => {
    if (originMain() !== sha) throw new Stop('main moved');
  };
  const ghRuns = (args) => JSON.parse(must('gh', ['run', 'list', ...args, '--json', 'databaseId,headSha,status,conclusion,updatedAt']).stdout);
  const waitRun = async (label, find, minutes) => {
    const until = now() + minutes * MINUTE;
    for (;;) {
      const r = find();
      if (r?.status === 'completed') {
        if (r.conclusion !== 'success') throw new Stop(`${label} not green (${r.conclusion})`);
        return;
      }
      if (now() >= until) throw new Stop(`${label} not finished after ${minutes} min`);
      await sleep(30_000);
    }
  };
  const ci = (sha, event) => () => ghRuns(['--workflow', 'ci.yml', '--commit', sha, '--event', event])[0];

  const deploys = () => ghRuns(['--workflow', 'deploy.yml', '--branch', 'main', '--limit', '100']);
  // a deploy ships all of main, so everything not yet live must be the feed file alone
  const deployedSha = () => {
    // the run that finished last decides (a re-run keeps its old place in the list)
    const runs = deploys().sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
    const [last] = runs;
    if (last?.conclusion === 'success' && runs.every((r) => r.status === 'completed')) {
      const { jobs } = JSON.parse(must('gh', ['run', 'view', String(last.databaseId), '--json', 'jobs']).stdout);
      const done = (prefix) => jobs.find((j) => j.name.startsWith(prefix))?.conclusion === 'success';
      if (done('build') && done('deploy')) return last.headSha; // a rollback has no build
    }
    throw new Stop('deployed commit unknown; deploy by hand first');
  };
  const onlyFeedUndeployed = (target) => {
    const names = git('diff', '--no-renames', '--name-only', deployedSha(), target).split('\n');
    if (names.some((n) => n !== '' && n !== FEED_PATH && n !== NOT_SERVED)) throw new Stop('undeployed changes besides the feed JSON; deploy by hand first');
  };

  if (git('status', '--porcelain') !== '') throw new Stop('tree dirty');
  onlyFeedUndeployed(base);
  const was = git('rev-parse', '--abbrev-ref', 'HEAD');
  ctx.restore = was === 'HEAD' ? git('rev-parse', 'HEAD') : was;
  const stamp = new Date(now() + 9 * 3_600_000).toISOString();
  const day = stamp.slice(0, 10);
  const branch = `chore/feed-auto-${stamp.slice(0, 16).replace(/[-:T]/g, '')}`;
  git('checkout', '--quiet', '-b', branch, base);
  ctx.onBranch = true;

  must('npm', ['ci']);
  must('npm', ['run', 'prisma:generate', '-w', 'server']);
  must('npm', ['run', 'build', '-w', 'server']);
  const trialFile = join(root, '_workspace', 'feed-trial', 'aliexpress.json');
  rmSync(trialFile, { force: true });
  const gen = must('node', ['scripts/dev/gen-product-feed.mjs', '--live', ...(envFile ? ['--env-file', envFile] : [])]);
  if (`${gen.stdout}${gen.stderr}`.includes('건너뜀')) throw new Stop('the generator skipped a call');

  const feedFile = join(root, FEED_PATH);
  const res = await judgeAt(root, readJson(trialFile), readJson(feedFile), loadHidden);
  if (res.held.length > 0) {
    const f = join(dir, `held-${day}.json`);
    writeFileSync(f, heldReport(res.held));
    log(`held for eye check: ${res.held.length} rows -> ${f}`);
  }
  if (res.problems.length > 0) throw new Stop(res.problems.join('; '));
  writeFileSync(feedFile, `${JSON.stringify(res.publish, null, 2)}\n`);

  must('npm', ['run', 'build', '-w', 'client']);
  must('npm', ['run', 'build', '-w', 'server']);
  for (const script of [['scripts/prerender.mjs'], ['scripts/precompress.mjs'], ['scripts/compliance-scan.mjs', '--require-output']]) {
    must('node', script, { env: FEED_ENV });
  }
  if (countFeedPages(join(root, 'client', 'dist')) === 0) throw new Stop('0 feed pages');

  const onlyFeed = (names) => names.trim() === FEED_PATH;
  // --porcelain lines are "XY path"; git() trims the leading blank of the first one
  if (!onlyFeed(git('status', '--porcelain').replace(/^\s*\S+\s+/, ''))) throw new Stop('diff beyond the feed JSON');
  mainStill(base);
  const title = `feat(feed): refresh products (${day.slice(5).replace('-', '/')}, auto)`;
  git('add', FEED_PATH);
  git('commit', '--quiet', '-m', title);
  const head = git('rev-parse', 'HEAD');
  if (!onlyFeed(git('diff', '--name-only', base, head))) throw new Stop('diff beyond the feed JSON');
  git('push', '--quiet', 'origin', branch);
  const body = `Automatic refresh: ${res.publish.rows.length} approved rows, ${res.held.length} new rows held for eye check.`;
  const pr = must('gh', ['pr', 'create', '--base', 'main', '--head', branch, '--title', title, '--body', body]).stdout.trim();
  log(`PR #${/\/pull\/(\d+)/.exec(pr)?.[1] ?? '?'} opened`);
  await waitRun('PR CI', ci(head, 'pull_request'), 60);
  mainStill(base);
  must('gh', ['pr', 'merge', pr, '--merge', '--match-head-commit', head]);

  const merged = originMain();
  if (git('rev-list', '--parents', '-n', '1', merged) !== `${merged} ${base} ${head}`) throw new Stop('main moved');
  await waitRun('main CI', ci(merged, 'push'), 60);
  mainStill(merged);

  onlyFeedUndeployed(merged);
  const seen = new Set(deploys().map((r) => r.databaseId));
  must('gh', ['workflow', 'run', 'deploy.yml', '--ref', 'main', '-f', 'action=deploy', '-f', `expected_sha=${merged}`]);
  await waitRun(
    'deploy',
    () => {
      const r = deploys().find((d) => !seen.has(d.databaseId));
      if (r && r.headSha !== merged) throw new Stop('deploy run is for another commit (main moved); check it by hand');
      return r;
    },
    110,
  );
  must('node', ['scripts/dev/live-check.mjs', '--launch', `--feed=${day}`]);
  log(`deployed ${merged.slice(0, 12)}: ${res.publish.rows.length} rows, live check OK`);
}

export async function main(argv = process.argv.slice(2), deps = {}) {
  const root = deps.root ?? HERE_ROOT;
  const now = deps.now ?? Date.now;
  const loadHidden = deps.loadHidden ?? defaultLoadHidden;
  const out = deps.log ?? ((l) => process.stdout.write(`${l}\n`));
  const opts = { dryRun: false, reset: false, trial: null, envFile: null };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--dry-run') opts.dryRun = true;
    else if (argv[i] === '--reset') opts.reset = true;
    else if (argv[i] === '--trial' && argv[i + 1]) opts.trial = resolve(argv[++i]);
    else if (argv[i] === '--env-file' && argv[i + 1]) opts.envFile = resolve(argv[++i]);
    else {
      out(`auto-refresh: unknown argument ${argv[i]}`);
      return 2;
    }
  }

  if (opts.dryRun) {
    const base = readJson(join(root, FEED_PATH));
    let age;
    try {
      age = feedAgeHours(base, now());
    } catch (e) {
      out(`  STOP ${e.message}`);
      return 1;
    }
    out(`dry run: local feed age ${age.toFixed(1)} h, ${age >= MIN_AGE_HOURS ? 'would act' : 'would skip'}`);
    const trialFile = opts.trial ?? join(root, '_workspace', 'feed-trial', 'aliexpress.json');
    if (!existsSync(trialFile)) {
      out(`dry run: no trial file at ${trialFile}`);
      return 0;
    }
    const res = await judgeAt(root, readJson(trialFile), base, loadHidden);
    out(`dry run: publish ${res.publish.rows.length}, held ${res.held.length} (+${res.heldHidden} hidden by the title rule)`);
    for (const r of res.held) out(`  held ${rowKey(r)}  ${r.title}`);
    for (const p of res.problems) out(`  STOP ${p}`);
    return res.problems.length > 0 ? 1 : 0;
  }

  const dir = join(root, '_workspace', 'auto-refresh');
  mkdirSync(dir, { recursive: true });
  const stateFile = join(dir, 'state.json');
  const logFile = join(dir, 'auto-refresh.log');
  const log = (line) => {
    const l = mask(line);
    out(l);
    appendFileSync(logFile, `${new Date(now()).toISOString()} ${l}\n`);
  };
  const release = await takeLock(root);
  if (!release) {
    log('auto-refresh: another run holds the lock');
    return 3;
  }
  try {
    const state = existsSync(stateFile) ? readJson(stateFile) : { failures: 0 };
    const save = (s) => writeFileSync(stateFile, `${JSON.stringify(s)}\n`);
    if (opts.reset) {
      save({ failures: 0 });
      log('auto-refresh: failure count reset');
      return 0;
    }
    if (state.failures >= MAX_FAILURES) {
      log(`auto-refresh: PAUSED after ${state.failures} failed runs (last: ${state.lastError ?? 'unknown'}). Fix, then --reset`);
      return 4;
    }
    const baseRun = deps.run ?? defaultRun;
    const childEnv = { ...process.env };
    delete childEnv.NODE_ENV;
    const run = (cmd, args, o = {}) => {
      const r = baseRun(cmd, args, { cwd: root, env: { ...childEnv, ...o.env } });
      // child output is never stored: it can carry credentials
      appendFileSync(logFile, `${mask(`$ ${cmd} ${args.join(' ')} -> ${r.code}`)}\n`);
      return r;
    };
    const ctx = { root, run, now, log, dir, envFile: opts.envFile, loadHidden, sleep: deps.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms))) };
    try {
      const gitOk = (...args) => {
        const r = run('git', args);
        if (r.code !== 0) throw new Stop(`git ${args.join(' ')} exited ${r.code}`);
        return r.stdout.trim();
      };
      gitOk('fetch', '--quiet', 'origin', 'main');
      ctx.base = gitOk('rev-parse', 'origin/main');
      const age = feedAgeHours(JSON.parse(gitOk('show', `${ctx.base}:${FEED_PATH}`)), now());
      if (age < MIN_AGE_HOURS) {
        log(`auto-refresh: feed is ${age.toFixed(1)} h old, nothing to do`);
        if (state.failures > 0) log(`auto-refresh: the last run failed (${state.lastError}); check the live site`);
        return 0;
      }
      // counted up front so that a killed run still counts
      save({ failures: state.failures + 1, lastError: 'run did not finish' });
      await refresh(ctx);
      save({ failures: 0 });
      return 0;
    } catch (e) {
      // other error messages can quote child output, so only their type is kept
      const why = e instanceof Stop ? mask(e.message) : `error: ${e.name}`;
      save({ failures: state.failures + 1, lastError: why });
      log(`auto-refresh: STOPPED - ${why}`);
      return 1;
    } finally {
      // the tree was clean when we switched, so the feed file is the only thing to put back
      if (ctx.onBranch) {
        run('git', ['checkout', '--quiet', 'HEAD', '--', FEED_PATH]);
        run('git', ['checkout', '--quiet', ctx.restore]);
      }
    }
  } finally {
    await release();
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = await main();
}
