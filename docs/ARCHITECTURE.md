# Architecture

MovieDate follows the proposed modular monolith. The production process hosts REST APIs, WebSockets and embedded frontend assets. Movie bytes are streamed over HTTP from private disk storage independently to each browser.

```mermaid
flowchart LR
    A[Partner A browser] <-->|Room WebSocket| R[Room actor]
    B[Partner B browser] <-->|Room WebSocket| R
    A <-->|HTTP byte ranges| M[Media delivery]
    B <-->|HTTP byte ranges| M
    A -->|REST and streaming upload| I[Import workers]
    B -->|REST and streaming upload| I
    R --> D[(SQLite WAL)]
    I --> D
    I -->|Probe, remux or transcode| F[FFmpeg]
    F --> S[(Private media files)]
    M --> S
    M --> D
```

## Room ownership and timeline

The actor serializes room mutations through a bounded channel and publishes the latest complete snapshot via a watch channel. Each authenticated user can maintain multiple connections per room, and readiness is aggregated across their connections. The room capacity counts unique users and is enforced in SQLite, independently of presence.

Positions and monotonic timestamps use milliseconds. Playing position is the anchor position plus elapsed monotonic time multiplied by rate. The clock estimator uses timestamped pings, a rolling set of low-RTT samples and their median offset. A scheduled start allows time for both browsers to receive the same state. A committed seek resets the readiness barrier. A manual pause clears the playback intent, and a reconnect or buffer event waits for readiness unless the users deliberately disable the pause policy.

The browser uses a persistent HTMLVideoElement, adjusts rate slightly for moderate drift, and seeks for larger errors. Brief fluctuations in playback readiness have a grace period before pausing the room. Shared controls are explicit commands. Local volume, mute, captions and fullscreen never send room commands. The latest snapshot is broadcast once per second as well as immediately after an event. Room position is persisted on transitions and every ten seconds. Restored rooms start paused.

## Media

1. The client creates a job with title and declared size, then streams an upload to its job endpoint. URL jobs have an equivalent state progression.
2. The server hashes while writing to a generated temporary path. It enforces per-file and per-user quota, bounded workers, transfer timeout and cancellation.
3. Supported containers are recognized before FFprobe reads the tracks and duration. Browser-compatible H.264/AAC MP4 is played directly, compatible alternate containers are remuxed, and unsupported codecs use a single-threaded FFmpeg rendition capped at 1080p. A supported text subtitle track is extracted to WebVTT when available.
4. Completed media is atomically moved to private storage. SQLite stores metadata and access information. A completed job identifies one library item.
5. The content endpoint checks ownership or room access on each request and handles full files, range requests, HEAD, ETag and If-Range. Content is streamed with bounded buffers.
6. Deleting owned media conditionally clears that movie from each affected room through its authoritative actor. The final deletion checks that no room selected it again, removes import records and metadata, and frees stored media files.

Imports are serialized by default. The browser tracks upload bytes immediately and combines them with server-side job progress, retaining the status when the library drawer closes. The production runtime uses one asynchronous executor and a small SQLite pool. Docker limits MovieDate and its media subprocesses to 0.9 CPU and 410 MiB, reserving the remaining 0.1 CPU and 64 MiB for Caddy.

Resumable local uploads append bounded 4 MiB chunks at an explicitly checked offset, synchronize the temporary file before committing the received-byte count, and recover valid partial files on restart. The finalization worker hashes the file with a bounded buffer and uses the same preparation and persistence path as full-file imports. Media tracks are discovered on demand, and additional audio streams are prepared as separate audio-only files using the existing FFmpeg worker. Subtitle uploads and cached track files count toward storage quota. The browser synchronizes selected alternate audio to its native video player.

Date planning, chat history, bookmarks and watch history are scoped to authorized room members. Chat messages are bounded in SQLite, while ephemeral reactions and new messages are distributed through a bounded room broadcast channel. The date tools drawer requests its metadata only while open. Deleting a date deletes its membership and date records. A partner leaving a date revokes their presence and their shared-media access in that date while preserving uploaded media. Session revocations immediately close all sockets using that session, with heartbeat detection for lost connections.

## REST endpoints

All paths have the prefix `/api/v1`.

| Method | Path | Purpose |
|---|---|---|
| POST | /auth/register, /auth/login, /auth/logout | Account and session |
| GET | /auth/me, /settings | Current account and storage |
| GET, POST | /rooms | List or create dates |
| GET | /rooms/{id} | Private room snapshot |
| DELETE | /rooms/{id} | Delete an owned date or remove the caller's membership |
| POST | /rooms/{id}/invites | Generate or rotate invite |
| POST | /invites/redeem | Redeem single-use token |
| POST | /rooms/{id}/media | Select a movie or clear the selection |
| GET (WS) | /rooms/{id}/ws | Room protocol v1 |
| POST | /media/uploads, /media/imports | Create import job |
| PUT | /jobs/{id}/upload | Send file body as a stream |
| GET | /jobs, /jobs/{id} | Import progress |
| POST | /jobs/{id}/cancel | Cancel job |
| GET, DELETE | /media, /media/{id} | Library and owned media deletion |
| GET, HEAD | /media/{id}/content | Authenticated streaming |
| GET | /media/{id}/tracks, /media/{id}/captions | Subtitle and audio metadata and legacy VTT |
| POST | /media/{id}/subtitles | Upload SRT or WebVTT subtitles |
| GET, HEAD | /media/{id}/tracks/{track}/content | Authenticated alternate audio or subtitle content |
| DELETE | /media/{id}/tracks/{track} | Remove an uploaded subtitle |
| PATCH | /jobs/{id}/upload | Append a resumable upload chunk |
| POST | /jobs/{id}/complete | Prepare a fully uploaded file |
| GET | /rooms/{id}/extras | Schedule, watchlist, chat, bookmarks and history |
| PUT | /rooms/{id}/schedule | Change planned screening time |
| POST, PATCH, DELETE | /rooms/{id}/watchlist, /rooms/{id}/watchlist/{entry} | Manage shared watchlist |
| POST, DELETE | /rooms/{id}/bookmarks, /rooms/{id}/bookmarks/{entry} | Manage shared bookmarks |

Mutating REST requests and WebSocket upgrades must use a trusted origin: the configured public origin, an explicitly configured additional origin, or an enumerated IP address on the server's local network using the listening port. The authenticated session cookie is read by native browser media requests. Invitations list the available server and local-network addresses with a single shared invitation token. HTTPS cookies include Secure, while local HTTP cookies remain usable by a phone or computer on the same trusted network.

## Scope

The implementation targets private two-person rooms and direct authorized HTTP(S) sources. The browser app includes resumable uploads, chat, reactions, scheduling, shared watchlists, multiple audio and subtitle tracks, personalized controls, bookmarks, watch history and installable web shortcuts. WebRTC, adaptive HLS and separately distributed native mobile packages remain possible future extensions.
