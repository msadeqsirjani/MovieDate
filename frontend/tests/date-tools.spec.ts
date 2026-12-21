import { test, expect, Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const origin = 'http://127.0.0.1:18080';
const file = join(mkdtempSync(join(tmpdir(), 'moviedate-tools-')), 'Watchlist movie.mp4');
test.beforeAll(() => {
  execFileSync('ffmpeg', [
    '-v',
    'error',
    '-y',
    '-f',
    'lavfi',
    '-i',
    'testsrc2=size=320x180:rate=24',
    '-t',
    '18',
    '-c:v',
    'libx264',
    '-pix_fmt',
    'yuv420p',
    '-threads',
    '1',
    '-movflags',
    '+faststart',
    file,
  ]);
});
async function account(page: Page, name: string) {
  expect(
    (
      await page.request.post('/api/v1/auth/register', {
        headers: { Origin: origin },
        data: { name, password: 'MovieNight!123' },
      })
    ).ok(),
  ).toBe(true);
  await page.goto('/');
}
async function tools(page: Page) {
  await page.getByRole('button', { name: 'Screening options' }).click();
  await page.getByRole('button', { name: 'Date tools', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'Date tools' })).toBeVisible();
}

test('shared plan, scheduling, chat, reactions and bookmarks work across both viewers', async ({
  browser,
}) => {
  const first = await browser.newContext();
  const second = await browser.newContext();
  try {
    const host = await first.newPage();
    const guest = await second.newPage();
    await account(host, 'Planning host');
    await account(guest, 'Planning guest');
    await host.getByRole('button', { name: 'Create a date' }).click();
    await host.getByRole('button', { name: 'Create date', exact: true }).click();
    await host.getByRole('button', { name: 'Invite partner' }).click();
    const invite = await host.getByLabel('Invitation link').inputValue();
    await host.getByRole('button', { name: 'Close dialog' }).click();
    await guest.goto(invite);
    await expect(host.getByText('Together', { exact: true })).toBeVisible();
    await tools(host);
    await tools(guest);
    await host.getByRole('button', { name: /^Date:/ }).click();
    await host.getByRole('dialog', { name: 'Choose a date' }).press('ArrowRight');
    await host.getByRole('dialog', { name: 'Choose a date' }).press('Enter');
    await host.getByRole('button', { name: 'Save schedule' }).click();
    await expect(guest.locator('.schedule-card')).toBeVisible();
    await expect(guest.getByRole('button', { name: 'Add to calendar' })).toBeVisible();
    await host.getByLabel('Movie title', { exact: true }).fill('Next movie');
    await host.getByRole('button', { name: 'Add to watchlist' }).click();
    await expect(guest.getByText('Next movie', { exact: true })).toBeVisible();
    await guest.getByRole('checkbox', { name: 'Mark Next movie watched' }).click();
    await expect(host.getByRole('checkbox', { name: 'Mark Next movie watched' })).toBeChecked();
    await host.getByRole('button', { name: 'Chat', exact: true }).click();
    await guest.getByRole('button', { name: 'Chat', exact: true }).click();
    await guest.getByLabel('Chat message').fill('Ready for the movie!');
    await guest.getByRole('button', { name: 'Send message' }).click();
    await expect(host.getByText('Ready for the movie!', { exact: true })).toBeVisible();
    await host.getByRole('button', { name: 'Close date tools' }).click();
    await guest.getByRole('button', { name: 'Close date tools' }).click();
    await host.getByRole('button', { name: 'React', exact: true }).click();
    await host.getByRole('button', { name: 'React ❤️' }).click();
    await expect(guest.locator('.reaction-flight')).toContainText('❤️');
    await host.getByRole('button', { name: 'React 👍' }).click();
    await expect(guest.locator('.reaction-flight').filter({ hasText: '👍' })).toBeVisible();
    await host.getByRole('button', { name: 'React', exact: true }).click();
    await host.getByRole('button', { name: 'Library', exact: true }).click();
    await host.locator('input[type=file]').setInputFiles(file);
    await host.getByRole('button', { name: 'Select Watchlist movie.mp4' }).click({ timeout: 45000 });
    await expect(host.getByText('Ready together', { exact: true })).toBeVisible();
    await host.getByRole('button', { name: 'Forward 10 seconds' }).click();
    await expect.poll(() => host.locator('video').evaluate((video) => video.currentTime)).toBeGreaterThan(9);
    await host.getByRole('button', { name: 'Screening options' }).click();
    await host.getByRole('button', { name: 'Continue watching' }).click();
    await host.getByLabel('Bookmark name').fill('Favorite moment');
    await host.getByRole('button', { name: 'Add bookmark' }).click();
    await guest.getByRole('button', { name: 'Screening options' }).click();
    await guest.getByRole('button', { name: 'Continue watching' }).click();
    await expect(guest.getByText('Favorite moment', { exact: true })).toBeVisible();
    await guest.getByRole('button', { name: 'Play bookmark Favorite moment' }).click();
    await expect.poll(() => guest.locator('video').evaluate((video) => video.currentTime)).toBeGreaterThan(9);
    await host.getByRole('button', { name: 'Close date tools' }).click();
    await host.getByRole('button', { name: 'Leave date' }).click();
    await expect(host.locator('.date-schedule')).toBeVisible();
    await host.getByRole('button', { name: 'Open Movie night' }).click();
    await tools(host);
    await host.getByRole('button', { name: 'Chat', exact: true }).click();
    await expect(host.getByText('Ready for the movie!', { exact: true })).toBeVisible();
  } finally {
    await first.close();
    await second.close();
  }
});
