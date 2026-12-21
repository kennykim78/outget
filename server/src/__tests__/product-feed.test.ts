// 362 N3 — 상품 피드 로더·게이트·순수 시각 함수 시험. 실호출·키 0(손으로 만든 픽스처만).
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  DEFAULT_PRODUCT_FEED_DIR,
  feedGeneratedAt,
  feedRowsOf,
  loadProductFeeds,
  parseProductFeed,
  parseProductFeedText,
  productFeedGate,
} from '../prerender/product-feed.js';
import {
  FEED_PROVIDER_ORDER,
  compareFeedRows,
  feedDeadlines,
  feedPriceText,
  feedStage,
  parseFeedInstant,
  seoulDate,
  seoulIso,
} from '../engine/feed-types.js';
import { FEED_ALI_CODE_MAX, FEED_ALI_URL_MAX, FEED_IMAGE_HOSTS, FEED_LINK_RE } from '../engine/providers.js';

const GEN = '2026-11-23T09:12:00+09:00';

function row(over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    animalTypeId: 'hamster-golden',
    supplyItemId: 'wheel',
    keyword: '골든햄스터 쳇바퀴',
    rank: 1,
    title: '햄스터 쳇바퀴 30cm 통면',
    url: 'https://s.click.aliexpress.com/e/_AbCd1234',
    imageUrl: 'https://ae01.alicdn.com/kf/X1.jpg',
    price: { amount: 12900, currency: 'KRW' },
    fetchedAt: '2026-11-23T09:12:03+09:00',
    ...over,
  };
}

function ali(over: Record<string, unknown> = {}, rows: unknown[] = [row()]): Record<string, unknown> {
  return {
    v: 1,
    provider: 'ALIEXPRESS',
    source: 'OFFICIAL_API',
    api: { method: 'aliexpress.affiliate.product.query', sort: 'LAST_VOLUME_DESC' },
    terms: { checkedAt: '2026-11-23', displayFields: ['title', 'url', 'imageUrl', 'price'] },
    generatedAt: GEN,
    rows,
    ...over,
  };
}

const EMPTY_COUPANG =
  '{"v":1,"provider":"COUPANG","source":"OFFICIAL_API","api":{"method":null,"sort":null},"terms":{"checkedAt":null,"displayFields":[]},"generatedAt":null,"rows":[]}';

describe('parseProductFeed — 통과', () => {
  it('정상 알리 피드', () => {
    const f = parseProductFeed(ali(), 'ALIEXPRESS');
    expect(f.rows).toHaveLength(1);
    expect(feedRowsOf([f])[0].provider).toBe('ALIEXPRESS');
  });
  it('빈 쿠팡 파일(353 §2 원문) 통과', () => {
    expect(parseProductFeedText(EMPTY_COUPANG, 'COUPANG').rows).toEqual([]);
  });
  it('저장소의 피드 2파일 통과(쿠팡 빈 파일 · 알리 행 있음)', () => {
    const files = loadProductFeeds((name) => readFileSync(join(DEFAULT_PRODUCT_FEED_DIR, name), 'utf8'), Date.now());
    expect(files.map((f) => f.provider)).toEqual(['COUPANG', 'ALIEXPRESS']);
    expect(files[0]!.rows.length).toBe(0);
    expect(files[1]!.rows.length).toBeGreaterThan(0);
    expect(feedGeneratedAt(files)).toBe(files[1]!.generatedAt);
  });
  it('imageUrl·price null 허용', () => {
    expect(() => parseProductFeed(ali({}, [row({ imageUrl: null, price: null })]), 'ALIEXPRESS')).not.toThrow();
  });
});

describe('parseProductFeed — throw', () => {
  const bad: Array<[string, unknown]> = [
    ['최상위 초과 키', ali({ extra: 1 })],
    ['행 초과 키 productId', ali({}, [{ ...row(), productId: 'x' }])],
    ['행 초과 키 commission', ali({}, [{ ...row(), commission: 0.05 }])],
    ['행 초과 키 rating', ali({}, [{ ...row(), rating: 4.9 }])],
    ['행 초과 키 salesVolume', ali({}, [{ ...row(), salesVolume: 999 }])],
    ['행 누락 키', ali({}, [Object.fromEntries(Object.entries(row()).filter(([k]) => k !== 'fetchedAt'))])],
    ['provider 불일치', ali({ provider: 'COUPANG' })],
    ['source', ali({ source: 'CRAWL' })],
    ['http url', ali({}, [row({ url: 'http://s.click.aliexpress.com/e/_AbCd1234' })])],
    ['다른 링크 형태', ali({}, [row({ url: 'https://www.aliexpress.com/item/1.html' })])],
    ['허용 밖 이미지 호스트', ali({}, [row({ imageUrl: 'https://evil.example.com/a.jpg' })])],
    ['이미지 하위 호스트 흉내', ali({}, [row({ imageUrl: 'https://ae01.alicdn.com.evil.com/a.jpg' })])],
    ['http 이미지', ali({}, [row({ imageUrl: 'http://ae01.alicdn.com/kf/X1.jpg' })])],
    ['rows 있는데 generatedAt null', ali({ generatedAt: null })],
    ['generatedAt 형식', ali({ generatedAt: '2026-11-23' })],
    ['rows 있는데 checkedAt null', ali({ terms: { checkedAt: null, displayFields: ['title', 'url', 'imageUrl', 'price'] } })],
    ['price 선언 없이 가격', ali({ terms: { checkedAt: '2026-11-23', displayFields: ['title', 'url', 'imageUrl'] } })],
    ['비 KRW', ali({}, [row({ price: { amount: 10, currency: 'USD' } })])],
    ['가격 소수', ali({}, [row({ price: { amount: 10.5, currency: 'KRW' } })])],
    ['rank 중복', ali({}, [row(), row({ rank: 1 })])],
    ['rank 범위', ali({}, [row({ rank: 201 })])],
    ['fetchedAt 이 generatedAt+1h 뒤', ali({}, [row({ fetchedAt: '2026-11-23T11:12:04+09:00' })])],
    ['키워드 공백', ali({}, [row({ keyword: ' 골든 ' })])],
    ['제목 꺾쇠', ali({}, [row({ title: '<b>쳇바퀴</b>' })])],
    ['displayFields 모르는 값', ali({ terms: { checkedAt: '2026-11-23', displayFields: ['title', 'url', 'sales'] } })],
  ];
  it.each(bad)('%s', (_n, json) => {
    expect(() => parseProductFeed(json, 'ALIEXPRESS')).toThrow(/product-feed/);
  });

  it('금지 키(__proto__)', () => {
    expect(() => parseProductFeedText('{"__proto__":{"x":1},"v":1}', 'ALIEXPRESS')).toThrow(/금지 키/);
  });
  it('원문 중복 키', () => {
    const t = JSON.stringify(ali()).replace('"v":1', '"v":1,"v":1');
    expect(() => parseProductFeedText(t, 'ALIEXPRESS')).toThrow(/중복 키/);
  });
  it('BOM·JSON 아님', () => {
    expect(() => parseProductFeedText(`\uFEFF${EMPTY_COUPANG}`, 'COUPANG')).toThrow(/BOM/);
    expect(() => parseProductFeedText('{', 'COUPANG')).toThrow(/JSON 아님/);
  });
  it('오류 메시지에 제목·URL 값 없음', () => {
    try {
      parseProductFeed(ali({}, [row({ url: 'http://secret.example/abc' })]), 'ALIEXPRESS');
    } catch (e) {
      expect((e as Error).message).not.toMatch(/secret|쳇바퀴/);
    }
  });
  it('파일 상한 200(전체 상품 목록) — 타입·품목당 11행 통과', () => {
    const rows = Array.from({ length: 11 }, (_, i) => row({ rank: i + 1 }));
    expect(() => parseProductFeed(ali({}, rows), 'ALIEXPRESS')).not.toThrow();
  });
});

describe('productFeedGate — 기본 꺼짐', () => {
  const env = { WS_PRODUCT_FEED: 'public', WS_AFFILIATE_ORIGINS: 'https://withsmall.kr' };
  it('production ∧ public ∧ origin 허용일 때만 켜짐', () => {
    expect(productFeedGate(env, 'https://withsmall.kr', true)).toEqual({ on: true, reason: 'ON' });
    expect(productFeedGate(env, 'https://withsmall.kr', false).on).toBe(false);
    expect(productFeedGate({ ...env, WS_PRODUCT_FEED: '1' }, 'https://withsmall.kr', true).reason).toBe('FEED_OFF');
    expect(productFeedGate({}, 'https://withsmall.kr', true).reason).toBe('FEED_OFF');
    expect(productFeedGate(env, 'https://other.kr', true).reason).toBe('ORIGIN_NOT_ALLOWED');
  });
});

describe('feed-types 순수 함수', () => {
  it('공급자 고정 순서', () => {
    expect(FEED_PROVIDER_ORDER).toEqual(['COUPANG', 'ALIEXPRESS']);
  });
  it('정렬 = verdict → 공급자 → rank (가격 자리 없음)', () => {
    const rows = [
      { verdict: 'BELOW_RECOMMENDED' as const, provider: 'COUPANG' as const, rank: 1 },
      { verdict: 'OK' as const, provider: 'ALIEXPRESS' as const, rank: 1 },
      { verdict: 'OK' as const, provider: 'COUPANG' as const, rank: 2 },
      { verdict: 'OK' as const, provider: 'COUPANG' as const, rank: 1 },
    ];
    expect([...rows].sort(compareFeedRows)).toEqual([rows[3], rows[2], rows[1], rows[0]]);
  });
  it('ISO 파싱·서울 날짜는 실행 TZ 무관', () => {
    const ms = parseFeedInstant('2026-11-23T23:30:00Z') as number;
    expect(ms).toBe(Date.UTC(2026, 10, 23, 23, 30, 0));
    expect(seoulDate(ms)).toEqual({ year: 2026, month: 11, day: 24 });
    expect(seoulIso(ms)).toBe('2026-11-24T08:30:00+09:00');
    expect(parseFeedInstant(GEN)).toBe(Date.UTC(2026, 10, 23, 0, 12, 0));
    expect(parseFeedInstant('2026-02-30T00:00:00Z')).toBeNull();
    expect(parseFeedInstant('2026-11-23 09:12:00+09:00')).toBeNull();
    expect(seoulDate(Date.UTC(2026, 11, 31, 15, 0, 0))).toEqual({ year: 2027, month: 1, day: 1 });
  });
  it('단계: ≤72h full, ≤168h noprice, 그 뒤·null nofeed', () => {
    const g = parseFeedInstant(GEN) as number;
    const H = 3_600_000;
    expect(feedStage(g + 72 * H, GEN)).toBe('full');
    expect(feedStage(g + 72 * H + 1, GEN)).toBe('noprice');
    expect(feedStage(g + 168 * H, GEN)).toBe('noprice');
    expect(feedStage(g + 168 * H + 1, GEN)).toBe('nofeed');
    expect(feedStage(g, null)).toBe('nofeed');
    expect(feedDeadlines(g)).toEqual({ priceUntil: g + 72 * H, blockUntil: g + 168 * H });
  });
  it('가격 표기', () => {
    expect(feedPriceText(12900)).toBe('12,900원');
    expect(feedPriceText(1234567)).toBe('1,234,567원');
    expect(feedPriceText(900)).toBe('900원');
  });
  it('ALIEXPRESS 링크: 허용은 정확히 /a/코드 · /s/코드 · /e/_코드 세 형식(코드 4~1200자)', () => {
    const H = 'https://s.click.aliexpress.com';
    for (const u of [
      `${H}/e/_abcd`,
      `${H}/e/_${'a'.repeat(64)}`,
      `${H}/e/_${'a'.repeat(65)}`,
      `${H}/e/_${'a'.repeat(1200)}`,
      `${H}/s/abcd`,
      `${H}/s/_abcd`,
      `${H}/s/${'A-_9'.repeat(16)}`,
      `${H}/s/AbCd1234`,
      `${H}/s/${'a'.repeat(1200)}`,
      `${H}/a/abcd`,
      `${H}/a/_a-b`,
      `${H}/a/${'Ab9_-'.repeat(206)}Zz`, // 실제 응답 전체 1065자
      `${H}/a/${'a'.repeat(1200)}`,
    ]) {
      expect(FEED_LINK_RE.ALIEXPRESS.test(u), u).toBe(true);
    }
    for (const u of [
      'http://s.click.aliexpress.com/s/abcd',
      'https://s.click.aliexpress.com.evil.com/s/abcd',
      'https://evil.s.click.aliexpress.com/s/abcd',
      'https://x.s.click.aliexpress.com/e/_abcd',
      'https://s.click.aliexpress.com:443/s/abcd',
      `${H}/s/abcd?a=1`,
      `${H}/s/abcd#f`,
      `${H}/e/_abcd?a=1`,
      'https://u@s.click.aliexpress.com/s/abcd',
      'https://S.Click.AliExpress.com/s/abcd',
      'https://s.click.aliexpress.com/S/abcd',
      `${H}/s`,
      `${H}/s/`,
      `${H}/abcd`,
      `${H}/s/abcd/efgh`,
      `${H}/x/abcd`,
      `${H}/e/abcd`,
      `${H}/s/abc`,
      `${H}/s/${'a'.repeat(1201)}`,
      `${H}/e/_abc`,
      `${H}/e/_${'a'.repeat(1201)}`,
      `${H}/a/abc`,
      `${H}/a/`,
      `${H}/a`,
      `${H}/a/${'a'.repeat(1201)}`,
      `${H}/A/abcd`,
      `${H}/a/abcd/efgh`,
      `${H}/a/abcd?a=1`,
      `${H}/a/abcd#f`,
      `${H}/a/abcd\n`,
      `${H}/a/ab\ncd`,
      `\n${H}/a/abcd`,
      'https://s.click.aliexpress.com.evil.com/a/abcd',
      'https://x.s.click.aliexpress.com/a/abcd',
      'https://s.click.aliexpress.com:443/a/abcd',
      'https://u@s.click.aliexpress.com/a/abcd',
      'http://s.click.aliexpress.com/a/abcd',
      `${H}/s/ab%20cd`,
      `${H}/s/ab.cd`,
      `${H}/s/한글한글`,
      `${H}/s/abcd `,
      `${H}/s/abcd\n`,
    ]) {
      expect(FEED_LINK_RE.ALIEXPRESS.test(u), u).toBe(false);
    }
  });
  it('ALIEXPRESS 링크 상한: 코드 1200(FEED_ALI_CODE_MAX)·전체 1300(FEED_ALI_URL_MAX) — 정규식 원문과 상수가 같다', () => {
    expect(FEED_ALI_CODE_MAX).toBe(1200);
    expect(FEED_ALI_URL_MAX).toBe(1300);
    const src = FEED_LINK_RE.ALIEXPRESS.source;
    expect(src.startsWith(`^(?=[\\s\\S]{1,${FEED_ALI_URL_MAX}}$)`)).toBe(true);
    expect(src.match(/\{4,(\d+)\}/g)).toEqual([`{4,${FEED_ALI_CODE_MAX}}`, `{4,${FEED_ALI_CODE_MAX}}`, `{4,${FEED_ALI_CODE_MAX}}`]);
    // 전체 길이 lookahead 경계: 같은 꼬리 패턴에 대해 1300자 통과·1301자 거부(코드 상한이 먼저 막지 않도록 lookahead 만 떼어 본다).
    const look = new RegExp(src.slice(0, src.indexOf(')') + 1));
    expect(look.test('x'.repeat(1300))).toBe(true);
    expect(look.test('x'.repeat(1301))).toBe(false);
    expect(look.test(`${'x'.repeat(10)}\n`)).toBe(true); // [\s\S] 는 길이만 센다 — 개행 거부는 본문 패턴 몫(위 \n 사례)
    // 가장 긴 허용 URL(/e/_ + 1200)도 1300 안
    const longest = `https://s.click.aliexpress.com/e/_${'a'.repeat(FEED_ALI_CODE_MAX)}`;
    expect(longest.length).toBeLessThanOrEqual(FEED_ALI_URL_MAX);
    expect(FEED_LINK_RE.ALIEXPRESS.test(longest)).toBe(true);
  });
  it('ALIEXPRESS 이미지 호스트: ae01.alicdn.com · ae-pic-a1.aliexpress-media.com 정확 일치만', () => {
    expect([...FEED_IMAGE_HOSTS.ALIEXPRESS]).toEqual(['ae01.alicdn.com', 'ae-pic-a1.aliexpress-media.com']);
    expect(() => parseProductFeed(ali({}, [row({ imageUrl: 'https://ae-pic-a1.aliexpress-media.com/kf/S1.jpg' })]), 'ALIEXPRESS')).not.toThrow();
    expect(() => parseProductFeed(ali({}, [row({ url: `https://s.click.aliexpress.com/a/${'Ab9_-'.repeat(206)}Zz` })]), 'ALIEXPRESS')).not.toThrow();
    for (const imageUrl of [
      'https://x.ae-pic-a1.aliexpress-media.com/kf/S1.jpg',
      'https://ae-pic-a1.aliexpress-media.com.evil.com/kf/S1.jpg',
      'https://ae-pic-a2.aliexpress-media.com/kf/S1.jpg',
      'https://aliexpress-media.com/kf/S1.jpg',
      'http://ae-pic-a1.aliexpress-media.com/kf/S1.jpg',
      'https://ae-pic-a1.aliexpress-media.com:443/kf/S1.jpg',
      'https://u@ae-pic-a1.aliexpress-media.com/kf/S1.jpg',
      'https://AE-PIC-A1.aliexpress-media.com/kf/S1.jpg',
    ]) {
      expect(() => parseProductFeed(ali({}, [row({ imageUrl })]), 'ALIEXPRESS'), imageUrl).toThrow(/imageUrl/);
    }
  });
  it('링크·호스트 상수는 https 정확 패턴', () => {
    expect(FEED_LINK_RE.COUPANG.test('https://link.coupang.com/a/AbCd12')).toBe(true);
    expect(FEED_LINK_RE.COUPANG.test('https://link.coupang.com/a/AbCd12?x=1')).toBe(false);
    expect(FEED_IMAGE_HOSTS.COUPANG).toEqual([]);
    for (const hosts of Object.values(FEED_IMAGE_HOSTS)) for (const h of hosts) expect(h).not.toMatch(/\*|^https?:|\//);
  });
});
