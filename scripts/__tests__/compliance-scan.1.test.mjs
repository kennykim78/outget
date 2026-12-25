// Cases 1/4 of compliance-scan.cases.mjs (split so that they run in parallel).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';

test('compliance-scan shards: files 1~4 cover every case once', () => {
  const files = readdirSync(new URL('.', import.meta.url)).filter((f) => /^compliance-scan\..*test\.mjs$/.test(f)).sort();
  assert.deepEqual(files, [1, 2, 3, 4].map((n) => `compliance-scan.${n}.test.mjs`));
  files.forEach((f, index) => {
    const src = readFileSync(new URL(f, import.meta.url), 'utf8');
    assert.ok(src.includes(`globalThis.__complianceScanShard = { index: ${index}, total: ${files.length} };`), f);
    assert.ok(src.includes("await import('./compliance-scan.cases.mjs');"), f);
  });
});

globalThis.__complianceScanShard = { index: 0, total: 4 };
await import('./compliance-scan.cases.mjs');
