// 동물 홈 「전체 상품」 격자(시안 1214, mock_1) — 품목 칩 한 줄 + 카드 2열(L4 「전체 상품」 카드 재사용). 추천이 아니다(배지·문구는 L4 와 같음).
//   미달(BELOW) 행은 홈에 싣지 않는다(불변식 ③ — 홈에는 미달 행 금지). 「전체」 = 품목 순서대로 각 파일 앞에서 2개씩 섞기. 파일 안 순서는 그대로.
//   파일을 읽기 전(첫 렌더 포함)에는 HomeB 가 이 컴포넌트를 그리지 않는다 — 프리렌더 출력은 바뀌지 않는다.
import { useState } from 'react';
import { COPY } from '@ws/copy';
import type { PublicFeedCatalog, PublicFeedCatalogRow, PublicRequirement } from '@ws/engine';
import { CatalogCard, CATALOG_PAGE, catalogNoteId, showMore } from '../supply/FeedCatalog';
import { FeedNote, feedCheckedLine } from './FeedCard';

export const HOME_GRID_NOTE_ID = 'ws-aff-feed-grid';
/** 「전체」에서 품목마다 한 번에 가져오는 행 수. */
export const GRID_MIX = 2;

/** 격자가 읽는 요구사항 필드만 — 홈 A 는 품목 이름만 갖고 있다(대체 사진 없음). */
export type GridRequirement = Pick<PublicRequirement, 'animalTypeId' | 'supplyItemId' | 'photo'> & { item: Pick<PublicRequirement['item'], 'name'> };

export interface GridGroup {
  requirement: GridRequirement;
  rows: PublicFeedCatalogRow[];
  priceCheckedOn?: string;
}

/** 읽은 파일 → 품목별 묶음. 미달 행 제거, 남는 행이 없는 품목은 칩·격자에서 뺀다. 순서 = 입력(품목) 순서. */
export function gridGroups(catalogs: readonly PublicFeedCatalog[], reqs: readonly GridRequirement[]): GridGroup[] {
  return catalogs.flatMap((c) => {
    const requirement = reqs.find((r) => r.supplyItemId === c.supplyItemId);
    const rows = c.rows.filter((r) => r.fit !== 'BELOW');
    return requirement && rows.length > 0 ? [{ requirement, rows, priceCheckedOn: c.priceCheckedOn }] : [];
  });
}

/** 품목 id → 홈에서 뺀 미달 행 수(0 인 품목은 없음). 노출 요구사항 밖 파일은 세지 않는다. */
export function gridBelow(catalogs: readonly PublicFeedCatalog[], reqs: readonly GridRequirement[]): ReadonlyMap<string, number> {
  return new Map(
    catalogs.flatMap((c) => {
      const n = c.rows.filter((r) => r.fit === 'BELOW').length;
      return n > 0 && reqs.some((r) => r.supplyItemId === c.supplyItemId) ? [[c.supplyItemId, n] as const] : [];
    }),
  );
}

/** 품목 순서대로 앞에서 GRID_MIX 개씩 돌아가며 섞는다. */
export function mixRows(groups: readonly GridGroup[]): { group: GridGroup; row: PublicFeedCatalogRow }[] {
  const out: { group: GridGroup; row: PublicFeedCatalogRow }[] = [];
  const longest = Math.max(0, ...groups.map((g) => g.rows.length));
  for (let at = 0; at < longest; at += GRID_MIX) {
    for (const group of groups) for (const row of group.rows.slice(at, at + GRID_MIX)) out.push({ group, row });
  }
  return out;
}

function BelowLine({ n }: { n: number }) {
  return n > 0 ? (
    <p className="ws-t-body ws-muted ws-home-feed-below" data-ws-below={n}>
      {COPY.feed.homeBelow.replace('{n}', String(n))}
    </p>
  ) : null;
}

export default function HomeFeedGrid({
  groups,
  below,
  showPrice,
}: {
  groups: readonly GridGroup[];
  below: ReadonlyMap<string, number>;
  showPrice: boolean;
}) {
  const [picked, setPicked] = useState<string | null>(null);
  const [limit, setLimit] = useState(CATALOG_PAGE);
  const only = groups.find((g) => g.requirement.supplyItemId === picked) ?? null;
  const entries = only ? only.rows.map((row) => ({ group: only, row })) : mixRows(groups);
  const checkedOf = (g: GridGroup) => (showPrice && g.priceCheckedOn !== undefined ? feedCheckedLine(g.priceCheckedOn) : null);
  const providers = Array.from(new Set(entries.map((e) => e.row.provider)));
  const pick = (id: string | null) => {
    setPicked(id);
    setLimit(CATALOG_PAGE);
  };
  const chips = [
    { id: null, label: COPY.feed.chipAll },
    ...groups.map((g) => ({ id: g.requirement.supplyItemId, label: g.requirement.item.name })),
  ];

  const belowCount = only ? (below.get(only.requirement.supplyItemId) ?? 0) : Array.from(below.values()).reduce((a, b) => a + b, 0);

  // 남는 행이 하나도 없으면 칩·격자 없이 뺀 개수만 남긴다.
  if (groups.length === 0) {
    return (
      <section className="ws-home-sec ws-home-feed" data-ws-section="catalog">
        <BelowLine n={belowCount} />
      </section>
    );
  }

  return (
    <section className="ws-home-sec ws-home-feed" data-ws-section="catalog" aria-labelledby="ws-home-feed-title">
      <ul className="ws-feed-chips" role="list">
        {chips.map((c) => (
          <li key={c.id ?? ''}>
            <button type="button" className="ws-feed-chip" aria-pressed={(only?.requirement.supplyItemId ?? null) === c.id} onClick={() => pick(c.id)}>
              {c.label}
            </button>
          </li>
        ))}
      </ul>
      <div className="ws-catalog-head">
        <h2 id="ws-home-feed-title" className="ws-t-section">
          {COPY.feed.allTitle}
        </h2>
        <span role="status" className="ws-t-meta ws-muted ws-catalog-count">{COPY.feed.allCount.replace('{n}', String(entries.length))}</span>
      </div>
      {providers.map((p) => (
        <FeedNote key={p} id={catalogNoteId(HOME_GRID_NOTE_ID, p)} provider={p} />
      ))}
      {entries.some((e) => checkedOf(e.group) !== null) ? <p className="ws-t-meta ws-muted">{COPY.feed.priceMayDiffer}</p> : null}
      <ul className="ws-catalog-grid" role="list">
        {entries.slice(0, limit).map(({ group, row }) => (
          <CatalogCard
            key={`${group.requirement.supplyItemId} ${row.url}`}
            animalTypeId={group.requirement.animalTypeId}
            row={row}
            itemId={group.requirement.supplyItemId}
            fallback={group.requirement.photo}
            noteId={catalogNoteId(HOME_GRID_NOTE_ID, row.provider)}
            checked={checkedOf(group)}
          />
        ))}
      </ul>
      {entries.length > limit ? (
        <button type="button" className="ws-btn ws-btn--outline ws-catalog-more" onClick={(e) => showMore(e, () => setLimit((n) => n + CATALOG_PAGE))}>
          {COPY.feed.more}
        </button>
      ) : null}
      <BelowLine n={belowCount} />
    </section>
  );
}
