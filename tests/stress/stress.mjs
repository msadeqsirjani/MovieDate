#!/usr/bin/env node
// MovieDate stress test. Requires Node.js 22+ (built-in fetch and WebSocket) and a
// running MovieDate server with an empty, disposable MOVIEDATE_DATA directory.
//
//   node tests/stress/stress.mjs --base http://127.0.0.1:18099 --rooms 50 --duration 60 \
//     --streams 40 --video path/to/movie.mp4 [--mbps 4] [--json results.json]
//
// Each date gets two viewers with live WebSocket connections that behave like the
// web client: clock pings every 2 s, one readiness report per timeline revision,
// playback commands, chat, reactions and typing presence. Streaming viewers read
// the movie with HTTP range requests at a fixed bitrate, like a <video> element.
// Load runs in worker threads (25 dates or 10 streams per thread) so the test
// client does not become the bottleneck; its own event-loop lag is reported too.
// The server's CPU, memory and open files are sampled with `ps` and `lsof`.
import { execFileSync } from 'node:child_process';
import { readFileSync, statSync, writeFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const password = 'stress-test-password';

function newStats() {
  return {
    wsRtt: [],
    commandAck: [],
    chatDelivery: [],
    http: [],
    clientLag: [],
    bytes: 0,
    errors: {},
    open: 0,
    total: 0,
    connectMs: 0,
  };
}

function lagMonitor(stats) {
  let tick = performance.now();
  return setInterval(() => {
    const now = performance.now();
    stats.clientLag.push(Math.max(0, now - tick - 100));
    tick = now;
  }, 100);
}

// ---------------------------------------------------------------- workers

async function viewersWorker({ base, dates, duration }) {
  const stats = newStats();
  const count = (key) => (stats.errors[key] = (stats.errors[key] ?? 0) + 1);
  const origin = base;
  // performance.now() differs between threads, so timestamps use Date-free
  // monotonic time of this worker only (both ends of each measurement are here).
  function connect(cookie, room) {
    return new Promise((resolve) => {
      const ws = new WebSocket(`${base.replace(/^http/, 'ws')}/api/v1/rooms/${room}/ws`, {
        headers: { cookie, origin },
      });
      const state = { ws, pending: new Map(), open: false };
      state.send = (message) =>
        ws.readyState === WebSocket.OPEN && ws.send(JSON.stringify({ v: 1, ...message }));
      ws.onopen = () => {
        state.open = true;
        resolve(state);
      };
      ws.onerror = () => {
        count('websocket error');
        resolve(state);
      };
      ws.onclose = (event) => {
        if (state.open && !state.closing) count(`websocket closed early (${event.code})`);
      };
      ws.onmessage = (event) => {
        const message = JSON.parse(event.data);
        if (message.type === 'pong') stats.wsRtt.push(performance.now() - message.c0);
        else if (message.type === 'state') {
          state.snapshot = message;
          const key = `${message.epoch}/${message.rev}`;
          if (key !== state.readyKey) {
            state.readyKey = key;
            state.send({ type: 'ready', epoch: message.epoch, rev: message.rev, ready: true });
          }
        } else if (message.type === 'ack' || message.type === 'reject') {
          const started = state.pending.get(message.id);
          if (started !== undefined) {
            stats.commandAck.push(performance.now() - started);
            state.pending.delete(message.id);
          }
          if (message.type === 'reject') count('command rejected: ' + message.error);
        } else if (message.type === 'activity' && message.event.kind === 'chat') {
          const [tag, sent] = message.event.message.text.split(':');
          if (tag === `stress-${workerId}` && Number.isFinite(Number(sent)))
            stats.chatDelivery.push(performance.now() - Number(sent));
        } else if (message.type === 'error') count('socket error: ' + message.error);
      };
    });
  }
  const workerId = Math.random().toString(36).slice(2);
  const started = performance.now();
  const sockets = await Promise.all(
    dates.flatMap((date) => [connect(date.hostCookie, date.id), connect(date.guestCookie, date.id)]),
  );
  stats.connectMs = performance.now() - started;
  stats.total = sockets.length;
  stats.open = sockets.filter((socket) => socket.open).length;
  const lag = lagMonitor(stats);
  const pinger = setInterval(() => {
    for (const socket of sockets) socket.send({ type: 'ping', c0: performance.now() });
  }, 2000);
  let sequence = 0;
  const actor = setInterval(() => {
    for (let index = 0; index < sockets.length; index += 2) {
      const socket = sockets[index + (sequence % 2)];
      if (!socket?.snapshot) continue;
      const roll = Math.random();
      if (roll < 0.4 && socket.snapshot.media_id) {
        const id = `c${sequence}-${index}`;
        socket.pending.set(id, performance.now());
        socket.send({
          type: 'command',
          id,
          epoch: socket.snapshot.epoch,
          seen_rev: socket.snapshot.rev,
          action: socket.snapshot.intent ? 'pause' : 'play',
        });
      } else if (roll < 0.6) socket.send({ type: 'chat', text: `stress-${workerId}:${performance.now()}` });
      else if (roll < 0.8) socket.send({ type: 'reaction', emoji: '❤️' });
      else socket.send({ type: 'presence', typing: roll < 0.9, away: false });
    }
    sequence++;
  }, 3000);
  await sleep(duration);
  clearInterval(pinger);
  clearInterval(actor);
  clearInterval(lag);
  for (const socket of sockets) {
    socket.closing = true;
    socket.ws?.close();
  }
  await sleep(500);
  return stats;
}

async function streamsWorker({ base, cookie, mediaId, streams, mbps, duration }) {
  const stats = newStats();
  const count = (key) => (stats.errors[key] = (stats.errors[key] ?? 0) + 1);
  const chunk = Math.round((mbps * 1_000_000) / 8);
  const url = `${base}/api/v1/media/${mediaId}/content`;
  const size = Number(
    (await fetch(url, { method: 'HEAD', headers: { cookie } })).headers.get('content-length'),
  );
  const until = performance.now() + duration;
  const lag = lagMonitor(stats);
  async function one() {
    let offset = Math.floor(Math.random() * Math.max(1, size - chunk));
    while (performance.now() < until) {
      const end = Math.min(size - 1, offset + chunk - 1);
      const started = performance.now();
      try {
        const response = await fetch(url, { headers: { cookie, range: `bytes=${offset}-${end}` } });
        if (response.status !== 206) count('stream status ' + response.status);
        const reader = response.body.getReader();
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          stats.bytes += value.byteLength;
        }
      } catch {
        count('stream error');
      }
      offset = end + 1 >= size ? 0 : end + 1;
      await sleep(Math.max(0, 1000 - (performance.now() - started)));
    }
  }
  await Promise.all(Array.from({ length: streams }, one));
  clearInterval(lag);
  return stats;
}

async function apiWorker({ base, clients, rooms, duration }) {
  const stats = newStats();
  const until = performance.now() + duration;
  const lag = lagMonitor(stats);
  async function timed(path, cookie) {
    const started = performance.now();
    try {
      const response = await fetch(`${base}/api/v1${path}`, { headers: { cookie } });
      await response.arrayBuffer();
      if (!response.ok) stats.errors[`http ${response.status}`] = (stats.errors[`http ${response.status}`] ?? 0) + 1;
    } catch {
      stats.errors['http error'] = (stats.errors['http error'] ?? 0) + 1;
    }
    stats.http.push(performance.now() - started);
  }
  while (performance.now() < until) {
    const date = rooms[Math.floor(Math.random() * rooms.length)];
    const cookie = clients[Math.floor(Math.random() * clients.length)];
    await Promise.all([timed('/rooms', cookie), timed(`/rooms/${date.id}/extras`, date.hostCookie)]);
    await sleep(100);
  }
  clearInterval(lag);
  return stats;
}

if (!isMainThread) {
  const job = workerData;
  const run = job.role === 'viewers' ? viewersWorker : job.role === 'streams' ? streamsWorker : apiWorker;
  run(job).then((stats) => parentPort.postMessage(stats));
}

// ---------------------------------------------------------------- coordinator

function parseArgs() {
  const args = {};
  const list = process.argv.slice(2);
  for (let index = 0; index < list.length; index++) {
    if (!list[index].startsWith('--')) continue;
    const key = list[index].slice(2);
    args[key] = list[index + 1] && !list[index + 1].startsWith('--') ? list[++index] : 'true';
  }
  return args;
}

function percentile(values, p) {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))];
}
const summary = (values) => ({
  count: values.length,
  p50: +percentile(values, 50).toFixed(1),
  p95: +percentile(values, 95).toFixed(1),
  p99: +percentile(values, 99).toFixed(1),
  max: +values.reduce((max, value) => Math.max(max, value), 0).toFixed(1),
});

async function main() {
  const args = parseArgs();
  const base = args.base ?? 'http://127.0.0.1:18099';
  const origin = base;
  const rooms = Number(args.rooms ?? 10);
  const duration = Number(args.duration ?? 30) * 1000;
  const streams = Number(args.streams ?? 0);
  const mbps = Number(args.mbps ?? 4);
  const video = args.video;
  const users = Math.min(30, Math.max(2, rooms + 1));
  const errors = {};

  async function request(cookie, path, method = 'GET', body) {
    const response = await fetch(`${base}/api/v1${path}`, {
      method,
      headers: { cookie, origin, ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (!response.ok) throw new Error(`${method} ${path} ${response.status}`);
    return response.status === 204 ? undefined : response.json();
  }
  async function signUp(name) {
    for (let attempt = 0; attempt < 60; attempt++) {
      const response = await fetch(`${base}/api/v1/auth/register`, {
        method: 'POST',
        headers: { origin, 'content-type': 'application/json' },
        body: JSON.stringify({ name, password }),
      });
      if (response.ok) return response.headers.get('set-cookie').split(';')[0];
      if (response.status !== 429) throw new Error(`register ${response.status}`);
      await sleep(2000);
    }
    throw new Error('sign-up throttled');
  }
  async function serverPid() {
    const port = new URL(base).port;
    for (let attempt = 0; attempt < 60; attempt++) {
      try {
        const pid = execFileSync('lsof', ['-tiTCP:' + port, '-sTCP:LISTEN']).toString().trim().split('\n')[0];
        if (pid && (await fetch(base + '/api/v1/health')).ok) return pid;
      } catch {
        /* Server still starting. */
      }
      await sleep(500);
    }
    throw new Error('MovieDate server is not listening on ' + base);
  }
  function sample(pid) {
    const [rss, cpu] = execFileSync('ps', ['-o', 'rss=,%cpu=', '-p', pid])
      .toString()
      .trim()
      .split(/\s+/)
      .map(Number);
    let files = 0;
    try {
      files = execFileSync('lsof', ['-p', pid]).toString().trim().split('\n').length - 1;
    } catch {
      /* lsof may be unavailable. */
    }
    return { rssMb: rss / 1024, cpu, files };
  }

  console.log(`Stress test: ${rooms} dates, ${rooms * 2} viewers, ${streams} streams for ${duration / 1000}s`);
  const pid = await serverPid();
  const idle = sample(pid);
  const cookies = [];
  for (let index = 0; index < users; index++) cookies.push(await signUp(`stress${index}`));
  console.log(`  ${cookies.length} accounts ready`);

  let mediaId;
  if (video) {
    const job = await request(cookies[0], '/media/uploads', 'POST', {
      title: 'Stress movie.mp4',
      size: statSync(video).size,
      resumable: false,
    });
    const done = await fetch(`${base}/api/v1/jobs/${job.id}/upload`, {
      method: 'PUT',
      headers: { cookie: cookies[0], origin },
      body: readFileSync(video),
    }).then((response) => response.json());
    mediaId = done.media_id;
    for (let wait = 0; !mediaId && wait < 120; wait++) {
      await sleep(1000);
      mediaId = (await request(cookies[0], `/jobs/${job.id}`)).media_id;
    }
    console.log('  movie ready');
  }

  // The movie owner hosts every date so each one plays the same movie.
  const dates = [];
  for (let index = 0; index < rooms; index++) {
    const guestCookie = cookies[1 + (index % (cookies.length - 1))];
    const { id } = await request(cookies[0], '/rooms', 'POST', { title: `Stress date ${index}` });
    const { token } = await request(cookies[0], `/rooms/${id}/invites`, 'POST', {});
    await request(guestCookie, '/invites/redeem', 'POST', { token });
    if (mediaId) await request(cookies[0], `/rooms/${id}/media`, 'POST', { media_id: mediaId });
    dates.push({ id, hostCookie: cookies[0], guestCookie });
  }
  console.log(`  ${dates.length} dates created`);

  const jobs = [];
  for (let index = 0; index < dates.length; index += 25)
    jobs.push({ role: 'viewers', base, dates: dates.slice(index, index + 25), duration });
  for (let left = mediaId ? streams : 0; left > 0; left -= 10)
    jobs.push({ role: 'streams', base, cookie: cookies[0], mediaId, streams: Math.min(10, left), mbps, duration });
  jobs.push({ role: 'api', base, clients: cookies, rooms: dates, duration });

  const samples = [];
  const sampler = setInterval(() => samples.push(sample(pid)), 1000);
  const results = await Promise.all(
    jobs.map(
      (job) =>
        new Promise((resolve, reject) => {
          const worker = new Worker(new URL(import.meta.url), { workerData: job });
          worker.once('message', resolve);
          worker.once('error', reject);
        }),
    ),
  );
  clearInterval(sampler);
  await sleep(1000);
  const after = sample(pid);

  const merged = newStats();
  for (const result of results) {
    for (const key of ['wsRtt', 'commandAck', 'chatDelivery', 'http', 'clientLag']) merged[key].push(...result[key]);
    merged.bytes += result.bytes;
    merged.open += result.open;
    merged.total += result.total;
    merged.connectMs = Math.max(merged.connectMs, result.connectMs);
    for (const [key, value] of Object.entries(result.errors)) errors[key] = (errors[key] ?? 0) + value;
  }
  const result = {
    scenario: {
      dates: rooms,
      viewers: rooms * 2,
      streams,
      streamMbps: mbps,
      durationSeconds: duration / 1000,
      workerThreads: jobs.length,
    },
    sockets: { open: merged.open, total: merged.total, connectMs: Math.round(merged.connectMs) },
    server: {
      idleRssMb: +idle.rssMb.toFixed(1),
      peakRssMb: +Math.max(...samples.map((s) => s.rssMb)).toFixed(1),
      afterRssMb: +after.rssMb.toFixed(1),
      avgCpuPercent: +(samples.reduce((sum, s) => sum + s.cpu, 0) / Math.max(1, samples.length)).toFixed(1),
      peakCpuPercent: +Math.max(...samples.map((s) => s.cpu)).toFixed(1),
      peakOpenFiles: Math.max(...samples.map((s) => s.files)),
    },
    latencyMs: {
      websocketRoundTrip: summary(merged.wsRtt),
      commandAck: summary(merged.commandAck),
      chatDelivery: summary(merged.chatDelivery),
      httpApi: summary(merged.http),
      testClientEventLoopLag: summary(merged.clientLag),
    },
    streamedMbps: +((merged.bytes * 8) / 1_000_000 / (duration / 1000)).toFixed(1),
    errors,
  };
  console.log(JSON.stringify(result, null, 2));
  if (args.json) writeFileSync(args.json, JSON.stringify(result, null, 2));
  process.exit(0);
}

if (isMainThread)
  main().catch((error) => {
    console.error(error);
    process.exit(1);
  });
