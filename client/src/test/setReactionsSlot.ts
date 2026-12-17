// 시험 도우미(US-015): 세트 상세 하이드레이션 후 main 에서 반응 슬롯(data-ws-set-reactions)을 뺀 복제본.
//   프리렌더 ↔ 하이드레이션 동일 잠금은 이 슬롯 하나만 빼고 그대로 비교한다 — 슬롯 개수·내용(👍·⚠ 2버튼)은 여기서 같이 잠근다.
//   SET_DETAIL 은 정확히 1개, 그 밖의 라우트는 0개여야 한다.
import { expect } from 'vitest';
import { COPY } from '@ws/copy';

export function withoutSetReactions(main: Element): Element {
  const slots = main.querySelectorAll('[data-ws-set-reactions]');
  const isDetail = main.getAttribute('data-ws-route') === 'SET_DETAIL';
  expect(slots.length, 'set reaction slot count').toBe(isDetail ? 1 : 0);
  if (slots.length === 0) return main;
  const buttons = [...slots[0]!.querySelectorAll('button.ws-reaction')].map((b) => b.textContent ?? '');
  expect(buttons).toEqual([`\u{1F44D}${COPY.reaction.helpful}`, `⚠${COPY.reaction.recheck}`]);
  const clone = main.cloneNode(true) as Element;
  clone.querySelector('[data-ws-set-reactions]')!.remove();
  return clone;
}
