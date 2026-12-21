import { expect, test, Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Snapshot } from '../src/api';

const origin = 'http://127.0.0.1:18080';
const headers = { Origin: origin };
const dir = mkdtempSync(join(tmpdir(), 'moviedate-fixture-'));
const fixture = join(dir, 'Date Night.mp4');
test.beforeAll(() => {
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
    '-t',
    '35',
    '-c:v',
    'libx264',
    '-preset',
    'ultrafast',
    '-pix_fmt',
    'yuv420p',
    '-threads',
    '2',
    '-c:a',
    'aac',
    '-movflags',
    '+faststart',
    fixture,
  ]);
});

async function register(page: Page, name: string, invite?: string) {
  await page.goto(invite ?? '/');
  if (!invite) await page.getByRole('button', { name: 'Create an account' }).click();
  await page.getByLabel('Username', { exact: true }).fill(name);
  await page.getByLabel('Password', { exact: true }).fill('MovieNight!123');
  await page.getByRole('button', { name: 'Create account', exact: true }).click();
}

async function current(page: Page, roomId: string): Promise<Snapshot> {
  const response = await page.request.get('/api/v1/rooms/' + roomId);
  expect(response.ok()).toBeTruthy();
  return (await response.json()).state;
}
async function videoState(page: Page) {
  return page.locator('video').evaluate((video) => ({
    time: video.currentTime,
    paused: video.paused,
    volume: video.volume,
    rate: video.playbackRate,
    timestamp: performance.timeOrigin + performance.now(),
  }));
}

test('two private accounts import, watch, seek, recover, and save a movie', async ({ browser }) => {
  const hostContext = await browser.newContext();
  const guestContext = await browser.newContext();
  const outsiderContext = await browser.newContext();
  const host = await hostContext.newPage();
  const guest = await guestContext.newPage();
  const outsider = await outsiderContext.newPage();

  await register(host, 'Alex');
  await host.getByRole('button', { name: 'Create a date' }).click();
  await host.getByLabel('Date name').fill('Friday cinema');
  await host.getByRole('button', { name: 'Create date', exact: true }).click();
  await expect(host.getByRole('heading', { name: 'Friday cinema' })).toBeVisible();
  if (process.env.MOVIEDATE_SCREENSHOTS)
    await host.screenshot({ path: join(process.env.MOVIEDATE_SCREENSHOTS, 'room.png'), fullPage: true });
  const roomId = new URLSearchParams(new URL(host.url()).hash.slice(1)).get('room')!;
  await host.getByRole('button', { name: 'Invite partner' }).click();
  const invitation = await host.getByLabel('Invitation link').inputValue();
  await register(guest, 'Jamie', invitation);
  await expect(guest.getByRole('heading', { name: 'Friday cinema' })).toBeVisible();
  await expect(host.getByText('Together', { exact: true })).toBeVisible();

  // Unauthenticated clients cannot open the private room or reuse the invitation.
  expect((await outsider.request.get('/api/v1/rooms/' + roomId)).status()).toBe(401);
  await register(outsider, 'Taylor');
  await expect(outsider.getByRole('heading', { name: 'Your dates' })).toBeVisible();
  const redemption = await outsider.request.post('/api/v1/invites/redeem', {
    headers,
    data: { token: invitation.split('#invite=')[1] },
  });
  expect(redemption.status()).toBe(400);
  expect((await outsider.request.get('/api/v1/rooms/' + roomId)).status()).toBe(404);

  await host.getByRole('button', { name: 'Choose a movie' }).click();
  await host.locator('input[type=file]').setInputFiles(fixture);
  await expect(host.getByRole('button', { name: 'Select Date Night.mp4' })).toBeVisible({ timeout: 45_000 });
  await host.getByRole('button', { name: 'Select Date Night.mp4' }).click();
  await expect(host.getByText('Ready together', { exact: true })).toBeVisible({ timeout: 30_000 });
  await expect(guest.getByText('Ready together', { exact: true })).toBeVisible();
  const state = await current(host, roomId);
  const mediaId = state.media_id!;
  const content = '/api/v1/media/' + mediaId + '/content';
  expect((await outsider.request.get(content)).status()).toBe(404);
  const partial = await guest.request.get(content, { headers: { Range: 'bytes=0-31' } });
  expect(partial.status()).toBe(206);
  expect((await partial.body()).length).toBe(32);
  expect(partial.headers()['content-range']).toMatch(/^bytes 0-31\//);
  const head = await host.request.head(content);
  expect(head.status()).toBe(200);
  expect(Number(head.headers()['content-length'])).toBe(readFileSync(fixture).length);
  expect((await guest.request.get(content, { headers: { Range: 'bytes=999999999-' } })).status()).toBe(416);

  await host.getByRole('button', { name: 'Play together' }).click();
  await expect.poll(async () => (await videoState(host)).paused).toBe(false);
  await expect.poll(async () => (await videoState(guest)).paused).toBe(false);
  await host.waitForTimeout(1200);
  let [first, second] = await Promise.all([videoState(host), videoState(guest)]);
  expect(Math.abs(first.time - second.time)).toBeLessThan(0.5);
  const drift: number[] = [];
  for (let sample = 0; sample < 12; sample++) {
    const [a, b] = await Promise.all([videoState(host), videoState(guest)]);
    const timestamp = Math.max(a.timestamp, b.timestamp);
    const positionA = a.time + ((timestamp - a.timestamp) * a.rate) / 1000;
    const positionB = b.time + ((timestamp - b.timestamp) * b.rate) / 1000;
    drift.push(Math.abs(positionA - positionB) * 1000);
    await host.waitForTimeout(150);
  }
  drift.sort((a, b) => a - b);
  console.log('Local drift samples (ms): median', drift[6].toFixed(1), 'p95', drift[11].toFixed(1));

  // A brief local decoder fluctuation must not pause the shared movie.
  await guest.locator('video').evaluate((video) => {
    Object.defineProperty(video, 'readyState', { configurable: true, value: 2 });
    video.dispatchEvent(new Event('waiting'));
  });
  await guest.waitForTimeout(300);
  expect((await current(host, roomId)).phase).toBe('playing');
  await guest.locator('video').evaluate((video) => {
    Reflect.deleteProperty(video, 'readyState');
    video.dispatchEvent(new Event('canplay'));
  });

  // A sustained stall still participates in the shared buffering barrier.
  await guest.locator('video').evaluate((video) => {
    Object.defineProperty(video, 'readyState', { configurable: true, value: 2 });
    video.dispatchEvent(new Event('waiting'));
  });
  await expect.poll(async () => (await current(host, roomId)).phase).toBe('buffering');
  await expect.poll(async () => (await videoState(host)).paused).toBe(true);
  await guest.locator('video').evaluate((video) => {
    Reflect.deleteProperty(video, 'readyState');
    video.dispatchEvent(new Event('canplay'));
  });
  await expect.poll(async () => (await current(host, roomId)).phase).toBe('playing');
  await expect.poll(async () => (await videoState(guest)).paused).toBe(false);

  await guest.getByRole('button', { name: 'Playback settings' }).click();
  await guest.getByRole('menuitem', { name: 'Playback speed' }).click();
  await guest.getByRole('menuitemradio', { name: '1.25×' }).click();
  await expect.poll(async () => (await current(host, roomId)).rate).toBe(1.25);
  await expect.poll(async () => (await videoState(host)).rate).toBeGreaterThan(1.2);
  await expect.poll(async () => (await videoState(guest)).rate).toBeGreaterThan(1.2);
  await guest.getByRole('button', { name: 'Playback settings' }).click();
  await guest.getByRole('menuitem', { name: 'Playback speed' }).click();
  await guest.getByRole('menuitemradio', { name: '1×', exact: true }).click();
  await guest.getByLabel('Your volume').fill('0.2');
  [first, second] = await Promise.all([videoState(host), videoState(guest)]);
  expect(second.volume).toBeCloseTo(0.2);
  expect(first.volume).toBeCloseTo(0.8);
  await guest.getByRole('button', { name: 'Pause together' }).click();
  await expect.poll(async () => (await videoState(host)).paused).toBe(true);
  await expect.poll(async () => (await videoState(guest)).paused).toBe(true);

  // Opening a second tab under the same account must not replace the first connection.
  const sibling = await hostContext.newPage();
  await sibling.goto('/#room=' + roomId);
  await expect(sibling.getByText('Ready together', { exact: true })).toBeVisible();
  expect((await current(host, roomId)).participants.length).toBe(2);
  await host.getByRole('button', { name: 'Play together' }).click();
  await expect.poll(async () => (await current(host, roomId)).phase).toBe('playing');
  await sibling.getByRole('button', { name: 'Pause together' }).click();
  await expect.poll(async () => (await current(host, roomId)).phase).toBe('paused');
  await sibling.close();
  await host.bringToFront();

  await guest.getByRole('button', { name: 'Forward 10 seconds' }).click();
  await expect.poll(async () => (await current(host, roomId)).anchor_ms).toBeGreaterThan(9000);
  await expect
    .poll(async () => Math.abs((await videoState(host)).time - (await videoState(guest)).time))
    .toBeLessThan(0.3);
  await host.getByRole('button', { name: 'Play together' }).click();
  await expect.poll(async () => (await videoState(guest)).paused).toBe(false);
  await guest.close();
  await expect.poll(async () => (await current(host, roomId)).phase).toBe('buffering');
  await expect.poll(async () => (await videoState(host)).paused).toBe(true);
  await expect(host.getByText('Partner left', { exact: true })).toBeVisible();
  await expect(host.locator('.presence-avatars .avatar')).toHaveCount(1);

  await host.getByRole('button', { name: 'Share date link' }).click();
  const sharedLink = await host.getByLabel('Date link', { exact: true }).inputValue();
  expect(new URL(sharedLink).hash).toBe('#room=' + roomId);
  await expect(host.getByText('Your partner already has access.', { exact: false })).toBeVisible();
  await host.getByRole('button', { name: 'Close dialog' }).click();

  const rejoined = await guestContext.newPage();
  await rejoined.goto(sharedLink);
  await expect(rejoined.getByRole('heading', { name: 'Friday cinema' })).toBeVisible();
  await expect.poll(async () => (await current(host, roomId)).phase).toBe('playing');
  await expect.poll(async () => (await videoState(rejoined)).paused).toBe(false);
  await rejoined.getByRole('button', { name: 'Pause together' }).click();
  await expect.poll(async () => (await current(host, roomId)).phase).toBe('paused');

  const saved = (await current(host, roomId)).anchor_ms;
  await rejoined.getByRole('button', { name: 'Leave date' }).click();
  await host.getByRole('button', { name: 'Leave date' }).click();
  await host.getByRole('button', { name: 'Open Friday cinema', exact: true }).click();
  await expect.poll(async () => Math.abs((await videoState(host)).time * 1000 - saved)).toBeLessThan(300);
  if (process.env.MOVIEDATE_SCREENSHOTS)
    await host.screenshot({ path: join(process.env.MOVIEDATE_SCREENSHOTS, 'screening.png'), fullPage: true });

  await hostContext.close();
  await guestContext.close();
  await outsiderContext.close();
});

test('import validation, cancellation and SSRF protection', async ({ page }) => {
  await register(page, 'Morgan');
  await expect(page.getByRole('heading', { name: 'Your dates' })).toBeVisible();
  const job = await page.request.post('/api/v1/media/uploads', {
    headers,
    data: { title: 'bad.mp4', size: 5 },
  });
  expect(job.status()).toBe(201);
  const id = (await job.json()).id;
  const result = await page.request.put('/api/v1/jobs/' + id + '/upload', {
    headers,
    data: Buffer.from('hello'),
  });
  expect((await result.json()).stage).toBe('failed');
  const queued = await page.request.post('/api/v1/media/uploads', {
    headers,
    data: { title: 'cancel.mp4', size: 100 },
  });
  const queuedId = (await queued.json()).id;
  const cancel = await page.request.post('/api/v1/jobs/' + queuedId + '/cancel', { headers, data: {} });
  expect((await cancel.json()).stage).toBe('cancelled');
  const imported = await page.request.post('/api/v1/media/imports', {
    headers,
    data: { url: 'http://127.0.0.1/secret.mp4' },
  });
  expect(imported.status()).toBe(202);
  const importId = (await imported.json()).id;
  await expect
    .poll(async () => (await (await page.request.get('/api/v1/jobs/' + importId)).json()).stage)
    .toBe('failed');
  expect((await (await page.request.get('/api/v1/jobs/' + importId)).json()).error).toContain(
    'private or restricted',
  );
  expect((await page.request.post('/api/v1/rooms', { data: { title: 'Forged request' } })).status()).toBe(
    403,
  );
});
