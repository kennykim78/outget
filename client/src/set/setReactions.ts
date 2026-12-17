// US-015 — 세트 상세(구성안)의 👍·⚠ 반응 슬롯. 프리렌더 HTML 은 그대로 두고 마운트 후 main 안에 빈 div 하나만 만든다
//   (내용은 StaticMain 이 ReactionBar 포털로 그린다 — 문구·이벤트·저장은 ReactionBar/reactionStore 한 곳).
//   대상 id = main[data-ws-set](= 노출 SetupBundle id, 서버 knownTargetIds 에 포함). 형식은 서버 TARGET_ID_RE 와 같은 isWsId — 밖이면 슬롯 0.
//   위치: 「구매 목록」 CTA 뒤(없으면 품목 목록 뒤, 그것도 없으면 main 끝). 반응은 노출·정렬·판정에 영향 0(불변식 ③).
import { isWsId } from '../lib/storage';

export interface SetReactionSlot {
  el: HTMLElement;
  bundleId: string;
}

export function mountSetReactions(main: HTMLElement): SetReactionSlot | null {
  const bundleId = main.getAttribute('data-ws-set');
  if (!isWsId(bundleId)) return null;
  const el = document.createElement('div');
  el.className = 'ws-set-reactions';
  el.setAttribute('data-ws-set-reactions', '');
  const anchor = main.querySelector(':scope > .ws-set-cta') ?? [...main.querySelectorAll(':scope > ol.ws-set-items, :scope > details.ws-set-empties')].pop() ?? null;
  if (anchor) anchor.after(el);
  else main.append(el);
  return { el, bundleId };
}
