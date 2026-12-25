#!/usr/bin/env node
// 새 시험 피드를 지금 피드와 견준다 — 눈 검수에서 이미 뺀 행(feed-drops.json)을 다시 빼고, 새로 생긴 행만 검수 목록으로 찍는다.
//   네트워크 0. 쓰는 파일은 _workspace/feed-trial/aliexpress.clean.json 하나. 사용: node scripts/dev/feed-diff.mjs [trial.json] [base.json]
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

// 상품 링크는 받을 때마다 바뀌므로 사진 파일 이름으로 같은 상품을 알아본다.
export const rowKey = (r) => `${r.animalTypeId}|${r.supplyItemId}|${String(r.imageUrl).split(/[?#]/)[0].split('/').pop()}`;

const itemPhoto = (key) => key.slice(key.indexOf('|') + 1);

const countBySlot = (rows) => {
  const n = new Map();
  for (const r of rows) {
    const slot = `${r.animalTypeId}|${r.supplyItemId}`;
    n.set(slot, (n.get(slot) ?? 0) + 1);
  }
  return n;
};

/**
 * hidden(row) = 사이트의 제목 규칙이 이미 숨기는 행인가(없으면 모두 보이는 것으로 본다).
 * unshown(row) = 사이트가 상품을 아예 보이지 않는 동물(GENERAL_INFO, 불변식 7)의 행인가. 새 피드에서 뺀다 —
 *   남기면 검수 없이 "아는 행"이 되어, 그 동물이 VERIFIED 가 된 뒤에도 검수 목록에 나오지 않는다.
 */
export function diffFeed(trial, base, drops, hidden = () => false, unshown = () => false) {
  const dropped = new Set(drops);
  const rejected = new Set(drops.map(itemPhoto));
  const known = new Set((base.rows ?? []).map(rowKey));
  const kept = (trial.rows ?? []).filter((r) => !dropped.has(rowKey(r)));
  const rows = kept.filter((r) => !unshown(r));
  const fresh = rows.filter((r) => !known.has(rowKey(r)));
  // 받기는 실패한 호출을 건너뛰고도 정상 종료한다 — 보이는 행이 절반 넘게 줄어든 동물·품목을 알린다(경고만, 실제로 줄었을 수도 있다).
  const now = countBySlot(rows.filter((r) => !hidden(r)));
  const lost = [...countBySlot((base.rows ?? []).filter((r) => !hidden(r) && !unshown(r)))]
    .map(([slot, before]) => ({ slot, before, after: now.get(slot) ?? 0 }))
    .filter((l) => l.after * 2 < l.before)
    .sort((a, b) => (a.after === 0 ? 0 : 1) - (b.after === 0 ? 0 : 1) || b.before - a.before);
  return {
    clean: { ...trial, rows },
    removed: (trial.rows ?? []).length - kept.length,
    unshown: kept.length - rows.length,
    fresh: fresh.filter((r) => !hidden(r)),
    hidden: fresh.filter(hidden).length,
    lost,
    noPrice: rows.filter((r) => !r.price).length,
    suspect: new Set(fresh.map(rowKey).filter((k) => rejected.has(itemPhoto(k)))),
  };
}

export function formatDiff({ clean, removed, unshown, fresh, hidden, suspect, lost, noPrice }) {
  const head = `Rows: ${clean.rows.length} kept, ${removed} removed by the drop list, ${fresh.length} new to check by eye, ${hidden} new but already hidden by the title rule.`;
  const warn = lost.map((l) => `WARNING ${l.slot}: ${l.before} rows before, ${l.after} now`);
  if (unshown > 0) warn.unshift(`Left out: ${unshown} rows of animals the site shows no products for.`);
  if (noPrice > 0) warn.push(`WARNING ${noPrice} rows without a price`);
  // 다른 동물에서 같은 품목·사진으로 뺀 적이 있는 행을 맨 위에 둔다.
  const first = [...fresh].sort((a, b) => suspect.has(rowKey(b)) - suspect.has(rowKey(a)));
  const lines = first.map((r) => `- [ ] ${rowKey(r)}  ${suspect.has(rowKey(r)) ? '(!) rejected for another animal: ' : ''}${String(r.title).replace(/\s+/g, ' ')}`);
  return `${[head, ...warn, ...lines].join('\n')}\n`;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const here = dirname(fileURLToPath(import.meta.url));
  const root = join(here, '..', '..');
  const out = join(root, '_workspace', 'feed-trial', 'aliexpress.clean.json');
  const read = (f) => JSON.parse(readFileSync(f, 'utf8'));
  const trial = resolve(process.argv[2] ?? join(root, '_workspace', 'feed-trial', 'aliexpress.json'));
  const base = resolve(process.argv[3] ?? join(root, 'server', 'product-feed', 'aliexpress.json'));
  // 사이트와 같은 제목 규칙을 그대로 쓴다(Node 22.18+ 는 .ts 를 바로 읽는다).
  const { isOffItemTitle } = await import(pathToFileURL(join(root, 'server', 'src', 'engine', 'feed-item-words.ts')).href);
  const hidden = (r) => isOffItemTitle(r.supplyItemId, String(r.title), r.animalTypeId);
  const generalInfo = new Set(read(join(root, 'server', 'seed', 'animal-types.json')).filter((a) => a.reviewStatus === 'GENERAL_INFO').map((a) => a.id));
  const res = diffFeed(read(trial), read(base), read(join(here, 'feed-drops.json')).drops, hidden, (r) => generalInfo.has(r.animalTypeId));
  writeFileSync(out, `${JSON.stringify(res.clean, null, 2)}\n`);
  process.stdout.write(formatDiff(res));
}
