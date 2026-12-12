// 제휴처 설정 스키마 검증(1단계, 미사용) — 순수 TS, import 0.
// 설정은 승인된 링크와 준비된 공식 API 피드의 검증·정적 표시만 제어한다(CLAUDE.md 불변식 1·3·7).
// feed 가 있고 feed.enabled=true 이면 고지 승인 필드 전부 + firstOn(몰별 첫 ON 승인) 이 있어야 통과한다(feed/disclosure 는 null 허용). 문구 승인만으로는 불가.

export type LinkFormName = 'COUPANG_A' | 'ALIEXPRESS_SELECT';

/** strictOffer 면제 기존 3몰. */
const LEGACY_SHOP_IDS: readonly string[] = ['COUPANG', 'NAVER', 'ALIEXPRESS'];

export interface ShopConfig {
  shopId: string;
  displayNameKo: string;
  buttonLabelKo: string;
  offer: { enabled: boolean; hosts: string[]; requirePath: true };
  feed: {
    enabled: boolean;
    file: string;
    linkForm: LinkFormName;
    imageHosts: string[];
    imageRehost: false;
  } | null;
  disclosure: { ko: string; source: string; checkedAt: string; approvedBy: string; approvedAt: string } | null;
  firstOn: { approvedBy: string; approvedAt: string } | null;
  /** 엄격 offer 표시(없음=false). true 인 몰은 offer.enabled=true 이면 disclosure·firstOn 승인 필수. */
  strictOffer?: boolean;
}

export type ShopsValidation =
  | { ok: true; shops: ShopConfig[] }
  | { ok: false; errors: string[] };

const LINK_FORMS: readonly string[] = ['COUPANG_A', 'ALIEXPRESS_SELECT'];
const SHOP_ID_RE = /^[A-Z0-9_]{2,20}$/;
const FILE_RE = /^[a-z0-9][a-z0-9._-]*\.json$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
// 소문자 FQDN: 라벨 2개 이상, 라벨은 [a-z0-9-] (양끝 하이픈 금지), 최상위는 영문 2자 이상(IP·한 글자 TLD 거부).
const LABEL_RE = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const TLD_RE = /^[a-z]{2,24}$/;

function isObj(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function isRealDate(s: string): boolean {
  if (!DATE_RE.test(s)) return false;
  const y = Number(s.slice(0, 4));
  const m = Number(s.slice(5, 7));
  const d = Number(s.slice(8, 10));
  // 허용 연도 2000~2100 (mjs 와 같은 판정, UTC 라운드트립)
  if (y < 2000 || y > 2100) return false;
  const t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
}

export function isExactHost(h: unknown): h is string {
  if (typeof h !== 'string' || h.length === 0 || h.length > 253) return false;
  const labels = h.split('.');
  if (labels.length < 2) return false;
  for (const l of labels) if (!LABEL_RE.test(l)) return false;
  return TLD_RE.test(labels[labels.length - 1]);
}

function checkKeys(o: Record<string, unknown>, allowed: string[], where: string, errors: string[], optional: string[] = []): void {
  for (const k of Object.keys(o)) if (!allowed.includes(k) && !optional.includes(k)) errors.push(`${where}: 알 수 없는 키 "${k}"`);
  for (const k of allowed) if (!Object.hasOwn(o, k)) errors.push(`${where}: 키 "${k}" 없음`);
}

function nonEmptyStr(v: unknown): v is string {
  return typeof v === 'string' && v.trim().length > 0;
}

function checkFile(f: unknown): string | null {
  if (typeof f !== 'string' || f.length === 0) return '문자열이어야 함';
  if (/[/\\]/.test(f)) return '경로 구분자 금지';
  if (f.includes('..')) return '".." 금지';
  if (/^[A-Za-z]:/.test(f)) return '드라이브 경로 금지';
  if (f.startsWith('.') || /[\s\0:]/.test(f)) return '허용되지 않는 문자';
  if (!FILE_RE.test(f)) return '소문자 ASCII 파일명(a-z0-9._-, .json)만';
  return null;
}

function checkHosts(v: unknown, where: string, errors: string[]): string[] {
  if (!Array.isArray(v)) {
    errors.push(`${where}: 배열이어야 함`);
    return [];
  }
  const out: string[] = [];
  for (const h of v) {
    if (!isExactHost(h)) errors.push(`${where}: 정확한 소문자 FQDN 이 아님 (${JSON.stringify(h)})`);
    else out.push(h);
  }
  return out;
}

export function validateShopsConfig(input: unknown): ShopsValidation {
  const errors: string[] = [];
  if (!isObj(input)) return { ok: false, errors: ['최상위는 객체여야 함'] };
  checkKeys(input, ['version', 'shops'], '최상위', errors);
  if (input.version !== 1) errors.push('version 은 1 이어야 함');
  if (!Array.isArray(input.shops)) {
    errors.push('shops 는 배열이어야 함');
    return { ok: false, errors };
  }
  const shops: ShopConfig[] = [];
  const seenIds = new Set<string>();
  const seenFiles = new Set<string>();
  const hostOwner = new Map<string, string>();

  input.shops.forEach((raw, i) => {
    const w = `shops[${i}]`;
    if (!isObj(raw)) {
      errors.push(`${w}: 객체여야 함`);
      return;
    }
    const before = errors.length;
    checkKeys(raw, ['shopId', 'displayNameKo', 'buttonLabelKo', 'offer', 'feed', 'disclosure', 'firstOn'], w, errors, ['strictOffer']);
    if (Object.hasOwn(raw, 'strictOffer') && typeof raw.strictOffer !== 'boolean') errors.push(`${w}.strictOffer: boolean`);
    const shopId = raw.shopId;
    if (typeof shopId !== 'string' || !SHOP_ID_RE.test(shopId)) errors.push(`${w}.shopId: 대문자 A-Z0-9_ 2~20자`);
    else if (seenIds.has(shopId)) errors.push(`${w}.shopId: 중복 "${shopId}"`);
    else seenIds.add(shopId);
    if (!nonEmptyStr(raw.displayNameKo)) errors.push(`${w}.displayNameKo: 비어 있음`);
    if (!nonEmptyStr(raw.buttonLabelKo)) errors.push(`${w}.buttonLabelKo: 비어 있음`);

    const claim = (host: string, use: string, where: string) => {
      const key = `${String(shopId)}:${use}`;
      const prev = hostOwner.get(host);
      if (prev !== undefined) errors.push(`${where}: 호스트 중복 "${host}" (${prev} 와 ${key})`);
      else hostOwner.set(host, key);
    };

    let feedEnabled = false;
    let offerEnabled = false;

    const offer = raw.offer;
    if (!isObj(offer)) errors.push(`${w}.offer: 객체여야 함`);
    else {
      checkKeys(offer, ['enabled', 'hosts', 'requirePath'], `${w}.offer`, errors);
      if (typeof offer.enabled !== 'boolean') errors.push(`${w}.offer.enabled: boolean`);
      else offerEnabled = offer.enabled;
      if (offer.requirePath !== true) errors.push(`${w}.offer.requirePath: true 로 고정`);
      for (const h of checkHosts(offer.hosts, `${w}.offer.hosts`, errors)) claim(h, 'offer', `${w}.offer.hosts`);
    }

    const feed = raw.feed;
    if (feed === null) {
      // 피드 없는 몰(예: NAVER): 피드 검사 생략
    } else if (!isObj(feed)) errors.push(`${w}.feed: 객체 또는 null`);
    else {
      checkKeys(feed, ['enabled', 'file', 'linkForm', 'imageHosts', 'imageRehost'], `${w}.feed`, errors);
      if (typeof feed.enabled !== 'boolean') errors.push(`${w}.feed.enabled: boolean`);
      else feedEnabled = feed.enabled;
      const fe = checkFile(feed.file);
      if (fe) errors.push(`${w}.feed.file: ${fe}`);
      else if (seenFiles.has((feed.file as string).toLowerCase())) errors.push(`${w}.feed.file: 중복 "${String(feed.file)}"`);
      else seenFiles.add((feed.file as string).toLowerCase());
      if (typeof feed.linkForm !== 'string' || !LINK_FORMS.includes(feed.linkForm))
        errors.push(`${w}.feed.linkForm: 코드 고정 이름(${LINK_FORMS.join('|')}) 중 하나`);
      if (feed.imageRehost !== false) errors.push(`${w}.feed.imageRehost: false 로 고정`);
      for (const h of checkHosts(feed.imageHosts, `${w}.feed.imageHosts`, errors))
        claim(h, 'feedImage', `${w}.feed.imageHosts`);
    }

    const disc = raw.disclosure;
    let discOk = false;
    if (disc === null) {
      // 제휴 고지 없는 몰
    } else if (!isObj(disc)) errors.push(`${w}.disclosure: 객체 또는 null`);
    else {
      checkKeys(disc, ['ko', 'source', 'checkedAt', 'approvedBy', 'approvedAt'], `${w}.disclosure`, errors);
      if (!nonEmptyStr(disc.ko)) errors.push(`${w}.disclosure.ko: 비어 있음`);
      if (!nonEmptyStr(disc.source)) errors.push(`${w}.disclosure.source: 비어 있음`);
      if (typeof disc.checkedAt !== 'string' || (disc.checkedAt !== '' && !isRealDate(disc.checkedAt)))
        errors.push(`${w}.disclosure.checkedAt: YYYY-MM-DD 또는 빈 문자열`);
      if (typeof disc.approvedBy !== 'string') errors.push(`${w}.disclosure.approvedBy: 문자열`);
      if (typeof disc.approvedAt !== 'string' || (disc.approvedAt !== '' && !isRealDate(disc.approvedAt)))
        errors.push(`${w}.disclosure.approvedAt: YYYY-MM-DD 또는 빈 문자열`);
      discOk =
        nonEmptyStr(disc.ko) &&
        nonEmptyStr(disc.source) &&
        typeof disc.checkedAt === 'string' &&
        isRealDate(disc.checkedAt) &&
        nonEmptyStr(disc.approvedBy) &&
        typeof disc.approvedAt === 'string' &&
        isRealDate(disc.approvedAt);
    }

    const first = raw.firstOn;
    let firstOk = false;
    if (first !== null) {
      if (!isObj(first)) errors.push(`${w}.firstOn: 객체 또는 null`);
      else {
        checkKeys(first, ['approvedBy', 'approvedAt'], `${w}.firstOn`, errors);
        if (!nonEmptyStr(first.approvedBy)) errors.push(`${w}.firstOn.approvedBy: 비어 있음`);
        if (typeof first.approvedAt !== 'string' || !isRealDate(first.approvedAt))
          errors.push(`${w}.firstOn.approvedAt: YYYY-MM-DD`);
        firstOk = nonEmptyStr(first.approvedBy) && typeof first.approvedAt === 'string' && isRealDate(first.approvedAt);
      }
    }

    // 첫 ON 승인 요구는 feed 가 있고 feed.enabled=true 일 때만. offer.enabled 는 승인 요구 없음.
    if (feedEnabled) {
      if (!discOk) errors.push(`${w}: feed.enabled 이면 disclosure 승인 필드(approvedBy·approvedAt 포함)가 모두 있어야 함`);
      if (!firstOk) errors.push(`${w}: feed.enabled 이면 firstOn(몰별 첫 ON 승인)이 있어야 함 — 문구 승인만으로는 통과 불가`);
    }

    // 신규 몰은 strictOffer=true 필수 — 기존 3몰만 예외(12/12 총괄 14:2x).
    if (typeof shopId === 'string' && !LEGACY_SHOP_IDS.includes(shopId) && raw.strictOffer !== true) errors.push(`${w}: 신규 몰("${shopId}")은 strictOffer=true 필수(기존 COUPANG·NAVER·ALIEXPRESS 만 예외)`);

    // 엄격 offer 몰: offer.enabled=true 이면 feed 와 무관하게 고지 승인 + 몰별 첫 ON 승인 필수(12/12 총괄 14:2x 결정).
    if (raw.strictOffer === true && offerEnabled) {
      if (!discOk) errors.push(`${w}: strictOffer 몰은 offer.enabled 이면 disclosure 승인 필드(checkedAt·approvedBy·approvedAt 포함)가 모두 있어야 함`);
      if (!firstOk) errors.push(`${w}: strictOffer 몰은 offer.enabled 이면 firstOn(몰별 첫 ON 승인)이 있어야 함`);
    }

    if (errors.length === before) shops.push(raw as unknown as ShopConfig);
  });

  return errors.length === 0 ? { ok: true, shops } : { ok: false, errors };
}

// 승인 해시 고정용 정규 문자열(해시 계산은 하지 않음). mjs shopsDigestInput 과 바이트 동일해야 한다.
// 줄: `몰|shop`(몰 존재) · `몰|strictOffer|true|false`(없음=false 로 정규화) · `몰|feed|null` 또는 `몰|feed|<linkForm>|<file>` · `몰|offer|호스트` · `몰|feedImage|호스트`. 정렬 후 \n 결합.
export function hostBindingDigestInput(shops: ShopConfig[]): string {
  const lines: string[] = [];
  for (const s of shops) {
    lines.push(`${s.shopId}|shop`);
    lines.push(`${s.shopId}|strictOffer|${s.strictOffer === true}`);
    lines.push(s.feed ? `${s.shopId}|feed|${s.feed.linkForm}|${s.feed.file}` : `${s.shopId}|feed|null`);
    for (const h of s.offer.hosts) lines.push(`${s.shopId}|offer|${h}`);
    if (s.feed) for (const h of s.feed.imageHosts) lines.push(`${s.shopId}|feedImage|${h}`);
  }
  lines.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  return lines.join('\n');
}
