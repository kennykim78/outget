// 1221 #3·#6: 건너뛰기 링크는 포커스를 본문으로 옮기고, 인쇄에는 헤더 메뉴가 나오지 않는다.
import { test, expect } from './support/fixtures';

for (const path of ['/', '/vet']) {
  test(`건너뛰기 링크 → 본문 포커스, 인쇄에 메뉴 없음: ${path}`, async ({ page }) => {
    await page.goto(path);
    await page.waitForLoadState('networkidle');
    await page.keyboard.press('Tab');
    await page.keyboard.press('Enter');
    await expect(page.locator('main#main')).toBeFocused();

    await page.emulateMedia({ media: 'print' });
    await expect(page.locator('#ws-nav')).toBeHidden();
    await expect(page.locator('.ws-menu-btn')).toBeHidden();
  });
}

test.describe('JS 없음', () => {
  test.use({ javaScriptEnabled: false });
  test('건너뛰기 링크 → 본문 포커스, 인쇄에 메뉴 없음', async ({ page }) => {
    await page.goto('/');
    await page.keyboard.press('Tab');
    await page.keyboard.press('Enter');
    await expect(page.locator('main#main')).toBeFocused();
    await page.emulateMedia({ media: 'print' });
    await expect(page.locator('#ws-nav')).toBeHidden();
  });
});
