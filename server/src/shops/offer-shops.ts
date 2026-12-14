// 게이트 판매처(strictOffer 몰, 예: TEMU)의 offer 노출 승인 판정 — 설정(affiliate-shops.json) → 켜진 몰 집합.
//   엔진(순수)은 파일을 읽지 않는다. 여기(엔진 밖)가 설정을 읽고 검증해 결과(shops·disclosures)만 resolveSetPicks 인자로 넘긴다.
//   fail-closed: 읽기 실패·JSON 오류·validateShopsConfig 실패 → 빈 집합(모든 게이트 몰 숨김). 네트워크 0.
//   켜짐 조건(몰마다 전부): offer.enabled=true ∧ offer.hosts == OFFER_HOSTS[몰] ∧ disclosure(ko·source·checkedAt·approvedBy·approvedAt) 모두 비어 있지 않음 ∧ firstOn(approvedBy·approvedAt).
//   ALIEXPRESS 는 같은 조건을 채우면 제휴 링크(s.click) 토큰 ALI_AFFILIATE_GATE 를 켠다(일반 상품 주소는 게이트 없음).
//   원문 중복 키는 여기서 거부(독립 구현). 승인 해시(scripts/lib/rules-affiliate.mjs shopsProblems)는 빌드 경계상 부르지 않는다 — compliance-scan C10-AFF-SHOPS 가 CI 에서 본다.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ALI_AFFILIATE_GATE, GATED_OFFER_SHOPS, OFFER_HOSTS } from '../engine/index.js';
import { lintText } from '../seed/lint.js';
import { validateShopsConfig } from './shops-schema.js';

export interface EnabledOfferShops {
  /** 승인 완비로 켜진 게이트 판매처 id(엔진 enabledOfferShops 입력). */
  shops: string[];
  /** 켜진 몰 → disclosure.ko(화면 고지 한 줄). */
  disclosures: Record<string, string>;
  /** 읽기·검증 실패 사유(없으면 null). 실패해도 shops 는 빈 배열. */
  problem: string | null;
}

export const DEFAULT_SHOPS_FILE = resolve(fileURLToPath(new URL('.', import.meta.url)), '..', '..', 'affiliate', 'affiliate-shops.json');

const none = (problem: string | null): EnabledOfferShops => ({ shops: [], disclosures: {}, problem });
const filled = (v: unknown): v is string => typeof v === 'string' && v.trim() !== '';

/** 파싱된 설정에서 켜진 게이트 몰 집합. */
export function enabledOfferShopsFrom(input: unknown): EnabledOfferShops {
  const v = validateShopsConfig(input);
  if (!v.ok) return none(`affiliate-shops 검증 실패: ${v.errors[0] ?? ''}`);
  const shops: string[] = [];
  const disclosures: Record<string, string> = {};
  for (const s of v.shops) {
    // ALIEXPRESS 는 몰 자체가 아니라 제휴 링크(s.click)만 게이트한다 — 켜지면 토큰(ALI_AFFILIATE_GATE)을 싣는다.
    const id = s.shopId === 'ALIEXPRESS' ? ALI_AFFILIATE_GATE : s.shopId;
    if (id === s.shopId && !(GATED_OFFER_SHOPS as readonly string[]).includes(s.shopId)) continue;
    if (!s.offer.enabled) continue;
    const want = (OFFER_HOSTS as Record<string, readonly string[]>)[s.shopId] ?? [];
    const got = [...s.offer.hosts].sort();
    if (got.length !== want.length || ![...want].sort().every((h, i) => h === got[i])) continue; // 호스트가 엔진 허용과 다르면 숨김
    const d = s.disclosure;
    if (!d || !filled(d.ko) || !filled(d.source) || !filled(d.checkedAt) || !filled(d.approvedBy) || !filled(d.approvedAt)) continue;
    const f = s.firstOn;
    if (!f || !filled(f.approvedBy) || !filled(f.approvedAt)) continue;
    if (lintText(d.ko).length > 0) continue; // 고지 문안도 콘텐츠 린트 금지어(불변식 5) — 위반이면 그 몰만 숨김
    shops.push(id);
    disclosures[id] = d.ko;
  }
  return { shops, disclosures, problem: null };
}

/**
 * 원문 중복 키(같은 객체 안 같은 키 두 번) — JSON.parse 가 앞 값을 숨긴다. scripts/lib/rules-affiliate.mjs jsonDuplicateKeys 와 같은 판정의 서버 독립 구현.
 */
export function jsonDuplicateKeys(raw: string): string[] {
  const out: string[] = [];
  const stack: Array<{ obj: boolean; keys: Set<string>; wantKey: boolean }> = [];
  for (let i = 0; i < raw.length; i++) {
    const c = raw[i];
    if (c === '"') {
      let k = i + 1;
      while (k < raw.length && raw[k] !== '"') k += raw[k] === '\\' ? 2 : 1;
      const top = stack[stack.length - 1];
      if (top && top.obj && top.wantKey) {
        let key: string;
        try {
          key = JSON.parse(raw.slice(i, k + 1)) as string;
        } catch {
          key = raw.slice(i + 1, k);
        }
        if (top.keys.has(key)) out.push(key);
        top.keys.add(key);
        top.wantKey = false;
      }
      i = k;
    } else if (c === '{') stack.push({ obj: true, keys: new Set(), wantKey: true });
    else if (c === '[') stack.push({ obj: false, keys: new Set(), wantKey: false });
    else if (c === '}' || c === ']') stack.pop();
    else if (c === ',') {
      const top = stack[stack.length - 1];
      if (top && top.obj) top.wantKey = true;
    }
  }
  return out;
}

/** 설정 파일을 읽어 판정. read 주입(시험·실패 주입용) 기본 = 디스크. */
export function loadEnabledOfferShops(read: () => string = () => readFileSync(DEFAULT_SHOPS_FILE, 'utf8')): EnabledOfferShops {
  let parsed: unknown;
  try {
    const raw = read();
    parsed = JSON.parse(raw);
    const dups = jsonDuplicateKeys(raw);
    if (dups.length > 0) return none(`affiliate-shops 원문 중복 키(${[...new Set(dups)].join(', ')})`);
  } catch (e) {
    return none(`affiliate-shops 읽기 실패: ${(e as Error).message}`);
  }
  return enabledOfferShopsFrom(parsed);
}
