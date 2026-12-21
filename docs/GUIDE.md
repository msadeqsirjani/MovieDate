# MovieDate guide

[Back to the project overview](../README.md)

Installation, everyday use, deployment, configuration and development.

## Quick start

You need Rust stable (2024 edition), Node.js 22+, npm, FFmpeg and FFprobe on your `PATH`.

From the project directory:

```sh
./run.sh prod
```

Open **[http://127.0.0.1:8080](http://127.0.0.1:8080)**. The script installs frontend dependencies when needed, builds the web app and launches MovieDate.

1. Create your account and select **Create a date**.
2. Open the library and upload a movie or import a video URL.
3. Select your movie and use the person-plus icon to invite your partner.
4. Your partner opens the invitation, creates their own account, and joins the screening. Press play together.

<details>
<summary><strong>Manual build and optional video-page imports</strong></summary>

```sh
npm --prefix frontend ci
npm --prefix frontend run build
cargo run --locked -p moviedate
```

Direct video links work with the built-in importer. To import authorized videos from pages on YouTube, Vimeo and other supported sites, install [yt-dlp](https://github.com/yt-dlp/yt-dlp) separately on the server. Use `pip install -U yt-dlp` or `brew install yt-dlp` and keep it current. Set `MOVIEDATE_YTDLP` if its executable is outside your `PATH`. The included Docker image contains FFmpeg and FFprobe, so page imports require adding yt-dlp to that environment as well.

Run `./run.sh` for development with hot reload. Press Ctrl+C to stop the processes started by the script.

</details>

## Watch together on any network

| Where you watch | How to connect |
| --- | --- |
| On one computer | Open `http://127.0.0.1:8080` (or `http://localhost:8080`) in two separate browser profiles or a regular and private window. |
| On the same Wi-Fi | Open the address printed at startup, such as `http://192.168.1.10:8080`, on the other device. Choose a **Same network** address in the invitation. Port 8080 must be reachable. |
| On the same Wi-Fi with camera | Choose **Same network · camera** for the local HTTPS address, such as `https://192.168.1.10:8443`. A browser must trust the server's local certificate before camera access is available. |
| From different locations | [Deploy with HTTPS](#self-host-with-https), configure `MOVIEDATE_ORIGIN`, and share the public invitation link. |

MovieDate binds to all IPv4 interfaces by default and prints its available network addresses. For computer-only access, set `MOVIEDATE_BIND=127.0.0.1:8080`. A local HTTPS certificate is generated at first start and stored in `data/tls`. For public hosting, configure a trusted certificate or use the included Caddy deployment.

<details>
<summary><strong>Mobile, tablet and fullscreen tips</strong></summary>

- Expanded playback starts in landscape on touch devices. Tap the orientation icon to switch between portrait and landscape. MovieDate uses native fullscreen and orientation locking where supported, with an in-browser rotated layout as a fallback.
- If your phone blocks automatic playback, tap **Enable playback**. On iPhones that reserve volume control for the operating system, use the device's volume buttons.
- **Settings → Install MovieDate** offers installation where supported. You can also use the browser's Add to Home Screen command. The offline page and service worker work on secure origins and cache only public assets. Local HTTP LAN addresses can be added as ordinary browser shortcuts.

</details>

## Make the most of your date

| Want to… | Where to find it |
| --- | --- |
| Invite your partner | Person-plus button in the screening toolbar. It becomes **Share date link** after your partner joins. |
| Talk or react | Camera, emoji and chat buttons. The People and Chat buttons open a side panel or a phone bottom sheet. |
| Plan the next movie night | **Screening options → Date tools**. Both partners can heart watchlist titles, find a match and export a calendar invite with a 15-minute reminder. |
| Resume a movie or revisit a scene | **Screening options → Continue watching** for saved positions and bookmarks. |
| Choose subtitles or an audio track | Captions and audio controls in the player. Add your own SRT or WebVTT files using the captions icon beside an owned movie in the library. |
| Resume an interrupted upload | **Library → Resume upload**, then reselect the original file. Progress is saved in 4 MiB chunks, including across server restarts. |
| Save bandwidth | Use **Auto**, **High** or **Data saver** in the player quality menu. Auto can switch to a 480p copy after repeated stalls. |
| Rename, remove or end a screening | **Screening options** contains room actions, the countdown and shared buffering preferences. |
| Personalize notifications and account | **Settings** contains notification preferences, password changes and account deletion. |

<details>
<summary><strong>Presence, chat, camera and storage behavior</strong></summary>

- Your partner's avatar disappears when they disconnect. A joined, left, stepped-away or returned notice may include an optional chime. Background alerts require system notification permission. Signing out revokes that session across its tabs.
- Chat shows typing indicators, seen receipts and unread badges. Fullscreen includes message and reaction controls. Scheduled reminders appear while MovieDate is open, 15 minutes before the screening and when it starts.
- Camera and audio use peer-to-peer WebRTC, requiring a secure page (HTTPS or localhost). Configure `MOVIEDATE_ICE_SERVERS` with STUN/TURN settings for calls across different networks.
- Timeline previews, posters, data saver copies and additional embedded audio and subtitles are generated on demand and count toward the movie owner's storage quota.
- Removing a movie from a screening keeps its library copy and saved position. Deleting an owned library movie permanently removes its files and clears its selection in any affected date after confirmation.
- In **Your dates**, the trash icon lets the creator delete the shared date or lets a partner remove their own membership. **Settings → Account** changes your password (other devices sign out) or deletes your account, movies and created dates.

</details>

## Self-host with HTTPS

The included Docker Compose deployment builds MovieDate and runs Caddy as its HTTPS reverse proxy.

Point your domain's DNS at your host and allow inbound TCP ports 80 and 443.

```sh
cp deploy/.env.example deploy/.env
# Set MOVIEDATE_DOMAIN and MOVIEDATE_REGISTRATION_CODE in deploy/.env.
docker compose --env-file deploy/.env -f deploy/compose.yaml up --build -d
```

Visit your domain over HTTPS. Keep the registration code private and share invitations after both devices can reach the domain. The Docker volume stores the database and movie files. Back them up together with a consistent SQLite backup or by stopping the service before a filesystem snapshot.

<details>
<summary><strong>Native release build and existing reverse proxies</strong></summary>

```sh
npm --prefix frontend ci
npm --prefix frontend run build
cargo build --locked --release -p moviedate
./target/release/moviedate
```

The release executable embeds the built web app and serves its hashed static assets. Install FFmpeg and FFprobe separately on the host. For a native Linux deployment behind an existing HTTPS proxy, set `MOVIEDATE_ORIGIN=https://your-domain.example` and a private registration code. Configure the proxy to support WebSocket upgrades and streaming request bodies.

</details>

## Performance

<div align="center">
  <table>
    <tr>
      <td align="center"><strong>~6 MB</strong><br /><sub>Idle server memory</sub></td>
      <td align="center"><strong>1 CPU</strong><br /><sub>Compose CPU quota</sub></td>
      <td align="center"><strong>474 MiB</strong><br /><sub>Compose memory limit</sub></td>
    </tr>
  </table>
</div>

MovieDate streams authenticated byte ranges directly from storage. Browser-compatible MP4 files play as uploaded. Other containers are remuxed when possible, and incompatible video is prepared by single-threaded FFmpeg with an H.264 output capped at 1080p. The release uses one asynchronous runtime thread, up to eight SQLite connections and one import worker by default. Password hashing runs one operation at a time.

The Docker stack allocates **0.9 CPU / 410 MiB** to MovieDate and its subprocesses, and **0.1 CPU / 64 MiB** to Caddy, with no additional swap allowance. The combined limit is 497 MB. For an equivalent native Linux service limit, use systemd `CPUQuota=100%` and `MemoryMax=475M`. The operating system needs its own resources. Large or incompatible video imports take longer to prepare on one core.

### Stress test results

Recorded 60-second release-build runs on an Intel Core i9-9980HK (8 cores, macOS, loopback, one import worker). CPU percentages are relative to one core. The native benchmark ran without the container quota.

| Active dates | Viewers | Video streams | Peak RAM | CPU avg / peak | Playback command p95 | Errors |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 10 | 20 | 10 (40 Mbit/s) | 40 MB | 6.5% / 26% | 64 ms | 0 |
| 50 | 100 | 40 (160 Mbit/s) | 68 MB | 22% / 83% | 110 ms | 0 |
| 100 | 200 | 80 (320 Mbit/s) | 86 MB | 25% / 150% | 207 ms | 0 |

All WebSockets stayed connected in the recorded runs. A typical two-person screening is well below the first load level. See [raw benchmark results](stress) and [validation notes](VALIDATION.md).

<details>
<summary><strong>Detailed latency and reproduction</strong></summary>

| Load | WebSocket RTT p50 / p95 | Command ACK p50 / p95 | Chat delivery p50 / p95 | REST API p50 / p95 |
| --- | --- | --- | --- | --- |
| 10 dates | 3 / 60 ms | 5 / 64 ms | 10 / 42 ms | 3 / 9 ms |
| 50 dates | 7 / 97 ms | 8 / 110 ms | 20 / 104 ms | 4 / 58 ms |
| 100 dates | 7 / 142 ms | 8 / 207 ms | 32 / 182 ms | 3 / 137 ms |

The test simulates two WebSocket viewers per date with clock synchronization, readiness, shared controls, chat, reactions and typing, plus HTTP range streams at 4 Mbit/s and concurrent REST calls. Worker threads keep load generation independent of the server. Client event-loop lag stayed under 2 ms (p95). The benchmark improvements included `TCP_NODELAY`, an enlarged SQLite connection pool and WAL with `synchronous=NORMAL`.

On the benchmark host, FFmpeg converted a 60-second 1080p clip to 480p in about seven seconds (~22 CPU-seconds and 100 MB memory). Storage includes the original, a prepared copy when needed, a poster (~10 KB), timeline previews (~200 KB), and an optional data saver copy (~5–10% of a 1080p original).

```sh
npm --prefix frontend run build
cargo build --release -p moviedate
MOVIEDATE_BIND=127.0.0.1:18099 MOVIEDATE_HTTPS_PORT=off MOVIEDATE_DATA=$(mktemp -d) ./target/release/moviedate &
ffmpeg -f lavfi -i testsrc2=size=1920x1080:rate=24:duration=60 -f lavfi -i sine=duration=60 \
  -c:v libx264 -pix_fmt yuv420p -c:a aac -shortest /tmp/stress.mp4
node tests/stress/stress.mjs --base http://127.0.0.1:18099 --rooms 50 --streams 40 --duration 60 \
  --video /tmp/stress.mp4 --json results.json
```

The test uses a disposable data directory. `tests/stress/screenshots.mjs` generates the screenshots from a demo server.

</details>

## Architecture

```mermaid
flowchart LR
    A[Partner A] <-->|WebSocket| R[Room sync engine]
    B[Partner B] <-->|WebSocket| R
    A <-->|HTTP ranges| M[Media delivery]
    B <-->|HTTP ranges| M
    A -->|Upload / URL| I[Import worker]
    B -->|Upload / URL| I
    R --> D[(SQLite WAL)]
    I --> D
    I -->|Prepare media| F[FFmpeg]
    F --> S[(Private media storage)]
    M --> S
    M --> D
```

| Layer | Technology | Location |
| --- | --- | --- |
| Server | Rust · Axum · Tokio | [`crates/server/`](../crates/server) |
| Room timeline | Rust · WebSocket protocol | [`crates/sync-engine/`](../crates/sync-engine), [`crates/protocol/`](../crates/protocol) |
| Web app | SolidJS · TypeScript · Vite | [`frontend/src/`](../frontend/src) |
| Storage | SQLite WAL · SQLx | [`migrations/`](../migrations) |
| Media | FFmpeg · FFprobe · authenticated HTTP ranges | [`crates/server/src/media/`](../crates/server/src/media), [`crates/server/src/importer/`](../crates/server/src/importer) |
| Deployment | Docker Compose · Caddy | [`deploy/`](../deploy) |

Each room has an authoritative timeline. Both browsers receive state updates through WebSockets, while movie bytes travel independently over HTTP. See the [architecture documentation](ARCHITECTURE.md) for the room protocol, media lifecycle, REST API and persistence details.

## Configuration

| Variable | Default | Purpose |
| --- | --- | --- |
| `MOVIEDATE_BIND` | `0.0.0.0:8080` | HTTP listening address |
| `MOVIEDATE_ORIGIN` | Unset | Public origin preferred in invitations |
| `MOVIEDATE_EXTRA_ORIGINS` | Unset | Comma-separated trusted browser origins |
| `MOVIEDATE_DATA` | `data` | Persistent database, movies and temporary files |
| `MOVIEDATE_REGISTRATION_CODE` | Unset | Private registration code when configured |
| `MOVIEDATE_MAX_BYTES` | `10737418240` | Maximum original import size (10 GiB) |
| `MOVIEDATE_QUOTA_BYTES` | `32212254720` | Per-user storage quota (30 GiB) |
| `MOVIEDATE_WORKERS` | `1` | Concurrent import and preparation workers |
| `MOVIEDATE_YTDLP` | `yt-dlp` | Optional video-page importer executable |
| `MOVIEDATE_HTTPS_PORT` | `8443` | LAN HTTPS listener, or `off` to disable. Unavailable on loopback-only bind. |
| `MOVIEDATE_TLS_CERT` / `MOVIEDATE_TLS_KEY` | Unset | Optional PEM certificate and key for LAN HTTPS |
| `MOVIEDATE_ICE_SERVERS` | `[]` | JSON array of WebRTC ICE servers for camera calls |
| `RUST_LOG` | `moviedate=info` | Log verbosity |

<details>
<summary><strong>Account recovery, invitations and restarts</strong></summary>

Reset a forgotten password from the server terminal (with the same `MOVIEDATE_DATA`):

```sh
printf '%s\n' 'new password' | ./target/release/moviedate reset-password <name>
```

This signs the account out everywhere. Invites are single-use and expire within 24 hours. Rooms expire after 30 days. Resumable uploads retain their saved offset on restart. Interrupted URL imports and preparation can be retried, and room timelines restore paused at their last saved position.

</details>

## Development

```sh
./run.sh
```

Open **[http://127.0.0.1:5173](http://127.0.0.1:5173)** for Vite hot reload with API and WebSocket proxying. To test the embedded frontend directly, use port 8080.

<details>
<summary><strong>Manual dev commands and validation</strong></summary>

Start the backend in one terminal:

```sh
npm --prefix frontend ci
npm --prefix frontend run build
MOVIEDATE_EXTRA_ORIGINS=http://127.0.0.1:5173 cargo run -p moviedate
```

Start Vite in another:

```sh
npm --prefix frontend run dev
```

Run the checks:

```sh
cargo fmt --all --check
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace
npm --prefix frontend run check
npm --prefix frontend run build
cargo build --locked -p moviedate
cd frontend
npm run test:unit
npx playwright install chromium webkit
MOVIEDATE_WEBKIT=1 npm test
```

Vitest checks the frontend unit tests. Playwright generates synthetic videos and starts a disposable server on port 18080. The browser suites cover desktop, Android and iPhone WebKit pairings, as well as tablet layouts. `MOVIEDATE_LAN_TEST=1` enables real local-interface tests, `MOVIEDATE_CHROME` selects an installed Chrome executable, and `MOVIEDATE_TEST_BINARY=../target/release/moviedate` tests a release build. Mobile coverage uses browser emulation.

</details>

## Documentation

- [Architecture and API](ARCHITECTURE.md) — system design, synchronization and storage.
- [Design conventions](DESIGN.md) — visual tokens, shared controls and responsive UI.
- [Validation](VALIDATION.md) — implementation checks and benchmark notes.
- [Security](../SECURITY.md) — hosting considerations and vulnerability reporting.
- [Technical proposal](MovieDate-Technical-Proposal.pdf) — original project direction.
- [Upstream attribution](../UPSTREAM.md) — SyncTube reference and dependency provenance.

## License

MovieDate is licensed under the [MIT License](../LICENSE).
