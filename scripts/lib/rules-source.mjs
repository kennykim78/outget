// 소스·스키마·패키지·시드 규칙(R3 계획 §5 C1~C7). compliance-scan.mjs 가 add(finding) 로 수집.
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { basename, extname, join } from 'node:path';
import { CODE_EXT, TEXT_EXT, isDir, lexJs, lineIndex, relPosix, stripBom, stripSlashComments, walk } from './files.mjs';
import { PRODUCT_IMAGE_ASSET_RE, REVIEWER_IMAGE_RE } from './asset-patterns.mjs';
import { lintText } from './normalize.mjs';
import { tags } from './html.mjs';
import {
  PHOTO_AI_LICENSE,
  PHOTO_ASSET_PATH_RE,
  PHOTO_LICENSES,
  PHOTO_PROMPT_RE,
  PHOTO_USABLE_STATUSES,
  PRODUCT_IMAGE_LICENSES,
  SEED_FILES,
  aiPhotoRowMissing,
  ccBySaPlacementOk,
  ccLicenseOfUrl,
  dayNumber,
  isPhotoUsableRow,
  offerUrlAllowed,
  photoSourceUrlAllowed,
  tipReferenceUrlAllowed,
} from './seed-exposure.mjs';

// e2e: R6 — 데모 E2E 하네스도 스캔(@playwright/test 외 금지 라이브러리·외부 fetch·시크릿 등은 그대로 적용).
export const SCAN_DIRS = ['client/src', 'client/build', 'server/src', 'server/prisma', 'server/seed', 'scripts', 'e2e']; // client/build: vite 플러그인 소스(R7 성능 P1, perf-sec L1)

// 스캐너 자신(규칙 패턴을 담고 있음) — 코드 규칙(C1-FETCH/SDK, C2, C5)만 면제, C1-LIB·C7 은 적용.
export const SELF_FILES = new Set([
  'scripts/compliance-scan.mjs',
  'scripts/lib/normalize.mjs',
  'scripts/lib/files.mjs',
  'scripts/lib/seed-exposure.mjs',
  'scripts/lib/html.mjs',
  'scripts/lib/rules-source.mjs',
  'scripts/lib/rules-output.mjs',
  'scripts/lib/asset-patterns.mjs',
  'scripts/lib/rules-affiliate.mjs', // 260: C10-AFF 규칙 패턴(제휴 호스트·라우트 마디)을 담는다
]);

// 지도 SDK (파일, 호스트) 예외 — 이 파일들에서만 지도 호스트 리터럴 허용.
//   R5 C1-SDK 분리(오케스트레이터 결정):
//   SDK 호스트(oapi./openapi./*.map.naver.com·pstatic.net) → client/src/map/** · server/src/middleware/spa.ts(CSP) · 그 테스트만.
//   웹 딥링크 호스트(하위 도메인 없는 map.naver.com — 길찾기·검색 링크) → server/src/engine/links.ts · 그 테스트만
//   (클라는 @ws/engine 헬퍼를 import — 클라 코드에 호스트 리터럴 0).
const SDK_ALLOWED = (rel) =>
  rel.startsWith('client/src/map/') || rel === 'server/src/middleware/spa.ts' || rel === 'server/src/__tests__/spa.prerender.test.ts';
const WEB_MAP_ALLOWED = (rel) => rel === 'server/src/engine/links.ts' || rel === 'server/src/__tests__/engine.links.test.ts';
const MAP_HOST_RE = /(?:[a-z0-9*-]+\.)*(?:map\.naver\.com|pstatic\.net)\b/gi;
/** 매치가 하위 도메인 없는 웹 호스트 map.naver.com 인가 — 앞 글자가 호스트 문자면(위장 'xmap.naver.com' 등) SDK 쪽으로(fail-closed). */
const isBareWebMapHost = (line, m) => m[0].toLowerCase() === 'map.naver.com' && !/[a-z0-9*.-]/i.test(line.charAt(m.index - 1));
const SHOP_API_RE = /openapi\.naver\.com/i;
// 쇼핑 오픈API 호스트 예외(2026-10-27): DEV_SEARCH_CHECK_FILE 에서만, 그 줄의 모든 출현이 정확히 'https://openapi.naver.com/'(소문자,
//   하위/위장 도메인·포트·userinfo·http 불가). 그 밖의 파일은 전면 금지 유지.
const SHOP_API_ANY_RE = /[a-z0-9.@:/-]*openapi\.naver\.com[^\s'"`]?/gi;
function shopApiLineAllowed(rel, line) {
  if (rel !== DEV_SEARCH_CHECK_FILE && rel !== VET_LOCAL_SEARCH_FILE) return false;
  const ms = line.match(SHOP_API_ANY_RE) ?? [];
  return ms.length > 0 && ms.every((m) => m === 'https://openapi.naver.com/');
}

const BANNED_LIBS = ['puppeteer', 'puppeteer-core', 'playwright', 'playwright-core', 'cheerio', 'crawlee', 'node-cron', 'undici', 'axios', 'got'];
const BANNED_SCOPES = ['@playwright/', '@crawlee/', '@puppeteer/'];
const isBannedLib = (name) => BANNED_LIBS.includes(name) || BANNED_SCOPES.some((s) => name.startsWith(s)) || BANNED_LIBS.some((b) => name.startsWith(`${b}/`));
// R6 오케스트레이터 결정(레인 E 데모 E2E): 불변식 1 규칙은 유지하되 좁은 예외 하나 —
//   '@playwright/test'(정확 일치) 는 루트 package.json devDependencies 와, import 는 e2e/** · 루트 playwright.config.ts 에서만.
//   client/src·server/src·scripts·dependencies 등 그 밖은 FAIL. playwright·playwright-core·puppeteer 등 다른 패키지는 예외 없음.
const E2E_LIB = '@playwright/test';
const E2E_IMPORT_OK = (rel) => rel === 'playwright.config.ts' || rel.startsWith('e2e/');
const isBannedImport = (name, rel) => isBannedLib(name) && !(name === E2E_LIB && E2E_IMPORT_OK(rel));
const isBannedDep = (name, sec, rel) => isBannedLib(name) && !(name === E2E_LIB && sec === 'devDependencies' && rel === 'package.json');

const NET_CALL_RE = /\b(?:fetch|axios(?:\.\w+)?|got(?:\.\w+)?|request|undici\.\w+|https?\.(?:get|request)|sendBeacon)\s*\(|\bnew\s+(?:XMLHttpRequest|WebSocket|EventSource)\s*\(|\.open\s*\(/;
const ABS_URL_RE = /\b((?:https?|wss?):\/\/([^\s/'"`?#:]+))/gi;
const LOCAL_HOST = /^(localhost|127\.0\.0\.1|\[::1\]|0\.0\.0\.0)$/i;
// C1-FETCH 외부 호스트 허용목록(R6 B4 — Kenny 결정: 메일 공급자 Resend). 호스트 → 허용 파일(정확 경로).
//   https 만, 호스트 정확 일치(대소문자 구분 — 대문자 표기·하위/상위 도메인은 불허, fail-closed), 포트·userinfo 붙으면 불허.
//   그 파일 밖에서 같은 호스트로 호출하거나, 그 파일에서 다른 외부 호스트로 호출하면 여전히 FAIL. 상품·외부 사이트 본문·이미지 수집과 무관(불변식 1).
//   2026-10-27(Kenny: 검색 키워드 실효성 검증 = 네이버 검색 API + 쿠팡 파트너스 API): 개발 전용 도구 한 파일만(CI·빌드·서버 비포함).
//   결과는 _workspace 에 상품명·카테고리만(가격·판매처·이미지·링크 저장 0) — 상품 수집이 아니라 공식 API 로 검색어 품질만 본다.
export const DEV_SEARCH_CHECK_FILE = 'scripts/dev/check-search-keywords.mjs';
//   2026-10-31(작업 247, 계획 243 K-1 — Kenny 승인 ORDERS §22-3): gitleaks 고정 버전 바이너리 설치 도구 한 파일만(개발 전용,
//   CI·빌드·서버 비포함). 받는 것은 GitHub Releases 의 공식 아카이브 1개, 저장소 핀 sha256 검증 후에만 디스크에 쓴다.
export const GITLEAKS_INSTALL_FILE = 'scripts/dev/install-gitleaks.mjs';
//   2026-12-10(S2, 01 architect plan — 불변식 1: 운영자 dev 스크립트에서만 외부 호출): AliExpress Affiliate 공식 API transport 한 파일만
//   (scripts/dev/gen-product-feed.mjs --live 가 import, 출력은 _workspace 시험 디렉터리 — server/product-feed 쓰기 0. CI·빌드·서버·클라 비포함).
//   키 발급(K1)·약관 확인(K4)은 Kenny — 키·terms.checkedAt 없으면 호출 0.
export const ALIEXPRESS_TRANSPORT_FILE = 'scripts/lib/shop-transport-aliexpress.mjs';
// Kenny 12/16 선택창 허락: 규격 글 제한 읽기(15초 간격·하루 100·30일 캐시)는 이 파일만.
export const ALIEXPRESS_SPEC_READ_FILE = 'scripts/lib/ali-spec-read.mjs';
//   2026-12-11(K6, Kenny 승인): 병원·샵 지역검색 프록시 transport 한 파일만(서버 런타임, 키 환경변수 NAVER_SEARCH_CLIENT_ID·_SECRET 없으면 호출 0).
//   공식 오픈API 로 이름·주소·전화만 받고 입력 지역 텍스트는 저장·기록 0(불변식 8) — 본문·이미지 수집 아님(불변식 1).
export const VET_LOCAL_SEARCH_FILE = 'server/src/vet/local-search.ts';
const FETCH_HOST_ALLOW = Object.freeze({
  'api.resend.com': Object.freeze(['server/src/save/mail.ts']),
  'openapi.naver.com': Object.freeze([DEV_SEARCH_CHECK_FILE, VET_LOCAL_SEARCH_FILE]),
  'api-gateway.coupang.com': Object.freeze([DEV_SEARCH_CHECK_FILE]),
  'github.com': Object.freeze([GITLEAKS_INSTALL_FILE]),
  'api-sg.aliexpress.com': Object.freeze([ALIEXPRESS_TRANSPORT_FILE]),
  'www.aliexpress.com': Object.freeze([ALIEXPRESS_SPEC_READ_FILE]),
});
/** ABS_URL_RE 매치 m(문자열 txt 안)이 허용목록 호출인가. */
function fetchHostAllowed(rel, txt, m) {
  const files = Object.prototype.hasOwnProperty.call(FETCH_HOST_ALLOW, m[2]) ? FETCH_HOST_ALLOW[m[2]] : null;
  if (!files || !files.includes(rel)) return false;
  if (!m[1].startsWith('https://')) return false;
  const next = txt.charAt(m.index + m[0].length);
  return next === '' || next === '/' || next === '?' || next === '#' || /[\s'"`]/.test(next);
}

const TRADE_ROUTE_RE = /\/(adopt|adoption|applications?|match(?:es|ing)?|payments?|escrow|settle|refunds?|payouts?|checkout|orders?|cart|listings?)\b/i;
const TRADE_PARTS = new Set(['escrow', 'escrows', 'payout', 'payouts', 'settlement', 'settlements', 'refund', 'refunds', 'checkout']);
const TRADE_KO = /정산|분양|입양신청/;
const TRADE_MODELS = /^(Adoption|Application|Match|Payment|Escrow|Settlement|Refund|Payout|Order|Cart|Listing)$|^(Adoption|Payment|Escrow|Settlement|Refund|Payout)[A-Z]\w*$/;
const PRICE_FIELD = /price|merchant|affiliate|platformprice|ourprice/i;

const CONTENT_MODELS = 'animalType|taxon|taxonLegalRevision|careProfile|supplyItem|supplyRequirement|compatibilityRule|setupBundle|setupBundleItem|curatedProduct|vetClinic|testimonial';
const CONTENT_QUERY_RE = new RegExp(`\\.\\s*(?:${CONTENT_MODELS})\\s*\\.\\s*(?:find\\w*|count|aggregate|groupBy)\\s*\\(`);
const EXPOSURE_IMPORT_RE = /(?:\bfrom\s*|\bimport\s*\(\s*)['"][^'"]*engine(?:\/(?:index|exposure))?(?:\.[jt]s)?['"]/;

const COORD_RE = /\b(?:lat|lng|latitude|longitude|coords|coordinates)\b/;
const GEO_ACT_RE = /\b(?:INSERT|save|create|createMany|upsert)\b|\b(?:localStorage|sessionStorage|indexedDB)\b|\.setItem\s*\(|\bfetch\s*\(|\baxios\b|\bsendBeacon\b|\.emit\s*\(|\bXMLHttpRequest\b|\.post\s*\(|\bWebSocket\b/;
const GEO_PROXIMITY = 6;
const GEO_KEY = /^(lat|lng|lon|long|latitude|longitude|coords|coordinates)$/i;
const GEO_FIELD = /^(lat|lng|lon|latitude|longitude|coords|coordinates)$|(?:Lat|Lng|Latitude|Longitude)$/;

// ── B3-4(R5): 클라 위치·저장·쿠키·인라인 실행, 서버 쿠키 발급 ─────────────
// C5-GEO 위치 API — client/src 전체(테스트 포함·지도 폴더 예외 없음, D14). 주석은 제외, 문자열은 포함('geolocation' 키 접근 우회 차단).
const GEOLOC_RE = /\bgeolocation\b|\b(?:getCurrentPosition|watchPosition)\b/;
// C9-STORAGE — 웹 저장소는 client/src/lib/storage.ts 한 곳(C-R5-1 금지 키·ws. 접두사 강제 지점). 테스트는 jsdom 저장소를 직접
//   비우고 저장 형식을 되읽어 계약을 단언해야 하므로 예외(실행 코드 아님).
const STORAGE_RE = /\b(?:localStorage|sessionStorage)\b/;
const STORAGE_ALLOWED = (rel) => rel === 'client/src/lib/storage.ts';
// C9-STORAGE 쿠키 — client/src 전체(테스트 포함) document.cookie·cookieStore 0. 세션은 서버 HttpOnly 쿠키만(D2).
const CLIENT_COOKIE_RE = /\bdocument\s*(?:\.\s*cookie\b|\[\s*['"`]cookie['"`]\s*\])|\bcookieStore\b/;
// C8-SRC-SAFE — 소스의 인라인 실행: 문자열 속 javascript:/vbscript: URL·on*= 핸들러 마크업, setAttribute('on…'), el.onx = '문자열',
//   JSX 핸들러에 문자열 값(onClick="…"). 테스트는 적대 입력을 일부러 넣으므로 예외.
const JS_URL_RE = /\b(?:javascript|vbscript)\s*:/i;
const INLINE_HANDLER_MARKUP_RE = /<[a-z][^>]*\son[a-z]+\s*=/i;
const SET_ON_ATTR_RE = /\bsetAttribute(?:NS)?\s*\(\s*(?:[^,]+,\s*)?['"`]on[a-z]+['"`]/i;
const ON_PROP_STRING_RE =
  /\.\s*on(?:click|dblclick|load|error|abort|mouse\w+|key\w+|focus\w*|blur|change|input|submit|reset|pointer\w+|touch\w+|message|toggle|animation\w+|transition\w+|scroll|wheel|drag\w*|drop|copy|paste|cut|contextmenu|beforeunload|unload|resize|hashchange|popstate|select|invalid)\s*=\s*['"`]/i;
const JSX_ON_STRING_RE = /\son[A-Z][A-Za-z]*\s*=\s*['"]/;
// C9-COOKIE — 서버 쿠키 발급(Set-Cookie·res.cookie·clearCookie)과 쿠키 속성 직렬화(HttpOnly·Max-Age=·SameSite=)는 허용 파일만.
//   발급: save/magic.routes.ts(ws_sid, 사용자 저장 세션) · auth/auth.routes.ts(ws_op_rt, 운영자 refresh — D3).
//   직렬화: save/cookie.ts(ws_sid 단일 정의) · auth/auth.routes.ts(ws_op_rt 정의가 라우트 파일 안에 있음).
const COOKIE_EMIT_RE = /set-cookie|\.\s*(?:cookie|clearCookie)\s*\(/i;
const COOKIE_SER_RE = /\bHttpOnly\b|\bMax-Age\s*=|\bSameSite\s*=/i;
const COOKIE_EMIT_ALLOWED = new Set(['server/src/save/magic.routes.ts', 'server/src/auth/auth.routes.ts']);
const COOKIE_SER_ALLOWED = new Set(['server/src/save/cookie.ts', 'server/src/auth/auth.routes.ts']);
// C9-COOKIE 플래그(QA-M D3, 심층 방어): 허용 직렬화 파일의 쿠키 템플릿(Max-Age= 가 있는 줄)마다 HttpOnly · SameSite=Lax|Strict ·
//   Secure(무조건 '; Secure' 또는 운영 조건부 `${secure ? '; Secure' : ''}` — 현재 구조) 필수, SameSite=None 금지.
//   발급 줄(Set-Cookie)에 secure 인자로 리터럴 false 를 넘기는 것도 금지(조건부 Secure 무력화).
const COOKIE_TEMPLATE_RE = /\bMax-Age\s*=/i;
const COOKIE_HTTPONLY_RE = /;\s*HttpOnly\b/;
const COOKIE_SAMESITE_RE = /;\s*SameSite=(?:Lax|Strict)\b/;
const COOKIE_SECURE_RE = /;\s*Secure\b/;
const COOKIE_SECURE_COND_RE = /\?\s*['"`];\s*Secure['"`]\s*:\s*['"`]{2}/;
// CSP(QA-M D3, D21): spa.ts 의 기본 정책 SPA_CSP(와 그것이 펼치는 상수)에 네이버·pstatic 호스트 0, 지도 호스트 리터럴은 VET_CSP 정의 안에만,
//   VET_CSP 사용은 /vet·/vet/ 분기 줄에서만(전 경로 적용 금지).
const SPA_FILE = 'server/src/middleware/spa.ts';
const CSP_EXT_HOST_RE = /naver|pstatic/i;

// 212 — 대문자 env KEY=값 규칙(SECRET_RES). 이름(1)·값(2)을 잡아 envUpperExcluded 로 이름 끝 제외를 건다. 수량자 상한(64) 유지.
const ENV_UPPER_RE = /^\s*(?:-\s+)?(?:export\s+)?((?=[A-Z])[A-Z0-9_]{0,64}(?:SECRET|TOKEN|PASSWORD|PASSWD|API_KEY|PRIVATE_KEY|_HASH)[A-Z0-9_]{0,64})\s*=\s*['"]?(?![$<{])([^\s'"<>{}()]{16,})/;
//   213 F1: URL 질의·프래그먼트 속 비밀 이름 kv(?access_token=…)는 secretKvHits 로 다시 보고 있으면 제외하지 않는다.
//   213 F4: 사용자 정보(@) URL 은 valueFacts().userinfo 가(220 전 isPlainUrlValue), hex 값은 경로·URL 형태 조건이 이미 걸러 별도 조건 없음 — 무작위 마디만 URL 값에 대해 따로 본다.
//   220(Codex night-qa2 C7-3·4): 판정은 kv·JSON 과 같은 secretValueExcluded(엄격 모드) — 이름 끝 종류별 값 형태(_FILE·_PATH·_DIR → 경로, _URL·_URI·_ENDPOINT·_HOST → URL).
function envUpperExcluded(name, v) {
  return secretValueExcluded(name, valueFacts(v), true, () => secretKvHits(v).length > 0 || urlQueryKvHits(v).length > 0);
}
function envUpperHit(l) {
  const m = ENV_UPPER_RE.exec(l);
  return m !== null && !envUpperExcluded(m[1], m[2]);
}
const SECRET_RES = [
  /X-Naver-Client-(Id|Secret)\s*['"]?\s*[:=]\s*['"][^'"]+['"]/i,
  // QA152 INFO-3 ②: JSON·따옴표 키("api_key": "…")도 — 키를 닫는 따옴표 허용.
  /api[_-]?key['"]?\s*[:=]\s*['"][A-Za-z0-9]{16,}/i,
  /JWT[_A-Z]{0,64}SECRET\s*[:=]\s*['"][A-Za-z0-9_-]{16,}['"]/,
  /-----BEGIN (?:[A-Z ]+ )?PRIVATE KEY-----/,
  // security 139 MED-1 — 배포 실값 형태.
  //   env·셸·compose 줄의 따옴표 없는(또는 있는) 값: 줄 시작 KEY=값(선택 export·YAML 목록 '- '). 이름에 SECRET·TOKEN·PASSWORD·PASSWD·
  //   API_KEY·PRIVATE_KEY·_HASH 가 있고(이름이 그 낱말로 시작해도 — PASSWORD=·TOKEN=·SECRET_KEY_BASE=, QA148 LOW-1) 값이 16자 이상 리터럴.
  //   값은 변수·치환 $·자리 <>·{} 로 시작하지 않아야 하고, 중간의 $ 는 값의 일부로 본다(무작위 비밀번호). __SET_ME__ 는 10자라 걸리지 않는다.
  //   YAML 맵(KEY: 값)·Dockerfile ENV/ARG 형태는 아래 NONCODE_SECRET_RES(코드 파일의 객체 리터럴 KEY: process.env.X 오탐 방지).
  //   QA198 INFO-1: 이름 앞뒤 글자 수는 64자까지(긴 한 줄 '_TOKEN'×N 에서 되짚기가 줄 길이의 제곱으로 느는 것을 막는다 — 줄 길이에 비례).
  //   212: 이름 끝이 주소·경로·식별자 류(NON_SECRET_NAME_TAIL_RE: _FILE·_PATH·_URL…)이고 값이 경로·자격 증명 없는 URL 이면 제외(POSTGRES_PASSWORD_FILE=/run/secrets/…,
  //   TOKEN_URL=https://…). 무작위 마디가 있거나 user:pass@ URL·질의 속 비밀 kv 면 제외하지 않는다(경로·URL 이 아닌 값은 애초에 제외 대상 아님). 판정은 envUpperHit.
  { source: ENV_UPPER_RE.source, test: envUpperHit },
  // GitHub 토큰(classic ghp_ · OAuth gho_ · 사용자-서버 ghu_ · 서버-서버 ghs_ · 갱신 ghr_ · fine-grained github_pat_).
  /\bgh[pousr]_[A-Za-z0-9]{36,}\b/,
  /\bgithub_pat_[A-Za-z0-9]{22,}_[A-Za-z0-9]{40,}\b/,
  // Resend API 키(re_<8>_<24> 형태, 대문자·숫자를 섞음 — 스네이크 식별자 re_foo_bar 와 구분).
  /\bre_(?=[A-Za-z0-9_]*[0-9])(?=[A-Za-z0-9_]*[A-Z])[A-Za-z0-9]{6,}_[A-Za-z0-9]{16,}\b/,
];
// 코드가 아닌 파일(deploy/·워크플로·env·yml·셸·Caddyfile·Dockerfile)에만: bcrypt 해시(basic_auth WS_BASIC_HASH 등).
//   코드에는 의도한 더미 해시가 있다(server/src/auth/user.repo.ts DUMMY_PASSWORD_HASH — 타이밍 균등화, 원문 폐기).
//   이름: SECRET·TOKEN·… 을 품은 이름, 또는 _KEY 로 끝나는 이름(SIGNING_KEY·ENCRYPTION_KEY 등 — security 150 LOW-2, 코드 아닌 파일만).
//   _KEY 뒤 인코딩 접미사(SIGNING_KEY_B64·ENCRYPTION_KEY_HEX 등 — QA152 INFO-3 ④)도 같은 이름으로 본다.
//   접미사는 값 자체를 담는 인코딩 이름만(_KEY_PATH·_KEY_FILE·_KEY_ID·_KEY_PREFIX 는 경로·식별자라 제외 — 16자 넘는 경로 오탐).
const KEY_SUFFIX = String.raw`_KEY\d*(?:_(?:B64|BASE64|B64URL|BASE64URL|HEX|PEM|DER|RAW|JWK|BYTES|VALUE|DATA))?`;
//   QA198 INFO-1: 이름 앞뒤 글자 수 상한 64(위 SECRET_RES 와 같은 이유).
const SECRET_NAME = String.raw`(?=[A-Z])[A-Z0-9_]{0,64}(?:(?:SECRET|TOKEN|PASSWORD|PASSWD|API_KEY|PRIVATE_KEY|_HASH)[A-Z0-9_]{0,64}|${KEY_SUFFIX})`;
const SECRET_VALUE = String.raw`['"]?(?![$<{])[^\s'"<>{}()#]{16,}`;
// 212 — 이름(1)·값(2)을 잡는 변형: 이름 끝 제외(envUpperExcluded)를 NONCODE 의 KEY=값·YAML·Dockerfile 형태에도 같은 원칙으로 건다.
const SECRET_NAME_CAP = String.raw`(${SECRET_NAME})`;
const SECRET_VALUE_CAP = String.raw`['"]?(?![$<{])([^\s'"<>{}()#]{16,})`;
function nameValueRule(re) {
  return { source: re.source, test: (l) => { const m = re.exec(l); return m !== null && !envUpperExcluded(m[1], m[2]); } };
}
const NONCODE_SECRET_RES = [
  /\$2[aby]\$\d{2}\$[./A-Za-z0-9]{53}/,
  // env·셸 KEY=값 의 _KEY 변형(SECRET_RES 의 = 형태는 _KEY 끝 이름을 보지 않는다 — 코드의 상수 오탐 방지) — 150 LOW-2.
  nameValueRule(new RegExp(String.raw`^\s*(?:-\s+)?(?:export\s+)?${SECRET_NAME_CAP}\s*=\s*${SECRET_VALUE_CAP}`)),
  // URL 안 자격 증명(scheme://사용자:비밀@호스트) — 150 LOW-2. 자리(<>)·변수($·{})는 제외.
  //   QA152 INFO-3 ⑤: 스킴 대소문자 무관(HTTPS://), 비밀번호 중간의 $ 는 값의 일부(첫 글자 $·{·< 는 변수·자리라 제외).
  //   QA198 INFO-1: 스킴은 32자까지(긴 'x-token'×N 한 줄에서 낱말 경계마다 줄 끝까지 스킴을 찾는 제곱 시간 방지 — 실제 스킴은 짧다).
  /\b[A-Za-z][A-Za-z0-9+.-]{0,31}:\/\/[^\s/:@'"<>{}$]+:(?![$<{])[^\s/@'"<>{}]{3,}@[A-Za-z0-9.-]+/,
  // YAML 맵(compose environment: 아래 KEY: 값, 따옴표 있든 없든) — QA148 LOW-1.
  nameValueRule(new RegExp(String.raw`^\s*(?:-\s+)?${SECRET_NAME_CAP}\s*:\s+${SECRET_VALUE_CAP}`)),
  // Dockerfile ENV KEY=값 · ENV KEY 값 · ARG KEY=값 — QA148 LOW-1.
  nameValueRule(new RegExp(String.raw`^\s*(?:ENV|ARG)\s+${SECRET_NAME_CAP}(?:\s*=\s*|\s+)${SECRET_VALUE_CAP}`)),
];
// QA152 INFO-3 ②③ — 코드 아닌 파일(docs·JSON·YAML·셸·md 등)의 소문자·camel·JSON 키 이름(`"api_key": "…"`·`secret_token=`·`accessToken:`).
//   줄 시작이 아니어도(md 인라인 `KEY=값`·JSON 객체 안) 본다. 이름은 낱말 경계(구분자 _ . - 또는 camel 앞부분)로 낱말을 품어야 한다(tokens·passwordless·tokenCount 제외).
//   값은 글자와 숫자를 둘 다 품은 리터럴만(산문 오탐 방지 — 무작위 키·토큰·비밀번호는 거의 숫자를 품는다), 자리표시(PLACEHOLDER_VALUE_RE)는 제외.
//   길이 16자 이상 → FAIL, 8~15자 → WARN(짧은 실값과 짧은 예시를 형태로 가를 수 없다 — 사람이 본다). 8자 미만은 보지 않는다.
//   201(Codex 200 요청 3): 낱말은 대소문자 무관(aPi_KeY·ToKeN) — 낱말 철자 자체는 예전 목록 그대로(privatekey 는 되고 private-key 는 안 되는 것도 같다).
const anyCase = (w) => w.replace(/[a-z]/g, (c) => `[${c}${c.toUpperCase()}]`);
const SECRET_WORD = ['secret', 'token', 'password', 'passwd', 'apikey', 'credential', 'credentials', 'api_key', 'api-key', 'private_key', 'privatekey', 'signing_key', 'signingkey', 'encryption_key', 'encryptionkey']
  .sort((a, b) => b.length - a.length)
  .map(anyCase)
  .join('|');
//   (구분자로 끝나는 앞부분 | camel 앞부분) 낱말 (구분자로 시작하는 뒷부분) — 이름 전체가 이름 글자로 둘러싸이지 않아야 한다.
//   camel 뒷부분(tokenCount·passwordMinLength)은 설정·통계 이름이 많아 보지 않는다.
//   QA198 INFO-1: 앞부분·뒷부분은 64자까지 — 무제한이면 'secret_'×20000 같은 긴 한 줄에서 앞부분×뒷부분 되짚기가 줄 길이의 제곱(140KB 에 수 초)이 된다.
//   상한이 있으면 시작 위치마다 되짚기가 64² 이하이고, 시작 위치(이름 글자가 앞에 없는 곳)마다 런 길이로 묶여 줄 길이에 비례한다.
//   줄 길이 상한으로 건너뛰지 않는 이유: 한 줄 JSON·압축 설정 속 시크릿을 놓치게 된다. 대신 130자 넘는 이름은 보지 않는다(실제 이름은 짧다).
const SECRET_NAME_CORE = String.raw`(?:[A-Za-z0-9_.-]{0,64}[_.-]|[A-Za-z0-9]{0,64}[a-z0-9](?=[A-Z]))?(?:${SECRET_WORD})(?:[_.-][A-Za-z0-9_.-]{0,64})?`;
const SECRET_NAME_ANY = String.raw`(?<![A-Za-z0-9_.-])${SECRET_NAME_CORE}(?![A-Za-z0-9_.-])`;
// 값 글자(이 글자들에서 값이 끝난다). 값 첫 글자가 $·<·{·% 면 변수·자리라 보지 않는다.
const KV_VALUE_STOP = String.raw`\s'"\`<>{}()\[\]#,;|`;
// 이름 + 구분자까지만 매치하고 값 시작에서 멈춘다(값은 아래 kvRun 이 한 번만 훑는다 — 201 MED-3).
const SECRET_KV_NAME_RE = new RegExp(String.raw`["']?(${SECRET_NAME_ANY})["']?\s*[:=]\s*["'\`]?(?![$<{%])(?=[^${KV_VALUE_STOP}])`, 'g');
const KV_VALUE_END_RE = new RegExp(`[${KV_VALUE_STOP}]`, 'g');
// 대조용 원형(값을 통째로 캡처) — secretKvHitsSimple 만 쓴다.
const SECRET_KV_RE = new RegExp(String.raw`["']?(${SECRET_NAME_ANY})["']?\s*[:=]\s*["'\`]?(?![$<{%])([^${KV_VALUE_STOP}]+)`, 'g');
// QA198 LOW-2 — 이름 뒷부분이 주소·경로·식별자·메타데이터를 뜻하면 값은 시크릿이 아니다(token_url·password_file·secret_path·signing_key_id·secret_name·token_hash).
//   SECRET_RES·NONCODE 의 KEY_SUFFIX 가 _KEY_PATH·_KEY_FILE·_KEY_ID·_KEY_PREFIX 를 뺀 것과 같은 원칙. 이름 끝(구분자 뒤)만 본다(id_token·secret_id_token 은 그대로 본다).
//   201(Codex 200 MED-1): 비밀값의 성질·정책을 적는 설정 이름 끝 — JWT 클레임 대응(audience·aud·issuer·iss·scope·algorithm·alg), 해시·정책 매개변수
//   (rounds·cost·policy·min·max), 수명(expiry·expires·lifetime). 값이 식별자(withsmall-api-v1)·알고리즘 이름(pbkdf2-hmac-sha256)·숫자·기간이다.
//   넣지 않은 것: _key·_value·_data·_b64(값 자체를 담는 이름), _version·_format(근거 사례 없음 — 좁게).
//   201(Codex 200 요청 3): 이름 끝 제외는 값이 무작위형(16자 이상이고 대·소문자·숫자를 다 가진 마디)이면 적용하지 않는다(token_id=<무작위>).
//   220(Codex night-qa2 C7-3): 이름 끝을 세 종류로 나눈다 — 경로 끝(PATH_TAIL_RE)·주소 끝(URL_TAIL_RE)은 값이 그 형태일 때만 제외(secretValueExcluded),
//   나머지 메타데이터 끝은 예전 그대로(무작위형·긴 hex 예외 tailOverride 유지). _host 는 주소 끝으로 새로 넣었다(값이 URL 일 때만 제외 — 순수 호스트 이름은 제외 안 함).
const NON_SECRET_NAME_TAIL_RE = /[_.-](?:url|uri|endpoint|host|path|file|dir|id|name|type|ttl|hash|length|len|count|header|prefix|audience|aud|issuer|iss|scope|scopes|algorithm|alg|rounds|cost|policy|min|max|expiry|expires|lifetime)$/i;
const PATH_TAIL_RE = /[_.-](?:path|file|dir)$/i;
const URL_TAIL_RE = /[_.-](?:url|uri|endpoint|host)$/i;
// 값이 경로(/·./·../·~/ 로 시작, 경로 글자만)면 제외 — 단, 무작위 마디가 있으면(base64 는 / 로 시작할 수 있다) 제외하지 않는다.
//   220(C7-5): 접두 뒤가 마디 하나뿐이고 그 마디가 긴 hex(isHexValue)면 경로가 아니라 토큰이다(`/ab12cd34…` — Bearer·kv 공통). 무작위형 한 마디는 위 무작위 마디 조건이 이미 뺀다.
const PATH_VALUE_RE = /^(?:\/|\.{1,2}\/|~\/)[A-Za-z0-9._-]+(?:\/[A-Za-z0-9._-]*)*$/;
const PATH_PREFIX_RE = /^(?:\/|\.{1,2}\/|~\/)/;
// 무작위 마디: / 로 나눈 마디 하나가 16자 이상이고 대문자·소문자·숫자를 모두 품는다.
const RANDOM_SEG_RE = /^(?=[^/]*[a-z])(?=[^/]*[A-Z])(?=[^/]*\d)[^/]{16,}$/;
const hasRandomSeg = (v) => v.split('/').some((seg) => RANDOM_SEG_RE.test(seg));
const isPathValue = (v) => PATH_VALUE_RE.test(v) && !hasRandomSeg(v) && !isHexValue(v.replace(PATH_PREFIX_RE, ''));
// 230(Codex night-qa3 C7-4) — 접두 없는 상대 경로(config/secret-v2.txt). 경로 이름 끝(PATH_TAIL_RE: _file·_path·_dir)에서만 쓴다(secretValueExcluded).
//   형태: 경로 글자 마디 2개 이상(슬래시 포함, 빈 마디·접두 없음) + (마지막 마디에 파일 확장자 또는 마디 3개 이상).
//   토큰 위장 차단: 무작위 마디(대·소·숫 16자) 없음 + 구분자(/ . _ -)로 나눈 조각 중 12자 이상이면서 글자·숫자를 모두 품은 것 없음(hex·소문자+숫자 토큰 포함).
// 239(Codex night-qa4 #3·4·5) — 다마디 토큰: 구분자(- . / _)로 이은 영숫자(+=~ 포함) 덩어리. 구분자를 뺀 글자 합 16자 이상 + 글자·숫자를 모두 품고,
//   (마디 안 글자↔숫자 전환 4회 이상 또는 글자 8개 이상·숫자 8개 이상)이면 토큰 형태다.
//   잡는 것: 짧은 마디로 쪼갠 비밀(gh12ij34-kl56mn78-op90qr12 · /gh12ij34/kl56mn78/op90qr12 — 전환 9회), 글자 마디+숫자 마디(abcdefgh-ijklmnop-12345678).
//   보지 않는 것: 사전 단어 경로·식별자(/api/v1/users/profile2 · /oauth2/v2/token/refresh · golden-hamster-wheel-30cm · config/secret-v2.txt ·
//   catalog.v1.abcd1234.json — 전환 2회 이하·숫자 8개 미만). 마디 글자([A-Za-z0-9+=~])와 구분자가 서로소라 정규식은 선형이다.
//   표시용(safeLabel·redactMessage)·판정용(Bearer·상대 경로) 공용 한 정의 — 판정용만 정규 uuid(8-4-4-4-12 hex)를 낱말로 본다(uuid 파일 이름 예외 유지).
const TOKEN_RUN_RE = /[A-Za-z0-9+=~]+(?:[-./_][A-Za-z0-9+=~]+)*/g;
const UUID_RE = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;
/**
 * 글자열 안에 다마디 토큰 형태 덩어리가 있는가(위 정의).
 * @param {string} s
 * @param {boolean} [uuidOk] true 면 정규 uuid 를 낱말로 바꿔 본다(판정용)
 */
export function hasTokenRun(s, uuidOk = false) {
  const t = uuidOk ? s.replace(UUID_RE, 'uuid') : s;
  TOKEN_RUN_RE.lastIndex = 0;
  let m;
  while ((m = TOKEN_RUN_RE.exec(t)) !== null) {
    const run = m[0];
    let len = 0;
    let digits = 0;
    let letters = 0;
    let turns = 0;
    let prev = 0; // 0 그 밖(구분자·+=~) · 1 글자 · 2 숫자
    for (let i = 0; i < run.length; i++) {
      const c = run.charCodeAt(i);
      const kind = c >= 48 && c <= 57 ? 2 : (c >= 65 && c <= 90) || (c >= 97 && c <= 122) ? 1 : 0;
      if (c !== 45 && c !== 46 && c !== 47 && c !== 95) len++;
      if (kind === 2) digits++;
      else if (kind === 1) letters++;
      if (kind !== 0 && prev !== 0 && kind !== prev) turns++;
      prev = kind;
    }
    if (len >= 16 && letters > 0 && digits > 0 && (turns >= 4 || (digits >= 8 && letters >= 8))) return true;
  }
  return false;
}
const REL_PATH_RE = /^[A-Za-z0-9_-][A-Za-z0-9._-]*(?:\/[A-Za-z0-9._-]+)+$/;
const REL_PATH_EXT_RE = /\.[A-Za-z][A-Za-z0-9]{0,7}$/;
const isRelPathValue = (v) =>
  REL_PATH_RE.test(v) &&
  (REL_PATH_EXT_RE.test(v) || v.split('/').length >= 3) &&
  !hasRandomSeg(v) &&
  !v.split(/[/._-]/).some((p) => p.length >= 12 && /[A-Za-z]/.test(p) && /\d/.test(p)) &&
  !hasTokenRun(v, true); // 239(Codex night-qa4 #5): 짧은 마디 조합(gh12ij34/kl56mn78/op90qr12)도 토큰 — 상대 경로 예외 없음
// 값이 자격 증명 없는 URL(scheme://host… 의 권한 부분에 @ 가 없음)이면 제외. 사용자 이름만 있는 https://TOKEN@host 도 토큰일 수 있어 @ 가 있으면 제외하지 않는다.
//   URL 질의 속 ?access_token=… 은 값 안을 이어서 찾아 따로 본다.
const URL_AUTHORITY_RE = /^[A-Za-z][A-Za-z0-9+.-]{0,31}:\/\/([^/?#]*)/;
//   권한 부분에 @ 가 있는 URL(사용자 이름·비밀번호 자리의 토큰)은 이름 뒷부분이 _url 이어도 제외하지 않는다(token_url=https://<토큰>@host) — valueFacts().userinfo.
// 자리표시(docs·예시의 설명 값) — 값 전체가 이 형태면 시크릿이 아니다.
//   __SET_ME__ · <토큰> · *** · xxxx · ... · … · changeme · your-token-here · example/sample/dummy/fake/placeholder/redacted 를 품은 값.
const PLACEHOLDER_VALUE_RE = /^(?:_{2}[A-Za-z0-9_]+_{2}|[*xX#.…_-]{3,}|.*(?:change[_-]?me|replace[_-]?me|set[_-]?me|your[_-]|example|sample|dummy|fake|placeholder|redacted).*)$/i;
const looksSecret = (v) => /[A-Za-z]/.test(v) && /[0-9]/.test(v) && !PLACEHOLDER_VALUE_RE.test(v);
// 206(QA203 INFO-3) — 긴 hex 값: 값 전체가 한 대소문자의 hex(0-9a-f 또는 0-9A-F) 16자 이상이고 숫자·글자를 모두 품는다.
//   무작위형(대·소·숫 모두)이 못 잡는 hex 실값(client_secret_min=abcdef0123…)은 이름 끝 제외를 적용하지 않는다.
//   단, 값이 hex 인 것이 자연스러운 이름 끝(_hash·_id — 해시·키 식별자 kid·지문)은 hex 여도 제외를 유지한다(남은 사각지대로 기록).
//   uuid(하이픈)·색 코드(#·6~8자)·sha512-<base64>(접두·base64 글자)는 hex 전체가 아니라 해당하지 않는다.
const HEX_VALUE_RE = /^(?:(?=[0-9a-f]*\d)(?=[0-9a-f]*[a-f])[0-9a-f]{16,}|(?=[0-9A-F]*\d)(?=[0-9A-F]*[A-F])[0-9A-F]{16,})$/;
const HEX_NATURAL_TAIL_RE = /[_.-](?:hash|id)$/i;
const isHexValue = (v) => HEX_VALUE_RE.test(v);
/** 이름 끝 제외(메타데이터 이름)를 값 형태가 뒤집는가 — 무작위 마디 또는(hex 가 자연스럽지 않은 이름의) 긴 hex. secretValueExcluded 가 쓴다. */
const tailOverride = (name, rand, hex) => rand || (hex && !HEX_NATURAL_TAIL_RE.test(name));
/** 값 하나의 형태 사실 — kvRun 표(kvRunExcluded)와 같은 정의. url: scheme:// 로 시작 · userinfo: 권한 부분에 @ · rand: 무작위 마디 · hex: 전체 긴 hex · path: isPathValue · rel: isRelPathValue(230). */
function valueFacts(v) {
  const a = URL_AUTHORITY_RE.exec(v);
  return { url: a !== null, userinfo: a !== null && a[1].includes('@'), rand: hasRandomSeg(v), hex: isHexValue(v), path: isPathValue(v), rel: isRelPathValue(v) };
}
/**
 * 220 — 이름=값 제외 판정 한 곳(원문 kv·단순형·JSON 디코딩·대문자 env 네 경로 공용).
 *   공통: 무작위 마디(rand)가 있거나 URL 권한에 @(userinfo)가 있으면 어떤 이름이든 제외하지 않는다(C7-4 — URL 이라는 이유만으로 제외 안 함).
 *   strict=false(kv·JSON): 값이 경로·평문 URL 이면 이름 무관 제외(질의 속 비밀 kv 는 호출부가 값 안을 이어서 따로 본다),
 *     아니면 메타데이터 끝(경로·주소 끝 제외)만 예전 규칙(긴 hex 는 _hash·_id 외엔 제외 안 함). 경로·주소 끝은 값 형태가 맞을 때만(C7-3).
 *   strict=true(대문자 env·NONCODE 이름=값): 이름 끝이 있어야만 제외 — 경로 끝은 경로 값, 주소 끝은 URL 값(질의 속 비밀 kv 없음 — queryKv()),
 *     그 밖 메타데이터 끝은 경로 또는 URL 값(212 동작 유지).
 */
function secretValueExcluded(name, f, strict = false, queryKv = () => false) {
  if (f.rand || f.userinfo) return false;
  if (strict) {
    if (!NON_SECRET_NAME_TAIL_RE.test(name)) return false;
    const urlOk = f.url && !queryKv();
    if (PATH_TAIL_RE.test(name)) return f.path || f.rel; // 230 C7-4: 경로 끝은 접두 없는 상대 경로도
    if (URL_TAIL_RE.test(name)) return urlOk;
    return f.path || urlOk;
  }
  if (f.path || f.url) return true;
  if (PATH_TAIL_RE.test(name)) return f.rel; // 230 C7-4: 접두 없는 상대 경로는 경로 끝 이름에서만(일반 비밀 이름 제외는 넓히지 않는다)
  if (URL_TAIL_RE.test(name)) return false;
  return NON_SECRET_NAME_TAIL_RE.test(name) && !tailOverride(name, false, f.hex);
}
/** 이름=값 의 값이 제외(주소·경로·식별자·메타데이터)인가 — 단순형(값 하나를 직접 훑는다). JSON 쌍 검사·대조용. */
const kvExcluded = (name, v) => secretValueExcluded(name, valueFacts(v));
const kvSeverity = (v) => (v.length >= 8 && looksSecret(v) ? (v.length >= 16 ? 'FAIL' : 'WARN') : null);
/**
 * 대조용 원형(201 이전 구조 + 201 규칙): 값을 통째로 캡처하고, 제외하면 값 시작으로 되돌아가 값 안을 다시 찾는다.
 * 긴 제외 값이 겹치면 줄 길이의 제곱 — 운영 경로에서 쓰지 않는다(secretKvHits 와 결과가 같은지 테스트가 대조한다).
 */
export function secretKvHitsSimple(line) {
  const out = [];
  SECRET_KV_RE.lastIndex = 0;
  let m;
  while ((m = SECRET_KV_RE.exec(line)) !== null) {
    const v = m[2];
    if (kvExcluded(m[1], v)) {
      SECRET_KV_RE.lastIndex = m.index + m[0].length - v.length;
      continue;
    }
    const sev = kvSeverity(v);
    if (sev) out.push(sev);
  }
  return out;
}
const SCHEME_AT_RE = /[A-Za-z][A-Za-z0-9+.-]{0,31}:\/\//y;
const isPathCode = (c) => (c >= 48 && c <= 57) || (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || c === 46 || c === 95 || c === 47 || c === 45; // 0-9 A-Z a-z . _ / -
/**
 * 값 런 하나(시작 s0 ~ 첫 값 끝 글자) — 오른쪽에서 한 번 훑어 접미부마다의 사실을 표로 만든다.
 * 같은 런 안의 이름=값 후보(제외된 URL 의 질의 속 access_token=…)는 모두 같은 런 끝을 공유하고 값이 런의 접미부라, 후보마다 O(1) 로 판정한다.
 *   pathOk[k]  : 접미부 [k,n) 가 모두 경로 글자
 *   rand[k]    : 접미부를 / 로 나눈 마디 중 무작위형이 있음(첫 마디는 k 에서 잘린 것)
 *   authStop[k]: k 이후 첫 / ? # 위치(없으면 n) · nextAt[k]: k 이후 첫 @ 위치(없으면 n)
 */
function kvRun(line, s0) {
  KV_VALUE_END_RE.lastIndex = s0;
  const stop = KV_VALUE_END_RE.exec(line);
  const end = stop ? stop.index : line.length;
  const n = end - s0;
  const pathOk = new Uint8Array(n + 1);
  const rand = new Uint8Array(n + 1);
  const authStop = new Int32Array(n + 1);
  const nextAt = new Int32Array(n + 1);
  const hex = new Uint8Array(n + 1); // 206: 접미부 [k,n) 전체가 isHexValue
  pathOk[n] = 1;
  authStop[n] = n;
  nextAt[n] = n;
  let lo = 0;
  let up = 0;
  let dg = 0;
  let len = 0;
  let rest = 0;
  let loHex = 1; // 접미부가 모두 0-9a-f
  let upHex = 1; // 접미부가 모두 0-9A-F
  let hDig = 0;
  let hLet = 0;
  for (let k = n - 1; k >= 0; k--) {
    const c = line.charCodeAt(s0 + k);
    const isDig = c >= 48 && c <= 57;
    loHex = loHex && (isDig || (c >= 97 && c <= 102)) ? 1 : 0;
    upHex = upHex && (isDig || (c >= 65 && c <= 70)) ? 1 : 0;
    if (isDig) hDig = 1;
    else hLet = 1;
    hex[k] = n - k >= 16 && (loHex || upHex) && hDig && hLet ? 1 : 0;
    pathOk[k] = pathOk[k + 1] && isPathCode(c) ? 1 : 0;
    authStop[k] = c === 47 || c === 63 || c === 35 ? k : authStop[k + 1];
    nextAt[k] = c === 64 ? k : nextAt[k + 1];
    if (c === 47) {
      rest = rand[k + 1];
      lo = up = dg = len = 0;
      rand[k] = rest;
    } else {
      len++;
      if (c >= 97 && c <= 122) lo = 1;
      else if (c >= 65 && c <= 90) up = 1;
      else if (c >= 48 && c <= 57) dg = 1;
      rand[k] = len >= 16 && lo && up && dg ? 1 : rest;
    }
  }
  return { start: s0, end, n, pathOk, rand, hex, authStop, nextAt };
}
/** kvExcluded 와 같은 판정을 런 표로(후보마다 O(1) — 스킴 32자 확인만). */
function kvRunExcluded(line, run, s, name) {
  const k = s - run.start;
  const { n, pathOk, rand, hex, authStop, nextAt } = run;
  // URL(scheme://권한) — 스킴 글자·: · / 는 값 글자라 매치는 런 안에서 끝난다.
  SCHEME_AT_RE.lastIndex = s;
  const sch = SCHEME_AT_RE.exec(line);
  let url = false;
  let userinfo = false;
  if (sch) {
    const a = k + sch[0].length;
    url = true;
    userinfo = nextAt[a] < authStop[a];
  }
  // isPathValue: 접두 / · ./ · ../ · ~/ 뒤에 / 아닌 경로 글자로 시작하고 끝까지 경로 글자, 무작위 마디 없음, 접두 뒤 전체가 긴 hex 아님(220).
  const c0 = line.charCodeAt(s);
  const c1 = k + 1 < n ? line.charCodeAt(s + 1) : -1;
  const c2 = k + 2 < n ? line.charCodeAt(s + 2) : -1;
  let p = 0;
  if (c0 === 47) p = 1;
  else if (c0 === 126 && c1 === 47) p = 2;
  else if (c0 === 46 && c1 === 47) p = 2;
  else if (c0 === 46 && c1 === 46 && c2 === 47) p = 3;
  const path = p > 0 && k + p < n && line.charCodeAt(s + p) !== 47 && pathOk[k + p] === 1 && !rand[k] && !hex[k + p];
  // 230 C7-4: 상대 경로는 경로 끝 이름이고 접미부 전체가 경로 글자일 때만 값을 잘라 본다 — 경로 글자 접미부엔 '=' 가 없어 런마다 이런 후보는 하나(선형 유지).
  const rel = PATH_TAIL_RE.test(name) && pathOk[k] === 1 && isRelPathValue(line.slice(s, run.end));
  return secretValueExcluded(name, { url, userinfo, rand: rand[k] === 1, hex: hex[k] === 1, path, rel });
}
/**
 * 코드 아닌 파일 한 줄의 소문자·JSON 키 시크릿 후보 → ['FAIL'|'WARN', …]. 한 번의 순회(201 MED-3):
 *   이름은 정규식이 왼쪽에서 오른쪽으로 한 번 찾고, 값 런은 kvRun 이 한 번 훑는다. 제외한 값 안(URL 질의 속 access_token=…)은
 *   정규식이 값 시작에서 이어서 찾고(되돌림 없음), 잡힌 값은 런 끝으로 건너뛴다. 결과는 secretKvHitsSimple 과 같다.
 */
export function secretKvHits(line) {
  const out = [];
  SECRET_KV_NAME_RE.lastIndex = 0;
  let run = null;
  let m;
  while ((m = SECRET_KV_NAME_RE.exec(line)) !== null) {
    const s = SECRET_KV_NAME_RE.lastIndex;
    if (run === null || s >= run.end) run = kvRun(line, s);
    if (kvRunExcluded(line, run, s, m[1])) continue;
    const sev = kvSeverity(line.slice(s, run.end));
    if (sev) out.push(sev);
    SECRET_KV_NAME_RE.lastIndex = run.end;
  }
  return out;
}
// 220(Codex night-qa2 C7-6) — URL 질의·프래그먼트의 퍼센트 인코딩(access%5Ftoken=…, access_token=%51…) 우회.
//   줄을 공백·따옴표·괄호 등으로 덩어리로 나누고(선형), % 를 품은 덩어리의 첫 ? 또는 # 뒤를 & ? # ; 로 쌍으로 나눈다.
//   % 를 품은 쌍마다 키·값을 각각 디코딩(decodePct — 유효 UTF-8 만, 잘못된 바이트는 U+FFFD, 최대 두 번: 이중 인코딩 %2577) 한 뒤 secretKvHits 로 본다.
//   원문 쌍이 이미 잡히면(값만 인코딩된 access_token=Qa7b%2B… 등) 다시 내지 않는다(원문 줄 검사가 이미 냈다).
const QUERY_TOKEN_SPLIT_RE = /[\s'"`<>{}()[\],|]+/;
const QUERY_PAIR_SPLIT_RE = /[&?#;]/;
//   디코딩은 한 번 — 예외 없는 선형 치환. decodeURIComponent 는 잘못된 % 마다 예외를 던져 적대 줄('?k%=v%&'×4만)에서
//   1초 넘게 걸렸다(그래서 쓰지 않는다).
//   230(Codex night-qa3 C7-2): 비 ASCII 로 시작하는 값(pass%77ord=%ED%95%9CQa7b…)은 남은 %ED… 가 값 첫 글자 % 제외에 걸려 미탐이었다.
//   → 연속한 %XX 구간을 바이트로 모아 유효한 UTF-8 시퀀스만 글자로 바꾸고, 잘못된 바이트는 U+FFFD 로 둔다(예외 없음·한 번 훑기 — 선형).
//   원문 %XX 로 남기면 'password=%FFQa7b…' 가 다시 값 첫 글자 % 제외에 걸린다(같은 우회) — 그래서 대체 글자.
const PCT_RUN_RE = /(?:%[0-9A-Fa-f]{2})+/g;
const hexVal = (c) => (c <= 57 ? c - 48 : (c | 32) - 87);
/** %XX 연속 구간 하나 → 글자열. 유효 UTF-8(과잉 표현·서로게이트·U+10FFFF 초과 거부)만 디코딩, 나머지 바이트는 U+FFFD. */
function decodePctRun(run) {
  const nb = run.length / 3;
  const b = new Array(nb);
  for (let k = 0; k < nb; k++) b[k] = (hexVal(run.charCodeAt(3 * k + 1)) << 4) | hexVal(run.charCodeAt(3 * k + 2));
  let out = '';
  let k = 0;
  while (k < nb) {
    const c = b[k];
    let need = 0;
    let cp = 0;
    let lo = 0x80;
    let hi = 0xbf;
    if (c < 0x80) {
      out += String.fromCharCode(c);
      k++;
      continue;
    } else if (c >= 0xc2 && c <= 0xdf) {
      need = 1;
      cp = c & 0x1f;
    } else if (c >= 0xe0 && c <= 0xef) {
      need = 2;
      cp = c & 0x0f;
      if (c === 0xe0) lo = 0xa0;
      else if (c === 0xed) hi = 0x9f;
    } else if (c >= 0xf0 && c <= 0xf4) {
      need = 3;
      cp = c & 0x07;
      if (c === 0xf0) lo = 0x90;
      else if (c === 0xf4) hi = 0x8f;
    }
    let ok = need > 0; // 범위 밖 바이트(undefined)는 아래에서 거부
    for (let t = 1; ok && t <= need; t++) {
      const d = b[k + t];
      if (d === undefined || d < (t === 1 ? lo : 0x80) || d > (t === 1 ? hi : 0xbf)) ok = false;
      else cp = (cp << 6) | (d & 0x3f);
    }
    if (ok) {
      out += String.fromCodePoint(cp);
      k += need + 1;
    } else {
      out += '�';
      k++;
    }
  }
  return out;
}
const decodeOnce = (s) => (s.includes('%') ? s.replace(PCT_RUN_RE, decodePctRun) : s);
// 이중 인코딩(%2577 → %77 → w)까지 — 두 번으로 끝(선형 2회).
const decodePct = (s) => decodeOnce(decodeOnce(s));
export function urlQueryKvHits(line) {
  if (!line.includes('%')) return [];
  const out = [];
  for (const tok of line.split(QUERY_TOKEN_SPLIT_RE)) {
    if (!tok.includes('%')) continue;
    const q = tok.search(/[?#]/);
    if (q < 0) continue;
    for (const pair of tok.slice(q + 1).split(QUERY_PAIR_SPLIT_RE)) {
      const eq = pair.indexOf('=');
      if (eq <= 0 || !pair.includes('%')) continue;
      const k = decodePct(pair.slice(0, eq));
      const v = decodePct(pair.slice(eq + 1));
      if (`${k}=${v}` === pair || secretKvHits(pair).length > 0) continue;
      out.push(...secretKvHits(`${k}=${v}`));
    }
  }
  return out;
}
const KV_MESSAGE = {
  FAIL: '하드코딩 시크릿 키=값(소문자·JSON 키 이름, 16자 이상)',
  WARN: '시크릿 이름에 짧은 리터럴 값(8~15자) — 실값이면 운영 주입으로 옮기고, 예시면 자리표시(<…>·__SET_ME__)로',
};
/**
 * C7 한 줄 판정(원문 줄 — 주석 속 키도 유출). isCode=true 면 코드 파일(SECRET_RES 만), 아니면 NONCODE·소문자 키=값까지.
 * QA198 INFO-1 회귀 테스트가 긴 한 줄 시간을 직접 잰다. @returns {{severity:'FAIL'|'WARN', message:string}[]}
 */
// 206(QA203 INFO-2) — Authorization 값 `Bearer <토큰>`: 첫 덩어리(Bearer)에 숫자가 없어 키=값 규칙이 못 본다. 코드·비코드 모두.
//   토큰은 RFC 6750 b64token 글자 16자 이상 + 글자·숫자 모두 + 자리표시 아님. 템플릿(`Bearer ${t}`)·자리(<token>)는 첫 글자에서 빠진다.
//   스킴 이름은 대소문자 무관(RFC 7235). 기존 규칙에 Bearer 전용은 없었다(겹침 없음).
const BEARER_RE = /\bbearer\s+([A-Za-z0-9._~+/-]{16,}=*)/gi;
function bearerHit(l) {
  BEARER_RE.lastIndex = 0;
  let m;
  // 209(QA207 INFO-2) — 토큰 자리가 경로(`Bearer /api/v1/users/profile`)면 토큰이 아니다.
  //   230(Codex night-qa3 C7-3): Authorization/Bearer 문맥은 일반 경로 제외(isPathValue — hex·대소숫 무작위형만 뒤집는다)를 쓰지 않는다.
  //   `/gh12ij34…`(소문자+숫자) 같은 b64token 이 경로로 빠졌다. → 경로 모양이어도 토큰 형태 마디가 하나라도 있으면 토큰(bearerPathLike).
  while ((m = BEARER_RE.exec(l)) !== null) if (!bearerPathLike(m[1]) && looksSecret(m[1])) return true;
  return false;
}
/**
 * Bearer 자리 값이 경로인가 — 접두(/ · ./ · ../ · ~/) + 경로 글자 마디들(PATH_VALUE_RE)이고 토큰 형태 마디가 없다.
 *   토큰 형태 마디: 16자 이상이고 글자·숫자를 모두 품는다(hex·소문자+숫자 포함), 또는 8자 이상이고 대·소문자·숫자를 모두 품는다
 *   (짧은 마디로 쪼갠 b64 `/Qa7bCd8e/Fg9hJk2m/…` — API 경로 마디는 거의 이 모양이 아니다).
 */
const BEARER_TOKEN_SEG_RE = /^(?:(?=[^/]*[A-Za-z])(?=[^/]*\d)[^/]{16,}|(?=[^/]*[a-z])(?=[^/]*[A-Z])(?=[^/]*\d)[^/]{8,})$/;
function bearerPathLike(v) {
  // 239(Codex night-qa4 #4): 마디를 합쳐 토큰 형태(hasTokenRun — /gh12ij34/kl56mn78/op90qr12)면 경로 아님. /api/v1/users/profile 은 경로(음성 유지).
  return PATH_VALUE_RE.test(v) && !v.split('/').some((seg) => BEARER_TOKEN_SEG_RE.test(seg)) && !hasTokenRun(v, true);
}
const BEARER_MESSAGE = '하드코딩 Bearer 토큰(Authorization 값, 16자 이상)';
export function c7LineHits(l, isCode) {
  const out = [];
  for (const re of SECRET_RES) if (re.test(l)) out.push({ severity: 'FAIL', message: `하드코딩 시크릿 패턴 ${re.source.slice(0, 24)}…` });
  if (bearerHit(l)) out.push({ severity: 'FAIL', message: BEARER_MESSAGE });
  if (isCode) return out;
  for (const re of NONCODE_SECRET_RES) if (re.test(l)) out.push({ severity: 'FAIL', message: `하드코딩 시크릿 패턴 ${re.source.slice(0, 24)}…` });
  for (const sev of secretKvHits(l)) out.push({ severity: sev, message: KV_MESSAGE[sev] });
  for (const sev of urlQueryKvHits(l)) out.push({ severity: sev, message: `${KV_MESSAGE[sev]} — URL 질의 퍼센트 디코딩` });
  return out;
}
// 201(Codex 200 MED-2) — JSON 은 직렬화 표현(줄바꿈·\u 이스케이프·값 속 \")만 바꿔 원문 줄 검사를 피할 수 있다.
//   JSON.parse 한 뒤 키·문자열 값을 순회해 같은 규칙으로 다시 본다(원문 줄 검사는 그대로 — 파싱 실패 파일은 원문 줄 검사만).
//   키 이름: 디코딩한 키의 끝이 시크릿 이름(원문 줄 규칙과 같은 낱말·경계). 배열 원소는 가장 가까운 키 이름을 쓴다.
//   값: 디코딩한 문자열의 첫 공백 구분 덩어리 전체(원문 줄 규칙과 달리 따옴표·쉼표 등에서 끊지 않는다 — 디코딩 값의 경계는 확정이다).
//   제외(주소·경로·식별자·자리표시·$<{% 시작)와 등급(16자 FAIL·8~15자 WARN)은 원문 줄 규칙과 같다.
//   문자열 값은 디코딩한 내용을 줄마다 c7LineHits 로도 본다(값 속 env 줄·개인 키 헤더 등).
//   204(QA203 LOW-1) — JSON.parse 는 같은 객체 안 중복 키의 마지막 값만 남기므로, 순회 트리는 중복 키를 보존하는 자체 파서(parseJsonEntries)로 만든다(앞 값이 실값인 우회 차단).
//   204 재시도(QA205 MED-1) — 파서·순회는 재귀 없는 명시적 스택(깊이 10만도 처리). JSON.parse 통과 후 이 단계에서 난 예외는 null 이 아니라 FAIL 로 드러낸다(fail-closed).
const SECRET_KEY_END_RE = new RegExp(String.raw`(?<![A-Za-z0-9_.-])(${SECRET_NAME_CORE})$`);
function jsonPairSeverity(name, s) {
  const v = s.trim().split(/\s+/)[0];
  if (v === '' || /^[$<{%]/.test(v) || kvExcluded(name, v)) return null;
  return kvSeverity(v);
}
// 206(QA203 INFO-2) — 묶음 이름 부모: 조상 키가 비밀 묶음 이름이면 자식 문자열 값(깊이 무관)을 비밀 이름의 값처럼 본다({"credentials":{"github":V}}).
//   묶음 이름은 키 전체가 (앞부분 _ . 또는 camel) + 복수·묶음 낱말이어야 한다(SECRET_NAME_CORE 와 같은 낱말 경계, 대소문자 무관).
//   앞부분 구분자에 '-' 는 넣지 않는다 — npm 패키지 이름(js-tokens·design-tokens)이 package-lock 의 키다. '/' 가 든 키(node_modules/…)도 아니다.
//   단수 비밀 이름(secret·token)은 기존 키 끝 규칙이 값을 직접 본다(부모로서 상속하지 않는다 — 남은 사각지대).
const BUNDLE_WORD_KV = ['secrets', 'credentials', 'creds', 'passwords', 'passwds', 'apikeys', 'api_keys', 'api-keys', 'privatekeys', 'private_keys', 'signingkeys', 'signing_keys'];
//   tokens 는 낱말이 겹친다(디자인 토큰 docs/design/tokens.json·어휘 토큰 boundedTokens) — 값이 무작위형·긴 hex 일 때만(WARN 없음).
const BUNDLE_WORD_RANDOM = ['tokens'];
const bundleRe = (words) => new RegExp(String.raw`^(?:[A-Za-z0-9_.]{0,64}[_.]|[A-Za-z0-9_.]{0,63}[a-z0-9](?=[A-Z]))?(?:${words.sort((a, b) => b.length - a.length).map(anyCase).join('|')})$`);
const BUNDLE_KV_RE = bundleRe(BUNDLE_WORD_KV);
const BUNDLE_RANDOM_RE = bundleRe(BUNDLE_WORD_RANDOM);
/** 키 → 묶음 등급('kv' 이름=값과 같은 판정 | 'random' 무작위형·hex 만 | null). */
const bundleKind = (k) => (BUNDLE_KV_RE.test(k) ? 'kv' : BUNDLE_RANDOM_RE.test(k) ? 'random' : null);
/** 묶음 아래 자식 값 판정. near 는 가장 가까운 키(이름 끝 제외·경로·URL 제외는 그 키로 — token_uri·client_id). */
function jsonBundleSeverity(kind, near, s) {
  const v = s.trim().split(/\s+/)[0];
  if (v === '' || /^[$<{%]/.test(v) || kvExcluded(near ?? '', v)) return null;
  if (kind === 'kv') return kvSeverity(v);
  return v.length >= 16 && looksSecret(v) && (hasRandomSeg(v) || isHexValue(v)) ? 'FAIL' : null;
}
const BUNDLE_MESSAGE = { FAIL: '하드코딩 시크릿(비밀 묶음 이름 아래 값, 16자 이상)', WARN: '비밀 묶음 이름 아래 짧은 리터럴 값(8~15자) — 실값이면 운영 주입으로, 예시면 자리표시로' };
// 중복 키를 보존하는 객체 표현(원문 순서의 [key, value, at] 쌍 — at 은 키 여는 따옴표의 원문 오프셋, 220). 입력은 JSON.parse 로 이미 검증된 텍스트.
class JsonEntries {
  constructor(entries) {
    this.entries = entries;
  }
}
const JSON_ESC = { '"': '"', '\\': '\\', '/': '/', b: '\b', f: '\f', n: '\n', r: '\r', t: '\t' };
function parseJsonEntries(src) {
  let i = 0;
  const ws = () => {
    while (i < src.length && (src[i] === ' ' || src[i] === '\t' || src[i] === '\n' || src[i] === '\r')) i++;
  };
  const str = () => {
    i++; // 여는 따옴표
    let out = '';
    let from = i;
    for (;;) {
      const c = src[i];
      if (c === '"') {
        out += src.slice(from, i++);
        return out;
      }
      if (c === '\\') {
        out += src.slice(from, i);
        const e = src[i + 1];
        if (e === 'u') {
          out += String.fromCharCode(parseInt(src.slice(i + 2, i + 6), 16));
          i += 6;
        } else {
          out += JSON_ESC[e];
          i += 2;
        }
        from = i;
      } else i++;
    }
  };
  // 명시적 스택(재귀 없음 — 깊이 10만 중첩도 처리). frame: { o: JsonEntries|null, a: 배열|null, key }
  const stack = [];
  const num = /-?\d[\d.eE+-]*|true|false|null/y;
  for (;;) {
    ws();
    const c = src[i];
    let v;
    let open = false;
    if (c === '{' || c === '[') {
      i++;
      ws();
      const isObj = c === '{';
      v = isObj ? new JsonEntries([]) : [];
      if (src[i] === (isObj ? '}' : ']')) i++;
      else {
        const f = { o: isObj ? v : null, a: isObj ? null : v, key: null, at: -1 };
        if (isObj) {
          f.at = i;
          f.key = str();
          ws();
          i++; // ':'
        }
        stack.push(f);
        open = true;
      }
    } else if (c === '"') v = str();
    else {
      num.lastIndex = i;
      const t = num.exec(src)[0];
      i += t.length;
      v = t === 'true' ? true : t === 'false' ? false : t === 'null' ? null : Number(t);
    }
    if (open) continue;
    // 완성된 값 v 를 부모에 붙이고, 다음 값을 읽을 수 있을 때까지 닫는다.
    for (;;) {
      if (stack.length === 0) return v;
      const f = stack[stack.length - 1];
      if (f.o) f.o.entries.push([f.key, v, f.at]);
      else f.a.push(v);
      ws();
      if (src[i++] === (f.o ? '}' : ']')) {
        v = f.o ?? f.a;
        stack.pop();
        continue;
      }
      if (f.o) {
        ws();
        f.at = i;
        f.key = str();
        ws();
        i++; // ':'
      }
      break;
    }
  }
}
// 230(Codex night-qa3 C7-1) — 진단 메시지에 검사 대상 값·줄 내용을 넣지 않는다.
//   JSON 문법 오류는 JSON.parse 메시지(원문 조각을 품는다 — "Unexpected token 'Q', "{"token":Qa7b…"…") 대신 자체 검사기의 숫자 위치만.
//   그 밖에 값·이름·식별자를 메시지에 넣는 곳은 safeLabel 을 거친다(비밀 형태면 길이만).
const JSON_NUM_RE = /-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?|true|false|null/y;
const JSON_HEX4_RE = /^[0-9A-Fa-f]{4}$/;
/** JSON 문법의 첫 오류 오프셋(정상이면 -1). 재귀 없음·한 번 훑기(선형) — 위치 보고 전용(통과 판정은 JSON.parse). */
export function jsonSyntaxErrorAt(s) {
  const n = s.length;
  let i = 0;
  const st = [];
  const ws = () => {
    while (i < n && (s[i] === ' ' || s[i] === '\t' || s[i] === '\n' || s[i] === '\r')) i++;
  };
  const str = () => {
    if (s[i] !== '"') return false;
    i++;
    while (i < n) {
      const c = s.charCodeAt(i);
      if (c === 34) {
        i++;
        return true;
      }
      if (c < 32) return false;
      if (c === 92) {
        const e = s[i + 1];
        if (e === 'u') {
          if (!JSON_HEX4_RE.test(s.slice(i + 2, i + 6))) return false;
          i += 6;
        } else if (e !== undefined && '"\\/bfnrt'.includes(e)) i += 2;
        else return false;
      } else i++;
    }
    return false;
  };
  // 객체 키 + ':' 까지. 실패면 false.
  const key = () => {
    ws();
    if (!str()) return false;
    ws();
    if (s[i] !== ':') return false;
    i++;
    return true;
  };
  for (;;) {
    ws();
    const c = s[i];
    if (c === '{' || c === '[') {
      i++;
      ws();
      if (s[i] === (c === '{' ? '}' : ']')) i++;
      else {
        st.push(c);
        if (c === '{' && !key()) return i;
        continue;
      }
    } else if (c === '"') {
      if (!str()) return i;
    } else {
      JSON_NUM_RE.lastIndex = i;
      const m = JSON_NUM_RE.exec(s);
      if (m === null) return i;
      i += m[0].length;
    }
    // 값 하나 완성 — 닫거나 다음 원소로.
    for (;;) {
      ws();
      if (st.length === 0) return i < n ? i : -1;
      const top = st[st.length - 1];
      if (s[i] === (top === '{' ? '}' : ']')) {
        st.pop();
        i++;
        continue;
      }
      if (s[i] !== ',') return i;
      i++;
      if (top === '{' && !key()) return i;
      break;
    }
  }
}
/** 'JSON 문법 오류 위치' 문구 — 숫자(줄·열)만. */
export function jsonErrorWhere(src) {
  const at = jsonSyntaxErrorAt(src);
  if (at < 0) return '위치 미상';
  const p = Math.min(at, src.length);
  let line = 1;
  let ls = 0;
  for (let k = 0; k < p; k++) {
    if (src.charCodeAt(k) === 10) {
      line++;
      ls = k + 1;
    }
  }
  return `줄 ${line} 열 ${p - ls + 1}`;
}
/**
 * 글자열이 비밀 형태인가 — C7 한 줄 규칙에 걸리거나, 구분자로 나눈 조각 하나가 16자 이상이고 글자·숫자를 모두 품거나,
 * 239(Codex night-qa4 #1·3): 구분자(- . / _)로 이은 다마디 토큰 형태(hasTokenRun)가 있다. 표시 문구만 바꾸는 판정(FAIL/WARN 건수 불변).
 */
function secretShaped(s) {
  if (c7LineHits(s, false).length > 0) return true;
  if (s.split(/[^A-Za-z0-9+=~]/).some((p) => p.length >= 16 && /[A-Za-z]/.test(p) && /\d/.test(p))) return true;
  return hasTokenRun(s);
}
/** 239(Codex night-qa4 #7): 표시용 문자열 — 원시값만 String(), 객체·배열·심벌·함수는 타입 이름만(toString 이 함수가 아닌 객체의 변환 예외 방지). */
function labelString(v) {
  if (typeof v === 'string') return v;
  if (v === null || v === undefined || typeof v === 'number' || typeof v === 'boolean' || typeof v === 'bigint') return String(v);
  return `‹${Array.isArray(v) ? 'array' : typeof v}›`;
}
/**
 * 진단 메시지에 넣을 값·이름·식별자 — 비밀 형태면 길이만(‹가림 N자›), 120자 넘으면 길이만(‹생략 N자› — 판정 비용·잘린 조각 노출 방지), 아니면 그대로.
 * @param {unknown} v
 */
export function safeLabel(v) {
  const s = labelString(v);
  if (s.length > 120) return `‹생략 ${s.length}자›`;
  return secretShaped(s) ? `‹가림 ${s.length}자›` : s;
}
/**
 * CLI 출력부 심층 방어(compliance-scan.mjs) — 메시지 자체가 C7 규칙에 걸리면 고정 문구로 바꾼다. 규칙별 메시지는 위 원칙으로 이미 값 없이 만든다.
 * @param {string} message
 */
export function redactMessage(message) {
  // 239(Codex night-qa4 #1): C7 규칙에 더해 이름·문맥 없는 독립 토큰(16자+ 영숫자 혼합 덩어리·다마디 토큰)도 가린다(secretShaped).
  const s = labelString(message);
  return secretShaped(s) ? '(진단 메시지에 비밀값 형태가 있어 가림 — 파일·줄을 직접 확인)' : s;
}
/**
 * 239(Codex night-qa4 #2) — 출력용 파일 경로: 마디(/)별 safeLabel. 내부 검사·중복 제거·정렬은 원래 경로를 쓴다(출력 직전에만 바꾼다).
 * @param {unknown} file
 */
export function safePath(file) {
  if (typeof file !== 'string') return file === null || file === undefined ? file : safeLabel(file);
  return file.split('/').map((seg) => safeLabel(seg)).join('/');
}
/**
 * JSON 파일의 디코딩 단계 C7 → { severity, message, line }[] (line 은 키의 원문 줄, 메시지에 키 경로).
 * 220(Codex night-qa2 C7-2): JSON.parse 실패면 JSONC(주석·마지막 쉼표 — tsconfig*.json)로 한 번 더 — 그래도 실패면 null 이 아니라 FAIL(line null).
 * @param {string} text 파일 원문
 */
export function jsonC7Hits(text) {
  let src = stripBom(text);
  try {
    JSON.parse(src);
  } catch {
    const relaxed = stripJsonc(src);
    try {
      JSON.parse(relaxed);
    } catch {
      // 230(Codex night-qa3 C7-1): JSON.parse 오류 메시지는 원문 조각(검사 대상 값)을 품는다 — 고정 문구 + 숫자 위치만.
      return [{ severity: 'FAIL', line: null, message: `JSON 디코딩 검사 불가 — 문법 오류(주석·마지막 쉼표를 걷어 내도 파싱 실패, ${jsonErrorWhere(relaxed)})` }];
    }
    src = relaxed;
  }
  try {
    return jsonC7Walk(src, parseJsonEntries(src));
  } catch (e) {
    // fail-closed: 디코딩 단계를 못 돌렸다고 조용히 통과시키지 않는다.
    return [{ severity: 'FAIL', line: null, message: `JSON 디코딩 검사 불가 — C7 디코딩 단계 미수행(${e?.name ?? 'Error'})` }];
  }
}
/**
 * 220 — JSONC → JSON: 문자열 밖의 // · /* *\/ 주석과 마지막 쉼표(, 뒤 공백·주석만 있고 } ] 로 닫힘)를 같은 길이의 공백으로 바꾼다
 * (줄바꿈은 남긴다 — 오프셋·줄 번호가 원문과 같다). 문자열 안은 그대로. 한 번 훑기(선형).
 */
export function stripJsonc(src) {
  const a = src.split('');
  const n = src.length;
  let lastComma = -1;
  let i = 0;
  while (i < n) {
    const c = src[i];
    if (c === '"') {
      i++;
      while (i < n && src[i] !== '"') i += src[i] === '\\' ? 2 : 1;
      i++;
      lastComma = -1;
    } else if (c === '/' && src[i + 1] === '/') {
      while (i < n && src[i] !== '\n' && src[i] !== '\r') a[i++] = ' ';
    } else if (c === '/' && src[i + 1] === '*') {
      const e = src.indexOf('*/', i + 2);
      // 230(Codex night-qa3 C7-5): 닫히지 않은 블록 주석은 걷어 내지 않는다(파일 끝까지 지우면 '{"safe":0} /*' 가 정상 JSON 이 된다) —
      //   원문 그대로 남겨 JSON.parse 가 실패하고 호출부가 문법 오류 FAIL 을 낸다(예외 없음). 이후는 볼 필요가 없다.
      if (e < 0) break;
      for (const end = e + 2; i < end; i++) if (src[i] !== '\n' && src[i] !== '\r') a[i] = ' ';
    } else {
      if (c === ',') lastComma = i;
      else if (c === '}' || c === ']') {
        if (lastComma >= 0) a[lastComma] = ' ';
        lastComma = -1;
      } else if (c !== ' ' && c !== '\t' && c !== '\n' && c !== '\r') lastComma = -1;
      i++;
    }
  }
  return a.join('');
}
function jsonC7Walk(src, doc) {
  const out = [];
  // 220(C7-1): 키 줄은 파서가 남긴 원문 오프셋(at)으로 바로 — 예전처럼 원문에서 키 표기를 다시 찾지 않는다(이스케이프 키 재검색의 제곱 비용 제거).
  const lineOf = lineIndex(src);
  const leaf = (v, path, name, line, near, bundle) => {
    let sev = name === null ? null : jsonPairSeverity(name, v);
    let msg = KV_MESSAGE;
    // 206: 키 자체가 비밀 이름이 아니면 조상 묶음 이름으로 본다(키 자체 판정이 있으면 그것 하나만 — 중복 없음).
    if (name === null && bundle !== null) {
      sev = jsonBundleSeverity(bundle, near, v);
      msg = BUNDLE_MESSAGE;
    }
    // 230: 키 경로도 safeLabel(키 자체가 토큰인 맵 {"tokens":{"<토큰>":…}} — 경로가 비밀 형태면 길이만, 위치는 줄 번호로).
    if (sev) out.push({ severity: sev, line, message: `${msg[sev]} — JSON 키 ${safeLabel(path)}(디코딩 값)` });
    for (const l of v.split(/\r?\n/)) for (const h of c7LineHits(l, false)) out.push({ severity: h.severity, line, message: `${h.message} — JSON 키 ${safeLabel(path)}(디코딩 문자열)` });
  };
  // 재귀 없는 전위 순회(원문 순서·locate 호출 순서는 재귀 버전과 같다). frame: { items, idx, obj, path, name, line, near, bundle }
  //   near: 가장 가까운 키(원문 그대로) · bundle: 조상 중 가장 강한 묶음 등급('kv' > 'random' > null) — 206.
  const stack = [];
  const enter = (v, path, name, line, near, bundle) => {
    if (typeof v === 'string') leaf(v, path, name, line, near, bundle);
    else if (Array.isArray(v)) stack.push({ items: v, idx: 0, obj: false, path, name, line, near, bundle });
    else if (v instanceof JsonEntries) stack.push({ items: v.entries, idx: 0, obj: true, path, name, line, near, bundle });
  };
  enter(doc, '', null, null, null, null);
  while (stack.length > 0) {
    const f = stack[stack.length - 1];
    if (f.idx >= f.items.length) {
      stack.pop();
      continue;
    }
    const it = f.items[f.idx++];
    if (f.obj) {
      const [k, x, at] = it;
      const b = f.bundle === 'kv' ? 'kv' : (bundleKind(k) ?? f.bundle);
      enter(x, f.path ? `${f.path}.${k}` : k, SECRET_KEY_END_RE.exec(k)?.[1] ?? null, lineOf(at), k, b);
    } else enter(it, `${f.path}[${f.idx - 1}]`, f.name, f.line, f.near, f.bundle);
  }
  return out;
}
// 배포 실값 파일 이름(MED-1): deploy/ 아래 *.env(server.env·caddy.env 등)는 서버에만 — 작업 트리에 있으면(추적 여부 무관) FAIL.
//   *.env.example 은 예시(값 0 은 deploy-config.test.mjs). 저장소 어디서든 git 이 추적하는 *.env 도 FAIL(checkTrackedEnv).
const DEPLOY_REAL_ENV_RE = /^deploy\/(?:.*\/)?[^/]+\.env$/;
//   server.env · prod.env.local 은 잡고, config.env.test.ts · x.env.json 같은 코드·데이터 파일은 잡지 않는다.
const TRACKED_ENV_RE = /^[^.][^/]*\.env(?:\.(?!(?:[cm]?[jt]sx?|json|ya?ml|md|txt|example)$)[A-Za-z0-9_-]+)?$/;

export const isTestFile = (rel) => /(^|\/)__tests__\//.test(rel) || /\.(test|spec)\.[cm]?[jt]sx?$/.test(rel) || rel.startsWith('client/src/test/');

function lines(s) {
  return s.split('\n');
}

// C6-IMG-SPECIES-SRC(359) — 사진 id 를 화면 경로 소스에 적으면 종 범위를 우회한다. 사진은 ws-data(엔진 resolvePhoto 결과)로만.
//   장면 표를 가진 server/src/engine/photo-resolve.ts 는 대상 경로(client/src·server/src/prerender) 밖이다.
//   398 C4: 숫자 두 자리(ph-01)만이 아니라 시드의 이름형 id(ph-budgie-habitat·ph-item-perch 등) 전부 — 시드 id 모양 ph-<kebab 소문자>.
export const PHOTO_ID_LITERAL_RE = /(?<![A-Za-z0-9_-])ph-[a-z0-9]+(?:-[a-z0-9]+)*(?![A-Za-z0-9_-])/;
//   363(감사 361 결함 1): 대상 확장자를 ts/tsx 에서 [cm]?[jt]sx? 전부로. client/src 는 asset 사진·품목 경로 리터럴과
//   장면 표·사진 선택 식별자도 FAIL(클라이언트는 재판정하지 않는다 — 서버 prerender 의 resolvePhoto 호출은 허용).
const PHOTO_SRC_SCOPE = (rel) => (rel.startsWith('client/src/') || rel.startsWith('server/src/prerender/')) && /\.[cm]?[jt]sx?$/.test(rel) && !isTestFile(rel);
const PHOTO_ASSET_LITERAL_RE = /\/assets\/(?:photos|items)\//;
const PHOTO_SELECT_IDENT_RE = /(?<![\w$])(?:HOME_A_SCENE_PHOTOS|TYPE_SCENE_PHOTOS|ITEM_SCENE_PHOTOS|resolveScenePhoto|resolvePhoto|scenePhotoIdFor)(?![\w$])/;

// 365 후속: client/src 의 시드 직접 import(type 전용 제외)와 CSS url(/assets/photos|items/)도 같은 규칙으로 FAIL.
const SEED_PATH_RE = /(?:^|\/)server\/seed(?:-draft)?(?:\/|$|\?)/;
const TYPE_ONLY_RE = /\b(?:import|export)\s+type\s+(?!from\b)[^;'"`]*?\bfrom\s*(['"])[^'"\n]*\1|\btypeof\s+import\s*\([^)]*\)/g;
const blankKeepLines = (m) => m.replace(/[^\r\n]/g, ' ');
const lineAt = (src, i) => src.slice(0, i).split('\n').length;
function seedImportLines(code) {
  const src = code.replace(TYPE_ONLY_RE, blankKeepLines);
  const out = new Set();
  for (const m of src.matchAll(/(?:\bfrom|\bimport|\brequire)\s*(?:\(\s*)?(['"`])([^'"`\n]*)\1/g)) {
    if (SEED_PATH_RE.test(m[2])) out.add(lineAt(src, m.index + m[0].length));
  }
  for (const m of src.matchAll(/\bimport\.meta\.glob(?:<[^>]*>)?\s*\(([^)]*)\)/g)) {
    for (const q of m[1].matchAll(/(['"`])([^'"`\n]*)\1/g)) if (SEED_PATH_RE.test(q[2])) out.add(lineAt(src, m.index));
  }
  return [...out];
}
const CSS_PHOTO_URL_RE = /url\(\s*['"]?[^'")]*\/assets\/(?:photos|items)\//gi;
function scanClientCss(rel, text, add) {
  const src = text.replace(/\/\*[\s\S]*?(?:\*\/|$)/g, blankKeepLines);
  for (const m of src.matchAll(CSS_PHOTO_URL_RE)) {
    add('C6-IMG-SPECIES-SRC', 'FAIL', rel, lineAt(src, m.index), 'CSS url() 로 사진·품목 asset 을 고정하지 않는다 — 사진은 ws-data(PublicPhoto.asset)로만');
  }
}

// ── 코드 파일 ───────────────────────────────────────────────
function scanCode(rel, text, ctx) {
  const { add, bw } = ctx;
  const self = SELF_FILES.has(rel);
  const { code, bare, strings } = lexJs(text);
  const codeL = lines(code);
  const bareL = lines(bare);

  // C1-LIB — import/require
  codeL.forEach((l, i) => {
    const re = /(?:\bfrom\s*|\bimport\s*\(?\s*|\brequire\s*\(\s*)['"]([^'"]+)['"]/g;
    let m;
    while ((m = re.exec(l)) !== null) {
      if (isBannedImport(m[1], rel)) add('C1-LIB', 'FAIL', rel, i + 1, `수집·크롤·스케줄 라이브러리 import: ${safeLabel(m[1])}`);
    }
  });

  if (!self) {
    // C1-FETCH — 같은 줄 네트워크 호출 + 비로컬 절대 URL
    const stringsByLine = new Map();
    for (const s of strings) {
      if (!stringsByLine.has(s.line)) stringsByLine.set(s.line, []);
      stringsByLine.get(s.line).push(s.text);
    }
    const externalIn = (txt) => {
      const out = [];
      ABS_URL_RE.lastIndex = 0;
      let m;
      while ((m = ABS_URL_RE.exec(txt)) !== null) {
        if (LOCAL_HOST.test(m[2])) continue;
        if (fetchHostAllowed(rel, txt, m)) continue;
        out.push(m[1]);
      }
      return out;
    };
    const urlConsts = new Map();
    codeL.forEach((l, i) => {
      const m = /\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*(?::[^=]+)?=\s*[`'"]((?:https?|wss?):\/\/[^`'"]*)/.exec(l);
      if (m && externalIn(m[2]).length > 0) urlConsts.set(m[1], i + 1);
    });
    // A constant built from an external one (template head, concatenation, new URL base) is external too.
    const derived = [
      ...code.matchAll(/\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*(?::[^=;]+)?=\s*(?:`\$\{\s*([A-Za-z_$][\w$]*)\s*\}|([A-Za-z_$][\w$]*)\s*\+|new\s+URL\s*\([^;]*?,\s*([A-Za-z_$][\w$]*)\s*\))/g),
    ];
    for (let grew = true; grew; ) {
      grew = false;
      for (const m of derived) {
        if (urlConsts.has(m[1]) || !urlConsts.has(m[2] ?? m[3] ?? m[4])) continue;
        urlConsts.set(m[1], 0);
        grew = true;
      }
    }
    codeL.forEach((l, i) => {
      if (!NET_CALL_RE.test(l)) return;
      const ext = (stringsByLine.get(i + 1) ?? []).flatMap(externalIn);
      // 230: 사용자 정보(토큰@ — ABS_URL_RE 의 호스트 자리가 @ 를 품을 수 있다)는 지우고 스킴·호스트만.
      if (ext.length > 0) add('C1-FETCH', 'FAIL', rel, i + 1, `외부 절대 URL 네트워크 호출: ${safeLabel(ext[0].replace(/^([A-Za-z]+:\/\/)[^@]*@/, '$1'))}`);
      for (const [name] of urlConsts) {
        const re = new RegExp(`(?:\\b(?:fetch|axios(?:\\.\\w+)?|got(?:\\.\\w+)?|request|sendBeacon|undici\\.\\w+|https?\\.(?:get|request))|\\bnew\\s+(?:XMLHttpRequest|WebSocket|EventSource)|\\.open)\\s*\\([^)]*\\b${name.replace(/\$/g, '\\$')}\\b`);
        if (re.test(l)) add('C1-FETCH', 'FAIL', rel, i + 1, `외부 URL 상수 ${safeLabel(name)} 로 네트워크 호출`);
      }
    });

    // C1-FETCH — first argument written on later lines (request options and body are not the target).
    const lineAt = lineIndex(code);
    for (const m of bare.matchAll(new RegExp(NET_CALL_RE.source, 'g'))) {
      const open = m.index + m[0].length - 1;
      let depth = 0;
      let end = open + 1;
      for (; end < bare.length; end++) {
        const ch = bare[end];
        if (ch === '(' || ch === '[' || ch === '{') depth++;
        else if (ch === ')' || ch === ']' || ch === '}') {
          if (depth === 0) break;
          depth--;
        } else if (ch === ',' && depth === 0) break;
      }
      const arg = code.slice(open + 1, end);
      if (!arg.includes('\n')) continue;
      const line = lineAt(m.index);
      const ext = strings.filter((x) => x.start > open && x.start < end && x.line !== line).flatMap((x) => externalIn(x.text));
      const named = [...urlConsts.keys()].find((name) => new RegExp(`(?<![\\w$.])${name.replace(/\$/g, '\\$')}(?![\\w$])`).test(arg));
      if (ext.length > 0 || named) add('C1-FETCH', 'FAIL', rel, line, `외부 URL 네트워크 호출(여러 줄)${named ? `: 상수 ${safeLabel(named)}` : ''}`);
    }

    // C1-SDK
    codeL.forEach((l, i) => {
      if (SHOP_API_RE.test(l) && !shopApiLineAllowed(rel, l)) add('C1-SDK', 'FAIL', rel, i + 1, '쇼핑 오픈API 호스트 전면 금지');
      MAP_HOST_RE.lastIndex = 0;
      let mm;
      let sdk = false;
      let web = false;
      while ((mm = MAP_HOST_RE.exec(l)) !== null) {
        if (isBareWebMapHost(l, mm)) web = true;
        else sdk = true;
      }
      if (sdk && !SDK_ALLOWED(rel)) add('C1-SDK', 'FAIL', rel, i + 1, '지도 SDK 호스트는 client/src/map/**·server/src/middleware/spa.ts(+테스트) 만');
      if (web && !WEB_MAP_ALLOWED(rel)) add('C1-SDK', 'FAIL', rel, i + 1, '지도 웹 딥링크 호스트 map.naver.com 은 server/src/engine/links.ts(+테스트) 만 — 클라는 @ws/engine 헬퍼');
    });

    // C2-TRADE — 라우트 문자열
    for (const s of strings) {
      // 230: 문자열 전체(질의 속 토큰 가능) 대신 걸린 라우트 마디만.
      const tm = s.text.startsWith('/') ? TRADE_ROUTE_RE.exec(s.text) : null;
      if (tm) add('C2-TRADE', 'FAIL', rel, s.line, `거래·분양 라우트: ${safeLabel(tm[0])}`);
    }
    // C2-TRADE — 식별자
    bareL.forEach((l, i) => {
      const re = /[A-Za-z_$][\w$]*/g;
      let m;
      while ((m = re.exec(l)) !== null) {
        const tok = m[0];
        const low = tok.toLowerCase();
        const parts = tok.replace(/([a-z0-9])([A-Z])/g, '$1 $2').split(/[\s_$]+/).map((p) => p.toLowerCase());
        if (parts.some((p) => TRADE_PARTS.has(p)) || low.includes('merchantid') || low.includes('paymentkey')) {
          add('C2-TRADE', 'FAIL', rel, i + 1, `거래·자금 식별자: ${safeLabel(tok)}`);
        }
      }
      const ko = /(?:\b(?:const|let|var|function|class|type|interface)\s+|\.)([\w$가-힣]*(?:정산|분양|입양신청)[\w$가-힣]*)|([\w$가-힣]*(?:정산|분양|입양신청)[\w$가-힣]*)\s*(?=[=(])/g;
      while ((m = ko.exec(l)) !== null) {
        const tok = m[1] ?? m[2];
        if (tok && TRADE_KO.test(tok)) add('C2-TRADE', 'FAIL', rel, i + 1, `거래·분양 식별자: ${safeLabel(tok)}`);
      }
    });

    // C5-GEO — 좌표 토큰 ±6줄에 전송·영속
    const seen = new Set();
    bareL.forEach((l, i) => {
      if (!COORD_RE.test(l)) return;
      const lo = Math.max(0, i - GEO_PROXIMITY);
      const hi = Math.min(codeL.length - 1, i + GEO_PROXIMITY);
      for (let k = lo; k <= hi; k++) {
        if (GEO_ACT_RE.test(codeL[k])) {
          if (!seen.has(i)) add('C5-GEO', 'FAIL', rel, i + 1, `좌표가 ${k + 1}행의 전송·영속과 근접`);
          seen.add(i);
          break;
        }
      }
    });
  }

  // C3-QUERY — 콘텐츠 모델 조회는 노출 모듈 import 필수(server/src 비테스트·비seed)
  if (rel.startsWith('server/src/') && !isTestFile(rel) && !rel.startsWith('server/src/seed/')) {
    const hasImport = EXPOSURE_IMPORT_RE.test(code);
    codeL.forEach((l, i) => {
      if (CONTENT_QUERY_RE.test(l) && !hasImport) add('C3-QUERY', 'FAIL', rel, i + 1, '콘텐츠 모델 조회에 engine/(index|exposure) import 없음');
    });
  }

  // C4-CODE — 코드 문자열·JSX 텍스트 금지어(R4 FAIL, R3 D10 전환)
  if ((rel.startsWith('client/src/') || rel.startsWith('server/src/')) && !isTestFile(rel) && rel !== 'server/src/seed/lint.ts') {
    const report = (txt, line) => {
      for (const h of lintText(txt, bw)) {
        if (h.rule === 'L02') continue;
        add('C4-CODE', 'FAIL', rel, line, `코드 리터럴 금지어 "${safeLabel(h.term)}"${h.rule === 'L06' ? '(공백 제거 후)' : ''}`);
      }
    };
    for (const s of strings) report(s.text, s.line);
    if (/\.[jt]sx$/.test(rel)) {
      bareL.forEach((l, i) => {
        for (const seg of l.split(/[<>{}]/)) if (/[가-힣]/.test(seg)) report(seg, i + 1);
      });
    }
  }

  if (PHOTO_SRC_SCOPE(rel)) {
    for (const s of strings) {
      if (PHOTO_ID_LITERAL_RE.test(s.text)) add('C6-IMG-SPECIES-SRC', 'FAIL', rel, s.line, '사진 id 는 ws-data(엔진 resolvePhoto)로만 — 소스에 고정하지 않는다');
    }
    if (rel.startsWith('client/src/')) {
      for (const s of strings) {
        if (PHOTO_ASSET_LITERAL_RE.test(s.text)) add('C6-IMG-SPECIES-SRC', 'FAIL', rel, s.line, '사진 asset 경로는 ws-data(PublicPhoto.asset)로만 — 클라이언트 소스에 고정하지 않는다');
      }
      for (const n of seedImportLines(code)) add('C6-IMG-SPECIES-SRC', 'FAIL', rel, n, 'client/src 는 server/seed·seed-draft 를 import 하지 않는다 — 데이터는 ws-data 로만');
      bareL.forEach((l, i) => {
        if (PHOTO_SELECT_IDENT_RE.test(l)) add('C6-IMG-SPECIES-SRC', 'FAIL', rel, i + 1, '장면 표·사진 선택은 서버(엔진 resolvePhoto) 한 곳 — 클라이언트에서 참조하지 않는다');
      });
    }
  }

  if (!self) scanClientServerSafety(rel, codeL, strings, add);
}

// B3-4 — 클라 위치·저장·쿠키·인라인 실행(client/src), 서버 쿠키 발급(server/src 비테스트). scanCode 끝에서 호출.
function scanClientServerSafety(rel, codeL, strings, add) {
  const test = isTestFile(rel);
  if (rel.startsWith('client/src/')) {
    codeL.forEach((l, i) => {
      if (GEOLOC_RE.test(l)) add('C5-GEO', 'FAIL', rel, i + 1, '위치 API(navigator.geolocation 등) 금지 — 지역은 URL 텍스트만(D14, 불변식 ⑧)');
      if (!test && !STORAGE_ALLOWED(rel) && STORAGE_RE.test(l)) add('C9-STORAGE', 'FAIL', rel, i + 1, 'localStorage·sessionStorage 는 client/src/lib/storage.ts 만');
      if (CLIENT_COOKIE_RE.test(l)) add('C9-STORAGE', 'FAIL', rel, i + 1, 'document.cookie·cookieStore 금지 — 세션은 서버 HttpOnly 쿠키만');
    });
    if (!test) {
      for (const s of strings) {
        if (JS_URL_RE.test(s.text)) add('C8-SRC-SAFE', 'FAIL', rel, s.line, 'javascript:/vbscript: URL 문자열');
        if (INLINE_HANDLER_MARKUP_RE.test(s.text)) add('C8-SRC-SAFE', 'FAIL', rel, s.line, '문자열 마크업에 on*= 인라인 핸들러');
      }
      codeL.forEach((l, i) => {
        if (SET_ON_ATTR_RE.test(l) || ON_PROP_STRING_RE.test(l)) add('C8-SRC-SAFE', 'FAIL', rel, i + 1, 'on* 핸들러를 문자열로 설정');
      });
      if (/\.[jt]sx$/.test(rel)) {
        codeL.forEach((l, i) => {
          if (JSX_ON_STRING_RE.test(l)) add('C8-SRC-SAFE', 'FAIL', rel, i + 1, 'JSX on* 핸들러에 문자열 값');
        });
      }
    }
  }
  if (rel.startsWith('server/src/') && !test) {
    codeL.forEach((l, i) => {
      if (COOKIE_EMIT_RE.test(l) && !COOKIE_EMIT_ALLOWED.has(rel)) {
        add('C9-COOKIE', 'FAIL', rel, i + 1, 'Set-Cookie 발급은 save/magic.routes.ts(ws_sid)·auth/auth.routes.ts(ws_op_rt) 만');
      }
    });
    for (const s of strings) {
      if (COOKIE_SER_RE.test(s.text) && !COOKIE_SER_ALLOWED.has(rel)) {
        add('C9-COOKIE', 'FAIL', rel, s.line, '쿠키 속성 직렬화(HttpOnly·Max-Age·SameSite)는 save/cookie.ts·auth/auth.routes.ts 만');
      }
    }
    if (COOKIE_SER_ALLOWED.has(rel)) checkCookieFlags(rel, codeL, add);
    if (COOKIE_EMIT_ALLOWED.has(rel)) {
      codeL.forEach((l, i) => {
        if (/set-cookie/i.test(l) && /\bfalse\b/.test(l)) add('C9-COOKIE', 'FAIL', rel, i + 1, 'Set-Cookie 발급에 secure=false 리터럴 — 운영 Secure 조건 무력화');
      });
    }
    if (rel === SPA_FILE) checkSpaCsp(rel, codeL, add);
  }
}

/** C9-COOKIE 플래그 — 허용 직렬화 파일의 쿠키 템플릿 줄마다 HttpOnly·SameSite(Lax|Strict)·Secure(무조건 또는 조건부). */
function checkCookieFlags(rel, codeL, add) {
  let templates = 0;
  codeL.forEach((l, i) => {
    if (!COOKIE_TEMPLATE_RE.test(l)) return;
    templates++;
    const miss = [];
    if (!COOKIE_HTTPONLY_RE.test(l)) miss.push('HttpOnly');
    if (!COOKIE_SAMESITE_RE.test(l)) miss.push('SameSite=Lax|Strict');
    if (!COOKIE_SECURE_RE.test(l) && !COOKIE_SECURE_COND_RE.test(l)) miss.push('Secure(무조건 또는 운영 조건부)');
    if (/SameSite\s*=\s*None/i.test(l)) miss.push('SameSite=None 금지');
    if (miss.length) add('C9-COOKIE', 'FAIL', rel, i + 1, `쿠키 템플릿 플래그 누락·위반: ${miss.join(', ')}`);
  });
  if (templates === 0) add('C9-COOKIE', 'FAIL', rel, null, '쿠키 템플릿(Max-Age=)을 찾지 못함 — 플래그 검사 불가(fail-closed)');
}

/** `const NAME = [ … ]` 또는 `export const NAME = [ … ].join(…)` 블록의 줄 범위(코드 기준, 0-based) — 없으면 null. */
function constBlock(codeL, name) {
  const start = codeL.findIndex((l) => new RegExp(`^\\s*(?:export\\s+)?const\\s+${name}\\b`).test(l));
  if (start < 0) return null;
  let depth = 0;
  for (let k = start; k < codeL.length; k++) {
    for (const ch of codeL[k]) {
      if (ch === '[' || ch === '(' || ch === '{') depth++;
      else if (ch === ']' || ch === ')' || ch === '}') depth--;
    }
    if (depth <= 0 && /[;\]]\s*(?:\.join\([^)]*\))?\s*;?\s*$/.test(codeL[k])) return [start, k];
  }
  return [start, codeL.length - 1];
}

/** CSP — 기본 정책 SPA_CSP(+ 펼친 상수)에 지도 호스트 0, 지도 호스트 리터럴은 VET_CSP 정의 안에만, VET_CSP 는 /vet 분기에서만. */
function checkSpaCsp(rel, codeL, add) {
  const spa = constBlock(codeL, 'SPA_CSP');
  if (!spa) {
    add('C1-SDK', 'FAIL', rel, null, 'SPA_CSP 상수를 찾지 못함 — 기본 CSP 검사 불가(fail-closed)');
    return;
  }
  const blocks = [spa];
  const spaText = codeL.slice(spa[0], spa[1] + 1).join('\n');
  for (const m of spaText.matchAll(/\.\.\.\s*([A-Za-z_$][\w$]*)/g)) {
    const b = constBlock(codeL, m[1]);
    if (b) blocks.push(b);
  }
  for (const [a, b] of blocks) {
    for (let k = a; k <= b; k++) {
      if (CSP_EXT_HOST_RE.test(codeL[k])) add('C1-SDK', 'FAIL', rel, k + 1, '기본 CSP(SPA_CSP)에 네이버·pstatic 호스트 — 지도 호스트는 VET_CSP(/vet)만(D21)');
    }
  }
  const vet = constBlock(codeL, 'VET_CSP');
  codeL.forEach((l, k) => {
    const inVet = vet && k >= vet[0] && k <= vet[1];
    if (!inVet && CSP_EXT_HOST_RE.test(l) && !blocks.some(([a, b]) => k >= a && k <= b)) {
      add('C1-SDK', 'FAIL', rel, k + 1, '지도 호스트 리터럴은 VET_CSP 정의 안에만(D21)');
    }
    if (!inVet && /\bVET_CSP\b/.test(l) && !(/['"`]\/vet['"`]/.test(l) && /['"`]\/vet\/['"`]/.test(l) && /\bSPA_CSP\b/.test(l))) {
      add('C1-SDK', 'FAIL', rel, k + 1, 'VET_CSP 는 /vet·/vet/ 분기(… ? VET_CSP : SPA_CSP)에서만 — 전 경로 적용 금지(D21)');
    }
  });
}

/** client/index.html(소스 템플릿) — on*= 속성·javascript: 값 0(C8-SRC-SAFE). */
function scanSourceHtml(rel, text, add) {
  for (const t of tags(text)) {
    for (const [k, v] of Object.entries(t.attrs)) {
      if (/^on/i.test(k)) add('C8-SRC-SAFE', 'FAIL', rel, null, `<${safeLabel(t.name)} ${safeLabel(k)}=> 인라인 핸들러`);
      if (typeof v === 'string' && /(?:javascript|vbscript):/i.test(v.replace(/[\u0000-\u0020]/g, ''))) add('C8-SRC-SAFE', 'FAIL', rel, null, `<${safeLabel(t.name)} ${safeLabel(k)}> javascript: 값`);
    }
  }
}

// ── prisma 스키마 ───────────────────────────────────────────
function scanPrisma(rel, text, ctx) {
  const { add } = ctx;
  const L = lines(stripSlashComments(text));
  let model = null;
  L.forEach((l, i) => {
    const m = /^\s*model\s+(\w+)\s*\{/.exec(l);
    if (m) {
      model = m[1];
      if (TRADE_MODELS.test(model)) add('C2-TRADE', 'FAIL', rel, i + 1, `거래·분양·결제 모델: ${safeLabel(model)}`);
      return;
    }
    if (/^\s*(enum|type|view)\s+\w+\s*\{/.test(l)) {
      model = null;
      return;
    }
    if (/^\s*\}/.test(l)) {
      model = null;
      return;
    }
    if (!model) return;
    const f = /^\s*([A-Za-z_]\w*)\s+\S/.exec(l);
    if (!f) return;
    if (PRICE_FIELD.test(f[1])) add('C2-PRICE', 'FAIL', rel, i + 1, `가격·가맹 컬럼: ${safeLabel(`${model}.${f[1]}`)}`);
    if (GEO_FIELD.test(f[1]) && model !== 'VetClinic') add('C5-GEO', 'FAIL', rel, i + 1, `좌표 컬럼은 VetClinic 만: ${safeLabel(`${model}.${f[1]}`)}`);
  });
}

// ── package.json ×3 ─────────────────────────────────────────
function scanPackage(rel, text, ctx) {
  let pkg;
  try {
    pkg = JSON.parse(stripBom(text));
  } catch {
    ctx.add('C1-LIB', 'FAIL', rel, null, 'package.json 파싱 실패(검사 불가)');
    return;
  }
  for (const sec of ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies', 'bundleDependencies']) {
    const deps = pkg?.[sec];
    if (!deps || typeof deps !== 'object') continue;
    for (const name of Array.isArray(deps) ? deps : Object.keys(deps)) {
      if (isBannedDep(name, sec, rel)) ctx.add('C1-LIB', 'FAIL', rel, null, `${sec} 에 금지 라이브러리: ${safeLabel(name)}`);
      if (name === 'jsdom' && sec !== 'devDependencies') ctx.add('C1-LIB', 'FAIL', rel, null, `jsdom 은 devDependencies 만(현재 ${sec})`);
    }
  }
}

// ── 시드 ────────────────────────────────────────────────────
const SEED_TEXT_SKIP = new Set(['id', 'url', 'sourceUrl', 'licenseUrl', 'verifiedBy', 'slug', 'accessedAt']);

function walkJson(v, path, visit) {
  if (Array.isArray(v)) v.forEach((x, i) => walkJson(x, `${path}[${i}]`, visit));
  else if (v && typeof v === 'object') {
    for (const [k, x] of Object.entries(v)) {
      visit({ kind: 'key', key: k, value: x, path: path ? `${path}.${k}` : k });
      walkJson(x, path ? `${path}.${k}` : k, visit);
    }
  } else if (typeof v === 'string') visit({ kind: 'string', value: v, path });
}

const lastKey = (path) => {
  const m = /(?:^|\.)([^.[\]]+)(?:\[\d+\])*$/.exec(path);
  return m ? m[1] : '';
};

/**
 * R6 B1(SEC-4 L-4): C4-STEM 을 FAIL 로 올리는 시드 행 — 노출 후보(승격된) 상태.
 *   reviewStatus=VERIFIED(reviewerType 무관 — AI_DRAFT 위장도 포함) · vet verification.status=VERIFIED ·
 *   후기 status=APPROVED. 그 외(DRAFT·SLOT·IN_REVIEW 등)는 WARN 유지(운영자 검토 대상).
 */
function stemFailRow(row) {
  if (!row || typeof row !== 'object' || Array.isArray(row)) return false;
  if (row.reviewStatus === 'VERIFIED') return true;
  // 301(Kenny 2026-11-22): REFERENCE 팁은 검수 없이 노출되는 별도 경로 — 상태와 무관하게 노출 후보로 본다(어간도 FAIL).
  if (row.kind === 'REFERENCE') return true;
  if (row.verification && typeof row.verification === 'object' && row.verification.status === 'VERIFIED') return true;
  return row.status === 'APPROVED';
}

/** 상품 행에서 생성 이미지 흔적(C6-IMG-AI-PRODUCT) — 사유 목록, 없으면 빈 배열. 정상 값(OWN_PHOTO 등·/assets/products/)은 통과. */
export function aiProductImageReasons(row) {
  if (!row || typeof row !== 'object' || Array.isArray(row)) return [];
  const why = [];
  const letters = (v) => (typeof v === 'string' ? v.normalize('NFKC').toUpperCase().replace(/[^A-Z]/g, '') : '');
  const lic = letters(row.imageLicense);
  if (lic === 'AI' || lic === 'AGY' || /GENERAT|CODEX|ANTIGRAVITY|SYNTH|AIIMAGE|AIART/.test(lic)) why.push(`imageLicense=${safeLabel(row.imageLicense)}`);
  if (typeof row.imageAsset === 'string' && /^\/assets\/(?:photos|items)\//.test(row.imageAsset)) why.push(`imageAsset 이 사진·품목 그림 경로(${safeLabel(row.imageAsset)})`);
  for (const k of ['promptPath', 'generatedAt', 'speciesCheck', 'asset']) {
    if (Object.prototype.hasOwnProperty.call(row, k)) why.push(`생성 기록 키 ${k}`);
  }
  return why;
}

function scanSeedFile(rel, text, ctx) {
  const { add, bw } = ctx;
  const file = basename(rel);
  let rows;
  try {
    rows = JSON.parse(stripBom(text));
  } catch {
    // 230: JSON.parse 메시지는 원문 조각을 품는다 — 숫자 위치만.
    add('C0-SEED', 'FAIL', rel, null, `시드 JSON 파싱 실패(${jsonErrorWhere(stripBom(text))})`);
    return;
  }
  if (!Array.isArray(rows)) {
    add('C0-SEED', 'FAIL', rel, null, '시드 최상위가 배열이 아니다');
    return;
  }
  rows.forEach((row, ri) => {
    const where = `${file}#${row && typeof row.id === 'string' ? safeLabel(row.id) : `[${ri}]`}`;
    walkJson(row, '', (n) => {
      if (n.kind === 'key') {
        if (GEO_KEY.test(n.key) && file !== SEED_FILES.vetClinics) add('C5-GEO', 'FAIL', rel, null, `${where} ${safeLabel(n.path)}: 좌표 키는 vet-clinics.json 만`);
        if ((n.key === 'imageAsset' || n.key === 'reviewerImage') && n.value !== null && n.value !== undefined) {
          const re = n.key === 'imageAsset' ? PRODUCT_IMAGE_ASSET_RE : REVIEWER_IMAGE_RE;
          const ok = typeof n.value === 'string' && re.test(n.value);
          if (!ok) add('C1-SEEDURL', 'FAIL', rel, null, `${where} ${safeLabel(n.path)}: /assets/(products|reviewers)/<kebab>.(webp|avif|jpg|jpeg|png) 운영자 자산만 (${safeLabel(n.value)})`);
        }
        return;
      }
      const key = lastKey(n.path);
      // C1-SEEDURL — http(s) 는 source[].url·sourceUrl 만 + photos.licenseUrl(creativecommons.org 증서 허용목록만, S1 M-3)
      const ccLicense = file === SEED_FILES.photos && n.path === 'licenseUrl' && ccLicenseOfUrl(n.value) !== null;
      // 301·312: 팁 원문 링크는 budget-tips.json references[i].url 에만, 글 사이트 허용 목록(TIP_ARTICLE_HOSTS) ∧ 글 페이지 규칙(IP 리터럴·판매처·상품 경로·제휴 쿼리 거부) 통과분만.
      //   총괄 ORDERS 11/22 18:4x: summaryCheck.sources[i](원문 대조 기록 — 같은 행 참조 URL)도 같은 규칙.
      const tipRef = file === SEED_FILES.budgetTips && /^(?:references\[\d+\]\.url|summaryCheck\.sources\[\d+\])$/.test(n.path) && tipReferenceUrlAllowed(n.value);
      // 01 plan D3: 운영자 직접 입력 판매처 링크는 curated-products.json offers[i].url 에만, 판매처 허용 호스트(OFFER_HOSTS) 통과분만.
      const offerRef = file === SEED_FILES.curatedProducts && /^offers\[\d+\]\.url$/.test(n.path) && offerUrlAllowed(n.value);
      if (/(?:https?|wss?|ftp):\/\//i.test(n.value) && !/(^|\.)source\[\d+\]\.url$/.test(n.path) && key !== 'sourceUrl' && !ccLicense && !tipRef && !offerRef) {
        add('C1-SEEDURL', 'FAIL', rel, null, `${where} ${safeLabel(n.path)}: 외부 URL 은 source[].url·sourceUrl 에만(사진 licenseUrl 은 CC 증서만)`);
      }
      // C4-BANNED — 제외: id/url/sourceUrl/source.title/verifiedBy/slug, photos.query·scene
      if (SEED_TEXT_SKIP.has(key)) return;
      if (/(^|\.)source\[\d+\]\.title$/.test(n.path)) return;
      if (file === SEED_FILES.photos && (key === 'query' || key === 'scene')) return;
      for (const h of lintText(n.value, bw)) {
        if (h.rule === 'L01') add('C4-BANNED', 'FAIL', rel, null, `${where} ${safeLabel(n.path)}: 금지어 "${safeLabel(h.term)}"`);
        else if (h.rule === 'L06') add('C4-BANNED', 'WARN', rel, null, `${where} ${safeLabel(n.path)}: 공백 제거 후 2자 금지어 "${safeLabel(h.term)}"`);
        else add('C4-STEM', stemFailRow(row) ? 'FAIL' : 'WARN', rel, null, `${where} ${safeLabel(n.path)}: 금지어 어간 "${safeLabel(h.term)}"`);
      }
    });

    // C6-IMG
    if (!row || typeof row !== 'object') return;
    // L3(R5 B3-2): SLOT 이 아닌 사진은 isPhotoUsableRow(engine isPhotoUsable 패리티)와 같은 엄격도 — READY 상태만,
    //   https + 점 있는 호스트, 출처별 호스트 허용목록·userinfo 거부(M-1), 달력상 downloadedAt, CC BY-SA 원본·카드 슬롯(L8).
    // 354(Kenny 2026-11-23): AI_GENERATED 는 생성 기록 분기(aiPhotoRowMissing) + 저장소에 프롬프트 파일·배포 파일 실재.
    if (file === SEED_FILES.photos && row.status !== 'SLOT' && row.license === PHOTO_AI_LICENSE) {
      const miss = [];
      if (!PHOTO_USABLE_STATUSES.has(row.status)) miss.push(`status(${safeLabel(row.status)})`);
      miss.push(...aiPhotoRowMissing(row));
      if (ctx.root && typeof row.promptPath === 'string' && PHOTO_PROMPT_RE.test(row.promptPath) && !existsSync(join(ctx.root, ...row.promptPath.split('/')))) {
        miss.push('promptPath(파일 없음)');
      }
      if (ctx.root && typeof row.asset === 'string' && PHOTO_ASSET_PATH_RE.test(row.asset) && !existsSync(join(ctx.root, 'client', 'public', ...row.asset.slice(1).split('/')))) {
        miss.push('asset(client/public 에 파일 없음)');
      }
      if (!miss.length && !isPhotoUsableRow(row)) miss.push('사용 가능 판정 불일치');
      if (miss.length) add('C6-IMG', 'FAIL', rel, null, `${where}: 생성 이미지 기록 누락·위반 ${miss.join(', ')}`);
    } else if (file === SEED_FILES.photos && row.status !== 'SLOT') {
      const miss = [];
      if (!PHOTO_USABLE_STATUSES.has(row.status)) miss.push(`status(${safeLabel(row.status)})`);
      if (!PHOTO_LICENSES.has(row.license)) miss.push(`license(${safeLabel(row.license)})`);
      if (row.asset !== undefined && row.asset !== null && (typeof row.asset !== 'string' || !PHOTO_ASSET_PATH_RE.test(row.asset))) miss.push('asset(/assets/(photos|items)/<kebab>.webp)');
      if (typeof row.source !== 'string' || row.source.trim() === '') miss.push('source');
      if (typeof row.sourceUrl !== 'string' || !photoSourceUrlAllowed(row.source, row.sourceUrl)) miss.push('sourceUrl(https·출처별 호스트 허용목록·userinfo 금지)');
      if (dayNumber(row.downloadedAt) === null) miss.push('downloadedAt');
      if (row.license !== 'CC0' && (typeof row.author !== 'string' || row.author.trim() === '')) miss.push('author');
      if ((row.license === 'CC_BY' || row.license === 'CC_BY_SA') && ccLicenseOfUrl(row.licenseUrl) !== row.license) miss.push('licenseUrl(CC 증서)');
      if (!ccBySaPlacementOk(row)) miss.push('CC_BY_SA 배치(원본 그대로·카드 슬롯만 — 히어로·합성 금지)');
      if (!miss.length && !isPhotoUsableRow(row)) miss.push('사용 가능 판정 불일치');
      if (miss.length) add('C6-IMG', 'FAIL', rel, null, `${where}: 사용권 기록 누락·위반 ${miss.join(', ')}`);
    }
    if (file === SEED_FILES.curatedProducts && row.imageAsset !== null && row.imageAsset !== undefined && row.imageAsset !== '') {
      if (!PRODUCT_IMAGE_LICENSES.has(row.imageLicense)) add('C6-IMG', 'FAIL', rel, null, `${where}: imageAsset 있는데 imageLicense=${safeLabel(row.imageLicense)}`);
    }
    // C6-IMG-AI-PRODUCT(354, Kenny 2026-11-23 총괄 예외): 특정 판매 상품 카드에 지어낸 상품 사진 금지 — 상품 칸은 API 상품 이미지,
    //   없으면 품목 그림 + 「예시 그림」(화면 쪽). 상품 행에 생성 사용권·생성 도구·생성 기록 키·사진/품목 그림 경로가 있으면 FAIL.
    if (file === SEED_FILES.curatedProducts) {
      const why = aiProductImageReasons(row);
      if (why.length) add('C6-IMG-AI-PRODUCT', 'FAIL', rel, null, `${where}: 상품 카드에 생성 이미지 금지 — ${why.join(', ')}`);
    }
    if (file === SEED_FILES.testimonials && row.reviewerImage !== null && row.reviewerImage !== undefined && row.reviewerImage !== '') {
      if (row.reviewerImageConsent !== true) add('C6-IMG', 'FAIL', rel, null, `${where}: reviewerImage 동의 없음`);
    }
  });
}

// ── C3-GUARDTEST ────────────────────────────────────────────
function checkGuardTests(root, add) {
  const files = walk(join(root, 'server', 'src')).filter((f) => isTestFile(relPosix(root, f)) && CODE_EXT.has(extname(f)));
  const texts = files.map((f) => readFileSync(f, 'utf8'));
  const need = [
    ['V01 ∧ AI_DRAFT', (t) => /\bV01\b/.test(t) && /AI_DRAFT/.test(t)],
    ['isVerified ∧ AI_DRAFT', (t) => /\bisVerified\b/.test(t) && /AI_DRAFT/.test(t)],
    ['isTestimonialExposable', (t) => /\bisTestimonialExposable\b/.test(t)],
  ];
  for (const [name, pred] of need) {
    if (!texts.some(pred)) add('C3-GUARDTEST', 'FAIL', 'server/src/__tests__', null, `가드 테스트 없음: ${name}`);
  }
}

// ── C7 git 추적 .env ────────────────────────────────────────
function checkTrackedEnv(root, add, notes) {
  const r = spawnSync('git', ['-C', root, 'rev-parse', '--show-toplevel'], { encoding: 'utf8' });
  if (r.status !== 0) {
    notes.push('C7 git ls-files: NOT RUN (git 저장소 아님)');
    return;
  }
  const ls = spawnSync('git', ['-C', root, 'ls-files', '-z', '--', '.'], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (ls.status !== 0) {
    notes.push('C7 git ls-files: NOT RUN (git 오류)');
    return;
  }
  for (const f of ls.stdout.split('\0').filter(Boolean)) {
    const b = f.split('/').pop();
    if (b.endsWith('.example')) continue;
    // .env · .env.local · server.env · caddy.env · prod.env.local 등(MED-1: 예전엔 점으로 시작하는 .env* 만 봤다).
    if (/^\.env(\..*)?$/.test(b) || TRACKED_ENV_RE.test(b)) add('C7-SECRET', 'FAIL', f, null, 'git 추적 중인 .env 파일');
  }
}

/** 소스 규칙 전체. @returns {{ files: number }} */
export function scanSources(root, ctx, notes) {
  const { add } = ctx;
  const files = [];
  for (const d of SCAN_DIRS) {
    const abs = join(root, ...d.split('/'));
    if (isDir(abs)) walk(abs, files);
  }
  // 루트 수준 텍스트 파일(시크릿) + package.json ×3 + 워크플로
  const extra = [];
  try {
    for (const ent of readdirSync(root, { withFileTypes: true })) {
      if (ent.isFile() && (TEXT_EXT.has(extname(ent.name)) || extname(ent.name) === '.sh' || /^Dockerfile/.test(ent.name))) extra.push(join(root, ent.name));
    }
  } catch {
    /* 루트 없음은 상위에서 처리 */
  }
  // .github 전체(워크플로·dependabot·CODEOWNERS·액션 등 — security 150 LOW-2). 루트 *.sh(docker-entrypoint.sh 등)도 위에서.
  walk(join(root, '.github'), extra);
  // 배포 구성(deploy/ — compose·Caddyfile·*.sh): 시크릿 패턴(C7)만 해당. 예시(*.example)는 아래에서 건너뛴다(값 0 은 deploy-config.test.mjs).
  walk(join(root, 'deploy'), extra);
  // docs/ 전체(운영 문서·기획·디자인 — QA152 INFO-3 ①): 시크릿 패턴(C7)만. 예시 값은 자리표시(<…>·__SET_ME__·${…})로 쓴다.
  walk(join(root, 'docs'), extra);
  for (const p of ['client/package.json', 'server/package.json', 'client/index.html', 'client/vite.config.ts']) {
    const abs = join(root, ...p.split('/'));
    if (existsSync(abs)) extra.push(abs);
  }

  let count = 0;
  for (const abs of [...files, ...extra]) {
    const rel = relPosix(root, abs);
    const ext = extname(abs);
    if (abs.endsWith('.example')) continue;
    if (DEPLOY_REAL_ENV_RE.test(rel)) add('C7-SECRET', 'FAIL', rel, null, '배포 실값 env 파일이 작업 트리에 있다 — 서버(/opt/withsmall)에만 둔다(저장소에는 *.example 만)');
    if (ext && !TEXT_EXT.has(ext) && !/^Dockerfile/.test(basename(abs)) && ext !== '.sh') continue; // 셸 스크립트는 어디서든(deploy/·.github/·루트·scripts/ — 150 LOW-2)
    let text;
    try {
      text = readFileSync(abs, 'utf8');
    } catch {
      continue;
    }
    count++;
    // C7-SECRET — 원문 줄(주석 속 키도 유출)
    const isCode = CODE_EXT.has(ext);
    const c7Max = new Map(); // 줄 → 그 줄에서 낸 가장 높은 등급(2=FAIL·1=WARN) — JSON 디코딩 단계의 중복을 거른다
    const c7Add = (sev, line, msg) => {
      add('C7-SECRET', sev, rel, line, msg);
      if (line !== null) c7Max.set(line, Math.max(c7Max.get(line) ?? 0, sev === 'FAIL' ? 2 : 1));
    };
    lines(text).forEach((l, i) => {
      for (const h of c7LineHits(l, isCode)) c7Add(h.severity, i + 1, h.message);
    });
    // 201 MED-2: JSON 은 디코딩 단계도 — 같은 줄에서 원문 검사가 같거나 높은 등급을 냈으면 다시 내지 않는다(줄 모름=null 은 항상 낸다).
    if (ext === '.json') {
      for (const h of jsonC7Hits(text) ?? []) {
        if (h.line !== null && (c7Max.get(h.line) ?? 0) >= (h.severity === 'FAIL' ? 2 : 1)) continue;
        c7Add(h.severity, h.line, h.message);
      }
    }
    if (rel.startsWith('docs/')) continue; // docs 는 C7 만(코드·시드·패키지 규칙 대상 아님)
    if (['package.json', 'client/package.json', 'server/package.json'].includes(rel)) {
      scanPackage(rel, text, ctx);
    }
    if (rel === 'client/index.html') scanSourceHtml(rel, text, add);
    if (ext === '.css' && rel.startsWith('client/src/')) scanClientCss(rel, text, add);
    if (CODE_EXT.has(ext)) scanCode(rel, text, ctx);
    else if (ext === '.prisma' && rel.startsWith('server/prisma/')) scanPrisma(rel, text, ctx);
    else if (ext === '.json' && rel.startsWith('server/seed/') && !rel.slice('server/seed/'.length).includes('/')) scanSeedFile(rel, text, { ...ctx, root });
  }
  checkGuardTests(root, add);
  checkTrackedEnv(root, add, notes);
  return { files: count };
}
