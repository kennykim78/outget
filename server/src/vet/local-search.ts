// GET /api/vet/search?q=<시군구 텍스트>&kind=hospital|shop — 네이버 오픈API 지역검색 프록시(K6, Kenny 승인 12/11).
//   불변식 8: 입력(q)은 DB·파일·캐시·로그 어디에도 남기지 않는다(응답 Cache-Control: no-store, 이 파일에 로그 호출 0).
//   불변식 1: 외부 호출은 공식 오픈API(openapi.naver.com) 한 곳, 이 파일 하나만(scripts/lib/rules-source.mjs FETCH_HOST_ALLOW).
//     본문·이미지 수집 0, 응답에서 사실 필드(이름·주소·전화·링크)만 골라 최대 5건. 좌표(mapx·mapy)는 버린다.
//   불변식 5: 「진료 가능」「추천」 등 판단 문구 0 — 사실 필드만.
//   키: 환경변수 NAVER_SEARCH_CLIENT_ID · NAVER_SEARCH_CLIENT_SECRET(값은 읽어 헤더에만 쓰고 출력·기록 0). 없으면 호출 0, {enabled:false}.
import { Router, type RequestHandler } from 'express';
import { naverMapSearchUrl } from '../engine/links.js';

export const NAVER_SEARCH_ID_ENV = 'NAVER_SEARCH_CLIENT_ID';
export const NAVER_SEARCH_SECRET_ENV = 'NAVER_SEARCH_CLIENT_SECRET';
export const VET_SEARCH_MAX_Q = 30;
export const VET_SEARCH_MAX_RESULTS = 5;
const Q_RE = /^[가-힣ㄱ-ㅎㅏ-ㅣA-Za-z0-9 ]+$/;
const ENDPOINT = 'https://openapi.naver.com/v1/search/local.json';
const TIMEOUT_MS = 3000;

export type VetSearchKind = 'hospital' | 'shop';
/** 검색어 접미(지역 뒤) — 클라 딥링크 검색어와 같은 뜻. */
const KIND_SUFFIX: Record<VetSearchKind, string> = { hospital: '특수동물병원', shop: '소동물 용품점' };

export interface VetSearchItem {
  name: string;
  address: string;
  roadAddress: string;
  tel?: string;
  link?: string;
  mapUrl: string;
}

/** 네이버 지역검색 원 항목(필요 필드만). */
export interface RawLocalItem {
  title?: unknown;
  link?: unknown;
  telephone?: unknown;
  address?: unknown;
  roadAddress?: unknown;
}

/** 주입 지점: 시험은 가짜로 바꾼다(네트워크 0). 구현은 query 문자열만 받고 원 항목 배열을 돌려준다. */
export interface VetSearchTransport {
  search(query: string): Promise<RawLocalItem[]>;
}

/** 실호출 transport. 키 값은 헤더에만 쓴다. */
export class NaverLocalTransport implements VetSearchTransport {
  readonly #id: string;
  readonly #secret: string;
  readonly #fetch: typeof fetch;
  constructor(id: string, secret: string, fetchImpl: typeof fetch = fetch) {
    this.#id = id;
    this.#secret = secret;
    this.#fetch = fetchImpl;
  }
  async search(query: string): Promise<RawLocalItem[]> {
    const url = `${ENDPOINT}?query=${encodeURIComponent(query)}&display=${VET_SEARCH_MAX_RESULTS}&sort=comment`;
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), TIMEOUT_MS);
    try {
      const res = await this.#fetch(url, {
        headers: { 'X-Naver-Client-Id': this.#id, 'X-Naver-Client-Secret': this.#secret },
        signal: ctl.signal,
      });
      if (!res.ok) throw new Error(`upstream ${res.status}`);
      const body = (await res.json()) as { items?: unknown };
      return Array.isArray(body.items) ? (body.items as RawLocalItem[]) : [];
    } finally {
      clearTimeout(timer);
    }
  }
}

/** 키 이름 2개가 모두 비어 있지 않으면 실 transport, 아니면 null(= 비활성). 값은 어디에도 내보내지 않는다. */
export function transportFromEnv(env: NodeJS.ProcessEnv = process.env): VetSearchTransport | null {
  const id = env[NAVER_SEARCH_ID_ENV];
  const secret = env[NAVER_SEARCH_SECRET_ENV];
  if (!id || !secret || id.trim() === '' || secret.trim() === '') return null;
  return new NaverLocalTransport(id.trim(), secret.trim());
}

const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const stripTags = (s: string): string => s.replace(/<[^>]*>/g, '').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').trim();

/** 원 항목 → 사실 필드만(제목 태그 제거, http(s) 링크만, 전화·링크 없으면 생략). */
export function mapItem(raw: RawLocalItem): VetSearchItem | null {
  if (!raw || typeof raw !== 'object') return null;
  const name = stripTags(str(raw.title));
  if (!name) return null;
  const address = stripTags(str(raw.address));
  const roadAddress = stripTags(str(raw.roadAddress));
  const out: VetSearchItem = { name, address, roadAddress, mapUrl: naverMapSearchUrl(`${name} ${roadAddress || address}`.trim()) };
  const tel = stripTags(str(raw.telephone));
  if (tel) out.tel = tel;
  const link = str(raw.link).trim();
  if (/^https?:\/\/[^\s]+$/i.test(link)) out.link = link;
  return out;
}

export interface VetSearchOptions {
  /** undefined = env 에서 해석(키 없으면 비활성), null = 강제 비활성, 객체 = 주입. */
  transport?: VetSearchTransport | null;
  limiter?: RequestHandler;
}

export function makeVetSearchRouter(opts: VetSearchOptions = {}): Router {
  const router = Router();
  const transport = opts.transport === undefined ? transportFromEnv() : opts.transport;
  if (opts.limiter) router.use(opts.limiter);

  router.get('/', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const kindRaw = req.query.kind;
    const kind: VetSearchKind | null = kindRaw === undefined ? 'hospital' : kindRaw === 'hospital' || kindRaw === 'shop' ? kindRaw : null;
    const q = req.query.q;
    if (kind === null || typeof q !== 'string') {
      res.status(400).json({ error: 'invalid_query' });
      return;
    }
    const text = q.trim().replace(/\s+/g, ' ');
    if (text.length < 1 || text.length > VET_SEARCH_MAX_Q || !Q_RE.test(text)) {
      res.status(400).json({ error: 'invalid_query' });
      return;
    }
    if (!transport) {
      res.status(200).json({ enabled: false });
      return;
    }
    try {
      const raw = await transport.search(`${text} ${KIND_SUFFIX[kind]}`);
      const results: VetSearchItem[] = [];
      for (const r of raw) {
        const m = mapItem(r);
        if (m) results.push(m);
        if (results.length >= VET_SEARCH_MAX_RESULTS) break;
      }
      res.status(200).json({ enabled: true, results });
    } catch {
      res.status(502).json({ error: 'upstream_failed' });
    }
  });

  return router;
}
