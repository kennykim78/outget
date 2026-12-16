// S2 — AliExpress 공식 API transport + gen-product-feed --live 시험. 가짜 fetch 만(실호출·실제 키 0).
//   검증: 서명(IOP HMAC-SHA256)·요청 형태·응답 정규화(필드 5개만)·FOOD/HEALTH 제외·금지어/가격·날짜 제목 제거·
//   키 없음 → 호출 0·키 값 출력 0·server/product-feed 쓰기 거부·C1-FETCH 파일 한정 예외.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { AE_FIELDS, AE_GATEWAY, AE_METHOD, AE_SORT_LABEL, AE_SORT_VOLUME_LABEL, buildRequest, createAliexpressTransport, orderByVolume, parseResponse, signBaseString, signParams } from '../lib/shop-transport-aliexpress.mjs';
import { DEFAULT_TRIAL_OUT_DIR, collectTargets, generateFeeds, main, outDirProblem, readEnvNames } from '../dev/gen-product-feed.mjs';
import { FEED_IMG_HOSTS, FEED_LINK_RES, feedTitleHasPriceOrDate } from '../lib/rules-affiliate.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const BANNED = JSON.parse(readFileSync(join(ROOT, 'server', 'src', 'seed', 'banned-words.json'), 'utf8'));
const FAKE = { appKey: 'ALIKEYzzFAKE1234', appSecret: 'ALISECzzFAKE56', trackingId: 'TRACKzzFAKE' };
const FAKE_ENV = { ALIEXPRESS_APP_KEY: FAKE.appKey, ALIEXPRESS_APP_SECRET: FAKE.appSecret, ALIEXPRESS_TRACKING_ID: FAKE.trackingId };
const LINK_RE = FEED_LINK_RES.ALIEXPRESS; // server/src/engine/providers.ts FEED_LINK_RE 원문 대조 미러
const IMG_HOSTS = [...FEED_IMG_HOSTS.ALIEXPRESS];
const RULES = { ALIEXPRESS: { linkRe: LINK_RE, imageHosts: IMG_HOSTS } };
const TERMS = { checkedAt: '2026-12-01', displayFields: ['title', 'url', 'imageUrl', 'price'] };
const made = [];
const tmp = () => {
  const d = mkdtempSync(join(tmpdir(), 'ae-transport-'));
  made.push(d);
  return d;
};
test.after(() => {
  for (const d of made) rmSync(d, { recursive: true, force: true });
});

const product = (i, over = {}) => ({
  product_id: `PIDzz${i}`,
  product_title: `햄스터 쳇바퀴 통면 ${i}호`,
  promotion_link: `https://s.click.aliexpress.com/e/_Fake${i}abc`,
  product_main_image_url: `https://ae01.alicdn.com/kf/F${i}.jpg`,
  target_sale_price: `${12900 + i}.00`,
  target_sale_price_currency: 'KRW',
  commission_rate: '7.0%',
  lastest_volume: 999,
  evaluate_rate: '98.2%',
  shop_id: 123,
  shop_url: 'https://shopzz.example/x',
  ...over,
});
const okBody = (products) => JSON.stringify({ aliexpress_affiliate_product_query_response: { resp_result: { resp_code: 200, resp_msg: 'ok', result: { products: { product: products } } } } });
/** 가짜 fetch — 호출을 기록하고 본문의 keywords 로 응답을 고른다. */
function fakeFetch(calls, productsFor, { status = 200, raw = null } = {}) {
  return async (url, init) => {
    const params = Object.fromEntries(new URLSearchParams(init.body));
    calls.push({ url, init, params });
    return { ok: status >= 200 && status < 300, status, text: async () => raw ?? okBody(productsFor(params.keywords)) };
  };
}

// ── 서명 ─────────────────────────────────────────────
test('서명: sign·빈 값 제외, 키 오름차순 key+value 이어 붙임, HMAC-SHA256 16진 대문자', () => {
  const p = { timestamp: '1700000000000', app_key: 'k', method: 'm', sign: 'OLD', empty: '', nul: null, keywords: '햄스터 쳇바퀴' };
  assert.equal(signBaseString(p), 'app_keykkeywords햄스터 쳇바퀴methodmtimestamp1700000000000');
  const want = createHmac('sha256', 'sec').update('app_keykkeywords햄스터 쳇바퀴methodmtimestamp1700000000000', 'utf8').digest('hex').toUpperCase();
  assert.equal(signParams(p, 'sec'), want);
  assert.match(want, /^[0-9A-F]{64}$/);
  assert.throws(() => signParams(p, ''), /서명 키 없음/);
});

test('buildRequest: 공식 메서드·KRW·KO·KR·tracking_id·fields 7개(주문 수·평점은 정렬용), sort 미전송, sign 이 나머지 전부를 덮음, 비밀키 본문 0', () => {
  const { url, body, params } = buildRequest({ keyword: ' 골든햄스터 쳇바퀴 ', limit: 10, creds: FAKE, timestampMs: 1_765_000_000_000 });
  assert.equal(url, AE_GATEWAY);
  assert.equal(new URL(AE_GATEWAY).hostname, ['api-sg', 'aliexpress', 'com'].join('.'));
  assert.equal(params.method, AE_METHOD);
  assert.equal(params.sign_method, 'sha256');
  assert.equal(params.keywords, '골든햄스터 쳇바퀴');
  assert.equal(params.target_currency, 'KRW');
  assert.equal(params.target_language, 'KO');
  assert.equal(params.ship_to_country, 'KR');
  assert.equal(params.tracking_id, FAKE.trackingId);
  assert.equal(params.page_size, '10');
  assert.deepEqual(params.fields.split(','), [...AE_FIELDS]);
  assert.ok(!('sort' in params));
  for (const bad of ['commission', 'shop', 'product_id']) assert.ok(!params.fields.includes(bad), bad);
  const { sign, ...rest } = params;
  assert.equal(sign, signParams(rest, FAKE.appSecret));
  assert.ok(!body.includes(FAKE.appSecret));
  assert.equal(Object.fromEntries(new URLSearchParams(body)).sign, sign);
  assert.equal(buildRequest({ keyword: 'x', limit: 500, creds: FAKE, timestampMs: 1 }).params.page_size, '50');
  assert.throws(() => buildRequest({ keyword: ' ', limit: 10, creds: FAKE, timestampMs: 1 }), /검색어/);
});

// ── 응답 정규화 ────────────────────────────────────────
test('parseResponse: 필드 5개만 남김(수수료·판매량·평점·id·판매처 0), KRW 소수 0 제거, 비KRW 그대로', () => {
  const items = parseResponse(JSON.parse(okBody([product(1), product(2, { target_sale_price: '9.99', target_sale_price_currency: 'USD' }), product(3, { target_sale_price: '12,900' })])));
  assert.equal(items.length, 3);
  for (const it of items) assert.deepEqual(Object.keys(it).sort(), ['product_main_image_url', 'product_title', 'promotion_link', 'rate', 'target_sale_price', 'target_sale_price_currency', 'volume']);
  assert.equal(items[0].target_sale_price, '12901');
  assert.equal(items[1].target_sale_price, '9.99');
  assert.equal(items[2].target_sale_price, '12,900');
  assert.ok(!JSON.stringify(items).match(/commission|evaluate|PIDzz|shopzz/));
});

test('parseResponse: 오류 응답 → 코드만 담은 오류, 상품 없음 → 빈 배열', () => {
  assert.throws(() => parseResponse({ error_response: { code: 'IncompleteSignature', msg: `secret ${FAKE.appSecret}` } }), (e) => /IncompleteSignature/.test(e.message) && !e.message.includes(FAKE.appSecret));
  assert.throws(() => parseResponse({ code: '15', message: 'x' }), /API 오류 15/);
  assert.throws(() => parseResponse({ aliexpress_affiliate_product_query_response: { resp_result: { resp_code: 405 } } }), /결과 코드 405/);
  assert.deepEqual(parseResponse({ aliexpress_affiliate_product_query_response: { resp_result: { resp_code: 200, result: {} } } }), []);
});

test('transport(가짜 fetch): POST·redirect error·게이트웨이 1곳, method/sort 기록, HTTP 오류·공급자 불일치 거부', async () => {
  const calls = [];
  const t = createAliexpressTransport({ fetch: fakeFetch(calls, () => [product(1)]), now: () => 1_765_000_000_000 });
  const r = await t({ provider: 'ALIEXPRESS', keyword: '골든햄스터 쳇바퀴', limit: 10, creds: FAKE });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, AE_GATEWAY);
  assert.equal(calls[0].init.method, 'POST');
  assert.equal(calls[0].init.redirect, 'error');
  assert.equal(calls[0].params.timestamp, '1765000000000');
  assert.deepEqual({ method: r.method, sort: r.sort }, { method: AE_METHOD, sort: AE_SORT_VOLUME_LABEL });
  assert.equal(r.items.length, 1);
  assert.deepEqual(Object.keys(r.items[0]).sort(), ['product_main_image_url', 'product_title', 'promotion_link', 'target_sale_price', 'target_sale_price_currency']); // 주문 수·평점은 떼고 내보냄
  await assert.rejects(t({ provider: 'COUPANG', keyword: 'x', limit: 10, creds: FAKE }), /공급자 불일치/);
  const t500 = createAliexpressTransport({ fetch: fakeFetch([], () => [], { status: 500 }), now: () => 1 });
  await assert.rejects(t500({ provider: 'ALIEXPRESS', keyword: 'x', limit: 10, creds: FAKE }), /HTTP 500/);
  const tBad = createAliexpressTransport({ fetch: fakeFetch([], () => [], { raw: '<html>' }), now: () => 1 });
  await assert.rejects(tBad({ provider: 'ALIEXPRESS', keyword: 'x', limit: 10, creds: FAKE }), /JSON 아님/);
});

// ── 생성기 연결(FOOD/HEALTH 제외·제목 제거) ─────────────────
const fakeEngine = {
  createCatalog: () => ({}),
  isAnimalTypeExposable: () => true,
  listResolvedRequirements: (_c, id) => [
    { animalTypeId: id, supplyItemId: 'wheel', item: { category: 'TOY' } },
    { animalTypeId: id, supplyItemId: 'pellet', item: { category: 'FOOD' } },
    { animalTypeId: id, supplyItemId: 'scale', item: { category: 'HEALTH' } },
  ],
  isRequirementExposable: () => true,
  buildSearchKeyword: (_at, r) => `골든햄스터 ${r.supplyItemId}`,
};
const fakeSeed = { animalTypes: [{ id: 'hamster-golden' }] };

test('generateFeeds + 실제 transport(가짜 fetch): FOOD/HEALTH 호출 0, 금지어·가격/날짜 제목 행 0, 키 값 출력 0', async () => {
  const calls = [];
  const products = [
    product(1),
    product(2, { product_title: '최저가 햄스터 쳇바퀴' }),
    product(3, { product_title: '베스트 쳇바퀴' }),
    product(4, { product_title: '안전한 쳇바퀴' }),
    product(5, { product_title: '쳇바퀴 12,900원 특별' }),
    product(6, { product_title: '쳇바퀴 12월 입고' }),
    product(7, { promotion_link: 'https://evil.example/e/_x' }),
    product(8),
  ];
  const targets = collectTargets(fakeSeed, fakeEngine, '2026-12-10');
  assert.deepEqual(targets.map((t) => t.supplyItemId), ['wheel']);
  const out = await generateFeeds({
    targets,
    env: FAKE_ENV,
    transport: createAliexpressTransport({ fetch: fakeFetch(calls, () => products), now: () => 1_765_000_000_000 }),
    providers: ['ALIEXPRESS'],
    nowMs: 1_765_000_000_000,
    banned: BANNED,
    existingTerms: { ALIEXPRESS: TERMS },
    rules: RULES,
    titleDrop: feedTitleHasPriceOrDate,
  });
  assert.equal(calls.length, 1);
  assert.ok(calls.every((c) => !/pellet|scale/.test(c.params.keywords)));
  const file = out.files[0];
  assert.deepEqual(file.api, { method: AE_METHOD, sort: AE_SORT_VOLUME_LABEL });
  assert.deepEqual(file.rows.map((r) => r.title), ['햄스터 쳇바퀴 통면 1호', '햄스터 쳇바퀴 통면 8호']);
  assert.deepEqual(file.rows[0].price, { amount: 12901, currency: 'KRW' });
  assert.equal(file.rows[0].imageUrl, 'https://ae01.alicdn.com/kf/F1.jpg');
  const all = JSON.stringify(out);
  for (const v of Object.values(FAKE)) assert.ok(!all.includes(v), 'key value leaked');
  assert.match(out.log.join('\n'), /행 2 · 제외 6/);
});

test('12/11 16:3x: 실제 응답 형태(/a/<긴 코드> 전체 1065자 링크·ae-pic-a1.aliexpress-media.com 이미지) 행이 남는다', async () => {
  const realLink = `https://s.click.aliexpress.com/a/${'Ab9_-'.repeat(206)}Zz`;
  assert.equal(realLink.length, 1065);
  const products = [
    product(1, { promotion_link: realLink, product_main_image_url: 'https://ae-pic-a1.aliexpress-media.com/kf/S1.jpg' }),
    product(2, { promotion_link: `${realLink}x`, product_main_image_url: 'https://ae-pic-a1.aliexpress-media.com.evil.example/kf/S2.jpg' }),
    product(3, { promotion_link: `https://s.click.aliexpress.com/a/${'x'.repeat(1201)}` }),
  ];
  const out = await generateFeeds({
    targets: [{ animalTypeId: 'a', supplyItemId: 'wheel', keyword: 'k' }],
    env: FAKE_ENV,
    transport: createAliexpressTransport({ fetch: fakeFetch([], () => products), now: () => 1_765_000_000_000 }),
    providers: ['ALIEXPRESS'],
    nowMs: 1_765_000_000_000,
    banned: BANNED,
    existingTerms: { ALIEXPRESS: TERMS },
    rules: RULES,
  });
  const rows = out.files[0].rows;
  assert.deepEqual(rows.map((r) => r.url), [realLink, `${realLink}x`]);
  assert.equal(rows[0].imageUrl, 'https://ae-pic-a1.aliexpress-media.com/kf/S1.jpg');
  assert.equal(rows[1].imageUrl, null); // 접미 위장 호스트 → 이미지만 null(행은 링크 규칙으로 판단)
});

test('generateFeeds: transport 오류는 코드만(키 값 0)', async () => {
  const t = createAliexpressTransport({ fetch: fakeFetch([], () => [], { raw: JSON.stringify({ error_response: { code: 'InvalidApiKey' } }) }), now: () => 1 });
  const out = await generateFeeds({ targets: [{ animalTypeId: 'a', supplyItemId: 'wheel', keyword: 'k' }], env: FAKE_ENV, transport: t, providers: ['ALIEXPRESS'], nowMs: 0, banned: BANNED, existingTerms: { ALIEXPRESS: TERMS }, rules: RULES });
  assert.match(out.errors.join('\n'), /호출 실패 \(aliexpress: API 오류 InvalidApiKey\)/);
  for (const v of Object.values(FAKE)) assert.ok(!out.errors.join('\n').includes(v));
});

// ── main --live ─────────────────────────────────────
const envText = (o) => Object.entries(o).map(([k, v]) => [k, v].join('=')).join('\n');
function feedDirWith(terms) {
  const d = tmp();
  writeFileSync(join(d, 'aliexpress.json'), JSON.stringify({ v: 1, provider: 'ALIEXPRESS', source: 'OFFICIAL_API', api: { method: null, sort: null }, terms, generatedAt: null, rows: [] }));
  return d;
}
function capture() {
  const o = { out: [], err: [] };
  return { o, io: { stdout: (l) => o.out.push(l), stderr: (l) => o.err.push(l) } };
}
const neverFetch = (calls) => async () => {
  calls.push(1);
  throw new Error('must not be called');
};

test('main --live: 키 없음 → exit 3, 이름별 present/missing 만, fetch 0, 파일 0', async () => {
  const d = tmp();
  const envFile = join(d, '.env');
  writeFileSync(envFile, `# x\n${envText({ ALIEXPRESS_APP_KEY: FAKE.appKey })}\nOTHER=1\n`);
  const outDir = join(d, 'out');
  const calls = [];
  const { o, io } = capture();
  const code = await main(['--live', '--env-file', envFile, '--out-dir', outDir, '--feed-dir', feedDirWith(TERMS)], io, { fetch: neverFetch(calls), loadServer: async () => assert.fail('no load') });
  assert.equal(code, 3);
  assert.equal(calls.length, 0);
  assert.ok(o.out.includes('gen-product-feed: ALIEXPRESS_APP_KEY: present'));
  assert.ok(o.out.includes('gen-product-feed: ALIEXPRESS_APP_SECRET: missing'));
  assert.ok(o.out.includes('gen-product-feed: ALIEXPRESS_TRACKING_ID: missing'));
  assert.match(o.err.join('\n'), /키 없음/);
  assert.ok(![...o.out, ...o.err].join('\n').includes(FAKE.appKey));
  assert.equal(existsSync(outDir), false);
});

test('main --live: env 파일 자체가 없어도 → exit 3, fetch 0', async () => {
  const calls = [];
  const { o, io } = capture();
  const code = await main(['--live', '--env-file', join(tmp(), 'none.env'), '--out-dir', join(tmp(), 'o')], io, { fetch: neverFetch(calls) });
  assert.equal(code, 3);
  assert.equal(calls.length, 0);
  assert.equal(o.out.filter((l) => l.endsWith(': missing')).length, 3);
});

test('main --live: 키 있어도 약관 확인(terms.checkedAt) 없음 → exit 4, fetch 0, 값 출력 0', async () => {
  const d = tmp();
  writeFileSync(join(d, '.env'), `export ${envText(FAKE_ENV).replace(/\n/g, '\nexport ')}\n`);
  const calls = [];
  const { o, io } = capture();
  const code = await main(['--live', '--env-file', join(d, '.env'), '--out-dir', join(d, 'out'), '--feed-dir', feedDirWith({ checkedAt: null, displayFields: [] })], io, { fetch: neverFetch(calls) });
  assert.equal(code, 4);
  assert.equal(calls.length, 0);
  assert.equal(o.out.filter((l) => l.endsWith(': present')).length, 3);
  for (const v of Object.values(FAKE)) assert.ok(![...o.out, ...o.err].join('\n').includes(v));
});

test('main --live: 출력 디렉터리가 server/product-feed(또는 하위·--feed-dir) → exit 5, fetch 0', async () => {
  const d = tmp();
  writeFileSync(join(d, '.env'), envText(FAKE_ENV));
  const feedDir = feedDirWith(TERMS);
  for (const out of [join(ROOT, 'server', 'product-feed'), join(ROOT, 'server', 'product-feed', 'sub'), join(ROOT, 'server', 'product-feed', '..', 'product-feed'), feedDir]) {
    const calls = [];
    const { io } = capture();
    const code = await main(['--live', '--env-file', join(d, '.env'), '--out-dir', out, '--feed-dir', feedDir], io, { fetch: neverFetch(calls) });
    assert.equal(code, 5, out);
    assert.equal(calls.length, 0);
  }
  assert.notEqual(outDirProblem(join(ROOT, 'server', 'product-feed')), null);
  if (process.platform === 'win32') assert.notEqual(outDirProblem(join(ROOT, 'SERVER', 'Product-Feed')), null);
  assert.equal(outDirProblem(DEFAULT_TRIAL_OUT_DIR), null);
  assert.equal(DEFAULT_TRIAL_OUT_DIR, join(ROOT, '_workspace', 'feed-trial'));
});

test('main --live: 키·약관 있음 + 가짜 fetch → out-dir/aliexpress.json 만 씀, FOOD/HEALTH 호출 0, 키 값 0', async () => {
  const d = tmp();
  writeFileSync(join(d, '.env'), `${envText({ ALIEXPRESS_APP_KEY: `"${FAKE.appKey}"`, ALIEXPRESS_APP_SECRET: `'${FAKE.appSecret}'`, ALIEXPRESS_TRACKING_ID: FAKE.trackingId })}\n`);
  const feedDir = feedDirWith(TERMS);
  const before = readFileSync(join(feedDir, 'aliexpress.json'), 'utf8');
  const outDir = join(d, 'trial');
  const calls = [];
  const { o, io } = capture();
  const loadServer = async () => ({
    engine: fakeEngine,
    readSeedDir: () => fakeSeed,
    providers: { FEED_LINK_RE: { ALIEXPRESS: LINK_RE }, FEED_IMAGE_HOSTS: { ALIEXPRESS: IMG_HOSTS } },
  });
  const code = await main(['--live', '--env-file', join(d, '.env'), '--out-dir', outDir, '--feed-dir', feedDir, '--as-of', '2026-12-10'], io, { fetch: fakeFetch(calls, () => [product(1), product(2, { product_title: '판매순 쳇바퀴' })]), now: () => 1_765_000_000_000, loadServer });
  assert.equal(code, 0, o.err.join('\n'));
  assert.equal(calls.length, 1);
  assert.equal(calls[0].params.app_key, FAKE.appKey); // 따옴표 벗긴 값이 요청에만 쓰인다
  assert.equal(calls[0].params.keywords, 'hamster wheel'); // API 에는 영문 검색어
  assert.deepEqual(readdirSync(outDir), ['aliexpress.json']);
  const written = readFileSync(join(outDir, 'aliexpress.json'), 'utf8');
  const f = JSON.parse(written);
  assert.equal(f.rows.length, 1);
  assert.equal(f.rows[0].keyword, '골든햄스터 wheel');
  assert.deepEqual(f.terms, TERMS);
  assert.equal(readFileSync(join(feedDir, 'aliexpress.json'), 'utf8'), before);
  const everything = [written, ...o.out, ...o.err].join('\n');
  for (const v of Object.values(FAKE)) assert.ok(!everything.includes(v), 'key value leaked');
});

test('readEnvNames: 지정 이름만·따옴표 한 쌍 제거·주석 무시', () => {
  const d = tmp();
  writeFileSync(join(d, '.env'), `# ALIEXPRESS_APP_KEY=no\nALIEXPRESS_APP_KEY = "a b"\r\nexport ALIEXPRESS_TRACKING_ID='t'\nDATABASE_URL=x\n`);
  assert.deepEqual(readEnvNames(join(d, '.env'), ['ALIEXPRESS_APP_KEY', 'ALIEXPRESS_TRACKING_ID', 'ALIEXPRESS_APP_SECRET']), { ALIEXPRESS_APP_KEY: 'a b', ALIEXPRESS_TRACKING_ID: 't' });
});

// ── 컴플라이언스: 호스트 예외는 transport 파일 한정 ──────────────
test('C1-FETCH: 게이트웨이 호출은 scripts/lib/shop-transport-aliexpress.mjs 에서만 통과, 같은 코드가 다른 파일이면 FAIL', () => {
  const r = tmp();
  mkdirSync(join(r, 'server', 'src', 'seed'), { recursive: true });
  copyFileSync(join(ROOT, 'server', 'src', 'seed', 'banned-words.json'), join(r, 'server', 'src', 'seed', 'banned-words.json'));
  const src = readFileSync(join(ROOT, 'scripts', 'lib', 'shop-transport-aliexpress.mjs'), 'utf8');
  for (const rel of ['scripts/lib/shop-transport-aliexpress.mjs', 'scripts/dev/other.mjs', 'scripts/dev/gen-product-feed-copy.mjs', 'server/src/x.ts', 'client/src/x.ts']) {
    mkdirSync(dirname(join(r, rel)), { recursive: true });
    writeFileSync(join(r, rel), src);
  }
  const res = spawnSync(process.execPath, [join(ROOT, 'scripts', 'compliance-scan.mjs'), '--root', r, '--json', '--now', '2026-12-10'], { encoding: 'utf8' });
  const fetchFails = JSON.parse(res.stdout).findings.filter((f) => f.rule === 'C1-FETCH').map((f) => f.file);
  assert.ok(!fetchFails.includes('scripts/lib/shop-transport-aliexpress.mjs'), JSON.stringify(fetchFails));
  for (const rel of ['scripts/dev/other.mjs', 'scripts/dev/gen-product-feed-copy.mjs', 'server/src/x.ts', 'client/src/x.ts']) assert.ok(fetchFails.includes(rel), rel);
});

test('orderByVolume: 주문 수 큰 순 → 평점 큰 순, 값 없는 행은 뒤(원래 순서), 정렬용 값은 떼고, 값이 하나도 없으면 API_DEFAULT·순서 그대로', () => {
  const it = (t, volume, rate) => ({ product_title: t, volume, rate });
  const r = orderByVolume([it('a', null, null), it('b', 10, 90), it('c', 500, 80), it('d', 10, 95), it('e', null, null)]);
  assert.equal(r.sort, AE_SORT_VOLUME_LABEL);
  assert.deepEqual(r.items.map((x) => x.product_title), ['c', 'd', 'b', 'a', 'e']);
  for (const x of r.items) assert.ok(!('volume' in x) && !('rate' in x));
  const none = orderByVolume([it('x', null, 50), it('y', null, 99)]);
  assert.equal(none.sort, AE_SORT_LABEL);
  assert.deepEqual(none.items.map((x) => x.product_title), ['x', 'y']);
});

test('parseResponse: 주문 수·평점 문자열 정규화(1,234 · 95.5%), 이상한 값은 null', () => {
  const [a, b] = parseResponse(JSON.parse(okBody([product(1, { lastest_volume: '1,234', evaluate_rate: '95.5%' }), product(2, { lastest_volume: 'many', evaluate_rate: undefined })])));
  assert.deepEqual([a.volume, a.rate, b.volume, b.rate], [1234, 95.5, null, null]);
});
