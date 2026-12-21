import { test, expect, Page, devices, webkit } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { MediaTrack } from '../src/api';

const origin = 'http://127.0.0.1:18080';
const dir = mkdtempSync(join(tmpdir(), 'moviedate-tracks-'));
const file = join(dir, 'Multiple tracks.mkv');
const uploaded = join(dir, 'Persian.srt');
test.beforeAll(() => {
  const english = join(dir, 'english.srt'),
    french = join(dir, 'french.srt');
  writeFileSync(english, '1\n00:00:00,000 --> 00:00:10,000\nHello!\n');
  writeFileSync(french, '1\n00:00:00,000 --> 00:00:10,000\nBonjour!\n');
  writeFileSync(uploaded, '1\n00:00:00,000 --> 00:00:10,000\nسلام\n');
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
    '-f',
    'lavfi',
    '-i',
    'sine=frequency=660:sample_rate=44100',
    '-i',
    english,
    '-i',
    french,
    '-map',
    '0:v',
    '-map',
    '1:a',
    '-map',
    '2:a',
    '-map',
    '3:s',
    '-map',
    '4:s',
    '-t',
    '16',
    '-c:v',
    'libx264',
    '-pix_fmt',
    'yuv420p',
    '-threads',
    '1',
    '-c:a',
    'aac',
    '-c:s',
    'srt',
    '-metadata:s:a:0',
    'language=eng',
    '-metadata:s:a:0',
    'title=English',
    '-metadata:s:a:1',
    'language=fra',
    '-metadata:s:a:1',
    'title=French',
    '-metadata:s:s:0',
    'language=eng',
    '-metadata:s:s:1',
    'language=fra',
    file,
  ]);
});

async function exercise(page: Page, username: string) {
  expect(
    (
      await page.request.post('/api/v1/auth/register', {
        headers: { Origin: origin },
        data: { name: username, password: 'MovieNight!123' },
      })
    ).ok(),
  ).toBe(true);
  await page.goto('/');
  await page.getByRole('button', { name: 'Create a date' }).click();
  await page.getByRole('button', { name: 'Create date', exact: true }).click();
  await page.getByRole('button', { name: 'Library', exact: true }).click();
  await page.locator('input[type=file]').setInputFiles(file);
  await expect(page.getByRole('button', { name: 'Select Multiple tracks.mkv' })).toBeVisible({
    timeout: 60000,
  });
  const [media] = await (await page.request.get('/api/v1/media')).json();
  const endpoint = `/api/v1/media/${media.id}/tracks`;
  const original: MediaTrack[] = await (await page.request.get(endpoint)).json();
  expect(original.filter((track) => track.kind === 'audio')).toHaveLength(2);
  expect(original.filter((track) => track.kind === 'subtitles')).toHaveLength(2);
  await page.getByRole('button', { name: 'Subtitles for Multiple tracks.mkv' }).click();
  const subtitles = page.getByRole('dialog', { name: 'Subtitles', exact: true });
  await subtitles.getByLabel('Subtitle file').setInputFiles(uploaded);
  await subtitles.getByLabel('Label', { exact: true }).fill('Persian captions');
  await subtitles.getByRole('button', { name: 'Subtitle language' }).click();
  await subtitles.getByRole('option', { name: 'Persian' }).click();
  await subtitles.getByRole('button', { name: 'Add subtitles' }).click();
  await expect(subtitles.getByText(/Persian captions/)).toBeVisible();
  await subtitles.getByRole('button', { name: 'Close dialog' }).click();
  await page.getByRole('button', { name: 'Select Multiple tracks.mkv' }).click();
  await expect(page.getByRole('button', { name: 'Captions', exact: true })).toBeEnabled();
  await page.getByRole('button', { name: 'Captions', exact: true }).click();
  await page
    .getByRole('group', { name: 'Captions' })
    .getByRole('button', { name: /Persian captions/ })
    .click();
  await expect
    .poll(() =>
      page
        .locator('video')
        .evaluate((video) => [...video.textTracks].some((track) => track.mode === 'showing')),
    )
    .toBe(true);
  const tracks: MediaTrack[] = await (await page.request.get(endpoint)).json();
  const persian = tracks.find((track) => track.label === 'Persian captions')!;
  expect(await (await page.request.get(persian.src)).text()).toContain('سلام');
  const french = tracks.find((track) => track.kind === 'audio' && track.language === 'fra')!;
  await page.getByRole('button', { name: 'Audio tracks', exact: true }).click();
  await page
    .getByRole('group', { name: 'Audio tracks' })
    .getByRole('button', { name: /French|fra/ })
    .click();
  await expect
    .poll(
      async () => {
        for (const name of ['Enable playback', 'Enable audio']) {
          const button = page.getByRole('button', { name, exact: true });
          if (await button.isVisible()) await button.click();
        }
        return page.locator('audio').evaluate((audio) => audio.readyState);
      },
      { timeout: 45000 },
    )
    .toBeGreaterThanOrEqual(3);
  await expect.poll(() => page.locator('video').evaluate((video) => video.muted)).toBe(true);
  const range = await page.request.get(french.src, { headers: { Range: 'bytes=0-31' } });
  expect(range.status()).toBe(206);
  expect((await range.body()).length).toBe(32);
  await page.getByRole('button', { name: 'Play alone' }).click();
  await expect
    .poll(
      async () => {
        const enable = page.getByRole('button', { name: 'Enable audio', exact: true });
        if (await enable.isVisible()) await enable.click();
        return page.locator('audio').evaluate((audio) => audio.paused);
      },
      { timeout: 45000 },
    )
    .toBe(false);
  await expect
    .poll(() =>
      page.evaluate(() =>
        Math.abs(document.querySelector('audio')!.currentTime - document.querySelector('video')!.currentTime),
      ),
    )
    .toBeLessThan(0.35);
  await page.getByRole('button', { name: 'Audio tracks', exact: true }).click();
  await page.getByRole('button', { name: 'Original audio', exact: true }).click();
  await expect.poll(() => page.locator('audio').evaluate((audio) => audio.paused)).toBe(true);
  await expect.poll(() => page.locator('video').evaluate((video) => video.muted)).toBe(false);
}

test('multiple audio and subtitle tracks, including uploaded SRT, are playable and independently selectable', async ({
  page,
}) => exercise(page, 'Track desktop'));
test('audio and subtitle selection work on Android touch screens', async ({ browser }) => {
  const context = await browser.newContext({ ...devices['Pixel 7'], baseURL: origin });
  try {
    await exercise(await context.newPage(), 'Track Android');
  } finally {
    await context.close();
  }
});
test('audio and subtitle selection work in iPhone WebKit', async () => {
  test.skip(!process.env.MOVIEDATE_WEBKIT, 'Set MOVIEDATE_WEBKIT=1 to run the WebKit phone test.');
  const safari = await webkit.launch({
    executablePath: webkit.executablePath(),
    timeout: 30000,
    headless: true,
  });
  const context = await safari.newContext({ ...devices['iPhone 13'], baseURL: origin });
  try {
    await exercise(await context.newPage(), 'Track iPhone');
  } finally {
    await context.close();
    await safari.close();
  }
});
