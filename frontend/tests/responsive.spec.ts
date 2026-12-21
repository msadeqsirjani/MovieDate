import { test, expect } from '@playwright/test';
import { join } from 'node:path';

test('phone layout has no horizontal overflow', async ({ browser }) => {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  });
  const page = await context.newPage();
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible();
  if (process.env.MOVIEDATE_SCREENSHOTS)
    await page.screenshot({
      path: join(process.env.MOVIEDATE_SCREENSHOTS, 'phone-sign-in.png'),
      fullPage: true,
    });
  await page.getByRole('button', { name: 'Create an account' }).click();
  await page.getByLabel('Username', { exact: true }).fill('Mobile');
  await page.getByLabel('Password', { exact: true }).fill('MovieNight!123');
  await page.getByRole('button', { name: 'Create account', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Your dates' })).toBeVisible();
  const actions = page.locator('.landing-actions > *');
  await expect(actions).toHaveCount(2);
  expect(
    await actions.evaluateAll((items) => items.every((item) => item.getBoundingClientRect().height >= 44)),
  ).toBe(true);
  if (process.env.MOVIEDATE_SCREENSHOTS) {
    await page.screenshot({
      path: join(process.env.MOVIEDATE_SCREENSHOTS, 'phone-home.png'),
      fullPage: true,
    });
    await page.getByRole('button', { name: 'Library', exact: true }).click();
    await expect(page.getByRole('dialog', { name: 'Movie library' })).toBeVisible();
    await page.screenshot({
      path: join(process.env.MOVIEDATE_SCREENSHOTS, 'phone-library.png'),
      fullPage: true,
    });
    await page.getByRole('button', { name: 'Close library' }).click();
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    await expect(page.getByRole('dialog', { name: 'Settings' })).toBeVisible();
    await page.screenshot({
      path: join(process.env.MOVIEDATE_SCREENSHOTS, 'phone-settings.png'),
      fullPage: true,
    });
    await page.getByRole('button', { name: 'Close dialog' }).click();
  }
  await page.getByRole('button', { name: 'Create a date' }).click();
  await page.getByRole('button', { name: 'Create date', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Movie night' })).toBeVisible();
  const invite = page.getByRole('button', { name: 'Invite partner' });
  await expect(invite).toBeVisible();
  await expect(invite.locator('svg')).toBeVisible();
  await expect(invite.getByText('Invite', { exact: true })).toBeHidden();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await page.setViewportSize({ width: 320, height: 640 });
  await expect(invite).toBeVisible();
  await expect(invite.locator('svg')).toBeVisible();
  expect(await invite.evaluate((button) => button.getBoundingClientRect().width)).toBeGreaterThanOrEqual(44);
  expect(
    await page.locator('.call-info').evaluate((header) => header.getBoundingClientRect().height),
  ).toBeLessThanOrEqual(68);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  await page.setViewportSize({ width: 390, height: 844 });
  if (process.env.MOVIEDATE_SCREENSHOTS)
    await page.screenshot({
      path: join(process.env.MOVIEDATE_SCREENSHOTS, 'phone-room.png'),
      fullPage: true,
    });
  await context.close();
});
