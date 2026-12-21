import { test, expect, devices, webkit, Browser, BrowserContext, Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const origin = 'http://127.0.0.1:18080';
const fixture = join(mkdtempSync(join(tmpdir(), 'moviedate-mobile-')), 'Mobile date.mp4');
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
    '20',
    '-c:v',
    'libx264',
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
  await page.goto(invite || origin);
  if (!invite) await page.getByRole('button', { name: 'Create an account' }).click();
  await page.getByLabel('Username', { exact: true }).fill(name);
  await page.getByLabel('Password', { exact: true }).fill('MovieNight!123');
  await page.getByRole('button', { name: 'Create account', exact: true }).click();
}

async function tapIfNeeded(page: Page) {
  const button = page.getByRole('button', { name: 'Enable playback' });
  if (await button.isVisible()) await button.click();
}

async function waitReady(pages: Page[]) {
  await expect
    .poll(
      async () => {
        for (const page of pages) await tapIfNeeded(page);
        return (
          await Promise.all(
            pages.map((page) => page.getByText('Ready together', { exact: true }).isVisible()),
          )
        ).every(Boolean);
      },
      { timeout: 45_000, intervals: [300, 500, 1000] },
    )
    .toBe(true);
}

async function waitPlaying(pages: Page[]) {
  await expect
    .poll(
      async () => {
        for (const page of pages) await tapIfNeeded(page);
        return (
          await Promise.all(pages.map((page) => page.locator('video').evaluate((v) => !v.paused)))
        ).every(Boolean);
      },
      { timeout: 45_000, intervals: [300, 500, 1000] },
    )
    .toBe(true);
}

async function cinema(
  hostContext: BrowserContext,
  guestContext: BrowserContext,
  name: string,
  hostIsPhone: boolean,
) {
  const host = await hostContext.newPage();
  const guest = await guestContext.newPage();
  await register(host, name + ' A');
  await host.getByRole('button', { name: 'Create a date' }).click();
  await host.getByLabel('Date name').fill('Mobile screening');
  await host.getByRole('button', { name: 'Create date', exact: true }).click();
  await expect(host.getByRole('heading', { name: 'Mobile screening' })).toBeVisible();
  await host.getByRole('button', { name: 'Invite partner' }).click();
  const invitation = await host.getByLabel('Invitation link').inputValue();
  await register(guest, name + ' B', invitation);
  await expect(guest.getByRole('heading', { name: 'Mobile screening' })).toBeVisible();
  await expect(host.getByText('Together', { exact: true })).toBeVisible();
  const share = guest.getByRole('button', { name: 'Share date link' });
  await expect(share.locator('svg')).toBeVisible();
  await expect(share.locator('.action-label')).toBeHidden();

  await host.getByRole('button', { name: 'Choose a movie' }).click();
  await host.locator('input[type=file]').setInputFiles(fixture);
  await host.getByRole('button', { name: 'Select Mobile date.mp4' }).click({ timeout: 45_000 });
  await waitReady([host, guest]);
  if (hostIsPhone) await host.getByRole('button', { name: 'Play together' }).tap();
  else await host.getByRole('button', { name: 'Play together' }).click();
  await waitPlaying([host, guest]);
  await guest.getByRole('button', { name: 'Mute', exact: true }).tap();
  expect(await guest.locator('video').evaluate((v) => v.muted)).toBe(true);
  expect(await host.locator('video').evaluate((v) => v.muted)).toBe(false);
  await guest.getByRole('button', { name: 'Pause together' }).tap();
  await expect.poll(() => host.locator('video').evaluate((v) => v.paused)).toBe(true);
  await guest.getByRole('button', { name: 'Forward 10 seconds' }).tap();
  await expect.poll(() => host.locator('video').evaluate((v) => v.currentTime)).toBeGreaterThan(9);

  // Touch controls retain usable targets and fullscreen defaults to landscape.
  const targetSizes = await guest.locator('.player-controls button').evaluateAll((buttons) =>
    buttons.map((button) => ({
      width: button.getBoundingClientRect().width,
      height: button.getBoundingClientRect().height,
    })),
  );
  expect(targetSizes.every((target) => target.width >= 44 && target.height >= 44)).toBe(true);
  const player = guest.locator('.player-shell');
  await guest.getByRole('button', { name: 'Fullscreen', exact: true }).tap();
  await expect(player).toHaveAttribute('data-orientation', 'landscape');
  await expect(guest.getByRole('button', { name: 'Switch to portrait' }).locator('svg')).toBeVisible();
  expect(await guest.getByRole('button', { name: 'Switch to portrait' }).textContent()).toBe('');
  await expect
    .poll(() => player.evaluate((element) => element.clientWidth > element.clientHeight))
    .toBe(true);
  if (process.env.MOVIEDATE_SCREENSHOTS) {
    await guest.screenshot({
      path: join(process.env.MOVIEDATE_SCREENSHOTS, `${name.replaceAll(' ', '-')}-expanded-landscape.png`),
    });
  }
  await guest.getByRole('button', { name: 'Switch to portrait' }).tap();
  await expect(player).toHaveAttribute('data-orientation', 'portrait');
  await expect
    .poll(() => player.evaluate((element) => element.clientHeight > element.clientWidth))
    .toBe(true);
  if (process.env.MOVIEDATE_SCREENSHOTS) {
    await guest.screenshot({
      path: join(process.env.MOVIEDATE_SCREENSHOTS, `${name.replaceAll(' ', '-')}-expanded-portrait.png`),
    });
  }
  await guest.getByRole('button', { name: 'Switch to landscape' }).tap();
  await expect(player).toHaveAttribute('data-orientation', 'landscape');
  await guest.getByRole('button', { name: 'Exit fullscreen' }).tap();
  await expect(player).not.toHaveClass(/immersive/);

  const width = guest.viewportSize()!.width;
  expect(await guest.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  const height = guest.viewportSize()!.height;
  await guest.setViewportSize({ width: height, height: width });
  expect(await guest.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(height);
  await guest.setViewportSize({ width, height });
  await guest.getByRole('button', { name: 'Screening options' }).tap();
  await guest.getByRole('button', { name: 'Screening settings', exact: true }).tap();
  const settings = guest.getByRole('dialog', { name: 'Screening settings' });
  const policy = settings.getByRole('checkbox', { name: 'Pause if a partner buffers', exact: false });
  await expect(policy).toBeChecked();
  await policy.tap();
  await expect(policy).not.toBeChecked();
  await policy.tap();
  await expect(policy).toBeChecked();
  await settings.getByRole('button', { name: 'Close dialog' }).tap();
  if (process.env.MOVIEDATE_SCREENSHOTS) {
    await guest.screenshot({
      path: join(process.env.MOVIEDATE_SCREENSHOTS, `${name.replaceAll(' ', '-')}-phone-cinema.png`),
      fullPage: true,
    });
    await host.screenshot({
      path: join(process.env.MOVIEDATE_SCREENSHOTS, `${name.replaceAll(' ', '-')}-host-cinema.png`),
      fullPage: true,
    });
  }
  await guest.getByRole('button', { name: 'Screening options' }).tap();
  await guest.getByRole('button', { name: 'Remove movie' }).tap();
  await expect(guest.getByRole('heading', { name: 'Choose a movie' })).toBeVisible();
  await expect(host.getByRole('heading', { name: 'Choose a movie' })).toBeVisible();
}

const android = (browser: Browser) => browser.newContext({ ...devices['Pixel 7'], baseURL: origin });
test('desktop and Android phone can watch together', async ({ browser }) => {
  const host = await browser.newContext({ baseURL: origin });
  const guest = await android(browser);
  try {
    await cinema(host, guest, 'Desktop Android', false);
  } finally {
    await host.close();
    await guest.close();
  }
});
test('two Android phones can watch together', async ({ browser }) => {
  const host = await android(browser);
  const guest = await android(browser);
  try {
    await cinema(host, guest, 'Phone Pair', true);
  } finally {
    await host.close();
    await guest.close();
  }
});
test('tablet and phone can watch and rotate expanded playback', async ({ browser }) => {
  const host = await android(browser);
  const guest = await browser.newContext({ ...devices['iPad (gen 7)'], baseURL: origin });
  try {
    await cinema(host, guest, 'Tablet Pair', true);
  } finally {
    await host.close();
    await guest.close();
  }
});
test('desktop and iPhone WebKit can watch together', async ({ browser }) => {
  test.skip(!process.env.MOVIEDATE_WEBKIT, 'Set MOVIEDATE_WEBKIT=1 to run the WebKit phone test.');
  const safari = await webkit.launch({
    executablePath: webkit.executablePath(),
    args: [],
    timeout: 30000,
    headless: !process.env.MOVIEDATE_WEBKIT_HEADFUL,
  });
  const host = await browser.newContext({ baseURL: origin });
  const guest = await safari.newContext({ ...devices['iPhone 13'], baseURL: origin });
  try {
    await cinema(host, guest, 'Desktop iPhone', false);
  } finally {
    await host.close();
    await guest.close();
    await safari.close();
  }
});

test('two iPhone WebKit phones can watch together', async () => {
  test.skip(!process.env.MOVIEDATE_WEBKIT, 'Set MOVIEDATE_WEBKIT=1 to run the WebKit phone test.');
  const safari = await webkit.launch({
    executablePath: webkit.executablePath(),
    args: [],
    timeout: 30000,
    headless: !process.env.MOVIEDATE_WEBKIT_HEADFUL,
  });
  const host = await safari.newContext({ ...devices['iPhone 13'], baseURL: origin });
  const guest = await safari.newContext({ ...devices['iPhone 13'], baseURL: origin });
  try {
    await cinema(host, guest, 'iPhone Pair', true);
  } finally {
    await host.close();
    await guest.close();
    await safari.close();
  }
});
