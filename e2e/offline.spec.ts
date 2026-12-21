// 빌드된 서비스 워커 — 오프라인에서 처음 여는 페이지는 offline.html, 본 적 있는 페이지는 캐시에서.
import { test, expect } from './support/fixtures';

test('오프라인: 처음 여는 페이지 → 안내, 본 페이지 → 캐시', async ({ newContext }) => {
  const context = await newContext({ serviceWorkers: 'allow' });
  const page = await context.newPage();
  await page.goto('/');
  // 첫 방문 페이지는 워커가 잡지 않는다(clientsClaim 없음) — 활성화를 기다린 뒤 다시 연다.
  await page.evaluate(async () => void (await navigator.serviceWorker.ready));
  await page.reload(); // 워커를 거친 문서 이동 — '/' 가 ws-html 에 담긴다.
  const seenTitle = await page.title();
  await expect.poll(() => page.evaluate(async () => (await (await caches.open('ws-html')).keys()).length)).toBeGreaterThan(0);

  await context.setOffline(true);
  await page.goto('/hamster');
  await expect(page.locator('h1')).toHaveText('지금은 인터넷에 연결되어 있지 않아요');
  await page.locator('a[href="/"]').click();
  await expect(page).toHaveTitle(seenTitle);
});

test('offline: the page of the very first visit opens from cache', async ({ newContext }) => {
  const context = await newContext({ serviceWorkers: 'allow' });
  const page = await context.newPage();
  await page.goto('/hamster');
  const title = await page.title();
  const cached = () => page.evaluate(async () => !!(await (await caches.open('ws-html')).match(location.href)));
  await expect.poll(cached).toBe(true);

  await context.setOffline(true);
  await page.reload();
  await expect(page).toHaveTitle(title);
});
