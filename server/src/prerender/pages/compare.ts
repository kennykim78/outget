// #50 /compare — 검수 완료 동물의 사육 기준을 항목별로 나란히. 값은 시드(CareProfile.facts · 케이지 minSpec)에서만, 없으면 그 줄을 뺀다(지어내지 않음).
import { COPY, formatCopy } from '../copy.js';
import { COMPARE_PATH, comparableTypes, verifiedProfile } from '../compare.js';
import { escapeAttr as a, escapeHtml as h } from '../html.js';
import type { SiteModel, TypeModel } from '../project.js';
import { allTypes, emptyData, externalLink, hrefOf, yearMonth, type PageContext, type RenderedPage } from './common.js';
import { page } from './misc.js';

const C = COPY.compare;
const CAGE = 'cage';

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/** [2, 3] + '년' → "2~3년". 두 숫자가 아니면 null. */
function range(v: unknown, unit: string): string | null {
  if (!Array.isArray(v) || v.length !== 2) return null;
  const [lo, hi] = v.map(num);
  if (lo === null || hi === null) return null;
  return lo === hi ? `${lo}${unit}` : `${lo}~${hi}${unit}`;
}

function social(f: Record<string, unknown>): string | null {
  if (f.social === 'SOLITARY') return C.alone;
  const n = num(f.minHeadcount);
  return f.social === 'GROUP' && n !== null ? formatCopy(C.together, { n }) : null;
}

function activity(f: Record<string, unknown>): string | null {
  if (f.activity === 'NOCTURNAL') return C.nocturnal;
  if (f.activity === 'CREPUSCULAR') return C.crepuscular;
  return f.activity === 'DIURNAL' ? C.diurnal : null;
}

/** 케이지 최소 바닥·높이(조건 없는 gte 규칙) + 가로 규칙의 근거 문장(몇 마리 기준인지가 여기 있다). */
function cage(t: TypeModel): string | null {
  const r = t.requirements.find((x) => x.item.id === CAGE);
  const rules = r?.pub.minSpec?.rules ?? [];
  const rule = (key: string) => rules.find((x) => x.key === key && x.op === 'gte' && !x.when);
  const [w, d, hh] = ['floorWcm', 'floorDcm', 'heightCm'].map((k) => num(rule(k)?.value));
  if (w === null || d === null || hh === null) return null;
  const why = rule('floorWcm')?.reason;
  const value = h(`${C.width} ${w} × ${C.depth} ${d} × ${C.height} ${hh}cm`);
  return `<a href="${a(hrefOf(`/${t.slug}/supplies/${CAGE}`))}">${value}</a>${why ? `<span class="ws-t-meta ws-compare-why">${h(why)}</span>` : ''}`;
}

export function renderCompare(m: SiteModel, ctx: PageContext): RenderedPage {
  const types = comparableTypes(m).map((t) => ({ t, p: verifiedProfile(m, t)! }));
  const text = (v: string | null): string | null => (v === null ? null : h(v));
  const facts: Array<[string, (x: (typeof types)[number]) => string | null]> = [
    [C.social, ({ p }) => text(social(p.facts))],
    [C.activity, ({ p }) => text(activity(p.facts))],
    [C.length, ({ p }) => text(range(p.facts.adultLengthCm, 'cm'))],
    [C.lifespan, ({ p }) => text(range(p.facts.lifespanYears, '년'))],
    [C.temp, ({ p }) => text(range(p.facts.tempC, '℃'))],
    [C.cage, ({ t }) => cage(t)],
  ];
  const sections = facts.flatMap(([label, get]) => {
    const rows = types.flatMap((x) => {
      const v = get(x);
      return v === null ? [] : [`<div class="ws-compare-row"><dt>${h(x.t.pub.displayName)}</dt><dd>${v}</dd></div>`];
    });
    return rows.length < 2 ? [] : [`<section class="ws-compare-fact"><h2>${h(label)}</h2><dl>${rows.join('')}</dl></section>`];
  });
  const sources = types.map(({ t, p }) => {
    const ym = yearMonth(p.verifiedAt);
    const links = p.source.map((s) => `<li>${externalLink(s.url, s.title)}</li>`).join('');
    return `<details><summary>${h(t.pub.displayName)}${ym ? ` <span class="ws-t-meta">${h(`${C.reviewed} ${ym}`)}</span>` : ''}</summary><ul>${links}</ul></details>`;
  });
  const links = types.map(({ t }) => `<li><a href="${a(hrefOf(`/${t.slug}`))}">${h(t.pub.displayName)}</a></li>`);
  return page(ctx, {
    title: `${C.title}${COPY.site.titleSuffix}`,
    description: `${types.map(({ t }) => t.pub.displayName).join(', ')}. ${C.intro}`,
    crumbs: [{ name: COPY.site.name, path: '/' }, { name: C.title, path: COMPARE_PATH }],
    main: [`<h1>${h(C.title)}</h1>`, `<p>${h(C.intro)}</p>`, `<ul class="ws-compare-types">${links.join('')}</ul>`, '<div class="ws-compare">', ...sections, '</div>', `<section class="ws-compare-sources"><h2>${h(C.sources)}</h2>${sources.join('')}</section>`],
    data: { ...emptyData(), types: allTypes(m) },
  });
}
