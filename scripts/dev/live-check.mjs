// 배포 뒤 확인(운영자 개발 도구): 우리 사이트만 읽어 health·홈 빌드 시각·종별 「기준 충족」 카드 수를 출력한다.
//   사용: node scripts/dev/live-check.mjs [https://withsmall.kr] [--launch] [--feed[=YYYY-MM-DD]]   — 실패가 있으면 종료 1. --launch = 공개 출시 뒤 확인 추가.
//   --feed = 상품 가격이 보이는지·가격 확인일·가격이 숨는 시각. 날짜를 주면 확인일이 그 날짜와 같아야 통과.
import { pathToFileURL } from 'node:url';

/** sitemap 에서 종 페이지 경로(= `/check/` 자식이 있는 주소)만. */
export function typePaths(sitemap) {
  const out = new Set();
  for (const m of sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)) {
    const p = new URL(m[1]).pathname;
    const i = p.indexOf('/check/');
    if (i > 0) out.add(p.slice(0, i));
  }
  return [...out].sort();
}

export function countPassCards(html) {
  const text = html.replace(/<script[\s\S]*?<\/script>/g, '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ');
  return (text.match(/○ ?기준 충족/g) ?? []).length;
}

export async function liveCheck(origin, fetchFn = fetch) {
  const get = async (p) => {
    const r = await fetchFn(new URL(p, origin).href, { signal: AbortSignal.timeout(15000) });
    return { status: r.status, body: await r.text(), date: r.headers.get('last-modified') };
  };
  const health = await get('/health');
  const home = await get('/');
  const map = await get('/sitemap.xml');
  const types = [];
  for (const path of typePaths(map.body)) {
    const r = await get(path);
    types.push({ path, status: r.status, cards: countPassCards(r.body) });
  }
  const ok = health.status === 200 && home.status === 200 && types.length > 0 && types.every((t) => t.status === 200);
  return { health: health.status, home: home.status, pageDate: home.date, types, ok };
}

/** 공개 출시 확인: 색인 열림(noindex 헤더 0·robots 전체 차단 0·Sitemap 줄) · /privacy 200 · 제휴 고지와 상품 링크가 함께 있는 페이지 1곳 이상. */
export async function launchCheck(origin, fetchFn = fetch) {
  const get = async (p) => {
    const r = await fetchFn(new URL(p, origin).href, { signal: AbortSignal.timeout(15000) });
    return { status: r.status, body: await r.text(), robotsTag: r.headers.get('x-robots-tag') };
  };
  const robots = await get('/robots.txt');
  const map = await get('/sitemap.xml');
  const privacy = await get('/privacy');
  const noindex = /noindex/i.test(`${robots.robotsTag ?? ''} ${privacy.robotsTag ?? ''}`);
  const blocked = /^Disallow:\s*\/\s*$/m.test(robots.body);
  const sitemapLine = /^Sitemap:\s*\S+/m.test(robots.body);
  let feedPage = null;
  for (const m of map.body.matchAll(/<loc>([^<]+)<\/loc>/g)) {
    const path = new URL(m[1]).pathname;
    const { body } = await get(path);
    if (body.includes('알리익스프레스 제휴 링크예요') && body.includes('s.click.aliexpress.com/')) {
      feedPage = path;
      break;
    }
  }
  const ok = !noindex && !blocked && sitemapLine && privacy.status === 200 && feedPage !== null;
  return { noindex, sitemapLine, blocked, privacy: privacy.status, feedPage, ok };
}

/** 피드 확인: 상품 링크가 있는 페이지(feedPage)의 단계·가격 확인일·가격 줄 수. priceUntil = 받은 시각 + 72h(feed-types.ts FEED_PRICE_HOURS). */
export async function feedCheck(origin, feedPage, expectDate = null, fetchFn = fetch) {
  const none = { stage: null, checkedOn: null, prices: 0, priceUntil: null, ok: false };
  if (!feedPage) return none;
  const r = await fetchFn(new URL(feedPage, origin).href, { signal: AbortSignal.timeout(15000) });
  const html = await r.text();
  const stage = html.match(/"feed":\{[^{}]*?"stage":"(\w+)"/)?.[1] ?? null;
  const checkedOn = html.match(/"priceCheckedOn":"([\d-]+)"/)?.[1] ?? null;
  const freshMs = Number(html.match(/"freshMs":(\d+)/)?.[1] ?? 0);
  const body = html.replace(/<script[\s\S]*?<\/script>/g, '').replace(/<[^>]*>/g, ' ');
  const prices = (body.match(/\d원\s*·\s*\d+월 \d+일 확인/g) ?? []).length;
  const ok = r.status === 200 && stage === 'full' && prices > 0 && checkedOn !== null && (expectDate === null || checkedOn === expectDate);
  return { stage, checkedOn, prices, priceUntil: freshMs ? new Date(freshMs + 72 * 3600_000).toISOString() : null, ok };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  const origin = args.find((a) => !a.startsWith('--')) ?? 'https://withsmall.kr';
  const r = await liveCheck(origin);
  console.log(`health ${r.health} · home ${r.home} · page date ${r.pageDate}`);
  for (const t of r.types) console.log(`${t.status} ${String(t.cards).padStart(3)} cards  ${t.path}`);
  console.log(r.ok ? 'OK' : 'FAIL');
  let launchOk = true;
  const feedArg = args.find((a) => a === '--feed' || a.startsWith('--feed='));
  const l = args.includes('--launch') || feedArg ? await launchCheck(origin) : null;
  if (args.includes('--launch')) {
    console.log(`launch: noindex ${l.noindex} · blocked ${l.blocked} · sitemap line ${l.sitemapLine} · privacy ${l.privacy} · feed page ${l.feedPage} · ${l.ok ? 'OK' : 'FAIL'}`);
    launchOk = l.ok;
  }
  let feedOk = true;
  if (feedArg) {
    const f = await feedCheck(origin, l.feedPage, feedArg.split('=')[1] ?? null);
    const until = f.priceUntil ? new Date(f.priceUntil).toLocaleString('sv-SE', { timeZone: 'Asia/Seoul' }) : '-';
    console.log(`feed: page ${l.feedPage} · stage ${f.stage} · price check date ${f.checkedOn} · prices ${f.prices} · prices hide ${until} KST · ${f.ok ? 'OK' : 'FAIL'}`);
    feedOk = f.ok;
  }
  process.exitCode = r.ok && launchOk && feedOk ? 0 : 1;
}
