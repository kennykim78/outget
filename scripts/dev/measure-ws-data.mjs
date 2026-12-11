#!/usr/bin/env node
// ws-data 크기 실측(읽기 전용, 의존성 0). 사용: node scripts/dev/measure-ws-data.mjs [distDir=client/dist] [top=10]
// 프리렌더 *.html 의 <script id="ws-data"> 본문 바이트·`"feed":` 부분 바이트를 재서 상한(전체 32KB, feed 1.5KB)과 대조한다. 값은 출력하지 않는다.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';

const TOTAL_MAX = 32 * 1024;
const FEED_MAX = 1536;
const dist = resolve(process.argv[2] ?? 'client/dist');
const top = Number(process.argv[3] ?? 10);
if (!existsSync(dist)) { console.error(`dist 없음: ${dist} (빌드 뒤 실행)`); process.exit(2); }

const walk = (d, out = []) => {
  for (const n of readdirSync(d)) {
    const p = join(d, n);
    if (statSync(p).isDirectory()) { if (n !== 'assets') walk(p, out); } else if (n.endsWith('.html')) out.push(p);
  }
  return out;
};
const RE = /<script id="ws-data"[^>]*>([\s\S]*?)<\/script>/;
const rows = [];
for (const f of walk(dist)) {
  const m = RE.exec(readFileSync(f, 'utf8'));
  if (!m) continue;
  const total = Buffer.byteLength(m[1], 'utf8');
  const i = m[1].indexOf(',"feed":');
  rows.push({ page: relative(dist, f).replace(/\\/g, '/'), total, feed: i < 0 ? 0 : Buffer.byteLength(m[1].slice(i), 'utf8') });
}
rows.sort((a, b) => b.total - a.total);
console.log(`ws-data 페이지 ${rows.length}개 · 상한 전체 ${TOTAL_MAX}B / feed ${FEED_MAX}B`);
for (const r of rows.slice(0, top)) console.log(`${String(r.total).padStart(6)}B feed=${String(r.feed).padStart(5)}B  ${r.page}`);
const over = rows.filter((r) => r.total > TOTAL_MAX || r.feed > FEED_MAX);
console.log(over.length ? `초과 ${over.length}건` : '초과 0건');
process.exit(over.length ? 1 : 0);
