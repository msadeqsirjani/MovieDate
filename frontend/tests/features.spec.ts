import { test, expect, Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { RoomDetails, Storage } from '../src/api';

const directory = mkdtempSync(join(tmpdir(), 'moviedate-features-'));
const movie = join(directory, 'Feature checks.mkv');
const password = 'MovieNight!123';

test.beforeAll(() => {
  const subtitles = join(directory, 'subtitles.srt');
  writeFileSync(subtitles, '1\n00:00:00,000 --> 00:00:20,000\nMovieDate captions\n');
  execFileSync('ffmpeg', [
    '-v',
    'error',
    '-y',
    '-f',
    'lavfi',
    '-i',
    'testsrc2=size=320x180:rate=24',
    '-f',
    'lavfi',
    '-i',
    'sine=frequency=440:sample_rate=44100',
    '-i',
    subtitles,
    '-t',
    '30',
    '-c:v',
    'libx264',
    '-preset',
    'ultrafast',
    '-pix_fmt',
    'yuv420p',
    '-threads',
    '1',
    '-c:a',
    'aac',
    '-c:s',
    'srt',
    movie,
  ]);
});

async function register(page: Page, name: string) {
  await page.goto('/');
  await page.getByRole('button', { name: 'Create an account' }).click();
  await page.getByLabel('Username', { exact: true }).fill(name);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Create account', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Your dates' })).toBeVisible();
}

async function roomState(page: Page): Promise<RoomDetails> {
  const id = new URLSearchParams(new URL(page.url()).hash.slice(1)).get('room');
  const response = await page.request.get(`/api/v1/rooms/${id}`);
  expect(response.ok()).toBeTruthy();
  return response.json();
}

async function menu(page: Page, action: string) {
  await page.getByRole('button', { name: 'Screening options' }).click();
  await page.getByRole('button', { name: action, exact: true }).click();
}

async function storage(page: Page): Promise<Storage> {
  return (await page.request.get('/api/v1/settings')).json();
}

test('settings, captions, countdown, end, remove and delete work through the interface', async ({
  browser,
}) => {
  const hostContext = await browser.newContext({
    permissions: ['notifications', 'clipboard-read', 'clipboard-write'],
  });
  const guestContext = await browser.newContext();
  try {
    const host = await hostContext.newPage();
    const guest = await guestContext.newPage();
    const errors: string[] = [];
    host.on('pageerror', (error) => errors.push(error.message));
    guest.on('pageerror', (error) => errors.push(error.message));
    await register(host, 'Feature Host');
    await register(guest, 'Feature Guest');

    await host.getByRole('button', { name: 'Settings', exact: true }).click();
    const settings = host.getByRole('dialog', { name: 'Settings' });
    await expect(settings.getByText('0 B of 30.0 GB used', { exact: false })).toBeVisible();
    const notifications = settings.getByRole('checkbox', {
      name: 'Partner joined notifications',
      exact: false,
    });
    await notifications.check();
    await expect
      .poll(() => host.evaluate(() => localStorage.getItem('moviedate-partner-notifications')))
      .toBe('true');
    await host.reload();
    await host.getByRole('button', { name: 'Settings', exact: true }).click();
    await expect(notifications).toBeChecked();
    await settings.getByRole('button', { name: 'Close dialog' }).click();

    await host.getByRole('button', { name: 'Create a date' }).click();
    await host.getByLabel('Date name').fill('Feature screening');
    await host.getByRole('button', { name: 'Create date', exact: true }).click();
    await host.getByRole('button', { name: 'Invite partner' }).click();
    const inviteInput = host.getByLabel('Invitation link');
    const firstLink = await inviteInput.inputValue();
    await host.getByRole('button', { name: 'New link' }).click();
    await expect(inviteInput).not.toHaveValue(firstLink);
    const invitation = await inviteInput.inputValue();
    await host.getByRole('button', { name: 'Copy link' }).click();
    await expect(host.getByRole('button', { name: 'Copied' })).toBeVisible();
    await host.getByRole('button', { name: 'Close dialog' }).click();
    await guest.getByLabel('Invitation link or code').fill(invitation);
    await guest.getByRole('button', { name: 'Join date', exact: true }).click();
    await expect(guest.getByRole('heading', { name: 'Feature screening' })).toBeVisible();
    await expect(host.getByText('Together', { exact: true })).toBeVisible();
    await expect(host.locator('.room-toast.join')).toContainText('Feature Guest joined');

    await menu(host, 'Screening settings');
    await expect(settings.getByText('Partner joined notifications')).toHaveCount(0);
    const policy = settings.getByRole('checkbox', { name: 'Pause if a partner buffers', exact: false });
    await expect(policy).toBeChecked();
    await policy.click();
    await expect.poll(async () => (await roomState(host)).state.pause_on_buffer).toBe(false);
    await settings.getByRole('button', { name: 'Close dialog' }).click();
    await menu(guest, 'Screening settings');
    const guestSettings = guest.getByRole('dialog', { name: 'Settings' });
    const guestPolicy = guestSettings.getByRole('checkbox', {
      name: 'Pause if a partner buffers',
      exact: false,
    });
    await expect(guestPolicy).not.toBeChecked();
    await guestPolicy.click();
    await expect.poll(async () => (await roomState(host)).state.pause_on_buffer).toBe(true);
    await guestSettings.getByRole('button', { name: 'Close dialog' }).click();

    await host.getByRole('button', { name: 'Library', exact: true }).click();
    await host.locator('input[type=file]').setInputFiles(movie);
    const select = host.getByRole('button', { name: 'Select Feature checks.mkv' });
    await expect(select).toBeVisible({ timeout: 60_000 });
    expect((await storage(host)).used_bytes).toBeGreaterThan(0);
    await select.click();
    await expect(host.getByText('Ready together', { exact: true })).toBeVisible();
    await expect(guest.getByText('Ready together', { exact: true })).toBeVisible();
    await host.getByRole('button', { name: 'Captions', exact: true }).click();
    await expect
      .poll(() => host.locator('video').evaluate((video) => video.textTracks[0]?.mode))
      .toBe('showing');
    await expect
      .poll(() => guest.locator('video').evaluate((video) => video.textTracks[0]?.mode))
      .toBe('disabled');
    await host.getByRole('button', { name: 'Captions', exact: true }).click();
    await expect
      .poll(() => host.locator('video').evaluate((video) => video.textTracks[0]?.mode))
      .toBe('disabled');
    await host.getByRole('button', { name: 'Fullscreen', exact: true }).click();
    await expect.poll(() => host.evaluate(() => !!document.fullscreenElement)).toBe(true);
    await host.getByRole('button', { name: 'Exit fullscreen' }).click();
    await expect.poll(() => host.evaluate(() => !!document.fullscreenElement)).toBe(false);

    await menu(host, 'Start countdown');
    await expect(host.getByText('Starting together')).toBeVisible();
    await expect.poll(() => guest.locator('video').evaluate((video) => video.paused)).toBe(false);
    await menu(guest, 'End screening');
    await guest
      .getByRole('dialog', { name: 'End this screening?' })
      .getByRole('button', { name: 'End screening' })
      .click();
    await expect.poll(async () => (await roomState(host)).state.phase).toBe('ended');
    await expect(host.getByText('Screening ended · Progress saved')).toBeVisible();

    await menu(host, 'Remove movie');
    await expect(host.getByRole('heading', { name: 'Choose a movie' })).toBeVisible();
    await expect(guest.getByRole('heading', { name: 'Choose a movie' })).toBeVisible();
    expect((await roomState(host)).state.media_id).toBeNull();
    await host.getByRole('button', { name: 'Library', exact: true }).click();
    await expect(select).toBeVisible();
    await host.getByRole('button', { name: 'Delete Feature checks.mkv' }).click();
    const deletion = host.getByRole('dialog', { name: 'Delete movie?' });
    await deletion.getByRole('button', { name: 'Cancel', exact: true }).click();
    await expect(select).toBeVisible();
    // Deleting a selected movie must also clear it from the screening on both clients.
    await select.click();
    await expect(host.getByText('Ready together', { exact: true })).toBeVisible();
    const otherDate = await hostContext.newPage();
    await otherDate.goto('/');
    await otherDate.getByRole('button', { name: 'Create a date' }).click();
    await otherDate.getByLabel('Date name').fill('Second saved date');
    await otherDate.getByRole('button', { name: 'Create date', exact: true }).click();
    await otherDate.getByRole('button', { name: 'Library', exact: true }).click();
    await otherDate.getByRole('button', { name: 'Select Feature checks.mkv' }).click();
    await expect.poll(async () => (await roomState(otherDate)).state.media_id).not.toBeNull();
    await otherDate.getByRole('button', { name: 'Play alone' }).click();
    await expect.poll(() => otherDate.locator('video').evaluate((video) => video.paused)).toBe(false);
    const secondId = (await roomState(otherDate)).room.id;
    await otherDate.close();
    await host.getByRole('button', { name: 'Library', exact: true }).click();
    await host.getByRole('button', { name: 'Delete Feature checks.mkv' }).click();
    await deletion.getByRole('button', { name: 'Delete movie', exact: true }).click();
    await expect(host.getByText('No movies yet', { exact: true })).toBeVisible();
    await expect(host.getByText('Ready to watch', { exact: true })).toHaveCount(0);
    await expect(guest.getByRole('heading', { name: 'Choose a movie' })).toBeVisible();
    expect((await roomState(host)).state.media_id).toBeNull();
    const secondRoom: RoomDetails = await (await host.request.get(`/api/v1/rooms/${secondId}`)).json();
    expect(secondRoom.state.media_id).toBeNull();
    expect((await storage(host)).used_bytes).toBe(0);
    expect(await (await host.request.get('/api/v1/media')).json()).toEqual([]);
    await host.getByRole('button', { name: 'Close library' }).click();
    await host.getByRole('button', { name: 'Leave date' }).click();
    await host.getByRole('button', { name: 'Sign out', exact: true }).click();
    await expect(host.getByRole('heading', { name: 'Welcome back' })).toBeVisible();
    await host.getByLabel('Username', { exact: true }).fill('Feature Host');
    await host.getByLabel('Password', { exact: true }).fill(password);
    await host.getByRole('button', { name: 'Sign in', exact: true }).click();
    await expect(host.getByRole('heading', { name: 'Your dates' })).toBeVisible();
    await host.getByRole('button', { name: 'Open Feature screening', exact: true }).click();
    await menu(host, 'Screening settings');
    await expect(policy).toBeChecked();
    expect(errors).toEqual([]);
  } finally {
    await hostContext.close();
    await guestContext.close();
  }
});

test('queued imports can be cancelled and the URL import form reports errors', async ({ page }) => {
  await register(page, 'Import Controls');
  const queued = await page.request.post('/api/v1/media/uploads', {
    headers: { Origin: new URL(page.url()).origin },
    data: { title: 'Queued movie.mp4', size: 1000 },
  });
  expect(queued.status()).toBe(201);
  await page.getByRole('button', { name: 'Library', exact: true }).click();
  await page.getByRole('button', { name: 'Cancel import' }).click();
  await expect(page.getByText('Cancelled', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'From URL' }).click();
  await page.getByLabel('Media URL').fill('http://127.0.0.1/private.mp4');
  await page.getByRole('button', { name: 'Import movie' }).click();
  await expect(page.getByText('Import failed', { exact: true })).toBeVisible();
  await expect(page.getByText(/private or restricted/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Import movie' })).toBeEnabled();
  const sample = process.env.MOVIEDATE_TEST_PUBLIC_URL;
  if (sample) {
    await page.getByLabel('Media URL').fill(sample);
    await page.getByLabel('Optional movie title').fill('Public URL movie');
    await page.getByRole('button', { name: 'Import movie' }).click();
    await expect(page.getByText('Ready to watch', { exact: true })).toBeVisible({ timeout: 60_000 });
    await page.getByRole('button', { name: 'Delete Public URL movie' }).click();
    await page
      .getByRole('dialog', { name: 'Delete movie?' })
      .getByRole('button', { name: 'Delete movie', exact: true })
      .click();
    await expect(page.getByText('No movies yet', { exact: true })).toBeVisible();
  }
});
