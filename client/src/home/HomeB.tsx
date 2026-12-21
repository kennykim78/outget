// 홈 B(동물 선택) — R4 시안 home_selected 톤(R4-2) + PRD US-003·UX §3.1 B 섹션(R4-2b 복원, Kenny 11-14 15:21):
//   컨텍스트 헤더(이름 · 바꾸기 + S8 준비물 찾기 폼, 섹션 아님) → (피드 켜짐) 품목 칩 + 「전체 상품」 격자(feedGrid 자리, HomeBFeed) → 지금 필요한 것(필수 항목 칩 한 줄 + 개수 한 줄 · L2 텍스트 링크)
//   → 기준에 맞는 준비물(ProductCard 2열 격자 → L7) → 몰에 올라온 상품(380 S2, 피드 변형 문서만) → 아직 비어 있는 품목(접힘)
//   → 처음 준비한다면(세트 카드: 이름·개수·범위만, SET_TIERS 추천 → 가성비) → 나중에 필요한 것(접힘) → {용품} 규격 확인(접힘)
//   → 참고 글 → {동물}를 진료하는 병원(접힘) → 저장 안내 링크(L8). 접힘은 네이티브 details(JS 없이 열리고 내용은 HTML 에 있다).
//   숫자·품목명·이유·상품·병원은 전부 ws-data(시드 → resolveRequirement · 노출 판정) — 하드코딩 0, 재정렬 0(불변식 ③·⑥·⑦). 데이터 없는 섹션은 그리지 않는다(병원은 빈 안내).
//   2질문(L3) 전: 개수 숫자 0 — "필수 준비를 먼저 확인해요", 칩 neutral(상태 표시 없음).
//   L3 후: 칩에 「✓ 준비」·「! 먼저 준비」·「△ 확인 필요」(글리프 + 보이는 단어).
//   항목 순서 = deriveChecklist 순서(orderHint → 입력 순서) 고정 — 상태로 재정렬하지 않는다(판정 대기 중 순서 흔들림 없음, R4-1 qa 이월).
//   서버 프리렌더 server/src/prerender/pages/type.ts typeMain 이 빈 저장소(L3 전·케이지 없음·미연결) 출력과 같은 태그·클래스·id·aria.
//   route.typeId ≠ 저장된 ws.animalType 이면 저장 + species_selected{via:'url'} 1회(selection 이 같은 값이면 생략).
import { useEffect, useMemo, useRef, type ReactNode } from 'react';
import { FEED_EXCLUDED_CATEGORIES, FEED_PROVIDERS, SET_TIERS, figureValueText, minSpecFigure, reasonLine, specLine, type PublicAnimalType, type PublicRequirement, type WsPageData } from '@ws/engine';
import { COPY, aliasWithParticle, formatCopy, objectParticle } from '@ws/copy';
import { useAnimalSelection } from '../animal/selection';
import { deriveChecklist, type ChecklistRow, type ItemState } from '../checklist/derive';
import { toDeriveOptions, useCageCompatState } from '../checklist/cageCompat';
import { useSetup } from '../checklist/setupStore';
import { CAGE_ITEM_ID, useCage } from '../context/cageStore';
import { track } from '../events/track';
import { useSaveLinked } from '../save/useSaveLinked';
import { PICK_PATH, pickLinkClick } from '../shell/pickLink';
import Glyph, { glyphLabel } from '../ui/Glyph';
import PhotoTile from '../ui/PhotoTile';
import RailSection from '../ui/RailSection';
import { copyAt, copyFmt } from '../ui/copyText';
import { NO_FILTER, vetFilterSearch } from '../vet/filters';
import BundleCard from './BundleCard';
import FeedCard, { FEED_HOME_NOTE_ID, FeedNote, feedCheckedLine } from './FeedCard';
import { feedDisclosure, providerNoteId } from '../supply/feedLink';
import HomeSearch from './HomeSearch';
import ProductCard from './ProductCard';
import TipList from './TipList';
import type { CapturedTip } from './tipsCapture';

export type NowState = 'neutral' | 'first' | 'check' | 'ready' | 'later';
const STATE_OF: Record<ItemState, NowState> = { READY: 'ready', FIRST: 'first', CHECK: 'check', LATER: 'later' };

/** S8(05 spec §3.1, D-S3): 홈 세트 카드 = SET_TIERS 순(추천 → 가성비), USED_MIX 제외. 서버 type.ts homeSetBundles 와 같은 규칙. */
export function homeSetBundles<B extends { tier: string }>(bundles: readonly B[]): B[] {
  return SET_TIERS.flatMap((tier) => bundles.filter((b) => b.tier === tier));
}

// 사진(359 단계 5, 감사 356r M2): 고정 id 0 — 규격 = type.photos.spec(ws-data, 프리렌더 type.ts 와 같은 값).

export interface HomeBProps {
  page: WsPageData;
  type: PublicAnimalType;
  /** S14 「참고 글」 — 같은 문서 프리렌더 목록에서 읽은 팁(home/tipsCapture). 생략·[] 이면 섹션 없음. */
  tips?: readonly CapturedTip[];
  onOpenL1(): void;
  onOpenL2(): void;
  /** 저장 안내 텍스트 링크 → L8(진입점 1/2, 스펙33 §5.9). */
  onOpenL8(): void;
  /** 동물 홈 「전체 상품」 격자 — HomeBFeed 가 만들어 넣는다(이 모듈은 피드 파서를 import 하지 않는다, C10-AFF-IMPORT). */
  feedGrid?: { node: ReactNode; itemIds: ReadonlySet<string> };
}

const NO_ITEMS: ReadonlySet<string> = new Set();

/** /vet?treats= 링크(호출부 호환용 — S8 이후 홈 B 는 쓰지 않는다: S15 /vet 은 쿼리를 읽지 않는 지도 검색 페이지). */
export function vetHrefFor(typeId: string): string {
  return `/vet${vetFilterSearch({ ...NO_FILTER, treats: typeId })}`;
}

/**
 * 「{용품} 규격 확인」 대상 — ws-data 순서(서버 t.requirements 와 같은 순서)에서 처음 나오는 REQUIRED 중 최소 규격 숫자(엔진 minSpecFigure)가 있는 것.
 *   서버 typeMain 과 같은 규칙. 없으면 null(섹션 없음).
 */
export function specTarget(reqs: readonly PublicRequirement[]): { r: PublicRequirement; figure: NonNullable<ReturnType<typeof minSpecFigure>> } | null {
  for (const r of reqs) {
    if (r.priority !== 'REQUIRED') continue;
    const figure = minSpecFigure(r.item.specSchema, r.minSpec);
    if (figure) return { r, figure };
  }
  return null;
}

/** 접히는 섹션 — 제목(h2)이 summary, action(행동 링크)은 접힘 밖에 늘 보인다. 서버 type.ts foldSection 과 같은 마크업. */
function FoldSection({
  section,
  className,
  titleId,
  title,
  dataId,
  action,
  children,
}: {
  section: string;
  className: string;
  titleId: string;
  title: string;
  dataId?: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className={`ws-home-sec ${className}`} data-ws-section={section} data-ws-id={dataId} aria-labelledby={titleId}>
      <details className="ws-fold">
        <summary>
          <h2 id={titleId} className="ws-t-section ws-home-sec-title">
            {title}
          </h2>
        </summary>
        {children}
      </details>
      {action}
    </section>
  );
}

function Arrow() {
  return <span aria-hidden="true"> →</span>;
}

/** 필수 항목 상태 표시(L3 후 ✓ · ! · △) — 글리프 + 보이는 단어(R4-1 GLYPH 표, 색만으로 말하지 않는다). 그 밖의 상태는 없음. */
function StateTag({ state }: { state: NowState }) {
  if (state !== 'first' && state !== 'check' && state !== 'ready') return null;
  const word = glyphLabel(state);
  return (
    <span className="ws-t-meta ws-now-state">
      <Glyph kind={state} />
      {word}
    </span>
  );
}

/** 항목 칩 — 이름 + 상태 표시, L4 링크(/{slug}/supplies/{item}, 같은 문서면 layerLinks 가 L4 push). */
function NowLink({ row, state, href }: { row: ChecklistRow; state: NowState; href: string }) {
  return (
    <li data-ws-now-link={row.requirement.supplyItemId}>
      <a className="ws-now-link" href={href} data-ws-state={state}>
        <span className="ws-now-link-name">{row.requirement.item.name}</span>
        <StateTag state={state} />
      </a>
    </li>
  );
}

export default function HomeB({ page, type, tips = [], onOpenL1, onOpenL2, onOpenL8, feedGrid }: HomeBProps) {
  const { setup } = useSetup(type.id);
  const selection = useAnimalSelection(page.data.types);
  const answered = setup !== null && setup.answeredAt !== null;

  // URL 로 들어온 동물을 저장(다르면 1회).
  const syncedRef = useRef(false);
  useEffect(() => {
    if (syncedRef.current) return;
    syncedRef.current = true;
    if (selection.typeId !== type.id) selection.select(type.id, 'url');
  }, [selection, type.id]);

  const reqs: PublicRequirement[] = useMemo(() => page.data.requirements.filter((r) => r.animalTypeId === type.id), [page.data.requirements, type.id]);
  // △(F2-3 · DR #38): 내 케이지가 있을 때만 엔진 requirementCompat(카탈로그 로드도 그때만) — ChecklistLayer 와 같은 경로.
  const cageSchema = useMemo(() => reqs.find((r) => r.supplyItemId === CAGE_ITEM_ID)?.item.specSchema ?? null, [reqs]);
  const { cage } = useCage(type.id, { schema: cageSchema });
  const compatState = useCageCompatState(type.id, reqs, page.catalogUrl, cage);
  const view = useMemo(() => deriveChecklist(reqs, setup, toDeriveOptions(compatState)), [reqs, setup, compatState]);
  const requiredRows = view.groups.find((g) => g.priority === 'REQUIRED')?.rows ?? [];
  const laterRows = view.groups.find((g) => g.priority === 'NOT_NOW')?.rows ?? [];

  // 숫자 문구는 L3 응답 후에만(answeredAt — 건너뛰기 포함), 케이지 호환 미판정(로드 중·실패)이면 숫자·완료를 확정하지 않는다.
  const counted = answered && !view.compatPending && view.requiredTotal >= 1;
  // 완료는 REQUIRED ≥ 1 이고 전부 ✓ 일 때만(△ 는 미완료) — REQUIRED 0 인 시드가 거짓 완료를 띄우지 않게(K1).
  const allDone = counted && view.allRequiredReady;
  const remaining = view.remainingRequired;
  const countLine =
    view.requiredTotal === 0
      ? COPY.homeB.nowEmpty
      : allDone
        ? COPY.homeB.doneLine
        : counted
          ? copyFmt('homeB.nowCount', { total: view.requiredTotal, n: remaining })
          : COPY.homeB.nowBeforeSetup;
  const ctaLabel = allDone ? COPY.homeB.doneCta : counted ? copyFmt('homeB.nowCta', { n: remaining }) : COPY.homeB.nowCtaStart;

  // 칩 = 필수 전부, derive 순서 그대로(상태로 재정렬 0).
  const stateOf = (row: ChecklistRow): NowState => (answered ? STATE_OF[row.state] : 'neutral');
  const itemHref = (row: ChecklistRow) => encodeURI(`/${type.slug}/supplies/${row.requirement.item.id}`);

  const spec = useMemo(() => specTarget(reqs), [reqs]);
  const linked = useSaveLinked();

  // 처음 준비한다면 · 기준에 맞는 준비물 · 병원 — ws-data 그대로(서버 노출 판정·순서, 재정렬·재판정 0).
  const bundles = useMemo(() => homeSetBundles(page.data.bundles), [page.data.bundles]);
  const ownedIds = new Set(setup?.owned ?? []);
  const products = page.data.products;
  const itemOf = (supplyItemId: string) => reqs.find((r) => r.supplyItemId === supplyItemId)?.item;
  // 362 N10(D-2·D-7): 피드 변형 문서의 홈 레일 카드 — 운영자 카드 전부 뒤, ws-data data.feed.rail 순서 그대로(pageData isWsFeedData 검사 통과분).
  //   일반 참고 정보 종은 0장, 노출 요구사항 밖·FOOD/HEALTH 품목 카드는 그리지 않는다(서버 selectFeedRows 와 같은 규칙 — 방어 심화).
  const feed = page.data.feed;
  const feedCards = feed && !type.generalInfo ? feed.rail.filter((c) => {
    const r = reqs.find((x) => x.supplyItemId === c.supplyItemId);
    return feedDisclosure[c.provider] !== null && r !== undefined && !r.generalInfo && !FEED_EXCLUDED_CATEGORIES.includes(r.item.category);
  }) : [];
  const inGrid = feedGrid?.itemIds ?? NO_ITEMS;
  // 몰 레일의 품목이 전부 격자에 있으면 같은 상품을 두 번 보이지 않는다(읽기 실패 품목이 있으면 레일 유지).
  const mallCards = feedCards.every((c) => inGrid.has(c.supplyItemId)) ? [] : feedCards;
  // 격자에 카드가 하나라도 있을 때만 「아직 비어 있는 품목」(지금은 필요 없는 항목 제외).
  const carded = new Set([...products.map((p) => p.supplyItemId), ...feedCards.map((c) => c.supplyItemId), ...inGrid]);
  const emptyReqs = carded.size > 0 ? reqs.filter((r) => r.priority !== 'NOT_NOW' && !carded.has(r.supplyItemId)) : [];
  const feedChecked = feed?.stage === 'full' ? feedCheckedLine(feed.priceCheckedOn) : null;
  const vetTitle = formatCopy(COPY.homeB.vetTitle, { animal: objectParticle(type.displayName) });
  const prev = copyAt('rail.prev');
  const next = copyAt('rail.next');

  // 「지금 필요한 것」 본문 — 격자가 보이면 접힘 안, 아니면 구획에 그대로.
  const gridShown = inGrid.size > 0;
  const nowBody = (
    <>
      {requiredRows.length > 0 ? (
        <div className="ws-now-lines">
          <div className="ws-t-body ws-now-line" data-ws-line={answered ? 'pending' : 'all'}>
            <ul className="ws-now-links" role="list">
              {requiredRows.map((row) => (
                <NowLink key={row.requirement.supplyItemId} row={row} state={stateOf(row)} href={itemHref(row)} />
              ))}
            </ul>
          </div>
        </div>
      ) : null}
      <div className="ws-now-foot">
        {countLine ? <p className="ws-t-meta ws-muted ws-now-count">{countLine}</p> : null}
        <button type="button" className="ws-home-link ws-now-cta" data-ws-action="open-checklist" onClick={onOpenL2}>
          {ctaLabel}
          <Arrow />
        </button>
      </div>
    </>
  );

  // bundle_viewed{animalTypeId, tier} — 구성안 카드가 절반 이상 보이면 tier 별 1회(PRD US-003, 이벤트 계약 그대로).
  const mainRef = useRef<HTMLElement>(null);
  const viewedTiers = useRef(new Set<string>());
  useEffect(() => {
    const root = mainRef.current?.querySelector('section[data-ws-section="bundles"]');
    if (!root || typeof IntersectionObserver !== 'function') return;
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (!e.isIntersecting) continue;
          const tier = (e.target as HTMLElement).dataset.wsTier;
          if (!tier || viewedTiers.current.has(tier)) continue;
          viewedTiers.current.add(tier);
          track('bundle_viewed', { animalTypeId: type.id, tier });
        }
      },
      { threshold: 0.5 },
    );
    for (const li of Array.from(root.querySelectorAll('li[data-ws-tier]'))) io.observe(li);
    return () => io.disconnect();
  }, [bundles, type.id]);

  return (
    <main id="main" tabIndex={-1} ref={mainRef} className="ws-page ws-home-b" data-ws-route={page.route.kind} data-ws-type={type.id}>
      <section className="ws-context" data-ws-id={`animalTypes#${type.id}`} aria-labelledby="ws-context-title">
        <div className="ws-context-text">
          <h1 id="ws-context-title" className="ws-t-display">
            {type.displayName}
          </h1>
          {type.generalInfo ? (
            <p className="ws-t-meta ws-muted ws-context-note" data-ws-notice="general-info">
              {COPY.generalInfo.notice}
            </p>
          ) : null}
          {type.aliases[0] ? (
            <p className="ws-t-meta ws-muted ws-context-alias">{copyFmt('homeB.aliasLine', { alias: aliasWithParticle(type.aliases[0]) })}</p>
          ) : null}
        </div>
        <a className="ws-context-change" data-ws-action="change-animal" href={PICK_PATH} aria-label={COPY.nav.changeFriend} onClick={pickLinkClick(onOpenL1)}>
          {COPY.homeB.change}
        </a>
        <HomeSearch />
      </section>

      {feedGrid?.node}

      {/* 지금 필요한 것 — 필수 항목 칩 한 줄. 개수 한 줄 + L2 를 여는 텍스트 링크. 「전체 상품」 격자가 보일 때만 접는다(네이티브 details, 기본 닫힘) */}
      <section className="ws-home-sec ws-now" data-ws-section="now" data-ws-answered={answered ? '1' : '0'} aria-labelledby="ws-sec-now-title">
        {gridShown ? (
          <details className="ws-fold">
            <summary>
              <h2 id="ws-sec-now-title" className="ws-t-section ws-home-sec-title">
                {COPY.homeB.nowTitle}
              </h2>
            </summary>
            {nowBody}
          </details>
        ) : (
          <>
            <h2 id="ws-sec-now-title" className="ws-visually-hidden">
              {COPY.homeB.nowTitle}
            </h2>
            {nowBody}
          </>
        )}
      </section>

      {/* 기준에 맞는 준비물 — ws-data 순서 그대로(규격 → 검수 → 선호, 미달 0 · VERIFIED 만 — 불변식 ③·⑦), 0 이면 섹션 없음. 카드 → L7 */}
      {products.length > 0 ? (
        <RailSection
          id="products"
          kind="product"
          tone="home"
          title={COPY.homeB.productsTitle}
          prevLabel={prev}
          nextLabel={next}
        >
          {products.map((p) => {
            const item = itemOf(p.supplyItemId);
            return (
              <ProductCard
                key={p.id}
                product={p}
                href={encodeURI(`/${type.slug}/products/${p.id}`)}
                specLine={item ? specLine(item.specSchema, p.specValues).split(' · ')[0] || null : null}
                glyph={item?.glyph ?? null}
              />
            );
          })}
        </RailSection>
      ) : null}

      {/* 380 S2: 몰에 올라온 상품 — 운영자 확인 준비물과 섞지 않는 별도 레일(바로 아래). 피드 카드 0 이면 레일 없음. */}
      {mallCards.length > 0 ? (
        <RailSection
          id="mall"
          kind="product"
          tone="home"
          title={COPY.homeB.mallTitle}
          lead={feed?.stage === 'full' ? [COPY.feed.homeLead] : []}
          leadExtra={FEED_PROVIDERS.filter((p) => mallCards.some((c) => c.provider === p)).map((p) => (
            <FeedNote key={p} id={providerNoteId(FEED_HOME_NOTE_ID, p)} provider={p} />
          ))}
          prevLabel={prev}
          nextLabel={next}
        >
          {mallCards.map((c) => {
            const r = reqs.find((x) => x.supplyItemId === c.supplyItemId) as PublicRequirement;
            return (
              <FeedCard
                key={`feed-${c.supplyItemId}`}
                animalTypeId={type.id}
                provider={c.provider}
                supplyItemId={c.supplyItemId}
                itemName={r.item.name}
                title={c.title}
                url={c.url}
                imageUrl={c.imageUrl}
                priceAmount={feedChecked !== null && c.price ? c.price.amount : null}
                checkedLine={feedChecked}
                specLine={specLine(r.item.specSchema, c.specValues) || null}
                fallbackPhoto={r.photo}
                unknown={c.verdict === null}
              />
            );
          })}
        </RailSection>
      ) : null}

      {emptyReqs.length > 0 ? (
        <section className="ws-home-sec ws-empty-items" data-ws-section="empty-items">
          <details className="ws-fold">
            <summary className="ws-t-body">{formatCopy(COPY.homeB.emptyItems, { n: emptyReqs.length })}</summary>
            <ul className="ws-now-links" role="list">
              {emptyReqs.map((r) => (
                <li key={r.supplyItemId}>
                  <a className="ws-now-link" href={encodeURI(`/${type.slug}/supplies/${r.item.id}`)}>
                    {r.item.name}
                  </a>
                </li>
              ))}
            </ul>
          </details>
        </section>
      ) : null}

      {/* 처음 준비한다면 — S8: 세트 카드 이름·개수·범위(SET_TIERS 노출 구성안만, 0 이면 섹션 없음), 카드 → 세트 상세, 카드 노출 시 bundle_viewed */}
      {bundles.length > 0 ? (
        <RailSection id="bundles" kind="bundle" tone="home" title={COPY.homeB.bundlesTitle} prevLabel={prev} nextLabel={next}>
          {bundles.map((b) => (
            <BundleCard
              key={b.id}
              bundle={b}
              href={encodeURI(`/${type.slug}/setup/${b.id}`)}
              remainingCount={answered && ownedIds.size > 0 ? b.itemIds.filter((id) => !ownedIds.has(id)).length : null}
            />
          ))}
        </RailSection>
      ) : null}

      {/* 나중에 필요한 것(접힘) — NOT_NOW 시드 레코드만(이름 + notNowReason), 0 이면 섹션 없음 */}
      {laterRows.length > 0 ? (
        <FoldSection section="later" className="ws-later" titleId="ws-sec-later-title" title={COPY.homeB.laterTitle}>
          <ul className="ws-later-list" role="list">
            {laterRows.map((row) => {
              const r = row.requirement;
              const reason = r.notNowReason ?? reasonLine(r);
              return (
                <li key={r.supplyItemId} data-ws-item={r.supplyItemId} data-ws-id={`supplyRequirements#${r.requirementId}`}>
                  <span className="ws-t-cta ws-later-name">{r.item.name}</span>
                  {reason ? <span className="ws-t-body ws-muted ws-later-reason">{reason}</span> : null}
                </li>
              );
            })}
          </ul>
        </FoldSection>
      ) : null}

      {/* {용품} 규격 확인(접힘) — 엔진 minSpecFigure(규칙 값 그대로), 숫자 규칙 없으면 섹션 없음 */}
      {spec ? (
        <FoldSection
          section="spec"
          className="ws-spec-sec"
          titleId="ws-sec-spec-title"
          title={formatCopy(COPY.homeB.specTitle, { name: spec.r.item.name })}
          dataId={`supplyRequirements#${spec.r.requirementId}`}
          action={
            <a className="ws-home-link" href={encodeURI(`/${type.slug}/check/${spec.r.item.id}`)}>
              {formatCopy(COPY.homeB.specMine, { name: spec.r.item.name })}
              <Arrow />
            </a>
          }
        >
          <div className="ws-spec-sec-body">
            <div className="ws-spec-sec-text">
              <p className="ws-t-meta ws-muted ws-spec-sec-basis">{formatCopy(COPY.homeB.specBasis, { animal: type.displayName })}</p>
              <p className="ws-t-section ws-spec-sec-label">
                {spec.figure.base !== null ? formatCopy(COPY.verdict.minOf, { name: spec.figure.base }) : COPY.verdict.minSpecLabel}
              </p>
              <p className="ws-spec-sec-num">
                <span className="ws-spec-sec-value">{figureValueText(spec.figure)}</span>
                {spec.figure.unit ? <span className="ws-spec-sec-unit">{spec.figure.unit}</span> : null}
              </p>
            </div>
            <PhotoTile photo={type.photos?.spec} className="ws-spec-sec-photo" />
          </div>
        </FoldSection>
      ) : null}

      {/* S14 참고 글(05 §3.7) — 몰 레일 뒤·병원 앞(서버 typeMain 과 같은 자리). 0 건이면 섹션 없음 */}
      <TipList slug={type.slug} tips={tips} reqs={reqs} />

      {/* 병원(접힘) — /vet(시·군·구 → 네이버 지도 검색, S15) 안내 + 「확인한 곳이 아니에요」 고지 + 링크. 병원 카드 레일 없음(ws-data vets 는 보존) */}
      <FoldSection
        section="vet"
        className="ws-vet-sec"
        titleId="ws-sec-vet-title"
        title={vetTitle}
        action={
          <a className="ws-home-link" href="/vet">
            {COPY.homeB.vetLink}
            <Arrow />
          </a>
        }
      >
        <p className="ws-t-body ws-muted ws-home-sec-lead">{COPY.vet.searchLead}</p>
        <p className="ws-t-meta ws-muted">{COPY.find.note}</p>
      </FoldSection>

      {/* 저장 안내 — /save 는 텍스트 링크(L8) */}
      <section className="ws-home-sec ws-save-sec" data-ws-section="save" aria-labelledby="ws-save-title">
        <h2 id="ws-save-title" className="ws-visually-hidden">
          {COPY.homeB.saveTitle}
        </h2>
        <a
          className="ws-home-link ws-save-link"
          href="/save"
          onClick={(e) => {
            // 진입점 1/2(home_band): L8 레이어(push, URL /save). href 는 JS 꺼짐·새 탭용 딥링크 문서.
            if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
            e.preventDefault();
            onOpenL8();
          }}
        >
          {linked ? (
            COPY.homeB.saveLinked
          ) : (
            <>
              {COPY.homeB.saveLink}
              <Arrow />
            </>
          )}
        </a>
      </section>
    </main>
  );
}
