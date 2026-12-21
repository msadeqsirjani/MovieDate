# MovieDate

A private browser cinema for two. Upload a movie or import a direct media URL, invite your partner, and watch with synchronized playback. Both viewers have equal control of the room and their own volume, captions and fullscreen settings. Chat, react, see each other on camera, and plan your next movie night, all on a server you host yourself.

![MovieDate on desktop: a shared screening with chat](docs/screenshots/desktop-chat.webp)

## Screenshots

| Phone | Tablet | Desktop |
| --- | --- | --- |
| <img src="docs/screenshots/mobile-room.webp" alt="Phone: shared screening" width="220"> | <img src="docs/screenshots/tablet-room.webp" alt="Tablet: shared screening" width="300"> | <img src="docs/screenshots/desktop-room.webp" alt="Desktop: shared screening" width="420"> |
| <img src="docs/screenshots/mobile-chat.webp" alt="Phone: chat" width="220"> | <img src="docs/screenshots/tablet-library.webp" alt="Tablet: movie library" width="300"> | <img src="docs/screenshots/desktop-plan.webp" alt="Desktop: movie night plan and watchlist" width="420"> |
| <img src="docs/screenshots/mobile-plan.webp" alt="Phone: movie night plan" width="220"> | <img src="docs/screenshots/tablet-settings.webp" alt="Tablet: settings" width="300"> | <img src="docs/screenshots/desktop-home.webp" alt="Desktop: your dates" width="420"> |

More in [docs/screenshots](docs/screenshots). The demo uses fictional accounts and a generated fractal video.

## Features

- **Watch in sync:** play, pause, seek and speed changes apply to both viewers, with buffering awareness and a countdown start.
- **Together, not alone:** presence notices (joined, left, stepped away), typing indicators, read receipts, emoji reactions that fly across the screen, and optional camera and microphone bubbles (WebRTC, peer-to-peer).
- **Plan movie nights:** pick a date and time, download a calendar invite with a reminder, keep a shared watchlist and heart titles to find a match.
- **Your library:** resumable uploads, URL imports, automatic MP4 preparation, posters, timeline previews, a 480p data saver copy, uploaded or embedded subtitles and audio tracks.
- **Continue watching:** history and bookmarks per date.
- **Everywhere:** one responsive web app for phones, tablets and desktops, installable to the home screen.
- **Private by design:** self-hosted, single binary, SQLite, no third-party services.

## Run locally

Requires Rust stable (2024 edition), Node.js 22+, npm, and FFmpeg/FFprobe on your PATH.

```sh
./run.sh prod
```

`run.sh` installs frontend packages if needed, builds the frontend and starts the server. Run `./run.sh` (dev mode) for hot reload on http://127.0.0.1:5173. Ctrl+C stops everything it started. The manual steps are:

```sh
npm --prefix frontend ci
npm --prefix frontend run build
cargo run --locked -p moviedate
```

Open **http://127.0.0.1:8080**. Create an account, create a date, upload a video, and generate an invitation. Use a separate browser profile or private window to create the second account and redeem the invitation.

The date screen works like a video call: the movie fills the stage, and the bottom bar holds the camera, reaction, invite/share, library, **Screening options** (⋯) and red leave buttons. The People and Chat buttons on the right open a side panel (a bottom sheet on phones). Use the person-plus icon to send the first invitation; after your partner joins it becomes **Share date link**, which lets either member reopen the same date from their existing account. In **Your dates**, the trash icon lets a creator delete the shared date or a partner remove their membership after confirmation.

The service listens on all IPv4 interfaces by default. It prints the loopback and local-network URLs at startup.

- **Same computer:** open `http://127.0.0.1:8080` or `http://localhost:8080` in two separate browser profiles.
- **Same Wi-Fi/LAN with camera:** phones and tablets only allow the camera on secure pages, so MovieDate also serves `https://<computer-ip>:8443` with a self-signed certificate created on first start (stored in `data/tls`). Open it once, accept the browser's certificate warning, then sign in again on that address. Choose the **Same network · camera** address when inviting.
- **Same Wi-Fi/LAN:** open the printed `http://<computer-ip>:8080` address from your partner's laptop or phone, or choose a **Same network** address when creating the invitation. The devices must be able to reach each other. Allow inbound TCP port 8080 in the host firewall if necessary.
- **Different networks:** deploy to a shared host reachable over HTTPS and set `MOVIEDATE_ORIGIN` to the public address. Choose that URL when inviting your partner. See [deployment](#self-host-with-https).

MovieDate uses the same browser interface on desktop, phones and tablets, with larger touch controls. Expanded playback on touch devices starts in landscape. Tap the phone-shaped orientation icon in the expanded player to switch between portrait and landscape. The player uses native fullscreen and orientation locking when supported, and rotates the expanded layout inside the browser when needed. On phones that restrict autoplay, tap **Enable playback** if prompted. On iPhones that reserve volume adjustment for the operating system, use the device volume buttons. For local-only use, set `MOVIEDATE_BIND=127.0.0.1:8080`.

In a date, open the three-dot **Screening options** menu to start a countdown, end the screening, remove the selected movie, or change shared buffering settings. Removing a movie from the screening keeps its library copy and saved position. Deleting an owned movie from the library permanently deletes its files and clears the selection in every date using it after confirmation. Partner-joined alerts work inside MovieDate, with system notifications available when the browser grants permission.

### More date tools

- **Presence:** when your partner joins, leaves, steps away (switches tab or locks the phone) or comes back, a small notice appears with an optional chime. Turn sounds and background system alerts on or off in **Settings → Notifications**.
- **Video and voice:** tap the camera button to share camera and microphone in small bubbles over the movie. Video uses WebRTC peer-to-peer and needs a secure page (HTTPS or localhost). Across different networks, configure STUN/TURN servers with `MOVIEDATE_ICE_SERVERS`.
- **Chat:** messages show a typing indicator and **Seen** receipts. Unread messages appear as notices and a badge. In fullscreen, use the message and reaction buttons in the player.
- **Plan:** open **Screening options → Date tools** to schedule the next movie night with quick picks or the day and time menus, and download a calendar file with a 15-minute alarm. While MovieDate is open, a reminder appears 15 minutes before and at the start. Both partners can heart watchlist titles; a title both picked shows **It's a match**.
- **History:** **Screening options → Continue watching** lists progress and bookmarks.
- **Player:** hover or drag the timeline to preview frames. The quality menu offers **Auto** (switches to a 480p data saver copy after repeated stalls), **High** and **Data saver**. Posters, previews and the data saver copy are prepared on demand and count toward the owner's storage quota.
- **Account:** **Settings → Account** changes your password (other devices are signed out) or deletes your account, movies and the dates you created.
- Open the library and use the captions icon beside an owned movie to add an SRT or WebVTT file and choose its language. Use the captions and audio icons in the player to select tracks independently. Additional embedded audio and subtitle tracks are prepared on demand and stored within the owner's quota.
- Local file imports use 4 MiB resumable chunks. If the upload is interrupted, open the library, tap **Resume upload**, and select the original file. Partial uploads survive server restarts.
- The settings page displays connection quality and online presence. When a partner disconnects, their avatar disappears and the status shows **Partner left**. Signing out revokes the corresponding live session across its tabs.
- In **Settings → Install MovieDate**, use the install icon or the browser's Add to Home Screen command. Installable standalone mode and its offline page work on supported secure origins, including loopback and HTTPS. The service worker caches public assets only. Local HTTP network addresses can still be bookmarked or added as browser shortcuts where supported.

## Development

```sh
npm --prefix frontend ci
npm --prefix frontend run build
MOVIEDATE_EXTRA_ORIGINS=http://127.0.0.1:5173 cargo run -p moviedate
# In another terminal
npm --prefix frontend run dev
```

Open http://127.0.0.1:5173 for Vite hot reload with proxied API and WebSocket requests. For direct service testing, use the default origin and the embedded production frontend.

```sh
cargo fmt --all --check
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace
npm --prefix frontend run check
npm --prefix frontend run build
cargo build --locked -p moviedate
cd frontend
npm run test:unit
npx playwright install chromium
npm test
```

`npm run test:unit` runs the Vitest unit tests in `frontend/tests/unit`.

Playwright generates synthetic FFmpeg videos and starts a separate Rust server on port 18080 with a temporary database. Set `MOVIEDATE_CHROME` to use an installed Chrome executable, or `MOVIEDATE_TEST_BINARY=../target/release/moviedate` to test a release build. The default tests include desktop-to-Android and Android-to-Android browser contexts. Desktop-to-iPhone and iPhone-to-iPhone WebKit pairings also passed in the local release validation. To run the iPhone tests, install WebKit with `npx playwright install webkit` and set `MOVIEDATE_WEBKIT=1`. Set `MOVIEDATE_LAN_TEST=1` to exercise an actual local interface address. These are browser emulations, and the first-run instructions above apply to real phones.

## Release build

```sh
npm --prefix frontend ci
npm --prefix frontend run build
cargo build --locked --release -p moviedate
./target/release/moviedate
```

The executable embeds the built frontend, including hashed static assets. FFmpeg and FFprobe are external dependencies.

## Low-resource operation

The release server uses one asynchronous runtime thread, two SQLite connections, one import worker by default and one password-hashing operation at a time. Movie delivery streams byte ranges from disk directly to the browsers. Compatible MP4 files require no transcoding, and compatible alternate containers are remuxed. When encoding is required, FFmpeg uses single-threaded decoding, filtering and encoding, with a low-buffer H.264 output capped at 1920×1080. Large or incompatible movies may take longer to prepare on one core.

The Docker Compose deployment enforces a combined one-CPU quota and a 474 MiB (497 MB) memory limit, including MovieDate, its FFmpeg subprocesses and Caddy. MovieDate receives 0.9 CPU and 410 MiB, and Caddy receives 0.1 CPU and 64 MiB, with no additional swap allowance. Native release builds use the same lightweight defaults. For a hard aggregate quota on a standalone native Linux server, configure the MovieDate systemd service with `CPUQuota=100%` and `MemoryMax=475M`. The operating system has its own resource requirements.

## Self-host with HTTPS

The included Docker Compose configuration builds the Rust application and Caddy reverse proxy. Set DNS for your domain to your host. Allow ports 80 and 443 through the host firewall.

```sh
cp deploy/.env.example deploy/.env
# Edit MOVIEDATE_DOMAIN and MOVIEDATE_REGISTRATION_CODE.
docker compose --env-file deploy/.env -f deploy/compose.yaml up --build -d
```

Visit your HTTPS domain. Share an invitation only after both users can reach that address. Keep the registration code private. MovieDate stores the database, video originals and prepared MP4 files in the persistent `data` volume. Back them up together using a consistent SQLite backup or stop the service before taking a filesystem snapshot.

## Performance and stress test

`tests/stress/stress.mjs` simulates many dates at once. Each date has two viewers on live WebSocket connections that behave like the web app: clock sync pings every 2 seconds, readiness reports, play and pause commands, chat, reactions and typing presence. Extra streaming viewers read the movie at 4 Mbit/s each with HTTP range requests, like a video player, while another worker polls the REST API. The load runs in worker threads so the test client is never the bottleneck. Its own event-loop lag stayed under 2 ms (p95) in every run below.

Results for a 60-second run against a release build on one machine (Intel Core i9-9980HK, 8 cores, macOS, loopback network, `MOVIEDATE_WORKERS=1`). CPU is the percentage of one core.

| Load | Server CPU (avg / peak) | Peak memory | WebSocket round trip p50 / p95 | Play/pause acknowledged p50 / p95 | Chat delivered p50 / p95 | REST API p50 / p95 | Errors |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 10 dates (20 viewers) + 10 streams (40 Mbit/s) | 6.5% / 26% | 40 MB | 3 / 60 ms | 5 / 64 ms | 10 / 42 ms | 3 / 9 ms | 0 |
| 50 dates (100 viewers) + 40 streams (160 Mbit/s) | 22% / 83% | 68 MB | 7 / 97 ms | 8 / 110 ms | 20 / 104 ms | 4 / 58 ms | 0 |
| 100 dates (200 viewers) + 80 streams (320 Mbit/s) | 25% / 150% | 86 MB | 7 / 142 ms | 8 / 207 ms | 32 / 182 ms | 3 / 137 ms | 0 |

- An idle server uses about 6 MB of memory and no measurable CPU.
- A typical two-person date is far below the first row.
- Every WebSocket stayed connected in all runs.
- Raw results are in [docs/stress](docs/stress).

Video preparation is the only heavy work. It runs only when an import is not already H.264/AAC MP4, or when a data saver copy or timeline previews are first requested. FFmpeg converts a 60-second 1080p clip to 480p in about 7 seconds on the machine above (about 22 CPU-seconds and 100 MB of memory). Imports run one at a time by default. Disk use is the original file, plus a prepared copy when conversion was needed, plus small extras: previews of about 200 KB, a poster of about 10 KB, and the data saver copy at about 5–10% of a 1080p original.

The stress test found and fixed two bottlenecks before these numbers were taken. Enabling `TCP_NODELAY` cut chat and command delivery from about 300 ms to a few milliseconds. Raising the SQLite connection pool and using WAL `synchronous=NORMAL` removed database queueing under many dates.

Run it yourself against a disposable data directory:

```sh
cargo build --release -p moviedate
MOVIEDATE_BIND=127.0.0.1:18099 MOVIEDATE_HTTPS_PORT=off MOVIEDATE_DATA=$(mktemp -d) ./target/release/moviedate &
ffmpeg -f lavfi -i testsrc2=size=1920x1080:rate=24:duration=60 -f lavfi -i sine=duration=60 \
  -c:v libx264 -pix_fmt yuv420p -c:a aac -shortest /tmp/stress.mp4
node tests/stress/stress.mjs --base http://127.0.0.1:18099 --rooms 50 --streams 40 --duration 60 \
  --video /tmp/stress.mp4 --json results.json
```

`tests/stress/screenshots.mjs` regenerates the README screenshots from a server seeded with demo data.

## Configuration

| Environment variable | Default | Purpose |
| --- | --- | --- |
| MOVIEDATE_BIND | `0.0.0.0:8080` | Listening IP and port |
| MOVIEDATE_ORIGIN | unset | Public HTTP(S) origin, preferred in invitations when configured |
| MOVIEDATE_EXTRA_ORIGINS | unset | Comma-separated exact additional trusted origins (e.g. a local DNS name) |
| MOVIEDATE_DATA | `data` | Private persistent database, media and temporary files |
| MOVIEDATE_REGISTRATION_CODE | unset | Registration code required when configured |
| MOVIEDATE_MAX_BYTES | 10737418240 | Maximum bytes per original import (10 GiB) |
| MOVIEDATE_QUOTA_BYTES | 32212254720 | Per-user storage budget (30 GiB) |
| MOVIEDATE_WORKERS | 1 | Concurrent import/prepare workers (keep at 1 for low-resource hosts) |
| MOVIEDATE_HTTPS_PORT | `8443` | Local HTTPS listener for camera access on phones; `off` disables it. Not started when bound to loopback. |
| MOVIEDATE_TLS_CERT / MOVIEDATE_TLS_KEY | unset | PEM certificate and key for the HTTPS listener instead of the generated self-signed one |
| MOVIEDATE_ICE_SERVERS | `[]` | JSON array of WebRTC ICE servers for video calls, e.g. `[{"urls":"stun:stun.example.org:3478"}]`. Leave unset for same-network calls. |
| RUST_LOG | `moviedate=info` | Tracing verbosity |

Forgotten password: run `printf '%s\n' 'new password' | ./target/release/moviedate reset-password <name>` with the same `MOVIEDATE_DATA`. It signs that account out everywhere.

Each invite is single-use and expires within 24 hours. Rooms expire after 30 days. On restart, resumable partial file uploads retain their saved offset, and interrupted URL imports or movie preparation can be retried. Room timelines restore at their last saved position, paused.

## Project structure

- `crates/protocol/` — typed JSON messages and room snapshots.
- `crates/sync-engine/` — timeline, readiness and command validation.
- `crates/server/src/auth/` — credentials, sessions and account management.
- `crates/server/src/rooms/` — room metadata, invitations, per-room actors, persistence and sockets.
- `crates/server/src/importer/` — bounded transfers, jobs, SSRF-safe HTTP, probing and preparation.
- `crates/server/src/media/` — permissions, metadata, authenticated range delivery.
- `frontend/src/` — SolidJS pages, reusable components, player and synchronization, isolated styles.
- `migrations/` — SQLite versioned schema.
- `frontend/tests/` — real-browser integration tests.
- `deploy/` — container and reverse proxy configuration.

See [architecture](docs/ARCHITECTURE.md), [validation](docs/VALIDATION.md), [security](SECURITY.md), and [upstream attribution](UPSTREAM.md).

For a native Linux server behind an existing HTTPS reverse proxy, build on the Linux host and run the release binary with `MOVIEDATE_ORIGIN=https://your-domain.example` and a private registration code. The reverse proxy must support WebSocket upgrades and streaming request bodies. The Compose configuration includes Caddy for this purpose.
