<div align="center">
  <h1><img src="docs/assets/readme-banner.webp" alt="MovieDate — Your private cinema for two" width="100%" /></h1>
  <p>
    <a href="#install-and-run"><img src="https://img.shields.io/badge/GET_STARTED-f4a6c4?style=for-the-badge&amp;logoColor=292027" alt="Get started" /></a>
    <a href="#docker-deployment"><img src="https://img.shields.io/badge/SELF_HOST-29272c?style=for-the-badge&amp;logo=docker&amp;logoColor=f4a6c4" alt="Self-host" /></a>
    <a href="docs/GUIDE.md"><img src="https://img.shields.io/badge/DOCUMENTATION-29272c?style=for-the-badge&amp;logoColor=f4a6c4" alt="Documentation" /></a>
  </p>
  <p>
    <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-f4a6c4?style=flat-square" alt="MIT License" /></a>
    <img src="https://img.shields.io/badge/Rust-2024-29272c?style=flat-square&amp;logo=rust" alt="Rust 2024" />
    <img src="https://img.shields.io/badge/SolidJS-TypeScript-29272c?style=flat-square&amp;logo=solid&amp;logoColor=8ab4f8" alt="SolidJS and TypeScript" />
    <img src="https://img.shields.io/badge/SQLite-29272c?style=flat-square&amp;logo=sqlite&amp;logoColor=75c7ee" alt="SQLite" />
    <img src="https://img.shields.io/badge/PWA-ready-29272c?style=flat-square&amp;logo=pwa&amp;logoColor=f4a6c4" alt="Installable web app" />
  </p>
  <p>Self-hosted watch parties for two, on desktop, phones and tablets.</p>
</div>

## Install and run

### 1. Download MovieDate

Use GitHub’s **Code → Download ZIP** and extract it, or replace `YOUR_CLONE_URL` with the URL copied from **Code**.

```bash
git clone YOUR_CLONE_URL
cd MovieDate
```

### 2. Install prerequisites

| Required | Install |
| --- | --- |
| Rust stable and Cargo | [rustup.rs](https://rustup.rs/) |
| Node.js 22+ and npm | [nodejs.org](https://nodejs.org/) |
| FFmpeg and FFprobe | [FFmpeg downloads](https://ffmpeg.org/download.html) |

On macOS with Homebrew, run

```bash
brew install rust node ffmpeg
```

On Ubuntu/Debian, install Rust and Node.js using the links above, then run

```bash
sudo apt update
sudo apt install build-essential pkg-config cmake ffmpeg curl lsof
```

### 3. Start MovieDate

From the extracted or cloned project directory, run

```bash
./run.sh prod
```

The script installs dependencies, builds the frontend and starts the server. Open **[http://localhost:8080](http://localhost:8080)**.

<details>
<summary>Manual installation and launch</summary>

```bash
npm --prefix frontend ci
npm --prefix frontend run build
cargo build --locked --release -p moviedate
./target/release/moviedate
```

For development with hot reload, run `./run.sh` and open [localhost:5173](http://localhost:5173).

</details>

### 4. Start a movie night

Create accounts → Create a date → Upload a movie → Invite your partner → Play together.

| Devices | Open |
| --- | --- |
| Same computer | `http://localhost:8080` |
| Same Wi-Fi | `http://<host-ip>:8080` (printed at startup) |
| Different networks | Your public HTTPS domain ([Docker setup](#docker-deployment)) |

## Docker deployment

Install Docker with Compose, point your domain to the server and open ports 80 and 443.

```bash
cp deploy/.env.example deploy/.env
```

Edit `deploy/.env` with your domain and a private registration code.

```dotenv
MOVIEDATE_DOMAIN=movies.example.com
MOVIEDATE_REGISTRATION_CODE=your-private-code
```

```bash
docker compose --env-file deploy/.env -f deploy/compose.yaml up --build -d
```

Open your HTTPS domain. [Full setup and configuration guide →](docs/GUIDE.md)

## Screenshots

| Watch and chat | React live |
| :---: | :---: |
| <img src="docs/screenshots/desktop-chat.png" alt="MovieDate shared screening with chat and synchronized player controls" width="460" /> | <img src="docs/assets/reactions.gif" alt="Animated demo of MovieDate partners sending flying emoji reactions" width="460" /> |

<div align="center">
  <table>
    <tr>
      <td align="center"><strong>2 people</strong><br /><sub>per date</sub></td>
      <td align="center"><strong>~6 MB</strong><br /><sub>measured idle memory</sub></td>
      <td align="center"><strong>1 CPU</strong><br /><sub>Docker CPU quota</sub></td>
      <td align="center"><strong>474 MiB</strong><br /><sub>Docker memory limit</sub></td>
    </tr>
  </table>
</div>

### On every screen

| Phone | Tablet | Desktop |
| :---: | :---: | :---: |
| <img src="docs/screenshots/mobile-room.png" alt="Phone screening" width="210" /> | <img src="docs/screenshots/tablet-library.png" alt="Tablet library" width="280" /> | <img src="docs/screenshots/desktop-plan.png" alt="Desktop movie night planner" width="390" /> |
| Watch anywhere | Your movie library | Plan your next date |

[View all 18 screenshots →](docs/screenshots) · [Benchmark results →](docs/GUIDE.md#performance)

<sub>Actual MovieDate screenshots with fictional accounts and original demo film imagery.</sub>

## Features

| | |
| --- | --- |
| 🎬 Synchronized playback & countdowns | ❤️ Floating reactions, chat & presence |
| 📹 Peer-to-peer video & voice | 📅 Shared watchlist & movie-night planner |
| 🍿 Resumable uploads & URL imports | 🎧 Subtitles, audio tracks & data saver |
| 🔖 Bookmarks & watch history | 📱 Landscape mode & home-screen install |

## Documentation

[Complete user & deployment guide](docs/GUIDE.md) · [Architecture](docs/ARCHITECTURE.md) · [Design](docs/DESIGN.md) · [Validation](docs/VALIDATION.md) · [Security](SECURITY.md)

[MIT License](LICENSE) · [Upstream attribution](UPSTREAM.md)
