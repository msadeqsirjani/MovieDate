import { test, expect } from '@playwright/test';

test('home background stays stable while the library refreshes', async ({ page }) => {
  await page.setViewportSize({ width: 892, height: 988 });
  let polls = 0;
  const date = {
    id: 'example-date',
    owner: 'example-user',
    title: 'Movie night',
    media_id: null,
    position_ms: 0,
    expires_at: 2_000_000_000,
    updated_at: 1_900_000_000,
  };
  let roomList: (typeof date)[] = [];
  await page.route('**/api/v1/**', async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith('/auth/me')) {
      await route.fulfill({ json: { id: 'example-user', name: 'Test User' } });
    } else if (path.endsWith('/rooms')) {
      polls++;
      await route.fulfill({ json: roomList });
    } else {
      await route.fulfill({ json: [] });
    }
  });

  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Your dates' })).toBeVisible();
  expect((await page.request.get('/favicon.ico')).ok()).toBe(true);
  expect((await page.request.get('/apple-touch-icon.png')).ok()).toBe(true);
  await expect(page.getByRole('heading', { name: 'No dates yet' })).toBeVisible();
  await page.mouse.move(0, 0);

  const background = await page.evaluate(() => {
    const elements = [document.documentElement, document.body, document.getElementById('root')!];
    return {
      colors: elements.map((element) => getComputedStyle(element).backgroundColor),
      heights: elements.map((element) => element.getBoundingClientRect().height),
      viewport: window.innerHeight,
    };
  });
  // The page color is painted once on <html>; wrappers stay transparent so no
  // second tone appears (stacked layers render differently on wide-gamut screens).
  expect(background.colors[0]).toBe('rgb(13, 14, 16)');
  expect(background.colors.slice(1)).toEqual(['rgba(0, 0, 0, 0)', 'rgba(0, 0, 0, 0)']);
  expect(background.heights.every((height) => height >= background.viewport)).toBe(true);

  const before = await page.screenshot({ clip: { x: 0, y: 800, width: 892, height: 188 } });
  const initialPolls = polls;
  await expect.poll(() => polls, { timeout: 12_000 }).toBeGreaterThanOrEqual(initialPolls + 2);
  await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())));

  const after = await page.screenshot({ clip: { x: 0, y: 800, width: 892, height: 188 } });
  expect(after.equals(before)).toBe(true);

  roomList = [date];
  const dateCard = page.getByRole('button', { name: 'Open Movie night', exact: true });
  await expect(dateCard).toBeVisible();
  await dateCard.evaluate((element) => element.setAttribute('data-poll-check', 'original'));
  const updatedPolls = polls;
  await expect.poll(() => polls, { timeout: 12_000 }).toBeGreaterThanOrEqual(updatedPolls + 2);
  await expect(dateCard).toHaveAttribute('data-poll-check', 'original');
});
