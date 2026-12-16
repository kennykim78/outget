#!/usr/bin/env node
// 알리 규격 글 제한 읽기 실행기(수동 실행만). 한도·저장 범위는 scripts/lib/ali-spec-read.mjs.
//   대상 고르기(공식 API, server/dist 필요): node scripts/dev/read-ali-specs.mjs --pick → _workspace/ali_spec_cache/targets.json
//   사용: node scripts/dev/read-ali-specs.mjs --ids 100500...,100500...   (--pick 목록의 품목별 상위 4개 안에서만)
//         node scripts/dev/read-ali-specs.mjs --ids-file FILE            (JSON 문자열 배열)
//   출력은 상품별 규격 글 개수와 요약뿐. 결과: _workspace/ali_spec_cache/<id>.json. 차단이면 즉시 멈추고 exit 6.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BlockedError, createSpecReader } from '../lib/ali-spec-read.mjs';
import { allowedIds, pickTargets } from '../lib/ali-spec-pick.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const argv = process.argv.slice(2);
const opt = (k) => (argv.includes(k) ? argv[argv.indexOf(k) + 1] : null);
const CACHE = join(ROOT, '_workspace', 'ali_spec_cache');
if (argv.includes('--pick')) {
  const picked = await pickTargets({ root: ROOT });
  mkdirSync(CACHE, { recursive: true });
  writeFileSync(join(CACHE, 'targets.json'), `${JSON.stringify(picked, null, 2)}\n`);
  writeFileSync(join(CACHE, 'ids.json'), `${JSON.stringify([...new Set(picked.map((p) => p.productId))])}\n`);
  console.log(`read-ali-specs: 대상 ${picked.length}행(품목 ${new Set(picked.map((p) => p.supplyItemId)).size}) → ali_spec_cache/ids.json`);
  process.exit(0);
}
const file = opt('--ids-file');
const ids = [...new Set(file ? JSON.parse(readFileSync(file, 'utf8')) : (opt('--ids') ?? '').split(',').filter(Boolean))];
if (ids.length === 0) {
  console.error('read-ali-specs: --ids 또는 --ids-file 필요');
  process.exit(2);
}
const targets = join(CACHE, 'targets.json');
const allowed = existsSync(targets) ? allowedIds(JSON.parse(readFileSync(targets, 'utf8'))) : new Set();
const outside = ids.filter((id) => !allowed.has(String(id)));
if (outside.length > 0) {
  console.error(`read-ali-specs: 고른 목록(--pick) 품목별 상위 4개 밖의 id ${outside.length}개 — 읽지 않음`);
  process.exit(2);
}
const read = createSpecReader({ cacheDir: CACHE });
let found = 0;
let done = 0;
for (const id of ids) {
  try {
    const r = await read(id);
    done++;
    if (r.specs.length > 0) found++;
    console.log(`${id} ${r.cached ? '(캐시) ' : ''}규격 글 ${r.specs.length}${r.specs.length ? ` [${[...new Set(r.specs.map((s) => s.label))].join(',')}]` : ' — 미확인'}`);
  } catch (e) {
    if (e instanceof BlockedError) {
      console.error(`read-ali-specs: 중단 — ${e.message} (읽은 ${done}/${ids.length})`);
      process.exit(6);
    }
    console.error(`${id} 실패: ${String(e?.message).slice(0, 80)}`);
  }
}
console.log(`read-ali-specs: ${done}/${ids.length}쪽 · 규격 글 있음 ${found} · 미확인 ${done - found}`);
