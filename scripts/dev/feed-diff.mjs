#!/usr/bin/env node
// 새 시험 피드를 지금 피드와 견준다 — 눈 검수에서 이미 뺀 행(feed-drops.json)을 다시 빼고, 새로 생긴 행만 검수 목록으로 찍는다.
//   네트워크 0. 쓰는 파일은 _workspace/feed-trial/aliexpress.clean.json 하나. 사용: node scripts/dev/feed-diff.mjs [trial.json] [base.json]
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

// 상품 링크는 받을 때마다 바뀌므로 사진 파일 이름으로 같은 상품을 알아본다.
export const rowKey = (r) => `${r.animalTypeId}|${r.supplyItemId}|${String(r.imageUrl).split(/[?#]/)[0].split('/').pop()}`;

export function diffFeed(trial, base, drops) {
  const dropped = new Set(drops);
  const known = new Set((base.rows ?? []).map(rowKey));
  const rows = (trial.rows ?? []).filter((r) => !dropped.has(rowKey(r)));
  return {
    clean: { ...trial, rows },
    removed: (trial.rows ?? []).length - rows.length,
    fresh: rows.filter((r) => !known.has(rowKey(r))),
  };
}

export function formatDiff({ clean, removed, fresh }) {
  const head = `Rows: ${clean.rows.length} kept, ${removed} removed by the drop list, ${fresh.length} new to check by eye.`;
  const lines = fresh.map((r) => `- [ ] ${rowKey(r)}  ${String(r.title).replace(/\s+/g, ' ')}`);
  return `${[head, ...lines].join('\n')}\n`;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const here = dirname(fileURLToPath(import.meta.url));
  const root = join(here, '..', '..');
  const out = join(root, '_workspace', 'feed-trial', 'aliexpress.clean.json');
  const read = (f) => JSON.parse(readFileSync(f, 'utf8'));
  const trial = resolve(process.argv[2] ?? join(root, '_workspace', 'feed-trial', 'aliexpress.json'));
  const base = resolve(process.argv[3] ?? join(root, 'server', 'product-feed', 'aliexpress.json'));
  const res = diffFeed(read(trial), read(base), read(join(here, 'feed-drops.json')).drops);
  writeFileSync(out, `${JSON.stringify(res.clean, null, 2)}\n`);
  process.stdout.write(formatDiff(res));
}
