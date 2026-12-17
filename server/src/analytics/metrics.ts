// 운영자 지표(US-018 GET /api/admin/metrics) — 집계 수치만 낸다. 세션 키·원본 행은 응답에 싣지 않는다.
//   모두 세션(sessionKey) 단위, 분모 = 기간 안에 species_selected 가 있는 세션.
//   setupCompletion: 그중 setup_100_reached 가 있는 세션. supplyAction: 그중 external_product_clicked 가 있는 세션.
//   ttfuaMedianMs: 첫 species_selected → 그 뒤 첫 유용한 행동까지(클라이언트 시각, 24시간 넘는 간격은 제외)의 중앙값.
import type { RequestHandler } from 'express';
import type { EventRepository, MetricRow } from './event.repo.js';
import { seoulDate } from './events.routes.js';

const DAY_MS = 86_400_000;
const USEFUL = new Set(['item_checked', 'spec_checker_used', 'compatibility_checked', 'external_product_clicked']);

export function computeMetrics(rows: MetricRow[]) {
  const sessions = new Map<string, MetricRow[]>();
  for (const r of rows) {
    const list = sessions.get(r.sessionKey);
    if (list) list.push(r);
    else sessions.set(r.sessionKey, [r]);
  }
  let started = 0;
  let completed = 0;
  let acted = 0;
  const gaps: number[] = [];
  for (const list of sessions.values()) {
    const picks = list.filter((r) => r.name === 'species_selected').map((r) => Date.parse(r.ts));
    if (picks.length === 0) continue;
    started += 1;
    if (list.some((r) => r.name === 'setup_100_reached')) completed += 1;
    if (list.some((r) => r.name === 'external_product_clicked')) acted += 1;
    const start = Math.min(...picks);
    const after = list.filter((r) => USEFUL.has(r.name)).map((r) => Date.parse(r.ts) - start).filter((ms) => ms >= 0);
    const first = Math.min(...after);
    if (first <= DAY_MS) gaps.push(first);
  }
  gaps.sort((a, b) => a - b);
  const mid = gaps.length >> 1;
  const ratio = (numerator: number) => ({ numerator, denominator: started, rate: started ? numerator / started : null });
  return {
    sessions: sessions.size,
    setupCompletion: ratio(completed),
    supplyAction: ratio(acted),
    ttfuaMedianMs: gaps.length === 0 ? null : gaps.length % 2 ? gaps[mid]! : (gaps[mid - 1]! + gaps[mid]!) / 2,
  };
}

/** ?days=1..90(기본 30) — 오늘(서울) 포함 최근 N일 수신분. */
export function makeMetricsHandler(repo: EventRepository, now: () => Date = () => new Date()): RequestHandler {
  return async (req, res, next) => {
    const raw = req.query.days ?? '30';
    const days = typeof raw === 'string' && /^\d{1,2}$/.test(raw) ? Number(raw) : 0;
    if (days < 1 || days > 90) {
      res.status(400).json({ error: 'invalid_days' });
      return;
    }
    try {
      const rows = await repo.listSince(seoulDate(new Date(now().getTime() - (days - 1) * DAY_MS)));
      res.status(200).set('Cache-Control', 'no-store').json({ days, ...computeMetrics(rows) });
    } catch (err) {
      next(err);
    }
  };
}
