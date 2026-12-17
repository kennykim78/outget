// US-015: 구성안(세트 상세) 페이지에도 👍 도움됐어요 · ⚠ 다시 확인해 주세요 2버튼(ReactionBar 재사용, targetType=BUNDLE).
//   프리렌더 HTML 은 바꾸지 않는다 — StaticMain 이 마운트 후 main 안에 슬롯 하나를 만들어 포털로 그린다.
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { COPY } from '@ws/copy';
import StaticMain from '../app/StaticMain';
import { reactionApi } from '../reaction/reactionStore';
import { setTrackerForTest, type Tracker } from '../events/track';

const detailHtml = (setId: string | null): string =>
  `<main class="ws-page ws-set-page" data-ws-route="SET_DETAIL" data-ws-type="golden"${setId === null ? '' : ` data-ws-set="${setId}"`}>` +
  `<h1>골든햄스터 · 기본 세트</h1><ol class="ws-set-items"><li class="ws-set-row ws-set-row--empty" data-ws-set-item="cage"><h2 class="ws-set-row-item">케이지</h2></li></ol>` +
  `<p class="ws-set-cta"><a class="ws-btn ws-btn--fill" href="/x/buy" data-ws-set-buy>buy</a></p>` +
  `<section class="ws-set-find"><h2>find</h2></section></main>`;

let send: ReturnType<typeof vi.fn<typeof reactionApi.send>>;
const calls: Array<[string, unknown]> = [];

beforeEach(() => {
  localStorage.clear();
  calls.length = 0;
  send = vi.fn<typeof reactionApi.send>(() => Promise.resolve());
  vi.spyOn(reactionApi, 'send').mockImplementation(send);
  const fake: Tracker = { track: (n, p) => void calls.push([n, p]), flush: () => undefined, dispose: () => undefined };
  setTrackerForTest(fake);
});

afterEach(() => {
  vi.restoreAllMocks();
  setTrackerForTest(null);
});

describe('US-015 세트 상세 반응 버튼', () => {
  it('SET_DETAIL: 두 버튼이 main 안, 구매 목록 CTA 뒤에 그려진다', () => {
    render(<StaticMain kind="SET_DETAIL" html={detailHtml('golden-basic')} />);
    const helpful = screen.getByRole('button', { name: new RegExp(COPY.reaction.helpful) });
    const recheck = screen.getByRole('button', { name: new RegExp(COPY.reaction.recheck) });
    const slot = helpful.closest('[data-ws-set-reactions]');
    expect(slot).not.toBeNull();
    expect(slot?.contains(recheck)).toBe(true);
    expect(slot?.closest('main')).not.toBeNull();
    expect(slot?.previousElementSibling).toHaveClass('ws-set-cta');
  });

  it('👍 = BUNDLE·세트 id 로 POST, 이벤트 reaction_helpful{targetType, targetId}', () => {
    render(<StaticMain kind="SET_DETAIL" html={detailHtml('golden-basic')} />);
    act(() => {
      fireEvent.click(screen.getByRole('button', { name: new RegExp(COPY.reaction.helpful) }));
    });
    expect(send).toHaveBeenCalledWith('POST', { targetType: 'BUNDLE', targetId: 'golden-basic', kind: 'HELPFUL' });
    expect(calls).toContainEqual(['reaction_helpful', { targetType: 'BUNDLE', targetId: 'golden-basic' }]);
  });

  it('세트 id 가 없거나 서버 형식(TARGET_ID_RE) 밖이면 버튼 0', () => {
    const { unmount } = render(<StaticMain kind="SET_DETAIL" html={detailHtml(null)} />);
    expect(screen.queryByRole('button', { name: new RegExp(COPY.reaction.helpful) })).toBeNull();
    unmount();
    render(<StaticMain kind="SET_DETAIL" html={detailHtml('Bad_Id')} />);
    expect(screen.queryByRole('button', { name: new RegExp(COPY.reaction.helpful) })).toBeNull();
  });

  it('구매 목록(SET_BUY)에는 그리지 않는다', () => {
    render(<StaticMain kind="SET_BUY" html={detailHtml('golden-basic').replace('SET_DETAIL', 'SET_BUY')} />);
    expect(screen.queryByRole('button', { name: new RegExp(COPY.reaction.helpful) })).toBeNull();
  });

  it('해제 시 슬롯을 걷어 낸다(프리렌더 본문만 남음)', () => {
    const { unmount, container } = render(<StaticMain kind="SET_DETAIL" html={detailHtml('golden-basic')} />);
    const main = container.querySelector('main');
    expect(main?.querySelector('[data-ws-set-reactions]')).not.toBeNull();
    unmount();
    expect(main?.querySelector('[data-ws-set-reactions]')).toBeNull();
  });
});
