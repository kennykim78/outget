// 저장 불가(localStorage 접근 차단) 기기에서는 L8 이 「이 기기에는 그대로 남아 있어요」를 말하지 않는다.
//   wsStorage 는 모듈 단일 객체 — 파일별 격리라 다른 테스트에 영향 없음.
import { act, render, screen } from '@testing-library/react';
import { COPY } from '@ws/copy';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { LayerPageProvider } from '../app/layerPage';
import { layerRegistry } from '../app/layerRegistry';
import { setTrackerForTest } from '../events/track';
import { golden, pageOf, req } from '../test/fixtures';
import LayerHost from '../ui/layer/LayerHost';
import { layerStore } from '../ui/layer/useLayer';

const PAGE = pageOf('TYPE', { requirements: [req('cage', 'REQUIRED', '합성케이지')] }, { typeId: golden.id });
let root: HTMLElement;

beforeAll(() => {
  vi.spyOn(window, 'localStorage', 'get').mockImplementation(() => {
    throw new DOMException('denied', 'SecurityError');
  });
  setTrackerForTest({ track: () => undefined, flush: () => undefined, dispose: () => undefined });
  root = document.createElement('div');
  root.id = 'root';
  root.dataset.wsPrivacy = 'off';
  document.body.append(root);
});
afterAll(() => {
  vi.restoreAllMocks();
  setTrackerForTest(null);
  root.remove();
});

it('저장 불가 → 기기에 남는다고 하지 않고, 기존 저장 불가 문구를 보인다', async () => {
  render(
    <LayerPageProvider page={PAGE}>
      <LayerHost registry={layerRegistry} />
    </LayerPageProvider>,
  );
  act(() => layerStore.open('L8', {}, { url: '/save' }));
  const d = await screen.findByRole('dialog', { name: COPY.save.title }, { timeout: 15000 });
  await screen.findByText(COPY.checklist.storageUnavailable, { exact: false }, { timeout: 15000 });
  expect(d.textContent).not.toContain('이 기기에는 그대로 남아 있어요');
  expect(d.textContent).toContain(`${COPY.save.unavailableShort}. ${COPY.checklist.storageUnavailable}`);
  act(() => layerStore.resetForTest());
});
