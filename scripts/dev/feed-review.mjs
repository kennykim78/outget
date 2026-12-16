#!/usr/bin/env node
// 피드 파일 눈 검수표 — 신선도(가격 숨김·블록 내림까지 남은 시간)와 품목별 제목 체크 목록을 찍는다.
//   파일 읽기 전용(쓰기·네트워크 0). 사용: node scripts/dev/feed-review.mjs [feed.json]  (기본 _workspace/feed-trial/aliexpress.json)
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

// server/src/engine/feed-types.ts 와 같은 값(시험으로 고정).
export const FEED_PRICE_HOURS = 72;
export const FEED_BLOCK_HOURS = 168;

const stage = (age, limit, shown, gone) => (age > limit ? gone : `${shown} (${Math.floor(limit - age)} h left)`);

export function buildReview(feed, nowMs) {
  const rows = feed.rows ?? [];
  if (rows.length === 0) return 'No rows in this feed file.\n';
  const times = [feed.generatedAt, ...rows.map((r) => r.fetchedAt)].map((s) => Date.parse(s)).filter(Number.isFinite);
  if (times.length === 0) return 'No readable time in this feed file.\n';
  const age = (nowMs - Math.min(...times)) / 3_600_000;
  const head = `Age: ${Math.floor(age)} h — ${stage(age, FEED_PRICE_HOURS, 'prices shown', 'prices HIDDEN')}, ${stage(age, FEED_BLOCK_HOURS, 'block shown', 'block REMOVED')}. Rows: ${rows.length}.`;
  const groups = new Map();
  for (const r of rows) {
    const key = `${r.animalTypeId} / ${r.supplyItemId}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(r);
  }
  const blocks = [...groups.keys()].sort().map((key) => {
    const list = groups.get(key).slice().sort((a, b) => a.rank - b.rank);
    return [`## ${key} (${list.length})`, ...list.map((r) => `- [ ] ${String(r.title).replace(/\s+/g, ' ')}`)].join('\n');
  });
  return `${head}\n\n${blocks.join('\n\n')}\n`;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
  const file = process.argv[2] ? resolve(process.argv[2]) : join(root, '_workspace', 'feed-trial', 'aliexpress.json');
  try {
    process.stdout.write(buildReview(JSON.parse(readFileSync(file, 'utf8')), Date.now()));
  } catch (e) {
    console.error(`feed-review: cannot read ${file} (${e.code ?? e.name})`);
    process.exit(1);
  }
}
