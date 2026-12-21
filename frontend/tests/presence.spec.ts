import { test, expect, Page } from '@playwright/test';

const origin = 'http://127.0.0.1:18080';
const password = 'MovieNight!123';
async function account(page: Page, name: string, method = 'register') {
  const response = await page.request.post(`/api/v1/auth/${method}`, {
    headers: { Origin: origin },
    data: { name, password },
  });
  expect(response.ok()).toBeTruthy();
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Your dates' })).toBeVisible();
}

test('presence only shows online users and revokes every tab of a signed-out session', async ({
  browser,
}) => {
  const hostContext = await browser.newContext();
  const guestContext = await browser.newContext();
  const independentContext = await browser.newContext();
  try {
    const host = await hostContext.newPage();
    const guest = await guestContext.newPage();
    const independent = await independentContext.newPage();
    await account(host, 'Presence host');
    await account(guest, 'Presence guest');
    await host.getByRole('button', { name: 'Create a date' }).click();
    await host.getByRole('button', { name: 'Create date', exact: true }).click();
    await host.getByRole('button', { name: 'Invite partner' }).click();
    const link = await host.getByLabel('Invitation link').inputValue();
    await host.getByRole('button', { name: 'Close dialog' }).click();
    const roomUrl = host.url();
    await guest.goto(link);
    await expect(host.getByText('Together', { exact: true })).toBeVisible();
    await expect(host.locator('.presence-avatars .avatar')).toHaveCount(2);
    const sibling = await guestContext.newPage();
    await sibling.goto(roomUrl);
    await expect(sibling.getByText('Together', { exact: true })).toBeVisible();
    await account(independent, 'Presence guest', 'login');
    await independent.goto(roomUrl);
    await expect(independent.getByText('Together', { exact: true })).toBeVisible();

    await guest.getByRole('button', { name: 'Leave date' }).click();
    await guest.getByRole('button', { name: 'Sign out', exact: true }).click();
    await expect(guest.getByRole('heading', { name: 'Welcome back' })).toBeVisible();
    await expect(sibling.getByRole('heading', { name: 'Welcome back' })).toBeVisible();
    await expect(independent.getByText('Together', { exact: true })).toBeVisible();
    await expect(host.locator('.presence-avatars .avatar')).toHaveCount(2);
    await independent.close();
    await expect(host.getByText('Partner left', { exact: true })).toBeVisible();
    await expect(host.locator('.presence-avatars .avatar')).toHaveCount(1);
    await expect(host.getByRole('button', { name: 'Share date link' })).toBeVisible();
    await account(guest, 'Presence guest', 'login');
    await guest.goto(roomUrl);
    await expect(host.getByText('Together', { exact: true })).toBeVisible();
    await expect(host.locator('.presence-avatars .avatar')).toHaveCount(2);
  } finally {
    await hostContext.close();
    await guestContext.close();
    await independentContext.close();
  }
});
