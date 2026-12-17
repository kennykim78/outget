#!/usr/bin/env node
// Prints a draft of the "## DAILY YYYY-MM-DD" REPORT section (chief rule, from 12/18). Read-only: gh queries, stdout.
//   node scripts/dev/daily-report.mjs [--date=YYYY-MM-DD] [--today="..."]... [--blocker="..."]...
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const KST_MS = 9 * 60 * 60 * 1000;
export const kstDay = (iso) => new Date(Date.parse(iso) + KST_MS).toISOString().slice(0, 10);
export const previousDay = (day) => new Date(Date.parse(`${day}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);

export function buildDaily({ date, merged, deploys, open, today = [], blockers = [] }) {
  const y = previousDay(date);
  const done = [
    ...merged.filter((p) => kstDay(p.mergedAt) === y).map((p) => `merged #${p.number} ${p.title}`),
    ...deploys
      .filter((r) => kstDay(r.createdAt) === y)
      .map((r) => `deploy ${r.conclusion || 'running'} ${r.headSha.slice(0, 8)}`),
  ];
  const stuck = [...blockers, ...open.map((p) => `open PR #${p.number}${p.isDraft ? ' (draft)' : ''} ${p.title}`)];
  const list = (items, empty) => (items.length ? items : [empty]).map((s) => `  - ${s}`);
  return [
    `## DAILY ${date}`,
    `- Done ${y}:`,
    ...list(done, 'nothing merged or deployed'),
    '- Today:',
    ...list(today.slice(0, 3), 'TODO'),
    '- Blockers:',
    ...list(stuck, 'none'),
  ].join('\n');
}

const gh = (...args) => JSON.parse(execFileSync('gh', args, { encoding: 'utf8' }));
const values = (argv, name) => argv.filter((a) => a.startsWith(`--${name}=`)).map((a) => a.slice(name.length + 3));

function main(argv) {
  console.log(
    buildDaily({
      date: values(argv, 'date')[0] ?? kstDay(new Date().toISOString()),
      merged: gh('pr', 'list', '--state', 'merged', '--limit', '50', '--json', 'number,title,mergedAt'),
      deploys: gh('run', 'list', '--workflow', 'deploy.yml', '--limit', '30', '--json', 'conclusion,createdAt,headSha'),
      open: gh('pr', 'list', '--state', 'open', '--limit', '50', '--json', 'number,title,isDraft'),
      today: values(argv, 'today'),
      blockers: values(argv, 'blocker'),
    }),
  );
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main(process.argv.slice(2));
