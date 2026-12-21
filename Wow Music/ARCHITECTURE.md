# Wow Music — System Architecture & Audio Engineering Guide

> Principal Full-Stack Mobile & Audio Systems Blueprint inspired by **Spotify** and **Amazon Music**.

---

## 1. Proposed Production Tech Stack

| Layer | Production Choice | Why It Fits | Runnable Local Equivalent in This Repo |
| --- | --- | --- | --- |
| **Mobile Client** | **React Native (TypeScript)** + `react-native-track-player` + `react-native-mmkv` + `zustand` (or **Flutter** + `just_audio` + `audio_service`) | Single codebase for iOS & Android with native background audio services (Android `MediaSession` / Foreground Service, iOS `AVAudioSession` / `MPNowPlayingInfoCenter`) and hardware EQ bridges. | Responsive **PWA / Web App** (`apps/web`) with Web Audio API, Media Session API & Service Worker + production RN starter (`apps/mobile-starter`) |
| **Backend API** | **Node.js (Fastify + TypeScript)** or **Go** | Low-latency REST/GraphQL, streaming-friendly I/O, clean WebSocket/SSE fan-out for multi-device playback sync. | Zero-dependency **Node.js 26 HTTP + SSE server** (`apps/api`) |
| **Primary Database** | **PostgreSQL 16+** (`pg_trgm`, `tsvector`, monthly partitioned `playback_history`) | Strong relational integrity for users, catalog, collaborative playlists, and licensing ledgers. | Built-in **`node:sqlite` (`DatabaseSync`)** mirroring `schema.postgres.sql` |
| **Cache & Real-Time State** | **Redis 7** (playback session state, rate limiting, hot search cache, Pub/Sub for WS/SSE fan-out) | Sub-millisecond reads for active playback state and multi-node real-time sync. | In-memory `SyncHub` + persisted `playback_sessions` table |
| **Audio Storage & CDN** | **AWS S3 / Cloudflare R2** + **CloudFront / Cloudflare CDN** | Zero-egress (R2) chunked HLS/DASH delivery of Opus/AAC/FLAC renditions with signed URLs. | Procedural multi-tier WAV **HTTP `206 Partial Content` Range streaming** (`audioSynth.mjs`) |
| **Search & Analytics** | **Meilisearch / OpenSearch** (catalog typo-tolerance) + **ClickHouse** (royalty & recommendation events) | Fast prefix search across millions of tracks, artists, albums, moods, and genres. | Parameterized SQL `LIKE` + multi-field relevance scoring |

---

## 2. High-Level System Architecture

```mermaid
flowchart LR
    subgraph Clients["Clients"]
        RN["Mobile App (RN / Flutter)"]
        WEB["Web / PWA Client"]
    end

    subgraph Edge["Edge & Media Delivery"]
        CDN["CDN + Signed HLS/DASH"]
        R2["Object Storage (S3 / R2)\nOpus / AAC / FLAC"]
    end

    subgraph Backend["API & Real-Time Services"]
        API["API Gateway (REST / GraphQL)\nJWT + OAuth"]
        SYNC["Playback Sync Hub\n(SSE / WebSocket)"]
        REC["Recommendation & Smart\nPlaylist Engine"]
    end

    subgraph Data["Data Layer"]
        PG["PostgreSQL\nCatalog, Users, Playlists"]
        REDIS["Redis\nActive Sessions, Pub/Sub, Cache"]
        SRCH["Search Index\n(Meilisearch / OpenSearch)"]
    end

    RN --> API
    WEB --> API
    RN <--> SYNC
    WEB <--> SYNC
    RN --> CDN
    WEB --> CDN
    CDN --> R2
    API --> PG
    API --> REDIS
    API --> SRCH
    API --> REC
    SYNC <--> REDIS
    REC --> PG
```

---

## 3. Clean Monorepo Folder Structure

```text
Wow Music/
├── package.json                        # Root scripts: start, dev, seed, test
├── README.md                           # Quick start & feature overview
├── ARCHITECTURE.md                     # This blueprint, roadmap & edge-case matrix
├── database/
│   ├── schema.postgres.sql             # Production PostgreSQL DDL
│   └── schema.sqlite.sql               # Local SQLite DDL (mirrors PG)
├── apps/
│   ├── api/
│   │   ├── src/
│   │   │   ├── config.mjs              # Env config & audio quality tier matrix
│   │   │   ├── db.mjs                  # SQLite connection & schema bootstrap
│   │   │   ├── seed.mjs                # Catalog, playlists, demo user & history seeder
│   │   │   ├── auth.mjs                # scrypt hashing + HS256 JWT + middleware
│   │   │   ├── audioSynth.mjs          # Quality-aware procedural WAV Range streamer
│   │   │   ├── recommendations.mjs     # Personalized feed & smart playlist rule engine
│   │   │   ├── syncHub.mjs             # Real-time SSE playback state broadcaster
│   │   │   ├── routes.mjs              # REST API endpoints
│   │   │   ├── static.mjs              # Static asset serving for apps/web
│   │   │   └── server.mjs              # Entrypoint & graceful shutdown
│   │   └── tests/api.test.mjs          # End-to-end API & streaming tests
│   ├── web/
│   │   ├── index.html                  # App shell (responsive mobile-first + desktop)
│   │   ├── manifest.webmanifest        # Installable PWA config
│   │   ├── sw.js                       # Service worker for offline shell + audio cache
│   │   ├── styles.css                  # Light / Dark / AMOLED theme tokens & layout
│   │   └── js/
│   │       ├── api.js                  # REST client & SSE sync subscriber
│   │       ├── artwork.js              # Album art generator + dominant color extractor
│   │       ├── theme.js                # Theme engine & modular home layout manager
│   │       ├── audioEngine.js          # Dual-deck Web Audio API (5-band EQ, crossfade, gapless, Media Session)
│   │       ├── store.js                # Centralized state store
│   │       ├── ui.js                   # Modular views (Home, Search, Library, Player, Customizer)
│   │       └── app.js                  # Bootstrap, DnD queue/layout, shortcuts
│   └── mobile-starter/                 # Production React Native (TypeScript) reference
│       ├── package.json
│       ├── tsconfig.json
│       └── src/
│           ├── theme/ThemeEngine.ts
│           ├── audio/PlaybackService.ts
│           ├── audio/usePlayerStore.ts
│           ├── audio/AdaptiveStreamManager.ts
│           └── api/client.ts
```

---

## 4. Audio Quality Tiers & Adaptive Streaming

| Tier | Codec (Production) | Bitrate / Format | Sample Rate (Demo WAV) | Best For |
| --- | --- | --- | --- | --- |
| `data_saver` | Opus / HE-AAC v2 | 64 kbps | 11,025 Hz mono | Cellular / low bandwidth |
| `normal` | Opus / AAC-LC | 160 kbps | 22,050 Hz mono | Balanced daily listening |
| `high` | AAC-LC / Ogg Vorbis | 320 kbps | 44,100 Hz mono | Wi-Fi / headphones |
| `lossless` | FLAC (16–24 bit) | 1,411+ kbps | 44,100 Hz stereo | Hi-Fi / studio DACs |

In production, each uploaded master is transcoded by a worker pipeline (FFmpeg + queue) into HLS/fMP4 segments (2–4 s chunks) plus encrypted AES-128 / FairPlay / Widevine keys for licensed content.

---

## 5. Key Edge Cases & Mitigation Playbook

| Edge Case | Impact | Production Mitigation |
| --- | --- | --- |
| **Network drops / flaky cellular** | Mid-track stalls, dead seek bar, stuck buffering spinner | Pre-fetch next 1–2 tracks & keep a 15–30 s forward ring buffer; downgrade ABR tier automatically after 2 consecutive stalls; retry with exponential backoff + jitter (`1s → 2s → 4s → 8s`); fall back to cached offline rendition when `navigator.onLine === false` or `NetInfo` reports unreachable. |
| **OS background execution limits** | iOS suspends JS timers/network after ~30 s; Android Doze kills unpromoted services | On Android, promote playback to a **Foreground Service** with `mediaPlayback` type and persistent notification. On iOS, configure `AVAudioSessionCategoryPlayback` with background `audio` mode. Keep progression & next-track transitions inside the native layer (`AVQueuePlayer` / `ExoPlayer`), never JS `setInterval`. |
| **Audio focus interruptions (calls, alarms, navigation)** | Two audio streams clash or playback never resumes after a call | Listen for `RemoteDuck` / `AUDIOFOCUS_LOSS_TRANSIENT` (pause & remember `wasPlaying`), `AUDIOFOCUS_LOSS_TRANSIENT_CAN_DUCK` (attenuate gain to 20% for nav prompts, ramp back over 400 ms), `AUDIOFOCUS_LOSS` (pause cleanly), and `AudioBecomingNoisy` (pause immediately when Bluetooth headphones disconnect). |
| **Crossfade & gapless transition glitches** | Audible clicks, volume dips, or double-played intros | Use **equal-power crossfade curves** (`cos`/`sin` rather than linear ramps) across two independent audio decks (`A` and `B`). Pre-warm Deck `B` before `track.duration - crossfadeSeconds`. When `gapless=true` and `crossfade=0`, trim encoder priming delay/padding (`iTunSMPB` / `LAME` header) and schedule sample-accurate handoff. |
| **Multi-device playback state drift** | Position jumps backward or two tabs fight over play/pause | Use optimistic local updates with monotonic `updatedAt` timestamps (last-write-wins with `device_id` tie-break). Throttle server sync pulses (e.g., every 10 s while playing + immediately on play/pause/seek/skip/queue edit). Client computes current playhead as `position_ms + (now - syncedAt)` when `is_playing === true`. |
| **Offline storage bloat & licensing expiry** | Device runs out of disk or keeps playing revoked tracks | Cap offline cache with an explicit user quota (e.g., 2 GB / 5 GB / 10 GB) and LRU eviction excluding pinned downloads. Store `expires_at` per download lease and silently renew on Wi-Fi every 14–30 days. |
| **Dynamic accent color readability** | Bright album art produces unreadable white text on yellow buttons | Compute WCAG relative luminance (`L = 0.2126R + 0.7152G + 0.0722B`) for extracted accents; auto-pick `#0B0D10` or `#FFFFFF` foreground ink to maintain ≥ 4.5:1 contrast, and clamp extreme saturation/lightness in Light/AMOLED modes. |

---

## 6. Step-by-Step 14-Week Development Roadmap

1. **Define Scope & Customization Features (Weeks 1–2)**
   Lock MVP scope: dynamic artwork themes, Light/Dark/AMOLED modes, modular home sections, 5-band EQ + presets, crossfade (0–12 s), gapless playback, smart/collaborative playlists, and offline downloads. Finalize licensing/royalty reporting plan (ISRC tracking, play completion thresholds ≥ 30 s, territory restrictions).
2. **Choose Tech Stack & Architecture (Weeks 2–3)**
   Standardize mobile client (React Native + `react-native-track-player` or Flutter + `just_audio`), backend (Node.js/Fastify or Go), PostgreSQL (relational catalog/playlists), Redis (session cache & Pub/Sub), and S3/R2 + CDN for audio and artwork.
3. **Design Customizable UI/UX & Theme System (Weeks 3–5)**
   Wireframe Home, Search, Library, Playlist Detail, Customizer, and Full-Screen Player. Build centralized Theme & Layout Config driving accent colors, density, card layouts, and EQ presets.
4. **Build Core Audio Player & Background Service (Weeks 5–8)**
   Implement play/pause/seek/next/prev, shuffle/repeat, drag-and-drop queue reordering, dual-deck crossfade, gapless playback, background service, lock-screen/notification controls, headset button events, and audio focus handling.
5. **Develop Backend APIs, Search & Offline Caching (Weeks 8–11)**
   Ship JWT/OAuth auth, user preferences, playlist CRUD (standard, collaborative, smart), catalog/Range streaming, fast indexed search, and offline download management with lease checks.
6. **Add Personalization, Testing & Launch (Weeks 11–14+)**
   Launch listening-history/like/skip-based recommendations & Artist Radio. Stress-test on low networks, call/alarm interruptions, Bluetooth disconnects, and battery usage. Run beta cohorts before App Store & Play Store submission.
