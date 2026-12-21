# Implementation validation

The proposal defines performance targets for a prepared movie and a healthy connection. The measurements below came from a local Intel Mac with the release binary and generated or public sample media. They are development measurements.

## Reference baseline

SyncTube commit `8e8df1e3491c1852e84cc36b7efdd799040e4290` was run on loopback using its committed Node.js server and locked runtime dependency. Two isolated headless Chrome contexts joined the reference room. A 35-second generated H.264/AAC MP4 was added as a local direct URL, the first viewer took the leader role, sought to five seconds, played and paused.

- Two online clients were confirmed in both UIs.
- One playback observation was 6.406 s and 6.787 s (approximately 381 ms difference).
- After pausing, both players reported 6.424 s.
- This was a brief functional baseline. A comparable long-duration network benchmark is still required.

## MovieDate checks

| Check | Result |
| --- | --- |
| Rust formatting, Clippy, workspace unit tests | Passed |
| SolidJS TypeScript check and production build | Passed |
| Desktop-to-desktop screening | Passed |
| Desktop-to-Android screening (Chrome mobile emulation) | Passed |
| Android-to-Android screening (two independent Chrome mobile contexts) | Passed |
| Media authorization and byte ranges | Passed |
| Direct MP4, remux, transcode, text subtitle extraction, deduplication, delete | Passed |
| Public media URL import | Passed using the [MDN flower video example](https://developer.mozilla.org/en-US/docs/Web/API/HTMLVideoElement/requestVideoFrameCallback) |
| Invalid video rejection, cancellation, private-address URL rejection and CSRF | Passed |
| Loopback alias invitation redemption | Passed |
| Advertised LAN Host and Origin on the same room service | Passed |
| Configured HTTPS Origin issues Secure and HttpOnly session cookie | Passed |
| Phone viewport layout and portrait/landscape changes | Passed |
| Desktop-to-iPhone and iPhone-to-iPhone screening (WebKit mobile emulation) | Passed in separate release runs with the WebKit executable explicitly selected |
| Actual LAN route | The service listens on every IPv4 interface and accepts its advertised LAN Host and Origin. Direct HTTP to the Mac's LAN IP timed out after TCP connected, including with a separate Python HTTP server. Physical phone access remains to be verified on the intended network. |

Twelve Playwright checks passed across the final release runs, including both WebKit pairings. The direct LAN route check was skipped because the Mac did not deliver HTTP requests to its own LAN address. Initial WebKit launches timed out. Both iPhone scenarios passed after explicitly selecting the WebKit executable and increasing its startup timeout. The tests use independent account sessions, real native video players, switching shared controls, personal volume/mute, disconnect/rejoin, persisted watch position, and mobile viewport changes.

## Measured results

| Measurement | Local release result |
| --- | --- |
| Pure state-machine command latency, 100,000 commands | 9.020 µs median, 11.223 µs p95 |
| Desktop playback drift, two sets of 12 short matched-time samples | 63.8 / 75.9 ms and 0.3 / 1.5 ms median / p95 |
| Production initial JavaScript | 25.55 kB gzip |
| Streaming upload of a 1,073,828,553-byte synthetic MP4 | 13.99 s |
| Backend RSS for that upload | 24.4 MiB before upload, 40.4 MiB sampled peak |

The command microbenchmark excludes transport, SQLite persistence, and browser decoding. The playback sample is a brief local test, and the memory test used a valid MP4 with a free box to exercise streaming transfer. The synthetic payload and test database are removed by the test after completion.

### Reduced-resource release

With one asynchronous executor, one import worker and single-threaded FFmpeg, the native release was measured again on the Intel Mac. The samples include the MovieDate process and its media subprocesses.

| Workload | Initial RSS | Peak sampled RSS | Elapsed |
| --- | ---: | ---: | ---: |
| 1,073,828,553-byte MP4 upload | 24.2 MiB | 34.6 MiB | 15.13 s |
| 12-second 1080p MPEG-4 to H.264 conversion | 24.3 MiB | 145.8 MiB | 13.96 s |

The native process and subprocesses briefly sampled above 100% CPU during the upload and conversion. The deployment configuration enforces an aggregate one-CPU quota and 474 MiB of memory across MovieDate and Caddy. Docker was unavailable on the measurement host, so these hard limits still require validation on the target Linux deployment. Desktop synchronization in the reduced-resource release measured 2.5 ms median and 7.6 ms p95 across 12 local samples. Thirteen distinct browser checks passed, including the transient-stall and multiple-tab regressions, persistent upload progress, stable background and favicon, both Android pairings, both iPhone WebKit pairings, media preparation, and origin checks. The actual LAN route and public URL import were skipped in these runs.

### Full feature audit and touch playback

The updated release passed all 18 Playwright checks with Chromium and WebKit, including the real public sample URL import and the Mac's advertised LAN address. The audit exercises account sign-in and sign-out, creating and joining dates, rotating and copying invitations, rejoining existing dates, upload and cancellation, URL import, storage and notification settings, shared buffering policy, local captions and volume, synchronized playback and countdown, ending screenings, removing selections on both clients, and deleting a movie selected in multiple dates. It also checks 320 px phone layouts, tablet and phone playback, 44 px touch targets, and switching expanded playback between portrait and landscape in Android and iPhone browser contexts. Actual phone hardware and a deployed HTTPS host remain to be checked.

The latest release peaked at 44.3 MiB during the 1 GiB+ upload and 143.4 MiB during the 1080p conversion, including subprocesses. Local playback drift measured 16.6 ms median and 27.0 ms p95 across 12 brief samples. Rust formatting, Clippy, six unit tests, and the frontend production build passed.

## Reproduce

```sh
npm --prefix frontend ci
npm --prefix frontend run build
cargo fmt --all --check
cargo clippy --locked --workspace --all-targets -- -D warnings
cargo test --locked --workspace
cargo build --locked --release -p moviedate
cargo run --release -p moviedate-sync-engine --example control_latency
python3 tests/large_upload.py
python3 tests/large_upload.py --transcode
cd frontend
npx playwright install chromium webkit
MOVIEDATE_TEST_BINARY=../target/release/moviedate npm test
```

Set `MOVIEDATE_WEBKIT=1` to run the two iPhone-style WebKit tests on a host with a working WebKit automation runtime. Set `MOVIEDATE_LAN_TEST=1` for the actual local-IP route check. Set `MOVIEDATE_TEST_PUBLIC_URL` to an authorized direct media URL to test public downloading.

## Remaining release validation

- Real Android and iPhone hardware, including fullscreen and autoplay behavior.
- Physical device access over the intended LAN and remote HTTPS deployment.
- 30-minute drift distributions on controlled RTT, jitter, loss and throughput, with presented-frame samples.
- Linux release process RSS with two idle clients, server receive-to-commit latency, and first-frame latency.
- Sustained 1080p/4K throughput and large-file download testing.
- Backup/restore and rollback on the intended deployment host.

The local release is functional. These remaining checks require the actual network, devices, or deployment host.
