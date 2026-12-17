// 배포 뒤 확인(운영자 개발 도구): 우리 사이트만 읽어 health·홈 빌드 시각·종별 「기준 충족」 카드 수를 출력한다.
//   사용: node scripts/dev/live-check.mjs [https://withsmall.kr]   — 실패가 있으면 종료 1.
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

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const r = await liveCheck(process.argv[2] ?? 'https://withsmall.kr');
  console.log(`health ${r.health} · home ${r.home} · page date ${r.pageDate}`);
  for (const t of r.types) console.log(`${t.status} ${String(t.cards).padStart(3)} cards  ${t.path}`);
  console.log(r.ok ? 'OK' : 'FAIL');
  process.exitCode = r.ok ? 0 : 1;
}
