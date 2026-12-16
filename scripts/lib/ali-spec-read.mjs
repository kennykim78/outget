// 알리 상품 상세 「규격 글」 제한 읽기 — 운영자 개발 도구 전용(Kenny 12/16 선택창 허락, 총괄 12/15 14:5x 한도).
//   빌드·서버·클라이언트는 이 파일을 import 하지 않는다(서버 자동 실행 0).
//   한도(상수, 올리지 않는다): 요청 간격 15초 이상 · 하루 100요청(리다이렉트 포함) · 읽은 값 30일 캐시 · 차단·캡차·로그인 요구면 즉시 멈춤.
//   남기는 것은 규격 낱말+치수가 든 짧은 글, 출처 주소, 읽은 날짜뿐. 사진·리뷰·설명 문단·HTML 은 저장하지 않는다.
//   제휴 링크(s.click)는 열지 않는다(가짜 클릭) — 주소는 상품 id 로만 만든다. 우회(헤더 위장·쿠키·캡차 풀이) 없음.
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export const MIN_INTERVAL_MS = 15_000;
export const DAILY_CAP = 100;
export const CACHE_DAYS = 30;
const MAX_HOPS = 3;
const TIMEOUT_MS = 20_000;
const BODY_MAX = 5_000_000;
const SPEC_TEXT_MAX = 60;
const SPEC_MAX = 12;

export const itemUrl = (id) => `https://www.aliexpress.com/item/${id}.html`;

export class BlockedError extends Error {}

const LABELS = [
  ['지름', /지름|직경|diameter/i],
  ['통면', /통면|트랙|running surface|track/i],
  ['바닥', /바닥|floor|base size|bottom/i],
  ['간격', /간격|창살|spacing|bar gap|gap/i],
];
// 차단·캡차·로그인 요구. 넓게 잡는다 — 잘못 걸려도 멈추는 쪽이라 안전하다.
const BLOCK_RE = /_____tmd_____|x5secdata|\/punish\b|nc_1_n1z|id=["']captcha|type=["']password["']|sign in to (?:continue|view)/i;
// 상품 쪽으로 확인되지 않는 200 은 성공으로 남기지 않는다.
const PRODUCT_RE = /"attrName"|"productId"/;

const unescapeJson = (s) => {
  try {
    return JSON.parse(`"${s}"`);
  } catch {
    return s;
  }
};

/** HTML → 규격 글 [{label, text}]. 속성 표(attrName/attrValue)만 — 본문·리뷰·설명 문장은 읽지 않는다. */
export function extractSpecs(html) {
  const out = [];
  const seen = new Set();
  const push = (label, raw) => {
    const text = String(raw).replace(/\s+/g, ' ').trim().slice(0, SPEC_TEXT_MAX);
    const k = `${label}|${text}`;
    if (text && !seen.has(k) && out.length < SPEC_MAX) (seen.add(k), out.push({ label, text }));
  };
  const attr = /"attrName"\s*:\s*"((?:[^"\\]|\\.){1,80})"\s*,\s*(?:"attrNameId"[^,]*,\s*)?"attrValue"\s*:\s*"((?:[^"\\]|\\.){1,120})"/g;
  for (const m of html.matchAll(attr)) {
    const name = unescapeJson(m[1]);
    const value = unescapeJson(m[2]);
    const hit = LABELS.find(([, re]) => re.test(name));
    if (hit && /\d/.test(value)) push(hit[0], `${name}: ${value}`);
  }
  return out;
}

const dayOf = (ms) => new Date(ms + 9 * 3_600_000).toISOString().slice(0, 10);
const readJson = (file) => (existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null);

/**
 * deps: { cacheDir, fetch, now, sleep } → read(id) → { productId, url, readAt, specs, cached }
 *   차단이면 BlockedError(캐시에 남기지 않음). 하루 상한이면 BlockedError. 상품 없음(404·410)은 specs [] 로 캐시.
 */
export function createSpecReader({ cacheDir, fetch = globalThis.fetch, now = Date.now, sleep = (ms) => new Promise((r) => setTimeout(r, ms)) }) {
  const usageFile = join(cacheDir, 'usage.json');
  const save = (file, v) => (mkdirSync(cacheDir, { recursive: true }), writeFileSync(file, `${JSON.stringify(v, null, 2)}\n`));

  async function request(url) {
    const u = readJson(usageFile) ?? {};
    const wait = (u.lastAt ?? 0) + MIN_INTERVAL_MS - now();
    if (wait > 0) await sleep(wait);
    const today = dayOf(now()); // 기다린 뒤의 날짜로 센다
    const count = u.day === today ? u.count : 0;
    if (count >= DAILY_CAP) throw new BlockedError(`하루 상한 ${DAILY_CAP} 도달`);
    save(usageFile, { day: today, count: count + 1, lastAt: now() });
    return fetch(url, { redirect: 'manual', headers: { accept: 'text/html' }, signal: AbortSignal.timeout(TIMEOUT_MS) });
  }

  // 한 번에 하나만: 사용량 확인·대기·요청을 겹치지 않게 한다(다른 프로세스 포함).
  const lockFile = join(cacheDir, 'read.lock');
  return async function read(productId) {
    mkdirSync(cacheDir, { recursive: true });
    try {
      writeFileSync(lockFile, String(process.pid), { flag: 'wx' });
    } catch (e) {
      if (e.code !== 'EEXIST') throw e;
      throw new BlockedError('다른 읽기가 진행 중 — 실행기가 없으면 ali_spec_cache/read.lock 을 지운다');
    }
    try {
      return await readLocked(productId);
    } finally {
      rmSync(lockFile, { force: true });
    }
  };

  async function readLocked(productId) {
    const id = String(productId);
    if (!/^\d{6,20}$/.test(id)) throw new Error('상품 id 형식 오류');
    const file = join(cacheDir, `${id}.json`);
    const hit = readJson(file);
    if (hit && now() - Date.parse(hit.readAt) < CACHE_DAYS * 86_400_000) return { ...hit, cached: true };

    let url = itemUrl(id);
    let res = await request(url);
    for (let hop = 0; res.status >= 300 && res.status < 400; hop++) {
      const next = new URL(res.headers.get('location') ?? '', url);
      const ok = next.protocol === 'https:' && /^(?:[a-z]{2}|www)\.aliexpress\.com$/.test(next.hostname) && next.pathname === `/item/${id}.html`;
      if (!ok || hop >= MAX_HOPS) throw new BlockedError(`리다이렉트 ${next.hostname}${next.pathname.slice(0, 40)}`);
      url = next.href;
      res = await request(url);
    }
    const gone = res.status === 404 || res.status === 410;
    if (!gone && res.status !== 200) throw new BlockedError(`HTTP ${res.status}`);
    const html = gone ? '' : await res.text();
    if (html.length > BODY_MAX) throw new BlockedError('응답 크기 초과');
    if (BLOCK_RE.test(html)) throw new BlockedError('차단·캡차·로그인 쪽');
    if (!gone && !PRODUCT_RE.test(html)) throw new BlockedError('상품 쪽 확인 불가');
    const row = { productId: id, url, readAt: new Date(now()).toISOString(), specs: extractSpecs(html) };
    save(file, row);
    return { ...row, cached: false };
  }
}
