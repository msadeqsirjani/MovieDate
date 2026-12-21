import { test, expect } from '@playwright/test';
import type { Job, Media } from '../src/api';

test('an upload shows progress immediately and keeps it available outside the library', async ({ page }) => {
  const file = { name: 'sample.mp4', mimeType: 'video/mp4', buffer: Buffer.alloc(1024 * 1024) };
  const queued: Job = {
    id: 'test-job',
    title: file.name,
    source: 'Local file',
    stage: 'queued',
    total: file.buffer.length,
    received: 0,
    error: null,
    media_id: null,
  };
  const ready: Job = { ...queued, stage: 'ready', received: file.buffer.length, media_id: 'test-media' };
  const movie: Media = {
    id: 'test-media',
    owner: 'example-user',
    title: file.name,
    source: 'Local file',
    original_bytes: file.buffer.length,
    playable_bytes: 0,
    duration_ms: 20000,
    codecs: 'h264',
    has_captions: false,
  };
  let complete = false;
  let releaseCreate!: () => void;
  let releaseTransfer!: () => void;
  const createGate = new Promise<void>((resolve) => (releaseCreate = resolve));
  const transferGate = new Promise<void>((resolve) => (releaseTransfer = resolve));
  await page.route('**/api/v1/**', async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith('/auth/me')) await route.fulfill({ json: { id: 'example-user', name: 'Test User' } });
    else if (path.endsWith('/media/uploads')) {
      await createGate;
      await route.fulfill({ json: queued, status: 201 });
    } else if (path.endsWith('/jobs/test-job/upload')) {
      await transferGate;
      complete = true;
      await route.fulfill({ json: ready });
    } else if (path.endsWith('/jobs')) await route.fulfill({ json: complete ? [ready] : [] });
    else if (path.endsWith('/media')) await route.fulfill({ json: complete ? [movie] : [] });
    else await route.fulfill({ json: [] });
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Library', exact: true }).click();
  await page.locator('input[type=file]').setInputFiles(file);
  await expect(page.getByText('Starting import', { exact: true })).toBeVisible();
  await expect(page.getByRole('progressbar', { name: 'Import progress' })).toBeVisible();
  await expect(page.locator('.job-status')).toContainText('0%');
  releaseCreate();
  await expect(page.getByText('Uploading movie', { exact: true })).toBeVisible();
  await expect(page.getByRole('progressbar', { name: 'Import progress' })).toBeVisible();

  await page.getByRole('button', { name: 'Close library' }).click();
  const library = page.getByRole('button', { name: 'Library', exact: true });
  await expect(library).toHaveAttribute('title', /Importing \d+%/);
  await library.click();
  await expect(page.getByText('Uploading movie', { exact: true })).toBeVisible();
  releaseTransfer();
  await expect(page.getByText('Ready to watch', { exact: true })).toBeVisible();
  await expect(page.getByText(file.name, { exact: true }).last()).toBeVisible();
});
