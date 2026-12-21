import { defineConfig } from '@playwright/test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const origin = 'http://127.0.0.1:18080';
export default defineConfig({
  testDir: './tests',
  testIgnore: 'unit/**',
  timeout: 180_000,
  expect: { timeout: 20_000 },
  workers: 1,
  use: {
    baseURL: origin,
    launchOptions: {
      executablePath: process.env.MOVIEDATE_CHROME,
      args: ['--autoplay-policy=no-user-gesture-required'],
    },
    trace: 'retain-on-failure',
  },
  webServer: {
    command: process.env.MOVIEDATE_TEST_BINARY || '../target/debug/moviedate',
    url: origin + '/api/v1/health',
    env: {
      MOVIEDATE_BIND: '0.0.0.0:18080',
      MOVIEDATE_ORIGIN: origin,
      MOVIEDATE_EXTRA_ORIGINS: 'https://movies.test',
      MOVIEDATE_DATA: mkdtempSync(join(tmpdir(), 'moviedate-e2e-')),
      MOVIEDATE_REGISTRATION_CODE: '',
      MOVIEDATE_HTTPS_PORT: 'off',
    },
    timeout: 60_000,
  },
});
