import { test, expect, Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const origin = 'http://127.0.0.1:18080';
const name = 'Temporary date';
const file = join(mkdtempSync(join(tmpdir(), 'moviedate-delete-date-')), 'Shared film.mp4');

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
    '5',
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

async function account(page: Page, username: string) {
  const response = await page.request.post('/api/v1/auth/register', {
    headers: { Origin: origin },
    data: { name: username, password: 'MovieNight!123' },
  });
  expect(response.status()).toBe(200);
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Your dates' })).toBeVisible();
}

async function invite(host: Page, guest: Page) {
  await host.getByRole('button', { name: 'Invite partner' }).click();
  const link = await host.getByLabel('Invitation link').inputValue();
  await host.getByRole('button', { name: 'Close dialog' }).click();
  await guest.getByLabel('Invitation link or code').fill(link);
  await guest.getByRole('button', { name: 'Join date', exact: true }).click();
  await expect(guest.getByRole('heading', { name })).toBeVisible();
}

test('partners can remove their membership and creators can delete a date without deleting movies', async ({
  browser,
}) => {
  const hostContext = await browser.newContext();
  const guestContext = await browser.newContext();
  const outsiderContext = await browser.newContext();
  try {
    const host = await hostContext.newPage();
    const guest = await guestContext.newPage();
    const outsider = await outsiderContext.newPage();
    await account(host, 'Date owner');
    await account(guest, 'Date partner');
    await account(outsider, 'Date outsider');
    await host.getByRole('button', { name: 'Create a date' }).click();
    await host.getByLabel('Date name').fill(name);
    await host.getByRole('button', { name: 'Create date', exact: true }).click();
    await expect(host.getByRole('heading', { name })).toBeVisible();
    const id = new URLSearchParams(new URL(host.url()).hash.slice(1)).get('room')!;
    const path = `/api/v1/rooms/${id}`;
    expect((await outsider.request.delete(path, { headers: { Origin: origin } })).status()).toBe(404);
    await invite(host, guest);
    await guest.getByRole('button', { name: 'Library', exact: true }).click();
    await guest.locator('input[type=file]').setInputFiles(file);
    await guest.getByRole('button', { name: 'Select Shared film.mp4' }).click({ timeout: 45_000 });
    await expect(host.getByText('Ready together', { exact: true })).toBeVisible();
    const mediaId = (await (await guest.request.get(path)).json()).state.media_id;
    const sibling = await guestContext.newPage();
    await sibling.goto(`/#room=${id}`);
    await expect(sibling.getByRole('heading', { name })).toBeVisible();

    await guest.getByRole('button', { name: 'Leave date' }).click();
    await guest.getByRole('button', { name: `Remove ${name}`, exact: true }).click();
    const removal = guest.getByRole('dialog', { name: 'Remove date?' });
    await removal.getByRole('button', { name: 'Cancel' }).click();
    await expect(guest.getByRole('button', { name: `Remove ${name}`, exact: true })).toBeVisible();
    await guest.getByRole('button', { name: `Remove ${name}`, exact: true }).click();
    await removal.getByRole('button', { name: 'Remove date', exact: true }).click();
    await expect(guest.getByRole('heading', { name: 'No dates yet' })).toBeVisible();
    await expect(sibling.getByRole('heading', { name: 'Your dates' })).toBeVisible();
    await expect(host.getByRole('heading', { name: 'Choose a movie' })).toBeVisible();
    expect((await guest.request.get(path)).status()).toBe(404);
    expect((await host.request.get(`/api/v1/media/${mediaId}/content`)).status()).toBe(404);
    expect((await guest.request.get(`/api/v1/media/${mediaId}/content`)).status()).toBe(200);
    await sibling.close();

    await invite(host, guest);
    await guest.getByRole('button', { name: 'Library', exact: true }).click();
    await guest.getByRole('button', { name: 'Select Shared film.mp4' }).click();
    await expect(host.getByText('Ready together', { exact: true })).toBeVisible();
    await host.getByRole('button', { name: 'Leave date' }).click();
    await host.getByRole('button', { name: `Delete ${name}`, exact: true }).click();
    await host
      .getByRole('dialog', { name: 'Delete date?' })
      .getByRole('button', { name: 'Delete date', exact: true })
      .click();
    await expect(host.getByRole('heading', { name: 'No dates yet' })).toBeVisible();
    await expect(guest.getByRole('heading', { name: 'Your dates' })).toBeVisible();
    await expect(guest.getByRole('heading', { name: 'No dates yet' })).toBeVisible();
    expect((await host.request.get(path)).status()).toBe(404);
    expect((await guest.request.get(path)).status()).toBe(404);
    expect((await guest.request.get(`/api/v1/media/${mediaId}/content`)).status()).toBe(200);
  } finally {
    await hostContext.close();
    await guestContext.close();
    await outsiderContext.close();
  }
});
