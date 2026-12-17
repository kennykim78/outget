// US-005 setup_100_reached — one shared place (PRD: "REQUIRED 전부 ✓ 되는 순간 1회").
//   useReached100Report: when the derived checklist says all REQUIRED are ready (after L3 answer, compat settled),
//   record reached100At once (setupStore.markReached100 reads storage, so only the first caller in any tab wins) and send the event.
//   Setup100Watcher: mounted once in App so completion from L4 「준비했어요」, the set page 「이미 있어요」 or L3 answers is reported
//   at that moment, not only when L2 is next opened. It reads only ws-data requirements of the current type (no re-judgement, invariant 6).
import { useEffect, useMemo } from 'react';
import type { PublicRequirement, WsPageData } from '@ws/engine';
import { track } from '../events/track';
import { CAGE_ITEM_ID, useCage } from '../context/cageStore';
import { toDeriveOptions, useCageCompatState } from './cageCompat';
import { deriveChecklist, type ChecklistView } from './derive';
import { useSetup, type SetupV3 } from './setupStore';

export function useReached100Report(
  typeId: string | null,
  view: Pick<ChecklistView, 'allRequiredReady'>,
  setup: SetupV3 | null,
  markReached100: () => boolean,
): void {
  const answered = setup !== null && setup.answeredAt !== null;
  useEffect(() => {
    if (!typeId || !answered || !view.allRequiredReady || !setup || setup.reached100At) return;
    if (markReached100()) {
      const started = Date.parse(setup.startedAt);
      const elapsedSec = Number.isFinite(started) ? Math.max(0, Math.floor((Date.now() - started) / 1000)) : 0;
      track('setup_100_reached', { animalTypeId: typeId, elapsedSec });
    }
  }, [typeId, answered, view.allRequiredReady, setup, markReached100]);
}

/** Routes whose ws-data carries only part of a type's requirements — completion cannot be judged there. */
const PARTIAL_REQUIREMENTS = new Set<string>(['SUPPLY_ITEM_TYPE']);

export function Setup100Watcher({ page, typeId }: { page: WsPageData; typeId: string | null }): null {
  const id = typeId !== null && !PARTIAL_REQUIREMENTS.has(page.route.kind) ? typeId : null;
  const reqs: PublicRequirement[] = useMemo(
    () => (id ? page.data.requirements.filter((r) => r.animalTypeId === id) : []),
    [page.data.requirements, id],
  );
  const { setup, markReached100 } = useSetup(reqs.length > 0 && id ? id : '');
  const cageSchema = useMemo(() => reqs.find((r) => r.supplyItemId === CAGE_ITEM_ID)?.item.specSchema ?? null, [reqs]);
  // Only a pending report needs the cage compat (and its spec catalog load): answered ∧ reached100At empty.
  const pending = setup !== null && setup.answeredAt !== null && !setup.reached100At;
  const { cage } = useCage(pending && reqs.length > 0 && id ? id : '', { schema: cageSchema });
  const compatState = useCageCompatState(id ?? '', reqs, page.catalogUrl, pending ? cage : null);
  const view = useMemo(() => deriveChecklist(reqs, setup, toDeriveOptions(compatState)), [reqs, setup, compatState]);
  useReached100Report(reqs.length > 0 ? id : null, view, setup, markReached100);
  return null;
}
