// 미구현 라우트(FAMILY·SETUP·SUPPLIES·SUPPLY_ITEM(_TYPE)·VET(_REGION)·CREDITS·PRIVACY·TIPS·NOT_FOUND)의 본문 = 같은 문서의 프리렌더 main 보관분(D2, US-024).
//   HTML 출처는 captureStatic(같은 문서, 빌드 산출물)뿐 — 외부·다른 문서 HTML 0(불변식 ①). innerHTML 경로는 여기 한 곳(R5 — 딥링크 레이어는 ws-data 로 React 렌더).
//   보관분이 없으면(dev·shell.html) 빈 main(데이터 없이 내용을 지어내지 않음).
//   S9·S10: 세트 상세·구매 목록·/search 는 같은 보관 본문 위에 점진 향상(enhanceStatic) — 저장 상태가 없으면 DOM 변화 0.
//   US-015: 세트 상세는 마운트 후 반응 슬롯(setReactions) 하나에 ReactionBar(BUNDLE)를 포털로 — 프리렌더 HTML 변화 0.
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { PublicRequirement, RouteKind } from '@ws/engine';
import ReactionBar from '../reaction/ReactionBar';
import { enhanceStatic } from '../set/enhance';
import { mountSetReactions, type SetReactionSlot } from '../set/setReactions';

export interface StaticMainProps {
  kind: RouteKind;
  html: string | null;
  /** ws-data requirements — set pages read priority for item_checked / item_unchecked (US-005). */
  requirements?: readonly PublicRequirement[];
}

export default function StaticMain({ kind, html, requirements }: StaticMainProps) {
  const ref = useRef<HTMLDivElement>(null);
  const [slot, setSlot] = useState<SetReactionSlot | null>(null);
  useEffect(() => {
    const main = ref.current?.querySelector<HTMLElement>(':scope > main');
    if (!main) return undefined;
    const off = enhanceStatic(main, kind, requirements);
    const s = kind === 'SET_DETAIL' ? mountSetReactions(main) : null;
    setSlot(s);
    return () => {
      off?.();
      s?.el.remove();
      setSlot(null);
    };
  }, [kind, html, requirements]);
  if (!html) return <main id="main" tabIndex={-1} className="ws-page" data-ws-route={kind} data-ws-static="empty" />;
  // 보관한 outerHTML 은 main.ws-page 자체 — 감싸는 요소는 레이아웃에 끼지 않게 display: contents.
  return (
    <>
      <div ref={ref} className="ws-static-main" data-ws-static="main" dangerouslySetInnerHTML={{ __html: html }} />
      {slot ? createPortal(<ReactionBar targetType="BUNDLE" targetId={slot.bundleId} />, slot.el) : null}
    </>
  );
}
