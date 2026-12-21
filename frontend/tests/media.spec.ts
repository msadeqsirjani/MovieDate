import { expect, test, APIRequestContext } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Job, Media } from '../src/api';

const headers = { Origin: 'http://127.0.0.1:18080' };
async function account(request: APIRequestContext, name: string) {
  const response = await request.post('/api/v1/auth/register', {
    headers,
    data: { name, password: 'MovieNight!123' },
  });
  expect(response.status()).toBe(200);
}
async function upload(request: APIRequestContext, file: string, title: string) {
  const data = readFileSync(file);
  const created = await request.post('/api/v1/media/uploads', {
    headers,
    data: { title, size: data.length },
  });
  expect(created.status()).toBe(201);
  const task: Job = await created.json();
  const response = await request.put(`/api/v1/jobs/${task.id}/upload`, {
    headers,
    data,
  });
  expect(response.status()).toBe(200);
  const finished: Job = await response.json();
  expect(finished.stage, finished.error ?? '').toBe('ready');
  return finished.media_id!;
}

test('remux, transcode, captions and content deduplication', async ({ request }) => {
  await account(request, 'Riley');
  const dir = mkdtempSync(join(tmpdir(), 'moviedate-renditions-'));
  const captions = join(dir, 'captions.srt');
  const mkv = join(dir, 'movie.mkv');
  const webm = join(dir, 'movie.webm');
  writeFileSync(captions, '1\n00:00:00,500 --> 00:00:02,500\nHello, movie night!\n');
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
    captions,
    '-t',
    '4',
    '-c:v',
    'libx264',
    '-pix_fmt',
    'yuv420p',
    '-threads',
    '2',
    '-c:a',
    'aac',
    '-c:s',
    'srt',
    mkv,
  ]);
  execFileSync('ffmpeg', [
    '-v',
    'error',
    '-y',
    '-f',
    'lavfi',
    '-i',
    'testsrc2=size=320x180:rate=24',
    '-t',
    '4',
    '-c:v',
    'libvpx-vp9',
    '-deadline',
    'realtime',
    '-pix_fmt',
    'yuv420p',
    '-threads',
    '2',
    webm,
  ]);
  const first = await upload(request, mkv, 'Remux with subtitles');
  const duplicate = await upload(request, mkv, 'Duplicate');
  expect(duplicate).toBe(first);
  const second = await upload(request, webm, 'Transcode');
  const list: Media[] = await (await request.get('/api/v1/media')).json();
  expect(list).toHaveLength(2);
  expect(list.find((movie) => movie.id === first)?.playable_bytes).toBeGreaterThan(0);
  expect(list.find((movie) => movie.id === second)?.playable_bytes).toBeGreaterThan(0);
  const vtt = await request.get(`/api/v1/media/${first}/captions`);
  expect(vtt.status()).toBe(200);
  expect(await vtt.text()).toContain('Hello, movie night!');
  const ready = await request.get(`/api/v1/media/${second}/content`, { headers: { Range: 'bytes=-32' } });
  expect(ready.status()).toBe(206);
  expect((await ready.body()).length).toBe(32);
  expect((await request.delete(`/api/v1/media/${second}`, { headers })).status()).toBe(204);
});

test('authorized public URL import', async ({ request }) => {
  const url = process.env.MOVIEDATE_TEST_PUBLIC_URL;
  test.skip(!url, 'Set MOVIEDATE_TEST_PUBLIC_URL to an authorized direct sample URL.');
  await account(request, 'Casey');
  const response = await request.post('/api/v1/media/imports', {
    headers,
    data: { url, title: 'Public sample' },
  });
  expect(response.status()).toBe(202);
  const job: Job = await response.json();
  await expect
    .poll(
      async () => {
        const current: Job = await (await request.get(`/api/v1/jobs/${job.id}`)).json();
        if (current.stage === 'failed') throw new Error(current.error ?? 'URL import failed');
        return current.stage;
      },
      { timeout: 60_000 },
    )
    .toBe('ready');
  const library: Media[] = await (await request.get('/api/v1/media')).json();
  expect(library[0].title).toBe('Public sample');
  expect(library[0].duration_ms).toBeGreaterThan(0);
});
