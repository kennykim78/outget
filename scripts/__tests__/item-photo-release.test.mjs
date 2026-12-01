// 품목 공개 C6-IMG 회귀. C7의 git 프로세스는 모의하며 실제 git/빌드/프리렌더를 실행하지 않는다.
import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import childProcess from 'node:child_process';
import { syncBuiltinESMExports } from 'node:module';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { scanSources } from '../lib/rules-source.mjs';
import { loadBannedWords } from '../lib/normalize.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const files = JSON.parse(readFileSync(join(ROOT, 'server/src/__tests__/fixtures/item-photos-release.json'), 'utf8'));
const ids = Object.values(files).flat();
const rows = JSON.parse(readFileSync(join(ROOT, 'server/seed/photos.json'), 'utf8')).filter((p) => ids.includes(p.id));
const bw = loadBannedWords(join(ROOT, 'server/src/seed/banned-words.json'));

function scan(mutate = () => {}, omit) {
  const base = join(ROOT, '_workspace', 'codex-item-notice', 'tmp');
  mkdirSync(base, { recursive: true });
  const dir = mkdtempSync(join(base, 'item-c6-'));
  const findings = [];
  const fakeGit = mock.method(childProcess, 'spawnSync', (command) => {
    assert.equal(command, 'git');
    return { status: 1, stdout: '', stderr: '' }; // C7 NOT RUN; 프로세스 생성 0
  });
  syncBuiltinESMExports();
  try {
    const data = structuredClone(rows);
    mutate(data);
    mkdirSync(join(dir, 'server/seed'), { recursive: true });
    writeFileSync(join(dir, 'server/seed/photos.json'), JSON.stringify(data));
    // 실제 표기 소스도 C6-IMG-SPECIES-SRC를 통과해야 한다(사진 선택 우회 금지).
    for (const path of ['client/src/ui/PhotoTile.tsx', 'server/src/prerender/pages/common.ts', 'server/src/prerender/copy.ts']) {
      mkdirSync(dirname(join(dir, path)), { recursive: true });
      copyFileSync(join(ROOT, path), join(dir, path));
    }
    for (const asset of Object.keys(files)) {
      const prompt = `docs/assets/prompts/${asset.split('/').pop().replace(/\.webp$/, '.md')}`;
      for (const path of [`client/public${asset}`, prompt]) {
        if (path === omit) continue;
        mkdirSync(dirname(join(dir, path)), { recursive: true });
        copyFileSync(join(ROOT, path), join(dir, path));
      }
    }
    scanSources(dir, { bw, add: (rule, severity, file, line, message) => findings.push({ rule, severity, file, line, message }) }, []);
    assert.equal(fakeGit.mock.callCount(), 1);
    return findings.filter((f) => f.rule.startsWith('C6-IMG'));
  } finally {
    fakeGit.mock.restore();
    syncBuiltinESMExports();
    // mkdtempSync가 위 작업 폴더 아래 만든 경로만 정리한다.
    assert.ok(resolve(dir).startsWith(resolve(base) + '\\') || resolve(dir).startsWith(resolve(base) + '/'));
    rmSync(dir, { recursive: true, force: true });
  }
}

test('C6-IMG: 공개 품목 id 89개·파일 36개, 실제 판정·프롬프트·배포 파일 통과', () => {
  assert.equal(ids.length, 89);
  assert.equal(new Set(ids).size, 89);
  assert.equal(Object.keys(files).length, 36);
  assert.deepEqual(rows.map((p) => p.id).sort(), [...ids].sort());
  for (const [asset, expected] of Object.entries(files)) assert.deepEqual(rows.filter((p) => p.asset === asset).map((p) => p.id).sort(), [...expected].sort());
  assert.deepEqual(scan(), []);
});

for (const [name, change] of [
  ['machine signer', (p) => { p.speciesCheck.checkedBy = 'Codex'; }],
  ['missing generation', (p) => { p.generatedAt = null; }],
  ['product path', (p) => { p.asset = '/assets/products/test.webp'; }],
  ['wrong status', (p) => { p.status = 'REVIEW'; }],
]) test(`C6-IMG: 품목 ${name} 거부`, () => {
  assert.ok(scan((data) => change(data[0])).some((f) => f.rule === 'C6-IMG' && f.severity === 'FAIL'));
});

for (const path of ['client/public/assets/items/bird-cage.webp', 'docs/assets/prompts/bird-cage.md']) {
  test(`C6-IMG: 파일 누락 ${path} 거부`, () => {
    assert.ok(scan(undefined, path).some((f) => f.rule === 'C6-IMG' && f.severity === 'FAIL'));
  });
}
