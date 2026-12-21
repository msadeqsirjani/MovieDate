<div align="center">
  <img src="docs/assets/readme-banner.webp" alt="MovieDate — Your private cinema for two" width="100%" />

  <h3>Self-hosted movie nights for two — synchronized playback, live reactions and face-to-face video, on any screen.</h3>

  <p>
    <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-f4a6c4?style=flat-square" alt="MIT License" /></a>
    <img src="https://img.shields.io/badge/Rust-2024-29272c?style=flat-square&amp;logo=rust" alt="Rust 2024" />
    <img src="https://img.shields.io/badge/SolidJS-TypeScript-29272c?style=flat-square&amp;logo=solid&amp;logoColor=8ab4f8" alt="SolidJS and TypeScript" />
    <img src="https://img.shields.io/badge/SQLite-29272c?style=flat-square&amp;logo=sqlite&amp;logoColor=75c7ee" alt="SQLite" />
    <img src="https://img.shields.io/badge/PWA-ready-29272c?style=flat-square&amp;logo=pwa&amp;logoColor=f4a6c4" alt="Installable web app" />
    <img src="https://img.shields.io/badge/Docker-ready-29272c?style=flat-square&amp;logo=docker&amp;logoColor=f4a6c4" alt="Docker ready" />
  </p>

  <p>
    <a href="#-quick-start"><strong>Quick start</strong></a> ·
    <a href="#-features"><strong>Features</strong></a> ·
    <a href="#-screenshots"><strong>Screenshots</strong></a> ·
    <a href="#-self-host-with-docker"><strong>Self-host</strong></a> ·
    <a href="#-performance"><strong>Performance</strong></a> ·
    <a href="docs/GUIDE.md"><strong>Guide</strong></a>
  </p>

  <img src="docs/screenshots/desktop-room.png" alt="MovieDate screening room with synchronized player and controls" width="90%" />
</div>

<br />

## Why MovieDate

Long-distance movie nights usually mean counting "3, 2, 1, play" over a call and drifting out of sync. MovieDate gives two people one shared screening room:

- **One timeline.** Play, pause, seek and speed changes apply to both screens, and small drift is corrected automatically.
- **Your server, your files.** Movies, chat and accounts stay on hardware you control. No third-party service is contacted by default.
- **Lightweight.** One Rust binary with the web app embedded and SQLite for storage. It idles at about 6 MB of memory.

## ✨ Features

<table>
  <tr>
    <td width="50%" valign="top">
      <h4>🎬 Watch together</h4>
      <ul>
        <li>Synchronized play, pause, seek and speed</li>
        <li>Countdown start and clear buffering indicators for both partners</li>
        <li>Subtitle upload, subtitle language and audio track selection</li>
        <li>Data saver quality (480p) with automatic switching on slow connections</li>
        <li>Timeline thumbnails, bookmarks and continue-watching history</li>
      </ul>
    </td>
    <td width="50%" valign="top">
      <h4>❤️ Stay close</h4>
      <ul>
        <li>Peer-to-peer camera and microphone bubbles (WebRTC)</li>
        <li>Floating emoji reactions, also in fullscreen</li>
        <li>Chat with typing indicator and read receipts</li>
        <li>Join, leave and "stepped away" notices with a soft chime</li>
      </ul>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <h4>🍿 Your library</h4>
      <ul>
        <li>Resumable uploads for large files</li>
        <li>Import from direct video links</li>
        <li>Import from YouTube, Vimeo and other video sites with <a href="https://github.com/yt-dlp/yt-dlp">yt-dlp</a> (optional)</li>
        <li>Automatic posters; FFmpeg converts only files the browser cannot play</li>
      </ul>
    </td>
    <td width="50%" valign="top">
      <h4>📅 Plan the date</h4>
      <ul>
        <li>Shared watchlist with votes — "It's a match" when you both pick a title</li>
        <li>Movie-night scheduling with calendar export and reminders</li>
        <li>One-tap invite link that picks the right address for your partner</li>
        <li>Installable on phones, tablets and desktops (PWA)</li>
      </ul>
    </td>
  </tr>
</table>

## 📸 Screenshots

<div align="center">

| Watch and chat | React live |
| :---: | :---: |
| <img src="docs/screenshots/desktop-chat.png" alt="Shared screening with chat panel" width="440" /> | <img src="docs/assets/reactions.gif" alt="Animated emoji reactions floating over the player" width="440" /> |

| Phone | Tablet | Desktop |
| :---: | :---: | :---: |
| <img src="docs/screenshots/mobile-room.png" alt="Screening room on a phone" width="200" /> | <img src="docs/screenshots/tablet-library.png" alt="Movie library on a tablet" width="270" /> | <img src="docs/screenshots/desktop-plan.png" alt="Movie night planner on desktop" width="380" /> |
| Watch anywhere | Your movie library | Plan your next date |

</div>

<details>
<summary><strong>View all screenshots</strong></summary>
<br />

| | Phone | Tablet | Desktop |
| --- | :---: | :---: | :---: |
| **Home** | <img src="docs/screenshots/mobile-home.png" width="150" alt="Home on a phone" /> | <img src="docs/screenshots/tablet-home.png" width="220" alt="Home on a tablet" /> | <img src="docs/screenshots/desktop-home.png" width="300" alt="Home on desktop" /> |
| **Room** | <img src="docs/screenshots/mobile-room.png" width="150" alt="Room on a phone" /> | <img src="docs/screenshots/tablet-room.png" width="220" alt="Room on a tablet" /> | <img src="docs/screenshots/desktop-room.png" width="300" alt="Room on desktop" /> |
| **Chat** | <img src="docs/screenshots/mobile-chat.png" width="150" alt="Chat on a phone" /> | <img src="docs/screenshots/tablet-chat.png" width="220" alt="Chat on a tablet" /> | <img src="docs/screenshots/desktop-chat.png" width="300" alt="Chat on desktop" /> |
| **Library** | <img src="docs/screenshots/mobile-library.png" width="150" alt="Library on a phone" /> | <img src="docs/screenshots/tablet-library.png" width="220" alt="Library on a tablet" /> | <img src="docs/screenshots/desktop-library.png" width="300" alt="Library on desktop" /> |
| **Plan** | <img src="docs/screenshots/mobile-plan.png" width="150" alt="Planner on a phone" /> | <img src="docs/screenshots/tablet-plan.png" width="220" alt="Planner on a tablet" /> | <img src="docs/screenshots/desktop-plan.png" width="300" alt="Planner on desktop" /> |
| **Settings** | <img src="docs/screenshots/mobile-settings.png" width="150" alt="Settings on a phone" /> | <img src="docs/screenshots/tablet-settings.png" width="220" alt="Settings on a tablet" /> | <img src="docs/screenshots/desktop-settings.png" width="300" alt="Settings on desktop" /> |

<sub>Real MovieDate screenshots with fictional accounts and original demo footage.</sub>

</details>

## 🚀 Quick start

### 1. Install the prerequisites

| Tool | Version | Install |
| --- | --- | --- |
| Rust and Cargo | 1.85 or later | [rustup.rs](https://rustup.rs/) |
| Node.js and npm | 22 or later | [nodejs.org](https://nodejs.org/) |
| FFmpeg and FFprobe | recent release | [ffmpeg.org](https://ffmpeg.org/download.html) |
| yt-dlp *(optional)* | latest | [yt-dlp](https://github.com/yt-dlp/yt-dlp#installation) — only for imports from video sites |

<details>
<summary>macOS (Homebrew)</summary>

```bash
brew install rust node ffmpeg yt-dlp
```

</details>

<details>
<summary>Ubuntu / Debian</summary>

Install Rust and Node.js from the links above, then run:

```bash
sudo apt update
sudo apt install build-essential pkg-config cmake ffmpeg curl lsof
```

</details>

### 2. Get the code

```bash
git clone YOUR_CLONE_URL MovieDate
cd MovieDate
```

Replace `YOUR_CLONE_URL` with the URL from GitHub's **Code** button, or use **Code → Download ZIP**.

### 3. Run it

```bash
./run.sh prod
```

The script installs the frontend packages, builds everything and starts the server. Open **<http://localhost:8080>**, create two accounts, start a date, add a movie and send the invite link.

| Where your partner is | Address to use |
| --- | --- |
| Same computer | `http://localhost:8080` |
| Same Wi-Fi | `https://<your-ip>:8443` — printed at startup; HTTPS lets phones use the camera |
| Anywhere else | Your own HTTPS domain — see [Self-host with Docker](#-self-host-with-docker) |

<details>
<summary>Development mode and manual build</summary>

Hot-reload development server on <http://localhost:5173>:

```bash
./run.sh
```

Manual production build:

```bash
npm --prefix frontend ci
npm --prefix frontend run build
cargo build --locked --release -p moviedate
./target/release/moviedate
```

</details>

## 🐳 Self-host with Docker

Point a domain at your server, open ports 80 and 443, and install Docker with Compose. The bundled Caddy proxy obtains the HTTPS certificate automatically.

```bash
cp deploy/.env.example deploy/.env
```

Set your domain and a private registration code in `deploy/.env`:

```dotenv
MOVIEDATE_DOMAIN=movies.example.com
MOVIEDATE_REGISTRATION_CODE=replace-with-a-long-private-code
```

Start the stack:

```bash
docker compose --env-file deploy/.env -f deploy/compose.yaml up --build -d
```

The stack is capped at 1 CPU and 474 MiB of memory. The [guide](docs/GUIDE.md#configuration) lists every setting, including upload limits, storage quotas and TURN servers for video calls across strict networks.

## 📊 Performance

Measured with the included [stress test](tests/stress/stress.mjs): 60-second runs against a release build on an Intel Core i9-9980HK.

| Active dates | Viewers | Video streams | Peak memory | CPU (avg) | Play/pause delivery (p95) | Errors |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 10 | 20 | 10 · 40 Mbit/s | 40 MB | 6.5% | 64 ms | 0 |
| 50 | 100 | 40 · 160 Mbit/s | 68 MB | 22% | 110 ms | 0 |
| 100 | 200 | 80 · 320 Mbit/s | 86 MB | 25% | 207 ms | 0 |

CPU is relative to one core. A typical two-person date is far below the first row. [Detailed latency, method and reproduction steps →](docs/GUIDE.md#performance)

## 🧱 Built with

| Layer | Technology |
| --- | --- |
| Server | Rust · Tokio · axum · sqlx with SQLite · rustls |
| Frontend | SolidJS · TypeScript · Vite · UnoCSS |
| Media | FFmpeg / FFprobe · HTTP range streaming · optional yt-dlp |
| Real time | WebSockets for sync and chat · WebRTC for camera and voice |
| Testing | Cargo tests · Vitest · Playwright · Node stress test |

## 📚 Documentation

| Document | Contents |
| --- | --- |
| [User and deployment guide](docs/GUIDE.md) | Setup, usage, configuration and performance |
| [Architecture](docs/ARCHITECTURE.md) | Room timeline, media pipeline and REST endpoints |
| [Design system](docs/DESIGN.md) | Colors, type scale, spacing and component rules |
| [Validation](docs/VALIDATION.md) | Checks, measured results and how to reproduce them |
| [Security](SECURITY.md) | Security model, deployment advice and reporting |

## 🤝 Contributing

Issues and pull requests are welcome. Before you open a pull request, run the same checks as CI:

```bash
cargo fmt --all --check
cargo clippy --locked --workspace --all-targets -- -D warnings
cargo test --locked --workspace
npm --prefix frontend run build
npm --prefix frontend test
```

UI changes follow the [design system](docs/DESIGN.md).

## 📄 License

MovieDate is released under the [MIT License](LICENSE). Its synchronization design was informed by [SyncTube](https://github.com/RblSb/SyncTube); see [UPSTREAM.md](UPSTREAM.md) for attribution.

<div align="center">
  <br />
  <sub>Made for movie nights, wherever you both are. 🍿</sub>
</div>
