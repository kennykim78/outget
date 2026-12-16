// S2(01 architect plan) — AliExpress Affiliate 공식 API transport(운영자 개발 도구 전용, 불변식 ①).
//   쓰는 곳은 scripts/dev/gen-product-feed.mjs --live 하나뿐이다. 빌드·서버·클라이언트는 이 파일을 import 하지 않는다.
//   이 파일이 저장소에서 AliExpress API 게이트웨이 호스트 리터럴을 가진 유일한 파일이다
//   (scripts/lib/rules-source.mjs FETCH_HOST_ALLOW 의 파일 한정 예외 ALIEXPRESS_TRANSPORT_FILE).
//   하는 일: 공식 메서드 aliexpress.affiliate.product.query 를 서명(HMAC-SHA256)해 한 번 호출하고, 응답에서
//   표시 후보 필드(상품명·제휴 링크·대표 이미지 URL·가격·통화)만 골라 shop-api.mjs normalizeItem 이 읽는 형태로 돌려준다.
//   수수료·판매량·평점·상품 id·판매처는 요청 fields 에 넣지 않고, 응답에 와도 옮기지 않는다. 이미지는 내려받지 않는다(URL 만).
//   키 값은 어떤 오류 메시지·반환값에도 넣지 않는다 — 오류는 단계·코드만.
import { createHmac } from 'node:crypto';

/** API 게이트웨이(IOP sync). 호스트 리터럴은 이 줄 하나. */
export const AE_GATEWAY = 'https://api-sg.aliexpress.com/sync';
export const AE_METHOD = 'aliexpress.affiliate.product.query';
/**
 * 정렬 파라미터는 보내지 않는다(API 기본 정렬). 판매량·가격 정렬은 고르지 않는다 — 「판매순」·「최저가」 금지어와 같은 취지.
 *   피드 파일 api.sort 는 행이 있으면 non-null 이어야 하므로(product-feed.ts 377 S6) 「API 기본」을 뜻하는 식별자를 기록한다.
 */
export const AE_SORT_LABEL = 'API_DEFAULT';
/** 받은 결과 안에서 주문 수 → 평점 순으로 다시 줄 세웠다는 표식(주문 수 값이 하나라도 있을 때). API 정렬 파라미터는 여전히 안 보낸다. */
export const AE_SORT_VOLUME_LABEL = 'VOLUME_IN_RESULTS';
/** 요청하는 응답 필드(이것만). shop-api.mjs FIELD.ALIEXPRESS 와 같은 이름. */
export const AE_FIELDS = Object.freeze(['product_title', 'promotion_link', 'product_main_image_url', 'target_sale_price', 'target_sale_price_currency', 'lastest_volume', 'evaluate_rate']);
const PAGE_SIZE_MAX = 50;
const TIMEOUT_MS = 15_000;
const BODY_MAX_BYTES = 2_000_000;

/**
 * IOP 서명: sign 을 뺀 파라미터를 키 오름차순(코드 단위 순)으로 key+value 이어 붙인 문자열의 HMAC-SHA256(키 = app secret), 16진 대문자.
 *   값이 undefined·null·빈 문자열인 파라미터는 서명·전송 모두에서 뺀다(buildRequest 가 같은 규칙).
 */
export function signBaseString(params) {
  return Object.keys(params)
    .filter((k) => k !== 'sign' && params[k] !== undefined && params[k] !== null && params[k] !== '')
    .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))
    .map((k) => `${k}${params[k]}`)
    .join('');
}
export function signParams(params, appSecret) {
  if (typeof appSecret !== 'string' || appSecret === '') throw new Error('aliexpress: 서명 키 없음');
  return createHmac('sha256', appSecret).update(signBaseString(params), 'utf8').digest('hex').toUpperCase();
}

/**
 * 요청 하나(순수). creds = { appKey, appSecret, trackingId }(shop-api providerCreds). timestampMs 는 주입(시험 결정성).
 * @returns {{ url: string, body: string, params: Record<string,string> }} params 에는 sign 이 들어 있다 — 출력·기록 금지.
 */
export function buildRequest({ keyword, limit, creds, timestampMs, keepProductId = false }) {
  if (typeof keyword !== 'string' || keyword.trim() === '') throw new Error('aliexpress: 검색어 없음');
  if (!creds || typeof creds.appKey !== 'string' || typeof creds.trackingId !== 'string') throw new Error('aliexpress: 자격 정보 형식 오류');
  if (!Number.isSafeInteger(timestampMs) || timestampMs <= 0) throw new Error('aliexpress: timestamp 오류');
  const pageSize = Math.min(PAGE_SIZE_MAX, Math.max(1, Number.isSafeInteger(limit) ? limit : 10));
  const base = {
    app_key: creds.appKey,
    method: AE_METHOD,
    sign_method: 'sha256',
    timestamp: String(timestampMs),
    keywords: keyword.trim(),
    page_no: '1',
    page_size: String(pageSize),
    target_currency: 'KRW',
    target_language: 'KO',
    ship_to_country: 'KR',
    tracking_id: creds.trackingId,
    fields: (keepProductId ? [...AE_FIELDS, 'product_id'] : AE_FIELDS).join(','),
  };
  const params = { ...base, sign: signParams(base, creds.appSecret) };
  const body = new URLSearchParams(Object.entries(params)).toString();
  return { url: AE_GATEWAY, body, params };
}

/** KRW 가격 문자열 정규화: '12900' · '12900.0' · '12900.00' → '12900'. 그 밖은 그대로(shop-api 가 정수 아니면 null). */
function krwPrice(raw, currency) {
  if (currency !== 'KRW') return raw;
  if (typeof raw === 'number' && Number.isFinite(raw) && Number.isInteger(raw)) return String(raw);
  if (typeof raw === 'string' && /^\d{1,12}(?:\.0{1,2})?$/.test(raw.trim())) return raw.trim().replace(/\.0+$/, '');
  return raw;
}

/**
 * 응답 JSON → 아이템 배열(필드 5개만 남긴다). 오류 응답이면 코드만 담은 Error.
 * @returns {object[]}
 */
export function parseResponse(json, { keepProductId = false } = {}) {
  if (!json || typeof json !== 'object') throw new Error('aliexpress: 응답 형식 오류');
  if (json.error_response) throw new Error(`aliexpress: API 오류 ${safeCode(json.error_response.code)}`);
  if (json.code !== undefined && String(json.code) !== '0') throw new Error(`aliexpress: API 오류 ${safeCode(json.code)}`);
  const resp = json.aliexpress_affiliate_product_query_response?.resp_result;
  if (!resp || typeof resp !== 'object') throw new Error('aliexpress: 응답 형식 오류');
  if (Number(resp.resp_code) !== 200) throw new Error(`aliexpress: 결과 코드 ${safeCode(resp.resp_code)}`);
  const list = resp.result?.products?.product;
  if (!Array.isArray(list)) return [];
  const out = [];
  for (const p of list) {
    if (!p || typeof p !== 'object') continue;
    const currency = typeof p.target_sale_price_currency === 'string' ? p.target_sale_price_currency : null;
    out.push({
      ...(keepProductId ? { product_id: String(p.product_id ?? '') } : {}),
      volume: numOf(p.lastest_volume),
      rate: numOf(p.evaluate_rate),
      product_title: p.product_title,
      promotion_link: p.promotion_link,
      product_main_image_url: p.product_main_image_url,
      target_sale_price: krwPrice(p.target_sale_price, currency),
      target_sale_price_currency: currency,
    });
  }
  return out;
}

/** 주문 수·평점 값 → 유한 숫자 또는 null('95.5%'·'1,234'·1234 허용). 정렬에만 쓰고 피드·화면에는 싣지 않는다. */
function numOf(v) {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v !== 'string') return null;
  const t = v.replace(/[,%\s]/g, '');
  return /^\d{1,12}(?:\.\d{1,4})?$/.test(t) ? Number(t) : null;
}

/**
 * 받은 아이템을 주문 수(큰 순) → 평점(큰 순)으로 다시 줄 세우고 정렬용 값(volume·rate)은 뗀다. 값 없는 행은 뒤로(원래 순서 유지).
 * @returns {{ items: object[], sort: string }} 주문 수 값이 하나라도 있으면 sort = AE_SORT_VOLUME_LABEL, 아니면 AE_SORT_LABEL(순서 그대로).
 */
export function orderByVolume(items) {
  const hasVol = items.some((i) => typeof i.volume === 'number');
  const idx = items.map((it, n) => ({ it, n }));
  if (hasVol) {
    const k = (v) => (typeof v === 'number' ? v : -1);
    idx.sort((a, b) => k(b.it.volume) - k(a.it.volume) || k(b.it.rate) - k(a.it.rate) || a.n - b.n);
  }
  const out = idx.map(({ it }) => {
    const { volume: _v, rate: _r, ...rest } = it;
    return rest;
  });
  return { items: out, sort: hasVol ? AE_SORT_VOLUME_LABEL : AE_SORT_LABEL };
}

function safeCode(v) {
  const s = String(v ?? '');
  return /^[A-Za-z0-9_.-]{1,40}$/.test(s) ? s : '(형식 밖)';
}

/**
 * shop-api.mjs createShopApi 에 주입하는 transport. fetch·now 는 주입 가능(시험은 가짜 fetch — 실호출 0).
 *   keepProductId: 규격 읽기 대상 고르기 전용. 피드 생성은 쓰지 않는다 — normalizeItem 이 옮기지 않는다.
 * @param {{ fetch?: Function, now?: () => number, keepProductId?: boolean }} [o]
 * @returns {(req: { provider: string, keyword: string, limit: number, creds: object }) => Promise<{ method: string, sort: string, items: object[] }>}
 */
export function createAliexpressTransport(o = {}) {
  const now = typeof o.now === 'function' ? o.now : () => Date.now();
  const net = { fetch: typeof o.fetch === 'function' ? o.fetch : globalThis.fetch };
  if (typeof net.fetch !== 'function') throw new Error('aliexpress: fetch 없음');
  return async function aliexpressTransport(req) {
    if (req?.provider !== 'ALIEXPRESS') throw new Error('aliexpress: 공급자 불일치');
    const { body } = buildRequest({ keyword: req.keyword, limit: req.limit, creds: req.creds, timestampMs: now(), keepProductId: o.keepProductId === true });
    const res = await net.fetch(AE_GATEWAY, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded;charset=utf-8', accept: 'application/json' },
      body,
      redirect: 'error',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!res || !res.ok) throw new Error(`aliexpress: HTTP ${safeCode(res?.status)}`);
    const text = await res.text();
    if (text.length > BODY_MAX_BYTES) throw new Error('aliexpress: 응답 크기 초과');
    let json;
    try {
      json = JSON.parse(text);
    } catch {
      throw new Error('aliexpress: 응답 JSON 아님');
    }
    const ordered = orderByVolume(parseResponse(json, { keepProductId: o.keepProductId === true }));
    return { method: AE_METHOD, sort: ordered.sort, items: ordered.items };
  };
}
