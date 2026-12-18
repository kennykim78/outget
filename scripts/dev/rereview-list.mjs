// 재검수 대상 목록(읽기 전용, 네트워크 0) — docs/ops/content-rereview.md.
//   node scripts/dev/rereview-list.mjs [--within 45] [--now YYYY-MM-DD]
//   서명·날짜를 쓰지 않는다. 확인 결과 파일은 scripts/review-packets/ 의 것을 쓴다.
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const STALE_DAYS = 180;
const SEED_DIR = new URL('../../server/seed/', import.meta.url);
const DAY = 86_400_000;

export function readSeed(dir = SEED_DIR) {
  const out = {};
  for (const f of readdirSync(dir).filter((n) => n.endsWith('.json'))) {
    const rows = JSON.parse(readFileSync(new URL(f, dir), 'utf8'));
    if (Array.isArray(rows)) out[f] = rows;
  }
  return out;
}

function nested(value, key, found = []) {
  if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) {
      if (k === key && typeof v === 'string') found.push(v);
      else nested(v, key, found);
    }
  }
  return found;
}

// VERIFIED → 검수일, GENERAL_INFO → 초안일, 그 밖(팁·사진) → 가장 오래된 checkedAt. 없으면 대상 아님.
function baseDate(row) {
  if (row.reviewStatus === 'VERIFIED') return row.verifiedAt;
  if (row.reviewStatus === 'GENERAL_INFO') return row.draftedAt;
  return nested(row, 'checkedAt').sort()[0];
}

export function dueRows(seed, { now, within }) {
  const today = Date.parse(now);
  const rows = [];
  for (const [file, list] of Object.entries(seed)) {
    for (const row of list) {
      const base = Date.parse(baseDate(row) ?? '');
      if (Number.isNaN(base)) continue;
      const last = base + STALE_DAYS * DAY;
      const daysLeft = Math.round((last - today) / DAY);
      if (daysLeft > within) continue;
      rows.push({
        file,
        id: row.id,
        status: row.reviewStatus ?? '-',
        lastShown: new Date(last).toISOString().slice(0, 10),
        daysLeft,
        sources: [...new Set(nested(row, 'url').concat(nested(row, 'sourceUrl')))],
      });
    }
  }
  return rows.sort((a, b) => a.daysLeft - b.daysLeft || a.file.localeCompare(b.file));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const opt = (name, fallback) => {
    const i = process.argv.indexOf(name);
    return i >= 0 ? process.argv[i + 1] : fallback;
  };
  const now = opt('--now', new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul' }).format(new Date()));
  const within = Number(opt('--within', '45'));
  if (Number.isNaN(Date.parse(now)) || !Number.isInteger(within)) {
    console.error('usage: rereview-list.mjs [--within <days>] [--now YYYY-MM-DD]');
    process.exit(2);
  }
  const rows = dueRows(readSeed(), { now, within });
  for (const r of rows) console.log([r.lastShown, r.daysLeft, r.file, r.id, r.status, r.sources.join(' ')].join('\t'));
  console.log(`rereview-list: ${rows.length} rows due within ${within} days of ${now}`);
}
