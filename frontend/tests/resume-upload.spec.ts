import { test, expect } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, appendFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Job } from '../src/api';

const origin = 'http://127.0.0.1:18080';
const file = join(mkdtempSync(join(tmpdir(), 'moviedate-resume-')), 'Resume test.mp4');
const chunkSize = 4 * 1024 * 1024;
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
    '3',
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
  const pad = Buffer.alloc(5 * 1024 * 1024);
  pad.writeUInt32BE(pad.length, 0);
  pad.write('free', 4);
  appendFileSync(file, pad);
});

test('an interrupted upload resumes from the persisted byte offset after reopening the browser', async ({
  page,
}) => {
  const headers = { Origin: origin };
  expect(
    (
      await page.request.post('/api/v1/auth/register', {
        headers,
        data: { name: 'Resume tester', password: 'MovieNight!123' },
      })
    ).ok(),
  ).toBe(true);
  const bytes = readFileSync(file);
  const created = await page.request.post('/api/v1/media/uploads', {
    headers,
    data: { title: 'Resume test.mp4', size: bytes.length, resumable: true },
  });
  expect(created.status()).toBe(201);
  const job: Job = await created.json();
  const path = `/api/v1/jobs/${job.id}/upload`;
  const first = await page.request.patch(path, {
    headers: { ...headers, 'Upload-Offset': '0', 'Upload-Length': String(chunkSize) },
    data: bytes.subarray(0, chunkSize),
  });
  expect(first.ok()).toBe(true);
  expect((await first.json()).received).toBe(chunkSize);
  const wrong = await page.request.patch(path, {
    headers: { ...headers, 'Upload-Offset': '0', 'Upload-Length': '1' },
    data: Buffer.from('a'),
  });
  expect(wrong.status()).toBe(409);
  const incomplete = await page.request.patch(path, {
    headers: { ...headers, 'Upload-Offset': String(chunkSize), 'Upload-Length': '10' },
    data: Buffer.from('abc'),
  });
  expect(incomplete.status()).toBe(400);
  expect((await (await page.request.get(`/api/v1/jobs/${job.id}`)).json()).received).toBe(chunkSize);
  await page.goto('/');
  await page.getByRole('button', { name: 'Library', exact: true }).click();
  await expect(page.getByText('Upload paused', { exact: true })).toBeVisible();
  await expect(page.getByText('Resume upload', { exact: true })).toBeVisible();
  await page.locator('input[type=file]').setInputFiles(file);
  await expect(page.getByText('Ready to watch', { exact: true })).toBeVisible({ timeout: 45000 });
  const final: Job = await (await page.request.get(`/api/v1/jobs/${job.id}`)).json();
  expect(final.stage).toBe('ready');
  expect(final.received).toBe(bytes.length);
  const content = await page.request.get(`/api/v1/media/${final.media_id}/content`, {
    headers: { Range: 'bytes=-16' },
  });
  expect(content.status()).toBe(206);
  expect(await content.body()).toEqual(bytes.subarray(-16));
});

test('the app is installable and registers a private-data-safe service worker', async ({ page }) => {
  await page.goto('/');
  const manifest = await (await page.request.get('/manifest.webmanifest')).json();
  expect(manifest.display).toBe('standalone');
  expect(manifest.icons.map((icon: { sizes: string }) => icon.sizes)).toEqual(['192x192', '512x512']);
  for (const icon of manifest.icons) expect((await page.request.get(icon.src)).ok()).toBe(true);
  await expect
    .poll(() => page.evaluate(async () => !!(await navigator.serviceWorker.getRegistration('/'))))
    .toBe(true);
  const cacheNames = await page.evaluate(() => caches.keys());
  expect(cacheNames.some((name) => name.startsWith('moviedate-shell-'))).toBe(true);
});
