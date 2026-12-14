// IP 리미터(express-rate-limit, 프로세스 메모리 창 — IP 는 영속하지 않는다).
//   createApp 마다 makeAppLimiters() 로 새 인스턴스를 만든다(앱 간 카운터 공유 없음 — 테스트·다중 앱 안전).
//   test env 기본은 꺼짐(패스스루) — 빠른 다수 요청 테스트 보호. 리미터 자체 테스트는 enabled=true 로 켠다.
//   (R5 B1-4: Outget 잔재 search·submit·report 리미터 삭제, magic·save·reaction·vetReport 추가.)
//   IP 키 = express-rate-limit 의 ipKeyGenerator: IPv4 그대로, IPv6 는 /56 접두(R6 B3, SEC-4 L-3 — 가정용 위임 단위가 흔히 /56 이라 한 가입자가
//   /64 여러 개를 돌려 쓰는 우회 차단), IPv4-mapped 는 IPv4. 키는 프로세스 메모리 창에만 있다(영속 0).
//   req.ip 는 app.ts 의 'trust proxy' 정수 홉 수(TRUST_PROXY, 기본 0)로 정해진다(SEC-3 M-2).
import type { Request, RequestHandler } from 'express';
import { ipKeyGenerator, rateLimit } from 'express-rate-limit';

/** IPv6 리미터 접두 길이(비트). */
export const IPV6_LIMIT_PREFIX = 56;

/** 리미터 키: IPv4 원문, IPv4-mapped IPv6 → IPv4, IPv6 → /56 접두, 없음 → 'unknown', 이상값 → 원문. */
export function ipKey(ip: string | undefined): string {
  return ip ? ipKeyGenerator(ip, IPV6_LIMIT_PREFIX) : 'unknown';
}

// 라이브러리 검증(ERR_ERL_KEY_GEN_IPV6)이 함수 본문에서 ipKeyGenerator 호출을 찾으므로 ipKey 로 감싸지 않는다.
const keyGenerator = (req: Request): string => (req.ip ? ipKeyGenerator(req.ip, IPV6_LIMIT_PREFIX) : 'unknown');

const MINUTE = 60 * 1000;

export interface LimitSpec {
  windowMs: number;
  limit: number;
}

export const LIMITS = {
  /** 운영자 로그인·refresh — 자격증명 대입 완화. */
  auth: { windowMs: MINUTE, limit: 10 },
  /** /api 변경 메서드 공통 상한. */
  write: { windowMs: MINUTE, limit: 60 },
  /** 매직링크 요청(C-R5-2: IP 5/15분). 이메일별 3/시간은 magic.routes 의 EmailThrottle. */
  magic: { windowMs: 15 * MINUTE, limit: 5 },
  /** 매직링크 verify — 토큰 대입 완화(32B 난수라 실익은 낮지만 비용 상한). */
  magicVerify: { windowMs: 15 * MINUTE, limit: 20 },
  /** PUT /api/save — 클라 2s 디바운스 = 탭당 ≤30/분. */
  save: { windowMs: MINUTE, limit: 30 },
  /** 반응(C-R5-3: 분당 20/IP). */
  reaction: { windowMs: MINUTE, limit: 20 },
  /** 병원 제보(C-R5-4: IP 5/시간). */
  vetReport: { windowMs: 60 * MINUTE, limit: 5 },
  /** 가벼운 읽기(SEC-3 L-7): GET /api/reactions/counts·/api/save·/auth/session. */
  read: { windowMs: MINUTE, limit: 120 },
  /** 익명 이벤트(PRD US-018) — 기존 makeEventsLimiter 기본값과 같다. */
  events: { windowMs: MINUTE, limit: 30 },
  /** 병원·샵 지역검색 프록시(K6) — 외부 API 쿼터 보호, IP 당 분당 20. */
  vetSearch: { windowMs: MINUTE, limit: 20 },
} as const satisfies Record<string, LimitSpec>;

export type LimiterName = keyof typeof LIMITS;
export type AppLimiters = Record<LimiterName, RequestHandler>;

const passthrough: RequestHandler = (_req, _res, next) => {
  next();
};

/** 초과 시 429 {error:'rate_limited'}(본문 동일 — 계정·대상 존재 여부 비노출). */
export function makeLimiter(spec: LimitSpec, enabled: boolean): RequestHandler {
  if (!enabled) return passthrough;
  return rateLimit({
    windowMs: spec.windowMs,
    limit: spec.limit,
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator,
    handler(_req, res) {
      res.status(429).json({ error: 'rate_limited' });
    },
  });
}

export function makeAppLimiters(enabled: boolean = process.env.NODE_ENV !== 'test'): AppLimiters {
  const out = {} as AppLimiters;
  for (const name of Object.keys(LIMITS) as LimiterName[]) out[name] = makeLimiter(LIMITS[name], enabled);
  return out;
}
