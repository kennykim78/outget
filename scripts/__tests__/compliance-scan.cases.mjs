// scripts/compliance-scan.mjs — 규칙별 주입(exit 1 + 규칙 ID) / 깨끗(exit 0) 양방향 테스트.
//   R3 계획 §5 C1-FETCH ~ C8-OUT-SAFE, §6-1 정규화, D8/D9/D10.
//   이 파일도 실트리 스캔 대상이다(scripts/__tests__ 제외 안 함) — 위반 문자열은 전부 j(...)로 런타임 조립한다.
// Vitest 이름 필터에서도 node:test 전체 시험이 별도로 실행되지 않게 한다.
const { test: runCase, after } = process.env.VITEST
  ? await import('vitest').then(({ test, afterAll }) => ({ test, after: afterAll }))
  : await import('node:test');
import assert from 'node:assert/strict';
import { spawnSync, execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, readFileSync, existsSync, unlinkSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { brotliCompressSync, gzipSync } from 'node:zlib';

// Split for CI time: compliance-scan.1~4.test.mjs each run every 4th case (in order of registration).
//   This file run directly (node --test scripts/__tests__/compliance-scan.cases.mjs) has no shard set and runs all cases.
const SHARD = globalThis.__complianceScanShard ?? null; // { index, total }
let caseNo = 0;
const test = (...args) => {
  const mine = SHARD === null || caseNo % SHARD.total === SHARD.index;
  caseNo += 1;
  return mine ? runCase(...args) : undefined;
};

const HERE = dirname(fileURLToPath(import.meta.url));
const SCANNER = resolve(HERE, '..', 'compliance-scan.mjs');
const j = (...parts) => parts.join('');
/** 노출 기준일 — 고정(실시계 결합 0, F14). meta().verifiedAt + 1일. */
const FIXED_NOW = '2026-10-01';

// ── 조립 문자열(소스에 위반 리터럴 0) ─────────────────────────
const HTTPS = j('htt', 'ps://');
const MAP_HOST = j('oapi.map.', 'naver.com');
const PST_HOST = j('*.pst', 'atic.net');
const OPENAPI_HOST = j('open', 'api.', 'naver.com');
const FETCH = j('fe', 'tch');
const KO = {
  okay: j('괜', '찮다'),
  safe: j('안', '전하다'),
  cheapest: j('최', '저가'),
  bySales: j('판', '매순'),
  best: j('베', '스트'),
  accuracy: j('정', '확도'),
  signup: j('회원', '가입'),
  purchase: j('구', '매'),
  safeStem: j('안', '전'),
  okayStem: j('괜', '찮'),
  expertN: j('전문', '가'),
};

const BANNED_WORDS = {
  v: 1,
  banned: [
    { term: KO.okay, pattern: KO.okay },
    { term: KO.safe, pattern: KO.safe },
    { term: KO.cheapest, pattern: KO.cheapest },
    { term: KO.bySales, pattern: KO.bySales },
    { term: KO.best, pattern: KO.best },
    { term: KO.accuracy, pattern: KO.accuracy },
    {
      term: j(KO.expertN, ' N명'),
      pattern: j(KO.expertN, '\\s*(?:\\d+|[한두세네다섯여섯일곱여덟아홉열스물서른마흔쉰백천일이삼사오육칠팔구십]+)\\s*명'),
    },
    { term: KO.signup, pattern: KO.signup },
    { term: KO.purchase, pattern: KO.purchase },
  ],
  stems: [
    { term: KO.safeStem, pattern: KO.safeStem },
    { term: KO.okayStem, pattern: KO.okayStem },
  ],
};

const meta = (over = {}) => ({
  reviewStatus: 'VERIFIED',
  reviewerType: 'EXPERIENCED_KEEPER',
  verifiedBy: 'keeper-kim',
  verifiedAt: '2026-09-30',
  contentKind: 'SPEC',
  source: [{ url: j(HTTPS, 'example.org/care'), title: 'care guide', accessedAt: '2026-09-30' }],
  ...over,
});

function baseSeed() {
  return {
    'animal-types.json': [
      {
        id: 'hamster-golden', slug: 'hamster/golden', group: 'SMALL_MAMMAL', displayName: '골든햄스터', status: 'ACTIVE',
        aliases: ['시리안햄스터'], taxonId: 'tx-fixture', careProfileId: 'cp-syrian', careOverrides: {}, oneLiner: '단독 사육', ...meta({ contentKind: 'CARE' }),
      },
      {
        id: 'hamster-dwarf', slug: 'hamster/dwarf', group: 'SMALL_MAMMAL', displayName: '드워프햄스터', status: 'PLANNED',
        aliases: [], taxonId: null, careProfileId: null, careOverrides: {}, ...meta({ reviewStatus: 'DRAFT', reviewerType: 'AI_DRAFT', verifiedBy: null, verifiedAt: null }),
      },
    ],
    // 합성 종 자리표시(실제 종·법 사실 아님) — Taxon 참조 공개 규칙 검사용(타입 노출은 Taxon 을 보지 않음, K-4 되돌림).
    'taxa.json': [
      {
        id: 'tx-fixture', scientificName: 'Fixtura testa', koreanName: '픽스처종', legal: { animalProtectionAct6: false, cites: false, designatedWildlifeWhitelist: null, note: null },
        revisionOf: null, ...meta({ contentKind: 'LEGAL', reviewerType: 'OFFICIAL_SOURCE' }),
      },
    ],
    'care-profiles.json': [{ id: 'cp-syrian', name: '골든햄스터 기본', taxonIds: [], facts: {}, careNotes: ['단독 사육'], ...meta({ contentKind: 'CARE' }) }],
    'supply-items.json': [
      { id: 'cage', name: '케이지', category: 'CAGE', lifecycle: 'DURABLE', specSchema: { fields: [] }, compatibleAlternativeIds: [], description: '바닥 면적이 우선', ...meta() },
      { id: 'wheel', name: '쳇바퀴', category: 'WHEEL', lifecycle: 'DURABLE', specSchema: { fields: [] }, compatibleAlternativeIds: [], description: '통면', ...meta({ reviewStatus: 'DRAFT', reviewerType: 'AI_DRAFT', verifiedBy: null, verifiedAt: null }) },
    ],
    'supply-requirements.json': [
      {
        id: 'req-cage', careProfileId: 'cp-syrian', supplyItemId: 'cage', priority: 'REQUIRED', orderHint: 'BEFORE_ARRIVAL',
        why: '바닥을 넓게 써요', caution: null, avoid: null, searchKeyword: '햄스터 케이지',
        minSpec: { rules: [{ key: 'floorWcm', op: 'gte', value: 60, reason: '활동 바닥' }] }, recommendedSpec: { rules: [] }, ...meta(),
      },
      {
        id: 'req-wheel', careProfileId: 'cp-syrian', supplyItemId: 'wheel', priority: 'REQUIRED', orderHint: 'BEFORE_ARRIVAL',
        why: '많이 달려요', caution: null, avoid: null, searchKeyword: '햄스터 쳇바퀴',
        minSpec: { rules: [] }, recommendedSpec: { rules: [] }, ...meta(),
      },
    ],
    'compatibility-rules.json': [],
    'setup-bundles.json': [
      { id: 'sb-1', careProfileId: 'cp-syrian', tier: 'BUDGET', name: '실속', purpose: '기준은 지키고', itemIds: ['cage'], estimatedRangeText: null, note: null, ...meta({ contentKind: 'CARE' }) },
    ],
    'curated-products.json': [
      {
        id: 'cp-001', supplyItemId: 'cage', careProfileIds: ['cp-syrian'], title: '넓은 케이지', imageAsset: '/assets/products/cp-001.webp',
        specValues: { floorWcm: 80 }, meetsMinSpec: true, specVerifiedBy: 'op', specVerifiedAt: '2026-09-30', status: 'ACTIVE', imageLicense: 'OWN_PHOTO', ...meta(),
      },
      {
        id: 'cp-002', supplyItemId: 'cage', careProfileIds: ['cp-syrian'], title: '작은 케이지', imageAsset: null,
        specValues: { floorWcm: 40 }, meetsMinSpec: false, specVerifiedBy: null, specVerifiedAt: null, status: 'SLOT', imageLicense: 'NONE', ...meta({ reviewStatus: 'DRAFT', reviewerType: 'AI_DRAFT', verifiedBy: null, verifiedAt: null }),
      },
    ],
    'testimonials.json': [
      { id: 't-001', quote: '', animalTypeId: 'hamster-golden', situation: 'FIRST_TIME', linkedAction: 'CHECKLIST', verifiedUsage: false, source: 'BETA', consentAt: null, status: 'SLOT', reviewerImage: null, reviewerImageConsent: false },
    ],
    'vet-clinics.json': [
      {
        id: 'vc-1', name: '마포 동물병원', region: '서울 마포구', treats: ['hamster-golden'], night: false, emergency: false, phone: '02-000-0000', address: '서울 마포구',
        lat: 37.5, lng: 126.9, verification: { status: 'VERIFIED', method: 'PHONE_CALL', verifiedAt: '2026-09-30', note: '' },
      },
    ],
    'photos.json': [
      { id: 'ph-01', scene: 'x', slot: 'intro-1', query: 'q', source: null, license: null, author: null, sourceUrl: null, downloadedAt: null, modified: false, status: 'SLOT' },
    ],
  };
}

const GUARD_TEST = [
  "import { isVerified, isTestimonialExposable } from '../engine/index.js';",
  "it('V01 AI_DRAFT', () => { expect(issues('V01')).toContain('AI_DRAFT'); });",
  "it('isVerified AI_DRAFT', () => { expect(isVerified({ reviewerType: 'AI_DRAFT' })).toBe(false); });",
  "it('t', () => { expect(isTestimonialExposable({})).toBe(false); });",
  '',
].join('\n');

/**
 * spa.ts 픽스처(D21 구조: 기본 SPA_CSP·공통 꼬리·VET_CSP·cspForPath). QA-M D3 — 변이는 인수로 주입.
 *   spaExtra: SPA_CSP script-src 뒤에 붙일 텍스트, tailExtra: 공통 꼬리에 넣을 항목, pick: cspForPath 본문.
 */
function spaTs({ spaExtra = '', tailExtra = '', pick = "p === '/vet' || p.startsWith('/vet/') ? VET_CSP : SPA_CSP" } = {}) {
  return [
    'const CSP_COMMON_TAIL = [',
    `  "base-uri 'none'",${tailExtra}`,
    '];',
    'export const SPA_CSP = [',
    `  "default-src 'self'",`,
    `  "script-src 'self'${spaExtra}",`,
    '  ...CSP_COMMON_TAIL,',
    "].join('; ');",
    'export const VET_CSP = [',
    j(`  "script-src 'self' `, HTTPS, MAP_HOST, '",'),
    j(`  "img-src 'self' https://`, PST_HOST, '",'),
    '  ...CSP_COMMON_TAIL,',
    "].join('; ');",
    'export function cspForPath(p) {',
    `  return ${pick};`,
    '}',
    '',
  ].join('\n');
}

function baseSource() {
  return {
    'package.json': JSON.stringify({ name: 'fx', private: true }),
    'client/package.json': JSON.stringify({ name: 'c', dependencies: { react: '^18' }, devDependencies: { jsdom: '^29' } }),
    'server/package.json': JSON.stringify({ name: 's', dependencies: { express: '^4' } }),
    'client/src/app.ts': j("export const load = () => ", FETCH, "('/api/vets');\n"),
    'client/src/map/loader.ts': j("export const SDK = '", HTTPS, MAP_HOST, "/openapi/v3/maps.js';\n"),
    'server/src/middleware/spa.ts': spaTs(),
    'server/src/vet/vet.prisma.repo.ts': [
      "import { VET_LISTED_STATUS } from '../engine/exposure.js';",
      'export const list = (prisma) => prisma.vetClinic.findMany({ where: { status: VET_LISTED_STATUS } });',
      '',
    ].join('\n'),
    'server/src/__tests__/guards.test.ts': GUARD_TEST,
    'server/src/seed/banned-words.json': JSON.stringify(BANNED_WORDS, null, 2),
    'server/prisma/schema.prisma': 'model VetClinic {\n  id String @id\n  lat Float?\n  lng Float?\n}\n',
    'scripts/tool.mjs': 'export const ok = 1;\n',
    'server/src/privacy/policy.ts': POLICY_TS,
  };
}

// ── C9-PRIVACY 픽스처(계획 86 P11) ─────────────────────────────
const POLICY_TS = [
  'export const DAY_MS = 24 * 60 * 60 * 1000;',
  'export const UNUSED_USER_RETENTION_DAYS = 365;',
  'export const EVENT_LOG_RETENTION_DAYS = 90;',
  'export const MAGIC_TOKEN_RETENTION_MS = 0;',
  "export const BACKUP_DIR_ENV = 'WS_BACKUP_DIR';",
  '',
].join('\n');
const KENNY = j('{{KEN', 'NY:officerName}}');
const policySpan = (name, v) => `<span data-ws-policy="${name}">${v}</span>`;
function privacyMain({ user = 365, event = 90, placeholder = false } = {}) {
  return [
    '<main class="ws-page" data-ws-route="PRIVACY"><h1>개인정보 처리방침</h1>',
    `<p>마지막으로 쓴 날부터 ${policySpan('UNUSED_USER_RETENTION_DAYS', user)}일 동안 쓰지 않으면 지워요.</p>`,
    `<p>이용 통계는 ${policySpan('EVENT_LOG_RETENTION_DAYS', event)}일 동안 보관해요.</p>`,
    placeholder ? `<p>성명: ${KENNY}</p>` : '',
    '</main>',
  ].join('');
}

// ── 산출물(dist) 픽스처 ─────────────────────────────────────
const SAFE_HEAD = '<title>WithSmall</title><meta name="description" content="작은 반려동물 준비">';
function page(body, wsData = { v: 1, data: { types: [], requirements: [], products: [], bundles: [], vets: [], testimonials: [] } }) {
  return [
    '<!doctype html><html lang="ko"><head>', SAFE_HEAD,
    '<link rel="canonical" href="http://localhost:3001/">',
    '<script type="application/ld+json">{"@context":"https://schema.org","@type":"BreadcrumbList","itemListElement":[]}</script>',
    '</head><body><div id="root" data-ws-prerendered="1">',
    '<header class="ws-header"><a href="/">WithSmall</a></header>',
    body,
    '<footer><a href="/vet">병원</a><a href="/privacy">개인정보 처리방침</a></footer>',
    '</div>',
    '<script id="ws-data" type="application/json">', JSON.stringify(wsData), '</script>',
    '<script type="module" src="/assets/index-abc.js"></script>',
    '<script id="vite-plugin-pwa:register-sw" src="/registerSW.js"></script>',
    '</body></html>',
  ].join('');
}

function baseOutput() {
  const typeData = {
    v: 1,
    route: { kind: 'TYPE', path: '/hamster/golden', typeId: 'hamster-golden' },
    layer: null,
    catalogUrl: '/data/catalog.v1.abcd1234.json',
    data: {
      types: [{ id: 'hamster-golden', slug: 'hamster/golden', displayName: '골든햄스터' }],
      requirements: [{ animalTypeId: 'hamster-golden', supplyItemId: 'cage', why: '바닥을 넓게 써요', item: { id: 'cage', name: '케이지', alternativeIds: [] } }],
      products: [{ id: 'cp-001', supplyItemId: 'cage', title: '넓은 케이지' }],
      bundles: [{ id: 'sb-1', name: '실속' }],
      vets: [{ id: 'vc-1', name: '마포 동물병원' }],
      testimonials: [],
    },
  };
  return {
    'index.html': page('<main class="ws-page" data-ws-route="HOME"><section data-ws-section="now"><h2>지금 필요한 것</h2></section></main>'),
    'hamster/golden/index.html': page(
      [
        '<main class="ws-page" data-ws-route="TYPE" data-ws-type="hamster-golden">',
        '<section data-ws-section="now"><ul><li data-ws-id="supplyRequirements#req-cage"><a href="/hamster/golden/supplies/cage">케이지</a></li></ul></section>',
        '<section data-ws-section="products"><article data-ws-id="curatedProducts#cp-001"><img src="/assets/products/cp-001.webp" alt="넓은 케이지"></article></section>',
        j('<a href="', HTTPS, 'www.coupang.com/np/search?q=x" rel="noopener noreferrer">쿠팡에서 찾기</a>'),
        '</main>',
      ].join(''),
      typeData,
    ),
    'privacy/index.html': page(privacyMain()),
    'robots.txt': 'User-agent: *\nDisallow: /\n',
    'sitemap.xml': '<?xml version="1.0"?><urlset><url><loc>http://localhost:3001/</loc></url><url><loc>http://localhost:3001/hamster/golden</loc></url></urlset>',
    'data/catalog.v1.abcd1234.json': JSON.stringify({
      v: 1,
      animalTypes: [{ id: 'hamster-golden', displayName: '골든햄스터' }],
      careProfiles: [{ id: 'cp-syrian' }],
      supplyItems: [{ id: 'cage', name: '케이지' }],
      supplyRequirements: [{ id: 'req-cage', why: '바닥을 넓게 써요' }],
      compatibilityRules: [],
    }),
  };
}

function manifestFor(seedDigest, over = {}) {
  return {
    v: 1,
    seedDigest,
    indexable: false,
    mode: 'development',
    routes: [
      { path: '/', file: 'index.html', kind: 'HOME', indexable: true },
      { path: '/hamster/golden', file: 'hamster/golden/index.html', kind: 'TYPE', typeId: 'hamster-golden', indexable: true },
      { path: '/privacy', file: 'privacy/index.html', kind: 'PRIVACY', indexable: true },
    ],
    ...over,
  };
}

// ── 픽스처 생성·실행 ─────────────────────────────────────────
const made = [];
function writeTree(root, files) {
  for (const [rel, content] of Object.entries(files)) {
    const abs = join(root, ...rel.split('/'));
    mkdirSync(dirname(abs), { recursive: true });
    writeFileSync(abs, typeof content === 'string' ? content : JSON.stringify(content, null, 2));
  }
}

/** opts: { source(files), seed(seed), output(files)|null, manifest(digest)=>obj|null } */
async function makeRoot({ source, seed, output, manifest } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'compliance-scan-'));
  made.push(root);
  const src = baseSource();
  if (source) source(src);
  writeTree(root, src);
  const sd = baseSeed();
  if (seed) seed(sd);
  const seedFiles = {};
  for (const [f, rows] of Object.entries(sd)) seedFiles[`server/seed/${f}`] = rows;
  writeTree(root, seedFiles);
  if (output !== null && output !== undefined) {
    const out = baseOutput();
    output(out);
    const dist = {};
    for (const [f, c] of Object.entries(out)) dist[`client/dist/${f}`] = c;
    writeTree(root, dist);
    const { seedDigest } = await import('../lib/seed-exposure.mjs');
    const digest = seedDigest(join(root, 'server', 'seed'));
    const m = (manifest ?? manifestFor)(digest);
    if (m) writeTree(root, { 'client/dist/prerender-manifest.json': m });
  }
  return root;
}

/** --now 를 주지 않으면 FIXED_NOW. */
function scan(root, ...flags) {
  const now = flags.includes('--now') ? [] : ['--now', FIXED_NOW];
  const r = spawnSync(process.execPath, [SCANNER, '--root', root, '--json', ...now, ...flags], { encoding: 'utf8' });
  let json = null;
  try {
    json = JSON.parse(r.stdout);
  } catch {
    json = null;
  }
  return { code: r.status, json, stdout: r.stdout, stderr: r.stderr };
}

const rulesOf = (res, severity) =>
  (res.json?.findings ?? []).filter((f) => !severity || f.severity === severity).map((f) => f.rule);

function expectFail(res, rule) {
  assert.equal(res.code, 1, `exit 1 기대, 실제 ${res.code}\n${res.stdout}\n${res.stderr}`);
  assert.ok(rulesOf(res, 'FAIL').includes(rule), `${rule} FAIL 기대, 실제 ${JSON.stringify(res.json?.findings)}`);
}

function expectClean(res) {
  assert.equal(res.code, 0, `exit 0 기대, 실제 ${res.code}\n${res.stdout}\n${res.stderr}`);
  assert.deepEqual(rulesOf(res, 'FAIL'), []);
}

const noop = () => {};

after(() => {
  for (const d of made) rmSync(d, { recursive: true, force: true });
});

// ── 깨끗한 트리 ─────────────────────────────────────────────
test('clean: 소스+시드만(산출물 없음) → exit 0, outputs NOT RUN', async () => {
  const res = scan(await makeRoot());
  expectClean(res);
  assert.equal(res.json.outputs, 'NOT RUN');
});

test('clean: 산출물 포함 → exit 0, outputs RUN', async () => {
  const res = scan(await makeRoot({ output: noop }));
  expectClean(res);
  assert.equal(res.json.outputs, 'RUN');
});

test('--require-output: manifest 없으면 exit 1 NOT RUN', async () => {
  const res = scan(await makeRoot(), '--require-output');
  expectFail(res, 'C0-OUTPUT');
  assert.match(JSON.stringify(res.json), /NOT RUN/);
});

test('--require-output: 산출물 있으면 exit 0', async () => {
  expectClean(scan(await makeRoot({ output: noop }), '--require-output'));
});

test('설정 오류: banned-words.json 없음 → exit 2', async () => {
  const root = await makeRoot();
  unlinkSync(join(root, 'server', 'src', 'seed', 'banned-words.json'));
  assert.equal(scan(root).code, 2);
});

test('설정 오류: banned-words.json 형식 오류 → exit 2', async () => {
  const root = await makeRoot({ source: (s) => { s['server/src/seed/banned-words.json'] = '{ "v": 1, "banned": [ "x\\q" ] '; } });
  assert.equal(scan(root).code, 2);
});

test('사람용 출력: 위반 시 FAIL 요약 + 파일:라인', async () => {
  const root = await makeRoot({ source: (s) => { s['client/src/x.ts'] = j('const a = 1;\n', FETCH, '("', HTTPS, 'shop.ex/p");\n'); } });
  const r = spawnSync(process.execPath, [SCANNER, '--root', root, '--now', FIXED_NOW], { encoding: 'utf8' });
  assert.equal(r.status, 1);
  assert.match(r.stdout, /FAIL C1-FETCH client\/src\/x\.ts:2/);
});

// ── C1 무크롤링 ─────────────────────────────────────────────
test('C1-FETCH: 외부 절대 URL fetch', async () => {
  expectFail(scan(await makeRoot({ source: (s) => { s['client/src/x.ts'] = j(FETCH, '("', HTTPS, 'shop.ex/p");\n'); } })), 'C1-FETCH');
});

test('C1-FETCH: 상수 경유 간접 호출', async () => {
  const src = j("const U = '", HTTPS, "shop.ex/p';\nexport const go = () => ", FETCH, '(U);\n');
  expectFail(scan(await makeRoot({ source: (s) => { s['server/src/x.ts'] = src; } })), 'C1-FETCH');
});

test('C1-FETCH: scripts/ 도 대상, WebSocket 외부', async () => {
  expectFail(scan(await makeRoot({ source: (s) => { s['scripts/x.mjs'] = j("new WebSocket('wss://", 'feed.ex/s', "');\n"); } })), 'C1-FETCH');
});

test('C1-FETCH: localhost·상대경로·주석은 통과', async () => {
  const src = j(FETCH, "('http://localhost:3001/api');\n// ", FETCH, '("', HTTPS, 'shop.ex/p")\n', FETCH, "('/api/x');\n");
  expectClean(scan(await makeRoot({ source: (s) => { s['client/src/x.ts'] = src; } })));
});

test('C1-FETCH: URL argument on a later line', async () => {
  const src = j('await ', FETCH, '(\n  `', HTTPS, 'shop.ex/p/${id}`,\n);\n');
  expectFail(scan(await makeRoot({ source: (s) => { s['server/src/x.ts'] = src; } })), 'C1-FETCH');
});

test('C1-FETCH: external constant on a later line', async () => {
  const src = j("const B = '", HTTPS, "shop.ex';\nawait ", FETCH, '(\n  `${B}/p`,\n);\n');
  expectFail(scan(await makeRoot({ source: (s) => { s['server/src/x.ts'] = src; } })), 'C1-FETCH');
});

test('C1-FETCH: constant built from an external constant', async () => {
  for (const derived of ['`${B}/p`', "B + '/p'", "new URL('/p', B)"]) {
    const src = j("const B = '", HTTPS, "shop.ex';\nconst U = ", derived, ';\nawait ', FETCH, '(U);\n');
    expectFail(scan(await makeRoot({ source: (s) => { s['server/src/x.ts'] = src; } })), 'C1-FETCH');
  }
});

test('C1-FETCH: multi-line call with a local URL and an external link in the body passes', async () => {
  const src = j('await ', FETCH, "(\n  '/api/x',\n  { body: '", HTTPS, "shop.ex/p' },\n);\n");
  expectClean(scan(await makeRoot({ source: (s) => { s['client/src/x.ts'] = src; } })));
});

test('C1-LIB: 코드 import', async () => {
  expectFail(scan(await makeRoot({ source: (s) => { s['server/src/x.ts'] = j("import * as c from '", 'chee', "rio';\n"); } })), 'C1-LIB');
});

test('C1-LIB: package.json deps', async () => {
  const pkg = { name: 's', dependencies: { [j('puppe', 'teer')]: '^1' } };
  expectFail(scan(await makeRoot({ source: (s) => { s['server/package.json'] = JSON.stringify(pkg); } })), 'C1-LIB');
});

test('C1-LIB: jsdom 은 devDependencies 만', async () => {
  const pkg = { name: 'c', dependencies: { jsdom: '^29' } };
  expectFail(scan(await makeRoot({ source: (s) => { s['client/package.json'] = JSON.stringify(pkg); } })), 'C1-LIB');
});

// R6 B4(Kenny: Resend): C1-FETCH 허용목록 api.resend.com 은 server/src/save/mail.ts 한 파일만.
const RESEND_HOST = j('api.re', 'send.com');
const MAIL_FILE = 'server/src/save/mail.ts';
const resendSrc = (url) => j("export const RESEND_ENDPOINT = '", url, "';\nawait ", FETCH, "(RESEND_ENDPOINT, { method: 'POST' });\n");
const resendInline = (url) => j('await ', FETCH, "('", url, "', { method: 'POST' });\n");

test('C1-FETCH 허용: mail.ts 에서 https://api.resend.com 상수·인라인 호출 → 통과', async () => {
  const res = scan(await makeRoot({
    source: (s) => {
      s[MAIL_FILE] = j(resendSrc(j(HTTPS, RESEND_HOST, '/emails')), resendInline(j(HTTPS, RESEND_HOST, '/emails')));
    },
  }));
  expectClean(res);
  assert.ok(!rulesOf(res).includes('C1-FETCH'));
});

test('C1-FETCH 허용 밖: 다른 파일(테스트·클라·save 형제 파일 포함)에서 api.resend.com 호출 → FAIL', async () => {
  for (const rel of ['server/src/save/mail2.ts', 'server/src/app.ts', 'client/src/x.ts', 'scripts/x.mjs', 'e2e/support/x.ts', 'server/src/save/__tests__/mail.ts']) {
    expectFail(scan(await makeRoot({ source: (s) => { s[rel] = resendSrc(j(HTTPS, RESEND_HOST, '/emails')); } })), 'C1-FETCH');
  }
});

test('C1-FETCH 허용 밖: mail.ts 라도 다른 외부 호스트·http·하위/위장 도메인·포트·userinfo → FAIL', async () => {
  for (const url of [
    j(HTTPS, 'api.sendgrid.com/v3/mail/send'),
    j('htt', 'p://', RESEND_HOST, '/emails'),
    j(HTTPS, 'x.', RESEND_HOST, '/emails'),
    j(HTTPS, RESEND_HOST, '.evil.example/emails'),
    j(HTTPS, RESEND_HOST, ':8443/emails'),
    j(HTTPS, RESEND_HOST, '@evil.example/emails'),
  ]) {
    expectFail(scan(await makeRoot({ source: (s) => { s[MAIL_FILE] = resendSrc(url); } })), 'C1-FETCH');
    expectFail(scan(await makeRoot({ source: (s) => { s[MAIL_FILE] = resendInline(url); } })), 'C1-FETCH');
  }
});

// R6 오케스트레이터 결정: @playwright/test 좁은 예외(루트 devDependencies · e2e/** · 루트 playwright.config.ts 만).
const PW_TEST = j('@play', 'wright/test');
const pwImport = (name = PW_TEST) => j("import { test } from '", name, "';\n");
const rootPkg = (sec, name = PW_TEST) => JSON.stringify({ name: 'fx', private: true, [sec]: { [name]: '^1.64.0' } });

test('C1-LIB 예외: @playwright/test 루트 devDependencies + e2e/** · playwright.config.ts import → 통과', async () => {
  const res = scan(await makeRoot({
    source: (s) => {
      s['package.json'] = rootPkg('devDependencies');
      s['playwright.config.ts'] = j("import { defineConfig } from '", PW_TEST, "';\nexport default defineConfig({});\n");
      s['e2e/smoke.spec.ts'] = pwImport();
      s['e2e/support/fixtures.ts'] = pwImport();
    },
  }));
  expectClean(res);
  assert.ok(!rulesOf(res).includes('C1-LIB'));
});

test('C1-LIB 예외 밖: @playwright/test 를 server/src·client/src·scripts·루트 다른 파일에서 import → FAIL', async () => {
  for (const rel of ['server/src/x.ts', 'client/src/x.ts', 'scripts/x.mjs', 'vite.e2e.ts', 'server/src/__tests__/x.test.ts']) {
    expectFail(scan(await makeRoot({ source: (s) => { s[rel] = pwImport(); } })), 'C1-LIB');
  }
});

test('C1-LIB 예외 밖: @playwright/test 가 dependencies·워크스페이스 package.json 에 → FAIL', async () => {
  for (const mut of [
    (s) => { s['package.json'] = rootPkg('dependencies'); },
    (s) => { s['package.json'] = rootPkg('optionalDependencies'); },
    (s) => { s['server/package.json'] = rootPkg('devDependencies'); },
    (s) => { s['client/package.json'] = rootPkg('devDependencies'); },
  ]) {
    expectFail(scan(await makeRoot({ source: mut })), 'C1-LIB');
  }
});

test('C1-LIB 예외 밖: 다른 playwright·puppeteer 패키지는 e2e·루트 devDependencies 여도 FAIL', async () => {
  for (const name of [j('play', 'wright'), j('play', 'wright-core'), j('@play', 'wright/test/reporter'), j('@play', 'wright/browser-chromium'), j('puppe', 'teer')]) {
    expectFail(scan(await makeRoot({ source: (s) => { s['e2e/smoke.spec.ts'] = pwImport(name); } })), 'C1-LIB');
    expectFail(scan(await makeRoot({ source: (s) => { s['package.json'] = rootPkg('devDependencies', name); } })), 'C1-LIB');
  }
});

test('C1-SDK: 지도 SDK 호스트가 허용 파일 밖', async () => {
  const src = j("const s = document.createElement('script'); s.src = '", HTTPS, MAP_HOST, "/maps.js';\n");
  expectFail(scan(await makeRoot({ source: (s) => { s['client/src/home/x.ts'] = src; } })), 'C1-SDK');
});

// R5 C1-SDK 분리: 하위 도메인 없는 웹 호스트 map.naver.com 은 engine/links.ts(+테스트)만, SDK 호스트는 거기서도 금지.
const WEB_MAP_HOST = j('map.', 'naver.com');
const webLink = j("export const U = '", HTTPS, WEB_MAP_HOST, "/p/search/';\n");
test('C1-SDK: 웹 딥링크 호스트가 클라 파일(지도 폴더 포함)·다른 서버 파일에 → 실패', async () => {
  for (const f of ['client/src/vet/VetCard.tsx', 'client/src/map/x.ts', 'server/src/prerender/pages/common.ts', 'server/src/engine/other.ts']) {
    expectFail(scan(await makeRoot({ source: (s) => { s[f] = webLink; } })), 'C1-SDK');
  }
});
test('C1-SDK: 웹 딥링크 호스트가 engine/links.ts·engine.links.test.ts 에 → 통과', async () => {
  for (const f of ['server/src/engine/links.ts', 'server/src/__tests__/engine.links.test.ts']) {
    const res = scan(await makeRoot({ source: (s) => { s[f] = webLink; } }));
    assert.ok(!rulesOf(res, 'FAIL').includes('C1-SDK'), `${f}: ${JSON.stringify(res.json?.findings)}`);
  }
});
test('C1-SDK: SDK 호스트(oapi·openapi.map·pstatic·하위 도메인 위장)는 engine/links.ts·그 테스트에서도 실패', async () => {
  const sdkHosts = [MAP_HOST, j('openapi.map.', 'naver.com'), j('ssl.pstatic', '.net'), j('x', WEB_MAP_HOST)];
  for (const f of ['server/src/engine/links.ts', 'server/src/__tests__/engine.links.test.ts']) {
    for (const h of sdkHosts) {
      expectFail(scan(await makeRoot({ source: (s) => { s[f] = j("export const U = '", HTTPS, h, "/a';\n"); } })), 'C1-SDK');
    }
  }
});
test('C1-SDK: SDK 호스트는 client/src/map·spa.ts 에서 통과', async () => {
  // spa.ts 는 D21 구조(VET_CSP 안의 SDK 호스트) — 기본 픽스처 spaTs() 가 그 자체로 통과해야 한다.
  const files = { 'client/src/map/x.ts': j("export const U = '", HTTPS, MAP_HOST, "/maps.js';\n"), 'server/src/middleware/spa.ts': spaTs() };
  for (const [f, text] of Object.entries(files)) {
    const res = scan(await makeRoot({ source: (s) => { s[f] = text; } }));
    assert.ok(!rulesOf(res, 'FAIL').includes('C1-SDK'), `${f}: ${JSON.stringify(res.json?.findings)}`);
  }
});

// QA-M D3(심층 방어): spa.ts 기본 CSP 에 지도 호스트·전 경로 VET_CSP → 실패.
test('C1-SDK(CSP): SPA_CSP·공통 꼬리에 naver/pstatic, VET_CSP 전 경로 적용, VET_CSP 밖 지도 호스트, SPA_CSP 없음 → 실패', async () => {
  const bad = [
    spaTs({ spaExtra: j(' ', HTTPS, MAP_HOST) }),
    spaTs({ spaExtra: j(' ', HTTPS, PST_HOST) }),
    spaTs({ tailExtra: j(`\n  "connect-src 'self' `, HTTPS, MAP_HOST, '",') }),
    spaTs({ pick: 'VET_CSP' }),
    spaTs({ pick: "p.startsWith('/') ? VET_CSP : SPA_CSP" }),
    j(spaTs(), "export const ALL = (res) => res.setHeader('Content-Security-Policy', VET_CSP);\n"),
    j(spaTs(), "export const X = \"img-src ", HTTPS, PST_HOST, "\";\n"),
    spaTs().replace(/SPA_CSP/g, 'DEFAULT_CSP'),
  ];
  for (const text of bad) expectFail(scan(await makeRoot({ source: (s) => { s['server/src/middleware/spa.ts'] = text; } })), 'C1-SDK');
});

test('C1-SDK: 쇼핑 오픈API 호스트 전면 금지(허용 파일 안이어도)', async () => {
  const src = j("export const U = '", HTTPS, OPENAPI_HOST, "/v1/search';\n");
  expectFail(scan(await makeRoot({ source: (s) => { s['client/src/map/x.ts'] = src; } })), 'C1-SDK');
});

// 2026-10-27(Kenny: 검색 키워드 실효성 검증): 쇼핑 오픈API·쿠팡 게이트웨이 호스트는 개발 전용 도구 한 파일에서만.
const DEV_SEARCH_FILE = 'scripts/dev/check-search-keywords.mjs';
const COUPANG_GW_HOST = j('api-gate', 'way.coupang.com');
const devSearchSrc = (naverUrl, coupangUrl) =>
  j(
    "export const NAVER = '", naverUrl, "';\n",
    "export const CP = '", coupangUrl, "';\n",
    'await ', FETCH, '(NAVER);\n',
    'await ', FETCH, '(CP);\n',
    'await ', FETCH, "('", naverUrl, "?query=x');\n",
  );
const devOk = () => devSearchSrc(j(HTTPS, OPENAPI_HOST, '/v1/search/shop.json'), j(HTTPS, COUPANG_GW_HOST, '/v2/x'));

test('C1-FETCH·C1-SDK 허용: scripts/dev/check-search-keywords.mjs 의 https 쇼핑 오픈API·쿠팡 게이트웨이 호출 → 통과', async () => {
  const res = scan(await makeRoot({ source: (s) => { s[DEV_SEARCH_FILE] = devOk(); } }));
  expectClean(res);
  assert.ok(!rulesOf(res).includes('C1-FETCH') && !rulesOf(res).includes('C1-SDK'), JSON.stringify(res.json?.findings));
});

test('허용 밖: 같은 코드가 다른 파일(형제·scripts·server·client·테스트)에 있으면 C1-SDK·C1-FETCH FAIL 유지', async () => {
  for (const rel of ['scripts/dev/other.mjs', 'scripts/check-search-keywords.mjs', 'scripts/__tests__/check-search-keywords.mjs', 'server/src/x.ts', 'client/src/x.ts', 'e2e/x.ts']) {
    const res = scan(await makeRoot({ source: (s) => { s[rel] = devOk(); } }));
    expectFail(res, 'C1-SDK');
    expectFail(res, 'C1-FETCH');
  }
  // 쿠팡 게이트웨이만 있어도 다른 파일이면 C1-FETCH.
  const cp = j("export const CP = '", HTTPS, COUPANG_GW_HOST, "/v2/x';\nawait ", FETCH, '(CP);\n');
  expectFail(scan(await makeRoot({ source: (s) => { s['scripts/x.mjs'] = cp; } })), 'C1-FETCH');
});

test('허용 파일이라도 http·하위/위장 도메인·포트·userinfo·대문자·다른 외부 호스트 → FAIL', async () => {
  const badNaver = [
    j('htt', 'p://', OPENAPI_HOST, '/v1'),
    j(HTTPS, 'x.', OPENAPI_HOST, '/v1'),
    j(HTTPS, OPENAPI_HOST, '.evil.example/v1'),
    j(HTTPS, OPENAPI_HOST, ':8443/v1'),
    j(HTTPS, 'u@', OPENAPI_HOST, '/v1'),
    j(HTTPS, OPENAPI_HOST.toUpperCase(), '/v1'),
  ];
  for (const url of badNaver) {
    const res = scan(await makeRoot({ source: (s) => { s[DEV_SEARCH_FILE] = devSearchSrc(url, j(HTTPS, COUPANG_GW_HOST, '/v2/x')); } }));
    assert.equal(res.code, 1, `${url}: ${JSON.stringify(res.json?.findings)}`);
  }
  for (const url of [j(HTTPS, 'shop.example/p'), j(HTTPS, 'x.', COUPANG_GW_HOST, '/v2'), j('htt', 'p://', COUPANG_GW_HOST, '/v2')]) {
    expectFail(scan(await makeRoot({ source: (s) => { s[DEV_SEARCH_FILE] = devSearchSrc(j(HTTPS, OPENAPI_HOST, '/v1'), url); } })), 'C1-FETCH');
  }
});

// 247(계획 243 K-1, Kenny 승인 ORDERS §22-3): github.com 은 gitleaks 설치 도구 한 파일에서만(핀 sha256 검증 내려받기).
const GL_INSTALL_FILE = 'scripts/dev/install-gitleaks.mjs';
const GH_HOST = j('git', 'hub.com');
const glSrc = (url) => j('const res = await ', FETCH, '(`', url, '/v${pin.version}/${asset}`);\n');
const glOk = () => glSrc(j(HTTPS, GH_HOST, '/gitleaks/gitleaks/releases/download'));

test('C1-FETCH 허용: scripts/dev/install-gitleaks.mjs 의 https://github.com 릴리스 내려받기 → 통과', async () => {
  const res = scan(await makeRoot({ source: (s) => { s[GL_INSTALL_FILE] = glOk(); } }));
  expectClean(res);
  assert.ok(!rulesOf(res).includes('C1-FETCH'), JSON.stringify(res.json?.findings));
});

test('C1-FETCH 허용 밖: github.com 호출이 다른 파일(형제·scripts·server·client·테스트)에 있으면 FAIL', async () => {
  for (const rel of ['scripts/dev/other.mjs', 'scripts/install-gitleaks.mjs', 'scripts/__tests__/install-gitleaks.mjs', 'server/src/x.ts', 'client/src/x.ts', 'e2e/x.ts']) {
    expectFail(scan(await makeRoot({ source: (s) => { s[rel] = glOk(); } })), 'C1-FETCH');
  }
});

test('C1-FETCH 허용 파일이라도 http·하위/위장 도메인·포트·userinfo·다른 외부 호스트 → FAIL', async () => {
  for (const url of [
    j('htt', 'p://', GH_HOST, '/gitleaks'),
    j(HTTPS, 'api.', GH_HOST, '/repos'),
    j(HTTPS, 'objects.', GH_HOST.replace('.com', 'usercontent.com'), '/x'),
    j(HTTPS, GH_HOST, '.evil.example/x'),
    j(HTTPS, GH_HOST, ':8443/x'),
    j(HTTPS, 'u@', GH_HOST, '/x'),
    j(HTTPS, 'shop.example/p'),
  ]) {
    expectFail(scan(await makeRoot({ source: (s) => { s[GL_INSTALL_FILE] = glSrc(url); } })), 'C1-FETCH');
  }
});

test('C1-SEEDURL: imageAsset 외부 URL', async () => {
  const res = scan(await makeRoot({ seed: (d) => { d['curated-products.json'][0].imageAsset = j(HTTPS, 'cdn.x/a.jpg'); } }));
  expectFail(res, 'C1-SEEDURL');
});

test('C1-SEEDURL: source[].url·sourceUrl 외 필드의 http URL', async () => {
  const res = scan(await makeRoot({ seed: (d) => { d['supply-items.json'][0].description = j('참고 ', HTTPS, 'shop.ex/p'); } }));
  expectFail(res, 'C1-SEEDURL');
});

// ── C2 거래·자금 ─────────────────────────────────────────────
test('C2-TRADE: 금지 모델', async () => {
  const schema = j('model VetClinic {\n  id String @id\n  lat Float?\n}\nmodel ', 'Pay', 'ment {\n  id String @id\n}\n');
  expectFail(scan(await makeRoot({ source: (s) => { s['server/prisma/schema.prisma'] = schema; } })), 'C2-TRADE');
});

test('C2-TRADE: 금지 라우트', async () => {
  const src = j("router.post('/ad", "option', handler);\n");
  expectFail(scan(await makeRoot({ source: (s) => { s['server/src/r.ts'] = src; } })), 'C2-TRADE');
});

test('C2-TRADE: 금지 식별자', async () => {
  const src = j('export const ', 'esc', 'rowId = 1;\n');
  expectFail(scan(await makeRoot({ source: (s) => { s['server/src/r.ts'] = src; } })), 'C2-TRADE');
});

test('C2-TRADE: 문자열·주석 속 단어는 통과', async () => {
  const src = j("// ", 'esc', "row 없음\nexport const KEYS = ['", 'settle', "ment'];\n");
  expectClean(scan(await makeRoot({ source: (s) => { s['server/src/r.ts'] = src; } })));
});

test('C2-PRICE: 스키마 가격 컬럼', async () => {
  const schema = j('model VetClinic {\n  id String @id\n  lat Float?\n}\nmodel CuratedProduct {\n  id String @id\n  ', 'pri', 'ce Int\n}\n');
  expectFail(scan(await makeRoot({ source: (s) => { s['server/prisma/schema.prisma'] = schema; } })), 'C2-PRICE');
});

// ── C3 노출 ─────────────────────────────────────────────────
test('C3-QUERY: 노출 모듈 import 없이 콘텐츠 모델 조회', async () => {
  const src = 'export const all = (prisma) => prisma.curatedProduct.findMany();\n';
  expectFail(scan(await makeRoot({ source: (s) => { s['server/src/products/repo.ts'] = src; } })), 'C3-QUERY');
});

test('C3-QUERY: 노출 모듈 import 하면 통과, seed/·테스트는 면제', async () => {
  const src = "import { isProductExposable } from '../engine/index.js';\nexport const all = (prisma) => prisma.curatedProduct.findMany();\n";
  const res = scan(await makeRoot({
    source: (s) => {
      s['server/src/products/repo.ts'] = src;
      s['server/src/seed/load.ts'] = 'export const r = (p) => p.curatedProduct.findMany();\n';
    },
  }));
  expectClean(res);
});

test('C3-GUARDTEST: 가드 테스트 부재', async () => {
  expectFail(scan(await makeRoot({ source: (s) => { delete s['server/src/__tests__/guards.test.ts']; } })), 'C3-GUARDTEST');
});

test('C3-OUT-ID: DRAFT 상품 id 가 HTML 에', async () => {
  const res = scan(await makeRoot({
    output: (o) => { o['index.html'] = o['index.html'].replace('</main>', '<p data-ws-id="curatedProducts#cp-002">x</p></main>'); },
  }));
  expectFail(res, 'C3-OUT-ID');
});

test('C3-OUT-ID: 비노출 아이템 requirement 가 ws-data 에', async () => {
  const res = scan(await makeRoot({
    output: (o) => {
      o['hamster/golden/index.html'] = o['hamster/golden/index.html'].replace(
        '"requirements":[',
        '"requirements":[{"animalTypeId":"hamster-golden","supplyItemId":"wheel","item":{"id":"wheel","alternativeIds":[]}},',
      );
    },
  }));
  expectFail(res, 'C3-OUT-ID');
});

// D4(Q1): 타입·아이템 id 가 각각은 노출이어도 (타입, 아이템) 쌍이 노출이 아니면 실패.
test('C3-OUT-ID: ws-data requirement 쌍 비노출(각 id 는 노출)', async () => {
  const res = scan(await makeRoot({
    seed: (d) => {
      Object.assign(d['supply-items.json'][1], meta());                // wheel item VERIFIED
      Object.assign(d['supply-requirements.json'][1], { reviewStatus: 'DRAFT' }); // golden×wheel 비노출
      d['care-profiles.json'].push({ id: 'cp-gerbil', name: '저빌 기본', taxonIds: [], facts: {}, careNotes: ['무리'], ...meta({ contentKind: 'CARE' }) });
      d['animal-types.json'].push({
        id: 'gerbil', slug: 'gerbil', group: 'SMALL_MAMMAL', displayName: '저빌', status: 'ACTIVE', aliases: [], taxonId: 'tx-fixture',
        careProfileId: 'cp-gerbil', careOverrides: {}, ...meta({ contentKind: 'CARE' }),
      });
      d['supply-requirements.json'].push({
        id: 'req-gerbil-wheel', careProfileId: 'cp-gerbil', supplyItemId: 'wheel', priority: 'REQUIRED', orderHint: 'BEFORE_ARRIVAL',
        why: '많이 달려요', caution: null, avoid: null, searchKeyword: '저빌 쳇바퀴', minSpec: { rules: [] }, recommendedSpec: { rules: [] }, ...meta(),
      });
    },
    output: (o) => {
      o['hamster/golden/index.html'] = o['hamster/golden/index.html'].replace(
        '"requirements":[',
        '"requirements":[{"animalTypeId":"hamster-golden","supplyItemId":"wheel","item":{"id":"wheel","alternativeIds":[]}},',
      );
    },
  }));
  expectFail(res, 'C3-OUT-ID');
  assert.equal(res.json.exposed.animalTypes, 2);
  assert.equal(res.json.exposed.supplyItems, 2);
  assert.ok(res.json.findings.some((f) => f.rule === 'C3-OUT-ID' && /requirement hamster-golden\|wheel/.test(f.message)));
  assert.ok(!res.json.findings.some((f) => f.rule === 'C3-OUT-ID' && /requirement\.item/.test(f.message)));
});

// Kenny 2026-10-24 K-4 되돌림: Taxon(LEGAL) 미검수·AI_DRAFT 위장·taxonId null 이어도 타입은 노출 — Taxon 만 비노출 집합.
const TAXON_HIDDEN = [
  ['Taxon DRAFT', (d) => Object.assign(d['taxa.json'][0], { reviewStatus: 'DRAFT', reviewerType: 'AI_DRAFT', verifiedBy: null, verifiedAt: null })],
  ['Taxon VERIFIED + AI_DRAFT 위장', (d) => Object.assign(d['taxa.json'][0], { reviewerType: 'AI_DRAFT' })],
  ['taxonId null', (d) => Object.assign(d['animal-types.json'][0], { taxonId: null })],
];
const withCatalogTaxon = ({ typeTaxon, profileTaxa }) => (o) => {
  const c = JSON.parse(o['data/catalog.v1.abcd1234.json']);
  if (typeTaxon !== undefined) c.animalTypes[0].taxonId = typeTaxon;
  if (profileTaxa !== undefined) c.careProfiles[0].taxonIds = profileTaxa;
  o['data/catalog.v1.abcd1234.json'] = JSON.stringify(c);
};
for (const [name, inject] of TAXON_HIDDEN) {
  test(`K-4 되돌림: ${name} → 타입 노출 그대로, Taxon 비노출${name === 'taxonId null' ? ', C3-TAXON 만 FAIL(L-1)' : ', 골든 페이지 통과'}`, async () => {
    const res = scan(await makeRoot({ seed: inject }));
    if (name === 'taxonId null') {
      // 보안 71 L-1: 노출 타입은 taxonId 필수(validate R01 의 독립 재확인). 노출 집합 계산 자체는 Taxon 을 보지 않는다.
      expectFail(res, 'C3-TAXON');
      assert.deepEqual([...new Set(rulesOf(res, 'FAIL'))], ['C3-TAXON']);
    } else expectClean(res);
    assert.equal(res.json.exposed.animalTypes, 1);
    assert.equal(res.json.exposed.taxa, 0);
  });
  test(`C3-OUT-ID: ${name} 인데 카탈로그가 Taxon 을 참조하면 FAIL(타입·프로필 각각)`, async () => {
    for (const ref of [{ typeTaxon: 'tx-fixture' }, { profileTaxa: ['tx-fixture'] }]) {
      const res = scan(await makeRoot({ seed: inject, output: withCatalogTaxon(ref) }));
      expectFail(res, 'C3-OUT-ID');
      assert.ok(res.json.findings.some((f) => f.rule === 'C3-OUT-ID' && /Taxon 참조/.test(f.message)), JSON.stringify(ref));
    }
  });
}
test('K-4 되돌림 clean: Taxon VERIFIED 면 카탈로그 Taxon 참조(타입·프로필) 통과, null 참조도 통과', async () => {
  for (const ref of [{ typeTaxon: 'tx-fixture', profileTaxa: ['tx-fixture'] }, { typeTaxon: null, profileTaxa: [] }]) {
    const res = scan(await makeRoot({ output: withCatalogTaxon(ref) }));
    expectClean(res);
    assert.equal(res.json.exposed.taxa, 1);
  }
});
test('C3-OUT-ID: 미존재 Taxon 참조는 FAIL', async () => {
  const res = scan(await makeRoot({ output: withCatalogTaxon({ typeTaxon: 'tx-ghost' }) }));
  expectFail(res, 'C3-OUT-ID');
});

test('C3-OUT-ID: 카탈로그에 비노출 id', async () => {
  const res = scan(await makeRoot({
    output: (o) => {
      const c = JSON.parse(o['data/catalog.v1.abcd1234.json']);
      c.supplyItems.push({ id: 'wheel' });
      o['data/catalog.v1.abcd1234.json'] = JSON.stringify(c);
    },
  }));
  expectFail(res, 'C3-OUT-ID');
});

// M4(감사 54 #5): 프로필 범위 호환 규칙 — 노출 타입의 프로필이면 노출, 비노출·미존재 프로필이면 카탈로그에 있으면 실패.
const scopedRule = (id, careProfileId) => ({
  id, a: 'cage', b: 'cage', careProfileId,
  rules: [{ expr: 'a.floorWcm <= b.floorWcm', onFail: 'CHECK', message: '바닥을 넓게 써요' }],
  ...meta(),
});
const withCatalogRule = (id) => (o) => {
  const c = JSON.parse(o['data/catalog.v1.abcd1234.json']);
  c.compatibilityRules.push({ id });
  o['data/catalog.v1.abcd1234.json'] = JSON.stringify(c);
};

test('M4 clean: 노출 프로필 범위 호환 규칙은 카탈로그에 있어도 통과', async () => {
  const res = scan(await makeRoot({
    seed: (d) => { d['compatibility-rules.json'].push(scopedRule('cr-scoped-ok', 'cp-syrian')); },
    output: withCatalogRule('cr-scoped-ok'),
  }));
  expectClean(res);
});

test('C3-OUT-ID: 비노출(DRAFT) 프로필 범위 호환 규칙이 카탈로그에', async () => {
  const res = scan(await makeRoot({
    seed: (d) => {
      d['care-profiles.json'].push({ id: 'cp-dwarf', name: '드워프 기본', taxonIds: [], facts: {}, careNotes: [], ...meta({ contentKind: 'CARE', reviewStatus: 'DRAFT', reviewerType: 'AI_DRAFT', verifiedBy: null, verifiedAt: null }) });
      d['compatibility-rules.json'].push(scopedRule('cr-scoped-draft', 'cp-dwarf'));
    },
    output: withCatalogRule('cr-scoped-draft'),
  }));
  expectFail(res, 'C3-OUT-ID');
  assert.ok(res.json.findings.some((f) => f.rule === 'C3-OUT-ID' && /compatibilityRules#cr-scoped-draft/.test(f.message)));
});

test('C3-OUT-ID: 미존재 프로필 범위 호환 규칙이 카탈로그에', async () => {
  const res = scan(await makeRoot({
    seed: (d) => { d['compatibility-rules.json'].push(scopedRule('cr-scoped-ghost', 'cp-ghost')); },
    output: withCatalogRule('cr-scoped-ghost'),
  }));
  expectFail(res, 'C3-OUT-ID');
  assert.ok(res.json.findings.some((f) => f.rule === 'C3-OUT-ID' && /compatibilityRules#cr-scoped-ghost/.test(f.message)));
});

test('C3-OUT-ID: 알 수 없는 시드 키 접두사도 실패(fail-closed)', async () => {
  const res = scan(await makeRoot({
    output: (o) => { o['index.html'] = o['index.html'].replace('</main>', '<p data-ws-id="widgets#w1">x</p></main>'); },
  }));
  expectFail(res, 'C3-OUT-ID');
});

test('C3-OUT-ID: override 가 최소 규격을 조이면 상품 비노출', async () => {
  const res = scan(await makeRoot({
    seed: (d) => {
      d['animal-types.json'][0].careOverrides = {
        requirements: { cage: { minSpec: { rules: [{ key: 'floorWcm', op: 'gte', value: 100, reason: 'r' }] } } },
      };
    },
    output: noop,
  }));
  expectFail(res, 'C3-OUT-ID');
});

test('C3-OUT-ID: AI_DRAFT 를 VERIFIED 로 표시한 타입은 비노출', async () => {
  const res = scan(await makeRoot({ seed: (d) => { d['animal-types.json'][0].reviewerType = 'AI_DRAFT'; }, output: noop }));
  expectFail(res, 'C3-OUT-ID');
  expectFail(res, 'C3-OUT-ROUTE');
});

// M-1(R4 A1): --now = 노출 기준일. meta().verifiedAt 2026-09-30 + 180 = 2027-03-29(노출), + 181 = 2027-03-30(강등).
test('C3-OUT-ID: --now 기준 180일 이내 노출, 181일째 산출물에 남은 타입·상품은 FAIL', async () => {
  const root = await makeRoot({ output: noop });
  const fresh = scan(root, '--now', '2027-03-29');
  expectClean(fresh);
  assert.equal(fresh.json.asOf, '2027-03-29');
  assert.equal(fresh.json.exposed.animalTypes, 1);
  const stale = scan(root, '--now', '2027-03-30');
  expectFail(stale, 'C3-OUT-ID');
  expectFail(stale, 'C3-OUT-ROUTE');
  assert.equal(stale.json.exposed.animalTypes, 0);
  assert.equal(stale.json.exposed.curatedProducts, 0);
});

test('C3-OUT-ID: 체인의 CareProfile 하나만 오래돼도 비노출(fail-closed)', async () => {
  const res = scan(await makeRoot({ seed: (d) => { d['care-profiles.json'][0].verifiedAt = '2026-03-31'; }, output: noop }));
  expectFail(res, 'C3-OUT-ID');
  assert.equal(res.json.exposed.animalTypes, 0);
});

test('C3-OUT-ID: verifiedAt 누락·미래 날짜는 비노출', async () => {
  for (const v of [null, '2026-10-02', '2026-02-30']) {
    const res = scan(await makeRoot({ seed: (d) => { d['curated-products.json'][0].verifiedAt = v; }, output: noop }));
    expectFail(res, 'C3-OUT-ID');
  }
});

test('--now 형식 오류 → exit 2, 생략 시 로컬 오늘(YYYY-MM-DD)', async () => {
  const root = await makeRoot();
  for (const bad of ['2026-1-1', '2026-02-30', 'today']) assert.equal(scan(root, '--now', bad).code, 2, bad);
  const r = spawnSync(process.execPath, [SCANNER, '--root', root, '--json'], { encoding: 'utf8' });
  assert.match(JSON.parse(r.stdout).asOf, /^\d{4}-\d{2}-\d{2}$/);
});

test('--now 기본값 = 오늘(Asia/Seoul), 러너 TZ 무관(S-R4 L-A)', async () => {
  const { seoulToday } = await import('../lib/dates.mjs');
  assert.equal(seoulToday(new Date('2026-10-01T14:59:59Z')), '2026-10-01');
  assert.equal(seoulToday(new Date('2026-10-01T15:00:00Z')), '2026-10-02');
  const root = await makeRoot();
  for (const tz of ['UTC', 'America/Los_Angeles', 'Pacific/Kiritimati']) {
    const before = seoulToday();
    const r = spawnSync(process.execPath, [SCANNER, '--root', root, '--json'], { encoding: 'utf8', env: { ...process.env, TZ: tz } });
    const after = seoulToday();
    assert.ok([before, after].includes(JSON.parse(r.stdout).asOf), `${tz}: ${JSON.parse(r.stdout).asOf} ≠ ${before}`);
  }
});

test('STALE_DAYS(mjs) = 180, computeExposure 는 asOf 필수', async () => {
  const mod = await import('../lib/seed-exposure.mjs');
  assert.equal(mod.STALE_DAYS, 180);
  assert.throws(() => mod.computeExposure({}, undefined), RangeError);
  assert.throws(() => mod.computeExposure({}, '2026-1-1'), RangeError);
});

test('C3-OUT-ID: 알 수 없는 reviewerType(블록리스트 아님, rank ≥ OPERATOR 허용목록)', async () => {
  for (const bad of ['HUMAN', '', null]) {
    const res = scan(await makeRoot({ seed: (d) => { d['curated-products.json'][0].reviewerType = bad; }, output: noop }));
    expectFail(res, 'C3-OUT-ID');
  }
});

test('C3-OUT-ID: 같은 id 중복 행 중 하나라도 비노출이면 비노출', async () => {
  const res = scan(await makeRoot({
    seed: (d) => { d['curated-products.json'].push({ ...d['curated-products.json'][0], reviewStatus: 'DRAFT' }); },
    output: noop,
  }));
  expectFail(res, 'C3-OUT-ID');
});

test('C3-OUT-ROUTE: seedDigest 불일치', async () => {
  const res = scan(await makeRoot({ output: noop, manifest: (dg) => manifestFor(dg.replace(/^./, dg[0] === 'a' ? 'b' : 'a')) }));
  expectFail(res, 'C3-OUT-ROUTE');
});

test('C3-OUT-ROUTE: sitemap 에 manifest indexable 밖 URL', async () => {
  const res = scan(await makeRoot({
    output: (o) => { o['sitemap.xml'] = o['sitemap.xml'].replace('</urlset>', '<url><loc>http://localhost:3001/vet</loc></url></urlset>'); },
  }));
  expectFail(res, 'C3-OUT-ROUTE');
});

test('C3-OUT-ROUTE: DRAFT 타입 페이지', async () => {
  const res = scan(await makeRoot({
    output: noop,
    manifest: (dg) => {
      const m = manifestFor(dg);
      m.routes.push({ path: '/hamster/dwarf', file: 'index.html', kind: 'TYPE', typeId: 'hamster-dwarf', indexable: false });
      return m;
    },
  }));
  expectFail(res, 'C3-OUT-ROUTE');
});

// ── C4 금지어 ───────────────────────────────────────────────
test('C4-BANNED: 시드 제로폭 우회(stripped/spaced 정규화)', async () => {
  const res = scan(await makeRoot({ seed: (d) => { d['supply-requirements.json'][0].why = j('최', '​', '저가 상품'); } }));
  expectFail(res, 'C4-BANNED');
});

test('C4-BANNED: 시드 NFD 분해형', async () => {
  const res = scan(await makeRoot({ seed: (d) => { d['supply-items.json'][0].description = KO.safe.normalize('NFD'); } }));
  expectFail(res, 'C4-BANNED');
});

test('C4-BANNED: 시드 전문가 N명(한글 수사)', async () => {
  const res = scan(await makeRoot({ seed: (d) => { d['setup-bundles.json'][0].purpose = j(KO.expertN, ' 열 명이 골랐어요'); } }));
  expectFail(res, 'C4-BANNED');
});

test('C4-BANNED: 산출물 가시 텍스트 공백 우회', async () => {
  const spaced = KO.signup.split('').join(' ');
  const res = scan(await makeRoot({ output: (o) => { o['index.html'] = o['index.html'].replace('</main>', `<p>${spaced}</p></main>`); } }));
  expectFail(res, 'C4-BANNED');
});

test('C4-BANNED: 산출물 alt·meta content·JSON 문자열', async () => {
  for (const mut of [
    (o) => { o['index.html'] = o['index.html'].replace('</main>', `<img src="/assets/a.webp" alt="${KO.best} 케이지"></main>`); },
    (o) => { o['index.html'] = o['index.html'].replace('작은 반려동물 준비', KO.cheapest); },
    (o) => { o['index.html'] = o['index.html'].replace('"data":{', `"note":"${KO.okay}","data":{`); },
  ]) {
    expectFail(scan(await makeRoot({ output: mut })), 'C4-BANNED');
  }
});

test('C4-BANNED: 태그 경계에 걸친 금지어', async () => {
  const [a, b] = [KO.signup.slice(0, 2), KO.signup.slice(2)];
  const res = scan(await makeRoot({ output: (o) => { o['index.html'] = o['index.html'].replace('</main>', `<p><b>${a}</b>${b}</p></main>`); } }));
  expectFail(res, 'C4-BANNED');
});

test('C4-BANNED: 2자 금지어 공백 분리는 WARN 만(exit 0)', async () => {
  const res = scan(await makeRoot({ seed: (d) => { d['supply-items.json'][0].description = j('가', KO.purchase[0], ' ', KO.purchase[1], '장'); } }));
  expectClean(res);
  assert.ok(rulesOf(res, 'WARN').includes('C4-BANNED'));
});

// R6 B1(SEC-4 L-4): 어간은 산출물·승격된 시드 행에서 FAIL, DRAFT 시드에서 WARN.
const STEM_TEXT = j(KO.safeStem, '망을 둘러요');

test('C4-STEM: VERIFIED 시드 행의 어간 → FAIL(exit 1)', async () => {
  const res = scan(await makeRoot({ seed: (d) => { d['supply-items.json'][0].description = STEM_TEXT; } }));
  expectFail(res, 'C4-STEM');
});

test('C4-STEM: AI_DRAFT 를 VERIFIED 로 위장한 행·VERIFIED 병원·APPROVED 후기도 FAIL', async () => {
  for (const mut of [
    (d) => { Object.assign(d['supply-items.json'][1], { reviewStatus: 'VERIFIED', description: STEM_TEXT }); },
    (d) => { d['vet-clinics.json'][0].name = STEM_TEXT; },
    (d) => { Object.assign(d['testimonials.json'][0], { status: 'APPROVED', quote: STEM_TEXT }); },
  ]) {
    expectFail(scan(await makeRoot({ seed: mut })), 'C4-STEM');
  }
});

test('C4-STEM: DRAFT·SLOT 시드 행의 어간은 WARN 만(exit 0)', async () => {
  const res = scan(await makeRoot({
    seed: (d) => {
      d['supply-items.json'][1].description = STEM_TEXT; // DRAFT
      d['testimonials.json'][0].quote = STEM_TEXT; // SLOT
    },
  }));
  expectClean(res);
  assert.ok(rulesOf(res, 'WARN').includes('C4-STEM'));
});

test('C4-STEM: 산출물 가시 텍스트·JSON 의 어간 → FAIL(exit 1)', async () => {
  for (const mut of [
    (o) => { o['index.html'] = o['index.html'].replace('</main>', `<p>${STEM_TEXT}</p></main>`); },
    (o) => { o['index.html'] = o['index.html'].replace('"data":{', `"note":"${STEM_TEXT}","data":{`); },
  ]) {
    expectFail(scan(await makeRoot({ output: mut })), 'C4-STEM');
  }
});

test('C4-BANNED: 제외 필드(id·url·source.title·verifiedBy·photos.query)는 검사 안 함', async () => {
  const res = scan(await makeRoot({
    seed: (d) => {
      d['supply-items.json'][0].source[0].title = KO.best;
      d['supply-items.json'][0].verifiedBy = KO.best;
      d['photos.json'][0].query = KO.best;
      d['photos.json'][0].scene = KO.best;
    },
  }));
  expectClean(res);
});

test('C4-CODE: client tsx 코드 리터럴 금지어는 FAIL(R4, exit 1)', async () => {
  const src = j('export const Login = () => <button>', KO.signup, "</button>;\nexport const t = '", KO.purchase, "';\n");
  const res = scan(await makeRoot({ source: (s) => { s['client/src/auth/LoginView.tsx'] = src; } }));
  expectFail(res, 'C4-CODE');
  assert.ok(rulesOf(res, 'FAIL').filter((r) => r === 'C4-CODE').length >= 2);
});

test('C4-CODE: server ts 문자열 리터럴 금지어는 FAIL(R4, exit 1)', async () => {
  const src = j("export const msg = '", KO.best, "';\n");
  expectFail(scan(await makeRoot({ source: (s) => { s['server/src/msg.ts'] = src; } })), 'C4-CODE');
});

test('C4-CODE: *.test.* · seed/lint.ts · banned-words.json 안의 금지어는 제외', async () => {
  const src = j("export const msg = '", KO.best, "';\n");
  const res = scan(await makeRoot({
    source: (s) => {
      s['client/src/a.test.tsx'] = src;
      s['server/src/__tests__/b.test.ts'] = src;
      s['server/src/seed/lint.ts'] = src;
    },
  }));
  expectClean(res);
  assert.ok(!rulesOf(res).includes('C4-CODE'));
});

// ── C5 위치 ─────────────────────────────────────────────────
test('C5-GEO: 좌표 + localStorage 근접', async () => {
  const src = j('navigator.geolocation.getCurrentPosition((pos) => {\n  const c = pos.coords;\n  local', 'Storage.setItem(\'pos\', JSON.stringify(c));\n});\n');
  expectFail(scan(await makeRoot({ source: (s) => { s['client/src/g.ts'] = src; } })), 'C5-GEO');
});

test('C5-GEO: 좌표 + 네트워크 전송 근접', async () => {
  const src = j('const body = { lat: p.lat, lng: p.lng };\n', FETCH, "('/api/where', { method: 'POST', body: JSON.stringify(body) });\n");
  expectFail(scan(await makeRoot({ source: (s) => { s['client/src/g.ts'] = src; } })), 'C5-GEO');
});

test('C5-GEO: VetClinic 외 스키마 좌표 컬럼', async () => {
  const schema = 'model VetClinic {\n  id String @id\n  lat Float?\n}\nmodel User {\n  id String @id\n  lat Float\n}\n';
  expectFail(scan(await makeRoot({ source: (s) => { s['server/prisma/schema.prisma'] = schema; } })), 'C5-GEO');
});

test('C5-GEO: vet-clinics.json 외 시드 좌표 키', async () => {
  expectFail(scan(await makeRoot({ seed: (d) => { d['animal-types.json'][0].lat = 37.5; } })), 'C5-GEO');
});

// R5 B3-4(D14): 위치 API 자체가 금지 — 이전의 "메모리 사용은 통과" 는 뒤집혔다. 좌표의 메모리 사용(병원 주소 좌표로 지도 중심)은 통과.
test('C5-GEO: 클라 좌표 메모리 사용(전송·영속 없음)은 통과, 위치 API 로 얻으면 실패', async () => {
  const mem = 'export const center = (vet) => {\n  setCenter(vet.lat, vet.lng);\n};\n';
  expectClean(scan(await makeRoot({ source: (s) => { s['client/src/g.ts'] = mem; } })));
  const src = 'navigator.geolocation.getCurrentPosition((pos) => {\n  setCenter(pos.coords.latitude, pos.coords.longitude);\n});\n';
  expectFail(scan(await makeRoot({ source: (s) => { s['client/src/g.ts'] = src; } })), 'C5-GEO');
});

// ── C6 이미지 ───────────────────────────────────────────────
const CC_BY_URL = j(HTTPS, 'creativecommons.org/licenses/by/4.0/');
const ccByPhoto = (over = {}) => ({
  id: 'ph-02', scene: 'x', slot: 'intro-2', query: 'q', source: 'WIKIMEDIA', license: 'CC_BY', author: 'Jane',
  sourceUrl: j(HTTPS, 'commons.wikimedia.org/wiki/File:p.jpg'), licenseUrl: CC_BY_URL, downloadedAt: '2026-09-30', modified: false, status: 'READY', ...over,
});
/** S1 M-3 — /credits 항목(저작자·증서 링크). */
const CREDIT_ITEM = j('<ul class="ws-credits"><li class="ws-credit" data-ws-id="photos#ph-02"><p>x</p><p>저작자: Jane</p><p>라이선스: <a href="', CC_BY_URL, '" target="_blank" rel="noopener noreferrer nofollow">CC BY 4.0</a></p></li></ul>');
const creditsPage = (o) => o['index.html'].replace('</main>', `${CREDIT_ITEM}</main>`);

test('C6-IMG: CC_BY 사진 author 없음', async () => {
  expectFail(scan(await makeRoot({ seed: (d) => { d['photos.json'].push(ccByPhoto({ author: null })); } })), 'C6-IMG');
});

test('C6-IMG·C1-SEEDURL: CC_BY licenseUrl 없음·종류 불일치 → C6, 허용목록 밖 licenseUrl → C1-SEEDURL', async () => {
  expectFail(scan(await makeRoot({ seed: (d) => { d['photos.json'].push(ccByPhoto({ licenseUrl: null })); } })), 'C6-IMG');
  expectFail(scan(await makeRoot({ seed: (d) => { d['photos.json'].push(ccByPhoto({ licenseUrl: j(HTTPS, 'creativecommons.org/licenses/by-sa/4.0/') })); } })), 'C6-IMG');
  expectFail(scan(await makeRoot({ seed: (d) => { d['photos.json'].push(ccByPhoto({ licenseUrl: j(HTTPS, 'evil.example/licenses/by/4.0/') })); } })), 'C1-SEEDURL');
  expectClean(scan(await makeRoot({ seed: (d) => { d['photos.json'].push(ccByPhoto()); } })));
});

test('C6-IMG: 라이선스 허용 외 값·http sourceUrl', async () => {
  expectFail(scan(await makeRoot({ seed: (d) => { d['photos.json'].push(ccByPhoto({ license: 'UNKNOWN' })); } })), 'C6-IMG');
  expectFail(scan(await makeRoot({ seed: (d) => { d['photos.json'].push(ccByPhoto({ sourceUrl: 'http://commons.example.org/p.jpg' })); } })), 'C6-IMG');
});

// L3·M-1·L8(R5 B3-2): C6-IMG 는 isPhotoUsableRow 와 같은 엄격도.
test('C6-IMG: READY 외 상태·출처↔호스트 불일치·userinfo·포트·미정 출처(OWN) → 실패', async () => {
  const bad = [
    { status: 'ACTIVE' },
    { sourceUrl: j(HTTPS, 'www.instagram.com/p/abc/') },
    { sourceUrl: j(HTTPS, 'u@commons.wikimedia.org/wiki/File:p.jpg') },
    { sourceUrl: j(HTTPS, 'commons.wikimedia.org:443/wiki/File:p.jpg') },
    { sourceUrl: j(HTTPS, 'commons.wikimedia.org.evil.example/p.jpg') },
    { source: 'OWN', license: 'PERMISSION', licenseUrl: null },
    { source: 'Wikimedia Commons' },
    { downloadedAt: '2026-02-30' },
  ];
  for (const over of bad) {
    expectFail(scan(await makeRoot({ seed: (d) => { d['photos.json'].push(ccByPhoto(over)); } })), 'C6-IMG');
  }
});

test('C6-IMG: CC_BY_SA 히어로·합성 슬롯·modified → 실패, 카드 슬롯 원본 → C6 없음', async () => {
  const sa = { license: 'CC_BY_SA', licenseUrl: j(HTTPS, 'creativecommons.org/licenses/by-sa/4.0/') };
  for (const over of [{ slot: 'hero' }, { slot: 'composite-intro' }, { modified: true }]) {
    expectFail(scan(await makeRoot({ seed: (d) => { d['photos.json'].push(ccByPhoto({ ...sa, ...over })); } })), 'C6-IMG');
  }
  const ok = scan(await makeRoot({ seed: (d) => { d['photos.json'].push(ccByPhoto({ ...sa, slot: 'l4-cage' })); } }));
  assert.ok(!rulesOf(ok, 'FAIL').includes('C6-IMG'), JSON.stringify(ok.json?.findings));
});

test('C6-IMG: 상품 imageAsset 인데 imageLicense 허용 외', async () => {
  expectFail(scan(await makeRoot({ seed: (d) => { d['curated-products.json'][0].imageLicense = 'NONE'; } })), 'C6-IMG');
});

test('C6-IMG: 후기 reviewerImage 동의 없음', async () => {
  expectFail(scan(await makeRoot({ seed: (d) => { d['testimonials.json'][0].reviewerImage = '/assets/reviewers/a.webp'; } })), 'C6-IMG');
});

test('C6-IMG: CC_BY 사진 있는데 /credits 누락', async () => {
  expectFail(scan(await makeRoot({ seed: (d) => { d['photos.json'].push(ccByPhoto()); }, output: noop })), 'C6-IMG');
});

test('C6-IMG: CC_BY 사진 + /credits 페이지 + 모든 페이지 링크 → 통과', async () => {
  const res = scan(await makeRoot({
    seed: (d) => { d['photos.json'].push(ccByPhoto()); },
    output: (o) => {
      for (const k of Object.keys(o)) if (k.endsWith('.html')) o[k] = o[k].replace('</footer>', '<a href="/credits">사진 출처</a></footer>');
      o['credits/index.html'] = creditsPage(o);
    },
    manifest: (dg) => {
      const m = manifestFor(dg);
      m.routes.push({ path: '/credits', file: 'credits/index.html', kind: 'CREDITS', indexable: false });
      return m;
    },
  }));
  expectClean(res);
});

// S1 M-3(R4 A2): /credits 항목에 같은 종류의 증서 링크, CC BY 인데 licenseUrl 없으면 사용 불가.
test('C6-IMG: /credits 에 CC BY 항목·증서 링크 없음 → 실패', async () => {
  const f = creditsFixture();
  const out = f.output;
  f.output = (o) => { out(o); o['credits/index.html'] = o['index.html']; };
  expectFail(scan(await makeRoot(f)), 'C6-IMG');
  const g = creditsFixture();
  const out2 = g.output;
  g.output = (o) => { out2(o); o['credits/index.html'] = o['credits/index.html'].replace(CC_BY_URL, j(HTTPS, 'creativecommons.org/licenses/by-sa/4.0/')); };
  expectFail(scan(await makeRoot(g)), 'C6-IMG');
});

test('C3-OUT-ID: CC_BY 사진에 licenseUrl 없거나 허용목록 밖이면 비노출 — /credits 에 남으면 실패', async () => {
  for (const licenseUrl of [null, j(HTTPS, 'creativecommons.org.evil.example/licenses/by/4.0/'), j(HTTPS, 'creativecommons.org/licenses/by-sa/4.0/')]) {
    const f = creditsFixture();
    f.seed = (d) => { d['photos.json'].push(ccByPhoto({ licenseUrl })); };
    expectFail(scan(await makeRoot(f)), 'C3-OUT-ID');
  }
});

test('C3-OUT-ROUTE: /credits 는 사진 0이어도 존재 가능(R4 D6), 단 indexable 이면 실패', async () => {
  const mk = (indexable) => makeRoot({
    output: (o) => { o['credits/index.html'] = o['index.html']; },
    manifest: (dg) => {
      const m = manifestFor(dg);
      m.routes.push({ path: '/credits', file: 'credits/index.html', kind: 'CREDITS', indexable });
      return m;
    },
  });
  expectClean(scan(await mk(false)));
  expectFail(scan(await mk(true)), 'C3-OUT-ROUTE');
});

// D1(Q1): credits 링크 규칙은 manifest 라우트 파일에만 — SPA 셸·비라우트 HTML 제외.
function creditsFixture({ dropLinkFrom = null } = {}) {
  return {
    seed: (d) => { d['photos.json'].push(ccByPhoto()); },
    output: (o) => {
      for (const k of Object.keys(o)) if (k.endsWith('.html') && k !== dropLinkFrom) o[k] = o[k].replace('</footer>', '<a href="/credits">사진 출처</a></footer>');
      o['credits/index.html'] = creditsPage(o);
      o['404.html'] = o['index.html'];
      o['shell.html'] = '<!doctype html><html lang="ko"><head><title>WithSmall</title></head><body><div id="root"></div><script type="module" src="/assets/index-abc.js"></script></body></html>';
    },
    manifest: (dg) => {
      const m = manifestFor(dg);
      m.routes.push({ path: '/credits', file: 'credits/index.html', kind: 'CREDITS', indexable: false });
      m.routes.push({ path: '/404', file: '404.html', kind: 'NOT_FOUND', indexable: false });
      return m;
    },
  };
}

test('C6-IMG: CC_BY 사진 + 링크 없는 shell.html(비라우트) → 통과', async () => {
  expectClean(scan(await makeRoot(creditsFixture())));
});

test('C6-IMG: CC_BY 사진 + manifest 라우트 페이지(404 포함)에 링크 없음 → 실패', async () => {
  expectFail(scan(await makeRoot(creditsFixture({ dropLinkFrom: 'hamster/golden/index.html' }))), 'C6-IMG');
  const res = scan(await makeRoot((() => {
    const f = creditsFixture();
    const out = f.output;
    f.output = (o) => { out(o); o['404.html'] = o['404.html'].replace('<a href="/credits">사진 출처</a>', ''); };
    return f;
  })()));
  expectFail(res, 'C6-IMG');
});

// D3(Q1): 자산 경로는 TS P05/T03 과 같은 정규식.
test('C1-SEEDURL: imageAsset·reviewerImage 가 /assets/products|reviewers/<kebab>.(webp…) 밖', async () => {
  const bad = j('/assets/x/', 'Y.svg');
  expectFail(scan(await makeRoot({ seed: (d) => { d['curated-products.json'][0].imageAsset = bad; } })), 'C1-SEEDURL');
  expectFail(scan(await makeRoot({ seed: (d) => { Object.assign(d['testimonials.json'][0], { reviewerImage: bad, reviewerImageConsent: true }); } })), 'C1-SEEDURL');
  expectFail(scan(await makeRoot({ seed: (d) => { d['curated-products.json'][0].imageAsset = '/assets/products/Cp-001.webp'; } })), 'C1-SEEDURL');
  expectFail(scan(await makeRoot({ seed: (d) => { d['curated-products.json'][0].imageAsset = '/assets/reviewers/cp-001.webp'; } })), 'C1-SEEDURL');
});

// ── C7 시크릿 ───────────────────────────────────────────────
test('C7-SECRET: 하드코딩 JWT 시크릿', async () => {
  const src = j('const ', 'JWT_', 'SECRET = "', 'abcdefghijklmnopqrstu', '";\n');
  expectFail(scan(await makeRoot({ source: (s) => { s['server/src/s.ts'] = src; } })), 'C7-SECRET');
});

test('C7-SECRET: 주석 속 PEM 헤더도 실패', async () => {
  const src = j('// -----BEGIN ', 'PRIVATE KEY-----\n');
  expectFail(scan(await makeRoot({ source: (s) => { s['scripts/k.mjs'] = src; } })), 'C7-SECRET');
});

test('C7-SECRET: deploy/ 의 셸 스크립트·확장자 없는 Caddyfile 도 검사(예시 *.example 은 제외)', async () => {
  const pem = j('# -----BEGIN ', 'OPENSSH PRIVATE KEY-----\n');
  for (const f of ['deploy/deploy.sh', 'deploy/Caddyfile', 'deploy/compose.yaml']) {
    expectFail(scan(await makeRoot({ source: (s) => { s[f] = pem; } })), 'C7-SECRET');
  }
  const res = scan(await makeRoot({ source: (s) => { s['deploy/server.env.example'] = pem; } }));
  assert.equal(res.json.findings.filter((x) => x.rule === 'C7-SECRET').length, 0);
});

test('C7-SECRET: git 추적 .env', async () => {
  const root = await makeRoot();
  writeFileSync(join(root, 'server', '.env'), 'X=1\n');
  writeFileSync(join(root, 'server', '.env.example'), 'X=\n');
  execFileSync('git', ['init', '-q'], { cwd: root });
  execFileSync('git', ['add', '-f', 'server/.env', 'server/.env.example'], { cwd: root });
  const res = scan(root);
  expectFail(res, 'C7-SECRET');
  assert.equal(res.json.findings.filter((f) => f.rule === 'C7-SECRET').length, 1);
});

// ── C7 시크릿 — 배포 실값 형태(security 139 MED-1) ──────────────
//   위반 문자열은 전부 j(...)로 조립(이 파일도 실트리 스캔 대상). 값은 형태만 맞춘 가짜.
const HEX64 = 'a1b2c3d4'.repeat(8);
const GH36 = 'A1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6Q7r8';
const RESEND = j('re', '_', 'Ab3dEf9h', '_', 'KxYz12QwErTy56UiOp78AsDf');
const BCRYPT = j('$', '2a', '$', '14', '$', 'abcdefghijklmnopqrstuvABCDEFGHIJKLMNOPQRSTUVWXYZ01234'.slice(0, 53));
const c7Count = (res) => res.json.findings.filter((f) => f.rule === 'C7-SECRET' && f.severity === 'FAIL').length;

test('C7-SECRET MED-1: 따옴표 없는 env 값·export·YAML 목록·GitHub 토큰·Resend 키·bcrypt 해시 → FAIL', async () => {
  const cases = [
    ['deploy/compose.yaml', j('JWT_ACCESS', '_SECRET=', HEX64, '\n')],
    ['deploy/deploy.sh', j('export REACTION_KEY', '_SECRET=', HEX64, '\n')],
    ['deploy/compose.yaml', j('    environment:\n      - JWT_REFRESH', '_SECRET=', HEX64, '\n')],
    ['scripts/tool.mjs', j('// token ', 'gh', 'p_', GH36, '\n')],
    ['deploy/Caddyfile', j('# ', 'gh', 's_', GH36, '\n')],
    ['scripts/tool.mjs', j("const t = '", 'github', '_pat_', '11ABCDEFG0123456789abc', '_', 'x'.repeat(10), 'Y'.repeat(30), 'z9'.repeat(10), "';\n")],
    ['server/src/mail.ts', j("const key = '", RESEND, "';\n")],
    ['deploy/deploy.sh', j('MAIL_KEY=', RESEND, '\n')],
    ['deploy/Caddyfile', j('\tbasic_auth {\n\t\tkenny ', BCRYPT, '\n\t}\n')],
    ['deploy/deploy.sh', j("WS_BASIC", "_HASH='", BCRYPT, "'\n")],
    ['.github/workflows/x.yml', j('        env:\n          GH_DEPLOY', '_TOKEN=', GH36, '\n')],
  ];
  for (const [f, text] of cases) {
    const res = scan(await makeRoot({ source: (s) => { s[f] = text; } }));
    expectFail(res, 'C7-SECRET');
    assert.ok(res.json.findings.some((x) => x.rule === 'C7-SECRET' && x.file === f), `${f}: ${JSON.stringify(text)}`);
  }
});

test('C7-SECRET MED-1: 오탐 없음 — 자리표시·변수·치환·secrets 식·짧은 값·스네이크 식별자·예시 파일·테스트 픽스처', async () => {
  const clean = [
    ['deploy/compose.yaml', j('JWT_ACCESS', '_SECRET=__SET_ME__\nWS_BASIC', "_HASH='__SET_ME__'\n")],
    ['deploy/deploy.sh', j('JWT_ACCESS', '_SECRET="$(openssl rand -hex 32)"\nREACTION_KEY', '_SECRET="$REACTION_KEY', '_SECRET"\n')],
    ['.github/workflows/x.yml', j('          JWT_ACCESS', '_SECRET="$(openssl rand -hex 32)"\n          GH_TOKEN: ${{ github.token }}\n          password: ${{ secrets.GITHUB', '_TOKEN }}\n')],
    ['deploy/Caddyfile', j('\tbasic_auth {\n\t\t{$WS_BASIC_USER} {$WS_BASIC', '_HASH}\n\t}\n')],
    ['deploy/deploy.sh', j("WS_BASIC", "_HASH='<해시>'\nAPI", '_TOKEN=${API', '_TOKEN:-}\n')],
    ['server/src/config/env.ts', j('  JWT_ACCESS', '_SECRET: z.string().min(32),\n  const re_validate_inputvalues_and_more = 1;\n')],
    ['scripts/tool.mjs', j("const re_compute_value = 're_', 'ab_cd';\nconst x = 'ghp_short';\n")],
    // 코드 안 bcrypt 더미 해시(타이밍 균등화 — user.repo.ts DUMMY_PASSWORD_HASH)는 시크릿이 아니다(bcrypt 규칙은 코드가 아닌 파일만).
    ['server/src/auth/dummy.ts', j("export const DUMMY_PASSWORD_HASH = '", BCRYPT, "';\n")],
    ['server/src/__tests__/hardening.test.ts', j("await ", FETCH, "('", HTTPS, "evil.example.com/x');\nconst PASSWORD_HINT = 'x';\n")],
  ];
  for (const [f, text] of clean) {
    const res = scan(await makeRoot({ source: (s) => { s[f] = text; } }));
    assert.equal(c7Count(res), 0, `${f}: ${JSON.stringify(res.json.findings.filter((x) => x.rule === 'C7-SECRET'))}`);
  }
  // 예시 파일은 값이 있어도 건너뛴다(값 0 은 deploy-config.test.mjs 가 본다).
  const ex = scan(await makeRoot({ source: (s) => { s['deploy/server.env.example'] = j('JWT_ACCESS', '_SECRET=', HEX64, '\n'); } }));
  assert.equal(c7Count(ex), 0);
});

test('C7-SECRET MED-1: deploy/*.env 실값 파일은 작업 트리에 있기만 해도 FAIL(추적 여부 무관), *.env.example 은 통과', async () => {
  for (const f of ['deploy/server.env', 'deploy/caddy.env', 'deploy/sub/x.env']) {
    const res = scan(await makeRoot({ source: (s) => { s[f] = 'NODE_ENV=production\n'; } }));
    expectFail(res, 'C7-SECRET');
    assert.ok(res.json.findings.some((x) => x.rule === 'C7-SECRET' && x.file === f && /배포 실값 env/.test(x.message)), f);
  }
  const ok = scan(await makeRoot({ source: (s) => { s['deploy/server.env.example'] = 'NODE_ENV=production\n'; s['deploy/deploy.conf.example'] = 'WS_IMAGE_REPO=\n'; } }));
  assert.equal(c7Count(ok), 0);
});

test('C7-SECRET MED-1: git 추적 *.env(점으로 시작하지 않는 server.env·prod.env.local 도), 예시는 제외', async () => {
  const root = await makeRoot();
  mkdirSync(join(root, 'config'), { recursive: true });
  writeFileSync(join(root, 'config', 'server.env'), 'X=1\n');
  writeFileSync(join(root, 'config', 'prod.env.local'), 'X=1\n');
  writeFileSync(join(root, 'config', 'server.env.example'), 'X=\n');
  writeFileSync(join(root, 'config', 'environment.ts'), 'export const x = 1;\n');
  writeFileSync(join(root, 'config', 'config.env.test.ts'), 'export const x = 1;\n');
  writeFileSync(join(root, 'config', 'x.env.json'), '{}\n');
  execFileSync('git', ['init', '-q'], { cwd: root });
  execFileSync('git', ['add', '-f', 'config/server.env', 'config/prod.env.local', 'config/server.env.example', 'config/environment.ts', 'config/config.env.test.ts', 'config/x.env.json'], { cwd: root });
  const res = scan(root);
  expectFail(res, 'C7-SECRET');
  const files = res.json.findings.filter((f) => f.rule === 'C7-SECRET').map((f) => f.file).sort();
  assert.deepEqual(files, ['config/prod.env.local', 'config/server.env']);
});

test('C7-SECRET QA148 LOW-1: 낱말로 시작하는 이름·YAML 맵·Dockerfile ENV/ARG·값 안의 $ → FAIL', async () => {
  const cases = [
    ['deploy/deploy.sh', j('PASS', 'WORD=', HEX64, '\n')],
    ['deploy/deploy.sh', j('TOK', 'EN=', HEX64, '\n')],
    ['deploy/deploy.sh', j('SECRET', '_KEY_BASE=', HEX64, '\n')],
    ['deploy/deploy.sh', j('API', '_KEY=', HEX64, '\n')],
    ['deploy/deploy.sh', j('DEPLOY_PASS', 'WORD=Sup3r$3cretValue99xQ\n')],
    ['deploy/compose.yaml', j('    environment:\n      JWT_ACCESS', '_SECRET: ', HEX64, '\n')],
    ['deploy/compose.yaml', j('    environment:\n      JWT_ACCESS', "_SECRET: '", HEX64, "'\n")],
    ['.github/workflows/x.yml', j('        env:\n          DEPLOY', '_TOKEN: ', GH36, '\n')],
    ['Dockerfile', j('FROM node:22-alpine\nENV JWT_ACCESS', '_SECRET=', HEX64, '\n')],
    ['Dockerfile', j('FROM node:22-alpine\nENV API', '_TOKEN ', HEX64, '\n')],
    ['Dockerfile', j('FROM node:22-alpine\nARG DEPLOY_PASS', 'WORD=', HEX64, '\n')],
  ];
  for (const [f, text] of cases) {
    const res = scan(await makeRoot({ source: (s) => { s[f] = text; } }));
    assert.ok(res.json.findings.some((x) => x.rule === 'C7-SECRET' && x.file === f), `${f}: ${JSON.stringify(text)}`);
  }
  const clean = [
    // 코드 객체 리터럴 KEY: 식(콜론 형태는 코드 파일에 적용하지 않는다).
    ['server/src/config/env2.ts', j('  JWT_ACCESS', '_SECRET: process.env.JWT_ACCESS_SECRET_VALUE_LONG,\n')],
    ['.github/workflows/x.yml', j('          GH', '_TOKEN: ${{ github.token }}\n          API', '_TOKEN: <토큰>\n')],
    ['deploy/compose.yaml', j('    environment:\n      - SQLITE_TMPDIR=/data/.sqlite-tmp\n      JWT_ACCESS', '_SECRET: ${JWT_ACCESS', '_SECRET}\n')],
    ['Dockerfile', j('FROM node:22-alpine\nARG VITE_NAVER_MAP_CLIENT_ID=\nENV SECRET', '_FILE /run/s\nARG API', '_TOKEN\n')],
    ['deploy/deploy.sh', j('TOK', 'EN="$(cat /run/secrets/token_file_path)"\nPASS', 'WORD=$DEPLOY_PASSWORD_FROM_ENV\n')],
  ];
  for (const [f, text] of clean) {
    const res = scan(await makeRoot({ source: (s) => { s[f] = text; } }));
    assert.equal(c7Count(res), 0, `${f}: ${JSON.stringify(res.json.findings.filter((x) => x.rule === 'C7-SECRET'))}`);
  }
});

test('C7-SECRET 150 LOW-2: 루트 *.sh·.github 전체 스캔, _KEY 이름·URL 자격 증명(코드 아닌 파일) → FAIL, 자리·변수·코드는 통과', async () => {
  const cases = [
    ['docker-entrypoint.sh', j('export SIGNING', '_KEY=', HEX64, '\n')],
    ['.github/dependabot.yml', j('registries:\n  x:\n    ENCRYPTION', '_KEY: ', HEX64, '\n')],
    ['.github/scripts/x.sh', j('DEPLOY', '_KEY=', HEX64, '\n')],
    ['.github/CODEOWNERS', j('# ', 'gh', 'p_', GH36, '\n')],
    ['deploy/compose.yaml', j('      - DATABASE_URL=postgres://ws:', 'S3cretPassw0rd', '@db:5432/ws\n')],
    ['scripts/dev/pull.sh', j('git clone ', HTTPS, 'kenny:', 'Zx9TokenValueQ', '@git.example.org/r.git\n')],
  ];
  for (const [f, text] of cases) {
    const res = scan(await makeRoot({ source: (s) => { s[f] = text; } }));
    assert.ok(res.json.findings.some((x) => x.rule === 'C7-SECRET' && x.file === f), `${f}: ${JSON.stringify(text)}`);
  }
  const clean = [
    ['.github/workflows/x.yml', j('          DEPLOY_SSH', '_KEY: ${{ secrets.DEPLOY_SSH', '_KEY }}\n          key: playwright-${{ runner.os }}-lock\n')],
    ['deploy/deploy.sh', j('URL=', HTTPS, '<user>:<token>@host/x\nU2=', HTTPS, 'user@host/x\nDB=postgres://${DB_USER}:${DB_PASS}@db/ws\n')],
    ['docker-entrypoint.sh', j('CACHE', '_KEY=short\nexport SSH_PUBLIC', '_KEY="$(cat /k.pub)"\n')],
    // 코드 파일: _KEY 상수·URL 자격 증명 형태는 코드 아닌 파일 규칙이라 적용하지 않는다(코드 문자열 검사는 기존 규칙 몫).
    ['server/src/k.ts', j('export const STORAGE', '_KEY = "ws.state.v1.something-long";\n')],
  ];
  for (const [f, text] of clean) {
    const res = scan(await makeRoot({ source: (s) => { s[f] = text; } }));
    assert.equal(c7Count(res), 0, `${f}: ${JSON.stringify(res.json.findings.filter((x) => x.rule === 'C7-SECRET'))}`);
  }
});

// ── C7 시크릿 — QA152 INFO-3(①docs ②소문자·JSON 키 ③짧은 값 WARN ④_KEY_B64 ⑤URL 대문자 스킴·$) ──
const c7Of = (res, f, sev) => res.json.findings.some((x) => x.rule === 'C7-SECRET' && x.file === f && x.severity === sev);

test('C7-SECRET QA152 INFO-3: docs 스캔·소문자/JSON 키·_KEY_B64·URL 대문자 스킴/비밀번호 속 $ → FAIL', async () => {
  const cases = [
    // ① docs/ — 줄 시작 env·md 인라인·JSON
    ['docs/ops/x.md', j('JWT_ACCESS', '_SECRET=', HEX64, '\n')],
    ['docs/ops/x.md', j('설정: `secret', '_token=', HEX64, '` 을 넣는다\n')],
    ['docs/design/x.json', j('{\n  "api', '_key": "', HEX64, '"\n}\n')],
    // ② 소문자·camel·JSON 키(코드 아닌 파일)
    ['.github/scripts/x.sh', j('secret', '_token=', HEX64, '\n')],
    ['deploy/compose.yaml', j('    environment:\n      access', 'Token: ', HEX64, '\n')],
    ['deploy/x.json', j('{"client', '_secret":"', HEX64, '"}\n')],
    //   코드 파일의 JSON 키 형태 "api_key": "…"(기존 api 키 규칙이 닫는 따옴표를 허용)
    ['scripts/tool.mjs', j('const c = { "api', '_key": "', HEX64, '" };\n')],
    // ④ _KEY 뒤 인코딩 접미사(이름에 SECRET·TOKEN·SIGNING_KEY 같은 낱말이 없어 ②가 잡지 않는 이름으로)
    ['docker-entrypoint.sh', j('export WEBHOOK', '_KEY_B64=', HEX64, '\n')],
    ['.github/x.yml', j('        env:\n          DEPLOY', '_KEY_HEX: ', HEX64, '\n')],
    // ⑤ URL 자격 증명 — 대문자 스킴·비밀번호 중간의 $
    ['deploy/deploy.sh', j('URL=', HTTPS.toUpperCase(), 'kenny:', 'Zx9TokenValueQ', '@git.example.org/r.git\n')],
    ['deploy/compose.yaml', j('      - DATABASE_URL=postgres://ws:', 'Pa$$w0rd', '$99@db:5432/ws\n')],
  ];
  for (const [f, text] of cases) {
    const res = scan(await makeRoot({ source: (s) => { s[f] = text; } }));
    assert.ok(c7Of(res, f, 'FAIL'), `${f}: ${JSON.stringify(text)} → ${JSON.stringify(res.json.findings.filter((x) => x.rule === 'C7-SECRET'))}`);
  }
});

test('C7-SECRET QA152 INFO-3: 시크릿 이름의 8~15자 리터럴(글자+숫자) → WARN 만(FAIL 아님)', async () => {
  const cases = [
    ['deploy/deploy.sh', j('secret', '_token=', 'Ab3dEf9h12', '\n')],
    ['docs/ops/x.md', j('`API', '_TOKEN=', 'Zx9Q2w8E', '`\n')],
    ['.github/x.yml', j('          pass', 'word: ', 'hunter2hunter2', '\n')],
  ];
  for (const [f, text] of cases) {
    const res = scan(await makeRoot({ source: (s) => { s[f] = text; } }));
    assert.ok(c7Of(res, f, 'WARN'), `${f}: ${JSON.stringify(text)}`);
    assert.equal(c7Count(res), 0, `${f}: ${JSON.stringify(res.json.findings.filter((x) => x.rule === 'C7-SECRET'))}`);
  }
});

test('C7-SECRET QA152 INFO-3: 오탐 없음 — docs 자리표시·예시 값·변수·_KEY_PATH·tokens 낱말·산문·글자만 값·코드 파일', async () => {
  const clean = [
    ['docs/ops/x.md', j('JWT_ACCESS', '_SECRET=<openssl rand -hex 32>\n')],
    ['docs/ops/x.md', j('`-e WS_BASIC', "_HASH='<아무 bcrypt>'` · `RESEND_API", '_KEY=__SET_ME__` · `secret', '_token=${SECRET_TOKEN}`\n')],
    ['docs/ops/x.md', j('api', '_key: your-api-key-here-123\n"token": "', 'x'.repeat(24), '"\npass', 'word: ***\n')],
    ['docs/ops/x.md', j('token=example-token-1234567890\nclient', '_secret: dummy-secret-0123456789\nsigning', '_key: <서명 키 base64>\n')],
    ['docs/ops/x.md', j('- 토큰: 운영자가 주입한다(커밋 금지). secret', '_token 은 15분 단일 사용.\n')],
    ['docs/design/tokens.json', j('{\n  "tokens": [ "abc123def456ghi789jkl" ],\n  "tokenCount": "abc123def456ghi789"\n}\n')],
    ['.github/x.yml', j('          pass', 'word: ${{ secrets.DEPLOY_PASS', 'WORD }}\n          secret', '_token: $SECRET_TOKEN_FROM_ENV_1\n')],
    ['deploy/deploy.sh', j('SSH', '_KEY_PATH=/home/deploy/.ssh/id_ed25519\nCACHE', '_KEY_PREFIX=ws-cache-v1-abcdefgh\nSSH', '_KEY_FILE=/run/secrets/deploy_key_2\n')],
    ['deploy/deploy.sh', j('secret', '_token=short\npass', 'word=abcdefghijklmnopqrst\n')],
    ['deploy/deploy.sh', j('U=', HTTPS.toUpperCase(), '<user>:<token>@host/x\nDB=postgres://ws:${DB_PASS}@db/ws\nD2=postgres://ws:$DB_PASS@db/ws\n')],
    // 코드 파일: 소문자 키=값 규칙은 코드 아닌 파일만(테스트 픽스처의 token: '…' 오탐 방지 — 코드 문자열은 기존 규칙 몫).
    ['server/src/k.ts', j("const accessToken = 'abc123def456ghi789jkl';\nconst o = { pass", "word: 'abc123def456ghi789' };\n")],
  ];
  for (const [f, text] of clean) {
    const res = scan(await makeRoot({ source: (s) => { s[f] = text; } }));
    const c7 = res.json.findings.filter((x) => x.rule === 'C7-SECRET');
    assert.equal(c7.length, 0, `${f}: ${JSON.stringify(text)} → ${JSON.stringify(c7)}`);
  }
});

// ── C7 시크릿 — QA198(LOW-2 이름 뒷부분·값 형태 오탐, LOW-1 키·설정 확장자, INFO-1 긴 줄 시간, INFO-2 docs 코드 파일) ──
const c7All = (res, f) => res.json.findings.filter((x) => x.rule === 'C7-SECRET' && (!f || x.file === f));

test('C7-SECRET QA198 LOW-2: 주소·경로·식별자 이름(_url·_endpoint·_file·_path·_id·_name·_hash)·경로/URL 값 → FAIL·WARN 0', async () => {
  const fp = [
    j('token', '_url=', HTTPS, 'nid.naver.com/oauth2.0/token'),
    j('token', '_endpoint: ', HTTPS, 'oauth2.googleapis.com/token'),
    j('pass', 'word_file: /run/secrets/db_password_v2'),
    j('secret', '_path: /run/secrets/deploy_key_2'),
    j('signing', '_key_id: kid-2026-10-01-a'),
    j('secret', '_name: ws-jwt-access-2026'),
    j('token', '_hash: 3f2a9c1b7e8d4a6f'),
    // 이름은 그대로 시크릿 낱말이어도 값이 경로·자격 증명 없는 URL 이면 제외
    j('client', '_secret=./run/secrets/naver_client_2'),
    j('api', '_token: ', HTTPS, 'api.example.org/v2/token'),
  ].join('\n');
  const root = await makeRoot({ source: (s) => { s['docs/ops/oauth.md'] = `${fp}\n`; s['deploy/oauth.yml'] = `${fp}\n`; } });
  const res = scan(root);
  assert.deepEqual(c7All(res), [], JSON.stringify(c7All(res)));
  expectClean(res);
});

test('C7-SECRET QA198 LOW-2: 제외 뒤에도 잡힘 — URL 질의 속 access_token·_url 이름의 userinfo 토큰·/ 로 시작하는 base64·기존 양성', async () => {
  const B64 = j('/Ab3dEf9h12Kx7Yz', '34QwErTy+9', 'Lm0Np=');
  const cases = [
    j('token', '_url=', HTTPS, 'login.corp-internal.org/cb?access', '_token=', HEX64),
    j('token', '_url=', HTTPS, 'Ab3dEf9h12Kx7Yz34QwErTy', '@git.corp-internal.org/r.git'),
    j('secret', '_token=', B64),
    // + 와 = 가 없어 경로 글자만인 base64 — 무작위 마디(대·소문자·숫자 16자 이상)라 경로로 보지 않는다
    j('secret', '_token=/Ab3dEf9h12Kx7Yz', '34QwErTyLm0Np9Qr'),
    j('secret', '_token=', HEX64),
    j('id', '_token: eyJ0eXAi0iJKV1Qi', '1234567890ab'),
  ];
  const src = {};
  cases.forEach((c, i) => { src[`docs/ops/p${i}.md`] = `${c}\n`; });
  const res = scan(await makeRoot({ source: (s) => Object.assign(s, src) }));
  for (const [i, c] of cases.entries()) assert.ok(c7Of(res, `docs/ops/p${i}.md`, 'FAIL'), `${c} → ${JSON.stringify(c7All(res, `docs/ops/p${i}.md`))}`);
});

const KEY_CONFIG_FILES = ['docs/k.pem', 'deploy/x.key', 'deploy/site.crt', 'deploy/app.toml', 'app.ini', 'deploy/app.conf', 'deploy/app.cfg', 'deploy/my.cnf', 'deploy/app.properties', 'docs/a.tf', 'deploy/prod.tfvars'];

test('C7-SECRET QA198 LOW-1: 키·설정 확장자(.pem .key .crt .toml .ini .conf .cfg .cnf .properties .tf .tfvars) — 개인 키 헤더·secret_token= → FAIL', async () => {
  const keyRoot = await makeRoot({ source: (s) => { for (const f of KEY_CONFIG_FILES) s[f] = j('-----BEGIN OPENSSH PRI', 'VATE KEY-----\nb3BlbnNzaC1rZXktdjEAAAAA\n'); } });
  const kv = j('secret', '_token = abc123def456ghi789jk\n');
  const kvRoot = await makeRoot({ source: (s) => { for (const f of KEY_CONFIG_FILES) s[f] = kv; } });
  for (const root of [keyRoot, kvRoot]) {
    const res = scan(root);
    for (const f of KEY_CONFIG_FILES) assert.ok(c7Of(res, f, 'FAIL'), `${f}: ${JSON.stringify(c7All(res, f))}`);
  }
});

test('C7-SECRET QA198 LOW-1: 키·설정 확장자는 C7 만 — 외부 URL·평범한 설정은 FAIL·WARN 0(migration_lock.toml 형태 포함)', async () => {
  const text = j('# x\nprovider = "sqlite"\nendpoint = "', HTTPS, 'cdn.example.org/a.js"\n[server]\nport = 8080\n');
  const res = scan(await makeRoot({ source: (s) => { for (const f of [...KEY_CONFIG_FILES, 'server/prisma/migrations/migration_lock.toml', 'scripts/x.toml']) s[f] = text; } }));
  expectClean(res);
  assert.deepEqual(res.json.findings.filter((x) => x.severity !== 'INFO'), [], JSON.stringify(res.json.findings));
});

test('C7-SECRET QA198 INFO-1: 긴 한 줄(이름 글자 140KB 런) — 줄마다 1초 안, 줄 끝 시크릿은 계속 잡힘', async () => {
  const { c7LineHits } = await import('../lib/rules-source.mjs');
  const runs = [
    'secret_'.repeat(20000),
    'x-token'.repeat(20000),
    'TOKEN_'.repeat(20000),
    j('EN', 'V ', 'TOKEN_'.repeat(20000)),
    'JWT_'.repeat(30000),
    'api_'.repeat(30000),
  ];
  for (const r of runs) {
    for (const isCode of [false, true]) {
      const t = process.hrtime.bigint();
      c7LineHits(r, isCode);
      const ms = Number(process.hrtime.bigint() - t) / 1e6;
      assert.ok(ms < 1000, `${r.slice(0, 14)}… isCode=${isCode}: ${ms.toFixed(0)}ms`);
    }
  }
  // 줄 길이로 건너뛰지 않는다 — 긴 한 줄 JSON 끝의 시크릿도 FAIL.
  const longJson = j('{"pad":"', 'a '.repeat(70000), '","client', '_secret":"', HEX64, '"}');
  assert.ok(c7LineHits(longJson, false).some((h) => h.severity === 'FAIL'));
});

test('C7 QA198 INFO-2: docs/ 아래 코드 파일(.ts·.mjs)은 C7 만 — 코드 규칙(C1 외부 fetch·수집 라이브러리)을 타지 않는다', async () => {
  const code = j("import x from 'pupp", "eteer';\nawait ", FETCH, "('", HTTPS, "cdn.example.org/a.json');\n");
  const res = scan(await makeRoot({ source: (s) => { s['docs/snippets/x.ts'] = code; s['docs/snippets/y.mjs'] = code; } }));
  expectClean(res);
  assert.deepEqual(res.json.findings.filter((x) => (x.file ?? '').startsWith('docs/')), []);
  // 같은 내용이 코드 디렉터리에 있으면 잡힌다(픽스처가 실제로 코드 규칙에 걸리는 내용임을 고정).
  const ctl = scan(await makeRoot({ source: (s) => { s['scripts/snip.mjs'] = code; } }));
  expectFail(ctl, 'C1-FETCH');
});

// ── C7 시크릿 — 201(Codex 200: MED-1 메타데이터 이름 오탐, 요청3 이름 제외의 값 형태, MED-2 JSON 표현 우회, MED-3 긴 줄 시간, 대소문자 섞인 이름) ──
const RND = j('Ab3dEf9h12', 'Kx7Yz34QwErTy'); // 합성 무작위형 값(23자, 대·소문자·숫자)
const kvSev = async (line) => (await import('../lib/rules-source.mjs')).c7LineHits(line, false).map((h) => h.severity);

test('C7-SECRET 201 MED-1: 메타데이터 이름 끝(_audience·_algorithm·_issuer·_scope·_policy·_rounds·_cost·_min·_max·_expiry·_expires·_lifetime·_aud·_alg·_iss) → FAIL·WARN 0', async () => {
  const fp = [
    j('token', '_audience="withsmall-api-v1"'),
    j('password', '_algorithm="pbkdf2-hmac-sha256"'),
    j('token', '_issuer: ', HTTPS, 'auth.withsmall.kr/v1'),
    j('token', '_iss: withsmall-auth-2026'),
    j('token', '_aud: withsmall-api-v1'),
    j('jwt_secret', '_alg: hmac-sha256-v2026a'),
    j('token', '_scope: read:catalog-v2'),
    j('password', '_policy: min12-upper1-digit1'),
    j('password', '_rounds: 310000-sha256'),
    j('password', '_cost: bcrypt-cost-12x'),
    j('password', '_min: length-12-chars'),
    j('password', '_max: length-128-chars'),
    j('token', '_expiry: 2026-10-01T00:00:00Z'),
    j('token', '_expires: 2026-10-01T00:00:00Z'),
    j('session_token', '_lifetime: 15m-sliding-90d'),
  ];
  for (const l of fp) assert.deepEqual(await kvSev(l), [], l);
  const res = scan(await makeRoot({ source: (s) => { s['docs/ops/meta.md'] = `${fp.join('\n')}\n`; s['deploy/meta.yml'] = `${fp.join('\n')}\n`; } }));
  assert.deepEqual(c7All(res), [], JSON.stringify(c7All(res)));
  // 이름 끝 '구분자 뒤'만 — 메타데이터 낱말이 이름 중간이면 그대로 본다.
  assert.deepEqual(await kvSev(j('token', '_audience_secret=', RND)), ['FAIL']);
});

test('C7-SECRET 201 요청3: 이름 끝 제외는 값이 무작위형이면 적용하지 않음 — token_id·token_url·token_path·_audience=<무작위> → FAIL, 198 음성 7줄은 계속 0', async () => {
  for (const name of ['token_id', 'token_url', 'token_path', 'token_name', 'token_hash', 'token_audience', 'password_algorithm', 'secret_header']) {
    assert.deepEqual(await kvSev(j(name, '=', RND)), ['FAIL'], name);
  }
  assert.deepEqual(await kvSev(j('signing', '_key_id: ', RND)), ['FAIL']);
  const neg = [
    j('token', '_url=', HTTPS, 'nid.naver.com/oauth2.0/token'),
    j('token', '_endpoint: ', HTTPS, 'oauth2.googleapis.com/token'),
    j('pass', 'word_file: /run/secrets/db_password_v2'),
    j('secret', '_path: /run/secrets/deploy_key_2'),
    j('signing', '_key_id: kid-2026-10-01-a'),
    j('secret', '_name: ws-jwt-access-2026'),
    j('token', '_hash: 3f2a9c1b7e8d4a6f'),
  ];
  for (const l of neg) assert.deepEqual(await kvSev(l), [], l);
});

test('C7-SECRET 201: 대소문자 섞인 이름(aPi_KeY·ToKeN·cLiEnT_SeCrEt) → FAIL, 낱말 경계는 그대로(tokens·passwordless·tokenCount 0)', async () => {
  for (const name of ['aPi_KeY', 'ToKeN', 'cLiEnT_SeCrEt', 'accessTOKen', 'PassWord']) assert.deepEqual(await kvSev(j(name, '=', RND)), ['FAIL'], name);
  for (const name of ['ToKeNs', 'passWordless', 'tokenCount', 'mytoken']) assert.deepEqual(await kvSev(j(name, '=', RND)), [], name);
});

test('C7-SECRET 201 MED-2: 같은 JSON 객체의 직렬화 변형(한 줄·키 뒤 줄바꿈·\\u 이스케이프 키·값 속 \\") → 모두 FAIL', async () => {
  const { jsonC7Hits } = await import('../lib/rules-source.mjs');
  const name = j('client', '_secret');
  const QV = j('Ab3dEf9h\\"', '12Kx7Yz34QwErTy'); // 원문 표기(값 속 \")
  const variants = {
    compact: j('{"', name, '":"', RND, '"}\n'),
    multiline: j('{"', name, '":\n"', RND, '"}\n'),
    escapedKey: j('{"client_\\u0073', 'ecret":"', RND, '"}\n'),
    escapedQuote: j('{"token":"', QV, '"}\n'),
    pretty: `${JSON.stringify({ [name]: RND }, null, 2)}\n`,
    nestedArray: j('{"oauth":{"', name, '":[\n  "', RND, '"\n]}}\n'),
  };
  // 픽스처 자체: 앞 세 변형은 JSON.parse 결과가 같은 객체다.
  for (const k of ['multiline', 'escapedKey', 'pretty']) assert.deepEqual(JSON.parse(variants[k]), JSON.parse(variants.compact), k);
  for (const [k, text] of Object.entries(variants)) {
    const hits = jsonC7Hits(text);
    assert.ok(hits.some((h) => h.severity === 'FAIL'), `${k}: ${JSON.stringify(hits)}`);
  }
  const files = Object.fromEntries(Object.keys(variants).map((k) => [`docs/design/${k}.json`, variants[k]]));
  const res = scan(await makeRoot({ source: (s) => Object.assign(s, files) }));
  for (const f of Object.keys(files)) assert.ok(c7Of(res, f, 'FAIL'), `${f}: ${JSON.stringify(c7All(res, f))}`);
  // 한 줄 표기는 원문 줄 검사와 디코딩 검사가 같은 줄 — FAIL 1건만(중복 없음).
  // 220(C7-1): 이스케이프 키도 파서가 남긴 원문 오프셋으로 줄을 안다(예전: 원문 재검색 실패 → 줄 null).
  assert.equal(c7All(res, 'docs/design/compact.json').length, 1, JSON.stringify(c7All(res, 'docs/design/compact.json')));
  const esc = c7All(res, 'docs/design/escapedKey.json');
  assert.ok(esc.some((x) => x.line === 1 && x.message.includes(name)), JSON.stringify(esc));
  assert.ok(c7All(res, 'docs/design/multiline.json').every((x) => x.line === 1), JSON.stringify(c7All(res, 'docs/design/multiline.json')));
  // 값 속 \" 로 잘려 WARN 이던 것이 FAIL 로 — 같은 줄의 WARN 과 함께 FAIL 이 있다.
  assert.ok(c7Of(res, 'docs/design/escapedQuote.json', 'FAIL'));
});

test('C7-SECRET 204 (QA203 LOW-1): JSON 중복 키 — 앞값·뒤값·중첩·이스케이프 키 중복 모두 FAIL', async () => {
  const { jsonC7Hits } = await import('../lib/rules-source.mjs');
  const cases = {
    first: j('{"token":\n"', RND, '",\n"token":"x"}'),
    last: j('{"token":"x",\n"token":\n"', RND, '"}'),
    nested: j('{"a":{"secret":"', RND, '","secret":""}}'),
    escaped: j('{"\\u0074oken":\n"', RND, '",\n"token":"x"}'),
  };
  // 픽스처 자체: JSON.parse 로는 실값이 사라진다(first·nested·escaped).
  for (const k of ['first', 'nested', 'escaped']) assert.ok(!JSON.stringify(JSON.parse(cases[k])).includes(RND), k);
  for (const [k, text] of Object.entries(cases)) {
    const hits = jsonC7Hits(text);
    assert.ok(hits.some((h) => h.severity === 'FAIL'), `${k}: ${JSON.stringify(hits)}`);
  }
  assert.equal(jsonC7Hits(cases.first).find((h) => h.severity === 'FAIL').line, 1);
  // 디코딩/이스케이프 파서 일치: 일반 문서는 JSON.parse 와 같은 문자열을 본다.
  // 204 재시도(QA205 MED-1): 깊은 패딩 배열 뒤에서도 디코딩 검사가 사라지지 않는다(null·크래시 아님, 이스케이프 키 실값 → FAIL).
  for (const d of [10000, 100000]) {
    const deep = j('{"\\u0074oken":"', RND, '","pad":', '['.repeat(d), ']'.repeat(d), '}');
    const hits = jsonC7Hits(deep);
    assert.ok(hits !== null && hits.some((h) => h.severity === 'FAIL'), `depth ${d}: ${JSON.stringify(hits)}`);
  }
  assert.deepEqual(jsonC7Hits(j('{"a":"x\\u0041\\/\\"\\\\y","n":[1,-2.5e3,true,false,null,{}],"e":[]}')), []);
});

// ── C7 시크릿 — 206(QA203 INFO-3 이름 끝 제외 + hex 실값, INFO-2 묶음 이름 부모·Bearer) ──
const HEXL = j('abcdef0123', '456789abcdef'); // 합성 소문자 hex(22자)
const HEXU = j('ABCDEF0123', '456789ABCD'); // 합성 대문자 hex(20자)

test('C7-SECRET 206 INFO-3: 메타데이터 이름 끝(_min·_max·_cost·_policy…)이어도 값이 긴 hex 면 FAIL — 원문 줄·JSON 디코딩·스캐너', async () => {
  const { jsonC7Hits } = await import('../lib/rules-source.mjs');
  const pos = [
    j('client_secret', '_min=', HEXL),
    j('client_secret', '_max=', HEXU),
    j('password', '_cost: ', HEXL),
    j('token', '_policy: ', HEXU),
    j('token', '_audience=', HEXL),
  ];
  for (const l of pos) assert.deepEqual(await kvSev(l), ['FAIL'], l);
  const jsonPos = {
    compact: j('{"client_secret', '_min":"', HEXL, '"}\n'),
    multiline: j('{"client_secret', '_max":\n"', HEXU, '"}\n'),
    nested: j('{"auth":{"token', '_policy":["', HEXL, '"]}}\n'),
  };
  for (const [k, t] of Object.entries(jsonPos)) assert.ok(jsonC7Hits(t).some((h) => h.severity === 'FAIL'), `${k}: ${JSON.stringify(jsonC7Hits(t))}`);
  const res = scan(await makeRoot({ source: (s) => {
    s['docs/ops/hex.md'] = `${pos.join('\n')}\n`;
    s['docs/design/hex-multi.json'] = jsonPos.multiline;
  } }));
  assert.equal(c7All(res, 'docs/ops/hex.md').filter((x) => x.severity === 'FAIL').length, pos.length, JSON.stringify(c7All(res, 'docs/ops/hex.md')));
  assert.ok(c7Of(res, 'docs/design/hex-multi.json', 'FAIL'));
});

test('C7-SECRET 206 INFO-3 음성: hex 가 자연스러운 이름 끝(_hash·_id)·uuid·색 코드·짧은 hex·sha512 integrity·커밋 해시 문구 → 0', async () => {
  const { jsonC7Hits } = await import('../lib/rules-source.mjs');
  const neg = [
    j('token', '_hash: 3f2a9c1b7e8d4a6f'), // 201 음성 그대로
    j('token', '_hash=', HEXL),
    j('signing_key', '_id: ', HEXU),
    j('secret', '_id=', HEXL),
    j('secret', '_min: 550e8400-e29b-41d4-a716-446655440000'), // uuid(하이픈)
    j('token', '_max=#ff00aa'), // 색 코드
    j('token', '_color_max: ff00aa77'),
    j('password', '_min: abcdef0123'), // 10자 hex — 무작위형 아님·16자 미만
    j('password', '_max: 0123456789012345678'), // 숫자만
    j('token', '_policy: deadbeefcafe-v2'), // hex 아닌 글자(-·v)
    j('token', '_policy 커밋 3f2a9c1b7e8d4a6f0011aa (fix)'), // 이름=값 아님
  ];
  for (const l of neg) assert.deepEqual(await kvSev(l), [], l);
  const lock = {
    lockfileVersion: 3,
    packages: {
      'node_modules/js-tokens': { version: '4.0.0', resolved: j(HTTPS, 'registry.npmjs.org/js-tokens/-/js-tokens-4.0.0.tgz'), integrity: j('sha512-RdJUflcE3cUzKiMqQgsCu06FPu9UdIJO0beYbPhHN9k6apgJtifcoCtT9bcxOpYBtpD2kCM6Sbzg4CausW', '/PKQ==') },
      'node_modules/design-tokens': { version: '1.0.0', integrity: j('sha1-', HEXL, '0011aabb') },
    },
    dependencies: { 'js-tokens': { version: '4.0.0', integrity: j('sha512-RdJUflcE3cUzKiMqQgsCu06FPu9UdIJO0beYbPhHN9k6apgJtifcoCtT9bcxOpYBtpD2kCM6Sbzg4CausW', '/PKQ==') } },
    meta: { token_hash: HEXL, signing_key_id: HEXU, secret_min: '550e8400-e29b-41d4-a716-446655440000', commit: j('3f2a9c1b7e8d', '4a6f0011aabbccddeeff00112233') },
  };
  assert.deepEqual(jsonC7Hits(JSON.stringify(lock, null, 2)), []);
});

test('C7-SECRET 206 INFO-2: 조상 키가 비밀 묶음 이름(credentials·secrets·apiKeys·api_keys·oauthTokens…)이면 자식 값도 FAIL — 깊이 무관', async () => {
  const { jsonC7Hits } = await import('../lib/rules-source.mjs');
  const cases = {
    credentials: j('{"credentials":{"github":"', RND, '"}}\n'),
    secrets: j('{"secrets":{\n"deploy":\n"', RND, '"}}\n'),
    apiKeys: j('{"svc":{"apiKeys":[{"naver":"', RND, '"}]}}\n'),
    API_KEYS: j('{"API_KEYS":{"a":"', RND, '"}}\n'),
    passwords: j('{"db_passwords":{"main":"', RND, '"}}\n'),
    deep: j('{"credentials":{"a":{"b":[[{"c":{"d":"', RND, '"}}]]}}}\n'),
    tokensRandom: j('{"oauthTokens":{"gh":"', RND, '"}}\n'),
    tokensHex: j('{"tokens":{"gh":"', HEXL, '"}}\n'),
    tokenInTokensUnderCreds: j('{"credentials":{"tokens":{"x":"', HEXL, '"}}}\n'),
    // 209(QA207 LOW-1) — 여러 마디 snake·dot 앞부분
    snakeMulti: j('{"aws_prod_credentials":{"k":"', RND, '"}}\n'),
    SNAKE_MULTI: j('{"AWS_PROD_CREDENTIALS":{"k":"', RND, '"}}\n'),
    dotMulti: j('{"a.b.secrets":{"k":"', RND, '"}}\n'),
    dotApiKeys: j('{"my_app.api_keys":{"k":"', RND, '"}}\n'),
  };
  for (const [k, t] of Object.entries(cases)) assert.ok(jsonC7Hits(t).some((h) => h.severity === 'FAIL'), `${k}: ${JSON.stringify(jsonC7Hits(t))}`);
  // 묶음 아래 짧은 값은 WARN(이름=값 규칙과 같은 등급), 자식 키가 비밀 이름이면 그 판정 하나만(중복 없음).
  assert.deepEqual(jsonC7Hits(j('{"credentials":{"user":"admin', '1234"}}')).map((h) => h.severity), ['WARN']);
  assert.equal(jsonC7Hits(j('{"credentials":{"client', '_secret":"', RND, '"}}')).length, 1);
  // 깊은 중첩(비재귀 순회) 뒤에서도 상속이 유지된다.
  const d = 50000;
  const deep = j('{"credentials":', '['.repeat(d), '"', RND, '"', ']'.repeat(d), '}');
  assert.ok(jsonC7Hits(deep).some((h) => h.severity === 'FAIL'));
  const res = scan(await makeRoot({ source: (s) => { s['docs/design/creds.json'] = cases.secrets; } }));
  assert.ok(c7Of(res, 'docs/design/creds.json', 'FAIL'), JSON.stringify(c7All(res, 'docs/design/creds.json')));
});

test('C7-SECRET 206 INFO-2 음성: 디자인 토큰(tokens 부모)·실트리 docs/design/tokens.json·package-lock 키(js-tokens)·제외 자식 키 → 0', async () => {
  const { jsonC7Hits } = await import('../lib/rules-source.mjs');
  const design = {
    color: { tokens: [{ name: 'bg-000', value: '#ffffff', usage: 'Page ground. 13.6:1 on white.' }, { name: 'shadow-2', value: 'rgba(0,0,0,0.12)', usage: '0 1px 2px' }] },
    type: { tokens: [{ name: 'font-body', value: 'Pretendard Variable', size: '15px/1.6' }, { name: 'motion-200ms', value: 'cubic-bezier(0.2,0,0,1)' }] },
    boundedTokens: ['ai', 'gpt4o-mini-2024'],
  };
  assert.deepEqual(jsonC7Hits(JSON.stringify(design, null, 2)), []);
  const real = readFileSync(resolve(HERE, '..', '..', 'docs', 'design', 'tokens.json'), 'utf8');
  assert.match(real, /"tokens"\s*:/); // 실트리 파일이 실제로 tokens 부모를 가진다(음성 대상 고정)
  assert.deepEqual(jsonC7Hits(real), []);
  // 서비스 계정형 묶음: 경로·URL·_id 이름 끝 자식은 제외(가장 가까운 키로 판정).
  const sa = { credentials: { client_id: HEXL, token_uri: j(HTTPS, 'oauth2.googleapis.com/token'), key_path: '/run/secrets/sa_key_2', api: '${API_KEY}', note: '<CLIENT_SECRET>' } };
  assert.deepEqual(jsonC7Hits(JSON.stringify(sa, null, 2)), []);
  // 묶음 이름 경계: 앞부분 '-'(npm 이름)·뒤 글자 붙음·'/' 키는 묶음 아님.
  for (const k of ['js-tokens', 'node_modules/js-tokens', 'secretsManager', 'credentialsFile2', 'tokensCount']) {
    assert.deepEqual(jsonC7Hits(JSON.stringify({ [k]: { integrity: j('sha512-', RND) } })), [], k);
  }
});

test('C7-SECRET 206 INFO-2: Bearer <토큰>(Authorization 값) — 원문 줄(코드·비코드)·JSON 디코딩 FAIL, 템플릿·자리·산문 0', async () => {
  const { c7LineHits, jsonC7Hits } = await import('../lib/rules-source.mjs');
  const B = j('Bear', 'er ');
  const pos = [j('Authorization: ', B, RND), j('curl -H "Authorization: bear', 'er ', HEXL, '"'), j("headers: { Authorization: '", B, RND, "' }")];
  for (const l of pos) {
    assert.deepEqual(await kvSev(l), ['FAIL'], l);
    assert.ok(c7LineHits(l, true).some((h) => h.severity === 'FAIL'), `code: ${l}`);
  }
  const json = { headers: { Authorization: j(B, RND) } };
  assert.ok(jsonC7Hits(JSON.stringify(json, null, 2)).some((h) => h.severity === 'FAIL'));
  const neg = [j(B, '${accessToken}'), j('`', B, '${t}`'), j(B, '<token>'), j(B, '__SET_ME__'), j('a bear', 'er tokens are issued by the auth server'), j(B, 'your-token-1234567890'), j(B, 'abcdefghijklmnopqrst')];
  neg.push(j(B, '/api/v1/users/profile'), j('GET ', B, '/api/v1/users/profile2 HTTP/1.1'));
  for (const l of neg) {
    assert.deepEqual(await kvSev(l), [], l);
    assert.deepEqual(c7LineHits(l, true), [], `code: ${l}`);
  }
  // 한 줄 Bearer 는 원문 줄·디코딩 줄이 같아 스캐너 FAIL 1건(중복 없음).
  const res = scan(await makeRoot({ source: (s) => { s['docs/design/hdr.json'] = `${JSON.stringify(json)}\n`; s['docs/ops/hdr.md'] = `${pos[0]}\n`; } }));
  assert.equal(c7All(res, 'docs/design/hdr.json').length, 1, JSON.stringify(c7All(res, 'docs/design/hdr.json')));
  assert.ok(c7Of(res, 'docs/ops/hdr.md', 'FAIL'));
});

// ── C7-SECRET 212 — 대문자 env 규칙에도 이름 끝(_FILE·_PATH·_URL…) + 경로·URL 값 제외 ──
test('C7-SECRET 212: 대문자 env KEY=값 — 이름 끝 _FILE·_URL·_PATH + 경로·자격 증명 없는 URL 값은 제외, 무작위 실값·user:pass@·hex 는 FAIL(코드·비코드)', async () => {
  const { c7LineHits } = await import('../lib/rules-source.mjs');
  const neg = [
    j('POSTGRES_PASSWORD', '_FILE=/run/secrets/db_password'),
    j('TOKEN', '_URL=', HTTPS, 'nid.naver.com/oauth2.0/token'),
    j('JWT_SECRET', '_PATH=./secrets/jwt.pem'),
    j('export DB_PASSWORD', '_FILE="/run/secrets/db_password"'),
    j('- API_TOKEN', '_URL=', HTTPS, 'openapi.example.org/v1/token'),
  ];
  for (const l of neg) {
    assert.deepEqual(c7LineHits(l, true), [], `code: ${l}`);
    assert.deepEqual(c7LineHits(l, false), [], `noncode: ${l}`);
  }
  const pos = [
    j('DB_PASSWORD', '=', RND),
    j('X_TOKEN', '_URL=', HTTPS, 'u:p@host.example.org/x'),
    j('X_TOKEN', '_URL=', HTTPS, RND, '@host.example.org/x'),
    j('SECRET', '_FILE=', RND),
    j('API_SECRET', '_FILE="', RND, '"'),
    j('JWT_SECRET', '_PATH=', HEXL),
    j('SECRET', '_FILE=/run/', RND),
    j('SECRET', '_FILE=', HEXU, 'EF'),
    j('X_TOKEN', '_URL=', HTTPS, 'h.example.org/cb?access', '_token=', HEXL), // 213 F1: URL 질의 속 비밀 kv
    j('X_TOKEN', '_URL=', HTTPS, 'h.example.org/cb#secret', '=', HEXL),
    j('X_SECRET', '_FILE=hunter2hunter2hunter2x'), // 213 F3(a): 이름 끝 + 경로·URL·무작위·hex 아닌 일반 실값
    j('X_TOKEN', '_URL=', HTTPS, 'h.example.org/', RND), // 213 F3(b): 평문 URL + 무작위 마디
    j('DB_PASSWORD', '=/run/secrets/db_password'), // 213 F3(c): 이름 끝 없음 + 경로 값
  ];
  for (const l of pos) {
    assert.ok(c7LineHits(l, true).some((h) => h.severity === 'FAIL'), `code: ${l}`);
    assert.ok(c7LineHits(l, false).some((h) => h.severity === 'FAIL'), `noncode: ${l}`);
  }
});

test('C7-SECRET 213 F3: 대문자 이름 YAML 맵·Dockerfile ENV/ARG 형태도 같은 제외 — 경로·평문 URL 0, user:pw@·무작위 값 FAIL(비코드)', async () => {
  const { c7LineHits } = await import('../lib/rules-source.mjs');
  const neg = [
    j('  POSTGRES_PASSWORD', '_FILE: /run/secrets/db_password'),
    j('ENV X_SECRET', '_FILE /run/secrets/x_password'),
    j('ARG X_SECRET', '_FILE=/run/secrets/x_password'),
    j('  X_TOKEN', '_URL: "', HTTPS, 'nid.naver.com/oauth2.0/token"'),
  ];
  for (const l of neg) assert.deepEqual(c7LineHits(l, false), [], l);
  const pos = [
    j('  X_TOKEN', '_URL: "', HTTPS, 'u:pw1@h/x"'),
    j('ENV X_SECRET', '_FILE ', RND),
    j('  X_SECRET', '_FILE: ', RND),
    j('  X_TOKEN', '_URL: ', HTTPS, 'h.example.org/cb?access', '_token=', HEXL),
  ];
  for (const l of pos) assert.ok(c7LineHits(l, false).some((h) => h.severity === 'FAIL'), l);
});

test('C7-SECRET 212 ReDoS: 대문자 env 규칙 10KB 적대 줄 — 줄마다 200ms 안', async () => {
  const { c7LineHits } = await import('../lib/rules-source.mjs');
  const lines = [
    'TOKEN_'.repeat(1700),
    j('TOKEN', '_FILE='.repeat(1700)),
    j('SECRET_FILE=', '/a'.repeat(5000)),
    j('SECRET_URL=', HTTPS, 'a/'.repeat(5000)),
    j('A_PASSWORD_PATH=./', 'x'.repeat(10000)),
    j('A_TOKEN_FILE=/', `${RND}/`.repeat(500)),
  ];
  for (const l of lines) {
    c7LineHits(l, true);
    const t = process.hrtime.bigint();
    c7LineHits(l, true);
    c7LineHits(l, false);
    const ms = Number(process.hrtime.bigint() - t) / 1e6;
    assert.ok(ms < 200, `${l.slice(0, 16)}… ${l.length}자: ${ms.toFixed(1)}ms`);
  }
});

test('C7-SECRET 201 MED-2: JSON 디코딩 단계 음성 — 제외 규칙 그대로·integrity 해시·평범한 키, JSONC(주석) 파일도 디코딩 검사(220)', async () => {
  const { jsonC7Hits } = await import('../lib/rules-source.mjs');
  const clean = {
    lockfileVersion: 3,
    packages: {
      'node_modules/js-tokens': { version: '4.0.0', resolved: j(HTTPS, 'registry.npmjs.org/js-tokens/-/js-tokens-4.0.0.tgz'), integrity: j('sha512-RdJUflcE3cUzKiMqQgsCu06FPu9UdIJO0beYbPhHN9k6apgJtifcoCtT9bcxOpYBtpD2kCM6Sbzg4CausW', '/PKQ==') },
      'node_modules/@tokenizer/token': { version: '0.3.0' },
    },
    oauth: { token_url: j(HTTPS, 'nid.naver.com/oauth2.0/token'), token_audience: 'withsmall-api-v1', secret_path: '/run/secrets/deploy_key_2', client_secret: '<CLIENT_SECRET>', api_key: '${API_KEY}' },
    color: { token: 'primary', tokens: 'brand-500' },
  };
  assert.deepEqual(jsonC7Hits(JSON.stringify(clean, null, 2)), []);
  // 220(Codex night-qa2 C7-2): JSONC(주석·마지막 쉼표)는 걷어 내고 디코딩 검사 — 깨끗하면 [](예전: null 로 디코딩 검사 생략).
  assert.deepEqual(jsonC7Hits('{ // 주석\n "a": 1 }'), []);
  // JSONC 파일: 한 줄 표기는 원문 검사로, 줄바꿈 표기도 이제 디코딩 검사로 FAIL(키 줄 2).
  const res = scan(await makeRoot({ source: (s) => {
    s['docs/design/jsonc-a.json'] = j('// c\n{"', 'client_secret":"', RND, '"}\n');
    s['docs/design/jsonc-b.json'] = j('// c\n{"', 'client_secret":\n"', RND, '"}\n');
  } }));
  assert.ok(c7Of(res, 'docs/design/jsonc-a.json', 'FAIL'));
  const b = c7All(res, 'docs/design/jsonc-b.json');
  assert.ok(b.some((x) => x.severity === 'FAIL' && x.line === 2), JSON.stringify(b));
});

// ── C7 시크릿 — 220(Codex night-qa2 C7 MED 1~6) ──────────────────────────────
const QA2_RND = j('Qa7bCd8eFg9h', 'Jk2mNp4r'); // Codex 재현 입력의 합성 무작위형 값(20자)
const QA2_HUNTER = j('hunter2', 'hunter2', 'hunter2'); // 합성 실값(21자, 경로·URL 아님)

test('C7-SECRET 220 C7-1: 이스케이프 키 1만6천 개 — 키 원문 재검색 없이 선형(1초 안), 이스케이프 키 줄 번호 정확', async () => {
  const { jsonC7Hits } = await import('../lib/rules-source.mjs');
  const doc = (n) => `{${Array(n).fill('"\\u0061":0').join(',')}}`;
  jsonC7Hits(doc(2000)); // 데우기
  const t = process.hrtime.bigint();
  assert.deepEqual(jsonC7Hits(doc(16000)), []);
  const ms = Number(process.hrtime.bigint() - t) / 1e6;
  assert.ok(ms < 1000, `16000 키: ${ms.toFixed(1)}ms(HEAD e21fa8f 약 1만 ms)`);
  // 셋째 줄의 이스케이프 키 → 줄 3, 중복 키 앞값도 제 줄.
  const hits = jsonC7Hits(j('{\n"a":1,\n"\\u0074oken":\n"', RND, '",\n"\\u0074oken":"x"}'));
  assert.ok(hits.some((h) => h.severity === 'FAIL' && h.line === 3), JSON.stringify(hits));
  // BOM 이 있어도 줄 번호는 원문 그대로.
  const bom = jsonC7Hits(j('\uFEFF{\n\n"tok', 'en":"', RND, '"}'));
  assert.ok(bom.some((h) => h.severity === 'FAIL' && h.line === 3), JSON.stringify(bom));
});

test('C7-SECRET 220 C7-2: JSON 문법 오류 — JSONC(주석·마지막 쉼표) 재시도 후 검사, 그래도 실패면 FAIL "JSON 디코딩 검사 불가 — 문법 오류"', async () => {
  const { jsonC7Hits, stripJsonc } = await import('../lib/rules-source.mjs');
  const fails = (text) => jsonC7Hits(text).filter((h) => h.severity === 'FAIL');
  // Codex 재현 입력 그대로(마지막 쉼표) → 디코딩 검사가 돈다(문법 오류 FAIL 이 아니라 시크릿 FAIL).
  const codex = j('{"\\u0074oken":"', QA2_RND, '",}');
  assert.ok(fails(codex).some((h) => h.message.includes('디코딩 값')), JSON.stringify(jsonC7Hits(codex)));
  // 변형: 블록 주석 + 배열 마지막 쉼표 + 문자열 속 // 와 /* 는 보존.
  const jsonc = j('{\n  /* 설정 */ "u": "http://h.test//a/*b*/",\n  "list": [1, 2,],\n  "nested": { "pass', 'word": "', QA2_RND, '", } // 끝\n}\n');
  const hits = fails(jsonc);
  assert.ok(hits.some((h) => h.line === 4 && h.message.includes('디코딩 값')), JSON.stringify(hits));
  assert.equal(stripJsonc(jsonc).length, jsonc.length);
  assert.equal(JSON.parse(stripJsonc(jsonc)).u, 'http://h.test//a/*b*/');
  // 깨끗한 tsconfig 형태 JSONC → [].
  assert.deepEqual(jsonC7Hits('{\n  // c\n  "compilerOptions": { "strict": true, /* x */ "paths": { "@/*": ["src/*"], }, },\n}\n'), []);
  // 고칠 수 없는 문법 오류 → FAIL(줄 null), 메시지 고정 머리.
  for (const bad of ['{"a":', j('{"tok', 'en":"', QA2_RND, '" "b":1}'), '{"a":1} x', '{"a": /* 닫히지 않은 주석 1}']) {
    const h = jsonC7Hits(bad);
    assert.equal(h.length, 1, bad);
    assert.equal(h[0].severity, 'FAIL');
    assert.equal(h[0].line, null);
    assert.ok(h[0].message.startsWith('JSON 디코딩 검사 불가 — 문법 오류'), h[0].message);
  }
  // 스캔: 문법 오류 .json → C7 FAIL, JSONC 깨끗한 파일 → 0.
  const res = scan(await makeRoot({ source: (s) => {
    s['docs/design/broken.json'] = '{"a": 1,, }\n';
    s['docs/design/tsconfig.like.json'] = '{\n  // c\n  "compilerOptions": { "strict": true, },\n}\n';
  } }));
  assert.ok(c7All(res, 'docs/design/broken.json').some((x) => x.severity === 'FAIL' && x.message.startsWith('JSON 디코딩 검사 불가 — 문법 오류')));
  assert.deepEqual(c7All(res, 'docs/design/tsconfig.like.json'), []);
});

test('C7-SECRET 220 C7-3: 경로·주소 이름 끝(_FILE·_PATH·_DIR·_URL·_URI·_ENDPOINT·_HOST)은 값 형태가 맞을 때만 제외 — 네 경로 공통', async () => {
  const { c7LineHits, jsonC7Hits, secretKvHits, secretKvHitsSimple } = await import('../lib/rules-source.mjs');
  const jsonFail = (t) => jsonC7Hits(t).some((h) => h.severity === 'FAIL');
  // Codex 재현 입력 그대로 — 원문·디코딩 모두 FAIL.
  const codex = j('{"client_secret', '_FILE":"', QA2_HUNTER, '"}');
  assert.deepEqual(await kvSev(codex), ['FAIL']);
  assert.ok(jsonFail(codex));
  // 변형: 소문자 kv · JSON 다른 끝 · 대문자 env(코드 파일 경로) · NONCODE YAML.
  for (const name of ['client_secret_path', 'token_dir', 'client_secret_url', 'token_endpoint', 'secret_uri', 'token_host']) {
    assert.deepEqual(await kvSev(j(name, '=', QA2_HUNTER)), ['FAIL'], name);
    assert.ok(jsonFail(j('{"', name, '":"', QA2_HUNTER, '"}')), name);
    assert.deepEqual(secretKvHits(j(name, '=', QA2_HUNTER)), secretKvHitsSimple(j(name, '=', QA2_HUNTER)), name);
  }
  assert.ok(c7LineHits(j('CLIENT_SECRET', '_DIR=', QA2_HUNTER), true).length > 0);
  assert.ok(c7LineHits(j('  CLIENT_SECRET', '_FILE: ', QA2_HUNTER), false).length > 0);
  // 대문자 env(엄격): 경로 끝은 경로 값만 — URL 값이면 제외 안 함 / 주소 끝은 URL 값만 — 경로 값이면 제외 안 함.
  assert.ok(c7LineHits(j('SECRET', '_FILE=', HTTPS, 'h.test/run/secrets/a'), true).length > 0);
  assert.ok(c7LineHits(j('TOKEN', '_URL=/run/secrets/token_url_v2'), true).length > 0);
  // 음성: 값 형태가 맞으면 계속 제외.
  const neg = [
    j('client_secret', '_FILE=/run/secrets/client_secret'),
    j('POSTGRES_PASS', 'WORD_FILE=/run/secrets/postgres_password'),
    j('TOKEN', '_HOST=', HTTPS, 'auth.withsmall.kr'),
    j('token', '_dir: ./var/lib/withsmall/tokens'),
    j('{"secret', '_path":"/run/secrets/deploy_key_2","token_uri":"', HTTPS, 'oauth2.googleapis.com/token"}'),
  ];
  for (const l of neg) {
    assert.deepEqual(c7LineHits(l, false), [], l);
    assert.deepEqual(c7LineHits(l, true), [], l);
  }
  assert.deepEqual(jsonC7Hits(neg[4]), []);
  // 메타데이터 끝은 현재 동작 유지(값 형태 무관 제외 — 남은 사각지대), 긴 hex·무작위형 예외는 그대로.
  assert.deepEqual(await kvSev(j('client_secret', '_min=', QA2_HUNTER)), []);
  assert.deepEqual(await kvSev(j('client_secret', '_min=', QA2_RND)), ['FAIL']);
  assert.deepEqual(await kvSev(j('client_secret', '_min=', HEX64)), ['FAIL']);
});

test('C7-SECRET 220 C7-4: URL 값의 무작위 마디 — URL 이라는 이유만으로 제외하지 않음(kv·JSON·이름 무관)', async () => {
  const { jsonC7Hits, secretKvHits, secretKvHitsSimple } = await import('../lib/rules-source.mjs');
  const jsonFail = (t) => jsonC7Hits(t).some((h) => h.severity === 'FAIL');
  const codex = j('{"TOKEN', '_URL":"', HTTPS, 'h.test/', QA2_RND, '"}');
  assert.deepEqual(await kvSev(codex), ['FAIL']);
  assert.ok(jsonFail(codex));
  const pos = [j('token', '_url: ', HTTPS, 'h.test/', RND, '/cb'), j('tok', 'en=', HTTPS, 'h.test/v1/', QA2_RND)];
  for (const l of pos) {
    assert.deepEqual(await kvSev(l), ['FAIL'], l);
    assert.deepEqual(secretKvHits(l), secretKvHitsSimple(l), l);
  }
  assert.ok(jsonFail(j('{"tok', 'en":"', HTTPS, 'h.test/', QA2_RND, '"}')));
  assert.ok(jsonFail(j('{"credentials":{"github":"', HTTPS, 'h.test/', QA2_RND, '"}}')));
  // 음성: 평문 URL(무작위 마디 없음)은 계속 제외.
  for (const l of [j('token', '_url=', HTTPS, 'nid.naver.com/oauth2.0/token'), j('tok', 'en_uri: ', HTTPS, 'oauth2.googleapis.com/token')]) assert.deepEqual(await kvSev(l), [], l);
  assert.deepEqual(jsonC7Hits(j('{"token', '_url":"', HTTPS, 'nid.naver.com/oauth2.0/token"}')), []);
});

test('C7-SECRET 220 C7-5: Bearer /<긴 hex·무작위형 한 마디> → FAIL, 여러 마디 경로는 계속 제외', async () => {
  const { jsonC7Hits } = await import('../lib/rules-source.mjs');
  const codex = j('{"Authorization":"Bea', 'rer /ab12cd34ef56ab78cd90ef12"}');
  assert.deepEqual(await kvSev(codex), ['FAIL']);
  assert.ok(jsonC7Hits(codex).some((h) => h.severity === 'FAIL'), JSON.stringify(jsonC7Hits(codex)));
  for (const l of [j('Authorization: Bea', 'rer /AB12CD34EF56AB78CD90'), j('auth: bea', 'rer ./0123456789abcdef0'), j('Authorization: Bea', 'rer /', QA2_RND)]) {
    assert.ok((await kvSev(l)).includes('FAIL'), l);
  }
  // 230(Codex night-qa3 C7-3): Bearer 문맥은 토큰 형태 마디(16자+ 글자·숫자)가 있으면 경로여도 토큰 — 예전 음성 '/static/<hex 18자>/app.js' 는 이제 FAIL(아래 230 테스트).
  for (const l of [j('Authorization: Bea', 'rer /api/v1/users/profile'), j('Bea', 'rer /healthcheck-ready')]) {
    assert.deepEqual(await kvSev(l), [], l);
  }
});

test('C7-SECRET 220 C7-6: URL 질의 퍼센트 인코딩 키·값 → 한 번 디코딩 후 검사(중복 없음)', async () => {
  const { c7LineHits, jsonC7Hits, urlQueryKvHits } = await import('../lib/rules-source.mjs');
  const codex = j('url=', HTTPS, 'h.test/?access%5F', 'token=', QA2_RND);
  assert.deepEqual(await kvSev(codex), ['FAIL']);
  const pos = [
    j('cb: ', HTTPS, 'h.test/cb?x=1&ACCESS%5f', 'TOKEN=', QA2_RND),
    j('see ', HTTPS, 'h.test/cb#access_', 'token=%51', 'a7bCd8eFg9hJk2mNp4r&x=1'),
    j('"', HTTPS, 'h.test/?client%5Fsecret=', QA2_RND, '"'),
  ];
  for (const l of pos) assert.deepEqual(await kvSev(l), ['FAIL'], l);
  assert.ok(jsonC7Hits(j('{"cb":"', HTTPS, 'h.test/?access%5f', 'token=', QA2_RND, '"}')).some((h) => h.severity === 'FAIL'));
  // 대문자 env 의 URL 이름 끝 제외도 디코딩한 질의 kv 를 본다.
  assert.ok(c7LineHits(j('TOKEN', '_URL=', HTTPS, 'h.test/cb?access%5F', 'token=', HEX64), true).length > 0);
  // 음성·중복: 값만 인코딩된 원문 쌍은 원문 검사 1건만 · 한글·리다이렉트 URL·자리표시·깨진 인코딩은 0.
  assert.deepEqual(await kvSev(j('u=', HTTPS, 'h.test/?access_', 'token=Qa7b%2B', 'Cd8eFg9hJk2mNp4r')), ['FAIL']);
  for (const l of [
    j('u=', HTTPS, 'h.test/?q=%ED%95%9C%EA%B8%80'),
    j('u=', HTTPS, 'h.test/?redirect_uri=', 'https%3A%2F%2Fh.test%2Fcb'),
    j('u=', HTTPS, 'h.test/?access%5F', 'token=%3Ctoken%3E'),
    j('u=', HTTPS, 'h.test/?access%5', 'token=', QA2_RND),
  ]) {
    assert.deepEqual(await kvSev(l), [], l);
    assert.deepEqual(urlQueryKvHits(l), [], l);
  }
});

// ── 230 — Codex night-qa3 C7 1~5 ─────────────────────────────
//   합성 실값(위반 리터럴 0 — 런타임 조립). 메시지 노출 검사는 각 값의 앞 6자 조각까지 본다.
const QA3_A = j('Qa7bCd8eFg9h', 'Jk2mNp4r'); // Codex 재현 값(20자)
const QA3_B = j('Zx9yWv8uTs7r', 'Qp6oNm5lKj'); // 22자
const QA3_C = j('Mn3bVc4xZl5k', 'Jh6gFd7sAp'); // 22자
const QA3_D = j('gh12ij34kl56', 'mn78op90qr12'); // 소문자+숫자 24자(Bearer)
const leaks = (text, vals = [QA3_A, QA3_B, QA3_C, QA3_D]) => vals.filter((v) => text.includes(v.slice(0, 6)) || text.includes(v.slice(-6)));

test('C7-SECRET 230 C7-1: 문법 오류 진단은 고정 문구 + 줄·열 숫자만(JSON.parse 메시지의 원문 조각 0)', async () => {
  const { jsonC7Hits, jsonSyntaxErrorAt } = await import('../lib/rules-source.mjs');
  // Codex 재현 입력 그대로 + 따옴표 없는 값만 + 줄 여러 개.
  const cases = [
    [j('{"tok', 'en":', QA3_A, '}'), '줄 1 열 10'],
    [QA3_A, '줄 1 열 1'],
    [j('{\n  "a": 1,\n  "pass', 'word": ', QA3_B, '\n}'), '줄 3 열 15'],
    [j('{"a":"', QA3_C, '" "b":1}'), '줄 1 열 '],
  ];
  for (const [text, where] of cases) {
    const h = jsonC7Hits(text);
    assert.equal(h.length, 1, text);
    assert.equal(h[0].severity, 'FAIL');
    assert.ok(h[0].message.startsWith('JSON 디코딩 검사 불가 — 문법 오류'), h[0].message);
    assert.ok(h[0].message.includes(where), h[0].message);
    assert.deepEqual(leaks(h[0].message), [], h[0].message);
  }
  // 위치 검사기 — JSON.parse 와 통과·실패가 같다(조각 조합 대조) · 재귀 없음(깊이 20만).
  const BS = String.fromCharCode(92);
  const parts = ['{', '}', '[', ']', ',', ':', '"a"', j('"', BS, 'u00zz"'), j('"', BS, 'n"'), j('"', BS, 'x"'), '1', '-0', '01', '1.', '1e+2', 'true', 'nul', 'null', ' ', '\n', '"', BS, 'x', '"\t"', '.5'];
  let seed = 230;
  const rnd = (n) => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return (seed >>> 8) % n; };
  let okN = 0;
  for (let i = 0; i < 20000; i++) {
    let s = '';
    for (let k = 0, len = 1 + rnd(10); k < len; k++) s += parts[rnd(parts.length)];
    let ok = true;
    try { JSON.parse(s); } catch { ok = false; }
    assert.equal(jsonSyntaxErrorAt(s) < 0, ok, JSON.stringify(s));
    if (ok) okN++;
  }
  assert.ok(okN > 200, `정상 표본 ${okN}`);
  assert.equal(jsonSyntaxErrorAt('['.repeat(200000)), 200000);
  assert.equal(jsonSyntaxErrorAt(`${'['.repeat(200000)}${']'.repeat(200000)}`), -1);
});

test('C7-SECRET 230 C7-1: 스캐너 전체 — 합성 실값이 어떤 FAIL/WARN 메시지(CLI 사람용·JSON 출력)에도 나오지 않음', async () => {
  const root = await makeRoot({
    source: (s) => {
      // C7 문법 오류(docs JSON) · JSON 키 자체가 토큰인 맵(키 경로) · 시드 폴더 JSON 문법 오류(C0-SEED).
      s['docs/design/leak-syntax.json'] = j('{"tok', 'en":', QA3_A, '}\n');
      // 값의 '=' 를 = 이스케이프로 — 원문 줄 검사는 못 보고 디코딩 단계만 잡아, 키 경로가 메시지에 들어가는 경로를 탄다.
      s['docs/design/leak-keypath.json'] = j('{"map":{"', QA3_B, '":"pass', 'word', String.fromCharCode(92), 'u003d', QA3_C, '"}}\n');
      s['server/seed/leak-broken.json'] = j('[{"id":', QA3_C, '}]\n');
      // C1-FETCH(사용자 정보 토큰) · C2-TRADE(라우트 문자열 질의 속 토큰).
      s['client/src/leak.ts'] = `export const a = () => ${FETCH}('${HTTPS}${QA3_D}@evil.test/x');\nexport const r = '/orders?k=${QA3_A}';\n`;
    },
    seed: (d) => {
      d['curated-products.json'][0].imageAsset = j(HTTPS, 'cdn.test/a.jpg?sig=', QA3_B);
      d['curated-products.json'][0].imageLicense = QA3_C;
    },
  });
  const res = scan(root);
  assert.equal(res.code, 1);
  const rules = new Set(res.json.findings.map((f) => f.rule));
  for (const r of ['C7-SECRET', 'C0-SEED', 'C1-FETCH', 'C2-TRADE', 'C1-SEEDURL', 'C6-IMG']) assert.ok(rules.has(r), `${r} 없음: ${JSON.stringify([...rules])}`);
  // 문법 오류 진단은 줄·열 숫자를 담는다.
  assert.ok(res.json.findings.some((f) => f.file === 'docs/design/leak-syntax.json' && /줄 1 열 10/.test(f.message)), JSON.stringify(c7All(res, 'docs/design/leak-syntax.json')));
  assert.ok(res.json.findings.some((f) => f.rule === 'C0-SEED' && /시드 JSON 파싱 실패\(줄 1 열 \d+\)/.test(f.message)));
  // 키 경로가 비밀 형태면 길이만(디코딩 단계 메시지).
  assert.ok(c7All(res, 'docs/design/leak-keypath.json').some((f) => f.message.includes('JSON 키 ‹가림')), JSON.stringify(c7All(res, 'docs/design/leak-keypath.json')));
  assert.deepEqual(leaks(JSON.stringify(res.json.findings)), [], JSON.stringify(res.json.findings, null, 1));
  // 사람용 CLI 출력(stdout·stderr) 전체.
  const human = spawnSync(process.execPath, [SCANNER, '--root', root, '--now', FIXED_NOW], { encoding: 'utf8' });
  assert.equal(human.status, 1);
  assert.ok(human.stdout.includes('C7-SECRET'), human.stdout);
  assert.deepEqual(leaks(human.stdout + human.stderr), [], human.stdout);
});

// ── 233 — QA231 §3: 산출물 규칙(rules-output)·설정 오류(normalize)·prisma/package/소스 HTML 식별자 메시지 ─────
//   합성 실값 5종(대소문자 20~22자 3종·소문자+숫자 24자·ghp_ 접두형)의 앞뒤 6자 조각이 --json·사람용 stdout·stderr 어디에도 없어야 한다.
//   속성·태그 이름은 파서가 소문자로 바꾸므로 소문자 값(QA3_D)으로 넣는다.
const QA3_G = j('gh', 'p_', 'Ab3dEf5hIj7lMn9pQr1tUv3xYz5bCd7fGh9j');
const leaks233 = (text) => leaks(text, [QA3_A, QA3_B, QA3_C, QA3_D, QA3_G]);
function cliBoth(root) {
  const res = scan(root);
  const human = spawnSync(process.execPath, [SCANNER, '--root', root, '--now', FIXED_NOW], { encoding: 'utf8' });
  return { res, human, all: `${res.stdout}\n${res.stderr}\n${human.stdout}\n${human.stderr}` };
}

test('C7-SECRET 233: 산출물 규칙 메시지(route·sitemap·script src·javascript:/data: href·noopener·link·img·form·data-ws-*·ws-data·카탈로그·C9·DRAFTSRC·TAXON) — 합성 실값 조각 0, 위치·규칙 id 유지', async () => {
  const longJs = j('javascript', ':', FETCH, "('/x?k=", QA3_A, "')"); // 40자 넘김 — 자르기 전에 판정해야 한다
  const draftUrl = j(HTTPS, 'example.org/guide/', QA3_B, '/care-sheet-long-path-over-sixty-characters');
  const ws = {
    v: 2,
    route: { kind: 'TYPE', path: '/x', typeId: QA3_A },
    layer: { kind: 'ITEM', typeId: QA3_B, itemId: QA3_C, productId: QA3_D },
    catalogUrl: '/data/catalog.v1.abcd1234.json',
    data: { requirements: [{ animalTypeId: QA3_A, supplyItemId: QA3_D, searchKeyword: 'k', sourceRefs: [QA3_C], item: { id: QA3_B, alternativeIds: [QA3_G] } }], [QA3_B]: [] },
    sources: [{ url: j('http://h.test/', QA3_C), title: 't', [QA3_D]: 1 }],
    [QA3_A]: { [QA3_C]: KO.best },
  };
  const root = await makeRoot({
    seed: (d) => {
      d['supply-items.json'][1].source = [{ url: draftUrl, title: 'draft guide', accessedAt: '2026-09-30' }];
      d['taxa.json'].push({ ...d['taxa.json'][0], id: QA3_C, ...meta({ contentKind: 'LEGAL', reviewStatus: 'DRAFT', reviewerType: 'AI_DRAFT', verifiedBy: null, verifiedAt: null }) });
    },
    output: (o) => {
      o['index.html'] = page([
        '<main class="ws-page" data-ws-route="HOME">',
        `<script src="${HTTPS}cdn.test/x.js?access_token=${QA3_A}"></script>`,
        `<script src="${HTTPS}cdn.test/${QA3_D}/x.js"></script>`,
        `<a href="${longJs}">x</a>`,
        `<a href="data:text/html,${QA3_B}">x</a>`,
        `<a href="${HTTPS}ext.test/?tok${'en'}=${QA3_A}">x</a>`,
        `<a href="${HTTPS}ext.test/p/${QA3_D}">y</a>`,
        `<img src="${HTTPS}ext.test/${QA3_G}/a.png">`,
        `<form action="${HTTPS}ext.test/?k=${QA3_A}"></form>`,
        `<div data-ws-id="curatedProducts#${QA3_A}"></div>`,
        `<div data-ws-type="${QA3_B}"></div>`,
        `<link rel="stylesheet" href="${HTTPS}ext.test/${QA3_G}.css">`,
        `<link rel="stylesheet" href="${HTTPS}cdn.example/style.css">`,
        `<x${QA3_D} on${QA3_D}="x" data-z="${longJs}"></x${QA3_D}>`,
        `<script type="text/${QA3_D}">1</script>`,
        `<p>${draftUrl} ${QA3_C}</p>`,
        '</main>',
      ].join(''), ws);
      o['privacy/index.html'] = page([
        privacyMain({ user: QA3_A }).replace('</main>', ''),
        `<p>${policySpan(QA3_B, 7)} {{KEN${'NY'}:${QA3_C}}}</p></main>`,
      ].join(''));
      o['sitemap.xml'] = `<?xml version="1.0"?><urlset><url><loc>http://localhost:3001/${QA3_A}</loc></url></urlset>`;
      o['data/catalog.v1.abcd1234.json'] = JSON.stringify({
        v: 1, seedDigest: QA3_G, [QA3_A]: [{ id: 1 }], animalTypes: [{ id: QA3_B, taxonId: QA3_C }], supplyItems: [{ id: 'cage', name: KO.best, [QA3_D]: KO.best }],
      });
    },
    manifest: (dg) => {
      const m = manifestFor(dg, { mode: QA3_A, seedDigest: QA3_B });
      m.routes.push(
        { path: `/${QA3_D}`, file: `${QA3_A}.html`, kind: QA3_C, typeId: QA3_D, itemId: QA3_B, productId: QA3_C, region: QA3_A, indexable: true },
        { path: `/hamster/golden/${QA3_G}`, file: 'index.html', kind: 'TYPE', typeId: 'hamster-golden', layer: { typeId: QA3_A }, indexable: true },
        `route-${QA3_G}`,
      );
      return m;
    },
  });
  const { res, human, all } = cliBoth(root);
  assert.equal(res.code, 1);
  assert.equal(human.status, 1);
  const rules = new Set(res.json.findings.map((f) => f.rule));
  for (const r of ['C3-OUT-ROUTE', 'C8-OUT-SAFE', 'C3-OUT-ID', 'C3-OUT-SRC', 'C9-PRIVACY', 'C3-OUT-DRAFTSRC', 'C3-OUT-TAXON', 'C4-BANNED']) assert.ok(rules.has(r), `${r} 없음: ${JSON.stringify([...rules])}`);
  assert.deepEqual(leaks233(all), [], JSON.stringify(res.json.findings, null, 1));
  // 위치(파일·줄)·규칙 id 는 그대로, 가린 값은 길이만.
  const of = (rule, re) => res.json.findings.filter((f) => f.rule === rule && re.test(f.message));
  assert.ok(of('C8-OUT-SAFE', /^외부·비정상 script src: ‹가림 \d+자›$/).every((f) => f.file === 'client/dist/index.html' && Number.isInteger(f.line)));
  assert.equal(of('C8-OUT-SAFE', /^외부·비정상 script src: ‹가림/).length, 2);
  assert.ok(of('C8-OUT-SAFE', /^위험 href: ‹가림 \d+자›$/).length >= 1, JSON.stringify(res.json.findings));
  assert.ok(of('C3-OUT-ROUTE', /^manifest indexable 밖 URL: ‹가림/).some((f) => f.file === 'sitemap.xml'));
  assert.ok(of('C3-OUT-ROUTE', /^seedDigest 불일치: manifest ‹가림 \d+자› ≠ server\/seed [0-9a-f]{12}…$/).length === 1, JSON.stringify(res.json.findings));
  assert.ok(of('C9-PRIVACY', /페이지 "‹가림 \d+자›" ≠ policy\.ts 365/).length === 1, JSON.stringify(res.json.findings));
  // 비밀 형태가 아닌 일반 URL 은 그대로 보인다(safeLabel 이 가른다).
  assert.ok(of('C8-OUT-SAFE', /^외부 <link href>: https:\/\/cdn\.example\/style\.css$/).length === 1, JSON.stringify(res.json.findings));
});

test('C7-SECRET 233: manifest 파싱 실패 — JSON.parse 메시지 대신 줄·열 숫자만', async () => {
  for (const [body, where] of [
    [j('{"v":1,"tok', 'en":', QA3_A, '}'), '줄 1 열 16'],
    [j('{"v":1,"routes":[', QA3_B, ']}'), '줄 1 열 18'],
    [j('{"v":1,\n"x":', QA3_D, '}'), '줄 2 열 5'],
    [j('{"v":1,"x":"', QA3_G, '" "y":1}'), '줄 1 열 '],
  ]) {
    const root = await makeRoot({ output: noop, manifest: () => null });
    writeTree(root, { 'client/dist/prerender-manifest.json': body });
    const { res, all } = cliBoth(root);
    expectFail(res, 'C3-OUT-ROUTE');
    const f = res.json.findings.filter((x) => x.rule === 'C3-OUT-ROUTE' && x.file === 'prerender-manifest.json');
    assert.ok(f.some((x) => x.message.startsWith('manifest 파싱 실패(JSON 문법 오류 ') && x.message.includes(where)), JSON.stringify(f));
    assert.deepEqual(leaks233(all), [], all);
  }
});

test('C7-SECRET 233: banned-words CONFIG ERROR(normalize) — JSON 문법 오류는 줄·열, 정규식 오류는 V8 고정 사유만(패턴 원문 0)', async () => {
  const cases = [
    [j('{"v":1,"banned":[', QA3_A, ']}'), /파싱 실패\(JSON 문법 오류 줄 1 열 18\)/],
    [j('{"v":1,"tok', 'en":', QA3_B, '}'), /파싱 실패\(JSON 문법 오류 줄 1 열 16\)/],
    [j('{"v":1,"banned":["', QA3_C, '" "x"]}'), /파싱 실패\(JSON 문법 오류 줄 1 열 /],
    [JSON.stringify({ v: 1, banned: [{ term: 'x', pattern: j('(', QA3_A) }] }), /banned\[0\] 정규식 오류\(Unterminated group\)/],
    [JSON.stringify({ v: 1, banned: [{ term: 'x', pattern: 'a' }], stems: [{ term: 'y', pattern: j('[z-a', QA3_G, ']') }] }), /stems\[0\] 정규식 오류\(Range out of order in character class\)/],
    [JSON.stringify({ v: 1, banned: [{ term: 'x', pattern: j(QA3_D, ': ', QA3_B, '[') }] }), /banned\[0\] 정규식 오류\(Unterminated character class\)/],
  ];
  for (const [body, re] of cases) {
    const root = await makeRoot({ source: (s) => { s['server/src/seed/banned-words.json'] = body; } });
    const { res, human, all } = cliBoth(root);
    assert.equal(res.code, 2, res.stderr);
    assert.equal(human.status, 2);
    assert.match(res.stderr, re);
    assert.deepEqual(leaks233(all), [], all);
  }
});

test('C7-SECRET 233: prisma 모델·컬럼, package.json 의존성, 소스 HTML 태그·속성 이름 — 식별자도 safeLabel', async () => {
  const root = await makeRoot({
    source: (s) => {
      s['server/prisma/schema.prisma'] = `${s['server/prisma/schema.prisma']}\nmodel Payment${QA3_A} {\n  id String @id\n  price${QA3_B} Int\n  x${QA3_C}Lat Float\n}\n`;
      s['client/package.json'] = JSON.stringify({ name: 'c', dependencies: { react: '^18', [`@playwright/${QA3_D}`]: '1' }, devDependencies: { jsdom: '^29' } });
      s['client/index.html'] = `<!doctype html><html><body><x${QA3_D} on${QA3_D}="x" data-${QA3_D}="javascript:void(0)"></x${QA3_D}></body></html>\n`;
    },
  });
  const { res, all } = cliBoth(root);
  for (const r of ['C2-TRADE', 'C2-PRICE', 'C5-GEO', 'C1-LIB', 'C8-SRC-SAFE']) expectFail(res, r);
  const pr = res.json.findings.filter((f) => f.file === 'server/prisma/schema.prisma');
  assert.ok(pr.some((f) => f.rule === 'C2-TRADE' && /^거래·분양·결제 모델: ‹가림 \d+자›$/.test(f.message) && Number.isInteger(f.line)), JSON.stringify(pr));
  assert.deepEqual(leaks233(all), [], all);
});

test('C7-SECRET 230: safeLabel·redactMessage — 비밀 형태 값은 길이만, 일반 식별자는 그대로', async () => {
  const { safeLabel, redactMessage } = await import('../lib/rules-source.mjs');
  assert.equal(safeLabel(QA3_A), `‹가림 ${QA3_A.length}자›`);
  assert.equal(safeLabel(j('map.', QA3_B)), `‹가림 ${QA3_B.length + 4}자›`);
  assert.equal(safeLabel(j('tok', 'en=abc12345XY')), '‹가림 16자›'); // C7 kv 규칙에 걸리는 짧은 값(WARN 형태)
  for (const ok of ['cp-001', 'compilerOptions.paths', 'golden-hamster-wheel-30cm', 'ACTIVE', 'CC_BY']) assert.equal(safeLabel(ok), ok);
  assert.equal(safeLabel('x'.repeat(121)), '‹생략 121자›');
  assert.equal(redactMessage('하드코딩 시크릿 키=값(소문자·JSON 키 이름, 16자 이상)'), '하드코딩 시크릿 키=값(소문자·JSON 키 이름, 16자 이상)');
  assert.ok(!redactMessage(j('x — pass', 'word=', QA3_A)).includes(QA3_A.slice(0, 6)));
});

test('C7-SECRET 230 C7-2: 비ASCII·잘못된·이중 퍼센트 인코딩 질의 값 → 디코딩 후 FAIL(원문·JSON·대문자 env URL 끝)', async () => {
  const { c7LineHits, jsonC7Hits, urlQueryKvHits } = await import('../lib/rules-source.mjs');
  const jsonFail = (t) => jsonC7Hits(t).some((h) => h.severity === 'FAIL');
  const codex = j('u=', HTTPS, 'h.test/?pass%77', 'ord=%ED%95%9C', QA3_A);
  assert.deepEqual(await kvSev(codex), ['FAIL']);
  assert.deepEqual(urlQueryKvHits(codex), ['FAIL']);
  assert.ok(jsonFail(JSON.stringify({ u: codex })));
  const pos = [
    j('u=', HTTPS, 'h.test/?pass%77', 'ord=%ed%95%9c', QA3_A), // 소문자 hex
    j('u=', HTTPS, 'h.test/?pass', 'word=%FF', QA3_A), // 잘못된 바이트 선두(U+FFFD — % 시작 제외에 다시 걸리지 않음)
    j('u=', HTTPS, 'h.test/?pass', 'word=%ED%95', QA3_A), // 잘린 3바이트 시퀀스
    j('u=', HTTPS, 'h.test/?pass', 'word=%F0%9F%90%B9', QA3_A), // 4바이트
    j('u=', HTTPS, 'h.test/?pass%2577', 'ord=', QA3_A), // 이중 인코딩 키
    j('u=', HTTPS, 'h.test/?pass', 'word=%25ED%2595%259C', QA3_A), // 이중 인코딩 값 선두
    j('see ', HTTPS, 'h.test/cb#pass%77', 'ord=%ED%95%9C', QA3_A, '&x=1'), // 프래그먼트
  ];
  for (const l of pos) {
    assert.deepEqual(await kvSev(l), ['FAIL'], l);
    assert.ok(jsonFail(JSON.stringify({ u: l })), l);
  }
  assert.ok(c7LineHits(j('TOKEN', '_URL=', HTTPS, 'h.test/cb?pass%77', 'ord=%ED%95%9C', QA3_A), true).length > 0);
  // 음성: 한글 질의·자리표시·비밀 아닌 키·과잉 표현(%C0%AF)·서로게이트(%ED%A0%80) 단독 값.
  for (const l of [
    j('u=', HTTPS, 'h.test/?q=%ED%95%9C%EA%B8%80'),
    j('u=', HTTPS, 'h.test/?access%5F', 'token=%3Ctoken%3E'),
    j('u=', HTTPS, 'h.test/?q=%ED%95%9C', QA3_A),
    j('u=', HTTPS, 'h.test/?pass', 'word=%C0%AF%ED%A0%80'),
  ]) {
    assert.deepEqual(await kvSev(l), [], l);
    assert.deepEqual(urlQueryKvHits(l), [], l);
  }
});

test('C7-SECRET 230 C7-2 성능: 퍼센트 디코더 최악 모양 ×2 4단계 — 줄 길이에 비례(예외 없음)', async () => {
  const { c7LineHits } = await import('../lib/rules-source.mjs');
  const shapes = [
    (n) => j('u=', HTTPS, 'h.test/?', 'k%=v%&'.repeat(n)),
    (n) => j('u=', HTTPS, 'h.test/?', j('pass', 'word=%FF', QA3_A, '&').repeat(n)),
    (n) => j('u=', HTTPS, 'h.test/?pass', 'word=', '%C3'.repeat(n * 3)),
    (n) => j('u=', HTTPS, 'h.test/?pass', 'word=', '%ED%95%9C'.repeat(n)),
  ];
  for (const mk of shapes) {
    const ms = [2000, 4000, 8000, 16000].map((n) => {
      const l = mk(n);
      c7LineHits(l, false);
      const t = process.hrtime.bigint();
      c7LineHits(l, false);
      return Number(process.hrtime.bigint() - t) / 1e6;
    });
    // 제곱이면 16000 단계가 2000 단계의 64배 — 선형 상한(8배)에 잡음 여유를 둔 절대 상한.
    assert.ok(ms[3] < 1500, `${mk(1).slice(0, 40)}: ${ms.map((x) => x.toFixed(1)).join('/')}ms`);
  }
});

test('C7-SECRET 230 C7-3: Bearer 비hex `/…` 토큰 → FAIL(원문·JSON·코드), API 경로는 계속 제외', async () => {
  const { c7LineHits, jsonC7Hits } = await import('../lib/rules-source.mjs');
  const codex = j('{"Authorization":"Bea', 'rer /', QA3_D, '"}');
  assert.deepEqual(await kvSev(codex), ['FAIL']);
  assert.ok(jsonC7Hits(codex).some((h) => h.severity === 'FAIL'));
  const pos = [
    j('Authorization: Bea', 'rer /ab12cd34ef56ab78cd90ef12/ab'), // Codex 두 번째 재현
    j('Authorization: Bea', 'rer /Qa7bCd8e/Fg9hJk2m/Np4rXy12'), // 짧은 마디로 쪼갠 대·소·숫 토큰
    j('Authorization: Bea', 'rer ./', QA3_D),
    j('Authorization: Bea', 'rer ~/', QA3_D),
    j('authorization: bea', 'rer /', QA3_D),
    j('Authorization: Bea', 'rer /static/0123456789abcdef01/app.js'), // 220 음성 → 230 양성(토큰 형태 마디)
  ];
  for (const l of pos) {
    assert.deepEqual(await kvSev(l), ['FAIL'], l);
    assert.ok(c7LineHits(l, true).length > 0, l);
  }
  for (const l of [j('Authorization: Bea', 'rer /api/v1/users/profile'), j('Bea', 'rer /healthcheck-ready'), j('Bea', 'rer /oauth2/v2/token/refresh')]) {
    assert.deepEqual(await kvSev(l), [], l);
    assert.deepEqual(c7LineHits(l, true), [], l);
  }
});

test('C7-SECRET 230 C7-4: 경로 이름 끝(_file·_path·_dir)의 접두 없는 상대 경로는 제외 — 우회(토큰형 마디·일반 이름·주소 끝)는 FAIL', async () => {
  const { c7LineHits, jsonC7Hits, secretKvHits, secretKvHitsSimple } = await import('../lib/rules-source.mjs');
  const neg = [
    j('{"client_secret', '_file":"config/secret-v2.txt"}'), // Codex 재현
    j('client_secret', '_file=config/secret-v2.txt'),
    j('token', '_path: keys/550e8400-e29b-41d4-a716-446655440000.json'),
    j('{"secret', '_dir":"var/lib/withsmall2"}'), // 확장자 없음 + 마디 3개
    j('CLIENT_SECRET', '_FILE=config/secret-v2.txt'),
    j('  CLIENT_SECRET', '_FILE: config/secret-v2.txt'),
    j('ENV CLIENT_SECRET', '_FILE=config/secret-v2.txt'),
  ];
  for (const l of neg) {
    assert.deepEqual(c7LineHits(l, false), [], l);
    assert.deepEqual(c7LineHits(l, true), [], l);
    assert.deepEqual(secretKvHits(l), secretKvHitsSimple(l), l);
  }
  assert.deepEqual(jsonC7Hits(neg[0]), []);
  assert.deepEqual(jsonC7Hits(neg[3]), []);
  // 예외를 우회 통로로: 값이 상대 경로 모양이어도 토큰형 마디·조각이면 FAIL / 경로 끝이 아닌 이름은 넓히지 않음.
  const pos = [
    j('{"client_secret', '_file":"', QA3_A, '/x.txt"}'), // 무작위 마디
    j('{"client_secret', '_file":"', QA3_D, '/a.txt"}'), // 소문자+숫자 24자
    j('{"token', '_path":"abcdef0123456789abcd/x.json"}'), // hex 마디
    j('{"pass', 'word_file":"', QA2_HUNTER, '/x.txt"}'), // 글자+숫자 12자 이상 조각
    j('{"secret', '_dir":"abc123/def456ghi"}'), // 확장자 없음 + 마디 2개(경로 형태 아님)
    j('{"client', '_secret":"config/secret-v2.txt"}'), // 일반 비밀 이름 — 제외 안 넓힘
    j('{"token', '_url":"config/secret-v2.txt"}'), // 주소 끝 — URL 값만 제외
  ];
  for (const l of pos) {
    assert.deepEqual(await kvSev(l), ['FAIL'], l);
    assert.ok(jsonC7Hits(l).some((h) => h.severity === 'FAIL'), l);
    assert.deepEqual(secretKvHits(l), secretKvHitsSimple(l), l);
  }
  assert.ok(c7LineHits(j('CLIENT_SECRET', '_FILE=', QA2_HUNTER, '/x.txt'), true).length > 0);
  assert.ok(c7LineHits(j('CLIENT_SECRET=config/secret-v2.txt'), true).length > 0);
  // 같은 런 안 후보 반복(질의 속 secret_file=…&) — 상대 경로 판정이 줄 길이에 비례.
  for (const n of [4000, 16000]) {
    const l = j('u=', HTTPS, 'h.test/?', j('secret', '_file=a/b.txt&').repeat(n));
    c7LineHits(l, false);
    const t = process.hrtime.bigint();
    c7LineHits(l, false);
    assert.ok(Number(process.hrtime.bigint() - t) / 1e6 < 1000, `${n}`);
  }
});

test('C7-SECRET 230 C7-5: 닫히지 않은 블록 주석 → 문법 오류 FAIL(조용히 0 아님), 닫힌 주석은 그대로 걷어 냄', async () => {
  const { jsonC7Hits, stripJsonc } = await import('../lib/rules-source.mjs');
  for (const bad of ['{"safe":0} /*', '{"safe":0} /* x', '{"a":1 /* c */} /*', '/*', j('{"a":1}\n/* ', QA3_A)]) {
    const h = jsonC7Hits(bad);
    assert.equal(h.length, 1, bad);
    assert.equal(h[0].severity, 'FAIL', bad);
    assert.ok(h[0].message.startsWith('JSON 디코딩 검사 불가 — 문법 오류'), h[0].message);
    assert.deepEqual(leaks(h[0].message), []);
  }
  assert.deepEqual(jsonC7Hits('{"safe":0} /* 닫힘 */'), []);
  assert.equal(stripJsonc('{"a":1} /* x').length, '{"a":1} /* x'.length);
  // 미종결 주석 반복 최악 모양 — 첫 미종결에서 멈춘다(선형).
  const big = j('{"a":1} ', '/*'.repeat(200000));
  const t = process.hrtime.bigint();
  assert.equal(jsonC7Hits(big)[0].severity, 'FAIL');
  assert.ok(Number(process.hrtime.bigint() - t) / 1e6 < 1000);
});

test('C7-SECRET 201 MED-3: 제외 값이 겹치는 긴 한 줄(83,200자·200,000자) — 200ms 안, 질의 속 access_token 재탐색은 유지', async () => {
  const { c7LineHits, secretKvHits } = await import('../lib/rules-source.mjs');
  const unit = j('token', '_url=', HTTPS, 'a.test/?');
  const inputs = [unit.repeat(3200), unit.repeat(Math.ceil(200000 / unit.length)), j('access', '_token=', HTTPS, 'a.test/').repeat(6000)];
  assert.equal(inputs[0].length, 83200);
  for (const line of inputs) {
    c7LineHits(line, false); // 데우기(JIT) — 측정은 두 번째
    const t = process.hrtime.bigint();
    const hits = c7LineHits(line, false);
    const ms = Number(process.hrtime.bigint() - t) / 1e6;
    assert.ok(ms < 200, `${line.length}자: ${ms.toFixed(1)}ms`);
    assert.deepEqual(hits, [], `${line.length}자`);
  }
  // 같은 긴 줄 끝의 질의 토큰은 잡는다(되돌림 없이 값 안을 이어서 찾는다).
  const tail = j(unit.repeat(3200), 'cb?access', '_token=', HEX64);
  const t = process.hrtime.bigint();
  assert.deepEqual(secretKvHits(tail), ['FAIL']);
  assert.ok(Number(process.hrtime.bigint() - t) / 1e6 < 200);
  assert.deepEqual(secretKvHits(j('token', '_url=', HTTPS, 'h/cb?access', '_token=', HEX64)), ['FAIL']);
});

test('C7-SECRET 201 MED-3: 한 번 순회(secretKvHits)와 원형(secretKvHitsSimple) 결과가 같다 — 조각 조합 무작위 대조', async () => {
  const { secretKvHits, secretKvHitsSimple } = await import('../lib/rules-source.mjs');
  const parts = [
    j('token', '_url='), j('access', '_token='), j('client', '_secret: '), j('token', '_id='), j('api', '_key="'), j('pass', 'word_file='), 'x', ' ', '/', './', '../', '~/', '?', '&', '#', '@', ':', '"', ',',
    HTTPS, j('ssh', '://'), 'a.test', RND, HEX64, 'abc123', 'run/secrets', 'Ab3dEf9h', '12Kx7Yz34', 'example', '$X', '{y}', '%z',
    // 206: 긴 hex 이름 끝 제외 뒤집기(_min·_max)와 hex 가 자연스러운 이름 끝(_hash·_id) 유지도 같은 결과인지 대조.
    j('secret', '_min='), j('token', '_max: '), j('token', '_hash='), HEXL, HEXL.toUpperCase(), 'abcdef0123',
  ];
  let seed = 201;
  const rnd = (n) => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return (seed >>> 8) % n; }; // 32비트 정수 LCG(배정밀도 넘침 없음)
  const tally = { FAIL: 0, WARN: 0 };
  for (let i = 0; i < 4000; i++) {
    let line = '';
    const len = 1 + rnd(14);
    for (let k = 0; k < len; k++) line += parts[rnd(parts.length)];
    const got = secretKvHits(line);
    assert.deepEqual(got, secretKvHitsSimple(line), JSON.stringify(line));
    for (const s of got) tally[s]++;
  }
  // 대조가 빈 결과끼리만 비교하지 않음을 고정(생성기 퇴화 방지).
  assert.ok(tally.FAIL > 100 && tally.WARN > 10, JSON.stringify(tally));
});

// ── C8 산출물 안전 ──────────────────────────────────────────
test('C8-OUT-SAFE: 외부 script src', async () => {
  const res = scan(await makeRoot({ output: (o) => { o['index.html'] = o['index.html'].replace('</body>', j('<script src="', HTTPS, 'cdn.x/y.js"></script></body>')); } }));
  expectFail(res, 'C8-OUT-SAFE');
});

test('C8-OUT-SAFE: 프로토콜 상대 script src(//host)', async () => {
  const res = scan(await makeRoot({ output: (o) => { o['index.html'] = o['index.html'].replace('</body>', '<script src="//evil/x.js"></script></body>'); } }));
  expectFail(res, 'C8-OUT-SAFE');
});

test('C8-OUT-SAFE: 같은 오리진 비모듈 script src(/registerSW.js)는 통과', async () => {
  const res = scan(await makeRoot({ output: (o) => { o['index.html'] = o['index.html'].replace('</body>', '<script defer src="/registerSW.js"></script></body>'); } }));
  expectClean(res);
});

test('C8-OUT-SAFE: 인라인 JS', async () => {
  const res = scan(await makeRoot({ output: (o) => { o['index.html'] = o['index.html'].replace('</body>', '<script>alert(1)</script></body>'); } }));
  expectFail(res, 'C8-OUT-SAFE');
});

test('C8-OUT-SAFE: JSON 블록 속 </', async () => {
  const res = scan(await makeRoot({ output: (o) => { o['index.html'] = o['index.html'].replace('"data":{', '"x":"</b>","data":{'); } }));
  expectFail(res, 'C8-OUT-SAFE');
});

test('C8-OUT-SAFE: iframe·외부 link·noopener 없는 외부 a', async () => {
  for (const add of [
    '<iframe src="/x"></iframe>',
    j('<link rel="stylesheet" href="', HTTPS, 'cdn.x/a.css">'),
    j('<a href="', HTTPS, 'shop.ex/p">x</a>'),
  ]) {
    const res = scan(await makeRoot({ output: (o) => { o['index.html'] = o['index.html'].replace('</main>', `${add}</main>`); } }));
    expectFail(res, 'C8-OUT-SAFE');
  }
});

test('C8-OUT-SAFE: manifest.indexable≠true 인데 robots 허용', async () => {
  const res = scan(await makeRoot({ output: (o) => { o['robots.txt'] = 'User-agent: *\nAllow: /\n'; } }));
  expectFail(res, 'C8-OUT-SAFE');
});

test('C8-OUT-SAFE: manifest.indexable=true 면 robots 허용 가능', async () => {
  const res = scan(await makeRoot({
    output: (o) => { o['robots.txt'] = 'User-agent: *\nAllow: /\n'; },
    manifest: (dg) => manifestFor(dg, { indexable: true }),
  }));
  expectClean(res);
});

// ── 정규화 단위(§6-1) ───────────────────────────────────────
test('normalize: spaced/stripped 절차와 판정', async () => {
  const { normalizeLintText, compileBannedWords, lintText } = await import('../lib/normalize.mjs');
  const bw = compileBannedWords(BANNED_WORDS);
  assert.equal(normalizeLintText(j('a­', 'b​ c\t\n d'), 'spaced'), 'ab c d');
  assert.equal(normalizeLintText('a b  c', 'stripped'), 'abc');
  assert.deepEqual(lintText(KO.safe.normalize('NFD'), bw).map((h) => h.rule), ['L01']);
  assert.deepEqual(lintText(j(KO.expertN, '４명'), bw).map((h) => h.rule), ['L01']);
  assert.deepEqual(lintText(j('가', KO.purchase[0], ' ', KO.purchase[1], '장'), bw).map((h) => h.rule), ['L06']);
  assert.deepEqual(lintText(j(KO.safeStem, '·세척'), bw).map((h) => h.rule), ['L02']);
  assert.deepEqual(lintText('깨끗', bw), []);
  // memo: same text twice gives equal results, and editing a returned list does not change later ones
  const first = lintText(KO.safe, bw);
  const expected = structuredClone(first);
  first[0].term = 'x';
  first.push({});
  assert.deepEqual(lintText(KO.safe, bw), expected);
});

test('실트리 소스 파일이 존재하면 테스트 픽스처와 무관하게 읽힌다(스모크)', () => {
  assert.ok(existsSync(SCANNER));
  assert.ok(readFileSync(SCANNER, 'utf8').length > 0);
});

// ── B3-4(R5): 위치·웹 저장소·쿠키·인라인 실행·서버 쿠키 발급 ───────────────
const GEO = j('geo', 'location');
const LS = j('local', 'Storage');
const SS = j('session', 'Storage');
const DOC_COOKIE = j('document.', 'cookie');
const JS_URL = j('java', 'script:');
const SET_COOKIE = j('Set-', 'Cookie');

/** 소스 한 파일 주입 → 해당 규칙 FAIL. */
async function failsWith(rule, file, text) {
  expectFail(scan(await makeRoot({ source: (s) => { s[file] = text; } })), rule);
}
/** 소스 한 파일 주입 → 해당 규칙 없음. */
async function cleanOf(rule, file, text) {
  const res = scan(await makeRoot({ source: (s) => { s[file] = text; } }));
  assert.ok(!rulesOf(res, 'FAIL').includes(rule), `${file}: ${JSON.stringify(res.json?.findings)}`);
}

test('C5-GEO: navigator.geolocation 은 client/src 어디서나(지도 폴더·테스트 포함) 실패, 키 접근 우회도', async () => {
  const use = j('export const g = () => navigator.', GEO, '.getCurrentPosition(() => {});\n');
  for (const f of ['client/src/vet/useRegion.ts', 'client/src/map/useDefaultRegion.ts', 'client/src/vet/useRegion.test.ts']) await failsWith('C5-GEO', f, use);
  await failsWith('C5-GEO', 'client/src/vet/a.ts', j("export const g = navigator['", GEO, "'];\n"));
  await failsWith('C5-GEO', 'client/src/vet/b.ts', 'export const w = (n) => n.watchPosition(() => {});\n');
  await cleanOf('C5-GEO', 'client/src/vet/c.ts', j('// ', GEO, ' 는 쓰지 않는다(D14)\nexport const x = 1;\n'));
});

test('C9-STORAGE: localStorage·sessionStorage 는 lib/storage.ts 만(테스트 예외), 키 접근 우회도', async () => {
  await failsWith('C9-STORAGE', 'client/src/home/x.ts', j("export const f = () => ", LS, ".setItem('a', 'b');\n"));
  await failsWith('C9-STORAGE', 'client/src/home/y.ts', j('export const f = () => ', SS, '.clear();\n'));
  await failsWith('C9-STORAGE', 'client/src/home/z.tsx', j("export const s = window['", LS, "'];\n"));
  await cleanOf('C9-STORAGE', 'client/src/lib/storage.ts', j("export const read = (k) => window.", LS, '.getItem(k);\n'));
  await cleanOf('C9-STORAGE', 'client/src/home/x.test.ts', j('beforeEach(() => ', LS, '.clear());\n'));
  await cleanOf('C9-STORAGE', 'client/src/home/w.ts', j('// 기본 = 브라우저 ', LS, '\nexport const w = 1;\n'));
});

test('C9-STORAGE: document.cookie·cookieStore 는 client/src 전체(테스트 포함) 실패', async () => {
  await failsWith('C9-STORAGE', 'client/src/save/sid.ts', j("export const sid = () => ", DOC_COOKIE, ";\n"));
  await failsWith('C9-STORAGE', 'client/src/save/sid.test.ts', j("it('x', () => { ", DOC_COOKIE, " = 'a=b'; });\n"));
  await failsWith('C9-STORAGE', 'client/src/save/k.ts', "export const k = document['cookie'];\n");
  await failsWith('C9-STORAGE', 'client/src/save/c.ts', 'export const c = () => cookieStore.get("ws_sid");\n');
});

test('C8-SRC-SAFE: 클라 소스의 javascript: URL·on*= 마크업·문자열 핸들러 → 실패, 테스트·정상 JSX 핸들러 → 통과', async () => {
  await failsWith('C8-SRC-SAFE', 'client/src/home/A.tsx', j("export const A = () => <a href=\"", JS_URL, "void(0)\">x</a>;\n"));
  await failsWith('C8-SRC-SAFE', 'client/src/home/b.ts', j("export const h = '", JS_URL, "alert(1)';\n"));
  await failsWith('C8-SRC-SAFE', 'client/src/home/c.ts', "export const m = '<img src=x onerror=alert(1)>';\n");
  await failsWith('C8-SRC-SAFE', 'client/src/home/d.ts', "export const f = (el) => el.setAttribute('onclick', 'go()');\n");
  await failsWith('C8-SRC-SAFE', 'client/src/home/e.ts', "export const f = (el) => { el.onclick = 'go()'; };\n");
  await failsWith('C8-SRC-SAFE', 'client/src/home/F.tsx', 'export const F = () => <button onClick="go()">x</button>;\n');
  await cleanOf('C8-SRC-SAFE', 'client/src/home/G.tsx', 'export const G = ({ go }) => <button onClick={go}>x</button>;\n');
  await cleanOf('C8-SRC-SAFE', 'client/src/home/h.ts', "export const f = (o) => { o.ongoing = 'yes'; };\n");
  await cleanOf('C8-SRC-SAFE', 'client/src/home/i.test.ts', j("const hostile = ['", JS_URL, "alert(1)'];\n"));
});

test('C8-SRC-SAFE: client/index.html 의 on*= 속성·javascript: 값(공백·탭 우회 포함) → 실패', async () => {
  for (const html of [
    '<!doctype html><html><body onload="go()"><div id="root"></div></body></html>',
    j('<!doctype html><html><body><a href="java\tscript:go()">x</a></body></html>'),
    j('<!doctype html><html><body><a href=" ', JS_URL, 'go()">x</a></body></html>'),
  ]) await failsWith('C8-SRC-SAFE', 'client/index.html', html);
  await cleanOf('C8-SRC-SAFE', 'client/index.html', '<!doctype html><html><body><div id="root"></div><script type="module" src="/src/main.tsx"></script></body></html>');
});

test('C8-OUT-SAFE: 산출물 on*= 속성·javascript:/vbscript: 값(엔티티·탭 우회 포함) → 실패', async () => {
  for (const add of [
    '<button onclick="go()">x</button>',
    '<img src="/a.png" onerror="go()">',
    j('<form action="', JS_URL, 'go()"></form>'),
    '<a href="&#106;avascript:go()">x</a>',
    '<a href="java&#9;script:go()">x</a>',
    '<a href="vbscript:go">x</a>',
  ]) {
    const res = scan(await makeRoot({ output: (o) => { o['index.html'] = o['index.html'].replace('</footer>', `</footer>${add}`); } }));
    expectFail(res, 'C8-OUT-SAFE');
  }
});

test('C9-COOKIE: 서버 쿠키 발급은 save/magic.routes.ts·auth/auth.routes.ts 만, 속성 직렬화는 save/cookie.ts·auth/auth.routes.ts 만', async () => {
  const emit = j("export const f = (res) => res.setHeader('", SET_COOKIE, "', 'a=b');\n");
  // 직렬화 파일(cookie.ts)은 정상 템플릿(ser)과 함께 넣어 플래그 규칙이 아닌 발급 규칙으로 실패함을 본다.
  const ser = "export const c = (v, secure) => `ws_x=${v}; Max-Age=60; Path=/; HttpOnly; SameSite=Lax${secure ? '; Secure' : ''}`;\n";
  for (const [f, text] of [['server/src/app.ts', emit], ['server/src/save/session.ts', emit], ['server/src/save/cookie.ts', ser + emit]]) await failsWith('C9-COOKIE', f, text);
  await failsWith('C9-COOKIE', 'server/src/reaction/routes.ts', "export const f = (res) => res.cookie('rk', 'x');\n");
  await failsWith('C9-COOKIE', 'server/src/vet/x.ts', "export const f = (res) => res.clearCookie('ws_sid');\n");
  for (const f of ['server/src/save/session.ts', 'server/src/app.ts']) await failsWith('C9-COOKIE', f, ser);
  await cleanOf('C9-COOKIE', 'server/src/save/magic.routes.ts', emit);
  await cleanOf('C9-COOKIE', 'server/src/auth/auth.routes.ts', ser + emit);
  for (const f of ['server/src/save/cookie.ts', 'server/src/auth/auth.routes.ts']) await cleanOf('C9-COOKIE', f, ser);
  await cleanOf('C9-COOKIE', 'server/src/__tests__/save.magic.test.ts', emit + ser);
  await cleanOf('C9-COOKIE', 'server/src/save/magic.routes.ts', 'export const read = (req) => req.headers.cookie;\n');
});

// QA-M D3(심층 방어): 허용 직렬화 파일의 쿠키 템플릿 플래그.
test('C9-COOKIE 플래그: cookie.ts·auth.routes.ts 템플릿에 HttpOnly·SameSite(Lax|Strict)·Secure(조건부 허용) 없으면 실패', async () => {
  const good = (name, path, site) => `export const c = (v, secure) => \`${name}=\${v}; Max-Age=60; Path=${path}; HttpOnly; SameSite=${site}\${secure ? '; Secure' : ''}\`;\n`;
  const okSid = good('ws_sid', '/', 'Lax');
  const okRt = good('ws_op_rt', '/auth', 'Strict');
  await cleanOf('C9-COOKIE', 'server/src/save/cookie.ts', okSid);
  await cleanOf('C9-COOKIE', 'server/src/auth/auth.routes.ts', okRt);
  await cleanOf('C9-COOKIE', 'server/src/save/cookie.ts', 'export const c = (v) => `ws_sid=${v}; Max-Age=60; Path=/; HttpOnly; SameSite=Lax; Secure`;\n');
  for (const [f, ok] of [['server/src/save/cookie.ts', okSid], ['server/src/auth/auth.routes.ts', okRt]]) {
    for (const bad of [
      ok.replace('; HttpOnly', ''),
      ok.replace("${secure ? '; Secure' : ''}", ''),
      ok.replace(/; SameSite=(Lax|Strict)/, ''),
      ok.replace(/SameSite=(Lax|Strict)/, 'SameSite=None'),
      'export const c = (v) => v;\n',
    ]) await failsWith('C9-COOKIE', f, bad);
  }
  // 발급 줄에 secure=false 리터럴(조건부 Secure 무력화)
  await failsWith('C9-COOKIE', 'server/src/save/magic.routes.ts', j("export const f = (res, sid) => res.setHeader('", SET_COOKIE, "', serializeSessionCookie(sid, false));\n"));
  await cleanOf('C9-COOKIE', 'server/src/save/magic.routes.ts', j("export const f = (res, sid, cfg) => res.setHeader('", SET_COOKIE, "', serializeSessionCookie(sid, cfg.secureCookie));\n"));
});

// ── R6 F2a: 사전 압축 사본(.br/.gz) — 텍스트 스캔 제외, 대신 해제 = 원본 바이트 ─────────────
test('C8-OUT-SAFE 압축 사본: 원본과 같은 .br/.gz 는 깨끗, 다른 내용·고아·손상은 FAIL', async () => {
  const dist = (root) => join(root, 'client', 'dist');
  const ok = await makeRoot({ output: noop });
  for (const f of ['index.html', 'hamster/golden/index.html', 'data/catalog.v1.abcd1234.json']) {
    const src = readFileSync(join(dist(ok), ...f.split('/')));
    writeFileSync(join(dist(ok), ...f.split('/')) + '.br', brotliCompressSync(src));
    writeFileSync(join(dist(ok), ...f.split('/')) + '.gz', gzipSync(src));
  }
  expectClean(scan(ok, '--require-output'));

  // 사본만 다른 내용(금지어 포함) — 서빙될 수 있는 바이트가 스캔한 원본과 다름 → FAIL
  const forged = await makeRoot({ output: noop });
  const idx = join(dist(forged), 'index.html');
  writeFileSync(`${idx}.br`, brotliCompressSync(Buffer.from(readFileSync(idx, 'utf8').replace('지금 필요한 것', j('최저', '가 모음')))));
  const r1 = scan(forged, '--require-output');
  expectFail(r1, 'C8-OUT-SAFE');
  assert.match(JSON.stringify(r1.json.findings), /index\.html\.br/);

  const orphan = await makeRoot({ output: noop });
  writeFileSync(join(dist(orphan), 'ghost.html.gz'), gzipSync(Buffer.from('<p>x</p>')));
  expectFail(scan(orphan, '--require-output'), 'C8-OUT-SAFE');

  const broken = await makeRoot({ output: noop });
  writeFileSync(join(dist(broken), 'robots.txt.gz'), 'not gzip');
  expectFail(scan(broken, '--require-output'), 'C8-OUT-SAFE');
});

// ── 76 방어 규칙: C3-TAXON(L-1) · C3-OUT-TAXON(L-2) · C3-OUT-SRC(계획 73 S4) ─────────────
const WS_RE = /<script id="ws-data" type="application\/json">([\s\S]*?)<\/script>/;
/** 골든 페이지 ws-data 를 파싱해 fn 으로 바꾼다(문자열 치환 없이 구조 변이). */
const withWs = (fn) => (o) => {
  const html = o['hamster/golden/index.html'];
  const d = JSON.parse(WS_RE.exec(html)[1]);
  fn(d);
  o['hamster/golden/index.html'] = html.replace(WS_RE, () => `<script id="ws-data" type="application/json">${JSON.stringify(d)}</script>`);
};
/** v2 로 변환: requirement.source → 최상위 sources 표 + sourceRefs, searchLinks 없음. */
const toV2 = (d, sources = [{ url: j(HTTPS, 'example.org/care'), title: 'care guide' }]) => {
  d.v = 2;
  d.sources = sources;
  for (const q of d.data.requirements) {
    delete q.source;
    delete q.searchLinks;
    q.searchKeyword ??= 'care guide'; // 실제 PublicRequirement 는 항상 searchKeyword 를 가진다(디코더가 필수로 본다)
    q.sourceRefs = sources.map((_, i) => i);
  }
};

for (const v of [1, 2, 3]) {
  const requirementsManifest = (digest) => manifestFor(digest, { mode: 'production' });
  const requirementsOutput = (mutate = noop) => withWs((d) => {
    if (v !== 1) toV2(d, []);
    if (v === 3) {
      d.v = 3;
      d.data.requirements[0].aff = { COUPANG: 'FAKE0001' };
    }
    mutate(d.data);
  });
  test(`requirements v${v}: 정상 객체 원소 → FAIL 0`, async () => {
    expectClean(scan(await makeRoot({ output: requirementsOutput(), manifest: requirementsManifest })));
  });
  for (const [label, value] of [['null', null], ['숫자', 7], ['불리언', false], ['배열', []]]) {
    for (const position of ['단독', '정상 앞', '정상 뒤']) {
      test(`requirements v${v}: 비객체 ${label} (${position}) → 기존 규칙 FAIL`, async () => {
        const res = scan(await makeRoot({ output: requirementsOutput((data) => {
          const valid = data.requirements[0];
          data.requirements = position === '단독' ? [value]
            : position === '정상 앞' ? [value, valid] : [valid, value];
        }), manifest: requirementsManifest }));
        assert.equal(res.code, 1);
        assert.ok(res.json, res.stderr);
        assert.ok(res.json.findings.some((f) => f.severity === 'FAIL' && f.file === 'client/dist/hamster/golden/index.html'),
          JSON.stringify(res.json.findings));
      });
    }
  }
}

test('C3-TAXON: 노출 타입 taxonId 빈 문자열 → FAIL(산출물 없어도)', async () => {
  const res = scan(await makeRoot({ seed: (d) => { d['animal-types.json'][0].taxonId = ''; } }));
  expectFail(res, 'C3-TAXON');
  assert.equal(res.json.outputs, 'NOT RUN');
});
test('C3-TAXON clean: 비노출(PLANNED) 타입 taxonId null 은 대상 아님', async () => {
  expectClean(scan(await makeRoot()));
});

// L-2: 비노출 Taxon 의 id·legal.note 가 산출물 어디에도 없어야 한다. 노트 문장은 합성 자리표시(법 사실 아님).
const HIDDEN_NOTE = '픽스처 법 메모 <비공개> & 검토 전';
const hideTaxon = (d) => {
  Object.assign(d['taxa.json'][0], { reviewStatus: 'DRAFT', reviewerType: 'AI_DRAFT', verifiedBy: null, verifiedAt: null });
  d['taxa.json'][0].legal.note = HIDDEN_NOTE;
};
const BSL = String.fromCharCode(0x5c);
const HTML_NOTE = HIDDEN_NOTE.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const SCRIPT_NOTE = HIDDEN_NOTE.replace(/</g, `${BSL}u003c`).replace(/>/g, `${BSL}u003e`).replace(/&/g, `${BSL}u0026`);
const L2_LEAKS = [
  ['HTML 본문에 Taxon id', (o) => { o['index.html'] = o['index.html'].replace('</main>', '<p>tx-fixture</p></main>'); }, 'id'],
  ['HTML 본문에 legal.note(HTML 이스케이프)', (o) => { o['index.html'] = o['index.html'].replace('</main>', `<p>${HTML_NOTE}</p></main>`); }, 'legal.note'],
  ['ws-data 에 legal.note(<script> JSON 이스케이프)', (o) => {
    o['hamster/golden/index.html'] = o['hamster/golden/index.html'].replace('"testimonials":[]', () => `"testimonials":[],"x":"${SCRIPT_NOTE}"`);
  }, 'legal.note'],
  ['카탈로그 JSON 에 legal.note', (o) => {
    const c = JSON.parse(o['data/catalog.v1.abcd1234.json']);
    c.careProfiles[0].note = HIDDEN_NOTE;
    o['data/catalog.v1.abcd1234.json'] = JSON.stringify(c);
  }, 'legal.note'],
  ['JS 번들에 Taxon id', (o) => { o['assets/index-abc.js'] = 'export const t = "tx-fixture";\n'; }, 'id'],
];
for (const [name, leak, what] of L2_LEAKS) {
  test(`C3-OUT-TAXON: 비노출 Taxon ${name} → FAIL`, async () => {
    const res = scan(await makeRoot({ seed: hideTaxon, output: leak }));
    expectFail(res, 'C3-OUT-TAXON');
    assert.ok(res.json.findings.some((f) => f.rule === 'C3-OUT-TAXON' && f.message.includes(`tx-fixture 의 ${what}`)), JSON.stringify(res.json.findings));
  });
}
test('C3-OUT-TAXON clean: Taxon 노출(VERIFIED)이면 id·note 가 산출물에 있어도 통과 / 비노출이어도 산출물에 없으면 통과', async () => {
  const shown = await makeRoot({
    seed: (d) => { d['taxa.json'][0].legal.note = HIDDEN_NOTE; },
    output: (o) => { o['index.html'] = o['index.html'].replace('</main>', `<p>tx-fixture ${HTML_NOTE}</p></main>`); },
  });
  expectClean(scan(shown));
  expectClean(scan(await makeRoot({ seed: hideTaxon, output: noop })));
});

// 계획 73 S4: ws-data v2(최상위 sources 표 + sourceRefs, searchLinks 없음). v1 도 계속 수용.
test('C3-OUT-SRC clean: v2 정상(표 1·참조 1) / v1 그대로', async () => {
  expectClean(scan(await makeRoot({ output: withWs((d) => toV2(d)) })));
  expectClean(scan(await makeRoot({ output: noop })));
});
const SRC_BAD = [
  ['범위 밖 인덱스', (d) => { toV2(d); d.data.requirements[0].sourceRefs = [0, 1]; }, /범위 밖 인덱스 1/],
  ['음수 인덱스', (d) => { toV2(d); d.data.requirements[0].sourceRefs = [-1, 0]; }, /범위 밖 인덱스 -1/],
  ['정수 아닌 인덱스', (d) => { toV2(d); d.data.requirements[0].sourceRefs = ['0']; }, /범위 밖 인덱스 "0"/],
  ['미참조 표 항목', (d) => { toV2(d, [{ url: j(HTTPS, 'example.org/a'), title: 'a' }, { url: j(HTTPS, 'example.org/b'), title: 'b' }]); d.data.requirements[0].sourceRefs = [0]; }, /sources\[1\] 미참조/],
  ['표 항목 키 초과', (d) => { toV2(d, [{ url: j(HTTPS, 'example.org/a'), title: 'a', accessedAt: '2026-09-30' }]); }, /허용 밖 키 accessedAt/],
  ['표 항목 형식', (d) => { toV2(d, ['x']); }, /sources\[0\] 형식/],
  ['sources 배열 아님', (d) => { toV2(d); d.sources = {}; }, /sources 형식/],
  ['source 잔존', (d) => { toV2(d); d.data.requirements[0].source = [{ url: j(HTTPS, 'example.org/care'), title: 'care guide' }]; }, /source 잔존/],
  ['searchLinks 잔존', (d) => { toV2(d); d.data.requirements[0].searchLinks = []; }, /searchLinks 잔존/],
  ['sourceRefs 배열 아님', (d) => { toV2(d); d.data.requirements[0].sourceRefs = 0; }, /sourceRefs 형식/],
  ['v1 에 sourceRefs(형식 혼합)', (d) => { d.data.requirements[0].sourceRefs = [0]; }, /v1 인데 requirement/],
  ['v1 에 최상위 sources(형식 혼합)', (d) => { d.sources = []; }, /v1 인데 최상위 sources/],
  // 260(258 단계 4): v3(= v2 형식 + 선택 aff)은 수용 — 알 수 없는 v 는 4 로 본다. v3 aff 규칙은 C10-AFF-OUT.
  ['알 수 없는 v', (d) => { d.v = 4; }, /알 수 없는 v=4/],
  ['v3 인데 최상위 sources 없음', (d) => { d.v = 3; }, /sources 형식/],
  // S6 O-1·O-2: 디코더(ws-wire.ts decodeWsPage)와 같은 거부 조건.
  ['표 중복 {url,title}', (d) => { const s = { url: j(HTTPS, 'example.org/a'), title: 'a' }; toV2(d, [s, { ...s }]); }, /sources\[1\] 중복 표 항목/],
  ['v2 인데 최상위 sources 없음', (d) => { toV2(d); delete d.sources; }, /최상위 sources 없음/],
  ['v2 sources 가 null', (d) => { toV2(d); d.sources = null; }, /sources 형식/],
  ['v2 최상위 키 초과', (d) => { toV2(d); d.extra = 1; }, /최상위 키 집합 불일치/],
  ['v2 sourceRefs 없음', (d) => { toV2(d); delete d.data.requirements[0].sourceRefs; }, /sourceRefs 형식/],
  ['v2 searchKeyword 없음', (d) => { toV2(d); delete d.data.requirements[0].searchKeyword; }, /searchKeyword/],
  ['v2 data.requirements 없음', (d) => { toV2(d); delete d.data.requirements; }, /data\.requirements 배열 없음/],
];
for (const [name, mut, re] of SRC_BAD) {
  test(`C3-OUT-SRC: ${name} → FAIL`, async () => {
    const res = scan(await makeRoot({ output: withWs(mut) }));
    expectFail(res, 'C3-OUT-SRC');
    assert.ok(res.json.findings.some((f) => f.rule === 'C3-OUT-SRC' && re.test(f.message)), JSON.stringify(res.json.findings));
  });
}
test('C4-BANNED: v2 출처 표 제목(sources[].title)도 금지어 린트 대상', async () => {
  const res = scan(await makeRoot({ output: withWs((d) => toV2(d, [{ url: j(HTTPS, 'example.org/a'), title: j('추천 ', KO.best, ' 목록') }])) }));
  expectFail(res, 'C4-BANNED');
  assert.ok(res.json.findings.some((f) => f.rule === 'C4-BANNED' && /JSON title/.test(f.message)), JSON.stringify(res.json.findings));
});

// ── 보안 79: C3-OUT-SRC L-2(https 만)·L-3(위험 키) · C3-OUT-DRAFTSRC L-7(비노출 행 전용 출처) ─────────────
for (const [name, url] of [
  ['javascript:', j('java', 'script:alert(1)')],
  ['http:', j('htt', 'p://example.org/a')],
  ['상대 경로', '/data/x'],
  ['대문자 스킴', j('HTT', 'PS://example.org/a')],
]) {
  test(`C3-OUT-SRC L-2: v2 sources url ${name} → FAIL`, async () => {
    const res = scan(await makeRoot({ output: withWs((d) => toV2(d, [{ url, title: 'care guide' }])) }));
    expectFail(res, 'C3-OUT-SRC');
    assert.ok(res.json.findings.some((f) => f.rule === 'C3-OUT-SRC' && /https:\/\/ 아님/.test(f.message)), JSON.stringify(res.json.findings));
  });
}
for (const key of ['constructor', 'toString', '__proto__', 'hasOwnProperty']) {
  test(`C3-OUT-ID 235: ws-data data.${key} 프로토타입 이름 키 → 크래시 없이 알 수 없는 컬렉션 FAIL`, async () => {
    const res = scan(await makeRoot({ output: (o) => {
      o['hamster/golden/index.html'] = o['hamster/golden/index.html'].replace('"requirements":', () => `"${key}":[{"id":"x"}],"requirements":`);
    } }));
    assert.ok(res.json, `비정상 종료: ${res.stderr ?? ''}`);
    assert.ok(res.json.findings.some((f) => f.rule === 'C3-OUT-ID' && f.message.includes('알 수 없는 컬렉션')), JSON.stringify(res.json.findings));
  });
}
for (const key of ['__proto__', 'constructor', 'prototype']) {
  test(`C3-OUT-SRC L-3: ws-data 에 자체 키 ${key} → FAIL(v1·v2)`, async () => {
    const inject = (o) => {
      o['hamster/golden/index.html'] = o['hamster/golden/index.html'].replace('"testimonials":[]', () => `"testimonials":[],"${key}":{"polluted":1}`);
    };
    const v1 = scan(await makeRoot({ output: inject }));
    expectFail(v1, 'C3-OUT-SRC');
    assert.ok(v1.json.findings.some((f) => f.rule === 'C3-OUT-SRC' && f.message.includes(`금지 키 ${key}`)), JSON.stringify(v1.json.findings));
    const v2 = scan(await makeRoot({ output: (o) => { withWs((d) => toV2(d))(o); inject(o); } }));
    expectFail(v2, 'C3-OUT-SRC');
  });
}
test('C3-OUT-SRC L-3 clean: 값으로서의 "constructor" 문자열은 대상 아님', async () => {
  expectClean(scan(await makeRoot({ output: withWs((d) => toV2(d, [{ url: j(HTTPS, 'example.org/care'), title: 'constructor prototype' }])) })));
});

// L-7: 비노출(DRAFT) 행에만 있는 출처. 합성 자리표시 출처(사실 아님).
const DRAFT_URL = j(HTTPS, 'draft-only.example.org/src?a=1&b=2');
const DRAFT_TITLE = '초안 전용 출처 <제목> & 메모';
const draftSource = (d) => {
  // wheel SupplyItem 은 fixture 에서 DRAFT(AI_DRAFT) — 비노출 행.
  d['supply-items.json'][1].source = [{ url: DRAFT_URL, title: DRAFT_TITLE, accessedAt: '2026-09-30' }];
};
const L7_LEAKS = [
  ['HTML 본문에 url(HTML 이스케이프)', (o) => { o['index.html'] = o['index.html'].replace('</main>', `<p>${DRAFT_URL.replace(/&/g, '&amp;')}</p></main>`); }, 'url'],
  ['HTML 본문에 title(HTML 이스케이프)', (o) => { o['index.html'] = o['index.html'].replace('</main>', `<p>${DRAFT_TITLE.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')}</p></main>`); }, 'title'],
  ['ws-data v2 출처 표(<script> JSON 이스케이프)', withWs((d) => toV2(d, [{ url: DRAFT_URL, title: 'care guide' }])), 'url'],
  ['카탈로그 JSON 에 title', (o) => {
    const c = JSON.parse(o['data/catalog.v1.abcd1234.json']);
    c.supplyItems[0].source = [{ url: j(HTTPS, 'example.org/care'), title: DRAFT_TITLE, accessedAt: '2026-09-30' }];
    o['data/catalog.v1.abcd1234.json'] = JSON.stringify(c);
  }, 'title'],
  ['JS 번들에 url', (o) => { o['assets/index-abc.js'] = `export const u = ${JSON.stringify(DRAFT_URL)};\n`; }, 'url'],
];
for (const [name, leak, what] of L7_LEAKS) {
  test(`C3-OUT-DRAFTSRC: ${name} → FAIL`, async () => {
    const res = scan(await makeRoot({ seed: draftSource, output: leak }));
    expectFail(res, 'C3-OUT-DRAFTSRC');
    assert.ok(res.json.findings.some((f) => f.rule === 'C3-OUT-DRAFTSRC' && f.message.includes(`출처 ${what}(supplyItems#wheel)`)), JSON.stringify(res.json.findings));
  });
}
test('C3-OUT-DRAFTSRC clean: 산출물에 없으면 통과 / 같은 출처가 노출 행에도 있으면 대상 아님', async () => {
  expectClean(scan(await makeRoot({ seed: draftSource, output: noop })));
  const alsoShown = await makeRoot({
    seed: (d) => {
      draftSource(d);
      d['supply-items.json'][0].source.push({ url: DRAFT_URL, title: DRAFT_TITLE, accessedAt: '2026-09-30' }); // cage(노출 행)
    },
    output: (o) => { o['index.html'] = o['index.html'].replace('</main>', `<p>${DRAFT_URL.replace(/&/g, '&amp;')}</p></main>`); },
  });
  expectClean(scan(alsoShown));
});

// ── 보안 79 H-1: C3-OUT-REVIEWMETA — 검수 방식(reviewBasis)·서명 매니페스트 메타 산출물 0 ─────────────
for (const [name, leak, needle] of [
  ['HTML 본문에 reviewBasis', (o) => { o['index.html'] = o['index.html'].replace('</main>', '<p>reviewBasis</p></main>'); }, 'reviewBasis'],
  ['카탈로그 JSON 에 ROW_CHECKED', (o) => { o['data/catalog.v1.abcd1234.json'] = o['data/catalog.v1.abcd1234.json'].replace(/\}$/, ',"x":"ROW_CHECKED"}'); }, 'ROW_CHECKED'],
  ['JS 번들에 AI_RESEARCH_BULK', (o) => { o['assets/index-abc.js'] = 'export const b = "AI_RESEARCH_BULK";\n'; }, 'AI_RESEARCH_BULK'],
  ['JS 번들에 factHash', (o) => { o['assets/index-abc.js'] = 'export const h = { factHash: 1 };\n'; }, 'factHash'],
  ['sitemap 에 review-signatures', (o) => { o['sitemap.xml'] = o['sitemap.xml'].replace('</urlset>', '<!-- review-signatures --></urlset>'); }, 'review-signatures'],
]) {
  test(`C3-OUT-REVIEWMETA: ${name} → FAIL`, async () => {
    const res = scan(await makeRoot({ output: leak }));
    expectFail(res, 'C3-OUT-REVIEWMETA');
    assert.ok(res.json.findings.some((f) => f.rule === 'C3-OUT-REVIEWMETA' && f.message.includes(`"${needle}"`)), JSON.stringify(res.json.findings));
  });
}
test('C3-OUT-REVIEWMETA clean: 기본 산출물 통과', async () => {
  expectClean(scan(await makeRoot({ output: noop })));
});

// ── 356 단계 10: 카탈로그 GENERAL_INFO 행 = generalInfo:true 표기(reviewerType 키 없음), 데이터 산출물 AI_DRAFT 0 ─────────────
const CAT = 'data/catalog.v1.abcd1234.json';
const withCatalogItem = (row) => (o) => {
  const c = JSON.parse(o[CAT]);
  c.supplyItems = [{ id: 'cage', name: '케이지', ...row }];
  o[CAT] = JSON.stringify(c);
};
const GI_ROW = { reviewStatus: 'GENERAL_INFO', generalInfo: true, verifiedBy: null, verifiedAt: null, contentKind: 'SPEC', source: [] };
test('C3-OUT-REVIEWMETA clean: 카탈로그 GENERAL_INFO 행 generalInfo:true(reviewerType 키 없음) · VERIFIED 행 reviewerType 유지', async () => {
  expectClean(scan(await makeRoot({ output: withCatalogItem(GI_ROW) })));
  expectClean(scan(await makeRoot({ output: withCatalogItem({ reviewStatus: 'VERIFIED', reviewerType: 'EXPERIENCED_KEEPER', verifiedBy: null }) })));
});
for (const [name, out, msg] of [
  ['GENERAL_INFO 행에 reviewerType AI_DRAFT', withCatalogItem({ ...GI_ROW, reviewerType: j('AI_', 'DRAFT') }), 'reviewerType 키'],
  ['GENERAL_INFO 행에 generalInfo 없음', withCatalogItem({ ...GI_ROW, generalInfo: undefined }), 'generalInfo:true 없음'],
  ['GENERAL_INFO 행 generalInfo 가 true 아님', withCatalogItem({ ...GI_ROW, generalInfo: 'yes' }), 'generalInfo:true 없음'],
  ['VERIFIED 행에 generalInfo 키', withCatalogItem({ reviewStatus: 'VERIFIED', reviewerType: 'EXPERIENCED_KEEPER', generalInfo: true }), 'generalInfo 키'],
  ['어떤 행이든 reviewerType AI_DRAFT', withCatalogItem({ reviewStatus: 'DRAFT', reviewerType: j('AI_', 'DRAFT') }), 'AI_DRAFT 가 산출물에'],
  ['HTML 에 AI_DRAFT 문자열', (o) => { o['index.html'] = o['index.html'].replace('</main>', j('<p>', 'AI_', 'DRAFT</p></main>')); }, '데이터 산출물'],
  ['sitemap 에 AI_DRAFT 문자열', (o) => { o['sitemap.xml'] = o['sitemap.xml'].replace('</urlset>', j('<!-- AI_', 'DRAFT --></urlset>')); }, '데이터 산출물'],
]) {
  test(`C3-OUT-REVIEWMETA 356: ${name} → FAIL`, async () => {
    const res = scan(await makeRoot({ output: out }));
    expectFail(res, 'C3-OUT-REVIEWMETA');
    assert.ok(res.json.findings.some((f) => f.rule === 'C3-OUT-REVIEWMETA' && f.message.includes(msg)), JSON.stringify(res.json.findings));
  });
}
test('C3-OUT-REVIEWMETA 356: JS 번들의 AI_DRAFT 상수(엔진 열거형)는 데이터 산출물이 아니라 통과', async () => {
  expectClean(scan(await makeRoot({ output: (o) => { o['assets/index-abc.js'] = j('export const R = ["AI_', 'DRAFT","VET"];\n'); } })));
});

// ── 356 단계 10: C9-GENERAL — 코드 고정 6종 라우트 HTML 에 고지 원문 정확히 1회, 그 밖 타입 라우트 0(합성 HTML 픽스처) ─────────────
const GI_NOTICE = '일반 참고 정보예요 · 개체·환경에 따라 다를 수 있어요';
const BUDGIE_HTML = 'parrot/budgie/index.html';
/** 합성 노출 타입 budgie(코드 고정 6종 id. 여기서는 VERIFIED 자리표시 — 고지를 기대하는 시험은 타입 행을 GENERAL_INFO 로 바꾼다. 실제 종 사실 아님). */
const withBudgieSeed = (d) => {
  d['animal-types.json'].push({
    id: 'budgie', slug: 'parrot/budgie', group: 'PARROT', displayName: '픽스처 앵무', status: 'ACTIVE',
    aliases: [], taxonId: 'tx-fixture', careProfileId: 'cp-syrian', careOverrides: {}, oneLiner: null, ...meta({ contentKind: 'CARE' }),
  });
};
const budgieOut = (body, goldenExtra = '') => (o) => {
  o[BUDGIE_HTML] = page(`<main class="ws-page" data-ws-route="TYPE" data-ws-type="budgie"><h1>픽스처 앵무</h1>${body}</main>`);
  if (goldenExtra) o['hamster/golden/index.html'] = o['hamster/golden/index.html'].replace('</main>', `${goldenExtra}</main>`);
};
const budgieManifest = (digest) => {
  const m = manifestFor(digest);
  m.routes.push({ path: '/parrot/budgie', file: BUDGIE_HTML, kind: 'TYPE', typeId: 'budgie', indexable: true });
  return m;
};
const c9GeneralOf = (res) => (res.json?.findings ?? []).filter((f) => f.rule === 'C9-GENERAL');
/** 390: 고지 1회를 기대하는 356 시험의 시드 — budgie 타입 행이 GENERAL_INFO. */
const withBudgieGiSeed = (d) => {
  withBudgieSeed(d);
  Object.assign(d['animal-types.json'].find((r) => r.id === 'budgie'), general390Meta({ contentKind: 'CARE' }));
};
async function scanGeneral(body, goldenExtra) {
  return scan(await makeRoot({ seed: withBudgieGiSeed,output: budgieOut(body, goldenExtra), manifest: budgieManifest }));
}

test('C9-GENERAL 고지 원문 = rules-output GENERAL_INFO_NOTICE', async () => {
  const { GENERAL_INFO_NOTICE } = await import('../lib/rules-output.mjs');
  assert.equal(GENERAL_INFO_NOTICE, GI_NOTICE);
});
test('C9-GENERAL clean: 6종 라우트 고지 1회 · 그 밖 타입(골든) 0회 → exit 0', async () => {
  expectClean(await scanGeneral(`<p class="ws-general-info">${GI_NOTICE}</p>`));
});
test('C9-GENERAL clean: 고지가 태그로 쪼개져도(가시 텍스트 기준) 1회로 센다', async () => {
  expectClean(await scanGeneral('<p><span>일반 참고 정보예요</span> · <span>개체·환경에 따라 다를 수 있어요</span></p>'));
});
for (const [name, body, goldenExtra, want] of [
  ['6종 라우트에 고지 없음', '<p>준비물</p>', '', /budgie.*0회\(기대 1회\)/],
  ['6종 라우트에 고지 2회', `<p>${GI_NOTICE}</p><aside>${GI_NOTICE}</aside>`, '', /budgie.*2회\(기대 1회\)/],
  ['6종 밖 타입 라우트에 고지', `<p>${GI_NOTICE}</p>`, `<p>${GI_NOTICE}</p>`, /hamster-golden.*1회\(기대 0회\)/],
  ['문구가 다름(원문 고정)', '<p>일반 참고 정보예요 · 개체에 따라 다를 수 있어요</p>', '', /budgie.*0회/],
]) {
  test(`C9-GENERAL: ${name} → FAIL`, async () => {
    const res = await scanGeneral(body, goldenExtra);
    expectFail(res, 'C9-GENERAL');
    assert.ok(c9GeneralOf(res).some((f) => want.test(f.message)), JSON.stringify(c9GeneralOf(res)));
  });
}
test('C9-GENERAL: ws-data·스크립트 안 고지 문자열은 세지 않는다(가시 텍스트만)', async () => {
  const res = await scanGeneral(`<script type="application/json" id="x">"${GI_NOTICE}"</script>`);
  expectFail(res, 'C9-GENERAL');
});
test('C9-GENERAL: typeId 없는 라우트(HOME)는 규칙 밖', async () => {
  const res = scan(await makeRoot({ output: (o) => { o['index.html'] = o['index.html'].replace('</main>', `<p>${GI_NOTICE}</p></main>`); } }));
  expectClean(res);
});

// ── 390: 시드 + asOf 의 독립 노출 체인으로 고지 기대값 판정(합성 파일만, CLI의 git 호출·빌드 없음) ─────────────
const general390Meta = (over = {}) => meta({
  reviewStatus: 'GENERAL_INFO', reviewerType: 'AI_DRAFT', verifiedBy: null, verifiedAt: null,
  draftedAt: '2026-09-30', source: [], ...over,
});
const general390Chain = (d) => ({
  type: d['animal-types.json'].find((r) => r.id === 'budgie'),
  profile: d['care-profiles.json'].find((r) => r.id === 'cp-390'),
  requirement: d['supply-requirements.json'].find((r) => r.id === 'req-390'),
  item: d['supply-items.json'].find((r) => r.id === 'item-390'),
});
function withGeneral390Seed(d) {
  withBudgieSeed(d);
  d['animal-types.json'].find((r) => r.id === 'budgie').careProfileId = 'cp-390';
  d['care-profiles.json'].push({ ...d['care-profiles.json'][0], id: 'cp-390' });
  // 두 번째 VERIFIED 요구사항은 첫 체인이 만료돼도 타입 노출을 유지한다.
  for (const suffix of ['390', '390-other']) {
    d['supply-items.json'].push({ ...d['supply-items.json'][0], id: `item-${suffix}` });
    d['supply-requirements.json'].push({
      ...d['supply-requirements.json'][0], id: `req-${suffix}`, careProfileId: 'cp-390', supplyItemId: `item-${suffix}`,
    });
  }
}
async function scanGeneral390({ mutate = noop, count = 0, goldenCount = 0, asOf = FIXED_NOW, seedFile = null } = {}) {
  const root = await makeRoot({
    seed: (d) => { withGeneral390Seed(d); mutate(d, general390Chain(d)); },
    output: budgieOut(`<p>${GI_NOTICE}</p>`.repeat(count), `<p>${GI_NOTICE}</p>`.repeat(goldenCount)),
    manifest: budgieManifest,
  });
  // 읽기 실패도 CLI와 같은 readSeed → computeExposure 경로로 확인한다.
  if (seedFile === 'missing') unlinkSync(join(root, 'server/seed/animal-types.json'));
  if (seedFile === 'invalid') writeFileSync(join(root, 'server/seed/animal-types.json'), '{');
  const { readSeed, computeExposure, seedDigest } = await import('../lib/seed-exposure.mjs');
  const { scanOutputs } = await import('../lib/rules-output.mjs');
  const { loadBannedWords } = await import('../lib/normalize.mjs');
  const { seed } = readSeed(join(root, 'server/seed'));
  const ex = computeExposure(seed, asOf);
  const findings = [];
  assert.equal(scanOutputs({
    root, dist: join(root, 'client/dist'), seed, ex, digest: seedDigest(join(root, 'server/seed')),
    bw: loadBannedWords(join(root, 'server/src/seed/banned-words.json')), requireOutput: true,
    add: (rule, severity, file, line, message) => findings.push({ rule, severity, file, line, message }),
  }), 'RUN');
  return { ex, findings, general: findings.filter((f) => f.rule === 'C9-GENERAL') };
}
function expectGeneral390(res, want, count, typeId = 'budgie') {
  if (count === want) {
    assert.deepEqual(res.general, []);
    assert.deepEqual(res.findings.filter((f) => f.severity === 'FAIL'), []);
  } else {
    assert.equal(res.general.length, 1, JSON.stringify(res.general));
    assert.equal(res.general[0].severity, 'FAIL');
    assert.ok(res.general[0].message.includes(`${typeId} 라우트`), JSON.stringify(res.general));
    assert.ok(res.general[0].message.includes(`${count}회(기대 ${want}회)`), JSON.stringify(res.general));
  }
}

for (const count of [0, 1]) {
  test(`390 C9-GENERAL: 전 행 VERIFIED + 고지 ${count} → 기대 0`, async () => {
    const res = await scanGeneral390({ count });
    assert.ok(res.ex.types.has('budgie'));
    expectGeneral390(res, 0, count);
  });
  for (const row of ['type', 'profile', 'requirement', 'item']) {
    test(`390 C9-GENERAL: ${row} 만 GI + 고지 ${count} → 기대 1`, async () => {
      const res = await scanGeneral390({ count, mutate: (_d, chain) => Object.assign(chain[row], general390Meta()) });
      assert.ok(res.ex.types.has('budgie'));
      assert.ok(res.ex.pairs.has('budgie|item-390'));
      expectGeneral390(res, 1, count);
    });
  }
  for (const row of ['requirement', 'item']) {
    for (const typeGi of [false, true]) {
      test(`390 C9-GENERAL: ${row} GI 만료·타입 GI ${typeGi} + 고지 ${count}`, async () => {
        const res = await scanGeneral390({ count, mutate: (_d, chain) => {
          Object.assign(chain[row], general390Meta({ draftedAt: '2026-04-03' }));
          if (typeGi) Object.assign(chain.type, general390Meta());
        } });
        assert.ok(res.ex.types.has('budgie'));
        assert.ok(res.ex.pairs.has('budgie|item-390-other'));
        assert.ok(!res.ex.pairs.has('budgie|item-390'));
        expectGeneral390(res, typeGi ? 1 : 0, count);
      });
    }
  }
  for (const state of ['inactive', 'no-requirements', 'missing', 'invalid']) {
    test(`390 C9-GENERAL: 비노출·판정 불가 ${state} + 고지 ${count} → FAIL`, async () => {
      const res = await scanGeneral390({ count, seedFile: state, mutate: (d, chain) => {
        if (state === 'inactive') chain.type.status = 'PLANNED';
        if (state === 'no-requirements') d['supply-requirements.json'] = d['supply-requirements.json'].filter((r) => r.careProfileId !== 'cp-390');
      } });
      assert.ok(!res.ex.types.has('budgie'));
      assert.ok(res.general.some((f) => f.severity === 'FAIL' && /budgie.*노출.*판정/.test(f.message)), JSON.stringify(res.general));
    });
  }
}
test('390 C9-GENERAL: 6종 밖 + 고지 1 → FAIL', async () => {
  expectGeneral390(await scanGeneral390({ goldenCount: 1 }), 0, 1, 'hamster-golden');
});
test('390 C9-GENERAL: 같은 시드의 asOf 180일·181일 경계 → GI 요구사항만 제외', async () => {
  const mutate = (_d, chain) => Object.assign(chain.requirement, general390Meta({ draftedAt: '2026-04-04' }));
  const fresh = await scanGeneral390({ mutate, asOf: '2026-10-01', count: 1 });
  assert.ok(fresh.ex.pairs.has('budgie|item-390'));
  expectGeneral390(fresh, 1, 1);
  const expired = await scanGeneral390({ mutate, asOf: '2026-10-02', count: 0 });
  assert.ok(expired.ex.types.has('budgie'));
  assert.ok(!expired.ex.pairs.has('budgie|item-390'));
  expectGeneral390(expired, 0, 0);
});

// ── 391: C9-GENERAL — 고정 6종 전부 × typeId 를 가진 프리렌더 경로 형태 전부(합성 픽스처, 실제 종 사실 아님) ─────────────
// 형태는 server/src/prerender/routes.ts 와 같다: L4·L5·L7 은 타입 slug 아래 kind TYPE, SUPPLY_ITEM_TYPE 만 /supplies/{item}/{type}.
const SHAPES391 = (typeId) => {
  const base = `/parrot/${typeId}`;
  const itemId = 'item-390-other';
  const productId = 'prod-391';
  return [
    { name: 'TYPE', path: base, kind: 'TYPE', indexable: true },
    { name: 'SETUP', path: `${base}/setup`, kind: 'SETUP', indexable: true },
    { name: 'TIPS', path: `${base}/tips`, kind: 'TIPS', indexable: true },
    { name: 'L4', path: `${base}/supplies/${itemId}`, kind: 'TYPE', itemId, layer: { kind: 'L4', typeId, itemId }, indexable: true },
    { name: 'L5', path: `${base}/check/${itemId}`, kind: 'TYPE', itemId, layer: { kind: 'L5', typeId, itemId }, indexable: true },
    { name: 'L7', path: `${base}/products/${productId}`, kind: 'TYPE', productId, layer: { kind: 'L7', typeId, productId }, indexable: true },
    { name: 'SIT', path: `/supplies/${itemId}/${typeId}`, kind: 'SUPPLY_ITEM_TYPE', itemId, layer: { kind: 'L4', typeId, itemId }, indexable: false },
  ].map((r) => ({ ...r, typeId, file: `${r.path.slice(1)}/index.html` }));
};
/** counts: 형태 이름 → 고지 횟수(없으면 want). */
async function scanGeneral391({ typeId, giRow, counts = {} }) {
  const want = giRow ? 1 : 0;
  const shapes = SHAPES391(typeId);
  const root = await makeRoot({
    seed: (d) => {
      withGeneral390Seed(d);
      Object.assign(d['animal-types.json'].find((r) => r.id === 'budgie'), { id: typeId, slug: `parrot/${typeId}` });
      // GI 는 req-390 체인에만 — L7 상품이 붙는 item-390-other 체인은 VERIFIED(356r M1).
      if (giRow) Object.assign(d['supply-requirements.json'].find((r) => r.id === 'req-390'), general390Meta());
      d['curated-products.json'].push({ ...d['curated-products.json'][0], id: 'prod-391', careProfileIds: ['cp-390'], supplyItemId: 'item-390-other' });
    },
    output: (o) => {
      for (const r of shapes) {
        const n = counts[r.name] ?? want;
        o[r.file] = page(`<main class="ws-page" data-ws-route="${r.kind}" data-ws-type="${typeId}"><h1>픽스처</h1>${`<p>${GI_NOTICE}</p>`.repeat(n)}</main>`);
      }
    },
    manifest: (digest) => {
      const m = manifestFor(digest);
      m.routes.push(...shapes.map(({ name, ...r }) => r));
      return m;
    },
  });
  const { readSeed, computeExposure, seedDigest, GENERAL_INFO_TYPE_IDS } = await import('../lib/seed-exposure.mjs');
  const { scanOutputs } = await import('../lib/rules-output.mjs');
  const { loadBannedWords } = await import('../lib/normalize.mjs');
  const { seed } = readSeed(join(root, 'server/seed'));
  const ex = computeExposure(seed, FIXED_NOW);
  const findings = [];
  assert.equal(scanOutputs({
    root, dist: join(root, 'client/dist'), seed, ex, digest: seedDigest(join(root, 'server/seed')),
    bw: loadBannedWords(join(root, 'server/src/seed/banned-words.json')), requireOutput: true,
    add: (rule, severity, file, line, message) => findings.push({ rule, severity, file, line, message }),
  }), 'RUN');
  assert.ok(GENERAL_INFO_TYPE_IDS.includes(typeId));
  assert.ok(ex.types.has(typeId));
  assert.ok(ex.productTypes.has(`${typeId}|prod-391`), 'L7 상품 노출');
  return {
    shapes,
    // 합성 경로가 매니페스트 검사를 통과해야 의미가 있다. TIPS 고지 원문(C9-TIPS)은 이 시험 대상이 아니다.
    routeFails: findings.filter((f) => f.rule === 'C3-OUT-ROUTE' && f.severity === 'FAIL'),
    general: findings.filter((f) => f.rule === 'C9-GENERAL'),
  };
}
test('391 C9-GENERAL: 경로 형태 7종 목록 고정', () => {
  assert.deepEqual(SHAPES391('budgie').map((r) => r.name), ['TYPE', 'SETUP', 'TIPS', 'L4', 'L5', 'L7', 'SIT']);
});
// 목록을 코드에서 가져오지 않고 고정한다 — 6종에서 하나가 빠지면 includes 단언이 실패한다.
for (const typeId of ['hamster-robo', 'gerbil-mongolian', 'budgie', 'cockatiel', 'lovebird-peach', 'sun-conure']) {
  for (const giRow of [true, false]) {
    const want = giRow ? 1 : 0;
    test(`391 C9-GENERAL: ${typeId} GI ${giRow} — 7개 경로 형태 고지 ${want}회 → clean`, async () => {
      const res = await scanGeneral391({ typeId, giRow });
      assert.deepEqual(res.routeFails, []);
      assert.deepEqual(res.general, []);
    });
    test(`391 C9-GENERAL: ${typeId} GI ${giRow} — 7개 경로 형태 고지 ${1 - want}회 → 경로마다 FAIL`, async () => {
      const names = SHAPES391(typeId).map((r) => r.name);
      const res = await scanGeneral391({ typeId, giRow, counts: Object.fromEntries(names.map((n) => [n, 1 - want])) });
      assert.deepEqual(res.routeFails, []);
      assert.equal(res.general.length, res.shapes.length, JSON.stringify(res.general));
      for (const r of res.shapes) {
        const hit = res.general.filter((f) => f.file.replaceAll('\\', '/').endsWith(`dist/${r.file}`));
        assert.equal(hit.length, 1, `${r.name}: ${JSON.stringify(res.general)}`);
        assert.equal(hit[0].severity, 'FAIL');
        assert.ok(hit[0].message.includes(`${1 - want}회(기대 ${want}회)`), hit[0].message);
      }
    });
  }
}

// ── 계획 86 P11: C9-PRIVACY — /privacy 존재·모든 라우트 링크·자리표시(빌드는 항상 WARN — 차단은 운영 기동 검사)·기간 숫자 = policy.ts ─────────────
const c9Of = (res, severity) => (res.json?.findings ?? []).filter((f) => f.rule === 'C9-PRIVACY' && (!severity || f.severity === severity));
const withPrivacy = (opts) => (o) => { o['privacy/index.html'] = page(privacyMain(opts)); };

test('C9-PRIVACY clean: /privacy + 모든 라우트 링크 + 기간 = policy.ts → C9 0건', async () => {
  const res = scan(await makeRoot({ output: noop }));
  expectClean(res);
  assert.deepEqual(c9Of(res), []);
});

for (const [name, f, msg] of [
  ['변이 1 링크 제거(라우트 페이지 하나)', { output: (o) => { o['hamster/golden/index.html'] = o['hamster/golden/index.html'].replace('<a href="/privacy">개인정보 처리방침</a>', ''); } }, '링크'],
  ['변이 3 숫자 불일치(페이지 89 ≠ policy.ts 90)', { output: withPrivacy({ event: 89 }) }, 'EVENT_LOG_RETENTION_DAYS'],
  ['변이 3b policy.ts 값 변경(페이지 재빌드 없음)', { source: (s) => { s['server/src/privacy/policy.ts'] = POLICY_TS.replace('= 365;', '= 400;'); } , output: noop }, 'UNUSED_USER_RETENTION_DAYS'],
  ['변이 3c policy.ts 에 새 *_RETENTION_DAYS(페이지에 없음)', { source: (s) => { s['server/src/privacy/policy.ts'] = `${POLICY_TS}export const BACKUP_RETENTION_DAYS = 7;\n`; }, output: noop }, 'BACKUP_RETENTION_DAYS'],
  ['변이 3d policy.ts 없음', { source: (s) => { delete s['server/src/privacy/policy.ts']; }, output: noop }, 'policy.ts'],
  ['변이 4 페이지 누락(manifest 라우트 없음)', { output: (o) => { delete o['privacy/index.html']; }, manifest: (dg) => { const m = manifestFor(dg); m.routes = m.routes.filter((r) => r.kind !== 'PRIVACY'); return m; } }, '페이지 없음'],
  ['변이 4b 페이지 파일 누락(manifest 라우트만)', { output: (o) => { delete o['privacy/index.html']; } }, '페이지 없음'],
]) {
  test(`C9-PRIVACY: ${name} → FAIL`, async () => {
    const res = scan(await makeRoot(f));
    expectFail(res, 'C9-PRIVACY');
    assert.ok(c9Of(res, 'FAIL').some((x) => x.message.includes(msg)), JSON.stringify(c9Of(res)));
  });
}

test('C9-PRIVACY: 개발 빌드(manifest.mode=development) 자리표시는 WARN 만(exit 0)', async () => {
  const res = scan(await makeRoot({ output: withPrivacy({ placeholder: true }) }));
  expectClean(res);
  const w = c9Of(res, 'WARN');
  assert.equal(w.length, 1, JSON.stringify(c9Of(res)));
  assert.ok(w[0].message.includes('officerName') && w[0].file.endsWith('privacy/index.html') && !w[0].message.includes('운영 기동 차단됨'), JSON.stringify(w));
});

// 오케스트레이터 2026-10-25 후속 ①: 자리표시는 빌드에서 항상 WARN(CI 도커 빌드 NODE_ENV=production) — 차단은 운영 기동 검사(server/src/config/env.ts).
for (const [name, manifest, expectText] of [
  ['운영 manifest.mode=production', (dg) => manifestFor(dg, { mode: 'production' }), '운영 기동 차단됨'],
  ['mode 누락(운영 취급)', (dg) => { const m = manifestFor(dg); delete m.mode; return m; }, '운영 기동 차단됨'],
]) {
  test(`C9-PRIVACY: 자리표시 + ${name} → WARN(exit 0) + 메시지 "${expectText}"`, async () => {
    const res = scan(await makeRoot({ output: withPrivacy({ placeholder: true }), manifest }));
    expectClean(res);
    const w = c9Of(res, 'WARN');
    assert.equal(w.length, 1, JSON.stringify(c9Of(res)));
    assert.ok(w[0].message.includes(expectText) && w[0].message.includes('officerName'), JSON.stringify(w));
  });
}

test('C9-PRIVACY: 자리표시는 /privacy 밖 산출물(JS 번들)에서도 잡는다(WARN)', async () => {
  const res = scan(await makeRoot({ output: (o) => { o['assets/index-abc.js'] = `export const x = "${KENNY}";\n`; }, manifest: (dg) => manifestFor(dg, { mode: 'production' }) }));
  expectClean(res);
  assert.ok(c9Of(res, 'WARN').some((x) => x.file.endsWith('assets/index-abc.js')), JSON.stringify(c9Of(res)));
});

test('C9-PRIVACY: 링크 규칙은 manifest 라우트 파일만(비라우트 shell.html 은 대상 아님)', async () => {
  const res = scan(await makeRoot({ output: (o) => { o['shell.html'] = '<!doctype html><html lang="ko"><head><title>WithSmall</title></head><body><div id="root"></div></body></html>'; } }));
  expectClean(res);
  assert.deepEqual(c9Of(res), []);
});

// ── 294(Kenny 2026-11-16): 비노출 빌드(manifest.privacyPage:false) — /privacy·링크·자리표시가 어디에도 없어야 통과, 새면 FAIL ─────────────
const hiddenOutput = (o) => {
  delete o['privacy/index.html'];
  for (const f of Object.keys(o)) if (f.endsWith('.html')) o[f] = o[f].replace('<a href="/privacy">개인정보 처리방침</a>', '');
};
const hiddenManifest = (over = {}) => (dg) => {
  const m = manifestFor(dg, { mode: 'production', privacyPage: false, ...over });
  m.routes = m.routes.filter((r) => r.kind !== 'PRIVACY');
  return m;
};

test('C9-PRIVACY 294: privacyPage:false + 페이지·링크·자리표시 0 → C9 0건(exit 0)', async () => {
  const res = scan(await makeRoot({ output: hiddenOutput, manifest: hiddenManifest() }));
  expectClean(res);
  assert.deepEqual(c9Of(res), []);
});

for (const [name, f, msg] of [
  ['자리표시가 JS 번들에 샘', { output: (o) => { hiddenOutput(o); o['assets/index-abc.js'] = `export const x = "${KENNY}";\n`; }, manifest: hiddenManifest() }, '자리표시'],
  ['자리표시가 라우트 HTML 에 샘', { output: (o) => { hiddenOutput(o); o['index.html'] = o['index.html'].replace('</main>', `<p>${KENNY}</p></main>`); }, manifest: hiddenManifest() }, '자리표시'],
  ['처리방침 링크 남음(죽은 링크)', { output: (o) => { hiddenOutput(o); o['index.html'] = o['index.html'].replace('</footer>', '<a href="/privacy">개인정보 처리방침</a></footer>'); }, manifest: hiddenManifest() }, '링크'],
  ['manifest 에 /privacy 라우트 남음', { output: hiddenOutput, manifest: (dg) => manifestFor(dg, { mode: 'production', privacyPage: false }) }, 'manifest 에 /privacy'],
  ['privacy/ 옛 산출물(압축본) 남음', { output: (o) => { hiddenOutput(o); o['privacy/index.html.br'] = 'x'; }, manifest: hiddenManifest() }, 'privacy/ 산출물'],
  ['공개 빌드(indexable:true)', { output: (o) => { hiddenOutput(o); o['robots.txt'] = 'User-agent: *\nAllow: /\n'; }, manifest: hiddenManifest({ indexable: true }) }, '공개'],
]) {
  test(`C9-PRIVACY 294: privacyPage:false + ${name} → FAIL`, async () => {
    const res = scan(await makeRoot(f));
    expectFail(res, 'C9-PRIVACY');
    assert.ok(c9Of(res, 'FAIL').some((x) => x.message.includes(msg)), JSON.stringify(c9Of(res)));
  });
}

test('C9-PRIVACY 294: manifest.privacyPage 가 false 아닌 값(true·"false"·0) → FAIL, 기존 규칙도 그대로', async () => {
  for (const v of [true, 'false', 0]) {
    const res = scan(await makeRoot({ output: noop, manifest: (dg) => manifestFor(dg, { privacyPage: v }) }));
    expectFail(res, 'C9-PRIVACY');
    assert.ok(c9Of(res, 'FAIL').some((x) => x.message.includes('privacyPage 는 false 만')), JSON.stringify(c9Of(res)));
  }
  // 비노출 표시 없이 페이지만 빼면 기존 규칙(페이지 없음·링크 없음과 무관하게 페이지 없음 FAIL)
  const res = scan(await makeRoot({ output: hiddenOutput, manifest: (dg) => { const m = manifestFor(dg, { mode: 'production' }); m.routes = m.routes.filter((r) => r.kind !== 'PRIVACY'); return m; } }));
  expectFail(res, 'C9-PRIVACY');
  assert.ok(c9Of(res, 'FAIL').some((x) => x.message.includes('페이지 없음')), JSON.stringify(c9Of(res)));
});

test('C9-PRIVACY: parsePolicyConstants — 정수·곱·_ 구분만, 문자열·기타 식은 건너뜀', async () => {
  const { parsePolicyConstants } = await import('../lib/rules-output.mjs');
  const m = parsePolicyConstants(`${POLICY_TS}export const A = 1_000;\nexport const B = FOO * 2;\nexport const C = 'x';\n`);
  assert.equal(m.get('DAY_MS'), 86_400_000);
  assert.equal(m.get('UNUSED_USER_RETENTION_DAYS'), 365);
  assert.equal(m.get('MAGIC_TOKEN_RETENTION_MS'), 0);
  assert.equal(m.get('A'), 1000);
  assert.equal(m.has('B'), false);
  assert.equal(m.has('C'), false);
  assert.equal(m.has('BACKUP_DIR_ENV'), false);
});

// ── 239 — Codex night-qa4 7건: 출력 경계(인수·금지어 term·독립 토큰·file 경로)·다마디 토큰(secretShaped·Bearer·_file 상대 경로)·ws-data 최상위·블록 예외 ─────
//   재현 값은 Codex 보고서 그대로(합성): M = 대·소·숫 20자, S = 소문자+숫자 8자 마디 3개를 - 로 이은 값.
const QA4_M = j('Qz8aBc7dEf', '6gHj5kMn4p');
const QA4_S = j('gh12ij34-kl56', 'mn78-op90qr12');
const QA4_SP = QA4_S.replaceAll('-', '/'); // 같은 마디를 / 로
const leaks239 = (text) => leaks(text, [QA4_M, QA4_S, QA4_SP]);
const wsBody = (o, body) => {
  o['hamster/golden/index.html'] = o['hamster/golden/index.html'].replace(WS_RE, () => `<script id="ws-data" type="application/json">${body}</script>`);
};

test('C7-SECRET 239 #1: CLI 인수 오류는 인수 종류만 — --now·--root·알 수 없는 인수 값이 stderr 에 0', async () => {
  const root = await makeRoot();
  for (const args of [['--root', root, '--now', QA4_M], ['--root', join(root, QA4_M)], ['--root', root, `--${QA4_M}`], ['--root', root, QA4_S], ['--root', root, '--now', QA4_S]]) {
    const r = spawnSync(process.execPath, [SCANNER, ...args], { encoding: 'utf8' });
    assert.equal(r.status, 2, args.join(' '));
    assert.match(r.stderr, /CONFIG ERROR/);
    assert.deepEqual(leaks239(r.stdout + r.stderr), [], r.stderr);
  }
  // 금지어 단일 소스 없음 — --root 경로 값 생략.
  const gone = await makeRoot();
  const dirM = join(gone, QA4_M);
  mkdirSync(dirM);
  const r = spawnSync(process.execPath, [SCANNER, '--root', dirM], { encoding: 'utf8' });
  assert.equal(r.status, 2);
  assert.deepEqual(leaks239(r.stderr), [], r.stderr);
});

test('C7-SECRET 239 #1: 금지어 term 이 비밀 형태면 C4 진단(코드·산출물, 사람용·JSON)에 길이만', async () => {
  const bw = { ...BANNED_WORDS, banned: [...BANNED_WORDS.banned, { term: QA4_M, pattern: 'needle' }, { term: QA4_S, pattern: 'haystack' }] };
  const root = await makeRoot({
    source: (s) => {
      s['server/src/seed/banned-words.json'] = JSON.stringify(bw, null, 2);
      s['client/src/needle.ts'] = "export const a = 'needle haystack';\n";
    },
    output: (o) => { o['index.html'] = o['index.html'].replace('</main>', '<p>needle haystack</p></main>'); },
  });
  const { res, human, all } = cliBoth(root);
  assert.equal(res.code, 1);
  assert.equal(human.status, 1);
  const c4 = res.json.findings.filter((f) => f.rule === 'C4-CODE' || f.rule === 'C4-BANNED');
  assert.ok(c4.some((f) => f.rule === 'C4-CODE' && f.message.includes('‹가림 20자›')), JSON.stringify(c4));
  assert.ok(c4.some((f) => f.rule === 'C4-BANNED' && f.message.includes('‹가림 26자›')), JSON.stringify(c4));
  assert.deepEqual(leaks239(all), [], all);
});

test('C7-SECRET 239 #1: redactMessage 최종 방어 — 이름·문맥 없는 독립 토큰(한 덩어리·다마디)도 가림, 일반 진단 문구는 그대로', async () => {
  const { redactMessage } = await import('../lib/rules-source.mjs');
  const R = '(진단 메시지에 비밀값 형태가 있어 가림 — 파일·줄을 직접 확인)';
  for (const m of [`알 수 없는 인수: --${QA4_M}`, `x ${QA4_S} y`, `경로 /tmp/${QA4_SP}`, j('a ', 'abcdefgh-ijklmnop-', '12345678'), j('v ', 'Qa7bCd8e.Fg9hJk2m')]) assert.equal(redactMessage(m), R, m);
  for (const m of [
    '하드코딩 시크릿 키=값(소문자·JSON 키 이름, 16자 이상)',
    'ws-data 비노출 requirement hamster-golden|golden-hamster-wheel-30cm',
    'seedDigest 불일치: manifest ‹가림 64자› ≠ server/seed 0123456789ab…',
    '외부 <link href>: https://cdn.example/style.css',
    'catalogUrl /data/catalog.v1.abcd1234.json',
    '기간 UNUSED_USER_RETENTION_DAYS: 페이지 "180" ≠ policy.ts 365',
  ]) assert.equal(redactMessage(m), m, m);
  assert.equal(redactMessage({ toString: QA4_M }), '‹object›'); // 객체도 예외 없이 타입 이름
});

test('C7-SECRET 239 #2: finding 의 file 경로도 마디별 가림(사람용·JSON) — 원래 경로로 판정', async () => {
  const root = await makeRoot({ source: (s) => {
    s[`docs/${QA4_M}.txt`] = j('tok', 'en=', QA4_M, '\n');
    s[`docs/${QA4_S}/x.md`] = j('tok', 'en=', QA4_M, '\n');
  } });
  const { res, human, all } = cliBoth(root);
  assert.equal(res.code, 1);
  assert.equal(human.status, 1);
  const c7 = res.json.findings.filter((f) => f.rule === 'C7-SECRET');
  assert.ok(c7.some((f) => f.file === 'docs/‹가림 24자›' && f.line === 1), JSON.stringify(c7));
  assert.ok(c7.some((f) => f.file === 'docs/‹가림 26자›/x.md' && f.line === 1), JSON.stringify(c7));
  assert.ok(human.stdout.includes('docs/‹가림 24자›:1'), human.stdout);
  assert.deepEqual(leaks239(all), [], all);
  const { safePath } = await import('../lib/rules-source.mjs');
  for (const p of ['client/dist/privacy/index.html', 'server/src/seed/banned-words.json', 'client/dist/assets/index-abc.js', 'prerender-manifest.json']) assert.equal(safePath(p), p);
  assert.equal(safePath(null), null);
});

test('C7-SECRET 239 #3: 구분자로 나눈 비밀값 — safeLabel 이 다마디 토큰을 가린다(C6 시드·C8 data: href, 잘린 조각 0)', async () => {
  const { safeLabel } = await import('../lib/rules-source.mjs');
  for (const v of [QA4_S, QA4_SP, j('data:text/plain,', QA4_S), j('abcdefgh-ijklmnop-', '12345678'), j('Qa7bCd8e.Fg9h', 'Jk2m')]) assert.match(safeLabel(v), /^‹가림 \d+자›$/, v);
  for (const v of ['golden-hamster-wheel-30cm', 'cp-001', 'C3-OUT-SRC', '/api/v1/users/profile', 'catalog.v1.abcd1234.json', 'config/secret-v2.txt', 'v1.2.3-beta.4', '2026-10-31', 'index-abc.js']) assert.equal(safeLabel(v), v);
  const root = await makeRoot({
    seed: (d) => { d['curated-products.json'][0].imageLicense = QA4_S; },
    output: (o) => { o['index.html'] = o['index.html'].replace('</main>', () => j('<a href="data:text/plain,', QA4_S, '">x</a></main>')); },
  });
  const { res, human, all } = cliBoth(root);
  assert.equal(res.code, 1);
  assert.equal(human.status, 1);
  const rules = new Set(res.json.findings.map((f) => f.rule));
  for (const r of ['C6-IMG', 'C8-OUT-SAFE']) assert.ok(rules.has(r), JSON.stringify([...rules]));
  assert.deepEqual(leaks239(all), [], all);
  assert.ok(!all.includes('gh12ij34'), all);
});

test('C7-SECRET 239 #4: Authorization/Bearer 의 `/` 시작 값도 마디를 합쳐 토큰 형태면 FAIL(원문·JSON·코드) — 사전 단어 API 경로는 음성', async () => {
  const { c7LineHits, jsonC7Hits } = await import('../lib/rules-source.mjs');
  const codex = j('{"Authorization":"Bea', 'rer /', QA4_SP, '"}');
  assert.deepEqual(await kvSev(codex), ['FAIL']);
  assert.ok(jsonC7Hits(codex).some((h) => h.severity === 'FAIL'));
  const pos = [
    j("const h = 'Bea", 'rer /', QA4_SP, "';"), // 코드 문자열
    j('Authorization: Bea', 'rer /', QA4_S), // - 구분
    j('Authorization: Bea', 'rer ./', QA4_SP),
    j('Authorization: Bea', 'rer ~/', QA4_SP),
    j('Authorization: Bea', 'rer /abcdefgh/ijklmnop/', '12345678'), // 글자 마디 + 숫자 마디
    j('Authorization: Bea', 'rer /a1b2/c3d4/e5f6/g7h8'), // 4자 마디 4개
  ];
  for (const l of pos) {
    assert.ok(c7LineHits(l, true).some((h) => h.severity === 'FAIL'), l);
    assert.ok(c7LineHits(l, false).some((h) => h.severity === 'FAIL'), l);
  }
  const neg = ['/api/v1/users/profile', '/api/v1/users/profile2', '/oauth2/v2/token/refresh', '/static/v1.2.3/app-bundle.js', '/healthcheck-ready'];
  for (const p of neg) {
    const l = j('Authorization: Bea', 'rer ', p);
    assert.deepEqual(c7LineHits(l, true), [], l);
    assert.deepEqual(c7LineHits(l, false), [], l);
  }
});

test('C7-SECRET 239 #5: _file 상대 경로 예외 — 짧은 마디 토큰 조합이면 예외 없음(FAIL, JSON·kv·env·YAML·Dockerfile), uuid·사전 단어 경로는 제외 유지', async () => {
  const { c7LineHits, jsonC7Hits, secretKvHits, secretKvHitsSimple } = await import('../lib/rules-source.mjs');
  const codex = j('{"client_secret', '_file":"', QA4_SP, '"}');
  assert.ok(jsonC7Hits(codex).some((h) => h.severity === 'FAIL'), JSON.stringify(jsonC7Hits(codex)));
  const pos = [
    codex,
    j('client_secret', '_file=', QA4_SP),
    j('client_secret', '_file: ', QA4_SP),
    j('CLIENT_SECRET', '_FILE=', QA4_SP),
    j('  CLIENT_SECRET', '_FILE: ', QA4_SP),
    j('ENV CLIENT_SECRET', '_FILE=', QA4_SP),
    j('token', '_path=', QA4_SP, '/x.json'),
    j('secret', '_dir=abcdefgh/ijklmnop/', '12345678'),
  ];
  for (const l of pos) {
    assert.ok(c7LineHits(l, false).some((h) => h.severity === 'FAIL'), l);
    assert.deepEqual(secretKvHits(l), secretKvHitsSimple(l), l);
  }
  const neg = [
    j('client_secret', '_file=config/secret-v2.txt'),
    j('token', '_path: keys/550e8400-e29b-41d4-a716-446655440000.json'),
    j('secret', '_dir=var/lib/withsmall2'),
    j('CLIENT_SECRET', '_FILE=deploy/v1/keys/app.pem'),
  ];
  for (const l of neg) {
    assert.deepEqual(c7LineHits(l, false), [], l);
    assert.deepEqual(secretKvHits(l), secretKvHitsSimple(l), l);
  }
});

for (const [label, body] of [
  ['배열(금지 키 포함)', '[{"v":1,"data":{"__proto__":{"x":1}}}]'],
  ['null', 'null'],
  ['숫자', '1'],
  ['문자열', '"x"'],
  ['빈 배열', '[]'],
]) {
  test(`C3-OUT-SRC 239 #6: ws-data 최상위 ${label} → 형식 FAIL`, async () => {
    const res = scan(await makeRoot({ output: (o) => wsBody(o, body) }));
    expectFail(res, 'C3-OUT-SRC');
    assert.ok(res.json.findings.some((f) => f.rule === 'C3-OUT-SRC' && f.message.startsWith('ws-data 최상위 형식(객체 아님')), JSON.stringify(res.json.findings));
    if (body.includes('__proto__')) assert.ok(res.json.findings.some((f) => f.rule === 'C3-OUT-SRC' && f.message.includes('금지 키 __proto__')), JSON.stringify(res.json.findings));
  });
}

test('C3-OUT-SRC 239 #7: ws-data 깊은 중첩(2천·2만) — 스택 넘침 없이 금지 키 FAIL', async () => {
  for (const depth of [2000, 20000]) {
    const deep = `${'['.repeat(depth)}{"__proto__":{}}${']'.repeat(depth)}`;
    const res = scan(await makeRoot({ output: (o) => {
      const d = JSON.parse(WS_RE.exec(o['hamster/golden/index.html'])[1]);
      wsBody(o, JSON.stringify(d).replace(/}$/, () => `,"extra":${deep}}`));
    } }));
    assert.ok(res.json, `비정상 종료(${depth}): ${(res.stderr ?? '').slice(0, 200)}`);
    assert.ok(res.json.findings.some((f) => f.rule === 'C3-OUT-SRC' && f.message.includes('금지 키 __proto__')), JSON.stringify(res.json.findings));
    assert.ok(!/Maximum call stack/.test(res.stderr));
  }
});

test('C3-OUT-ID 239 #7: ws-data 식별자 자리에 객체(toString 이 문자열) — 변환 예외 없이 FAIL, 값 0', async () => {
  const codex = j('{"v":1,"route":{"typeId":{"toString":"', QA4_M, '"}},"data":{"constructor":[]}}');
  const res = scan(await makeRoot({ output: (o) => wsBody(o, codex) }));
  assert.ok(res.json, `비정상 종료: ${(res.stderr ?? '').slice(0, 200)}`);
  assert.equal(res.code, 1);
  assert.ok(res.json.findings.some((f) => f.rule === 'C3-OUT-ID' && f.message === 'ws-data 비노출 route.typeId ‹object›'), JSON.stringify(res.json.findings));
  assert.ok(res.json.findings.some((f) => f.rule === 'C3-OUT-SRC' && f.message.includes('금지 키 constructor')), JSON.stringify(res.json.findings));
  assert.deepEqual(leaks239(res.stdout + res.stderr), []);
  // 쌍 조회(템플릿 변환) 자리의 객체 — 조회 예외는 블록 고정 FAIL 로 모은다(스캐너는 끝까지 간다).
  const pair = j('{"v":1,"data":{"requirements":[{"animalTypeId":{"toString":"', QA4_M, '"},"supplyItemId":"y"}]}}');
  const r2 = scan(await makeRoot({ output: (o) => wsBody(o, pair) }));
  assert.ok(r2.json, `비정상 종료: ${(r2.stderr ?? '').slice(0, 200)}`);
  assert.ok(r2.json.findings.some((f) => f.rule === 'C8-OUT-SAFE' && f.message === 'JSON 블록 검사 중 예외(비정상 구조 — 원문 확인)'), JSON.stringify(r2.json.findings));
  assert.deepEqual(leaks239(r2.stdout + r2.stderr), []);
  const { safeLabel } = await import('../lib/rules-source.mjs');
  assert.equal(safeLabel({ toString: QA4_M }), '‹object›');
  assert.equal(safeLabel([QA4_M]), '‹array›');
  assert.equal(safeLabel(Symbol(QA4_M)), '‹symbol›');
  assert.equal(safeLabel(12), '12');
  assert.equal(safeLabel(null), 'null');
});

// ── 260 · C10-AFF-*(258 단계 7) — 검색 딥링크 제휴 격리·고지·리다이렉트·수수료 자리 0 ─────────────
//   규칙마다 변이(위반 주입 → FAIL)와 짝(정상 → 해당 규칙 0)을 둔다. 제휴 모듈(259 작업)이 아직 없어도 되게 픽스처 트리에 최소 엔진·클라를 만든다.
const AFF_HOST = j('link.', 'coupang.com');
const AFF_CODE = 'FAKE0001';
const AFF_HREF = j(HTTPS, AFF_HOST, '/a/', AFF_CODE);
const AFF_NOTE = j('이 게시물은 쿠팡 파트너스 활동의 일환으로, ', '이에 따른 일정액의 수수료를 제공받습니다.');
const CP_SEARCH = (kw) => j(HTTPS, 'www.coupang.com/np/search?q=', encodeURIComponent(kw));

/** 최소 엔진(결정 파일 8개 + 배럴 + search-links·providers) + 클라(순서 모듈 4개 + 상인 링크 컴포넌트 2개). */
function affEngineClient() {
  return {
    'server/src/engine/index.ts': "export * from './domain.js';\nexport { buildSearchLinks } from './search-links.js';\nexport { PROVIDERS } from './providers.js';\n",
    'server/src/engine/domain.ts': 'export const ORDER_HINTS = [1];\n',
    'server/src/engine/types.ts': "import type { X } from './domain.js';\nexport type T = X;\n",
    'server/src/engine/exposure.ts': "import { ORDER_HINTS } from './domain.js';\nimport { resolveRequirement } from './resolve.js';\nimport { checkAnimalMinSpec } from './spec-check.js';\nexport const E = [ORDER_HINTS, resolveRequirement, checkAnimalMinSpec];\n",
    'server/src/engine/resolve.ts': "import { ORDER_HINTS } from './domain.js';\nexport const resolveRequirement = () => ORDER_HINTS;\n",
    'server/src/engine/spec-check.ts': "import { evalExpr } from './expr.js';\nimport { evaluate } from './rules.js';\nimport { buildSearchKeyword } from './search-keyword.js';\nexport const checkAnimalMinSpec = () => [evalExpr, evaluate, buildSearchKeyword];\n",
    'server/src/engine/expr.ts': "import type { T } from './types.js';\nexport const evalExpr = (t: T) => t;\n",
    'server/src/engine/rules.ts': "import type { T } from './types.js';\nexport const evaluate = (t: T) => t;\n",
    'server/src/engine/catalog.ts': "import type { T } from './types.js';\nexport const createCatalog = (t: T) => t;\n",
    'server/src/engine/search-keyword.ts': "import { evaluate } from './rules.js';\nexport const buildSearchKeyword = () => evaluate;\n",
    'server/src/engine/search-links.ts': "import { PROVIDERS } from './providers.js';\nexport const buildSearchLinks = () => PROVIDERS;\n",
    'server/src/engine/providers.ts': j("export const PROVIDERS = { COUPANG: { affiliate: { prefix: '", HTTPS, AFF_HOST, "/a/' } }, NAVER: { affiliate: null } };\n"),
    'client/src/main.tsx': "import './home/HomeB';\n",
    'client/src/checklist/derive.ts': "import { ORDER_HINTS, type PublicRequirement } from '@ws/engine';\nimport type { S } from './setupStore';\nexport const derive = (r: PublicRequirement, s: S) => [ORDER_HINTS, r, s];\n",
    'client/src/checklist/setupStore.ts': "import { isWsId } from '../lib/storage';\nexport const store = { import(p) { return isWsId(p); } };\nexport type S = 1;\n",
    'client/src/lib/storage.ts': 'export const isWsId = (x) => !!x;\n',
    'client/src/home/HomeB.tsx': "import { derive } from '../checklist/derive';\nimport ProductCard from './ProductCard';\nexport default function HomeB() { return [derive, ProductCard]; }\n",
    'client/src/home/ProductCard.tsx': 'export default function ProductCard() { return null; }\n',
    'client/src/reaction/reactionStore.ts': "import { isWsId } from '../lib/storage';\nexport const r = isWsId;\n",
    'client/src/supply/SearchBlock.tsx': "import { buildSearchLinks, PROVIDERS } from '@ws/engine';\nexport default function SearchBlock() { return [buildSearchLinks, PROVIDERS]; }\n",
    'client/src/speccheck/SpecSearch.tsx': "import { buildSearchLinks } from '@ws/engine';\nexport default function SpecSearch() { return buildSearchLinks; }\n",
  };
}
/** 엔진·클라 픽스처 + 덮어쓰기(over: { 경로: 내용|null(삭제) }) 로 스캔. */
async function affScan(over = {}, opts = {}) {
  return scan(
    await makeRoot({
      ...opts,
      source: (s) => {
        Object.assign(s, affEngineClient());
        for (const [k, v] of Object.entries(over)) {
          if (v === null) delete s[k];
          else s[k] = v;
        }
      },
    }),
  );
}
const affFindings = (res, rule, severity = 'FAIL') => (res.json?.findings ?? []).filter((f) => f.rule === rule && f.severity === severity);
function expectAff(res, rule, fileOrNull, label) {
  assert.ok(res.json, `비정상 종료(${label}): ${(res.stderr ?? '').slice(0, 300)}`);
  const hits = affFindings(res, rule).filter((f) => fileOrNull === null || f.file === fileOrNull);
  assert.ok(hits.length > 0, `${label}: ${rule} FAIL 기대(${fileOrNull ?? '*'}), 실제 ${JSON.stringify(res.json.findings)}`);
  assert.equal(res.code, 1, label);
}
function expectNoAff(res, rule, label) {
  assert.ok(res.json, `비정상 종료(${label}): ${(res.stderr ?? '').slice(0, 300)}`);
  assert.deepEqual(affFindings(res, rule), [], `${label}: ${rule} 없어야 함 — ${JSON.stringify(res.json.findings)}`);
}

test('C10-AFF 기준: 엔진·클라·providers 픽스처만 → 전체 clean(제휴 규칙 0건)', async () => {
  expectClean(await affScan());
  // 엔진·클라 표지(index.ts·main.tsx)가 없는 트리(기존 픽스처)는 감시 대상 누락을 묻지 않는다.
  expectClean(scan(await makeRoot()));
});

test('C10-AFF-IMPORT 변이: 엔진 결정 파일이 제휴 모듈에 닿으면 FAIL(직접·전이·형식별)', async () => {
  const exp = 'server/src/engine/exposure.ts';
  const base = affEngineClient()[exp];
  const cases = [
    ['직접 side-effect', exp, `import './providers.js';\n${base}`, exp],
    ['직접 named', exp, `import { buildSearchLinks } from './search-links.js';\n${base}`, exp],
    ['type 전용', exp, `import type { SearchLink } from './search-links.js';\n${base}`, exp],
    ['여러 줄', exp, `import {\n  PROVIDERS,\n} from\n  './providers.js';\n${base}`, exp],
    ['export from', exp, `${base}export { PROVIDERS } from './providers.js';\n`, exp],
    ['동적 리터럴', exp, `${base}export const lazy = () => import('./providers.js');\n`, exp],
    ['require', exp, `${base}const p = require('./providers');\n`, exp],
    ['확장자 없음·.ts', exp, `import './providers';\nimport './search-links.ts';\n${base}`, exp],
    ['배럴 경유 금지 심볼', exp, `import { buildSearchLinks as b } from './index.js';\n${base}`, exp],
    ['@ws/engine 별칭 금지 심볼', exp, `import { affiliateHref } from '@ws/engine';\n${base}`, exp],
    ['배럴 네임스페이스', exp, `import * as E from './index.js';\n${base}`, exp],
    ['providers 새 값 export 자동 포함', exp, `import { NEW_AFF_THING } from './index.js';\n${base}`, exp],
    ['전이(domain → search-links)', 'server/src/engine/domain.ts', "import { buildSearchLinks } from './search-links.js';\nexport const ORDER_HINTS = [buildSearchLinks];\n", 'server/src/engine/domain.ts'],
    ['맵 로더(259 전 — 파일 없음)', 'server/src/engine/rules.ts', "import { parseAffiliateMap } from '../prerender/affiliate.js';\nexport const evaluate = parseAffiliateMap;\n", 'server/src/engine/rules.ts'],
    ['맵 JSON', 'server/src/engine/catalog.ts', "import map from '../../affiliate/coupang.json';\nexport const createCatalog = () => map;\n", 'server/src/engine/catalog.ts'],
    ['비리터럴 동적 import(fail-closed)', exp, `${base}export const lazy = (p) => import(p);\n`, exp],
    ['템플릿 보간 동적 import', exp, `${base}const n = 'providers';\nexport const lazy = () => import(\`./\${n}.js\`);\n`, exp],
    ['해석 불가 상대 경로', exp, `import { x } from './nope.js';\n${base}`, exp],
    ['모르는 @ws/ 별칭', exp, `import { x } from '@ws/affiliate';\n${base}`, exp],
  ];
  const providersPlus = `${affEngineClient()['server/src/engine/providers.ts']}export const NEW_AFF_THING = 1;\n`;
  for (const [label, file, text, at] of cases) expectAff(await affScan({ [file]: text, 'server/src/engine/providers.ts': providersPlus }), 'C10-AFF-IMPORT', at, label);
  // 감시 대상 파일 이름이 바뀌면(삭제) fail-closed
  expectAff(await affScan({ 'server/src/engine/search-keyword.ts': null, 'server/src/engine/spec-check.ts': 'export const checkAnimalMinSpec = 1;\n' }), 'C10-AFF-IMPORT', 'server/src/engine/search-keyword.ts', '감시 대상 누락');
});

test('C10-AFF-IMPORT 짝: 주석·문자열 속 import, 비결정 파일(search-links·public·ws-wire)의 제휴 import, 패키지 import 는 통과', async () => {
  const exp = 'server/src/engine/exposure.ts';
  const base = affEngineClient()[exp];
  const ok = [
    ['주석', exp, `// import './providers.js';\n/* import { PROVIDERS } from './providers.js'; */\n${base}`],
    ['문자열', exp, `${base}export const note = "import x from './providers.js'";\nexport const t = \`from './search-links.js'\`;\n`],
    ['패키지', exp, `import { z } from 'zod';\n${base}`],
    ['public.ts 의 타입 import', 'server/src/engine/public.ts', "import type { SearchLink } from './search-links.js';\nexport type P = SearchLink;\n"],
    ['ws-wire 의 buildSearchLinks', 'server/src/engine/ws-wire.ts', "import { buildSearchLinks } from './search-links.js';\nexport const enc = buildSearchLinks;\n"],
    ['배럴 허용 심볼(심볼 단위 — 배럴 import 자체는 FAIL 아님)', exp, `import { ORDER_HINTS as O, type SearchLink } from './index.js';\n${base}`],
    ['@ws/engine 허용 심볼', exp, `import { ORDER_HINTS as O } from '@ws/engine';\n${base}`],
    ['메서드 이름 import·require', exp, `${base}export const o = { import(p) { return p; }, require(q): number { return q; } };\n`],
  ];
  for (const [label, file, text] of ok) expectNoAff(await affScan({ [file]: text }), 'C10-AFF-IMPORT', label);
});

test('C10-AFF-IMPORT 변이: 클라 순서·노출 모듈 — 배럴 심볼 단위·상인 링크 컴포넌트·전이', async () => {
  const d = 'client/src/checklist/derive.ts';
  const cases = [
    ['buildSearchLinks', d, "import { ORDER_HINTS, buildSearchLinks } from '@ws/engine';\nexport const x = [ORDER_HINTS, buildSearchLinks];\n", d],
    ['as 별칭', d, "import { buildSearchLinks as b, ORDER_HINTS } from '@ws/engine';\nexport const x = [b, ORDER_HINTS];\n", d],
    ['type PROVIDERS', d, "import type { PROVIDERS } from '@ws/engine';\nexport type X = typeof PROVIDERS;\n", d],
    ['네임스페이스', d, "import * as E from '@ws/engine';\nexport const x = E;\n", d],
    ['export *', d, "export * from '@ws/engine';\n", d],
    ['동적 배럴', 'client/src/reaction/reactionStore.ts', "export const r = () => import('@ws/engine');\n", 'client/src/reaction/reactionStore.ts'],
    ['배럴 파일 상대 경로', d, "import { PROVIDERS } from '../../../server/src/engine/index';\nexport const x = PROVIDERS;\n", d],
    ['SearchBlock 직접', 'client/src/home/HomeB.tsx', "import SearchBlock from '../supply/SearchBlock';\nexport default function HomeB() { return SearchBlock; }\n", 'client/src/home/HomeB.tsx'],
    ['SpecSearch 직접', 'client/src/checklist/setupStore.ts', "import SpecSearch from '../speccheck/SpecSearch.tsx';\nexport const s = SpecSearch;\nexport type S = 1;\n", 'client/src/checklist/setupStore.ts'],
    ['전이(ProductCard → 헬퍼 → buildSearchLinks)', 'client/src/home/ProductCard.tsx', "import { links } from '../ui/links';\nexport default function ProductCard() { return links; }\n", 'client/src/home/HomeB.tsx'],
    ['providers 상대 경로', 'client/src/reaction/reactionStore.ts', "import { PROVIDERS } from '../../../server/src/engine/providers';\nexport const r = PROVIDERS;\n", 'client/src/reaction/reactionStore.ts'],
  ];
  for (const [label, file, text, at] of cases) {
    const over = { [file]: text, 'client/src/ui/links.ts': "import { buildSearchLinks } from '@ws/engine';\nexport const links = buildSearchLinks;\n" };
    expectAff(await affScan(over), 'C10-AFF-IMPORT', at, label);
  }
  expectAff(await affScan({ 'client/src/home/HomeB.tsx': null, 'client/src/main.tsx': 'export {};\n' }), 'C10-AFF-IMPORT', 'client/src/home/HomeB.tsx', '클라 감시 대상 누락');
  // 짝: 배럴에서 허용 심볼(ORDER_HINTS·타입)만 — SearchBlock 자신이 PROVIDERS 를 쓰는 것은 대상 아님(기준 픽스처)
  expectNoAff(await affScan({ [d]: "import { ORDER_HINTS, type PublicRequirement, type SearchLink } from '@ws/engine';\nexport const x = [ORDER_HINTS];\n" }), 'C10-AFF-IMPORT', '허용 심볼');
});

test('C10-AFF-RUNTIME: 서버 런타임·메일 폐포가 맵 로더에 닿으면 WARN(FAIL 아님)', async () => {
  const res = await affScan({
    'server/src/index.ts': "import { seoulToday } from './prerender/cli.js';\nexport const s = seoulToday;\n",
    'server/src/prerender/cli.ts': "import { parseAffiliateMap } from './affiliate.js';\nexport const seoulToday = () => parseAffiliateMap;\n",
    'server/src/prerender/affiliate.ts': 'export const parseAffiliateMap = () => null;\n',
  });
  assert.ok(affFindings(res, 'C10-AFF-RUNTIME', 'WARN').some((f) => f.file === 'server/src/prerender/cli.ts'), JSON.stringify(res.json?.findings));
  assert.equal(res.code, 0, res.stdout);
  expectNoAff(res, 'C10-AFF-RUNTIME', 'WARN 만');
});

test('C10-AFF-HOST 변이: 제휴 호스트 리터럴은 providers·테스트·맵 JSON 만 — 표현 우회 포함', async () => {
  const bad = [
    ['클라 리터럴', 'client/src/x.ts', j("export const u = '", AFF_HREF, "';\n")],
    ['프리렌더', 'server/src/prerender/pages/x.ts', j("export const u = '", AFF_HOST, "';\n")],
    ['메일', 'server/src/save/mail.ts', j("export const footer = '", AFF_HREF, "';\n")],
    ['시드', 'server/seed/extra.json', JSON.stringify([{ id: 'x', note: AFF_HREF }])],
    ['스크립트', 'scripts/ops/gen.mjs', j("export const P = '", AFF_HOST, "';\n")],
    ['주석 속', 'client/src/y.ts', j('// ', AFF_HOST, '\nexport const y = 1;\n')],
    ['\\u002e', 'client/src/z.ts', "export const u = 'link\\u002ecoupang.com';\n"],
    ['\\x2e', 'client/src/z2.ts', "export const u = 'link\\x2ecoupang\\x2ecom';\n"],
    ['정규식 \\.', 'client/src/z3.ts', 'export const R = /link\\.coupang\\.com/;\n'],
    ['%2e·%252e', 'client/src/z4.ts', "export const u = 'link%2Ecoupang.com';\nexport const v = 'link%252ecoupang.com';\n"],
    ['전각 점·대문자', 'client/src/z5.ts', "export const u = 'LINK．COUPANG.COM';\n"],
    ['단축 호스트', 'client/src/z6.ts', j("export const u = '", HTTPS, 'coupa', ".ng/abc';\n")],
    ['&#46;', 'client/src/z7.tsx', 'export const A = () => <a href="https://link&#46;coupang.com/a/x">x</a>;\n'],
  ];
  for (const [label, file, text] of bad) expectAff(await affScan({ [file]: text }), 'C10-AFF-HOST', file, label);
  const ok = [
    ['providers', 'server/src/engine/providers.ts', affEngineClient()['server/src/engine/providers.ts']],
    ['서버 테스트', 'server/src/__tests__/aff.test.ts', j("const u = '", AFF_HREF, "';\n")],
    ['픽스처', 'server/src/__tests__/fixtures/affiliate/coupang.fake.json', JSON.stringify({ code: AFF_HREF })],
    ['클라 테스트', 'client/src/supply/SearchBlock.test.tsx', j("const u = '", AFF_HREF, "';\n")],
    ['일반 검색 호스트', 'client/src/w.ts', j("export const u = '", CP_SEARCH('x'), "';\n")],
  ];
  for (const [label, file, text] of ok) expectNoAff(await affScan({ [file]: text }), 'C10-AFF-HOST', label);
});

test('C10-AFF-REDIRECT 변이: 경유 라우트 마디·외부 리다이렉트·식 리다이렉트 FAIL, 내부 경로·spa 정규화는 통과', async () => {
  const bad = [
    ['/go/:code', 'server/src/aff.routes.ts', "export const mount = (app) => app.get('/go/:code', (q, s) => s.end());\n"],
    ['/out', 'server/src/a1.ts', "export const mount = (app) => app.get('/out', (q, s) => s.end());\n"],
    ['/api/aff', 'server/src/a2.ts', "export const P = '/api/aff/:id';\n"],
    ['/r/x', 'server/src/a3.ts', "export const P = '/r/:code';\n"],
    ['/redirect', 'server/src/a4.ts', "router.use('/redirect', h);\n"],
    ['클라 경유 라우트', 'client/src/app/routes.ts', "export const GO = '/go/:code';\n"],
    ['외부 redirect', 'server/src/b1.ts', j("export const h = (q, s) => s.redirect(302, '", AFF_HREF, "');\n")],
    ['식 redirect', 'server/src/b2.ts', 'export const h = (q, s) => s.redirect(q.query.to);\n'],
    ['템플릿 redirect', 'server/src/b3.ts', 'export const h = (q, s) => s.redirect(`/${q.query.to}`);\n'],
    ['프로토콜 상대', 'server/src/b4.ts', "export const h = (q, s) => s.redirect('//evil.example');\n"],
    ['Location 헤더', 'server/src/b5.ts', "export const h = (q, s) => { s.setHeader('Location', q.query.to); s.statusCode = 302; };\n"],
    ['res.location', 'server/src/b6.ts', 'export const h = (q, s) => s.location(q.query.to).end();\n'],
    ['spa.ts 외부 리터럴', 'server/src/middleware/spa.ts', j(spaTs(), "export const x = (s) => s.redirect(301, '", HTTPS, "evil.example/');\n")],
  ];
  for (const [label, file, text] of bad) expectAff(await affScan({ [file]: text }), 'C10-AFF-REDIRECT', file, label);
  const ok = [
    ['내부 리터럴', 'server/src/c1.ts', "export const h = (q, s) => s.redirect(303, '/save?ok=1');\n"],
    ['/logout·/routes·/output', 'server/src/c2.ts', "export const P = ['/logout', '/api/routes', '/output', '/go-guide', '/robots.txt'];\n"],
    ['spa.ts 정규화(식)', 'server/src/middleware/spa.ts', j(spaTs(), 'export const x = (s, n) => s.redirect(301, n.location);\n')],
    ['서버 테스트', 'server/src/__tests__/r.test.ts', "app.get('/go/x', h);\n"],
  ];
  for (const [label, file, text] of ok) expectNoAff(await affScan({ [file]: text }), 'C10-AFF-REDIRECT', label);
});

/** 맵 파일 픽스처 — 운영자 수동 생성 형태. */
const affMap = (over = {}, entry = {}) => ({
  v: 1, provider: 'COUPANG', subId: 'fx', source: 'MANUAL', generatedAt: '2026-11-01',
  entries: [{ keyword: '햄스터 케이지', landingUrl: CP_SEARCH('햄스터 케이지'), code: AFF_CODE, ...entry }],
  ...over,
});

test('C10-AFF-FIELD 변이: 시드·Prisma·코드 식별자의 수수료류·affiliate*·subId, 맵 키 집합', async () => {
  const seedBad = [
    ['affiliateUrl', (s) => { s['curated-products.json'][0].affiliateUrl = CP_SEARCH('x'); }],
    ['중첩 commissionRate', (s) => { s['curated-products.json'][0].specValues = { floorWcm: 80, meta: { commissionRate: 3 } }; }],
    ['subId', (s) => { s['setup-bundles.json'][0].subId = 'x'; }],
    ['sub_id', (s) => { s['curated-products.json'][1].sub_id = 'x'; }],
  ];
  for (const [label, mut] of seedBad) {
    const res = scan(await makeRoot({ source: (s) => Object.assign(s, affEngineClient()), seed: mut }));
    expectAff(res, 'C10-AFF-FIELD', null, label);
  }
  const prismaBad = [
    ['commissionRate', 'model CuratedProduct {\n  id String @id\n  commissionRate Float?\n}\n'],
    ['subId', 'model Link {\n  id String @id\n  subId String\n}\n'],
    ['model AffiliateLink', 'model AffiliateLink {\n  id String @id\n}\n'],
  ];
  for (const [label, schema] of prismaBad) expectAff(await affScan({ 'server/prisma/schema.prisma': `${baseSource()['server/prisma/schema.prisma']}${schema}` }), 'C10-AFF-FIELD', 'server/prisma/schema.prisma', label);
  const codeBad = [
    ['providers commission 필드', 'server/src/engine/providers.ts', 'export const PROVIDERS = { COUPANG: { commissionRate: 0.03 } };\n'],
    ['키 문자열', 'client/src/q.ts', "export const k = (o) => o['commission_rate'];\n"],
    ['rebate', 'scripts/ops/x.mjs', 'export const rebatePct = 1;\n'],
  ];
  for (const [label, file, text] of codeBad) expectAff(await affScan({ [file]: text }), 'C10-AFF-FIELD', file, label);
  // 맵 파일
  const M = 'server/affiliate/coupang.json';
  const mapBad = [
    ['최상위 수수료 키', affMap({ commissionRate: 0.03 })],
    ['항목 추가 키', affMap({}, { commission: 1 })],
    ['항목 가격 키', affMap({}, { price: 1000 })],
    ['code 형식', affMap({}, { code: '../x' })],
    ['code 길이', affMap({}, { code: 'abc' })],
    ['landingUrl 불일치', affMap({}, { landingUrl: CP_SEARCH('다른 검색어') })],
    ['landingUrl 상품 페이지', affMap({}, { landingUrl: j(HTTPS, 'www.coupang.com/vp/products/1') })],
    ['keyword 비정규화', affMap({}, { keyword: ' 햄스터  케이지', landingUrl: CP_SEARCH('햄스터 케이지') })],
    ['source API', affMap({ source: 'API' })],
    ['v 2', affMap({ v: 2 })],
    ['provider 불일치', affMap({ provider: 'NAVER' })],
    ['subId 누락', (() => { const m = affMap(); delete m.subId; return m; })()],
    ['중복 keyword', (() => { const m = affMap(); m.entries.push({ ...m.entries[0], code: 'FAKE0002' }); return m; })()],
    ['__proto__', '{"v":1,"provider":"COUPANG","subId":"","source":"MANUAL","generatedAt":"2026-11-01","entries":[],"__proto__":{"x":1}}'],
    ['문법 오류(fail-closed)', '{"v":1,"provider":"COUPANG",}'],
    ['최상위 배열', '[]'],
  ];
  for (const [label, doc] of mapBad) expectAff(await affScan({ [M]: typeof doc === 'string' ? doc : JSON.stringify(doc) }), 'C10-AFF-FIELD', M, label);
  expectAff(await affScan({ 'server/affiliate/rates.csv': 'keyword,commission\nx,3\n' }), 'C10-AFF-FIELD', 'server/affiliate/rates.csv', '맵 디렉터리 CSV');
  expectAff(await affScan({ 'server/affiliate/naver.json': JSON.stringify(affMap({ provider: 'NAVER' })) }), 'C10-AFF-FIELD', 'server/affiliate/naver.json', 'NAVER 맵(affiliate=null 공급자)');
  // 짝: 유효 맵·빈 맵(259 커밋 형태)·무관 식별자·한글 고지 낱말
  expectClean(await affScan({ [M]: JSON.stringify(affMap()) }));
  expectClean(await affScan({ [M]: JSON.stringify(affMap({ subId: '', entries: [] })) }));
  expectNoAff(await affScan({ 'client/src/ok.ts': "export const missionCount = 0;\nexport const note = '수수료';\n" }), 'C10-AFF-FIELD', '무관 식별자·한글 문구');
});

// ── 산출물(C10-AFF-OUT) 픽스처: 제휴 켜진 L4 레이어 페이지 ─────────────────────
const NAVER_A = j('<a href="', HTTPS, 'search.shopping.naver.com/search/all?query=x" target="_blank" rel="noopener noreferrer nofollow">네이버에서 찾기</a>');
const NOTE_A = j('<p class="ws-t-meta ws-aff-note" id="ws-aff-a-1" data-ws-aff="note-a">', AFF_NOTE, '</p>');
const NOTE_B = j('<p class="ws-t-meta ws-aff-note" data-ws-aff="note-b">', AFF_NOTE, '</p>');
/** R4-3 고지 F — 페이지 하단 footer.ws-footer 직속. */
const NOTE_F = j('<p class="ws-t-meta ws-aff-note" data-ws-aff="note-f">', AFF_NOTE, '</p>');
const affA = (attrs, href = AFF_HREF) => j('<a href="', href, '" target="_blank" ', attrs, '>쿠팡에서 찾기</a>');
const AFF_A_OK = affA('rel="sponsored nofollow noopener noreferrer" aria-describedby="ws-aff-a-1"');
function affLayer({ noteA = NOTE_A, noteB = NOTE_B, link = AFF_A_OK, layer = 'L4', noteAAfter = false, wrapSearch = (x) => x } = {}) {
  return [
    `<aside class="ws-layer" id="ws-layer" data-ws-layer="${layer}" role="dialog" aria-labelledby="ws-layer-title" data-ws-id="supplyRequirements#req-cage">`,
    '<h2 id="ws-layer-title" data-ws-id="supplyItems#cage">케이지</h2>',
    noteB,
    '<p class="ws-meta">꼭 필요 · 오기 전</p>',
    wrapSearch(['<div class="ws-search">', '<h3>이 조건으로 찾기</h3>', '<p>검색어: <span class="ws-keyword">햄스터 케이지</span></p>', noteAAfter ? '' : noteA, link, NAVER_A, noteAAfter ? noteA : '', '</div>'].join('')),
    '</aside>',
  ].join('');
}
const affWire = (reqOver = {}, top = {}) => ({
  v: 3,
  route: { kind: 'TYPE', path: '/hamster/golden', typeId: 'hamster-golden' },
  layer: null,
  catalogUrl: '/data/catalog.v1.abcd1234.json',
  data: {
    types: [{ id: 'hamster-golden', slug: 'hamster/golden', displayName: '골든햄스터' }],
    requirements: [{ animalTypeId: 'hamster-golden', supplyItemId: 'cage', searchKeyword: '햄스터 케이지', sourceRefs: [0], aff: { COUPANG: AFF_CODE }, ...reqOver }],
    products: [], bundles: [], vets: [], testimonials: [],
  },
  sources: [{ url: j(HTTPS, 'example.org/care'), title: 'care guide' }],
  ...top,
});
const AFF_MAIN = '<main class="ws-page" data-ws-route="TYPE" data-ws-type="hamster-golden"><section data-ws-section="now"><h2>지금 필요한 것</h2></section></main>';
/** page() 의 기본 footer(제휴 산출물에서 실제 renderFooter 모양으로 바꾼다). */
const PAGE_FOOTER = '<footer><a href="/vet">병원</a><a href="/privacy">개인정보 처리방침</a></footer>';
/**
 * 281 M-1: 실제 마크업(server/src/prerender/pages/common.ts renderFooter · client/src/shell/Footer.tsx)과 같은 순서 —
 *   brand(로고) · links · note(의료) · [고지 F] · ©. attrs.footer = footer 인라인 style 등 변이용 속성 조각.
 */
const footerF = ({ note = NOTE_F, attrs = '', order = null } = {}) => {
  const parts = {
    brand: '<p class="ws-footer-brand"><span class="ws-footer-logo">WithSmall</span> <span class="ws-footer-tagline">작은 친구와 함께하는 첫 준비</span></p>',
    links: '<p class="ws-footer-links"><a href="/vet">병원</a> <a href="/privacy">개인정보 처리방침</a></p>',
    med: '<p class="ws-footer-note">의료 판단을 대신하지 않아요</p>',
    note,
    copy: '<p class="ws-footer-copy">© WithSmall</p>',
  };
  return [`<footer class="ws-footer"${attrs}>`, ...(order ?? ['brand', 'links', 'med', 'note', 'copy']).map((k) => parts[k]), '</footer>'].filter((x) => x !== '').join('\n');
};
/** 제휴 켜진 산출물 스캔. layerOpts·wire·mode·extra(o)·body·footerNote·footer(footer 전체 HTML, '' = 없음) 로 변이. */
async function affOut({ layerOpts = {}, wire = affWire(), mode = 'production', extra = noop, body = null, footerNote = NOTE_F, footer = null } = {}) {
  return scan(
    await makeRoot({
      source: (s) => Object.assign(s, affEngineClient()),
      output: (o) => {
        const html = page(body ?? `${AFF_MAIN}${affLayer(layerOpts)}`, wire);
        assert.ok(html.includes(PAGE_FOOTER), 'affOut: page() footer 모양이 바뀌었다');
        o['hamster/golden/index.html'] = html.replace(PAGE_FOOTER, () => footer ?? footerF({ note: footerNote }));
        extra(o);
      },
      manifest: (dg) => manifestFor(dg, { mode }),
    }),
  );
}
const OUT_PAGE = 'client/dist/hamster/golden/index.html';

test('C10-AFF-OUT 짝: 제휴 켜진 운영 산출물(고지 A·B·rel sponsored·describedby·ws-data v3) → clean, 기존(꺼짐) 산출물 → clean', async () => {
  expectClean(await affOut());
  expectClean(await affOut({ layerOpts: { layer: 'L7' } }));
  expectClean(scan(await makeRoot({ output: noop })));
});

test('C10-AFF-OUT 변이: 고지·rel·위치·숨김·개발 빌드·ws-data·호스트 형태', async () => {
  const cases = [
    ['rel sponsored 없음', { layerOpts: { link: affA('rel="nofollow noopener noreferrer" aria-describedby="ws-aff-a-1"') } }],
    ['describedby 없음', { layerOpts: { link: affA('rel="sponsored nofollow noopener noreferrer"') } }],
    ['describedby 다른 id', { layerOpts: { link: affA('rel="sponsored nofollow noopener noreferrer" aria-describedby="ws-layer-title"') } }],
    ['고지 A 없음', { layerOpts: { noteA: '' } }],
    ['고지 A 1글자 변경', { layerOpts: { noteA: NOTE_A.replace('수수료를', '수수료가') } }],
    ['고지 A 마침표 제거', { layerOpts: { noteA: NOTE_A.replace('습니다.<', '습니다<') } }],
    ['고지 A 앞뒤 공백', { layerOpts: { noteA: NOTE_A.replace('">이 게시물', '"> 이 게시물') } }],
    ['고지 A 버튼 뒤', { layerOpts: { noteAAfter: true } }],
    ['고지 A 숨김 클래스', { layerOpts: { noteA: NOTE_A.replace('ws-aff-note"', 'ws-aff-note ws-visually-hidden"') } }],
    ['고지 A hidden', { layerOpts: { noteA: NOTE_A.replace('<p ', '<p hidden ') } }],
    ['고지 A 툴팁', { layerOpts: { noteA: NOTE_A.replace('<p ', '<p title="x" ') } }],
    ['접기(details)', { layerOpts: { wrapSearch: (x) => `<details><summary>더보기</summary>${x}</details>` } }],
    ['고지 A nowrap', { layerOpts: { noteA: NOTE_A.replace('<p ', '<p style="white-space:nowrap" ') } }],
    ['고지 A 가 span', { layerOpts: { noteA: NOTE_A.replace('<p ', '<span ').replace('</p>', '</span>') } }],
    ['고지 B 없음', { layerOpts: { noteB: '' } }],
    ['고지 B 문구 변경', { layerOpts: { noteB: NOTE_B.replace('쿠팡', '쿠 팡') } }],
    ['고지 B 중복', { layerOpts: { noteB: `${NOTE_B}${NOTE_B}` } }],
    ['L5 정적 레이어', { layerOpts: { layer: 'L5' } }],
    ['상인 버튼 class 다름', { layerOpts: { link: affA('class="ws-btn ws-btn--fill" rel="sponsored nofollow noopener noreferrer" aria-describedby="ws-aff-a-1"') } }],
    ['개발 빌드에 제휴', { mode: 'development' }],
    ['code 위반 href', { layerOpts: { link: affA('rel="sponsored noopener" aria-describedby="ws-aff-a-1"', j(HTTPS, AFF_HOST, '/a/../x')) } }],
    ['대문자 호스트', { layerOpts: { link: affA('rel="sponsored noopener" aria-describedby="ws-aff-a-1"', j(HTTPS, AFF_HOST.toUpperCase(), '/a/', AFF_CODE)) } }],
    ['위장 하위 도메인', { layerOpts: { link: affA('rel="sponsored noopener" aria-describedby="ws-aff-a-1"', j(HTTPS, AFF_HOST, '.evil.example/a/', AFF_CODE)) } }],
    ['쿠팡 상품 페이지', { layerOpts: { link: affA('rel="noopener"', j(HTTPS, 'www.coupang.com/vp/products/123')) } }],
    ['단축 호스트 a', { layerOpts: { link: affA('rel="sponsored noopener" aria-describedby="ws-aff-a-1"', j(HTTPS, 'coupa', '.ng/abcd')) } }],
    ['ws-data v2 + aff', { wire: affWire({}, { v: 2 }) }],
    ['ws-data v3 aff 0', { wire: affWire({ aff: undefined }) }],
    ['ws-data aff 키 초과', { wire: affWire({ aff: { COUPANG: AFF_CODE, NAVER: 'FAKE0002' } }) }],
    ['ws-data aff code 위반', { wire: affWire({ aff: { COUPANG: 'javascript:x' } }) }],
    ['HTML 코드 ∉ ws-data', { wire: affWire({ aff: { COUPANG: 'FAKE0009' } }) }],
    ['ws-data 다른 자리 commission', { wire: affWire({}, { data: { ...affWire().data, products: [{ id: 'cp-001', commissionRate: 1 }] } }) }],
    ['a href 밖 제휴 호스트(텍스트)', { extra: (o) => { o['hamster/golden/index.html'] = o['hamster/golden/index.html'].replace('</main>', j('<p>', AFF_HOST, '</p></main>')); } }],
    ['짝 없는 고지(홈)', { extra: (o) => { o['index.html'] = o['index.html'].replace('</main>', `${NOTE_B}</main>`); } }],
    ['홈에 제휴 a', { extra: (o) => { o['index.html'] = o['index.html'].replace('</main>', j('<a href="', AFF_HREF, '" rel="sponsored noopener">쿠팡</a></main>')); } }],
    ['카탈로그에 aff', { extra: (o) => { o['data/catalog.v1.abcd1234.json'] = o['data/catalog.v1.abcd1234.json'].replace('"compatibilityRules":[]', '"compatibilityRules":[],"aff":{"COUPANG":"FAKE0001"}'); } }],
    ['sitemap 에 제휴 호스트', { extra: (o) => { o['sitemap.xml'] = o['sitemap.xml'].replace('</urlset>', j('<!-- ', AFF_HOST, ' --></urlset>')); } }],
  ];
  for (const [label, opts] of cases) expectAff(await affOut(opts), 'C10-AFF-OUT', null, label);
});

test('C10-AFF-OUT 281 고지 F(M-1·L-1): 개수·문구·숨김·짝 — 메시지 단언', async () => {
  const toMain = (x) => (o) => { o['hamster/golden/index.html'] = o['hamster/golden/index.html'].replace('</main>', () => `${x}</main>`); };
  const cases = [
    ['고지 F 없음(R4-3)', { footerNote: '' }, OUT_PAGE, '고지 F(data-ws-aff="note-f")가 footer.ws-footer 직속에 정확히 1개여야 한다(현재 0)'],
    ['고지 F 문구 변경', { footerNote: NOTE_F.replace('일정액의', '일정 금액의') }, OUT_PAGE, '고지 F 문구가 쿠팡 권장 원문과 바이트 불일치'],
    ['고지 F 중복', { footerNote: `${NOTE_F}${NOTE_F}` }, OUT_PAGE, '직속에 정확히 1개여야 한다(현재 2)'],
    ['고지 F 숨김 클래스', { footerNote: NOTE_F.replace('ws-aff-note"', 'ws-aff-note ws-visually-hidden"') }, OUT_PAGE, '고지 F 가 숨김·접힘·툴팁'],
    ['고지 F 접기(details)', { footerNote: `<details><summary>더보기</summary>${NOTE_F}</details>` }, OUT_PAGE, '고지 F(data-ws-aff="note-f")가 footer.ws-footer 직속에 정확히 1개여야 한다(현재 0)'],
    // L-1: footer 의 고지 F 는 그대로 두고 본문에 하나 더 — 본문 것은 짝 없음
    ['본문 F 추가(footer F 유지)', { extra: toMain(NOTE_F) }, OUT_PAGE, '짝 없는 고지 note-f'],
    ['짝 없는 고지 F(홈)', { extra: (o) => { o['index.html'] = o['index.html'].replace('</footer>', () => `${NOTE_F}</footer>`); } }, 'client/dist/index.html', '짝 없는 고지 note-f'],
  ];
  for (const [label, opts, file, needle] of cases) expectAffMsg(await affOut(opts), 'C10-AFF-OUT', file, needle, label);
  // 8번째(꺼짐 문서의 고지 F → 짝 없음)는 아래 「꺼진(off) 형태」 시험에서 같은 expectAffMsg 로 단언
});

test('C10-AFF-OUT 281 고지 F 위치(M-1): © 바로 앞 형제·footer 는 main·aside 뒤 body/앱 루트 직속 → 변이 FAIL, 실제 마크업 순서는 통과', async () => {
  expectClean(await affOut());
  expectClean(await affOut({ layerOpts: { layer: 'L7' } }));
  const layer = affLayer();
  const cases = [
    ['고지 F 가 로고 앞', { footer: footerF({ order: ['note', 'brand', 'links', 'med', 'copy'] }) }, '고지 F 가 © 요소(p.ws-footer-copy) 바로 앞 형제가 아니다'],
    ['고지 F 가 링크와 의료 안내 사이', { footer: footerF({ order: ['brand', 'links', 'note', 'med', 'copy'] }) }, '바로 앞 형제가 아니다'],
    ['고지 F 가 © 뒤', { footer: footerF({ order: ['brand', 'links', 'med', 'copy', 'note'] }) }, '바로 앞 형제가 아니다(© 뒤)'],
    ['고지 F 와 © 사이 글자', { footer: footerF({ note: `${NOTE_F}덧말` }) }, '고지 F 와 © 요소 사이에 글자·마크업'],
    ['© 없음', { footer: footerF({ order: ['brand', 'links', 'med', 'note'] }) }, '© 요소(p.ws-footer-copy)가 정확히 1개여야 한다(현재 0)'],
    ['footer 가 main 앞(문서 맨 위)', { footer: '', body: `${footerF()}${AFF_MAIN}${layer}` }, 'footer 는 main·레이어 aside 다음'],
    ['footer 가 main 과 aside 사이', { footer: '', body: `${AFF_MAIN}${footerF()}${layer}` }, 'footer 는 main·레이어 aside 다음'],
    ['footer 가 main 안', { footer: '', body: `${AFF_MAIN.replace('</main>', () => `${footerF()}</main>`)}${layer}` }, 'footer 는 main·레이어 aside 다음'],
    ['footer 가 레이어 aside 안', { footer: '', body: `${AFF_MAIN}${layer.replace(/<\/aside>$/, () => `${footerF()}</aside>`)}` }, 'footer.ws-footer 가 레이어 aside 안'],
    ['footer 가 감싼 div 안', { footer: `<div class="ws-wrap">${footerF()}</div>` }, '부모가 body·앱 루트(div#root) 가 아니다'],
  ];
  for (const [label, opts, needle] of cases) expectAffMsg(await affOut(opts), 'C10-AFF-OUT', OUT_PAGE, needle, label);
});

test('C10-AFF-OUT 281 고지 조상 인라인 style 축소(L-3): 작은 글자·누적 em·같은 색·scale·판정 불가 → FAIL, 보통 글자는 통과', async () => {
  const S = '조상 인라인 style 축소·위장';
  const wrapSearch = (style) => (x) => x.replace('<div class="ws-search">', () => `<div class="ws-search" style="${style}">`);
  const asideStyle = (style) => ({ body: `${AFF_MAIN}${affLayer().replace('<aside ', () => `<aside style="${style}" `)}` });
  const cases = [
    ['footer font-size 8px(고지 F)', { footer: footerF({ attrs: ' style="font-size:8px"' }) }, `고지 F ${S}`],
    ['footer font 단축 9px(고지 F)', { footer: footerF({ attrs: ' style="font:700 9px/1.2 sans-serif"' }) }, `고지 F ${S}`],
    ['footer 0.5rem(고지 F)', { footer: footerF({ attrs: ' style="font-size:0.5rem"' }) }, `고지 F ${S}`],
    ['footer 같은 색(고지 F)', { footer: footerF({ attrs: ' style="color:#fff;background:#fff"' }) }, `고지 F ${S}`],
    ['footer color rgba 알파 0(고지 F)', { footer: footerF({ attrs: ' style="color:rgba(0,0,0,0)"' }) }, `고지 F ${S}`],
    ['footer var() 글자 크기(판정 불가)', { footer: footerF({ attrs: ' style="font-size:var(--x)"' }) }, '판정 불가'],
    ['.ws-search 50%(고지 A)', { layerOpts: { wrapSearch: wrapSearch('font-size:50%') } }, `고지 A ${S}`],
    ['aside x-small 아래 xx-small(고지 B)', asideStyle('font-size:xx-small'), `고지 B ${S}`],
    ['aside 0.8em × .ws-search 0.7em 누적 8.96px(고지 A)', { body: `${AFF_MAIN}${affLayer({ wrapSearch: wrapSearch('font-size:0.7em') }).replace('<aside ', () => '<aside style="font-size:0.8em" ')}` }, `고지 A ${S}`],
    ['aside transform scale(0.3)(고지 B)', asideStyle('transform:scale(0.3)'), `고지 B ${S}`],
    ['aside zoom 0.5(고지 B)', asideStyle('zoom:0.5'), `고지 B ${S}`],
    ['aside 높이 + overflow hidden(고지 B)', asideStyle('max-height:4px;overflow:hidden'), `고지 B ${S}`],
    ['aside 주석으로 쪼갠 선언(고지 B)', asideStyle('font-size:/* x */6px'), `고지 B ${S}`],
  ];
  for (const [label, opts, needle] of cases) expectAffMsg(await affOut(opts), 'C10-AFF-OUT', OUT_PAGE, needle, label);
  // 짝: 보통 크기·다른 색 인라인 style 은 고지 축소가 아니다(오탐 0)
  const ok = [
    ['footer 14px·다른 색', { footer: footerF({ attrs: ' style="font-size:14px;color:#333;background:#fff"' }) }],
    ['aside 1.25rem·.ws-search 0.9em', { body: `${AFF_MAIN}${affLayer({ wrapSearch: wrapSearch('font-size:0.9em') }).replace('<aside ', () => '<aside style="font-size:1.25rem" ')}` }],
    ['footer font 단축 700 14px', { footer: footerF({ attrs: ' style="font:700 14px/1.5 sans-serif"' }) }],
  ];
  for (const [label, opts] of ok) {
    const res = await affOut(opts);
    assert.ok(!affFindings(res, 'C10-AFF-OUT').some((f) => String(f.message).includes(S) || String(f.message).includes('판정 불가')), `${label}: 축소 오탐 ${JSON.stringify(affFindings(res, 'C10-AFF-OUT'))}`);
  }
});

test('C10-AFF-OUT qa HIGH 속성 중복(fail-closed): style·class·aria-hidden 중복 → 해당 메시지로 FAIL, 정상 문서 통과', async () => {
  expectClean(await affOut());
  const D = '속성 중복';
  const cases = [
    // 파서는 마지막 값(style="")을, 브라우저는 첫 값(4px)을 쓴다
    ['footer style 중복(4px 뒤 빈 style)', { footer: footerF({ attrs: ' style="font-size:4px" style=""' }) }, `<footer> ${D}(style)`],
    // 브라우저는 첫 class(숨김), 파서는 마지막 class(정상 고지 class)
    ['고지 A class 중복(숨김 클래스 위장)', { layerOpts: { noteA: NOTE_A.replace('<p class="ws-t-meta ws-aff-note"', '<p class="ws-visually-hidden" class="ws-t-meta ws-aff-note"') } }, `<p> ${D}(class)`],
    // 브라우저는 첫 aria-hidden="true", 파서는 마지막 "false"
    ['고지 B aria-hidden 중복', { layerOpts: { noteB: NOTE_B.replace('<p ', '<p aria-hidden="true" ARIA-HIDDEN="false" ') } }, `<p> ${D}(aria-hidden)`],
  ];
  for (const [label, opts, needle] of cases) expectAffMsg(await affOut(opts), 'C10-AFF-OUT', OUT_PAGE, needle, label);
});

test('C10-AFF 단위: dupAttrNames·styleShrink transform — 판정 동일, 닫히지 않은 scale( 반복은 선형(2배 입력 → ≤3배 시간)', async () => {
  const { dupAttrNames } = await import('../lib/html.mjs');
  const { styleShrink } = await import('../lib/rules-affiliate.mjs');
  assert.deepEqual(dupAttrNames(' class="a" id="x" style="b"'), []);
  assert.deepEqual(dupAttrNames(' style="a" STYLE=\'b\' hidden hidden class=c'), ['style', 'hidden']);
  assert.deepEqual(dupAttrNames(' title="x=y" data-a="title"'), []);
  assert.equal(styleShrink('transform:scale(1)', 16).why, null);
  assert.equal(styleShrink('transform:scalex(0.9) scale3d(1, 1, 1) translate(2px)', 16).why, null);
  assert.match(styleShrink('transform:scale(0.3)', 16).why, /축소/);
  assert.match(styleShrink('transform:rotate(1deg) scaley(0.5)', 16).why, /축소/);
  assert.match(styleShrink('transform:scale(0.3', 16).why, /판정 불가/);
  const time = (fn) => {
    const r = [];
    for (let k = 0; k < 7; k++) {
      const t = process.hrtime.bigint();
      fn();
      r.push(Number(process.hrtime.bigint() - t) / 1e6);
    }
    // 부하·GC 잡음은 시간을 늘리기만 한다 → 7회 중 최솟값(중앙값은 3.04배로 흔들린 적 있음). 제곱 증가는 최솟값에도 남는다.
    return Math.min(...r);
  };
  const shapes = [
    ['닫히지 않은 scale( 반복', (n) => `transform:${'scale('.repeat(n)}`],
    ['닫히지 않은 scalex(1 반복', (n) => `transform:${'scalex(1 '.repeat(n)}`],
    ['scale 낱말 반복(괄호 없음)', (n) => `transform:${'scale'.repeat(n)}`],
    ['닫힌 scale(1) 반복', (n) => `transform:${'scale(1) '.repeat(n)}`],
  ];
  const rows = [];
  for (const [name, make] of shapes) {
    styleShrink(make(500), 16); // 워밍업
    const ms = [4000, 8000, 16000].map((n) => time(() => styleShrink(make(n), 16)));
    rows.push(`${name}: ${ms.map((x) => x.toFixed(2)).join(' / ')} ms`);
    // 2배 입력마다 3배 이하(7회 최솟값, 고정비·GC 잡음 바닥 2ms). 제곱이면 4배씩.
    for (let k = 1; k < ms.length; k++) assert.ok(ms[k] <= Math.max(ms[k - 1], 2) * 3, rows.join('\n'));
  }
  process.stdout.write(`# qa MED transform 시간(4천/8천/1만6천)\n${rows.map((r) => `#   ${r}`).join('\n')}\n`);
});

test('C10-AFF-OUT: 꺼진(off) 형태 — 일반 쿠팡 검색 링크·ws-data v2 는 규칙 0, aff 없는 v3 는 FAIL', async () => {
  const offLink = j('<a href="', CP_SEARCH('햄스터 케이지'), '" target="_blank" rel="noopener noreferrer nofollow">쿠팡에서 찾기</a>');
  expectClean(await affOut({ body: `${AFF_MAIN}${affLayer({ noteA: '', noteB: '', link: offLink })}`, wire: affWire({ aff: undefined }, { v: 2 }), footerNote: '' }));
  // R4-3: 제휴 a 0 인 문서의 고지 F 는 짝 없음 → FAIL(꺼짐 = 바이트 동일) — 281 L-1 메시지 단언
  expectAffMsg(await affOut({ body: `${AFF_MAIN}${affLayer({ noteA: '', noteB: '', link: offLink })}`, wire: affWire({ aff: undefined }, { v: 2 }) }), 'C10-AFF-OUT', OUT_PAGE, '짝 없는 고지 note-f', '꺼짐 문서에 고지 F');
  expectAff(await affOut({ body: `${AFF_MAIN}${affLayer({ noteA: '', noteB: '', link: offLink })}`, wire: affWire({ aff: undefined }) }), 'C10-AFF-OUT', OUT_PAGE, 'aff 0 인 v3');
});

test('C10-AFF 단위: importEdges·normalizeHostText·elementTree — 최악 모양 선형(2배씩 4단계)', async () => {
  const { importEdges, normalizeHostText, elementTree, coupangSearchHref } = await import('../lib/rules-affiliate.mjs');
  // 274: 구문 트리 기준(이름 순서 = 절 순서 — default 먼저)
  assert.deepEqual(
    importEdges("import a, { b as c, type D } from './x.js';\nexport * from './y';\nimport './z';\n").map((e) => [e.spec, e.names]),
    [['./x.js', ['default', 'b', 'D']], ['./y', ['*']], ['./z', []]],
  );
  assert.equal(importEdges("const s = \"import x from './p.js'\";\n// import y from './q.js'\n").length, 0);
  assert.equal(importEdges('const o = { import(p) { return p; } };\n').length, 0);
  assert.equal(importEdges('export const f = (p) => import(p);\n')[0].spec, null);
  assert.equal(normalizeHostText('LINK\\u002eCOUPANG%2Ecom'), 'link.coupang.com');
  assert.equal(normalizeHostText('\\x6cink\\u{2E}coupang.com'), 'link.coupang.com');
  assert.equal(coupangSearchHref(' 햄스터  케이지 '), CP_SEARCH('햄스터 케이지'));
  const time = (fn) => {
    const t = process.hrtime.bigint();
    fn();
    return Number(process.hrtime.bigint() - t) / 1e6;
  };
  // 274: 짝 괄호 없는 'import(a ' 반복은 구문 분석기가 깊은 중첩으로 RangeError — 모듈 캐시가 errors 로 바꿔 FAIL(fail-closed, 아래 274 시험).
  //   여기서는 선형 모양만: 삼항 동적 import·템플릿 보간 import 반복으로 바꿨다.
  const shapes = [
    ['import·export 키워드 반복(따옴표 없음)', importEdges, (n) => 'import export '.repeat(n)],
    ['삼항 안 비리터럴 동적 import 반복', importEdges, (n) => 'x ? import(p) : null;\n'.repeat(n)],
    ['템플릿 보간 안 import 반복', importEdges, (n) => "`${import('./p.js')}`;\n".repeat(n)],
    ['키워드 + 따옴표 반복', importEdges, (n) => "import '".repeat(n)],
    ['열린 div 반복 + 다른 닫는 태그', elementTree, (n) => `${'<div class="ws-search">'.repeat(n)}${'</span>'.repeat(n)}`],
    ['열고 닫기 짝 반복', elementTree, (n) => `${'<div>'.repeat(n)}${'</div>'.repeat(n)}`],
    ['점 표기 반복', normalizeHostText, (n) => '\\u002e%2e&#46;'.repeat(n)],
  ];
  const rows = [];
  for (const [name, fn, make] of shapes) {
    fn(make(500)); // 워밍업
    const ms = [2000, 4000, 8000, 16000].map((n) => time(() => fn(make(n))));
    rows.push(`${name}: ${ms.map((x) => x.toFixed(1)).join(' / ')} ms`);
    // 16배 입력에서 제곱이면 256배 — 64배 미만이면 선형으로 본다(작은 n 의 고정비 잡음 허용).
    assert.ok(ms[3] < Math.max(ms[0], 1) * 64, rows.join('\n'));
  }
  process.stdout.write(`# 260 최악 모양 시간(2천/4천/8천/1만6천)\n${rows.map((r) => `#   ${r}`).join('\n')}\n`);
});

test('C10-AFF 우회 시도(작성자 틀 밖): 대소문자 경로·import.meta.glob·Location 객체·한글 식별자·subId 은닉·자식 태그 고지·고지 class·meta refresh·CSS 숨김', async () => {
  const exp = 'server/src/engine/exposure.ts';
  const base = affEngineClient()[exp];
  expectAff(await affScan({ [exp]: `import './Providers.js';\n${base}` }), 'C10-AFF-IMPORT', exp, '대소문자 다른 경로(대소문자 무시 FS 에서는 같은 파일 — 어느 OS 든 FAIL)');
  expectAff(await affScan({ 'client/src/checklist/derive.ts': "export const all = import.meta.glob('../supply/*.tsx');\n" }), 'C10-AFF-IMPORT', 'client/src/checklist/derive.ts', 'import.meta.glob');
  expectAff(await affScan({ 'server/src/d1.ts': 'export const h = (q, s) => { s.writeHead(302, { Location: q.query.to }); s.end(); };\n' }), 'C10-AFF-REDIRECT', 'server/src/d1.ts', 'writeHead Location 객체');
  expectAff(await affScan({ 'server/src/d2.ts': 'export const h = (q, s) => s.status(302).set({ location: q.query.to }).end();\n' }), 'C10-AFF-REDIRECT', 'server/src/d2.ts', 'set({ location })');
  expectAff(await affScan({ 'server/src/engine/providers.ts': 'export const 수수료율 = 0.03;\n' }), 'C10-AFF-FIELD', 'server/src/engine/providers.ts', '한글 식별자');
  expectNoAff(await affScan({ 'server/src/prerender/x.ts': "export const NOTE = '일정액의 수수료를 제공받습니다.';\n" }), 'C10-AFF-FIELD', '고지 문구 문자열(식별자 아님)');
  expectAff(scan(await makeRoot({ source: (s) => Object.assign(s, affEngineClient()), seed: (sd) => { sd['curated-products.json'][0].수수료 = 1; } })), 'C10-AFF-FIELD', null, '시드 한글 키');
  expectAff(await affScan({ 'server/affiliate/coupang.json': JSON.stringify(affMap({ subId: 'rate=3.5% commission' })) }), 'C10-AFF-FIELD', 'server/affiliate/coupang.json', 'subId 에 수수료 정보 은닉');
  const hiddenChild = NOTE_A.replace(AFF_NOTE, j('<span style="display:none">', AFF_NOTE, '</span>'));
  expectAff(await affOut({ layerOpts: { noteA: hiddenChild } }), 'C10-AFF-OUT', OUT_PAGE, '숨긴 자식 span 으로 원문 일치 위장');
  expectAff(await affOut({ layerOpts: { noteB: NOTE_B.replace('ws-aff-note"', 'ws-aff-note ws-tiny"') } }), 'C10-AFF-OUT', OUT_PAGE, '고지 B 에 다른 class(CSS 축소 통로)');
  expectAff(await affOut({ extra: (o) => { o['index.html'] = o['index.html'].replace('<title>', '<meta http-equiv="refresh" content="0;url=/x"><title>'); } }), 'C10-AFF-OUT', 'client/dist/index.html', 'meta refresh');
  expectAff(await affOut({ extra: (o) => { o['assets/index-abc.css'] = '.a{color:red}@media (min-width:1px){.ws-search .ws-aff-note{display:none}}'; } }), 'C10-AFF-OUT', 'client/dist/assets/index-abc.css', 'CSS 로 고지 숨김');
  expectClean(await affOut({ extra: (o) => { o['assets/index-abc.css'] = '.ws-aff-note { color: var(--ws-ink-muted); margin: 0; }'; } }));
});

// ── 274 · C10-AFF 보강 — 260 QA(262b D3·D4·D5·D6) · Codex(1102_222214 MED 5·LOW 3) 재현 입력을 그대로 변이로, 정상 짝 1개 이상 ─────────
//   각 변이는 260 코드에서 C10 findings 0 이던 입력이다(Codex 표·QA probe run.mjs P1·P2·P5·P7·P9).
const REPO_ROOT = resolve(HERE, '..', '..');
/** 규칙 FAIL 중 메시지에 needle 이 든 것이 있어야 한다(같은 규칙의 다른 이유로 통과하는 것을 막는다). */
function expectAffMsg(res, rule, fileOrNull, needle, label) {
  expectAff(res, rule, fileOrNull, label);
  const hits = affFindings(res, rule).filter((f) => (fileOrNull === null || f.file === fileOrNull) && String(f.message).includes(needle));
  assert.ok(hits.length > 0, `${label}: ${rule} 메시지에 「${needle}」 기대, 실제 ${JSON.stringify(affFindings(res, rule))}`);
}

test('274 ① import 간선: 삼항 안 비리터럴 import()·템플릿 보간 안 import() → FAIL, 메서드 정의·문자열 속 import 는 통과', async () => {
  const exp = 'server/src/engine/exposure.ts';
  const base = affEngineClient()[exp];
  const bad = [
    ['Codex 삼항 비리터럴', `${base}export const load = (p) => true ? import(p) : null;\n`],
    ['삼항 리터럴', `${base}export const load = (c) => c ? import('./providers.js') : null;\n`],
    ['Codex 템플릿 보간 안 import()', `${base}export const t = \`\${import('./providers.js')}\`;\n`],
    ['보간 안 require', `${base}export const t = \`\${require('./search-links')}\`;\n`],
    ['require 별칭', `${base}const r = require;\nexport const t = r('./providers.js');\n`],
    ['createRequire', `import { createRequire } from 'node:module';\n${base}export const t = createRequire(import.meta.url)('./providers.js');\n`],
    ['import type 질의(typeof import)', `${base}export type P = typeof import('./providers.js');\n`],
  ];
  for (const [label, text] of bad) expectAff(await affScan({ [exp]: text }), 'C10-AFF-IMPORT', exp, label);
  // 276(Codex 재검증 MED 1): CJS helper 의 계산 멤버 module['require'] — 감시 루트 → helper.cjs(.cts) → providers
  expectAffMsg(
    await affScan({ [exp]: `import './helper.cjs';\n${base}`, 'server/src/engine/helper.cts': "export const p = module['require']('./providers.js');\n" }),
    'C10-AFF-IMPORT', exp, '제휴 모듈에 닿음', "Codex module['require']",
  );
  const ok = [
    ['메서드 정의 import(p) {} · 반환 타입 있는 메서드', `${base}export class C { import(p: string): string { return p; } }\nexport const o = { import(p) { return p; } };\n`],
    ['삼항 안 문자열', `${base}export const s = (c) => c ? 'import("./providers.js")' : null;\n`],
  ];
  for (const [label, text] of ok) expectNoAff(await affScan({ [exp]: text }), 'C10-AFF-IMPORT', label);
});

test('274 ② 배럴 재수출 별칭·지역 상수·재수출 사슬·원본 폐포 → FAIL, 무관 별칭·타입 별칭은 통과', async () => {
  const exp = 'server/src/engine/exposure.ts';
  const idx = 'server/src/engine/index.ts';
  const baseIdx = affEngineClient()[idx];
  const base = affEngineClient()[exp];
  const d = 'client/src/checklist/derive.ts';
  const cases = [
    ['Codex export { PROVIDERS as supplierConfig } from', { [idx]: `${baseIdx}export { PROVIDERS as supplierConfig } from './providers.js';\n`, [exp]: `import { supplierConfig } from './index.js';\n${base}` }, exp],
    ['QA P1 export { buildSearchLinks as mk } from', { [idx]: `${baseIdx}export { buildSearchLinks as mk } from './search-links.js';\n`, [exp]: `import { mk } from './index.js';\n${base}` }, exp],
    ['QA P2 export const mk = buildSearchLinks', { [idx]: `import { buildSearchLinks } from './search-links.js';\nexport const mk = buildSearchLinks;\n${baseIdx}`, [exp]: `import { mk } from './index.js';\n${base}` }, exp],
    ['지역 상수가 감싼 값(export const mk = { f: inner })', { [idx]: `import { buildSearchLinks as b } from './search-links.js';\nconst inner = [b];\nexport const mk = { f: inner };\n${baseIdx}`, [exp]: `import { mk } from './index.js';\n${base}` }, exp],
    ['재수출 사슬(index → export * hub → PROVIDERS as cfg)', { [idx]: `${baseIdx}export * from './hub.js';\n`, 'server/src/engine/hub.ts': "export { PROVIDERS as cfg } from './providers.js';\n", [exp]: `import { cfg } from './index.js';\n${base}` }, exp],
    ['네임스페이스 재수출(export * as ns from providers)', { [idx]: `${baseIdx}export * as ns from './providers.js';\n`, [exp]: `import { ns } from './index.js';\n${base}` }, exp],
    ['QA P5 helper → 배럴 {PROVIDERS as P}', { 'server/src/engine/helper.ts': "export { PROVIDERS as P } from './index.js';\n", 'server/src/engine/rules.ts': "import { P } from './helper.js';\nexport const evaluate = P;\n" }, 'server/src/engine/rules.ts'],
    ['클라 @ws/engine 별칭 이름', { [idx]: `${baseIdx}export { buildSearchLinks as makeLinks } from './search-links.js';\n`, [d]: "import { makeLinks } from '@ws/engine';\nexport const x = [makeLinks];\n" }, d],
    ['배럴 심볼 원본 파일의 폐포(hints.ts → search-links)', { [idx]: `${baseIdx}export { hint } from './hints.js';\n`, 'server/src/engine/hints.ts': "import { buildSearchLinks } from './search-links.js';\nexport const hint = () => buildSearchLinks;\n", [d]: "import { hint } from '@ws/engine';\nexport const x = [hint];\n" }, d],
  ];
  for (const [label, over, at] of cases) expectAff(await affScan(over), 'C10-AFF-IMPORT', at, label);
  const sl = "import { PROVIDERS } from './providers.js';\nexport interface SearchLink { href: string }\nexport const buildSearchLinks = () => PROVIDERS;\n";
  const ok = [
    ['무관 별칭(ORDER_HINTS as HINTS)', { [idx]: `${baseIdx}export { ORDER_HINTS as HINTS } from './domain.js';\n`, [exp]: `import { HINTS } from './index.js';\n${base}` }],
    ['타입 별칭(export type { SearchLink as SL })', { 'server/src/engine/search-links.ts': sl, [idx]: `${baseIdx}export type { SearchLink as SL } from './search-links.js';\n`, [d]: "import { ORDER_HINTS, type SL } from '@ws/engine';\nexport type Y = SL;\nexport const x = [ORDER_HINTS];\n" }],
    ['배럴 지역 상수(제휴 무관)', { [idx]: `import { ORDER_HINTS } from './domain.js';\nexport const LOCAL = ORDER_HINTS.length;\n${baseIdx}`, [d]: "import { LOCAL } from '@ws/engine';\nexport const x = [LOCAL];\n" }],
  ];
  for (const [label, over] of ok) expectNoAff(await affScan(over), 'C10-AFF-IMPORT', label);
});

test('274 ③ 호스트 인코딩·상수 결합: 이스케이프·결합·상수 보간 → FAIL, 동적 보간·일반 검색 호스트는 통과', async () => {
  const LC = j('coupa', 'ng.com');
  const bad = [
    ['Codex \\x6c', 'server/src/h1.ts', j("export const u = '", HTTPS, '\\x6cink.', LC, "/a/FAKE0001';\n")],
    ['\\u006c', 'client/src/h2.ts', j("export const u = '", HTTPS, '\\u006cink.', LC, "/a/';\n")],
    ['\\u{6c}', 'client/src/h3.ts', j("export const u = '\\u{6c}ink.", LC, "';\n")],
    ['8진 \\154', 'client/src/h4.ts', j("export const u = '\\154ink.", LC, "';\n")],
    ['QA P7 인접 리터럴 + 결합', 'server/src/engine/rules.ts', j("export const evaluate = '", HTTPS, "link.' + '", LC, "/a/';\n")],
    ['여러 줄·주석 사이 결합', 'client/src/h5.ts', j("export const u = '", HTTPS, "link' /* x */ +\n  '.' + ('", LC, "');\n")],
    ['QA P9 상수 보간 템플릿', 'server/src/engine/rules.ts', j('export const evaluate = `', HTTPS, "link${'.'}", LC, '/a/`;\n')],
    ['보간 안 상수 결합', 'client/src/h6.ts', j('export const u = `', HTTPS, "${'li' + 'nk.'}", LC, '`;\n')],
    ['시드 JSON \\u006c', 'server/seed/extra.json', j('[{"id":"x","note":"', HTTPS, '\\u006cink.', LC, '/a/FAKE0001"}]')],
    ['퍼센트 %6c', 'client/src/h7.ts', j("export const u = '", HTTPS, '%6cink.', LC, "';\n")],
    ['엔티티 &#108;', 'client/src/h8.tsx', j('export const A = () => <a href="', HTTPS, '&#108;ink.', LC, '/a/x">x</a>;\n')],
  ];
  for (const [label, file, text] of bad) expectAff(await affScan({ [file]: text }), 'C10-AFF-HOST', file, label);
  const ok = [
    ['동적 보간(알려진 한계 — 산출물 ⑦이 막음)', 'client/src/k1.ts', j('export const u = (h) => `', HTTPS, '${h}.', LC, '/a/`;\n')],
    ['일반 검색 결과 링크 결합', 'client/src/k2.ts', j("export const u = (k) => '", HTTPS, "www.coupang.com/np/search?q=' + encodeURIComponent(k);\n")],
    ['link 다른 호스트 결합', 'client/src/k3.ts', "export const u = 'link' + '.example.com';\n"],
  ];
  for (const [label, file, text] of ok) expectNoAff(await affScan({ [file]: text }), 'C10-AFF-HOST', label);
});

test('274 ④ 리다이렉트 우회: 계산 멤버·이스케이프 헤더·헤더 이름 식·메서드 참조 → FAIL, 상수 헤더·Map.set·내부 리터럴은 통과', async () => {
  const bad = [
    ["Codex s['redirect']", "export const h = (q, s) => s['redirect'](q.query.to);\n"],
    ['계산 멤버 결합', 'export const h = (q, s) => s["redi" + "rect"](302, q.query.to);\n'],
    ["계산 멤버 이스케이프 s['loc\\u0061tion']", "export const h = (q, s) => s['loc\\u0061tion'](q.query.to).end();\n"],
    ["Codex setHeader('Loc\\x61tion')+statusCode", "export const h = (q, s) => { s.setHeader('Loc\\x61tion', q.query.to); s.statusCode = 302; };\n"],
    ['계산 멤버 setHeader', "export const h = (q, s) => s['setHeader']('Location', q.query.to);\n"],
    ['헤더 이름 식', 'export const h = (q, s, k) => s.setHeader(k, q.query.to);\n'],
    ['writeHead 헤더 변수', 'export const h = (q, s, hd) => s.writeHead(302, hd);\n'],
    ['writeHead 계산 키', "export const h = (q, s) => s.writeHead(302, { ['Loc' + 'ation']: q.query.to });\n"],
    ['메서드 참조', 'export const h = (q, s) => { const r = s.redirect; return r(q.query.to); };\n'],
    ['.call', 'export const h = (q, s) => s.redirect.call(s, q.query.to);\n'],
    ['이스케이프 외부 URL', "export const h = (q, s) => s.redirect('\\x2f\\x2fevil.example');\n"],
  ];
  for (const [label, text] of bad) expectAff(await affScan({ 'server/src/rr.ts': text }), 'C10-AFF-REDIRECT', 'server/src/rr.ts', label);
  const ok = [
    ['상수 헤더', "export const h = (q, s) => { s.setHeader('Content-Type', 'text/plain'); s.setHeader('X-A', q.v); };\n"],
    ['Map.set·URLSearchParams.append', 'export const m = new Map();\nexport const put = (k, v, u) => { m.set(k, v); u.append(k, v); };\n'],
    ['req.header 읽기', "export const a = (req, k) => [req.header('authorization'), req.header(k)];\n"],
    ['계산 멤버 내부 리터럴', "export const ok = (q, s) => s['redirect'](303, '/save?ok=1');\n"],
  ];
  for (const [label, text] of ok) expectNoAff(await affScan({ 'server/src/rr.ts': text }), 'C10-AFF-REDIRECT', label);
});

test('274 ⑤ 출력: 버튼 style·속성·자식 차이, 고지 일반 선택자·조상·인라인 style·<style> 숨김 → FAIL, 실제 클라 CSS 는 통과', async () => {
  const R = 'rel="sponsored nofollow noopener noreferrer" aria-describedby="ws-aff-a-1"';
  const css = (text) => ({ extra: (o) => { o['assets/index-abc.css'] = text; } });
  const cases = [
    ['Codex 쿠팡 a style="font-size:64px"', { layerOpts: { link: affA(`style="font-size:64px" ${R}`) } }, '상인 링크와 다르다'],
    ['추가 data 속성', { layerOpts: { link: affA(`data-promo="1" ${R}`) } }, '상인 링크와 다르다'],
    ['rel 의 sponsored 밖 토큰 차이', { layerOpts: { link: affA('rel="sponsored nofollow noopener noreferrer ugc" aria-describedby="ws-aff-a-1"') } }, 'rel'],
    ['자식 <strong>', { layerOpts: { link: j('<a href="', AFF_HREF, '" target="_blank" ', R, '><strong>쿠팡에서 찾기</strong></a>') } }, '자식 구조'],
    ['Codex CSS p { display:none }', css('p { display:none }'), '고지'],
    ['조상 .ws-search nowrap', css('.ws-search{white-space:nowrap}'), '고지'],
    ['aside p font-size 0', css('aside p{font-size:0}'), '고지'],
    ['#ws-layer > p opacity 0', css('#ws-layer > p{opacity:0}'), '고지'],
    ['속성 선택자 [data-ws-aff] clip', css('[data-ws-aff]{clip-path:inset(50%)}'), '고지'],
    ['버튼 차등 a[rel~=sponsored]', css('a[rel~="sponsored"]{font-size:2em}'), '구별'],
    ['버튼 차등 [aria-describedby]', css('.ws-search [aria-describedby]{padding:2rem}'), '구별'],
    ['해석 불가 선택자 + 숨김', css('%x p{display:none}'), '판정 불가'],
    ['인라인 <style>', { extra: (o) => { o['hamster/golden/index.html'] = o['hamster/golden/index.html'].replace('</head>', '<style>p{visibility:hidden}</style></head>'); } }, '고지'],
    ['고지 인라인 style(숨김 아님)', { layerOpts: { noteA: NOTE_A.replace('<p ', '<p style="color:#eee" ') } }, '인라인 style'],
    // 276: :not 을 평가하게 된 뒤에도 — 고지를 빼지 않는 :not·평가 못 하는 인수는 여전히 FAIL
    [':not(.x) 는 고지를 빼지 않음', css('p:not(.ws-x){display:none}'), '고지'],
    [':not(:hover) 는 확실히 빼지 못함', css('p:not(:hover){display:none}'), '고지'],
    [':not(결합자 인수) 는 알 수 없음', css('p:not(div > p){display:none}'), '고지'],
  ];
  for (const [label, opts, needle] of cases) expectAffMsg(await affOut(opts), 'C10-AFF-OUT', null, needle, label);
  // 정상 짝: 실제 클라 CSS 전부(client/src/styles/*.css)를 산출물 CSS 로 — 고지·버튼 규칙 0
  // 275 A-1: client/src 아래 *.css 전부(styles/ 밖 animal/picker.css·checklist/checklist.css 포함) — 목록을 손으로 두지 않는다
  const { walk } = await import('../lib/files.mjs');
  const cssFiles = walk(join(REPO_ROOT, 'client', 'src')).filter((f) => f.endsWith('.css'));
  assert.ok(cssFiles.some((f) => f.replace(/\\/g, '/').endsWith('client/src/animal/picker.css')) && cssFiles.some((f) => f.replace(/\\/g, '/').endsWith('client/src/checklist/checklist.css')), `styles 밖 CSS 누락: ${cssFiles.length}개`);
  const real = cssFiles.map((f) => readFileSync(f, 'utf8')).join('\n');
  assert.ok(real.length > 1000, '실제 클라 CSS 를 읽지 못함');
  expectNoAff(await affOut(css(real)), 'C10-AFF-OUT', `실제 클라 CSS ${cssFiles.length}개`);
  // 275 A-1 오탐 회귀: Vite 가 줄인 번들 형태(@keyframes 의 from → 0%)·벤더 접두·@font-face 는 요소 선택자가 아니다
  expectNoAff(
    await affOut(css('@keyframes k{0%{opacity:0}to{opacity:1}}@-webkit-keyframes w{0%{opacity:0}50%{visibility:hidden}100%{opacity:1}}@font-face{font-family:x;font-display:swap;src:url(/f.woff2)}@media (min-width:1px){@keyframes m{from{opacity:0}}}')),
    'C10-AFF-OUT', '줄인 번들 @keyframes·@font-face',
  );
  // 짝: at-rule 을 지운 뒤에도 그 뒤 규칙은 그대로 검사한다
  expectAffMsg(await affOut(css('@keyframes k{0%{opacity:0}to{opacity:1}}p{display:none}')), 'C10-AFF-OUT', null, '고지', '@keyframes 뒤 일반 규칙');
  expectNoAff(await affOut(css('.ws-card p{display:none}\n.ws-search a{color:red}\n.ws-search a::after{content:"";display:none}\n.ws-search a:focus-visible{outline:2px solid}\n')), 'C10-AFF-OUT', '고지 밖 숨김·버튼 공통 규칙');
  // 276 오탐 회귀(Codex 재검증 LOW 5): 고지를 빼는 :not 규칙 — 숨김 선언이 있어도 고지에 적용되지 않는다
  expectNoAff(
    await affOut(css('p:not(.ws-aff-note){display:none}\np:not([data-ws-aff]){visibility:hidden}\n.ws-search p:not(.ws-t-meta, .ws-aff-note){white-space:nowrap}\n')),
    'C10-AFF-OUT', '고지 제외 :not 규칙',
  );
});

test('274 ⑥ 문법 오류·분석 실패 fail-closed: 감시 대상·전이 파일·배럴 구문 오류, 깊은 중첩 → FAIL, 감시 밖 파일은 무관', async () => {
  const exp = 'server/src/engine/exposure.ts';
  const base = affEngineClient()[exp];
  expectAffMsg(await affScan({ [exp]: `${base}export const broken = ;\n` }), 'C10-AFF-IMPORT', exp, '구문 오류', 'Codex export const broken = ;');
  expectAffMsg(await affScan({ 'server/src/engine/domain.ts': 'export const ORDER_HINTS = [1;\n' }), 'C10-AFF-IMPORT', 'server/src/engine/domain.ts', '구문 오류', '전이 파일 구문 오류');
  expectAffMsg(await affScan({ 'server/src/engine/index.ts': `${affEngineClient()['server/src/engine/index.ts']}export const = 1;\n` }), 'C10-AFF-IMPORT', 'server/src/engine/index.ts', '구문 오류', '배럴 구문 오류(클라 derive 가 배럴 심볼 원본 추적)');
  expectAffMsg(await affScan({ [exp]: `${base}${'import(a '.repeat(20000)}\n` }), 'C10-AFF-IMPORT', exp, '구문', '깊은 중첩(분석기 RangeError)');
  expectNoAff(await affScan({ 'server/src/other/x.ts': 'export const broken = ;\n' }), 'C10-AFF-IMPORT', '감시 밖 파일 구문 오류');
});

test('274 ⑦ 맵 규약 = 로더(prerender/affiliate.ts parseAffiliateMapText) — 같은 입력 짝 시험 + 스캐너 경로', async () => {
  const { mapProblems, jsonDuplicateKeys } = await import('../lib/rules-affiliate.mjs');
  const S = JSON.stringify;
  const two = (a, b) => {
    const m = affMap();
    m.entries = [{ keyword: '햄스터 케이지', landingUrl: CP_SEARCH('햄스터 케이지'), code: a }, { keyword: '햄스터 베딩', landingUrl: CP_SEARCH('햄스터 베딩'), code: b }];
    return m;
  };
  const cases = [
    ['정상', S(affMap()), 'accept'],
    ['정상 빈 맵', S(affMap({ subId: '', entries: [] })), 'accept'],
    ['정상 두 항목', S(two('FAKE0001', 'FAKE0002')), 'accept'],
    ['Codex 코드 중복', S(two('FAKE0001', 'FAKE0001')), 'reject'],
    ['Codex 2026-02-30', S(affMap({ generatedAt: '2026-02-30' })), 'reject'],
    ['Codex 시각 형식', S(affMap({ generatedAt: '2026-11-02T00:00:00Z' })), 'reject'],
    ['원문 중복 키(최상위)', S(affMap()).replace('{"v":1', '{"v":1,"v":1'), 'reject'],
    ['원문 중복 키(항목)', S(affMap()).replace(`"code":"${AFF_CODE}"`, `"code":"${AFF_CODE}","code":"${AFF_CODE}"`), 'reject'],
    ['키워드 중복', (() => { const m = affMap(); m.entries.push({ ...m.entries[0], code: 'FAKE0002' }); return S(m); })(), 'reject'],
    ['최상위 추가 키', S(affMap({ rate: 1 })), 'reject'],
    ['항목 추가 키', S(affMap({}, { price: 1 })), 'reject'],
    ['subId 누락', (() => { const m = affMap(); delete m.subId; return S(m); })(), 'reject'],
    ['v 2', S(affMap({ v: 2 })), 'reject'],
    ['source API', S(affMap({ source: 'API' })), 'reject'],
    ['provider NAVER', S(affMap({ provider: 'NAVER' })), 'reject'],
    ['subId 형식', S(affMap({ subId: 'a b' })), 'reject'],
    ['landingUrl 불일치', S(affMap({}, { landingUrl: CP_SEARCH('다른') })), 'reject'],
    ['keyword 비정규화', S(affMap({}, { keyword: ' 햄스터 케이지' })), 'reject'],
    ['keyword 빈 값', S(affMap({}, { keyword: '', landingUrl: CP_SEARCH('') })), 'reject'],
    ['code 형식', S(affMap({}, { code: 'ab' })), 'reject'],
    ['__proto__', S(affMap()).replace('{"v":1', '{"__proto__":{"x":1},"v":1'), 'reject'],
    ['entries 객체', S(affMap({ entries: {} })), 'reject'],
    ['최상위 배열', '[]', 'reject'],
    ['문법 오류', '{"v":1,', 'reject'],
    ['BOM(276 Codex 재검증 LOW 7)', String.fromCharCode(0xfeff) + S(affMap()), 'reject'],
    ['BOM 빈 맵', String.fromCharCode(0xfeff) + S(affMap({ subId: '', entries: [] })), 'reject'],
  ];
  // 로더 쪽 — tsx 로 실제 TS 모듈을 적재(같은 입력 원문)
  const dir = mkdtempSync(join(tmpdir(), 'aff-pair-'));
  made.push(dir);
  const runner = join(dir, 'pair.mjs');
  writeFileSync(runner, [
    "import { pathToFileURL } from 'node:url';",
    'const m = await import(pathToFileURL(process.argv[2]).href);',
    "let s = ''; for await (const c of process.stdin) s += c;",
    'const raws = JSON.parse(s);',
    "const text = typeof m.parseAffiliateMapText === 'function';",
    "const out = raws.map((r) => { try { text ? m.parseAffiliateMapText(r) : m.parseAffiliateMap(JSON.parse(r)); return 'accept'; } catch { return 'reject'; } });",
    'process.stdout.write(JSON.stringify({ text, out }));',
  ].join('\n'));
  const r = spawnSync(process.execPath, ['--import', 'tsx', runner, join(REPO_ROOT, 'server', 'src', 'prerender', 'affiliate.ts')], { cwd: REPO_ROOT, input: JSON.stringify(cases.map((c) => c[1])), encoding: 'utf8' });
  assert.equal(r.status, 0, `로더 짝 실행 실패: ${String(r.stderr).slice(0, 400)}`);
  const loader = JSON.parse(r.stdout);
  assert.ok(loader.text, 'prerender/affiliate.ts 에 parseAffiliateMapText(원문 검사 — 273) 가 없다');
  const rows = [];
  cases.forEach(([label, raw, want], i) => {
    const scanner = mapProblems(raw, 'coupang.json').length === 0 ? 'accept' : 'reject';
    rows.push(`${label}: 로더 ${loader.out[i]} · 스캐너 ${scanner}`);
    assert.equal(loader.out[i], want, `${label}: 로더 기대 ${want}`);
    assert.equal(scanner, loader.out[i], `${label}: 스캐너(${scanner}) ≠ 로더(${loader.out[i]})`);
  });
  process.stdout.write(`# 274 맵 규약 짝(로더 parseAffiliateMapText ↔ 스캐너 mapProblems)\n${rows.map((x) => `#   ${x}`).join('\n')}\n`);
  assert.deepEqual(jsonDuplicateKeys('{"a":1,"b":{"a":2},"c":[{"d":1},{"d":2}]}'), [], '다른 객체의 같은 키는 중복 아님');
  assert.deepEqual(jsonDuplicateKeys('{"a":1,"\\u0061":2}'), ['a'], '이스케이프된 같은 키');
  // 스캐너 경로(파일) — C10-AFF-FIELD
  const M = 'server/affiliate/coupang.json';
  for (const label of ['Codex 코드 중복', 'Codex 2026-02-30', 'Codex 시각 형식', '원문 중복 키(최상위)', 'BOM 빈 맵']) {
    expectAff(await affScan({ [M]: cases.find((c) => c[0] === label)[1] }), 'C10-AFF-FIELD', M, label);
  }
  expectClean(await affScan({ [M]: S(two('FAKE0001', 'FAKE0002')) }));
});

test('274 ⑧ 전체 HTML 검사(checkHtmlAff) 선형 — 블록 배수 대비 시간 비율 단언', async () => {
  const { checkHtmlAff } = await import('../lib/rules-affiliate.mjs');
  const blockHtml = (i) => [
    '<aside class="ws-layer" data-ws-layer="L4">', NOTE_B,
    '<div class="ws-search">', NOTE_A.replace('ws-aff-a-1', `ws-aff-a-${i}`),
    affA(`rel="sponsored nofollow noopener noreferrer" aria-describedby="ws-aff-a-${i}"`), NAVER_A, '</div></aside>',
  ].join('');
  const html = (n) => page(Array.from({ length: n }, (_, i) => blockHtml(i)).join(''), affWire());
  const time = (h) => {
    let best = Infinity;
    for (let k = 0; k < 3; k++) {
      const t = process.hrtime.bigint();
      checkHtmlAff(h, 'x.html', false, () => {});
      best = Math.min(best, Number(process.hrtime.bigint() - t) / 1e6);
    }
    return best;
  };
  time(html(50)); // 워밍업
  const sizes = [200, 400, 800, 1600];
  const ms = sizes.map((n) => time(html(n)));
  const row = sizes.map((n, k) => `${n}=${ms[k].toFixed(1)}ms`).join(' / ');
  process.stdout.write(`# 274 checkHtmlAff 블록 수별 최소 시간: ${row} (비율 ${(ms[3] / Math.max(ms[0], 1)).toFixed(1)}배, 입력 8배)\n`);
  // 입력 8배: 선형 ≈ 8배, 제곱 ≈ 64배 — 24배 미만이면 선형 근사로 본다(260 의 800 블록 1,937ms 는 이 기준에서 FAIL).
  assert.ok(ms[3] < Math.max(ms[0], 1) * 24, row);
});

test('274 ⑨ 감시 목록(QA D5)·별칭 표(QA D6): 265 신규 파일 도달 FAIL, 표 밖 별칭·#·~ 지정자 FAIL, 실제 tsconfig·vite 별칭 = ALIASES', async () => {
  const { ALIASES, CLIENT_LINK_COMPONENTS, readAliasConfig } = await import('../lib/rules-affiliate.mjs');
  assert.ok(CLIENT_LINK_COMPONENTS.includes('client/src/supply/searchLinks.ts') && CLIENT_LINK_COMPONENTS.includes('client/src/supply/AffNote.tsx'), 'D5 목록');
  const extra = { 'client/src/supply/searchLinks.ts': 'export const renderSearchLinks = (x) => x;\n', 'client/src/supply/AffNote.tsx': 'export default function AffNote() { return null; }\n' };
  expectAffMsg(await affScan({ ...extra, 'client/src/home/HomeB.tsx': "import { renderSearchLinks } from '../supply/searchLinks';\nexport default function HomeB() { return renderSearchLinks; }\n" }), 'C10-AFF-IMPORT', 'client/src/home/HomeB.tsx', '상인 링크', 'D5 searchLinks.ts');
  expectAffMsg(await affScan({ ...extra, 'client/src/checklist/setupStore.ts': "import AffNote from '../supply/AffNote';\nexport const s = AffNote;\nexport type S = 1;\n" }), 'C10-AFF-IMPORT', 'client/src/checklist/setupStore.ts', '상인 링크', 'D5 AffNote.tsx');
  // D6 — 실제 저장소 설정 자동 대조
  const real = readAliasConfig(REPO_ROOT);
  const table = (file) => Object.fromEntries(real.filter((a) => a.file === file).map((a) => [a.key, a.target]));
  assert.deepEqual(real.filter((a) => a.problem), [], '실제 별칭 설정 해석 불가 항목');
  assert.deepEqual(table('client/tsconfig.json'), { ...ALIASES }, 'client/tsconfig.json paths ≠ ALIASES');
  assert.deepEqual(table('client/vite.config.ts'), { ...ALIASES }, 'client/vite.config.ts resolve.alias ≠ ALIASES');
  assert.deepEqual(real.filter((a) => a.file !== 'client/tsconfig.json' && a.file !== 'client/vite.config.ts'), [], '다른 tsconfig 에 paths');
  // D6 — 픽스처: 표 밖 별칭·대상 불일치·해석 불가 형식 FAIL, 실제 설정 복사본은 통과
  const tsRaw = readFileSync(join(REPO_ROOT, 'client', 'tsconfig.json'), 'utf8');
  const viteRaw = readFileSync(join(REPO_ROOT, 'client', 'vite.config.ts'), 'utf8');
  const TS = 'client/tsconfig.json';
  const VITE = 'client/vite.config.ts';
  expectAffMsg(await affScan({ [TS]: tsRaw.replace('"paths": {', '"paths": {\n      "~aff": ["../server/src/engine/providers.ts"],') }), 'C10-AFF-IMPORT', TS, '표 밖 별칭', 'tsconfig 표 밖 별칭');
  expectAffMsg(await affScan({ [VITE]: viteRaw.replace('alias: {', "alias: {\n      '#aff': fromHere('../server/src/engine/providers.ts'),") }), 'C10-AFF-IMPORT', VITE, '표 밖 별칭', 'vite 표 밖 별칭');
  expectAffMsg(await affScan({ [VITE]: viteRaw.replace("'@ws/copy': fromHere('../server/src/prerender/copy.ts')", "'@ws/copy': fromHere('../server/src/engine/providers.ts')") }), 'C10-AFF-IMPORT', VITE, '다르다', 'vite 대상 불일치');
  expectAffMsg(await affScan({ [VITE]: viteRaw.replace('alias: {', "alias: [{ find: 'x', replacement: 'y' }], aliasOld: {") }), 'C10-AFF-IMPORT', VITE, '객체 리터럴이 아니다', 'vite 배열 alias');
  const d = 'client/src/checklist/derive.ts';
  expectAff(await affScan({ [d]: "import { x } from '~aff/links';\nexport const y = x;\n" }), 'C10-AFF-IMPORT', d, '~ 지정자');
  expectAff(await affScan({ [d]: "import { x } from '#aff';\nexport const y = x;\n" }), 'C10-AFF-IMPORT', d, '# 지정자(package imports)');
  expectNoAff(await affScan({ [TS]: tsRaw, [VITE]: viteRaw }), 'C10-AFF-IMPORT', '실제 tsconfig·vite 복사본');
});

// ── 354(Kenny 2026-11-23): 생성 이미지 사진 기록 C6-IMG AI 분기 · 상품 칸 생성 이미지 금지 C6-IMG-AI-PRODUCT ─────────────
const aiPhoto = (over = {}) => ({
  id: 'ph-02', scene: 'x', slot: 'intro-2', query: 'q', source: 'CODEX', license: 'AI_GENERATED', author: null, sourceUrl: null, licenseUrl: null,
  downloadedAt: null, modified: false, status: 'READY', generatedAt: '2026-09-20', promptPath: 'docs/assets/prompts/intro-2.md',
  asset: '/assets/photos/intro-2.webp', speciesCheck: { checkedBy: 'op', checkedAt: '2026-09-21' }, ...over,
});
const aiFiles = (s) => {
  s['docs/assets/prompts/intro-2.md'] = '# intro-2 prompt\n';
  s['client/public/assets/photos/intro-2.webp'] = 'RIFF';
};

test('C6-IMG(354): 완전한 AI_GENERATED 사진 + 프롬프트·배포 파일 실재 → C6 없음', async () => {
  const res = scan(await makeRoot({ source: aiFiles, seed: (d) => { d['photos.json'].push(aiPhoto()); } }));
  assert.ok(!rulesOf(res, 'FAIL').includes('C6-IMG'), JSON.stringify(res.json?.findings));
});

test('C6-IMG(354): AI_GENERATED 기록 누락·기계 서명·원본 URL·파일 없음 → 실패', async () => {
  const bad = [
    { source: 'WIKIMEDIA' },
    { generatedAt: null },
    { promptPath: 'prompts/intro-2.md' },
    { asset: '/assets/products/intro-2.webp' },
    { speciesCheck: null },
    { speciesCheck: { checkedBy: 'AI_DRAFT', checkedAt: '2026-09-21' } },
    { speciesCheck: { checkedBy: 'Codex', checkedAt: '2026-09-21' } },
    { speciesCheck: { checkedBy: 'op', checkedAt: '2026-09-19' } },
    { sourceUrl: j(HTTPS, 'commons.wikimedia.org/wiki/File:p.jpg') },
  ];
  for (const over of bad) {
    expectFail(scan(await makeRoot({ source: aiFiles, seed: (d) => { d['photos.json'].push(aiPhoto(over)); } })), 'C6-IMG');
  }
  // 파일이 저장소에 없으면 실패(프롬프트·배포 파일 각각).
  expectFail(scan(await makeRoot({ seed: (d) => { d['photos.json'].push(aiPhoto()); } })), 'C6-IMG');
  const noPrompt = (s) => { s['client/public/assets/photos/intro-2.webp'] = 'RIFF'; };
  expectFail(scan(await makeRoot({ source: noPrompt, seed: (d) => { d['photos.json'].push(aiPhoto()); } })), 'C6-IMG');
});

test('C6-IMG-AI-PRODUCT(354): 상품 행에 생성 사용권·생성 도구·생성 기록 키·사진 경로 → 실패, 정상 상품은 없음', async () => {
  const ok = scan(await makeRoot({}));
  assert.ok(!rulesOf(ok).includes('C6-IMG-AI-PRODUCT'), JSON.stringify(ok.json?.findings));
  const bad = [
    { imageLicense: 'AI_GENERATED' },
    { imageLicense: 'ai-generated' },
    { imageLicense: 'CODEX' },
    { imageLicense: 'agy' },
    { imageAsset: '/assets/items/cage.webp' },
    { imageAsset: '/assets/photos/intro-1.webp' },
    { promptPath: 'docs/assets/prompts/cage.md' },
    { generatedAt: '2026-09-20' },
    { speciesCheck: { checkedBy: 'op', checkedAt: '2026-09-21' } },
  ];
  for (const over of bad) {
    expectFail(scan(await makeRoot({ seed: (d) => { Object.assign(d['curated-products.json'][0], over); } })), 'C6-IMG-AI-PRODUCT');
  }
  // 상품 행이 아닌 사진 행의 AI_GENERATED 는 이 규칙 대상이 아니다.
  const ph = scan(await makeRoot({ source: aiFiles, seed: (d) => { d['photos.json'].push(aiPhoto()); } }));
  assert.ok(!rulesOf(ph).includes('C6-IMG-AI-PRODUCT'), JSON.stringify(ph.json?.findings));
});

// ── 359 단계 6: C6-IMG-SPECIES — 사진 id 와 라우트 종·프로필·품목 범위(「앵무 라우트 햄스터 사진 id 0」), T19~T22 + 장면 표 패리티(T23 일부) ─────────────
//   합성 픽스처(실제 종 사실 아님): budgie·lovebird-peach(PARROT) 와 hamster-dwarf(SMALL_MAMMAL, 장면 비허용)가 골든과 같은 cp-syrian 을 공유한다.
//   소스 규칙 C6-IMG-SPECIES-SRC 시험은 이 파일 끝.
const SP_PHOTO = (id, over = {}) => aiPhoto({ id, slot: 'intro-3', promptPath: `docs/assets/prompts/${id}.md`, asset: `/assets/photos/${id}.webp`, ...over });
const SP_IDS = ['ph-08', 'ph-03', 'ph-budgie-spec', 'ph-cp-syrian-cage'];
const spFiles = (s) => {
  for (const id of SP_IDS) {
    s[`docs/assets/prompts/${id}.md`] = `# ${id}\n`;
    s[`client/public/assets/photos/${id}.webp`] = 'RIFF';
  }
};
const spType = (id, slug, group) => ({
  id, slug, group, displayName: `픽스처 ${id}`, status: 'ACTIVE', aliases: [], taxonId: 'tx-fixture', careProfileId: 'cp-syrian', careOverrides: {}, oneLiner: null, ...meta({ contentKind: 'CARE' }),
});
const spSeed = (extra = noop) => (d) => {
  d['animal-types.json'] = d['animal-types.json'].filter((t) => t.id !== 'hamster-dwarf');
  d['animal-types.json'].push(spType('budgie', 'parrot/budgie', 'PARROT'), spType('lovebird-peach', 'parrot/lovebird-peach', 'PARROT'), spType('hamster-dwarf', 'hamster/dwarf', 'SMALL_MAMMAL'));
  // 390: 고지를 싣는 SP_GI 타입은 타입 행이 GENERAL_INFO.
  for (const t of d['animal-types.json']) if (SP_GI.has(t.id)) Object.assign(t, general390Meta({ contentKind: 'CARE' }));
  d['photos.json'].push(
    SP_PHOTO('ph-08'),
    SP_PHOTO('ph-03'),
    SP_PHOTO('ph-budgie-spec', { scope: { use: 'spec', animalTypeId: 'budgie' } }),
    SP_PHOTO('ph-cp-syrian-cage', { scope: { use: 'item', careProfileId: 'cp-syrian', supplyItemId: 'cage' } }),
    { id: 'ph-dwarf-spec', scene: 'x', slot: 'intro-9', query: 'q', source: null, license: null, author: null, sourceUrl: null, downloadedAt: null, modified: false, status: 'SLOT', scope: { use: 'spec', animalTypeId: 'hamster-dwarf' } },
  );
  extra(d);
};
const SP_PAGES = { budgie: 'parrot/budgie/index.html', 'lovebird-peach': 'parrot/lovebird-peach/index.html', 'hamster-dwarf': 'hamster/dwarf/index.html', 'hamster-golden': 'hamster/golden/index.html' };
const SP_GI = new Set(['budgie', 'lovebird-peach']);
// common.ts photoTile / PhotoTile.tsx: AI 사진은 틀 안에 img 하나(Kenny 12/11 — 화면 표기 없음).
const spImg = (id, asset = `/assets/photos/${id}.webp`, slot = 'ws-spec-sec-photo') =>
  `<span class="ws-photo-frame ${slot}"><img class="ws-photo" src="${asset}" alt="" loading="lazy" decoding="async" data-ws-photo="${id}"></span>`;
const spNoFrame = (id) => `<img class="ws-photo" src="/assets/photos/${id}.webp" alt="" loading="lazy" decoding="async" data-ws-photo="${id}">`;
const spData = (ws = {}) => ({ types: [], requirements: [], products: [], bundles: [], vets: [], testimonials: [], ...ws });
/** 타입 페이지 하나 — body 는 main 안 마크업, ws 는 ws-data data 덮어쓰기(types·requirements). */
const spPage = (typeId, body = '', ws = {}) =>
  page(
    `<main class="ws-page" data-ws-route="TYPE" data-ws-type="${typeId}"><h1>픽스처</h1>${SP_GI.has(typeId) ? `<p>${GI_NOTICE}</p>` : ''}${body}</main>`,
    { v: 1, route: { kind: 'TYPE', path: `/${SP_PAGES[typeId].replace('/index.html', '')}`, typeId }, layer: null, catalogUrl: '/data/catalog.v1.abcd1234.json', data: spData(ws) },
  );
/** pages: { typeId: [body, ws] } — 주지 않은 타입은 빈 페이지. home: [홈 main 본문, ws](선택). */
const spOut = (pages = {}, home = null) => (o) => {
  for (const tid of Object.keys(SP_PAGES)) o[SP_PAGES[tid]] = spPage(tid, ...(pages[tid] ?? []));
  if (home !== null) o['index.html'] = page(`<main class="ws-page" data-ws-route="HOME">${home[0]}</main>`, { v: 1, data: spData(home[1]) });
};
const spManifest = (digest) => {
  const m = manifestFor(digest);
  for (const tid of ['budgie', 'lovebird-peach', 'hamster-dwarf']) m.routes.push({ path: `/${SP_PAGES[tid].replace('/index.html', '')}`, file: SP_PAGES[tid], kind: 'TYPE', typeId: tid, indexable: false });
  return m;
};
const spOf = (res) => (res.json?.findings ?? []).filter((f) => f.rule === 'C6-IMG-SPECIES');
async function spScan(pages, { home = null, seed = noop } = {}) {
  return scan(await makeRoot({ source: spFiles, seed: spSeed(seed), output: spOut(pages, home), manifest: spManifest }));
}
function expectSp(res, re, label) {
  expectFail(res, 'C6-IMG-SPECIES');
  assert.ok(spOf(res).some((f) => re.test(f.message)), `${label}: ${re} 기대, 실제 ${JSON.stringify(spOf(res))}`);
}
const typePhotos = (id, photos) => ({ id, slug: 'x', displayName: 'x', photos });
const pp = (photoId) => ({ photoId, asset: `/assets/photos/${photoId}.webp`, aiGenerated: true });

// 415 검토 재현: 검사기 수정 전에 이름 필터로 실패를 확인한다.
for (const slot of ['photos', 'homeScenes']) {
  for (const [label, value] of [
    ['photoId 삭제', { asset: '/assets/photos/ph-08.webp' }],
    ['photoId 숫자', { ...pp('ph-08'), photoId: 7 }],
    ['asset 삭제', { photoId: 'ph-08', aiGenerated: true }],
    ['null', null], ['문자열', '/assets/photos/ph-08.webp'],
  ]) {
    test(`C6-IMG-SPECIES 415 shape ${slot}: ${label}`, async () => {
      const key = slot === 'photos' ? 'spec' : 'startSpecCheck';
      expectSp(await spScan({ 'hamster-golden': ['', { types: [{ id: 'hamster-golden', [slot]: { [key]: value } }] }] }), /형식/, label);
    });
  }
}
// 417: manifest 밖 파일도 검사하고, URL 표기가 달라도 같은 시드 사진으로 판정한다.
for (const file of ['extra.html', 'nested/extra.html', 'coverage/extra.html']) {
  test(`C6-IMG-SPECIES 417 unlisted: ${file}`, async () => {
    const res = scan(await makeRoot({ source: spFiles, seed: spSeed(), manifest: spManifest, output: (o) => {
      spOut()(o);
      o[file] = page(`<div data-ws-id="animalTypes#hamster-golden">${spNoFrame('ph-08')}</div>`);
    } }));
    expectSp(res, /틀 구조/, file);
    assert.ok(spOf(res).some((f) => f.file === `client/dist/${file}` && /틀 구조/.test(f.message) && f.line > 0));
  });
}
// 417-url-review regression begin: 기존 시험/단언은 그대로 두고 재현만 추가한다.
test('417-url-review parser: 중복 속성은 대소문자 무관 첫 값·빈 값 보존', async () => {
  const { parseAttrs, tags, scripts } = await import('../lib/html.mjs');
  assert.deepEqual(parseAttrs('CONTENT="first" content="last" hidden HIDDEN="false"'), { content: 'first', hidden: '' });
  assert.equal(tags('<meta property="og:image" content="first" CONTENT="last">')[0].attrs.content, 'first');
  assert.equal(scripts('<script type="application/ld+json" TYPE="application/json">{}</script>')[0].attrs.type, 'application/ld+json');
});
test('417-url-review parser: 숫자 엔티티 경계·세미콜론·단일 해제', async () => {
  const { decodeEntities, textNodes } = await import('../lib/html.mjs');
  assert.equal(decodeEntities('&#47assets &#x2F&#97ssets &#X2f;assets'), '/assets /assets /assets');
  // 16진수는 a까지 소비한다. 이 문자열을 /assets로 오해석하면 안 된다.
  assert.equal(decodeEntities('&#x2Fassets'), '\u02fassets');
  assert.equal(decodeEntities('&amp;#47assets &unknown; &#xZ;'), '&#47assets &unknown; &#xZ;');
  assert.equal(textNodes('<p>&#65BC 예시</p>')[0].text, 'ABC 예시');
});
for (const [label, body] of [
  ['meta content 중복', '<meta property="og:image" content="/assets/photos/ph-budgie-spec.webp" CONTENT="/mascots/budgie.svg">'],
  ['meta property 중복', '<meta PROPERTY="og:image" property="description" content="/assets/photos/ph-budgie-spec.webp">'],
  ['img src 중복', '<img src="/assets/photos/ph-budgie-spec.webp" SRC="/mascots/budgie.svg" alt="">'],
  ['link href 중복', '<link rel="image_src" href="/assets/photos/ph-budgie-spec.webp" HREF="/mascots/budgie.svg">'],
  ['십진 무세미콜론', '<meta property="og:image" content="&#47assets/photos/ph-budgie-spec.webp">'],
  ['16진 무세미콜론', '<meta name="twitter:image" content="&#x2F&#97ssets/photos/ph-budgie-spec.webp">'],
  ['preload href', '<link rel="preload" as="image" href="/assets/photos/ph-budgie-spec.webp">'],
  ['preload rel·as 대소문자', '<link rel="alternate PRELOAD" as="IMAGE" href="/assets/photos/ph-budgie-spec.webp">'],
  ['preload imagesrcset 후속 후보', '<link rel="preload" as="image" href="/mascots/budgie.svg" imagesrcset="/mascots/budgie.svg 1x, /assets/photos/ph-budgie-spec.webp 2x">'],
  ['preload href 없는 imagesrcset', '<link rel="preload" as="image" imagesrcset="&#47assets/photos/ph-budgie-spec.webp 640w">'],
]) {
  test(`417-url-review photo: ${label}`, async () => {
    const res = await spScan({ 'lovebird-peach': [body] });
    expectSp(res, /범위 animalTypeId=budgie 밖/, label);
    assert.ok(spOf(res).some((f) => f.file === `client/dist/${SP_PAGES['lovebird-peach']}` && f.line > 0));
  });
}
test('417-url-review photo: 정상 첫 메타 값은 C6 통과·기존 C10 중복 금지는 유지', async () => {
  const res = await spScan({ budgie: ['<meta property="og:image" content="/mascots/budgie.svg" content="/assets/photos/missing.webp">'] });
  assert.deepEqual(spOf(res), []);
  expectFail(res, 'C10-AFF-OUT');
});
test('417-url-review clean: 같은 종 preload·비사진·로컬 base', async () => {
  expectClean(await spScan({ budgie: [
    '<base href="/">'
    + '<link rel="preload" as="image" href="/assets/photos/ph-budgie-spec.webp" imagesrcset="/assets/photos/ph-budgie-spec.webp 1x, /mascots/budgie.svg 2x">'
    + '<link rel="preload" as="font" href="/assets/font.woff2">',
  ] }));
});
test('417-url-review photo: preload는 화면 img 고지를 대신하지 않는다', async () => {
  expectSp(await spScan({ budgie: ['<link rel="preload" as="image" href="/assets/photos/ph-budgie-spec.webp"><img src="/assets/photos/ph-budgie-spec.webp" alt="">'] }), /틀 구조/, "preload 틀");
});
const external417 = j('/', '\\', 'evil.example/x.webp');
for (const [label, body, message] of [
  ['혼합 img', `<img src="${external417}" alt="">`, /외부 리소스 img\[src\]/],
  ['혼합 srcset', `<img src="/safe.webp" srcset="/safe.webp 1x, ${external417} 2x" alt="">`, /외부 리소스 img\[srcset\]/],
  ['혼합 link', `<link rel="preload" as="image" href="${external417}">`, /외부 <link href>/],
  ['외부 base', `<base href="${HTTPS}evil.example/"><img src="/safe.webp" alt="">`, /외부 <base href>/],
  ['혼합 base', `<base href="${external417}">`, /외부 <base href>/],
  ['프로토콜 상대 base', '<base href="//evil.example/">', /외부 <base href>/],
  ['외부 imagesrcset', `<link rel="preload" as="image" href="/safe.webp" imagesrcset="/safe.webp 1x, ${HTTPS}evil.example/x.webp 2x">`, /외부 <link imagesrcset>/],
  ['혼합 imagesrcset', `<link rel="preload" as="image" imagesrcset="/safe.webp 640w, ${external417} 1280w">`, /외부 <link imagesrcset>/],
]) {
  test(`417-url-review external: ${label}`, async () => {
    const res = await spScan({ budgie: [body] });
    expectFail(res, 'C8-OUT-SAFE');
    assert.ok(res.json.findings.some((f) => f.rule === 'C8-OUT-SAFE' && message.test(f.message)
      && f.file === `client/dist/${SP_PAGES.budgie}` && f.line > 0));
  });
}
test('417-url-review impact: source HTML 첫 속성·숫자 엔티티 위험 URL', async () => {
  for (const value of [j('java', 'script:alert(1)'), j('&#106ava', 'script:alert(1)')]) {
    expectFail(scan(await makeRoot({ source: (s) => { s['client/index.html'] = `<a href="${value}" href="/">x</a>`; } })), 'C8-SRC-SAFE');
  }
});
test('417-url-review impact: 제휴 호스트 숫자 엔티티 정규화', async () => {
  const { normalizeHostText } = await import('../lib/rules-affiliate.mjs');
  assert.equal(normalizeHostText('link&#46coupang'), j('link.', 'coupang'));
});
test('417-url-review impact: 세미콜론 없는 16진 엔티티 뒤 제휴 호스트를 삼키지 않는다', async () => {
  const { normalizeHostText } = await import('../lib/rules-affiliate.mjs');
  const host = j('coupa', '.ng');
  assert.ok(normalizeHostText(j('&#x41', host)).includes(host));
  assert.ok(normalizeHostText(j('&#4', '1', host)).includes(host));
});
for (const [label, body] of [
  ['중복 href', `<a href="/privacy" href="${HTTPS}evil.example/">x</a>`],
  ['= 로 시작하는 깨진 속성', `<a =href="/privacy" href="${HTTPS}evil.example/">x</a>`],
  ['따옴표 섞인 깨진 속성', `<a x"href="/privacy" href="${HTTPS}evil.example/">x</a>`],
]) {
  test(`417-url-review external: C8 ${label} 은 FAIL`, async () => {
    const res = await spScan({ budgie: [body] });
    assert.ok(res.json.findings.some((f) => f.rule === 'C8-OUT-SAFE' && /중복 속성/.test(f.message)
      && f.file === `client/dist/${SP_PAGES.budgie}` && f.line > 0));
  });
}
test('417-url-review clean: prerender 소스 템플릿 속성 정적 대조', async () => {
  // 렌더러를 실행하지 않는다. 동적 값은 빈 슬롯으로 두고 모든 TS 문자열/템플릿의 정적 태그를 대조한다.
  // 실제 생성된 전체 HTML 검증을 대신하지 않는다.
  const { default: ts } = await import('typescript');
  const { parseAttrs, dupAttrNames } = await import('../lib/html.mjs');
  const dir = join(REPO_ROOT, 'server/src/prerender');
  const files = readdirSync(dir, { recursive: true }).filter((f) => f.endsWith('.ts'));
  let count = 0;
  const check = (text, file) => {
    for (const m of text.matchAll(/<[a-zA-Z][\w:-]*\b([^>]*)>/g)) {
      count++;
      assert.deepEqual(dupAttrNames(m[1]), [], `${file}: ${m[0]}`);
      // 변경 전 파서/디코더로 해석한 정상 정적 속성과 동일해야 한다.
      const old = {};
      for (const a of m[1].matchAll(/([^\s=/>"']+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>"']+)))?/g)) {
        old[a[1].toLowerCase()] = (a[2] ?? a[3] ?? a[4] ?? '').replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (raw, entity) => {
          if (entity[0] !== '#') return ({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0' })[entity.toLowerCase()] ?? raw;
          try { return String.fromCodePoint(/^#x/i.test(entity) ? parseInt(entity.slice(2), 16) : parseInt(entity.slice(1), 10)); } catch { return raw; }
        });
      }
      assert.deepEqual(parseAttrs(m[1]), old, `${file}: 정상 속성 해석 변화`);
    }
  };
  for (const file of files) {
    const source = ts.createSourceFile(file, readFileSync(join(dir, file), 'utf8'), ts.ScriptTarget.Latest, true);
    const visit = (node) => {
      if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) check(node.text, file);
      else if (ts.isTemplateExpression(node)) check(node.head.text + node.templateSpans.map((s) => s.literal.text).join(''), file);
      ts.forEachChild(node, visit);
    };
    visit(source);
  }
  check(readFileSync(join(REPO_ROOT, 'client/index.html'), 'utf8'), 'client/index.html');
  assert.ok(files.length >= 21 && count >= 300, `정적 대조 범위 축소: ${files.length} 파일, ${count} 태그`);
  console.log(`417-url-review 정적 대조: prerender ${files.length}파일 + client/index.html, ${count}태그, 중복·속성 해석 변화 0`);
});
// 417-url-review regression end.
const SP_URL_417 = [
  ['절대', j(HTTPS, 'photos.example/assets/photos/ph-budgie-spec.webp?x=1#x')],
  ['프로토콜 상대', '//photos.example/assets/photos/ph-budgie-spec.webp'],
  ['상대', '../assets/photos/ph-budgie-spec.webp'],
  ['점 경로', '../../assets/photos/./tmp/../ph-budgie-spec.webp'],
  ['퍼센트', '/assets/%70hotos/%70h-budgie-spec.webp'],
  ['인코딩 구분자', '/assets%2Fphotos%2F%70h-budgie-spec.webp'],
  ['이중 인코딩', '/assets/%2570hotos/%2570h-budgie-spec.webp'],
];
const SP_META_417 = [
  ['JSON-LD', (url) => `<script type="application/ld+json">${JSON.stringify({ image: [{ contentUrl: url }] })}</script>`],
  ['og:image', (url) => `<meta property="og:image" content="${url}">`],
  ['twitter:image', (url) => `<meta name="twitter:image" content="${url}">`],
];
for (const [surface, markup] of SP_META_417) {
  for (const [label, url] of SP_URL_417) {
    test(`C6-IMG-SPECIES 417 URL ${surface}: ${label}`, async () => {
      const res = await spScan({ 'lovebird-peach': [markup(url)] });
      expectSp(res, /범위 animalTypeId/, `${surface} ${label}`);
      assert.ok(spOf(res).some((f) => f.message.includes(surface) && /ph-budgie-spec/.test(f.message)));
    });
  }
}
for (const [label, url] of SP_URL_417) {
  test(`C6-IMG-SPECIES 417 frame URL: ${label}`, async () => {
    const body = spImg('ph-budgie-spec', url).replace(/^<span[^>]*>|<\/span>$/g, '').replace(' data-ws-photo="ph-budgie-spec"', ''); // 틀 없는 사진
    expectSp(await spScan({ budgie: [body] }), /틀 구조/, label);
  });
}
test('C6-IMG-SPECIES 417 clean: 같은 종 메타 URL·비사진·고지 있는 img', async () => {
  const body = SP_URL_417.flatMap(([, url]) => [
    ...SP_META_417.map(([, markup]) => markup(url)),
    // 외부 img는 별도 C8 규칙이 금지한다. 정상 fixture의 화면 사진은 로컬 URL만.
    /^(?:https?:)?\/\//.test(url) ? '' : spImg('ph-budgie-spec', url),
  ]).join('') + '<meta property="og:image" content="https://photos.example/mascots/budgie.svg">';
  expectClean(await spScan({ budgie: [body] }));
});
test('C6-IMG-SPECIES 417 clean: manifest 밖 빈 셸·정상 고지·실사', async () => {
  expectClean(scan(await makeRoot({ source: spFiles, seed: spSeed((d) => spRealPhoto(d['photos.json'].find((p) => p.id === 'ph-budgie-spec'))), manifest: spManifest, output: (o) => {
    spOut()(o);
    o['extra/empty.html'] = page('<main></main>');
    o['extra/ai.html'] = page(`<div data-ws-id="animalTypes#hamster-golden">${spImg('ph-08')}</div>`);
    o['extra/real.html'] = page('<div data-ws-id="animalTypes#budgie"><img src="/assets/photos/ph-budgie-spec.webp" alt=""></div>');
  } })));
});
for (const [label, body, re] of [
  ['메타 엔티티', '<meta property="og:image:secure_url" content="/assets/photos/&#x70;h-budgie-spec.webp">', /범위 animalTypeId/],
  ['JSON 유니코드', '<script type="application/ld+json">{"image":"/assets/photos/\\u0070h-budgie-spec.webp"}</script>', /범위 animalTypeId/],
  ['인코딩 점 경로', '<meta name="twitter:image:src" content="/assets/tmp/%2e%2e/photos/%70h-budgie-spec.webp">', /범위 animalTypeId/],
  ['image microdata', '<meta itemprop="image" content="../assets/photos/ph-budgie-spec.webp">', /범위 animalTypeId/],
  ['image_src link', '<link rel="image_src" href="../assets/photos/ph-budgie-spec.webp">', /범위 animalTypeId/],
  ['base 상대 경로', '<base href="/assets/photos/"><meta property="og:image" content="ph-budgie-spec.webp">', /범위 animalTypeId/],
  ['미등록 메타 사진', '<meta property="og:image" content="../assets/photos/missing.webp">', /시드에 없는 사진 파일/],
]) {
  test(`C6-IMG-SPECIES 417 edge: ${label}`, async () => {
    expectSp(await spScan({ 'lovebird-peach': [body] }), re, label);
  });
}
test('C6-IMG-SPECIES 417 unlisted: 문맥 없는 메타도 검사', async () => {
  const res = scan(await makeRoot({ source: spFiles, seed: spSeed(), manifest: spManifest, output: (o) => {
    spOut()(o);
    o['nested/meta.html'] = page('<meta property="og:image" content="../assets/photos/%70h-budgie-spec.webp">');
  } }));
  expectSp(res, /타입 문맥 없는 라우트/, 'manifest 밖 메타');
  assert.ok(spOf(res).some((f) => f.file === 'client/dist/nested/meta.html' && /<meta og:image>/.test(f.message)));
});
for (const invalidRoute of [false, true]) {
  test(`C6-IMG-SPECIES 417 URL fallback: ${invalidRoute ? '잘못된 라우트' : '비HTTP base'}`, async () => {
    const res = scan(await makeRoot({ source: spFiles, seed: spSeed(), manifest: (digest) => {
      const m = spManifest(digest);
      if (invalidRoute) m.routes.find((r) => r.typeId === 'budgie').path = 'https://[';
      return m;
    }, output: spOut({ budgie: [
      (invalidRoute ? '' : '<base href="data:text/plain,fixture">')
      + '<img src="/assets/photos/%70h-budgie-spec.webp" alt="">',
    ] }) }));
    expectSp(res, /틀 구조/, '잘못된 URL도 사진 검사를 중단하지 않는다');
  });
}
test('C6-IMG-SPECIES 417 clean: 실제 renderHead 메타 전 분기', async () => {
  const { default: ts } = await import('typescript');
  const { runInNewContext } = await import('node:vm');
  const read = (file) => readFileSync(join(REPO_ROOT, 'server/src/prerender', file), 'utf8');
  const compile = (source, bindings = {}) => {
    const exports = {};
    runInNewContext(ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText, { exports, ...bindings });
    return exports;
  };
  const declaration = (file, name) => {
    const source = ts.createSourceFile(file, read(file), ts.ScriptTarget.Latest, true);
    const node = source.statements.find((s) => ts.isFunctionDeclaration(s) && s.name?.text === name);
    assert.ok(node, `${file}: ${name}`);
    return node.getText(source);
  };
  const html = compile(read('html.ts'));
  const { encodeSitemapPath } = compile(declaration('sitemap.ts', 'encodeSitemapPath'));
  const { urlOf, renderHead } = compile(['urlOf', 'longEnough', 'renderHead'].map((name) => declaration('pages/common.ts', name)).join('\n'), {
    encodeSitemapPath, a: html.escapeAttr, h: html.escapeHtml, jsonForScript: html.jsonForScript, COPY: { site: { descriptionTail: '픽스처 설명.' } },
    COLOR_SCHEME_META: '<meta name="color-scheme" content="light">',
  });
  assert.equal(typeof urlOf, 'function');
  const pages = {};
  for (const [i, tid] of Object.keys(SP_PAGES).entries()) {
    const path = `/${SP_PAGES[tid].replace('/index.html', '')}`;
    const ctx = { origin: j(HTTPS, 'withsmall.example'), route: {
      path, canonicalPath: i < 2 ? path : '/', indexable: i === 0, kind: i === 3 ? 'PICK' : 'TYPE',
    } };
    const head = renderHead(ctx, { title: '픽스처', description: '동물 안내',
      crumbs: [{ name: '홈', path: '/' }, { name: '타입', path }],
      ...(i % 2 ? { itemList: [{ name: '용품', path: '/supplies/cage' }] } : {}),
    });
    assert.ok(head.includes('application/ld+json') && head.includes('og:url'));
    pages[tid] = [head];
  }
  expectClean(await spScan(pages));
});
// 416 c2(Kenny 12/11 로 AI 표기 요구 삭제): 사진 틀 구조(틀 하나 안에 img 하나)만 본다.
for (const [label, body] of [
  ['틀 없는 사진', spNoFrame('ph-08')],
  ['틀 안 사진 둘', `<span class="ws-photo-frame ws-spec-sec-photo">${spNoFrame('ph-08')}${spNoFrame('ph-08')}</span>`],
]) {
  test(`C6-IMG-SPECIES 416 frame: ${label}`, async () => {
    expectSp(await spScan({ 'hamster-golden': [body] }), /틀 구조/, label);
  });
}
for (const [label, body] of [
  ['정상 틀', spImg('ph-08')],
  ['template 형제 요소', spImg('ph-08').replace('<img ', '<template>비표시</template><img ')],
  ['표기 없는 틀 쪽당 둘', spImg('ph-08') + spImg('ph-03')],
]) {
  test(`C6-IMG-SPECIES 416 clean: ${label}`, async () => {
    expectClean(await spScan({ 'hamster-golden': [body] }));
  });
}

let spRenderedTiles;
const SP_RENDER_SLOTS = ['ws-starter-photo', 'ws-explain-photo', 'ws-now-photo', 'ws-spec-sec-photo', 'ws-supply-photo', 'ws-feed-photo'];
for (const slot of SP_RENDER_SLOTS) {
  for (const real of [false, true]) {
    for (const dir of ['photos', 'items']) {
      test(`C6-IMG-SPECIES 416 photoTile: ${slot} ${real ? '실사' : 'AI'} ${dir}`, async () => {
        if (!spRenderedTiles) {
          // 실제 함수 선언과 순수 의존성을 메모리에서 변환한다(빌드·prerender·임시 모듈 없음).
          const { default: ts } = await import('typescript');
          const { runInNewContext } = await import('node:vm');
          const read = (file) => readFileSync(join(REPO_ROOT, 'server/src/prerender', file), 'utf8');
          const compile = (source, bindings = {}) => {
            const exports = {};
            runInNewContext(ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText, { exports, ...bindings });
            return exports;
          };
          const html = compile(read('html.ts'));
          const copySource = ts.createSourceFile('copy.ts', read('copy.ts'), ts.ScriptTarget.Latest, true);
          // 사진 문구와 관계없는 다른 모듈의 재내보내기는 적재하지 않는다.
          const copy = compile(copySource.statements.filter((s) => !ts.isExportDeclaration(s) || !s.moduleSpecifier)
            .map((s) => s.getText(copySource)).join('\n'));
          const common = ts.createSourceFile('common.ts', read('pages/common.ts'), ts.ScriptTarget.Latest, true);
          const declaration = common.statements.find((s) => ts.isFunctionDeclaration(s) && s.name?.text === 'photoTile');
          assert.ok(declaration, '실제 photoTile 선언');
          const { photoTile } = compile(declaration.getText(common), { a: html.escapeAttr, h: html.escapeHtml });
          spRenderedTiles = SP_RENDER_SLOTS.flatMap(slot => [false, true].flatMap(real => ['photos', 'items'].map(dir => {
              const photo = { photoId: 'ph-hamster-golden-cage', asset: '/assets/' + dir + '/cage.webp' };
              if (!real) photo.aiGenerated = true;
              return [slot, real, dir, photoTile(photo, slot)];
          })));
        }
        const body = spRenderedTiles.find((r) => r[0] === slot && r[1] === real && r[2] === dir)[3];
        const asset = `/assets/${dir}/cage.webp`;
        const res = await spWireScan(2, ({ row, q }) => {
          if (real) {
            spRealPhoto(row);
            q.photo = { photoId: row.id, asset: row.asset };
          }
        }, asset, body);
        expectClean(res);
        assert.deepEqual(res.json.findings.filter((f) => f.rule.startsWith('C6-') && f.severity === 'FAIL'), []);
      });
    }
  }
}
for (const [label, body] of [
  ['틀 삭제', spNoFrame('ph-08')],
  ['쪽당 하나만 틀 삭제', spImg('ph-08') + spNoFrame('ph-03')],
  ['사진 표지 삭제', spNoFrame('ph-08').replace(' data-ws-photo="ph-08"', '')],
]) {
  test(`C6-IMG-SPECIES 415 frame: ${label}`, async () => {
    expectSp(await spScan({ 'hamster-golden': [body] }), /틀 구조|data-ws-photo|표지|사진/, label);
  });
}
for (const suffix of ['?x=1', '#fragment']) {
  test(`C6-IMG-SPECIES 415 src: ${suffix}`, async () => {
    expectSp(await spScan({ 'lovebird-peach': [`<img src="/assets/photos/ph-budgie-spec.webp${suffix}" alt="">`] }), /범위 animalTypeId/, suffix);
  });
}
for (const tag of ['img', 'source']) {
  test(`C6-IMG-SPECIES 415 srcset: ${tag}`, async () => {
    expectSp(await spScan({ 'lovebird-peach': [`<${tag} srcset="/assets/photos/ph-budgie-spec.webp?x=1 1x, /assets/photos/ph-budgie-spec.webp#x 2x">`] }), /범위 animalTypeId/, tag);
  });
}
test('C6-IMG-SPECIES 415 JSON-LD: 다른 종 사진 경로', async () => {
  expectSp(await spScan({ 'lovebird-peach': ['<script type="application/ld+json">{"image":"/assets/photos/ph-budgie-spec.webp?x=1"}</script>'] }), /범위 animalTypeId/, 'JSON-LD');
});
test('C6-IMG-SPECIES 415 JSON-LD: ws-data id는 객체 검증 유지', async () => {
  const res = scan(await makeRoot({ source: spFiles, seed: spSeed(), manifest: spManifest, output: (o) => {
    spOut({ 'hamster-golden': ['', { types: [typePhotos('hamster-golden', { spec: { asset: '/assets/photos/ph-08.webp' } })] }] })(o);
    const file = SP_PAGES['hamster-golden'];
    o[file] = o[file].replace('<script id="ws-data" type="application/json">', '<script id="ws-data" type="application/ld+json">');
  } }));
  expectSp(res, /형식/, 'ws-data');
});
test('C6-IMG-SPECIES 415 depth: 40 초과 photoId', async () => {
  let deep = pp('ph-budgie-spec');
  for (let i = 0; i < 45; i++) deep = { nested: deep };
  expectSp(await spScan({ 'lovebird-peach': ['', { types: [{ id: 'lovebird-peach', extra: deep }] }] }), /범위 animalTypeId/, 'depth');
});

// 압축 photo 는 합성 HTML 로만 시험한다(build/prerender 없음).
async function spWireScan(v, mutate = noop, asset = '/assets/items/cage.webp', body = '') {
  const id = 'ph-hamster-golden-cage';
  const q = { animalTypeId: 'hamster-golden', supplyItemId: 'cage', searchKeyword: '케이지', sourceRefs: [], photo: asset.slice(8, -5) };
  if (v === 3) q.aff = { COUPANG: 'FAKE0001' };
  const d = { v, route: { kind: 'TYPE', path: '/hamster/golden', typeId: 'hamster-golden' }, layer: null,
    catalogUrl: '/data/catalog.v1.abcd1234.json', data: spData({ requirements: [q] }), sources: [] };
  const row = SP_PHOTO(id, { asset, scope: { use: 'item', animalTypeId: 'hamster-golden', supplyItemId: 'cage' } });
  mutate({ d, q, row });
  return scan(await makeRoot({
    source: (s) => { spFiles(s); s[`docs/assets/prompts/${id}.md`] = '# fixture'; s[`client/public${asset}`] = 'RIFF'; },
    seed: spSeed((s) => { s['photos.json'].push(row); }),
    output: (o) => {
      spOut()(o);
      o[SP_PAGES['hamster-golden']] = spPage('hamster-golden', body).replace(/(<script id="ws-data" type="application\/json">)[\s\S]*?(<\/script>)/,
        (_all, start, end) => start + JSON.stringify(d) + end);
    },
    manifest: spManifest,
  }));
}
for (const slot of ['ws-spec-sec-photo', 'ws-feed-photo']) {
  test(`C6-IMG-SPECIES 415 clean: 품목 고지 ${slot}`, async () => {
    const body = spImg('ph-hamster-golden-cage', '/assets/items/cage.webp', slot);
    const res = await spWireScan(2, noop, '/assets/items/cage.webp', body);
    expectClean(res);
  });
}
test('C6-IMG-SPECIES 415 clean: 실사 고지 없음', async () => {
  const body = '<img class="ws-photo ws-spec-sec-photo" src="/assets/photos/ph-budgie-spec.webp" alt="" loading="lazy" decoding="async" data-ws-photo="ph-budgie-spec">';
  expectClean(await spScan({ budgie: [body] }, { seed: (d) => spRealPhoto(d['photos.json'].find((p) => p.id === 'ph-budgie-spec')) }));
});
test('C6-IMG-SPECIES 415 clean: 공유 asset은 명시한 photoId로 판정', async () => {
  expectClean(await spScan({ budgie: [spImg('ph-budgie-spec')] }, {
    seed: (d) => d['photos.json'].push(SP_PHOTO('ph-other-spec', {
      asset: '/assets/photos/ph-budgie-spec.webp', promptPath: 'docs/assets/prompts/ph-budgie-spec.md',
      scope: { use: 'spec', animalTypeId: 'hamster-golden' },
    })),
  }));
});
test('C6-IMG-SPECIES 415 clean: src 쿼리·조각 + 로컬 srcset', async () => {
  const body = spImg('ph-08').replace('src="/assets/photos/ph-08.webp"', 'src="/assets/photos/ph-08.webp?x=1#x" srcset="/assets/photos/ph-08.webp?x=1 1x, /assets/photos/ph-08.webp#x 2x"');
  expectClean(await spScan({ 'hamster-golden': [body] }));
});
test('C6-IMG-SPECIES 415 clean: JSON-LD 자기 종·비사진 경로', async () => {
  expectClean(await spScan({ budgie: ['<script type="application/ld+json">{"image":["/assets/photos/ph-budgie-spec.webp#x","/assets/icon.svg"]}</script>'] }));
});
test('C6-IMG-SPECIES 415 clean: 깊은 정상 객체·사진 없는 타입', async () => {
  let deep = pp('ph-budgie-spec');
  for (let i = 0; i < 60; i++) deep = { nested: deep };
  expectClean(await spScan({ budgie: ['', { types: [{ id: 'budgie', extra: deep }, { id: 'hamster-golden' }] }] }));
});
test('C6-IMG-SPECIES 415 parity: AI 표기 문구 제거(Kenny 12/11) — 정본·검사기·마크업 어디에도 없다', () => {
  const copy = readFileSync(join(REPO_ROOT, 'server/src/prerender/copy.ts'), 'utf8');
  const rule = readFileSync(join(REPO_ROOT, 'scripts/lib/rules-output.mjs'), 'utf8');
  for (const text of ['AI 생성 이미지', 'AI 생성 · 용품 예시 그림']) {
    assert.ok(!copy.includes(text) && !rule.includes(`'${text}'`), text);
    assert.ok(!spImg('ph-08').includes(text));
  }
});
for (const v of [2, 3]) {
  for (const asset of ['/assets/items/cage.webp', '/assets/photos/golden-cage.webp', '/assets/items/cage--cp-syrian.webp']) {
    test(`C6-IMG-SPECIES wire-photo v${v}: 정상 ${asset} → C3/C6 FAIL 0`, async () => {
      const res = await spWireScan(v, noop, asset);
      assert.ok(res.json, res.stderr);
      assert.deepEqual(spOf(res), []);
      assert.deepEqual(res.json.findings.filter((f) => f.rule === 'C3-OUT-SRC' && f.severity === 'FAIL'), []);
    });
  }
  for (const [label, mut, re, syntax = false] of [
    ['다른 종 문맥', ({ q }) => { q.animalTypeId = 'budgie'; }, /시드에 없는 사진/],
    ['다른 종 범위', ({ row }) => { row.scope.animalTypeId = 'budgie'; }, /범위 animalTypeId/],
    ['다른 품목', ({ row }) => { row.scope.supplyItemId = 'wheel'; }, /품목.*자리/],
    ['시드에 없는 id', ({ row }) => { row.id = 'ph-other-cage'; }, /시드에 없는 사진/],
    ['행 asset 불일치', ({ q }) => { q.photo = 'items/wheel'; }, /asset/],
    ['사용 불가', ({ row }) => { row.status = 'SLOT'; }, /사용 불가/],
    ['v1 문자열', ({ d, q }) => { d.v = 1; delete d.sources; delete q.sourceRefs; delete q.aff; }, /photo.*형식/, true],
    ['문맥 누락', ({ q }) => { delete q.animalTypeId; }, /photo.*형식/, true],
    ['문맥 비문자열', ({ q }) => { q.supplyItemId = 1; }, /photo.*형식/, true],
    ...['', 'items/../cage', 'items/cage.webp', '/assets/items/cage.webp', 'items/Cage', 'items/a/b', 'items/cage?x', 'items/cage\n', 'photos/a_b', 'other/cage'].map((s) =>
      [`형식 ${JSON.stringify(s)}`, ({ q }) => { q.photo = s; }, /photo.*형식/, true]),
  ]) {
    test(`C6-IMG-SPECIES wire-photo v${v}: ${label} → FAIL`, async () => {
      const res = await spWireScan(v, mut);
      expectSp(res, re, label);
      if (syntax) expectFail(res, 'C3-OUT-SRC');
    });
  }
}

// PublicPhoto: photoId·asset 필수, aiGenerated 는 생략 또는 true. null 은 정상 산출에 없다.
for (const v of [1, 2, 3]) {
  const objectPhoto = { photoId: 'ph-hamster-golden-cage', asset: '/assets/items/cage.webp', aiGenerated: true };
  const mutatePhoto = (mutate) => ({ d, q }) => {
    if (v === 1) { delete d.sources; delete q.sourceRefs; }
    mutate(q);
  };
  for (const [label, value] of [
    ['숫자', 7], ['불리언', false], ['배열', []], ['빈 객체', {}], ['null', null],
    ['photoId 누락', { asset: '/assets/items/unknown.webp', aiGenerated: true }],
    ['photoId 숫자', { ...objectPhoto, photoId: 7 }],
    ['photoId 빈 문자열', { ...objectPhoto, photoId: '' }],
    ['photoId 공백', { ...objectPhoto, photoId: ' ' }],
    ['asset 누락', { photoId: objectPhoto.photoId }],
    ['asset 숫자', { ...objectPhoto, asset: 7 }],
    ['asset 빈 문자열', { ...objectPhoto, asset: '' }],
    ['asset 경로 이탈', { ...objectPhoto, asset: '/assets/items/../unknown.webp' }],
    ['aiGenerated false', { ...objectPhoto, aiGenerated: false }],
    ['aiGenerated 문자열', { ...objectPhoto, aiGenerated: 'true' }],
    ['aiGenerated null', { ...objectPhoto, aiGenerated: null }],
  ]) {
    test(`C6-IMG-SPECIES wire-photo shape v${v}: ${label} → C3/C6 FAIL`, async () => {
      const res = await spWireScan(v, mutatePhoto((q) => { q.photo = value; }));
      expectFail(res, 'C3-OUT-SRC');
      expectSp(res, /photo.*형식/, label);
    });
  }
  for (const [label, mutate] of [
    ['키 없음', (q) => { delete q.photo; }],
    ['정상 객체', (q) => { q.photo = objectPhoto; }],
    ['추가 필드', (q) => { q.photo = { ...objectPhoto, extra: true }; }],
  ]) {
    test(`C6-IMG-SPECIES wire-photo shape v${v}: ${label} → C3/C6 FAIL 0`, async () => {
      const res = await spWireScan(v, mutatePhoto(mutate));
      assert.ok(res.json, res.stderr);
      assert.deepEqual(spOf(res), []);
      assert.deepEqual(res.json.findings.filter((f) => f.rule === 'C3-OUT-SRC' && f.severity === 'FAIL'), []);
    });
  }
}

// 시드 사용권과 공개 플래그의 의미 일치(형식 검증과 별개). 실사도 id·asset·범위는 그대로 유지한다.
function spRealPhoto(row) {
  Object.assign(row, { source: 'WIKIMEDIA', license: 'CC0', sourceUrl: j(HTTPS, 'commons.wikimedia.org/wiki/File:p.jpg'), downloadedAt: '2026-09-30' });
  for (const k of ['generatedAt', 'promptPath', 'speciesCheck']) delete row[k];
}
for (const v of [1, 2, 3]) {
  for (const slot of ['requirement', 'type', 'home', 'other']) {
    for (const [label, real, flag, bad] of [
      ['AI 누락', false, undefined, true],
      ['실사 오표기', true, true, true],
      ['정상 AI', false, true, false],
      ['정상 실사', true, undefined, false],
    ]) {
      test(`C6-IMG-SPECIES ai-flag v${v} ${slot}: ${label}`, async () => {
        const res = await spWireScan(v, ({ d, q, row }) => {
          if (v === 1) { delete d.sources; delete q.sourceRefs; }
          // 공유 프로필 사진: id 를 종으로 추론하지 않고 시드 행의 license 를 확인해야 한다.
          row.id = 'ph-cp-syrian-flag';
          row.scope = { use: slot === 'type' ? 'spec' : 'item', careProfileId: 'cp-syrian', supplyItemId: 'cage' };
          if (slot === 'home') { row.id = 'ph-12'; delete row.scope; }
          if (real) spRealPhoto(row);
          const photo = { photoId: row.id, asset: row.asset };
          if (flag !== undefined) photo.aiGenerated = flag;
          delete q.photo;
          if (slot === 'requirement') q.photo = photo;
          if (slot === 'type') d.data.types = [typePhotos('hamster-golden', { spec: photo })];
          if (slot === 'home') d.data.types = [{ id: 'hamster-golden', homeScenes: { explainNeed: photo } }];
          if (slot === 'other') d.data.extraPhoto = photo;
        });
        assert.ok(res.json, res.stderr);
        assert.deepEqual(res.json.findings.filter((f) => f.rule === 'C3-OUT-SRC' && f.severity === 'FAIL'), []);
        if (bad) expectSp(res, /aiGenerated/, label);
        else assert.deepEqual(res.json.findings.filter((f) => f.rule.startsWith('C6-') && f.severity === 'FAIL'), []);
      });
    }
  }
}
for (const v of [2, 3]) {
  test(`C6-IMG-SPECIES ai-flag compact v${v}: AI 정상·실사 압축 오표기`, async () => {
    const ok = await spWireScan(v);
    assert.deepEqual(spOf(ok), []);
    expectSp(await spWireScan(v, ({ row }) => { spRealPhoto(row); }), /aiGenerated/, '실사 압축');
  });
}

test('C6-IMG-SPECIES clean: 골든에 장면 ph-08(마크업·ws-data) · budgie 에 자기 종 행 · 공유 프로필 품목 행 → exit 0', async () => {
  const res = await spScan({
    'hamster-golden': [spImg('ph-08'), { types: [typePhotos('hamster-golden', { spec: pp('ph-08'), nowLead: pp('ph-03') })], requirements: [{ animalTypeId: 'hamster-golden', supplyItemId: 'cage', photo: pp('ph-08') }] }],
    budgie: [spImg('ph-budgie-spec'), { types: [typePhotos('budgie', { spec: pp('ph-budgie-spec') })], requirements: [{ animalTypeId: 'budgie', supplyItemId: 'cage', photo: pp('ph-cp-syrian-cage') }] }],
  });
  expectClean(res);
});
test('C6-IMG-SPECIES clean: 실시드 형태(사진 0 — span 자리만)는 규칙 밖', async () => {
  expectClean(await spScan({ budgie: ['<span class="ws-photo ws-spec-sec-photo" aria-hidden="true"></span>'] }));
});

for (const [label, pages, re, opts] of [
  // T19
  ['T19 budgie HTML data-ws-photo=ph-08', { budgie: [spImg('ph-08')] }, /budgie.*장면.*ph-08/],
  // T20
  ['T20 budgie ws-data photoId ph-03(종 자리)', { budgie: ['', { types: [typePhotos('budgie', { nowLead: pp('ph-03') })] }] }, /budgie.*장면.*ph-03/],
  ['T20 budgie ws-data requirement.photo ph-08', { budgie: ['', { requirements: [{ animalTypeId: 'budgie', supplyItemId: 'cage', photo: pp('ph-08') }] }] }, /budgie.*장면.*ph-08/],
  ['T20 budgie img src 가 ph-08 행 asset(data-ws-photo 없음)', { budgie: ['<img class="ws-photo" src="/assets/photos/ph-08.webp" alt="">'] }, /budgie.*장면.*ph-08/],
  ['T20 budgie 마크업 문자열 ph-08(보조 잠금)', { budgie: ['<span class="ws-photo" data-x="ph-08"></span>'] }, /budgie.*ph-08/],
  // T21
  ['T21 비허용 SMALL_MAMMAL(드워프)에 장면 ph-08', { 'hamster-dwarf': [spImg('ph-08')] }, /hamster-dwarf.*장면.*ph-08/],
  // T22
  ['T22 SLOT 행 id(data-ws-photo)', { 'hamster-dwarf': [spImg('ph-dwarf-spec')] }, /사용 불가.*ph-dwarf-spec/],
  ['T22 SLOT 행 id(문자열)', { 'hamster-golden': ['<p data-x="ph-01"></p>'] }, /사용 불가.*ph-01/],
  ['T22 시드에 없는 사진 id', { 'hamster-golden': [spImg('ph-99')] }, /ph-99/],
  ['T22 budgie 종 행이 lovebird 라우트에', { 'lovebird-peach': [spImg('ph-budgie-spec')] }, /lovebird-peach.*ph-budgie-spec.*budgie/],
  ['T22 budgie 종 행이 lovebird ws-data 에', { 'lovebird-peach': ['', { types: [typePhotos('lovebird-peach', { spec: pp('ph-budgie-spec') })] }] }, /lovebird-peach.*ph-budgie-spec/],
  // 자리 일치(359 H3): 품목 자리 장면은 ITEM_SCENE_PHOTOS 표만, 종 자리 장면은 TYPE_SCENE_PHOTOS 표만, 품목 행은 그 품목에만
  ['골든 wheel 품목 자리에 장면 ph-03(범용 대체 폐지)', { 'hamster-golden': ['', { requirements: [{ animalTypeId: 'hamster-golden', supplyItemId: 'wheel', photo: pp('ph-03') }] }] }, /ph-03.*자리/],
  ['골든 spec 종 자리에 장면 ph-03', { 'hamster-golden': ['', { types: [typePhotos('hamster-golden', { spec: pp('ph-03') })] }] }, /ph-03.*자리/],
  ['cage 품목 행이 wheel 자리에', { 'hamster-golden': ['', { requirements: [{ animalTypeId: 'hamster-golden', supplyItemId: 'wheel', photo: pp('ph-cp-syrian-cage') }] }] }, /ph-cp-syrian-cage.*자리/],
  ['ws-data asset 이 행 asset 과 다름', { 'hamster-golden': ['', { types: [typePhotos('hamster-golden', { spec: { photoId: 'ph-08', asset: '/assets/photos/ph-03.webp' } })] }] }, /asset/],
  ['img src ≠ data-ws-photo 행 asset', { 'hamster-golden': [spImg('ph-08', '/assets/photos/ph-03.webp')] }, /ph-08/],
  ['다른 종 ws-data types 항목의 사진(골든 라우트에 budgie 사진)', { 'hamster-golden': ['', { types: [typePhotos('budgie', { spec: pp('ph-budgie-spec') })] }] }, /hamster-golden.*ph-budgie-spec/],
  ['시드에 없는 사진 파일 경로', { 'hamster-golden': ['<img src="/assets/photos/zz.webp" alt="">'] }, /zz\.webp/],
  // 홈(규칙 3): habitat 카드는 카드의 종 기준, 그 밖은 대표 타입(시드 순 첫 노출 = 골든) 기준
  ['홈 budgie 카드에 장면 ph-08', {}, /budgie.*장면.*ph-08/, { home: [`<a class="ws-starter ws-habitat" href="/parrot/budgie" data-ws-id="animalTypes#budgie">${spImg('ph-08')}</a>`] }],
  ['홈 ws-data budgie 항목 homeScenes 장면', {}, /budgie.*ph-08/, { home: ['', { types: [{ id: 'budgie', slug: 'parrot/budgie', displayName: 'x', homeScenes: { startSpecCheck: pp('ph-08') } }] }] }],
  ['홈 대표 타입이 앵무(시드 순 첫 노출)면 시작 카드 장면 FAIL', {}, /budgie.*장면.*ph-08/, {
    home: [`<ul><li><a class="ws-starter" href="/pick">${spImg('ph-08')}</a></li></ul>`],
    seed: (d) => { const b = d['animal-types.json'].find((t) => t.id === 'budgie'); d['animal-types.json'] = [b, ...d['animal-types.json'].filter((t) => t !== b)]; },
  }],
]) {
  test(`C6-IMG-SPECIES: ${label} → FAIL`, async () => {
    expectSp(await spScan(pages, opts ?? {}), re, label);
  });
}

test('C6-IMG-SPECIES clean: 홈 — 시작 카드 장면(대표 골든) · 골든 카드 ph-08 · budgie 카드 자기 행', async () => {
  const home = [
    `<ul><li><a class="ws-starter" href="/pick">${spImg('ph-08')}</a></li></ul>`,
    `<a class="ws-starter ws-habitat" href="/hamster/golden" data-ws-id="animalTypes#hamster-golden">${spImg('ph-08')}</a>`,
    `<a class="ws-starter ws-habitat" href="/parrot/budgie" data-ws-id="animalTypes#budgie">${spImg('ph-budgie-spec')}</a>`,
  ].join('');
  const ws = {
    types: [
      { id: 'hamster-golden', slug: 'hamster/golden', displayName: 'x', homeScenes: { startSpecCheck: pp('ph-08'), startChecklist: pp('ph-03') }, photos: { spec: pp('ph-08') } },
      typePhotos('budgie', { spec: pp('ph-budgie-spec') }),
    ],
  };
  expectClean(await spScan({}, { home: [home, ws] }));
});

test('C6-IMG-SPECIES T23: seed-exposure 장면 표 == 엔진 photo-resolve.ts 상수(원문 대조, 엔진 import 없음)', async () => {
  const src = readFileSync(join(REPO_ROOT, 'server', 'src', 'engine', 'photo-resolve.ts'), 'utf8');
  const arr = (name) => {
    const m = new RegExp(`export const ${name}\\b[^=]*=\\s*Object\\.freeze\\(\\[([^\\]]*)\\]`).exec(src);
    assert.ok(m, `${name} 배열 상수를 찾지 못함`);
    return [...m[1].matchAll(/'([^']*)'/g)].map((x) => x[1]);
  };
  const obj = (name) => {
    const m = new RegExp(`export const ${name}\\b[^=]*=\\s*Object\\.freeze\\(\\{([^}]*)\\}`).exec(src);
    assert.ok(m, `${name} 표 상수를 찾지 못함`);
    return Object.fromEntries([...m[1].matchAll(/'?([\w-]+)'?\s*:\s*'([^']*)'/g)].map((x) => [x[1], x[2]]));
  };
  const se = await import('../lib/seed-exposure.mjs');
  assert.deepEqual([...se.SCENE_PHOTO_GROUPS], arr('SCENE_PHOTO_GROUPS'));
  assert.deepEqual([...se.SCENE_PHOTO_TYPE_IDS], arr('SCENE_PHOTO_TYPE_IDS'));
  assert.deepEqual({ ...se.TYPE_SCENE_PHOTOS }, obj('TYPE_SCENE_PHOTOS'));
  assert.deepEqual({ ...se.ITEM_SCENE_PHOTOS }, obj('ITEM_SCENE_PHOTOS'));
  assert.deepEqual({ ...se.HOME_A_SCENE_PHOTOS }, obj('HOME_A_SCENE_PHOTOS'));
  // 엔진 ws-data 키(TYPE_PHOTO_KEYS) == PHOTO_WS_TYPE_KEYS
  const keys = /TYPE_PHOTO_KEYS[^=]*=\s*\[([\s\S]*?)\];/.exec(src);
  assert.ok(keys, 'TYPE_PHOTO_KEYS 를 찾지 못함');
  assert.deepEqual({ ...se.PHOTO_WS_TYPE_KEYS }, Object.fromEntries([...keys[1].matchAll(/\['(\w+)',\s*'([\w-]+)'\]/g)].map((x) => [x[1], x[2]])));
  assert.equal(se.sceneAllowedForType({ id: 'hamster-golden', group: 'SMALL_MAMMAL' }), true);
  for (const t of [{ id: 'hamster-golden', group: 'PARROT' }, { id: 'gerbil-mongolian', group: 'SMALL_MAMMAL' }, { id: 'budgie', group: 'PARROT' }, null]) assert.equal(se.sceneAllowedForType(t), false);
});

// ── 359 단계 6: C6-IMG-SPECIES-SRC — 화면 경로 소스에 고정 사진 id 0(사진은 ws-data = 엔진 resolvePhoto 로만), T23 ─────────────
const srcPhotoOf = (res) => (res.json?.findings ?? []).filter((f) => f.rule === 'C6-IMG-SPECIES-SRC');
const scanSrcPhoto = async (rel, body) => scan(await makeRoot({ source: (s) => { s[rel] = body; } }));
for (const [name, rel, body] of [
  ['client tsx 작은따옴표', 'client/src/x.tsx', "export const P = 'ph-03';"],
  ['client ts 객체 값', 'client/src/home/x.ts', 'export const M = { cage: "ph-08" };'],
  ['client JSX 속성', 'client/src/y.tsx', 'export const Y = () => <span data-ws-photo="ph-01" />;'],
  ['프리렌더 템플릿 문자열', 'server/src/prerender/pages/x.ts', 'export const h = `<span data-ws-photo="ph-12"></span>`;'],
  // 363(감사 361 결함 1): 대상 확장자 js/jsx/mjs 등 + client/src 의 asset 경로 리터럴·장면 표/선택 식별자
  ['client js', 'client/src/x.js', "export const P = 'ph-03';"],
  ['client jsx', 'client/src/x.jsx', "export const P = 'ph-03';"],
  ['client mjs', 'client/src/x.mjs', "export const P = 'ph-03';"],
  ['프리렌더 mjs', 'server/src/prerender/x.mjs', "export const P = 'ph-03';"],
  // 398 C4: 시드의 이름형 사진 id(ph-budgie-habitat·ph-cp-… 등)도 고정 금지 — 예전엔 두 자리 숫자만 잡았다.
  ['이름형 사진 id', 'client/src/w.ts', "export const P = 'ph-cp-syrian-cage';"],
  ['client asset 사진 경로', 'client/src/a.tsx', "export const A = '/assets/photos/cage.webp';"],
  ['client asset 품목 경로', 'client/src/a.ts', 'export const A = `/assets/items/${1}.webp`;'],
  ['client HOME_A_SCENE_PHOTOS', 'client/src/b.ts', "import { HOME_A_SCENE_PHOTOS } from '@ws/engine';"],
  ['client TYPE_SCENE_PHOTOS', 'client/src/b.ts', 'export const T = E.TYPE_SCENE_PHOTOS;'],
  ['client ITEM_SCENE_PHOTOS', 'client/src/b.ts', 'export const T = E.ITEM_SCENE_PHOTOS;'],
  ['client resolveScenePhoto', 'client/src/b.ts', 'export const T = resolveScenePhoto(1);'],
  ['client resolvePhoto', 'client/src/b.tsx', 'export const T = resolvePhoto(1);'],
  ['client scenePhotoIdFor', 'client/src/b.js', 'export const T = scenePhotoIdFor(1);'],
]) {
  test(`C6-IMG-SPECIES-SRC: ${name} → FAIL`, async () => {
    const res = await scanSrcPhoto(rel, body);
    expectFail(res, 'C6-IMG-SPECIES-SRC');
    assert.ok(srcPhotoOf(res).some((f) => f.file === rel && f.line === 1), JSON.stringify(srcPhotoOf(res)));
  });
}
for (const [name, rel, body] of [
  ['*.test.tsx 는 제외', 'client/src/x.test.tsx', "export const P = 'ph-03';"],
  ['client/src/test/ 는 제외', 'client/src/test/fx.ts', "export const P = 'ph-03';"],
  ['주석 안 id', 'client/src/z.ts', '// 예전에는 ph-03 을 고정했다\nexport const P = 1;'],
  ['엔진 장면 표는 대상 밖', 'server/src/engine/photo-resolve.ts', "export const S = ['ph-08'];"],
  ['주석 안 식별자', 'client/src/c.ts', '// engine resolvePhoto → publicPhotoOf\nexport const P = 1;'],
  ['주석 안 asset 경로', 'client/src/c.ts', '// /assets/photos/x.webp\nexport const P = 1;'],
  ['테스트 파일 asset 경로·식별자', 'client/src/c.test.tsx', "const a = '/assets/items/fx.webp'; resolvePhoto(a);"],
  ['프리렌더의 resolvePhoto 는 허용(서버 선택 한 곳)', 'server/src/prerender/p.ts', 'export const T = resolvePhoto(1);'],
  ['다른 asset 경로', 'client/src/c.ts', "export const A = '/assets/mascot/x.svg';"],
  ['비슷한 이름 식별자', 'client/src/c.ts', 'export const resolvePhotoLabel = 1;'],
]) {
  test(`C6-IMG-SPECIES-SRC clean: ${name}`, async () => {
    const res = await scanSrcPhoto(rel, body);
    assert.deepEqual(srcPhotoOf(res), []);
    expectClean(res);
  });
}

// ── 365 후속: 시드 직접 import·CSS url() 우회 차단 ─────────────
for (const [name, rel, body, line] of [
  ['정적 import', 'client/src/a.ts', "import photos from '../../server/seed/photos.json';", 1],
  ['여러 줄 import', 'client/src/a.ts', "import {\n  a,\n} from '../../server/seed/types.json';", 3],
  ['부수 효과 import', 'client/src/a.ts', "import '../../server/seed/photos.json';", 1],
  ['export from', 'client/src/a.ts', "export { default as P } from '../../../server/seed-draft/photos.json';", 1],
  ['동적 import', 'client/src/home/a.tsx', "export const p = () => import('../../../server/seed/photos.json');", 1],
  ['동적 템플릿 import', 'client/src/a.ts', 'export const p = (n) => import(`../../server/seed-draft/${n}.json`);', 1],
  ['require', 'client/src/a.js', "const p = require('../../server/seed/photos.json');", 1],
  ['import.meta.glob', 'client/src/a.ts', "export const m = import.meta.glob(['../../server/seed/*.json']);", 1],
  ['type 이라는 이름의 기본 import', 'client/src/a.ts', "import type from '../../server/seed/types.json';", 1],
  ['CSS url 사진 따옴표', 'client/src/styles/a.css', ".a { background: url('/assets/photos/cage.webp'); }", 1],
  ['CSS url 품목 따옴표 없음', 'client/src/a.css', '.a {\n  background-image: url(/assets/items/x.webp);\n}', 2],
]) {
  test(`C6-IMG-SPECIES-SRC: ${name} → FAIL`, async () => {
    const res = await scanSrcPhoto(rel, body);
    expectFail(res, 'C6-IMG-SPECIES-SRC');
    assert.ok(srcPhotoOf(res).some((f) => f.file === rel && f.line === line), JSON.stringify(srcPhotoOf(res)));
  });
}
for (const [name, rel, body] of [
  ['import type 시드', 'client/src/a.ts', "import type P from '../../server/seed/photos.json';\nexport type { Q } from '../../server/seed/types.json';"],
  ['typeof import 시드', 'client/src/a.ts', "export type P = typeof import('../../server/seed/photos.json');"],
  ['테스트 파일 시드 import', 'client/src/a.test.ts', "import p from '../../server/seed/photos.json';"],
  ['주석 안 시드 import', 'client/src/a.ts', "// import p from '../../server/seed/photos.json';\nexport const P = 1;"],
  ['client 안의 seed 폴더', 'client/src/a.ts', "import p from './seed/x';\nexport const P = p;"],
  ['CSS 주석 안 url', 'client/src/a.css', '/* url(/assets/photos/x.webp) */\n.a { color: red; }'],
  ['CSS 다른 asset url', 'client/src/a.css', '.a { background: url(/assets/mascot/x.svg); }'],
]) {
  test(`C6-IMG-SPECIES-SRC clean: ${name}`, async () => {
    const res = await scanSrcPhoto(rel, body);
    assert.deepEqual(srcPhotoOf(res), []);
    expectClean(res);
  });
}

// 362 N12 — 피드 파일(C11-FEED)·시드 가격 키(C2-PRICE)·런타임 → 피드 로더(C10-AFF-RUNTIME FAIL)
const FCP = j('link.coup', 'ang.com');
const FAE = j('s.click.ali', 'express.com');
const FIMG = j('ae01.ali', 'cdn.com');
const FEED_GEN = '2026-11-23T09:12:00+09:00';
const feedFile = (over = {}, rowOver = {}, provider = 'COUPANG') => ({
  v: 1, provider, source: 'OFFICIAL_API', api: { method: null, sort: null }, terms: { checkedAt: null, displayFields: [] }, generatedAt: FEED_GEN,
  rows: [{ animalTypeId: 'hamster-golden', supplyItemId: 'wheel', keyword: '햄스터 쳇바퀴', rank: 1, title: '햄스터 쳇바퀴 30cm', url: `${HTTPS}${FCP}/a/Mk1x`, imageUrl: null, price: { amount: 12900, currency: 'KRW' }, fetchedAt: FEED_GEN, ...rowOver }],
  ...over,
});
const CF = 'server/product-feed/coupang.json';
const AF = 'server/product-feed/aliexpress.json';

test('362 N12 C11-FEED: 피드 파일 형식·링크·이미지·제목 린트, 수수료 키는 C10-AFF-FIELD', async () => {
  expectNoAff(await affScan({ [CF]: JSON.stringify(feedFile()) }), 'C11-FEED', '정상 쿠팡 피드');
  expectNoAff(await affScan({ [AF]: JSON.stringify(feedFile({}, { url: `${HTTPS}${FAE}/e/_abcd`, imageUrl: `${HTTPS}${FIMG}/kf/x.jpg` }, 'ALIEXPRESS')) }), 'C11-FEED', '정상 알리 피드(허용 이미지 호스트)');
  const bad = [
    ['다른 파일 이름', 'server/product-feed/naver.json', JSON.stringify(feedFile())],
    ['파싱 실패', CF, '{ bad'],
    ['최상위 키 초과', CF, JSON.stringify({ ...feedFile(), extra: 1 })],
    ['공급자·파일 불일치', CF, JSON.stringify(feedFile({ provider: 'ALIEXPRESS' }))],
    ['generatedAt 없음인데 행', CF, JSON.stringify(feedFile({ generatedAt: null }))],
    ['링크 형식 밖', CF, JSON.stringify(feedFile({}, { url: `${HTTPS}www.coupang.com/vp/products/1` }))],
    ['쿠팡 이미지(허용 호스트 0)', CF, JSON.stringify(feedFile({}, { imageUrl: `${HTTPS}${j('thumbnail.coup', 'angcdn.com')}/x.jpg` }))],
    ['알리 이미지 호스트 밖', AF, JSON.stringify(feedFile({}, { url: `${HTTPS}${FAE}/e/_abcd`, imageUrl: `${HTTPS}evil.example/x.jpg` }, 'ALIEXPRESS'))],
    ['제목 금지어', CF, JSON.stringify(feedFile({}, { title: '베스트 쳇바퀴' }))],
  ];
  for (const [label, file, text] of bad) expectAff(await affScan({ [file]: text }), 'C11-FEED', file, label);
  expectAff(await affScan({ [CF]: JSON.stringify(feedFile({}, { commissionRate: 3 })) }), 'C10-AFF-FIELD', CF, '행 수수료 키');
});

test('12/11 16:3x C11-FEED: 알리 실제 API 형식 /a/<긴 코드>·ae-pic-a1 이미지 호스트 허용, 경계·위장 FAIL', async () => {
  const FIMG2 = j('ae-pic-a1.aliexpress', '-media.com');
  const ali = (rowOver) => ({ [AF]: JSON.stringify(feedFile({}, rowOver, 'ALIEXPRESS')) });
  const longA = `${HTTPS}${FAE}/a/${'Ab9_-'.repeat(206)}Zz`; // 전체 1065자
  assert.equal(longA.length, 1065);
  expectNoAff(await affScan(ali({ url: longA, imageUrl: `${HTTPS}${FIMG2}/kf/S1.jpg` })), 'C11-FEED', '실제 형식 /a/ 긴 코드 + 새 이미지 호스트');
  expectNoAff(await affScan(ali({ url: `${HTTPS}${FAE}/a/${'x'.repeat(1200)}` })), 'C11-FEED', '/a/ 코드 1200자');
  expectNoAff(await affScan(ali({ url: `${HTTPS}${FAE}/s/AbCd12` })), 'C11-FEED', '/s/ 짧은 코드');
  for (const [label, rowOver] of [
    ['/a/ 코드 1201자', { url: `${HTTPS}${FAE}/a/${'x'.repeat(1201)}` }],
    ['/a/ 코드 3자', { url: `${HTTPS}${FAE}/a/abc` }],
    ['/a/ 쿼리', { url: `${longA}?x=1` }],
    ['/a/ 개행', { url: `${longA}\n` }],
    ['위장 링크 호스트', { url: `${HTTPS}${FAE}.evil.example/a/abcd` }],
    ['이미지 서브도메인 위장', { url: longA, imageUrl: `${HTTPS}x.${FIMG2}/kf/S1.jpg` }],
    ['이미지 접미 위장', { url: longA, imageUrl: `${HTTPS}${FIMG2}.evil.example/kf/S1.jpg` }],
    ['이미지 http', { url: longA, imageUrl: `http://${FIMG2}/kf/S1.jpg` }],
  ]) expectAff(await affScan(ali(rowOver)), 'C11-FEED', AF, label);
});

test('362 N12 C2-PRICE: 시드 가격류 키(price·amount·currency) FAIL', async () => {
  for (const k of ['price', 'amount', 'currency']) {
    expectAff(scan(await makeRoot({ source: (s) => Object.assign(s, affEngineClient()), seed: (sd) => { sd['curated-products.json'][0][k] = 1; } })), 'C2-PRICE', null, `시드 ${k}`);
  }
});

test('362 N12 C10-AFF-RUNTIME: 서버 런타임이 피드 로더에 닿으면 FAIL(맵은 WARN 그대로)', async () => {
  const res = await affScan({
    'server/src/index.ts': "import { loadFeed } from './prerender/cli.js';\nexport const s = loadFeed;\n",
    'server/src/prerender/cli.ts': "import { loadProductFeed } from './product-feed.js';\nexport const loadFeed = () => loadProductFeed;\n",
    'server/src/prerender/product-feed.ts': 'export const loadProductFeed = () => null;\n',
  });
  expectAff(res, 'C10-AFF-RUNTIME', null, '런타임 → 피드 로더');
});

// ── 398 C1~C4(codex_C) + GENERAL_INFO 체인 피드 0 — 합성 픽스처(실제 종·규격 사실 아님) ─────────────
const r398Aff = async (html, rel = 'hamster/golden/index.feed.html') => {
  const { checkHtmlAff } = await import('../lib/rules-affiliate.mjs');
  const findings = [];
  checkHtmlAff(html, rel, false, (rule, severity, file, line, message) => findings.push({ rule, severity, file, line, message }));
  return findings;
};
const R398_IMG_MSG = /img|referrerpolicy|FEED_IMAGE_HOSTS|사진/;
const r398ImgFails = (fs) => fs.filter((f) => f.rule === 'C11-FEED-OUT' && f.severity === 'FAIL' && R398_IMG_MSG.test(f.message));
const r398Row = (thumb) => j(
  '<html><body><main>', r2cSection('L4', r2cRow({ title: '케이지', photo: thumb })), '</main></body></html>',
);
const R398_LOCAL = '<img class="ws-photo ws-feed-photo" src="/assets/photos/ph-hamster-syrian-wheel.webp" alt="" loading="lazy" decoding="async" data-ws-photo="ph-hamster-syrian-wheel">';
const R398_LOCAL_AI = j('<span class="ws-photo-frame ws-feed-photo">', '<img class="ws-photo" src="/assets/items/ph-item-perch.webp" alt="" loading="lazy" decoding="async" data-ws-photo="ph-item-perch">', '</span>');
test('398 C1 C11-FEED-OUT clean: 피드 행 로컬 대체 사진(img.ws-photo · 실사·생성 틀)은 외부 썸네일 규칙 밖', async () => {
  for (const thumb of [R398_LOCAL, R398_LOCAL_AI, '<span class="ws-photo ws-feed-photo" aria-hidden="true"></span>']) {
    assert.deepEqual(r398ImgFails(await r398Aff(r398Row(thumb))), [], thumb);
  }
});
for (const [name, thumb] of [
  ['ws-photo 인데 외부 src', j('<img class="ws-photo ws-feed-photo" src="', HTTPS, 'evil.example/x.webp" alt="" data-ws-photo="ph-01">')],
  ['ws-photo 인데 data-ws-photo 없음', '<img class="ws-photo ws-feed-photo" src="/assets/photos/ph-01.webp" alt="">'],
  ['ws-photo 경로 순회', '<img class="ws-photo ws-feed-photo" src="/assets/photos/../x.webp" alt="" data-ws-photo="ph-01">'],
  ['ws-photo 다른 로컬 폴더', '<img class="ws-photo ws-feed-photo" src="/assets/products/x.webp" alt="" data-ws-photo="ph-01">'],
  ['ws-photo + srcset 외부', j('<img class="ws-photo ws-feed-photo" src="/assets/photos/ph-01.webp" srcset="', HTTPS, 'evil.example/x.webp 2x" alt="" data-ws-photo="ph-01">')],
  ['ws-photo 와 ws-feed-thumb 동시(로컬 src)', '<img class="ws-feed-thumb ws-photo ws-feed-photo" src="/assets/photos/ph-01.webp" alt="" referrerpolicy="no-referrer" data-ws-photo="ph-01">'],
  ['ws-photo 인데 피드 사진 자리 아님', '<img class="ws-photo ws-spec-sec-photo" src="/assets/photos/ph-01.webp" alt="" data-ws-photo="ph-01">'],
  ['클래스 없는 로컬 img', '<img src="/assets/photos/ph-01.webp" alt="">'],
  ['ws-feed-thumb 허용 밖 호스트', j('<img class="ws-feed-thumb" src="', HTTPS, 'evil.example/x.jpg" alt="" referrerpolicy="no-referrer">')],
  ['ws-feed-thumb no-referrer 없음', j('<img class="ws-feed-thumb" src="', HTTPS, FIMG, '/kf/x.jpg" alt="">')],
]) {
  test(`398 C1 C11-FEED-OUT: ${name} → FAIL(느슨해지지 않음)`, async () => {
    assert.ok(r398ImgFails(await r398Aff(r398Row(thumb))).length > 0, name);
  });
}

const R398_VAR = 'parrot/budgie/index.feed.html';
const R398_VAR_NP = 'parrot/budgie/index.feed-noprice.html';
const r398Page = (body, ws) => page(`<main class="ws-page" data-ws-route="TYPE" data-ws-type="budgie"><h1>픽스처 앵무</h1>${body}</main>`, ws);
/** 390 시드 체인(budgie, cp-390, req-390·item-390 / req-390-other·item-390-other) 위에 산출물만 바꿔 scanOutputs 를 직접 부른다. */
async function scan398({ seed = noop, out = noop, feedManifest = null } = {}) {
  const root = await makeRoot({
    seed: (d) => { withGeneral390Seed(d); seed(d, general390Chain(d)); },
    output: (o) => { budgieOut(`<p>${GI_NOTICE}</p>`)(o); out(o); if (feedManifest) o['feed-manifest.json'] = JSON.stringify(feedManifest); },
    manifest: budgieManifest,
  });
  const { readSeed, computeExposure, seedDigest } = await import('../lib/seed-exposure.mjs');
  const { scanOutputs } = await import('../lib/rules-output.mjs');
  const { loadBannedWords } = await import('../lib/normalize.mjs');
  const { seed: sd } = readSeed(join(root, 'server/seed'));
  const ex = computeExposure(sd, FIXED_NOW);
  const findings = [];
  assert.equal(scanOutputs({
    root, dist: join(root, 'client/dist'), seed: sd, ex, digest: seedDigest(join(root, 'server/seed')),
    bw: loadBannedWords(join(root, 'server/src/seed/banned-words.json')), requireOutput: true,
    add: (rule, severity, file, line, message) => findings.push({ rule, severity, file, line, message }),
  }), 'RUN');
  return { ex, findings, fails: (rule, fileEnd) => findings.filter((f) => f.rule === rule && f.severity === 'FAIL' && (!fileEnd || String(f.file).endsWith(fileEnd))) };
}
const r398GiReq = (_d, chain) => Object.assign(chain.requirement, general390Meta());
const R398_FM = (pages) => ({ v: 1, generatedAt: FEED_GEN, priceUntil: FEED_GEN, blockUntil: FEED_GEN, variants: { full: [], noprice: [] }, pages });

test('398 C2 C9-GENERAL clean: GI 종 피드 변형 HTML 에도 고지 1회 → FAIL 0', async () => {
  const res = await scan398({ seed: r398GiReq, out: (o) => { o[R398_VAR] = r398Page(`<p>${GI_NOTICE}</p>`); o[R398_VAR_NP] = r398Page(`<p>${GI_NOTICE}</p>`); }, feedManifest: R398_FM({ full: [R398_VAR], noprice: [R398_VAR_NP] }) });
  assert.deepEqual(res.fails('C9-GENERAL'), []);
  assert.deepEqual(res.fails('C3-OUT-ROUTE'), []);
});
for (const [name, listed] of [['feed-manifest pages 에 등록', true], ['feed-manifest 없이 디스크에만', false]]) {
  test(`398 C2 C9-GENERAL: 기본 HTML 고지 유지·피드 변형에서만 삭제(${name}) → 변형 파일 FAIL`, async () => {
    const res = await scan398({ seed: r398GiReq, out: (o) => { o[R398_VAR] = r398Page('<p>준비물</p>'); }, feedManifest: listed ? R398_FM({ full: [R398_VAR], noprice: [] }) : null });
    assert.ok(res.fails('C9-GENERAL', R398_VAR).some((f) => /0회\(기대 1회\)/.test(f.message)), JSON.stringify(res.findings));
    assert.deepEqual(res.fails('C9-GENERAL', BUDGIE_HTML), []);
  });
}
test('398 C2 C6-IMG-SPECIES: 피드 변형 HTML 에만 사용 불가 사진(data-ws-photo) → 변형 파일 FAIL', async () => {
  const res = await scan398({ seed: r398GiReq, out: (o) => { o[R398_VAR] = r398Page(`<p>${GI_NOTICE}</p><img class="ws-photo ws-feed-photo" src="/assets/photos/ph-01.webp" alt="" data-ws-photo="ph-01">`); }, feedManifest: R398_FM({ full: [R398_VAR], noprice: [] }) });
  assert.ok(res.fails('C6-IMG-SPECIES', R398_VAR).some((f) => /사용 불가.*ph-01/.test(f.message)), JSON.stringify(res.findings));
  assert.deepEqual(res.fails('C6-IMG-SPECIES', BUDGIE_HTML), []);
});
for (const [name, out, pages] of [
  ['기본 라우트 없는 변형 파일', (o) => { o['parrot/ghost/index.feed.html'] = r398Page(''); }, null],
  ['feed-manifest pages 에 있는데 파일 없음', noop, { full: [R398_VAR], noprice: [] }],
  ['feed-manifest pages 가 변형 이름 아님', noop, { full: ['parrot/budgie/index.html'], noprice: [] }],
]) {
  test(`398 C2 C3-OUT-ROUTE: ${name} → FAIL`, async () => {
    const res = await scan398({ out, feedManifest: pages ? R398_FM(pages) : null });
    assert.ok(res.fails('C3-OUT-ROUTE').some((f) => /피드 변형/.test(f.message)), JSON.stringify(res.findings));
  });
}

const r398Block = (over = {}, rowOver = {}) => ({
  v: 1, typeId: 'hamster-golden', supplyItemId: 'cage', badge: 'LISTED_PASS', generalInfo: false,
  rows: [{ provider: 'COUPANG', title: '넓은 케이지', url: `${HTTPS}${FCP}/a/Mk1x`, imageUrl: null, verdict: 'OK', specValues: {}, ...rowOver }],
  ...over,
});
test('398 C3 C4-BANNED: 피드 JSON(full·noprice) 제목 금지어 → FAIL, 정상 제목 → 0', async () => {
  for (const f of ['hamster/golden/feed/cage.json', 'hamster/golden/feed/cage.noprice.json']) {
    const bad = await scan398({ out: (o) => { o[f] = JSON.stringify(r398Block({}, { title: j(KO.safe, ' 케이지') })); } });
    assert.ok(bad.fails('C4-BANNED', f).length > 0, JSON.stringify(bad.findings));
    const ok = await scan398({ out: (o) => { o[f] = JSON.stringify(r398Block()); } });
    assert.deepEqual([...ok.fails('C4-BANNED', f), ...ok.fails('C4-STEM', f), ...ok.fails('C11-FEED-OUT', f)], []);
  }
});

test('398 GI C11-FEED-OUT: GENERAL_INFO 체인 쌍의 피드 JSON·generalInfo:true·ws-data data.feed → FAIL, VERIFIED 체인 → 0', async () => {
  const gf = 'parrot/budgie/feed/item-390.json';
  const ws = (items, stage) => ({ v: 1, route: { kind: 'TYPE', path: '/parrot/budgie', typeId: 'budgie' }, layer: null, data: { types: [], requirements: [], products: [], bundles: [], vets: [], testimonials: [], feed: { v: 1, stage, items, rail: [] } } });
  const res = await scan398({
    seed: r398GiReq,
    out: (o) => {
      o[gf] = JSON.stringify(r398Block({ typeId: 'budgie', supplyItemId: 'item-390' }));
      o['hamster/golden/feed/cage.json'] = JSON.stringify(r398Block({ generalInfo: true }));
      o[R398_VAR] = r398Page(`<p>${GI_NOTICE}</p>`, ws(['item-390'], 'full'));
      o[R398_VAR_NP] = r398Page(`<p>${GI_NOTICE}</p>`, ws(['item-390-other'], 'noprice'));
    },
    feedManifest: R398_FM({ full: [R398_VAR], noprice: [R398_VAR_NP] }),
  });
  assert.ok(res.ex.pairs.has('budgie|item-390'), 'GI 쌍은 노출(체인 메타)');
  assert.ok(res.fails('C11-FEED-OUT', gf).some((f) => /GENERAL_INFO/.test(f.message)), JSON.stringify(res.findings));
  assert.ok(res.fails('C11-FEED-OUT', 'hamster/golden/feed/cage.json').some((f) => /generalInfo/.test(f.message)), JSON.stringify(res.findings));
  assert.ok(res.fails('C11-FEED-OUT', R398_VAR).some((f) => /GENERAL_INFO/.test(f.message)), JSON.stringify(res.findings));
  assert.deepEqual(res.fails('C11-FEED-OUT', R398_VAR_NP), [], 'VERIFIED 체인 품목(item-390-other)은 통과');
});

test('398 C4 C6-IMG-SPECIES-SRC: 실제 시드 사진 id 전부를 잡고, 비슷한 문자열은 잡지 않는다', async () => {
  const { PHOTO_ID_LITERAL_RE } = await import('../lib/rules-source.mjs');
  const ids = JSON.parse(readFileSync(resolve(HERE, '..', '..', 'server', 'seed', 'photos.json'), 'utf8')).map((p) => p.id);
  assert.ok(ids.length > 12);
  for (const id of ids) {
    assert.ok(PHOTO_ID_LITERAL_RE.test(id), `시드 id ${id}`);
    assert.ok(PHOTO_ID_LITERAL_RE.test(`<span data-ws-photo="${id}">`), `속성 안 ${id}`);
  }
  for (const s of ['graph-1', 'alpha-beta', 'ph', 'ph-', 'phone-1', 'ws-ph-cage', 'x_ph-01', 'ph-${id}', 'PH-01', 'ph--x', 'ph-01x_']) {
    assert.ok(!PHOTO_ID_LITERAL_RE.test(s), `오탐 ${s}`);
  }
});
test('398 C4 C6-IMG-SPECIES-SRC: client 소스에 "ph-budgie-habitat" 고정 → FAIL', async () => {
  const rel = 'client/src/x.ts';
  const res = await scanSrcPhoto(rel, 'export const P = "ph-budgie-habitat";');
  expectFail(res, 'C6-IMG-SPECIES-SRC');
  assert.ok(srcPhotoOf(res).some((f) => f.file === rel && f.line === 1), JSON.stringify(srcPhotoOf(res)));
});

// ── 399 B-1: HTML 에만 넣은 피드 상품 — HTML → ws-data data.feed 방향 대조 ──
const R399_RAIL = { supplyItemId: 'cage', title: '케이지', url: j(HTTPS, FCP, '/a/Mk1x'), verdict: 'OK' };
const r399Page = ({ cards = ['cage'], secItem = 'cage', looseRow = false, feed = { v: 1, stage: 'full', items: ['cage'], rail: [R399_RAIL] } } = {}) => {
  const row = r2cRow({ title: '케이지' });
  return j(
    '<html><body><main>',
    r2cSection('몰 레일', cards.map((id) => r2cRow({ surface: '몰 레일', title: '케이지' }).replace(' data-ws-item="cage"', id === null ? '' : ` data-ws-item="${id}"`)).join('')),
    secItem === null ? '' : r2cSection('L4', row).replaceAll('ws-aff-feed-cage', `ws-aff-feed-${secItem}`),
    looseRow ? `<ul>${row}</ul>` : '',
    '</main><script id="ws-data" type="application/json">', JSON.stringify({ v: 1, data: { feed } }), '</script></body></html>',
  );
};
const R399_MSG = /ws-data data\.feed|section\[data-ws-part=feed\]/;
const r399Fails = async (html) => (await r398Aff(html)).filter((f) => f.rule === 'C11-FEED-OUT' && f.severity === 'FAIL' && R399_MSG.test(f.message));
test('399 B-1 C11-FEED-OUT clean: HTML 카드·L4 블록 품목이 ws-data 와 일치 → 0', async () => {
  assert.deepEqual(await r399Fails(r399Page()), []);
});
for (const [name, over] of [
  ['레일에 없는 품목 카드를 HTML 에만 추가', { cards: ['cage', 'item-390'] }],
  ['data-ws-item 없는 몰 카드', { cards: ['cage', null] }],
  ['items 에 없는 품목의 L4 블록', { secItem: 'item-390' }],
  ['피드 블록 밖 li.ws-feed-row', { looseRow: true }],
]) {
  test(`399 B-1 C11-FEED-OUT: ${name} → FAIL`, async () => {
    assert.ok((await r399Fails(r399Page(over))).length > 0, name);
  });
}
test('399 B-1 C11-FEED-OUT: 품목 고지 id 없는 피드 블록 → FAIL', async () => {
  const html = r399Page().replace(' id="ws-aff-feed-cage"', '');
  assert.ok((await r399Fails(html)).length > 0);
});

// ── 399 B-2: 피드 JSON 의 표시 제목은 URL 모양이어도 금지어 검사 ──
for (const [name, title] of [['「/」로 시작', j('/', KO.safe, ' 케이지')], ['URL 로 시작', j(HTTPS, 'x.example/ ', KO.safe, ' 케이지')]]) {
  test(`399 B-2 C4-BANNED: 피드 JSON 제목이 ${name}해도 금지어 FAIL`, async () => {
    for (const f of ['hamster/golden/feed/cage.json', 'hamster/golden/feed/cage.noprice.json']) {
      const bad = await scan398({ out: (o) => { o[f] = JSON.stringify(r398Block({}, { title })); } });
      assert.equal(bad.fails('C4-BANNED', f).length, 1, JSON.stringify(bad.findings));
    }
  });
}

// ── 399 R-2: L4 블록 행마다 품목·URL(·제목)을 같은 단계 피드 JSON 과 대조 ──
const R2_URL = j(HTTPS, FCP, '/a/Mk1x');
const R2_URL_GI = j(HTTPS, FCP, '/a/Zz9q');
async function r399Rows(htmlRows) {
  const findings = await r2cScan({ title: '넓은 케이지 & 선반', mutate: () => htmlRows.map(([url, title]) => {
    const row = r2cRow({ title: title.replaceAll('&amp;', '&'), url: url ?? R2_URL });
    return url === null ? row.replace(/<a\b[^>]*>[\s\S]*?<\/a>/, '') : row;
  }).join('') });
  return findings.filter((f) => f.rule === 'C11-FEED-OUT');
}
const R2_OK = [R2_URL, '넓은 케이지 &amp; 선반'];
test('399 R-2 clean: HTML 행이 피드 JSON 행과 일치 → 0', async () => {
  assert.deepEqual(await r399Rows([R2_OK]), []);
});
for (const [name, extra] of [
  ['데이터에 없는 URL 행을 HTML 에만 추가', [R2_URL_GI, '넓은 케이지 &amp; 선반']],
  ['URL 은 같고 제목이 다른 행', [R2_URL, '다른 상품']],
  ['링크 없는 행', [null, '넓은 케이지 &amp; 선반']],
]) {
  test(`399 R-2 C11-FEED-OUT: ${name} → FAIL`, async () => {
    assert.ok((await r399Rows([R2_OK, extra])).length > 0, name);
  });
}

// ── 399 R-3: 화면 글자 키(title)는 URL 모양이어도 금지어 검사 ──
test('399 R-3 C4-BANNED: ws-data data.feed.rail[].title 이 「/」·http 로 시작해도 금지어 → FAIL', async () => {
  for (const prefix of ['/', j(HTTPS, 'a.example/ ')]) {
    const ws = { v: 1, route: { kind: 'TYPE', path: '/parrot/budgie', typeId: 'budgie' }, layer: null, data: { types: [], requirements: [], products: [], bundles: [], vets: [], testimonials: [], feed: { v: 1, stage: 'full', items: [], rail: [{ supplyItemId: 'cage', title: j(prefix, KO.safe, ' 케이지') }] } } };
    const res = await scan398({ out: (o) => { o[R398_VAR] = r398Page('<p>준비물</p>', ws).replace(KO.safe, [...KO.safe].map((c) => String.fromCharCode(92) + 'u' + c.charCodeAt(0).toString(16).padStart(4, '0')).join('')); }, feedManifest: R398_FM({ full: [R398_VAR], noprice: [] }) });
    assert.ok(res.fails('C4-BANNED', R398_VAR).length > 0, `${prefix} ${JSON.stringify(res.findings)}`);
  }
});

// ── 399 R-2b: 피드 영역의 상품 행·링크는 class 와 무관하게 데이터와 대조(Codex 재검 2) ──
const R2_ROW = (attrs, url, title = '넓은 케이지 &amp; 선반') => j('<li', attrs, '><p class="ws-t-cta ws-feed-title">', title, '</p><a class="ws-btn ws-feed-go" href="', url, '">몰</a></li>');
const R2B_MSG = /L4 피드 행|몰 레일 카드|피드 영역/;
async function r399Surface({ l4Extra = '', mallExtra = '' } = {}) {
  const findings = [
    ...await r2cScan({ title: '넓은 케이지 & 선반', mutate: (s) => s + l4Extra }),
    ...await r2cScan({ surface: '몰 레일', title: '넓은 케이지 & 선반', mutate: (s) => s + mallExtra }),
  ];
  return findings.filter((f) => f.rule === 'C11-FEED-OUT' && R2B_MSG.test(f.message));
}
test('399 R-2b clean: 몰 카드·L4 행이 데이터와 일치 → 0', async () => {
  assert.deepEqual(await r399Surface(), []);
});
for (const [name, over] of [
  ['class 없는 L4 상품 행', { l4Extra: R2_ROW('', R2_URL_GI) }],
  ['다른 class 의 L4 상품 행', { l4Extra: R2_ROW(' class="ws-product-row"', R2_URL_GI) }],
  ['li 없이 div 로 넣은 L4 링크', { l4Extra: j('<div><a href="', R2_URL_GI, '">몰</a></div>') }],
  ['li 밖 상품 제목', { l4Extra: '<div><p class="ws-feed-title">다른 상품</p></div>' }],
  ['class 없는 몰 카드', { mallExtra: R2_ROW(' data-ws-item="cage"', R2_URL_GI) }],
  ['같은 품목 id·다른 URL 몰 카드', { mallExtra: R2_ROW(' class="ws-feed-card" data-ws-item="cage"', R2_URL_GI) }],
  ['같은 URL·다른 제목 몰 카드', { mallExtra: R2_ROW(' class="ws-feed-card" data-ws-item="cage"', R2_URL, '다른 상품') }],
  ['li 없이 div 로 넣은 몰 링크', { mallExtra: j('<div><a href="', R2_URL_GI, '">몰</a></div>') }],
]) {
  test(`399 R-2b C11-FEED-OUT: ${name} → FAIL`, async () => {
    assert.ok((await r399Surface(over)).length > 0, name);
  });
}

// 399 R-2c: pages/feed.ts feedRow·feedRailCard·feedBlockL4, common.ts photoTile·railSection 의 실제 마크업.
// CLI·build 없이 합성 산출물만 검사하며 임시 파일도 작업 폴더 안에서 만들고 지운다.
const r2cEscape = (s) => String(s).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#39;');
const R2C_TITLE = '햄스터 통면 쳇바퀴 30cm';
const R2C_PHOTO = '<span class="ws-photo ws-feed-photo" aria-hidden="true"></span>';
const R2C_LISTED = '<span class="ws-t-label ws-feed-badge ws-feed-badge--listed">표기 규격 통과</span>';
const R2C_CHECK = '<span class="ws-t-label ws-feed-badge ws-feed-badge--check"><span class="ws-glyph" data-ws-glyph="check" aria-hidden="true">△</span>규격 확인 필요</span>';
const R2C_AFF = '<span class="ws-t-label ws-muted ws-feed-aff" data-ws-aff="card">제휴 링크</span>';
const R2_ALI_URL = j(HTTPS, 's.click.ali', 'express.com/e/_Mk1x');
const R2C_ALI_NOTE = j('알리익스프레스 제휴 링크예요. ', '구매가 이루어지면 위드스몰이 수수료를 받아요.');
const r2cNoteId = (base, provider) => (provider === 'ALIEXPRESS' ? `${base}-ali` : base);
const R2C_ALI_FOOT = `<p class="ws-t-meta ws-aff-note" data-ws-aff="note-shop" data-ws-shop-note="ALIEXPRESS">${R2C_ALI_NOTE}</p>`;
function r2cRow({ surface = 'L4', title = R2C_TITLE, provider = 'COUPANG', url = provider === 'ALIEXPRESS' ? R2_ALI_URL : R2_URL, badge = 'LISTED_PASS', photo = R2C_PHOTO, spec = false, price = false } = {}) {
  const mall = surface === '몰 레일';
  const note = r2cNoteId(mall ? 'ws-aff-feed-home' : 'ws-aff-feed-cage', provider);
  const goText = provider === 'ALIEXPRESS' ? '알리에서 보기' : '쿠팡에서 보기';
  const go = `<a class="ws-btn ws-btn--outline ws-feed-go${mall ? ' ws-feed-go--compact' : ''}" href="${r2cEscape(url)}" target="_blank" rel="sponsored nofollow noopener noreferrer" aria-describedby="${note}" data-ws-merchant="${provider}">${goText}<span class="ws-visually-hidden"> (새 창)</span></a>`;
  const titleHtml = `<p class="ws-t-cta ws-feed-title">${r2cEscape(title)}</p>`;
  const specHtml = spec ? '<p class="ws-t-meta ws-feed-spec">표기 · 지름 30cm</p>' : '';
  const badgeHtml = badge === 'LISTED_PASS' ? R2C_LISTED : R2C_CHECK;
  const amount = '<span class="ws-feed-amount">12,900원</span>';
  const priceHtml = !price ? '' : mall
    ? `<p class="ws-t-meta ws-feed-price">${amount}</p><p class="ws-t-meta ws-muted ws-feed-checked">11월 23일 확인</p>`
    : `<p class="ws-t-meta ws-feed-price">${amount}<span class="ws-muted"> · 11월 23일 확인 · 몰에서 달라질 수 있어요</span></p>`;
  return mall
    ? `<li class="ws-feed-card" data-ws-item="cage" data-ws-merchant="${provider}">${photo}<p class="ws-t-label ws-muted ws-feed-item">케이지</p>${titleHtml}${specHtml}${badgeHtml}${priceHtml}${R2C_AFF}${go}</li>`
    : `<li class="ws-feed-row" data-ws-merchant="${provider}">${photo}<div class="ws-feed-body">${titleHtml}${specHtml}<p class="ws-feed-meta">${badgeHtml}${R2C_AFF}</p>${priceHtml}${go}</div></li>`;
}
function r2cSection(surface, rows, stage = 'full', providers = ['COUPANG']) {
  const note = (base) => providers.map((p) => `<p class="ws-t-meta ws-aff-note" id="${r2cNoteId(base, p)}" data-ws-aff="note-feed">${p === 'ALIEXPRESS' ? R2C_ALI_NOTE : AFF_NOTE}</p>`).join('');
  return surface === 'L4'
    ? `<section class="ws-supply-part ws-feed" data-ws-part="feed" aria-labelledby="ws-feed-title"><h3 id="ws-feed-title" class="ws-t-label ws-supply-head">몰 검색 결과</h3><p class="ws-t-meta ws-muted ws-feed-sub">쇼핑몰 상품명에 적힌 정보로 골랐어요. 실제 규격은 몰에서 확인해요.</p>${note('ws-aff-feed-cage')}<ul class="ws-feed-rows" role="list">${rows}</ul></section>`
    : `<section class="ws-rail-section ws-rail-section--product ws-home-sec ws-mall-sec" data-ws-section="mall" aria-labelledby="ws-sec-mall-title"><div class="ws-rail-head"><div class="ws-rail-heading ws-home-sec-head"><h2 id="ws-sec-mall-title" class="ws-t-display ws-home-sec-title">몰에 올라온 상품</h2>${stage === 'full' ? '<p class="ws-t-body ws-muted ws-home-sec-lead">몰 가격은 확인한 날 기준이에요. 몰에서 달라질 수 있어요.</p>' : ''}${note('ws-aff-feed-home')}</div><div class="ws-rail-tools"></div></div><ul class="ws-rail ws-products" role="list" tabindex="0" aria-labelledby="ws-sec-mall-title">${rows}</ul></section>`;
}
async function r2cScan({ surface = 'L4', stage = 'full', title = R2C_TITLE, badge = 'LISTED_PASS', provider = 'COUPANG', mutateJson = (b) => b, mutate = (s) => s, mutatePage = (s) => s, cssFiles = {}, ...opts } = {}) {
  const { scanAffiliateOutputs } = await import('../lib/rules-affiliate.mjs');
  const dir = mkdtempSync(resolve(HERE, '../../_workspace/ws-r399c-'));
  try {
    const dist = join(dir, 'dist');
    const put = (p, s) => { mkdirSync(dirname(join(dist, p)), { recursive: true }); writeFileSync(join(dist, p), s); };
    const file = `hamster/golden/feed/cage${stage === 'noprice' ? '.noprice' : ''}.json`;
    const priceData = stage === 'full' && opts.price ? { price: { amount: 12900, currency: 'KRW' } } : {};
    const checkedData = stage === 'full' && opts.price ? { priceCheckedOn: '2026-11-23' } : {};
    const rowUrl = provider === 'ALIEXPRESS' ? R2_ALI_URL : R2_URL;
    const row = { provider, title, url: rowUrl, imageUrl: null, verdict: badge === 'LISTED_PASS' ? 'OK' : null, specValues: opts.spec ? { diameterCm: 30 } : null, ...priceData };
    const block = { v: 1, typeId: 'hamster-golden', supplyItemId: 'cage', badge, generalInfo: false, ...checkedData, rows: [row] };
    const rail = surface === '몰 레일' ? [{ ...row, supplyItemId: 'cage', specValues: row.specValues ?? {} }] : [];
    put('prerender-manifest.json', JSON.stringify({ mode: 'production' }));
    put('feed-manifest.json', JSON.stringify({ variants: { full: stage === 'full' ? [file] : [], noprice: stage === 'noprice' ? [file] : [] } }));
    put(file, JSON.stringify(mutateJson(block)));
    const feed = { v: 1, stage, ...checkedData, items: surface === 'L4' ? ['cage'] : [], rail };
    const section = r2cSection(surface, mutate(r2cRow({ surface, title, badge, provider, ...opts })), stage, [provider]);
    const body = surface === 'L4'
      ? `<main></main><aside class="ws-layer" id="ws-layer" data-ws-layer="L4" role="dialog" aria-labelledby="ws-layer-title" data-ws-id="supplyRequirements#req-cage">${section}</aside>`
      : `<main id="main" class="ws-page ws-home-b" data-ws-route="TYPE" data-ws-type="hamster-golden">${section}</main>`;
    const ws = JSON.stringify({ v: 1, route: { typeId: 'hamster-golden' }, data: { feed } }).replaceAll('<', '\\u003c');
    put(`hamster/golden/index.feed${stage === 'noprice' ? '-noprice' : ''}.html`, mutatePage(`<html lang="ko"><body><div id="root">${body}<footer class="ws-footer">${provider === 'ALIEXPRESS' ? R2C_ALI_FOOT : `<p class="ws-t-meta ws-aff-note" data-ws-aff="note-f">${AFF_NOTE}</p>`}<p class="ws-footer-copy">© WithSmall</p></footer></div><script id="ws-data" type="application/json">${ws}</script></body></html>`));
    for (const [file, css] of Object.entries(cssFiles)) put(file, css);
    const findings = [];
    scanAffiliateOutputs({ root: dir, dist, add: (rule, severity, file, line, message) => findings.push({ rule, severity, file, line, message }) });
    return findings.filter((f) => f.severity === 'FAIL');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
for (const surface of ['L4', '몰 레일']) for (const stage of ['full', 'noprice']) {
  test(`399 R-2c 피드 clean: ${surface} ${stage} 렌더러 구조·특수문자 제목 → 전체 FAIL 0`, async () => {
    for (const title of [R2C_TITLE, '넓은 & <대형> "케이지"', "선반 '큰 것' &amp;", '  케이지\n선반  ']) {
      assert.deepEqual(await r2cScan({ surface, stage, title }), []);
    }
    for (const photo of [R398_LOCAL, R398_LOCAL_AI]) {
      assert.deepEqual(await r2cScan({ surface, stage, photo, spec: true, price: stage === 'full' }), []);
    }
    if (surface === 'L4') assert.deepEqual(await r2cScan({ surface, stage, badge: 'CHECK_NEEDED' }), []);
  });
  const titleHtml = `<p class="ws-t-cta ws-feed-title">${R2C_TITLE}</p>`;
  for (const [name, mutate, mutatePage] of [
    ['re3 숨긴 정상 제목 뒤 다른 표시 제목', (s) => s.replace(titleHtml, `<p hidden class="ws-t-cta ws-feed-title">${R2C_TITLE}</p><div><p class="ws-t-cta ws-feed-title">햄스터 통면 쳇바퀴 20cm</p></div>`)],
    ['제목 0개', (s) => s.replace(titleHtml, '')],
    ['정상 제목 2개', (s) => s.replace(titleHtml, titleHtml + titleHtml)],
    ['제목 style', (s) => s.replace('class="ws-t-cta ws-feed-title"', 'class="ws-t-cta ws-feed-title" style="display:none"')],
    ['제목 aria-hidden', (s) => s.replace('class="ws-t-cta ws-feed-title"', 'class="ws-t-cta ws-feed-title" aria-hidden="true"')],
    ['제목 모르는 속성', (s) => s.replace('class="ws-t-cta ws-feed-title"', 'class="ws-t-cta ws-feed-title" data-other="x"')],
    ['제목 모르는 클래스', (s) => s.replace('ws-t-cta ws-feed-title', 'ws-t-cta ws-feed-title other')],
    ['제목 안 모르는 요소', (s) => s.replace(R2C_TITLE, `<em>${R2C_TITLE}</em>`)],
    ['허용 자리 밖 글자', (s) => s.replace('</li>', '다른 상품</li>')],
    ['허용 자리 밖 요소', (s) => s.replace('</li>', '<div>다른 상품</div></li>')],
    ['중첩 상품 행', (s) => s.replace('</li>', `<ul>${r2cRow({ surface })}</ul></li>`) ],
    ['배지 0개', (s) => s.replace(R2C_LISTED, '')],
    ['배지 2개', (s) => s.replace(R2C_LISTED, R2C_LISTED + R2C_LISTED)],
    ['배지 문구 변조', (s) => s.replace('표기 규격 통과', '다른 표식')],
    ['JSON과 다른 배지', (s) => s.replace(R2C_LISTED, R2C_CHECK)],
    ['행 hidden', (s) => s.replace('<li ', '<li hidden ')],
    ['블록 hidden', undefined, (s) => s.replace('<section ', '<section hidden ')],
    ['목록 aria-hidden', undefined, (s) => s.replace('<ul ', '<ul aria-hidden="true" ')],
    ['조상 style', undefined, (s) => s.replace('<div id="root"', '<div style="display:none" id="root"')],
    ['조상 inert', undefined, (s) => s.replace('<body>', '<body inert>')],
    ['목록 밖 일반 글자', undefined, (s) => s.replace('</ul>', '</ul>다른 상품')],
  ]) {
    test(`399 R-2c 피드: ${surface} ${stage} ${name} → C11-FEED-OUT FAIL`, async () => {
      const fails = await r2cScan({ surface, stage, mutate, mutatePage });
      assert.ok(fails.some((f) => f.rule === 'C11-FEED-OUT'), `${name}: ${JSON.stringify(fails)}`);
    });
  }
}

test('399 R-2c 피드: 파서가 누락하는 속성·잘못된 선택 조합도 FAIL', async () => {
  for (const surface of ['L4', '몰 레일']) {
    const fails = await r2cScan({ surface, mutate: (s) => s.replace('class="ws-t-cta ws-feed-title"', 'class="ws-t-cta ws-feed-title" __proto__="x"') });
    assert.ok(fails.some((f) => f.rule === 'C11-FEED-OUT'), `${surface} __proto__: ${JSON.stringify(fails)}`);
  }
  assert.ok((await r2cScan({ badge: 'CHECK_NEEDED', spec: true })).some((f) => f.rule === 'C11-FEED-OUT'), 'CHECK_NEEDED 에 규격 줄');
  assert.ok((await r2cScan({ surface: '몰 레일', price: true, mutate: (s) => s.replace(/<p class="ws-t-meta ws-feed-price">[\s\S]*?<\/p>/, '') })).some((f) => f.rule === 'C11-FEED-OUT'), '가격 없이 확인일만');
});


// 400: Protect feed titles/ancestors in CSS files and <style>; accept the real client CSS.
function r400Html(surface = 'L4', stage = 'full') {
  const rail = surface === 'L4' ? [] : [{ supplyItemId: 'cage', title: R2C_TITLE, url: R2_URL, verdict: 'OK' }];
  const feed = { v: 1, stage, items: surface === 'L4' ? ['cage'] : [], rail };
  const section = r2cSection(surface, r2cRow({ surface }), stage);
  const content = surface === 'L4'
    ? `<main></main><aside class="ws-layer" id="ws-layer" data-ws-layer="L4" role="dialog" aria-labelledby="ws-layer-title" data-ws-id="supplyRequirements#req-cage">${section}</aside>`
    : `<main id="main" class="ws-page ws-home-b" data-ws-route="TYPE" data-ws-type="hamster-golden">${section}</main>`;
  return `<html lang="ko"><body><div id="root">${content}<footer class="ws-footer"><p class="ws-t-meta ws-aff-note" data-ws-aff="note-f">${AFF_NOTE}</p><p class="ws-footer-copy">© WithSmall</p></footer></div><script id="ws-data" type="application/json">${JSON.stringify({ v: 1, route: { typeId: 'hamster-golden' }, data: { feed } })}</script></body></html>`;
}
async function r400Context(surface = 'L4', stage = 'full', mutate = (html) => html) {
  const { checkHtmlAff, checkCssAff } = await import('../lib/rules-affiliate.mjs');
  const sink = { notes: new Map(), pairs: new Map(), styles: [], feedRows: [], feedTitles: new Map() };
  const findings = [];
  const add = (rule, severity, file, line, message) => findings.push({ rule, severity, file, line, message });
  checkHtmlAff(mutate(r400Html(surface, stage)), `hamster/golden/index.feed${stage === 'noprice' ? '-noprice' : ''}.html`, false, add, sink);
  assert.deepEqual(findings, [], 'valid HTML fixture');
  return { sink, findings, add, checkCssAff };
}
async function r400Css(css, surface = 'L4') {
  const { sink, findings, add, checkCssAff } = await r400Context(surface);
  checkCssAff(css, 'assets/feed.css', 7, sink, add);
  return findings;
}
for (const surface of ['L4', '몰 레일']) {
  for (const stage of ['full', 'noprice']) for (const source of ['file', 'inline']) {
    test(`400 output CSS ${surface} ${stage} ${source}: title display:none -> C11-FEED-OUT`, async () => {
      const css = '\n.ws-feed-title { display: none }';
      const fails = await r2cScan({ surface, stage,
        cssFiles: source === 'file' ? { 'assets/feed.css': css } : {},
        mutatePage: (s) => source === 'inline' ? s.replace('<body>', `<head><style>${css}</style></head>\n<body>`) : s,
      });
      const hit = fails.find((f) => f.rule === 'C11-FEED-OUT');
      assert.ok(hit, JSON.stringify(fails));
      assert.ok(hit.file.endsWith(source === 'file' ? 'assets/feed.css' : `index.feed${stage === 'noprice' ? '-noprice' : ''}.html`));
      assert.equal(hit.line, 2);
    });
  }
  const ancestors = surface === 'L4' ? ['.ws-feed-body', '.ws-feed-row', '.ws-feed-rows', '.ws-feed', 'aside.ws-layer'] : ['.ws-feed-card', '.ws-products', '.ws-mall-sec', 'main.ws-page'];
  for (const selector of ['.ws-feed-title', 'p', 'li p', '.ws-t-cta', 'li > p', '[class~="ws-feed-title"]', 'p:not(.ws-aff-note)', ':is(.ws-feed-title)', 'html', 'body', '#root', ...ancestors]) {
    if (surface === 'L4' && selector === 'li > p') continue;
    test(`400 selector ${surface} ${selector}: title/ancestor hidden -> FAIL`, async () => {
      const fs = await r400Css(`${selector} { display:none }`, surface);
      assert.ok(fs.some((f) => f.rule === 'C11-FEED-OUT'), JSON.stringify(fs));
    });
  }
  for (const declaration of [
    'display:none', 'visibility:hidden', 'visibility:collapse', 'opacity:0', 'opacity:.0 !important',
    'font-size:0', 'font-size:0.0px', 'width:0', 'max-width:0', 'height:0', 'max-height:0.0px',
    'clip:rect(0,0,0,0)', 'clip-path:inset(100%)', 'color:transparent', '-webkit-text-fill-color:transparent',
    'color:rgba(0,0,0,0)', 'text-indent:-9999px', 'position:absolute;left:-9999px',
    'transform:translateX(-10000px)', 'content-visibility:hidden', 'scale:0', 'transform:scale(0)',
    'line-clamp:0', '-webkit-line-clamp:0', 'line-clamp:1', 'line-clamp:var(--unknown)',
    'display:-webkit-box;overflow:hidden;line-clamp:2;opacity:0',
    'line-clamp:0;line-clamp:2',
  ]) {
    test(`400 hidden ${surface} ${declaration} -> FAIL`, async () => {
      for (const selector of ['.ws-feed-title', ...ancestors.slice(0, 2)]) {
        const fs = await r400Css(`${selector} { ${declaration} }`, surface);
        assert.ok(fs.some((f) => f.rule === 'C11-FEED-OUT'), `${selector}: ${JSON.stringify(fs)}`);
      }
    });
  }
  test(`400 unparseable selector ${surface}: fail-closed`, async () => {
    const fs = await r400Css('svg|p { display:none }', surface);
    assert.ok(fs.some((f) => f.rule === 'C11-FEED-OUT' && /fail-closed/.test(f.message)), JSON.stringify(fs));
  });
  test(`400 visible ${surface}: multiline clamp and nonzero size -> FAIL 0`, async () => {
    for (const clamp of ['2', '3', '12', '2 !important', 'none']) {
      assert.deepEqual(await r400Css(`.ws-feed-title { display:-webkit-box; overflow:hidden; -webkit-box-orient:vertical; -webkit-line-clamp:${clamp}; line-clamp:${clamp}; font-size:0.875rem; min-width:0; max-height:2.5em }`, surface), []);
    }
  });
  test(`400 unrelated ${surface}: siblings/children/responsive hiding -> FAIL 0`, async () => {
    assert.deepEqual(await r400Css(`
      @media (max-width: 700px) { .ws-feed-photo, .ws-feed-title span, .ws-feed-rows > .other, .ws-feed-body:empty { display:none } }
      .ws-feed-title::before { opacity:0 }
      p:not(.ws-feed-title):not(.ws-aff-note) { display:none }
      .absent .ws-feed-title { display:none }
      @keyframes fade { from { opacity:0 } to { opacity:1 } }
    `, surface), []);
  });
  for (const stage of ['full', 'noprice']) {
    test(`400 real client CSS ${surface} ${stage}: tokens and valid HTML -> FAIL 0`, async () => {
      const { sink, findings, add, checkCssAff } = await r400Context(surface, stage);
      const src = resolve(HERE, '../../client/src');
      const files = readdirSync(src, { recursive: true }).filter((f) => f.endsWith('.css')).sort();
      assert.ok(files.some((f) => f.replaceAll('\\', '/') === 'styles/tokens.css'));
      assert.ok(files.some((f) => f.replaceAll('\\', '/') === 'styles/home.css'));
      for (const file of files) checkCssAff(readFileSync(join(src, file), 'utf8'), file, 1, sink, add);
      assert.deepEqual(findings, [], JSON.stringify(findings));
    });
  }
}
test('400 existing disclosure/merchant rules: title clamp exception leaves C10 unchanged', async () => {
  const { sink, checkCssAff } = await r400Context();
  const desc = (rel) => ({ name: 'a', classes: ['ws-btn'], attrs: { rel } });
  sink.pairs.set('pair', { aff: desc('sponsored'), merch: desc('noopener'), rel: 'index.html', line: 1 });
  for (const css of ['.ws-aff-note{line-clamp:2}', 'p{line-clamp:2}', '.ws-aff-note{display:none}', 'a[rel~=sponsored]{color:red}']) {
    const run = (s) => {
      const fs = [];
      checkCssAff(css, 'assets/feed.css', 1, s, (...f) => { if (f[0] === 'C10-AFF-OUT') fs.push(f); });
      return fs;
    };
    const before = run({ ...sink, feedTitles: new Map() });
    assert.ok(before.length > 0, css);
    assert.deepEqual(run(sink), before, css);
  }
});

// 403: feed-only custom-property resolution and font shorthand (no file hashes).
for (const declaration of [
  '--x:none;display:var(--x)',
  'font:0/0 sans-serif', 'font:0 sans-serif', 'font:0px sans-serif',
  'font:700 14px/0 sans-serif', 'font:italic 700 14px / .0 sans-serif',
  '--size:0;font:700 var(--size)/1.4 sans-serif',
  '--lh:0;font:14px/var(--lh) sans-serif',
  '--font:0/0 sans-serif;font:var(--font)',
  '--x:var(--y);--y:none;display:var(--x)',
  'display:var(--missing, var(--other, none))',
  '--x:block;display:var(--x, none)',
  '--x:var(--y);--y:var(--x);display:var(--x, none)',
  '--x:var(--y, none);--y:var(--x);display:var(--x)',
  '--x:0;font-size:var(--x)px',
  '--alpha:0;color:rgb(0 0 0 / var(--alpha))',
  '--rgb:0,0,0;--alpha:0;color:rgba(var(--rgb),var(--alpha))',
  '--ink:transparent;color:var(--ink)',
  '--ink:#1230;-webkit-text-fill-color:var(--ink)',
  '--x:0;transform:scale(var(--x))',
  '--x:0;-webkit-transform:scale(var(--x))',
  '--x:-10000px;transform:translateX(var(--x))',
  '--x:0;max-width:var(--x)', '--x:0;line-height:var(--x)',
  '--x:1;-webkit-line-clamp:var(--x)',
  '--X:none;--x:block;display:var(--X)',
]) {
  test(`403 hidden custom property/font: ${declaration}`, async () => {
    const fs = await r400Css(`.ws-feed-title{${declaration}}`);
    assert.ok(fs.some((f) => f.rule === 'C11-FEED-OUT'), declaration);
  });
}
for (const declaration of [
  'font:700 14px/1.4 sans-serif', 'font:14px / 1.4 sans-serif',
  'font:caption', 'font:menu', 'font:inherit', 'font:700 14px "Zero 0"',
  '--ws-ink:#27392e;color:var(--ws-ink)', '--w:24rem;max-width:var(--w)',
  '--size:14px;--lh:1.4;font:700 var(--size)/var(--lh) sans-serif',
  '--alpha:1;color:rgb(0 0 0 / var(--alpha))',
  'color:var(--missing)', 'display:var(--missing, block)',
  '--x:var(--y);--y:var(--x);display:var(--x, block)',
  '--x:var(--x);color:var(--x)',
  '--X:none;--x:block;display:var(--x)',
  '--lines:2;line-clamp:var(--lines)',
  'line-clamp:var(--missing, var(--other, 2))',
  '--name:"a; b: var(--missing)";font:700 14px/1.4 var(--name)',
  '--x:var(--y);--y:var(--x, block);display:var(--x)',
  '--unused:none;max-width:var(--w, 30rem)',
  '--unused:none;background:var(--bg, white)',
]) {
  test(`403 visible custom property/font: ${declaration}`, async () => {
    assert.deepEqual(await r400Css(`.ws-feed-title{${declaration}}`), []);
  });
}
for (const selector of [':root', '.ws-feed-body', '.other', '.ws-feed-title']) {
  test(`403 declarations after use in another rule: ${selector}`, async () => {
    const fs = await r400Css(`.ws-feed-title{display:var(--x)}${selector}{--x:none}`);
    assert.ok(fs.some((f) => f.rule === 'C11-FEED-OUT'));
  });
}
for (const origin of ['file', 'style', 'inline', 'title-inline']) {
  test(`403 output variable sources across files: ${origin}`, async () => {
    const fs = await r2cScan({
      cssFiles: { 'assets/a-use.css': '.ws-feed-title{display:var(--x)}',
        ...(origin === 'file' ? { 'assets/z-vars.css': ':root{--x:var(--y)}.other{--y:none}' } : {}) },
      mutatePage: (html) => origin === 'style' ? html.replace('<body>', '<head><style>:root{--x:none}</style></head><body>')
        : origin === 'inline' ? html.replace('<body>', '<body style="--x:none">')
          : origin === 'title-inline' ? html.replace('class="ws-t-cta ws-feed-title"', 'class="ws-t-cta ws-feed-title" style="--x:none"') : html,
    });
    assert.ok(fs.some((f) => f.rule === 'C11-FEED-OUT' && f.file.endsWith('a-use.css')), JSON.stringify(fs));
  });
}
test('403 inline title consumer resolves external variables', async () => {
  const fs = await r2cScan({ cssFiles: { 'assets/vars.css': ':root{--x:none}' },
    mutatePage: (html) => html.replace('class="ws-t-cta ws-feed-title"', 'class="ws-t-cta ws-feed-title" style="display:var(--x)"') });
  assert.equal(fs.length, 2, JSON.stringify(fs));
  assert.ok(fs.every((f) => f.rule === 'C11-FEED-OUT' && /렌더러 허용 구조/.test(f.message)), JSON.stringify(fs));
});
test('403 remaining hide properties resolve variables before their existing predicate', async () => {
  for (const [prop, value] of [
    ['visibility', 'collapse'], ['opacity', '0'], ['white-space', 'nowrap'], ['text-wrap-mode', 'nowrap'],
    ['text-overflow', 'ellipsis'], ['height', '0'], ['max-height', '0'], ['inline-size', '.0px'],
    ['max-block-size', '0'], ['clip', 'rect(0,0,0,0)'], ['clip-path', 'inset(100%)'],
    ['zoom', '0'], ['scale', '0'], ['text-indent', '-9999px'], ['top', '-9999px'],
    ['margin-left', '-9999px'], ['content-visibility', 'hidden'],
  ]) {
    const fs = await r400Css(`:root{--x:${value}}.ws-feed-title{${prop}:var(--x)}`);
    assert.ok(fs.some((f) => f.rule === 'C11-FEED-OUT'), prop);
  }
});
test('403 inline consumers: visible title passes, ancestor zero font fails', async () => {
  const visible = await r2cScan({ cssFiles: { 'assets/vars.css': ':root{--ink:#27392e;--size:14px;--lh:1.4}' },
    mutatePage: (html) => html.replace('class="ws-t-cta ws-feed-title"',
      'class="ws-t-cta ws-feed-title" style="color:var(--ink);font:700 var(--size)/var(--lh) sans-serif"') });
  // 렌더러 구조 검사는 제목의 style 속성 자체를 거부한다. 기존 구조 판정은 유지하고 숨김 오탐만 검사한다.
  assert.equal(visible.length, 2, JSON.stringify(visible));
  assert.ok(visible.every((f) => /렌더러 허용 구조/.test(f.message)), JSON.stringify(visible));
  const fs = await r2cScan({ cssFiles: { 'assets/vars.css': ':root{--size:0}' },
    mutatePage: (html) => html.replace('class="ws-feed-body"', 'class="ws-feed-body" style="font:var(--size)/1.4 sans-serif"') });
  assert.ok(fs.some((f) => f.rule === 'C11-FEED-OUT' && /렌더러 허용 구조/.test(f.message)), JSON.stringify(fs));
  assert.ok(fs.every((f) => !/인라인 style/.test(f.message)), JSON.stringify(fs));
});
// 403 보완 4: 각도·굵기 함수는 건너뛰고 실제 크기·줄높이를 검사한다.
for (const prefix of ['oblique calc(0deg)', 'oblique calc(10deg)', 'calc(400)']) {
  for (const [suffix, hidden] of [['14px/1.4', false], ['0/1.4', true], ['14px/0e0', true]]) {
    for (const variable of [false, true]) {
      const declaration = variable
        ? `--prefix:${prefix};--size:${suffix};font:var(--prefix) var(--size) sans-serif`
        : `font:${prefix} ${suffix} sans-serif`;
      test(`403 supplement 4 function role: ${declaration}`, async () => {
        const findings = await r400Css(`.ws-feed-title{${declaration}}`);
        if (hidden) assert.ok(findings.some((f) => f.rule === 'C11-FEED-OUT'), declaration);
        else assert.deepEqual(findings, []);
      });
    }
  }
}
for (const size of ['calc(0px)', 'calc(0%)', 'calc(14px + 0px)', 'min(14px, 2vw)', 'calc(small)']) {
  for (const variable of [false, true]) {
    const declaration = variable
      ? `--size:${size};font:var(--size)/0e0 sans-serif`
      : `font:${size}/0e0 sans-serif`;
    test(`403 supplement 4 retains size function line height: ${declaration}`, async () => {
      assert.ok((await r400Css(`.ws-feed-title{${declaration}}`)).some((f) => f.rule === 'C11-FEED-OUT'));
    });
  }
}
for (const size of ['calc(0px)', 'calc(0%)']) {
  test(`403 supplement 4 retains zero size: ${size}`, async () => {
    for (const declaration of [`font:${size}/1.4 sans-serif`, `--size:${size};font:var(--size)/1.4 sans-serif`]) {
      assert.ok((await r400Css(`.ws-feed-title{${declaration}}`)).some((f) => f.rule === 'C11-FEED-OUT'));
    }
  });
}
// 403 보완 3: 함수 내부 0, 지수 줄높이, escape된 이름 끝 공백의 재현/대조군.
for (const declaration of [
  'font:calc(14px + 0px + 2vw)/1.4 sans-serif',
  'font:calc(14px + 0 * 1px)/1.4 sans-serif',
  '--size:calc(14px + 0px + 2vw);font:var(--size)/1.4 sans-serif',
  '--size:calc(14px + 0 * 1px);font:var(--size)/1.4 sans-serif',
  'font:clamp(14px, calc(0px + 2vw), 24px)/1.4 sans-serif',
  'font:calc(14px + (0px / 2))/calc(1 + 0) sans-serif',
  'font:calc(14px + 0px)/calc(1 + 0) "Family 0"',
  'font:14px/calc(1 + 0) sans-serif',
  'font:calc(14px)/1.4 "Family 0"',
  'font:oblique 0deg 14px/1e0 sans-serif',
  '--lh:1e-1;font:14px/var(--lh) sans-serif',
  String.raw`--x\ :block;display:var(--x\000020)`,
  String.raw`--x\ :none;--x:block;display:var(--x)`,
]) {
  test(`403 supplement 3 visible: ${JSON.stringify(declaration)}`, async () => {
    assert.deepEqual(await r400Css(`.ws-feed-title{${declaration}}`), []);
  });
}
for (const declaration of [
  'font:oblique 10deg 14px/0e0 sans-serif',
  '--lh:0e0;font:14px/var(--lh) sans-serif',
  'font:14px/0e0px sans-serif', 'font:14px/-0.0e+2px sans-serif',
  'font:14px/.0e-2 sans-serif', 'font:14px/0 sans-serif',
  'line-height:0e0', '--lh:0e0;line-height:var(--lh)',
  'font:calc(14px + 0px)/0 sans-serif',
  'font:calc(14px + 0px)/0e0 sans-serif',
  'font:calc(0px)/1.4 sans-serif',
  'font:calc( 0px )/1.4 sans-serif',
  '--size:calc(0px);font:var(--size)/1.4 sans-serif',
  'font:14px/calc(0) sans-serif',
  '--lh:calc(0px);font:14px/var(--lh) sans-serif',
  String.raw`--x\ :none;display:var(--x\ )`,
  String.raw`--x\ :none;display:var(--x\000020)`,
  String.raw`--x\000020:none;display:var(--x\ )`,
  String.raw`  --x\  :none;display:var(--x\000020)`,
]) {
  test(`403 supplement 3 hidden: ${JSON.stringify(declaration)}`, async () => {
    const findings = await r400Css(`.ws-feed-title{${declaration}}`);
    assert.ok(findings.some((f) => f.rule === 'C11-FEED-OUT'), declaration);
  });
}

// 403 review: 먼저 실패를 확인한 재현 입력과 정상 대조군.
for (const declaration of [
  '--bad:);display:none', 'bad:);color:rgba(0,0,0,0)', 'color:"broken\n;display:none',
  'line-clamp', 'font:oblique 10deg 0/1 sans-serif',
  String.raw`--x:n\6f ne;display:var(--x)`,
  String.raw`--x:none;display:v\61 r(--x)`,
  String.raw`--\78:none;display:var(--x)`,
  String.raw`--x:none;display:var(--\78)`,
  String.raw`display:n\6f ne`, String.raw`color:r\67 ba(0,0,0,0)`,
  String.raw`font:oblique 10deg \30/1 sans-serif`,
  String.raw`--x:\0;display:var(--x)`, String.raw`display:\110000`,
  'display:bad\\\nvalue', 'display:bad\\',
  'bad:(;line-clamp:var(--missing)',
  String.raw`--x\):none;display:var(--x\))`,
  String.raw`--x\,:none;display:var(--x\,)`,
  'font:oblique 10deg 0e0px/1 serif', 'font:oblique 10deg 0e0/1 serif',
  String.raw`--😀:none;display:var(--\😀)`,
]) {
  test(`403 review hidden/undecodable: ${JSON.stringify(declaration)}`, async () => {
    assert.ok((await r400Css(`.ws-feed-title{${declaration}}`)).some((f) => f.rule === 'C11-FEED-OUT'), declaration);
  });
}
test('403 review legacy declaration recovery retains every literal hide family', async () => {
  for (const prefix of ['--bad:);', 'bad:);', 'bad:(;', 'bad:[;', 'bad:"broken\n;', "bad:'broken;", 'bad:];']) {
    for (const hidden of ['display:none', 'visibility:hidden', 'opacity:0', 'line-clamp',
      'line-clamp:1', 'font-size:0', 'color:rgba(0,0,0,0)', 'transform:translateX(-10000px)']) {
      assert.ok((await r400Css(`.ws-feed-title{${prefix}${hidden}}`)).some((f) => f.rule === 'C11-FEED-OUT'), `${prefix}${hidden}`);
    }
  }
});
for (const declaration of [
  'font:oblique 0deg 14px/1.4 sans-serif', 'font:oblique 10deg 14px/1.4 sans-serif',
  'font:oblique 0turn medium/1.4 sans-serif',
  'font:700 14px/1.4 "Family; 0"', '--name:"Family; 0";font:700 14px/1.4 var(--name)',
  String.raw`--x:b\6c ock;display:v\61 r(--x)`,
  String.raw`--\58:none;--x:block;display:var(--x)`,
  String.raw`--lines:\32;line-clamp:var(--lines)`,
  String.raw`--na\+me:block;display:var(--na\+me)`,
  String.raw`--lines:2;line-clamp:v\61 r(--lines)`,
  '--X:2;--x:1;line-clamp:var(--X)',
  String.raw`--x\):block;display:var(--x\000029)`,
  String.raw`--x\,:block;display:var(--x\00002c)`,
  String.raw`background:\110000`,
]) {
  test(`403 review visible font/escape: ${declaration}`, async () => {
    assert.deepEqual(await r400Css(`.ws-feed-title{${declaration}}`), []);
  });
}
test('403 review font size units exclude angles and other dimensions', async () => {
  for (const unit of ['px', 'em', 'rem', 'ex', 'rex', 'ch', 'rch', 'cap', 'rcap', 'ic', 'ric', 'lh', 'rlh',
    'vw', 'vh', 'vi', 'vb', 'vmin', 'vmax', 'svw', 'lvh', 'dvi', 'cqw', 'cqh', 'cqi', 'cqb', 'cqmin', 'cqmax',
    'cm', 'mm', 'Q', 'in', 'pt', 'pc', '%', '']) {
    assert.ok((await r400Css(`.ws-feed-title{font:oblique 10deg 0${unit}/1 serif}`)).length > 0, unit);
  }
  for (const unit of ['deg', 'rad', 'grad', 'turn', 's', 'ms', 'Hz', 'dpi', 'fr']) {
    assert.deepEqual(await r400Css(`.ws-feed-title{font:oblique 0${unit} 14px/1.4 serif}`), [], unit);
  }
});
for (const surface of ['L4', '몰 레일']) for (const style of ['display:none', 'font:oblique 0deg 14px/1.4 sans-serif']) {
  test(`403 review inline duplicate ${surface}: ${style}`, async () => {
    const fs = await r2cScan({ surface, mutatePage: (html) => html.replace('class="ws-t-cta ws-feed-title"',
      `class="ws-t-cta ws-feed-title" style="${style}"`) });
    assert.equal(fs.length, 2, JSON.stringify(fs));
    assert.ok(fs.every((f) => /렌더러 허용 구조/.test(f.message)), JSON.stringify(fs));
  });
}
test('403 review unrelated structure failure must not suppress unreported inline cause', async () => {
  const fs = await r2cScan({ mutatePage: (html) => html.replace('class="ws-feed-body"', 'class="wrong-body"')
    .replace('class="ws-t-cta ws-feed-title"', 'class="ws-t-cta ws-feed-title" style="display:none"') });
  assert.ok(fs.some((f) => /렌더러 허용 구조/.test(f.message)), JSON.stringify(fs));
  assert.ok(fs.some((f) => /인라인 style/.test(f.message)), JSON.stringify(fs));
});
test('403 review same line ancestor and title styles deduplicate by element', async () => {
  const fs = await r2cScan({ mutatePage: (html) => html.replace('<body>', '<body style="display:none">')
    .replace('class="ws-feed-body"', 'class="wrong-body"')
    .replace('class="ws-t-cta ws-feed-title"', 'class="ws-t-cta ws-feed-title" style="display:none"') });
  assert.equal(fs.filter((f) => /인라인 style/.test(f.message)).length, 1, JSON.stringify(fs));
});
test('403 review MED 4 retains conservative scope and fallback policy', async () => {
  for (const css of [
    ':root{--x:block}.ws-feed-title{display:var(--x,none)}',
    '.never{--x:none}.ws-feed-title{--x:block;display:var(--x)}',
  ]) assert.ok((await r400Css(css)).some((f) => f.rule === 'C11-FEED-OUT'), css);
});

test('403 bounded variable combinations and cycles terminate', async () => {
  const defs = Array.from({ length: 20 }, (_, i) => `.other${i}{--x${i}:1;--x${i}:2}`).join('');
  const fs = await r400Css(`${defs}.ws-feed-title{font:${Array.from({ length: 20 }, (_, i) => `var(--x${i})`).join(' ')} 0/0 sans-serif}`);
  assert.ok(fs.some((f) => f.rule === 'C11-FEED-OUT'));
  const cycle = Array.from({ length: 200 }, (_, i) => `--x${i}:var(--x${(i + 1) % 200})`).join(';');
  const cyclic = await r400Css(`:root{${cycle}}.ws-feed-title{display:var(--x0,none)}`);
  assert.ok(cyclic.some((f) => f.rule === 'C11-FEED-OUT'));
});
test('403 real client styles, tokens and existing bundle together: FAIL 0', async () => {
  const cssFiles = {};
  for (const folder of ['client/src', 'client/dist']) {
    const dir = resolve(HERE, '../..', folder);
    assert.ok(existsSync(dir), `${folder} fixture must exist (no build)`);
    const files = readdirSync(dir, { recursive: true }).filter((f) => f.endsWith('.css'));
    assert.ok(files.length > 0, folder);
    for (const file of files) cssFiles[`${folder}/${file.replaceAll('\\', '/')}`] = readFileSync(join(dir, file), 'utf8');
  }
  for (const surface of ['L4', '몰 레일']) for (const stage of ['full', 'noprice']) {
    assert.deepEqual(await r2cScan({ surface, stage, cssFiles }), []);
  }
});

// 400 MED: sibling direction/adjacency and complex negation must use the actual tree.
const r400RelationCases = [
  ['.absent+.ws-feed-title', 0],
  ['.absent~.ws-feed-title', 0],
  ['.ws-feed-title:not(li p)', 0],
  ['.ws-feed-title:not(table td)', 1],
  ['.ws-feed-title:not(.a > .b)', 0],
  ['.ws-feed-title:not(.missing > .b)', 1],
  ['.before + .ws-feed-title', 1],
  ['.earlier ~ .ws-feed-title', 1],
  ['.earlier + .ws-feed-title', 0],
  ['.after ~ .ws-feed-title', 0],
  ['.after + .ws-feed-title', 0],
  ['.outer-only ~ .ws-feed-title', 0],
  ['.ws-feed-title:not(.before + p)', 0],
  ['.ws-feed-title:not(.earlier ~ p)', 0],
  ['.ws-feed-title:not(.absent + p)', 1],
  ['.ws-feed-title:not(.a > p)', 0],
  ['.ws-feed-title:not(.missing > p)', 1],
  ['.ws-feed-title:not(table td, .a > p)', 0],
  ['.ws-feed-title:not(:not(li p))', 1],
  ['.ws-feed-title:not(:not(table td))', 0],
  ['.ws-feed-title:not(li:hover p)', 1],
  ['.ws-feed-title:not(:is(li p))', 1],
  ['.ws-feed-title:not(svg|p)', 1],
  ['.ws-feed-title:not(p >)', 1],
  ['.ws-feed-title:not(::first-line)', 1],
  ['.ws-feed-title:unsupported(foo)', 1],
  ['.outer-before + .a > .ws-feed-title', 1],
  ['.outer-earlier ~ .a .ws-feed-title', 1],
  ['.outer-earlier + .a .ws-feed-title', 0],
  ['.absent + .a .ws-feed-title', 0],
  ['.absent ~ .a > .ws-feed-title', 0],
  ['.outer-before + .a', 1],
  ['.absent ~ .a', 0],
  ['.ws-feed-title:not(.outer-before + .a > p)', 0],
  ['.ws-feed-title:not(.absent ~ .a > p)', 1],
];
for (const surface of ['L4', '몰 레일']) for (const stage of ['full', 'noprice']) {
  for (const [selector, expected] of r400RelationCases) {
    test(`400 MED relations ${surface} ${stage}: ${selector} -> FAIL ${expected}`, async () => {
      const { checkHtmlAff, checkCssAff } = await import('../lib/rules-affiliate.mjs');
      const sink = { notes: new Map(), pairs: new Map(), styles: [] };
      const title = `<p class="ws-t-cta ws-feed-title">${R2C_TITLE}</p>`;
      const siblings = '<i class="earlier"></i><i class="before"></i>text<!-- comment -->';
      const html = r400Html(surface, stage).replace(title,
        `<i class="outer-only outer-earlier"></i><i class="outer-before"></i><div class="a">${siblings}${title.replace('ws-feed-title', 'ws-feed-title b')}<i class="after"></i></div>`);
      // Structural validation is independent: this fixture intentionally adds selector context.
      checkHtmlAff(html, 'index.html', false, () => {}, sink);
      const fs = [];
      checkCssAff(`${selector}{display:none}`, 'assets/feed.css', 7, sink, (...f) => fs.push(f));
      const feed = fs.filter((f) => f[0] === 'C11-FEED-OUT' && f[1] === 'FAIL');
      assert.equal(feed.length, expected, JSON.stringify(feed));
      if (expected) assert.equal(feed[0][3], 7);
    });
  }
  for (const selector of ['.absent+.ws-feed-title', '.absent~.ws-feed-title', '.ws-feed-title:not(li p)', '.ws-feed-title:not(table td)']) {
    test(`400 MED original ${surface} ${stage}: ${selector}`, async () => {
      const { sink, findings, add, checkCssAff } = await r400Context(surface, stage);
      checkCssAff(`${selector}{display:none}`, 'assets/feed.css', 7, sink, add);
      assert.equal(findings.filter((f) => f.rule === 'C11-FEED-OUT').length, selector.includes('table') ? 1 : 0);
    });
  }
}
test('400 MED identical title chains retain different sibling contexts', async () => {
  const { checkHtmlAff, checkCssAff } = await import('../lib/rules-affiliate.mjs');
  const sink = { notes: new Map(), pairs: new Map(), styles: [] };
  checkHtmlAff('<section data-ws-part="feed"><ul><li><i class="before"></i><p class="ws-feed-title">A</p></li><li><p class="ws-feed-title">B</p></li></ul></section>', 'index.html', false, () => {}, sink);
  const fs = [];
  checkCssAff('.before + .ws-feed-title{display:none}', 'feed.css', 1, sink, (...f) => fs.push(f));
  assert.equal(fs.filter((f) => f[0] === 'C11-FEED-OUT').length, 1);
});
test('400 MED C10 baseline: sibling/complex-not approximation and button discrimination unchanged', async () => {
  const { sink, checkCssAff } = await r400Context();
  const desc = (rel) => ({ name: 'a', classes: ['ws-btn'], attrs: { rel } });
  sink.pairs.set('pair', { aff: desc('sponsored'), merch: desc('noopener'), rel: 'index.html', line: 1 });
  for (const [selector, expected] of [
    ['.absent + p', 1], ['.absent ~ p', 1], ['p:not(section p)', 1],
    ['p:not(.ws-aff-note)', 0], ['p:not(table td)', 1], ['.absent p', 0],
    ['a[rel~=sponsored]', 1], ['a:not([rel~=sponsored])', 1], ['a:not(div a)', 0],
  ]) {
    const fs = [];
    checkCssAff(`${selector}{display:none}`, 'feed.css', 1, sink, (...f) => fs.push(f));
    assert.equal(fs.filter((f) => f[0] === 'C10-AFF-OUT').length, expected, selector);
  }
});

// 401: only the allowlisted, unambiguous syntax may prove a C11 mismatch.
const r400UncertainSelectors = [
  String.raw`[class~="ws-\70 robe"]`, String.raw`[cl\61 ss~="ws-probe"]`,
  String.raw`.ws-\70 robe`, String.raw`#ws-\70 robe`, String.raw`\73 pan`,
  String.raw`.ws-prob\e`, String.raw`#ws-prob\e`, String.raw`s\pan`,
  '[dir="RTL"]', '[DIR="RTL" i]', '[dir="RTL" s]',
  '[class~="WS-PROBE"]', '[id="WS-PROBE"]', '.WS-PROBE', '#WS-PROBE',
  '[data-token="AB-CD EF"]', '[data-token~="EF"]', '[data-token|="AB"]',
  '[data-token^="AB"]', '[data-token$="EF"]', '[data-token*="CD"]',
  ':is(span)', ':where(span)', ':has(*)', ':unknown(foo)',
  '[data-token="ab-cd ef" unknown]', 'span:empty(foo)',
];
for (const surface of ['L4', '몰 레일']) for (const stage of ['full', 'noprice']) {
  const target = surface === 'L4' ? 'aside' : '.ws-mall-sec';
  const insert = (html, sibling) => html.replace(surface === 'L4' ? '<aside ' : '<section ', `${sibling}$&`);
  test(`400 HIGH original escaped sibling ${surface} ${stage}`, async () => {
    const selector = surface === 'L4'
      ? String.raw`[class~="ws-feed-\70 hoto"] + .ws-feed-body`
      : String.raw`[class~="ws-feed-\69 tem"] + .ws-feed-title`;
    const { sink, findings, add, checkCssAff } = await r400Context(surface, stage);
    checkCssAff(`${selector}{display:none}`, 'feed.css', 1, sink, add);
    assert.equal(findings.filter((f) => f.rule === 'C11-FEED-OUT').length, 1);
  });
  for (const selector of r400UncertainSelectors) {
    test(`400 HIGH unknown stays unknown ${surface} ${stage}: ${selector}`, async () => {
      const { sink, checkCssAff } = await r400Context(surface, stage, (html) => insert(html,
        '<span class="ws-probe" id="ws-probe" dir="rtl" data-token="ab-cd ef"></span>'));
      // Both positive and nested negative forms must keep unknown = possible hiding.
      for (const probe of [selector, `span:not(${selector})`, `span:not(:not(${selector}))`]) {
        const fs = [];
        checkCssAff(`${probe} + ${target} .ws-feed-title{display:none}`, 'feed.css', 1, sink, (...f) => fs.push(f));
        assert.equal(fs.filter((f) => f[0] === 'C11-FEED-OUT').length, 1, probe);
      }
    });
  }
  test(`400 HIGH simple selector allowlist ${surface} ${stage}`, async () => {
    const { sink, checkCssAff } = await r400Context(surface, stage, (html) => insert(html,
      '<SPAN class="ws-probe" id="ws-probe" dir="rtl" data-token="ab-cd ef"></SPAN>'));
    for (const [selector, expected] of [
      ['SPAN', 1], ['SPAN:not(span)', 0], ['em', 0], ['.absent', 0], ['#absent', 0],
      ['[absent]', 0], ['[DIR="rtl"]', 1], ['[dir="ltr"]', 0], ['[dir="ltr" i]', 0],
      ['[data-token~="ef"]', 1], ['[data-token|="ab"]', 1], ['[data-token^="ab"]', 1],
      ['[data-token$="ef"]', 1], ['[data-token*="cd"]', 1], ['[data-token*="missing"]', 0],
      ['span:not([dir="rtl"])', 0], ['span:not([dir="ltr"])', 1],
    ]) {
      const fs = [];
      checkCssAff(`${selector} + ${target} .ws-feed-title{display:none}`, 'feed.css', 1, sink, (...f) => fs.push(f));
      assert.equal(fs.filter((f) => f[0] === 'C11-FEED-OUT').length, expected, selector);
    }
  });
  for (const tag of ['script', 'style', 'xmp', 'iframe', 'noembed', 'noframes', 'textarea', 'title', 'noscript', 'span']) {
    test(`400 MED empty text mode ${surface} ${stage}: ${tag}`, async () => {
      for (const body of ['', '<!-- foo -->', ' ', 'text']) {
        const { sink, checkCssAff } = await r400Context(surface, stage, (html) => insert(html, `<${tag}>${body}</${tag}>`));
        const empty = body === '' || (tag === 'span' && body === '<!-- foo -->');
        for (const [pseudo, expected] of [[':empty', Number(empty)], [':not(:empty)', Number(!empty)]]) {
          const fs = [];
          checkCssAff(`${tag}${pseudo} + ${target} .ws-feed-title{display:none}`, 'feed.css', 1, sink, (...f) => fs.push(f));
          assert.equal(fs.filter((f) => f[0] === 'C11-FEED-OUT').length, expected, `${pseudo}: ${body}`);
        }
      }
    });
  }
}

// LOW1 PM: choose parser empty semantics once for the entire complex selector.
for (const surface of ['L4', '몰 레일']) for (const stage of ['full', 'noprice']) {
  const target = surface === 'L4' ? 'aside' : '.ws-mall-sec';
  for (const [tag, body] of [['template', '<b>x</b>'], ['textarea', '\n'], ['pre', '\r\n'], ['listing', '\r']]) {
    const run = async (selector) => {
      const { sink, findings, add, checkCssAff } = await r400Context(surface, stage,
        (html) => html.replace(surface === 'L4' ? '<aside ' : '<section ', `<${tag}>${body}</${tag}>$&`));
      checkCssAff(`${selector}{display:none}`, 'feed.css', 7, sink, add);
      return findings.filter((f) => f.severity === 'FAIL');
    };
    for (const pseudo of [':last-child', ':first-child', ':nth-child(999)', ':has(*)']) {
      test(`LOW1 legacy total FAIL ${surface} ${stage} ${tag}${pseudo}`, async () => {
        // origin/main: these bodies are nonempty, so the positive form has total FAIL 0.
        assert.equal((await run(`${tag}:empty${pseudo} + ${target} .ws-feed-title`)).length, 0);
        assert.equal((await run(`${tag}:not(:empty)${pseudo} + ${target} .ws-feed-title`)).length, 1);
      });
    }
    test(`LOW1 whole selector and uncertain syntax ${surface} ${stage} ${tag}`, async () => {
      for (const selector of [
        `${tag}:empty + ${target}:last-child .ws-feed-title`,
        `div:first-child ${tag}:empty + ${target} .ws-feed-title`,
        `${tag}:empty + ${target} .ws-feed-title:not(:has(*))`,
        `${tag}:empty + ${target} .ws-feed-title:not(:not(:first-child))`,
        `${tag}:EMPTY + ${target} .ws-feed-title`,
        `${tag}:empty + ${target} .ws-feed-title:LAST-CHILD`,
        `${tag}:empty:not(.absent) + ${target} .ws-feed-title`,
        `${tag}:not(:not(:empty)) + ${target} .ws-feed-title`,
        `${tag}:empty + ${target} .ws-feed-title:not(.absent)`,
      ]) assert.equal((await run(selector)).length, 0, selector);
      for (const selector of [
        `${tag}:not(:empty) + ${target}:first-child .ws-feed-title`,
        `${tag}:NOT(:empty) + ${target} .ws-feed-title`,
        `${tag}:empty + ${target} .ws-feed-title:l\\61 st-child`,
        `${tag}:\\65 mpty + ${target} .ws-feed-title`,
      ]) assert.equal((await run(selector)).length, 1, selector);
      // The outer selector's legacy decision must also reach :not() arguments.
      assert.equal((await run(`${tag}:not(:not(:empty)) + ${target}:first-child .ws-feed-title`)).length, 0);
    });
    test(`LOW1 simple total FAIL retains parser empty ${surface} ${stage} ${tag}`, async () => {
      assert.equal((await run(`${tag}:empty + ${target} .ws-feed-title`)).length, 1);
      assert.equal((await run(`${tag}:not(:empty) + ${target} .ws-feed-title`)).length, 0);
    });
  }
  test(`LOW1 template descendants legacy total FAIL ${surface} ${stage}`, async () => {
    const { checkHtmlAff, checkCssAff } = await import('../lib/rules-affiliate.mjs');
    const title = `<p class="ws-t-cta ws-feed-title">${R2C_TITLE}</p>`;
    for (const onlyTemplate of [false, true]) {
      const html = r400Html(surface, stage).replace(title,
        `${onlyTemplate ? '' : title}<template><section data-ws-part="feed"><template><p class="ws-feed-title template-only">hidden</p></template></section></template>`);
      const sink = { notes: new Map(), pairs: new Map(), styles: [] };
      const findings = [];
      const add = (rule, severity, file, line, message) => findings.push({ rule, severity, file, line, message });
      checkHtmlAff(html, 'index.html', false, add, sink);
      const htmlFails = findings.filter((f) => f.severity === 'FAIL').length;
      assert.ok(htmlFails > 0, 'structural validation still rejects template titles');
      for (const [selector, extra] of [
        ['.template-only', 0], ['.template-only:not(:empty)', 0],
        ['.template-only:first-child', 1], ['template:last-child .template-only', 1],
        ['.template-only:not(:has(*))', 1], ['.template-only:NOT(:empty)', 1],
        ['.template-only:f\\69 rst-child', 1],
        ['.template-only, .template-only:first-child', 1],
      ]) {
        findings.length = 0;
        checkHtmlAff(html, 'index.html', false, add, { notes: new Map(), pairs: new Map(), styles: [] });
        checkCssAff(`${selector}{display:none}`, 'feed.css', 7, sink, add);
        assert.equal(findings.filter((f) => f.severity === 'FAIL').length, htmlFails + extra, selector);
      }
    }
  });
}

// LOW1: foreign subtrees (including uncertain HTML integration points) keep legacy semantics.
for (const [open, close] of [
  ['<svg>', '</svg>'], ['<math>', '</math>'],
  ['<svg><foreignObject>', '</foreignObject></svg>'],
  ['<svg><desc>', '</desc></svg>'], ['<svg><title>', '</title></svg>'],
  ...['mi', 'mo', 'mn', 'ms', 'mtext'].map((tag) => [`<math><${tag}>`, `</${tag}></math>`]),
  ...['text/html', 'application/xhtml+xml', 'text/plain'].map((encoding) =>
    [`<math><annotation-xml encoding="${encoding}">`, '</annotation-xml></math>']),
  ['<SVG><foreignObject><math><mtext>', '</mtext></math></foreignObject></SVG>'],
]) {
  for (const [tag, body] of [['textarea', '\n'], ['pre', '\r\n'], ['listing', '\r'], ['template', 'x'], ['template', '<g/>']]) {
    test(`LOW1 foreign empty preserves legacy ${open} ${tag} ${JSON.stringify(body)}`, async () => {
      const { sink } = await r400Context('L4', 'full', (html) => html.replace('<aside ',
        `${open}<${tag} style="">${body}</${tag}>${close}<aside `));
      const node = sink.feedInlineStyles.find((entry) => entry.element?.name === tag)?.element;
      assert.ok(node, 'foreign element stays in the selector tree');
      assert.equal(node.empty, false, 'foreign content must not receive HTML empty special cases');
    });
  }
  test(`LOW1 foreign template descendants remain selectable ${open}`, async () => {
    const { sink } = await r400Context('L4', 'full', (html) => html.replace('<aside ',
      `${open}<template style=""><g style=""/><template><g style=""/></template></template>${close}<aside `));
    const nodes = sink.feedInlineStyles.map((entry) => entry.element);
    assert.equal(nodes.length, 3);
    assert.ok(nodes.every(Boolean), 'foreign template descendants stay in the selector tree');
    assert.equal(nodes[1].parent, nodes[0]);
    assert.equal(nodes[2].parent.parent, nodes[0]);
  });
}
test('LOW1 HTML special cases resume after foreign subtree and exclude outer template content', async () => {
  const { sink } = await r400Context('L4', 'full', (html) => html.replace('<aside ',
    '<svg><template><g/></template></svg><textarea style="">\n</textarea><template style=""><svg><g style=""/></svg></template><aside '));
  assert.deepEqual(sink.feedInlineStyles.map((entry) => entry.element?.empty ?? null), [true, true, null]);
});

// LOW 1: HTML parser special elements must only affect the C11 selector context.
for (const surface of ['L4', '몰 레일']) for (const stage of ['full', 'noprice']) {
  const target = surface === 'L4' ? 'aside' : '.ws-mall-sec';
  const insert = (html, sibling) => html.replace(surface === 'L4' ? '<aside ' : '<section ', `${sibling}$&`);
  const cssFails = (checkCssAff, sink, selector) => {
    const findings = [];
    checkCssAff(`${selector}{display:none}`, 'feed.css', 7, sink, (...f) => findings.push(f));
    return findings.filter((f) => f[0] === 'C11-FEED-OUT' && f[1] === 'FAIL');
  };
  for (const tag of ['textarea', 'pre', 'listing']) {
    test(`LOW1 empty leading newline ${surface} ${stage}: ${tag}`, async () => {
      for (const newline of ['\n', '\r\n', '\r']) {
        const cases = [
          [newline, true], ['', true], [newline + newline, false],
          [newline + ' ', false], [newline + 'text', false], [' ' + newline, false],
          [newline + '<!-- comment -->', tag !== 'textarea'],
          ['<!-- comment -->' + newline, false],
          [newline + '<span></span>', false],
        ];
        for (const [body, empty] of cases) {
          const { sink, checkCssAff } = await r400Context(surface, stage, (html) => insert(html, `<${tag}>${body}</${tag}>`));
          const legacyEmpty = (tag === 'textarea' ? body : body.replace(/<!--[\s\S]*?-->/g, '')) === '';
          for (const [pseudo, expected] of [[':empty', Number(empty)], [':not(:empty)', Number(!empty)], [':not(:not(:empty))', Number(legacyEmpty)]]) {
            assert.equal(cssFails(checkCssAff, sink, `${tag}${pseudo} + ${target} .ws-feed-title`).length,
              expected, `${tag}${pseudo}: ${JSON.stringify(body)}`);
          }
        }
      }
    });
  }
  test(`LOW1 empty template content ${surface} ${stage}`, async () => {
    for (const body of ['<p>content</p>', '', ' ', '\n', '\r\n', '<!-- comment -->', '<template><b>nested</b></template>']) {
      const { sink, checkCssAff } = await r400Context(surface, stage, (html) => insert(html, `<template>${body}</template>`));
      const legacyEmpty = body.replace(/<!--[\s\S]*?-->/g, '') === '';
      for (const [pseudo, expected] of [[':empty', 1], [':not(:empty)', 0], [':not(:not(:empty))', Number(legacyEmpty)]]) {
        assert.equal(cssFails(checkCssAff, sink, `template${pseudo} + ${target} .ws-feed-title`).length, expected, `${pseudo}: ${body}`);
      }
      assert.equal(cssFails(checkCssAff, sink, `template > p + ${target} .ws-feed-title`).length, 0);
    }
  });
  test(`LOW1 template contents excluded from document selectors ${surface} ${stage}`, async () => {
    const { checkHtmlAff, checkCssAff } = await import('../lib/rules-affiliate.mjs');
    const sink = { notes: new Map(), pairs: new Map(), styles: [] };
    const findings = [];
    const title = `<p class="ws-t-cta ws-feed-title">${R2C_TITLE}</p>`;
    const html = r400Html(surface, stage).replace(title,
      `${title}<template><section data-ws-part="feed"><p class="ws-feed-title template-only">hidden</p><template><p class="ws-feed-title template-only">nested</p></template></section></template>`);
    checkHtmlAff(html, 'index.html', false, (...f) => findings.push(f), sink);
    assert.ok(findings.some((f) => f[1] === 'FAIL'), 'template markup remains an HTML failure');
    assert.equal(cssFails(checkCssAff, sink, '.template-only').length, 0, 'content is not a document CSS target');
    assert.equal(sink.feedTitles.size, 1, 'only the visible title is a CSS target');
    assert.equal(cssFails(checkCssAff, sink, '.ws-feed-title').length, 1);
  });
  test(`LOW1 template retains title and disclosure failures ${surface} ${stage}`, async () => {
    const title = `<p class="ws-t-cta ws-feed-title">${R2C_TITLE}</p>`;
    for (const mutatePage of [
      (html) => html.replace(title, `<template>${title}</template>`),
      (html) => html.replace(/<p\b[^>]*data-ws-aff="note-feed"[^>]*>[\s\S]*?<\/p>/, '<template>$&</template>'),
      (html) => html.replace(/<p\b[^>]*data-ws-aff="note-f"[^>]*>[\s\S]*?<\/p>/, '<template>$&</template>'),
      (html) => `<template>${html}</template>`,
    ]) {
      const findings = await r2cScan({ surface, stage, mutatePage });
      assert.ok(findings.some((f) => /렌더러 허용 구조|숨김|고지/.test(f.message)), JSON.stringify(findings));
    }
  });
}

test('400 C10 exact=false parser and findings fingerprint', async () => {
  const { parseSelector } = await import('../lib/rules-affiliate.mjs');
  const { createHash } = await import('node:crypto');
  // Frozen C10 coverage: unrelated client CSS edits must not change this baseline.
  const selectors = [
    ...r400UncertainSelectors, ...r400RelationCases.map(([s]) => s),
    ':root', '*', 'html', 'body', '#root', '.ws-aff-note',
    '.ws-footer > .ws-aff-note', '.ws-footer > .ws-aff-note ~ .ws-footer-copy',
    '.ws-layer > .ws-aff-note', '.ws-btn', 'a[rel~=sponsored]',
    'a:not([rel~=sponsored])', '.ws-btn:hover', '.ws-btn::before',
    'p:not(.ws-aff-note)', 'p:not(section p)', 'a:not(div a)', '.absent + p', 'svg|p',
    '.ws-aff-note,\n.ws-footer-copy',
    '.ws-btn:hover,\n.ws-btn:focus-visible',
    ':is(.ws-aff-note, .ws-btn)',
  ];
  // Keep live CSS coverage for the default argument, outside the pinned hash.
  const src = resolve(HERE, '../../client/src');
  for (const file of readdirSync(src, { recursive: true }).filter((f) => f.endsWith('.css')).sort()) {
    for (const chunk of readFileSync(join(src, file), 'utf8').split('}')) {
      const ob = chunk.lastIndexOf('{');
      if (ob < 0) continue;
      const selector = chunk.slice(0, ob).split(/[;{}]/).at(-1).trim();
      assert.deepEqual(parseSelector(selector), parseSelector(selector, false), `${file}: ${selector}`);
    }
  }
  const { sink, checkCssAff } = await r400Context();
  const desc = (rel) => ({ name: 'a', classes: ['ws-btn'], attrs: { rel } });
  sink.pairs.set('pair', { aff: desc('sponsored'), merch: desc('noopener'), rel: 'index.html', line: 1 });
  const fingerprint = (inputs) => {
    const results = inputs.map((input) => {
      const selector = input.replace(/\r\n?/g, '\n');
      const findings = [];
      for (const declaration of ['display:none', 'line-clamp:2', 'color:red']) {
        checkCssAff(`${selector}{${declaration}}`, 'feed.css', 1, sink, (...f) => { if (f[0] === 'C10-AFF-OUT') findings.push(f); });
      }
      assert.deepEqual(parseSelector(selector), parseSelector(selector, false));
      return [parseSelector(selector, false), findings];
    });
    return createHash('sha256').update(JSON.stringify(results)).digest('hex');
  };
  const hash = fingerprint(selectors);
  assert.equal(fingerprint(selectors.map((s) => s.replace(/\r?\n/g, '\r\n'))), hash, 'CRLF and LF corpus fingerprints');
  // Captured from pre-401 rules-affiliate.mjs (485c0dc), verified against current:
  // 84 frozen selectors, 252 C10 evaluations; parser output and findings use LF.
  assert.equal(hash, '16bdc200166f388c352b00f942b4864e093a879105ae5e6019cc369a5b1ec502', `${selectors.length} selectors / ${selectors.length * 3} C10 evaluations`);
});

// ── 알리 고지(12/15 Kenny 확정): 알리 행에는 알리 고지가 정확히 있어야 한다. 쿠팡 고지와 서로 바꿔 쓸 수 없다. ──
const aliFails = (opts) => r2cScan({ provider: 'ALIEXPRESS', ...opts });
for (const surface of ['L4', '몰 레일']) for (const stage of ['full', 'noprice']) {
  test(`알리 고지 clean: ${surface} ${stage} 알리 행 + 알리 고지(블록·푸터) → FAIL 0`, async () => {
    assert.deepEqual(await aliFails({ surface, stage, spec: true, price: stage === 'full' }), []);
  });
}
for (const surface of ['L4', '몰 레일']) {
  const coupangF = `<p class="ws-t-meta ws-aff-note" data-ws-aff="note-f">${AFF_NOTE}</p>`;
  for (const [name, mutatePage] of [
    ['블록 고지 없음', (s) => s.replace(/<p class="ws-t-meta ws-aff-note" id="[^"]*"[^>]*>[^<]*<\/p>/, '')],
    ['블록 고지가 쿠팡 문구', (s) => s.replace(R2C_ALI_NOTE, AFF_NOTE)],
    ['블록 고지 한 글자 변조', (s) => s.replace(R2C_ALI_NOTE, R2C_ALI_NOTE.replace('받아요', '받습니다'))],
    ['푸터 고지 없음', (s) => s.replace(R2C_ALI_FOOT, '')],
    ['푸터에 쿠팡 고지', (s) => s.replace(R2C_ALI_FOOT, coupangF)],
    ['푸터에 두 고지(쿠팡 링크 0)', (s) => s.replace(R2C_ALI_FOOT, coupangF + R2C_ALI_FOOT)],
    ['푸터 알리 고지 2개', (s) => s.replace(R2C_ALI_FOOT, R2C_ALI_FOOT + R2C_ALI_FOOT)],
    ['푸터 알리 고지 숨김', (s) => s.replace(R2C_ALI_FOOT, R2C_ALI_FOOT.replace('<p ', '<p hidden '))],
    ['푸터 알리 고지가 © 뒤', (s) => s.replace(R2C_ALI_FOOT, '').replace('© WithSmall</p>', `© WithSmall</p>${R2C_ALI_FOOT}`)],
    ['알리 링크에 쿠팡 merchant', (s) => s.replaceAll('data-ws-merchant="ALIEXPRESS"', 'data-ws-merchant="COUPANG"')],
  ]) {
    test(`알리 고지: ${surface} ${name} → FAIL`, async () => {
      assert.ok((await aliFails({ surface, mutatePage })).length > 0, name);
    });
  }
  test(`알리 고지: ${surface} 쿠팡 행에 알리 고지 → FAIL`, async () => {
    assert.ok((await r2cScan({ surface, mutatePage: (s) => s.replace(AFF_NOTE, R2C_ALI_NOTE) })).length > 0);
    assert.ok((await r2cScan({ surface, mutatePage: (s) => s.replace('<p class="ws-footer-copy">', `${R2C_ALI_FOOT}<p class="ws-footer-copy">`) })).length > 0);
  });
}
test('알리 고지: 피드 JSON 의 알리 값은 알리 행의 url·imageUrl 형식에만 허용', async () => {
  const img = j(HTTPS, FIMG, '/kf/x.jpg');
  const withRow = (over) => ({ provider: 'ALIEXPRESS', mutateJson: (b) => ({ ...b, rows: [{ ...b.rows[0], ...over }] }) });
  const jsonFails = async (over) => (await r2cScan(withRow(over))).filter((f) => f.file.endsWith('.json'));
  assert.deepEqual(await jsonFails({ imageUrl: img }), []);
  assert.ok((await jsonFails({ url: j(HTTPS, 'www.ali', 'express.com/item/1.html') })).length > 0);
  assert.ok((await jsonFails({ provider: 'COUPANG' })).length > 0, '쿠팡 행에 알리 값');
  assert.ok((await jsonFails({ url: R2_URL })).length > 0, '알리 행에 쿠팡 링크');
  assert.ok((await jsonFails({ imageUrl: j(HTTPS, 'evil.ali', 'express.example/x.jpg') })).length > 0);
});
test('알리 고지: 문안은 copy.ts·affiliate-shops.json·규칙 상수가 바이트 일치', async () => {
  const { ALI_DISCLOSURE } = await import('../lib/rules-affiliate.mjs');
  const root = resolve(HERE, '../..');
  assert.equal(ALI_DISCLOSURE, R2C_ALI_NOTE);
  assert.ok(readFileSync(join(root, 'server/src/prerender/copy.ts'), 'utf8').includes(`aliexpress: '${R2C_ALI_NOTE}'`));
  const shops = JSON.parse(readFileSync(join(root, 'server/affiliate/affiliate-shops.json'), 'utf8')).shops;
  assert.equal(shops.find((x) => x.shopId === 'ALIEXPRESS').disclosure.ko, R2C_ALI_NOTE);
});
