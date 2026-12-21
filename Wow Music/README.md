# Wow Music — Customizable Music Streaming Platform

A full-stack, runnable music streaming application inspired by **Spotify** and **Amazon Music**, featuring dynamic album-art theming, Light/Dark/AMOLED modes, a modular home feed builder, a dual-deck Web Audio API engine (real 5-band EQ, presets, 0–12 s crossfade, gapless playback, sleep timer, Media Session lock-screen controls), HTTP `206` Range audio streaming, real-time SSE multi-session playback sync, offline PWA caching, smart/collaborative playlists, and a production **React Native (TypeScript)** mobile starter.

> **Zero external dependencies required to run locally.** Uses built-in Node.js `http`, `crypto`, and `node:sqlite` (`DatabaseSync`).

## Quick Start

```powershell
# 1. Start the API + Web Player (auto-creates & seeds SQLite DB on first run)
npm start

# 2. Open in browser
#    http://localhost:3000

# 3. Run automated integration tests
npm test
```

**Demo Account** (auto-seeded):
- Email: `demo@wowmusic.app`
- Password: `Password123!`
- *(You can also register a new account or click "Use Demo Account" in the sign-in modal.)*

## Key Features Built

### 1. Customizable UI & Theme Engine (`apps/web/js/theme.js`, `artwork.js`)
- **Dynamic Artwork Accent Colors**: extracts dominant/secondary colors from the active album art with WCAG contrast-safe foreground text calculation.
- **Light / Dark / AMOLED (`#000000`) Modes** + card density switcher (`Compact` / `Comfortable` / `Spacious`) + manual accent swatches.
- **Modular Home Feed Builder**: drag-and-drop or move up/down, pin to top, or hide/show sections (*Quick Picks*, *Recently Played*, *Mood Mixes*, *Focus Mix*, *Workout*, *Artist Radio*, *New Releases*). Persisted to `user_preferences`.

### 2. Audio Streaming & Playback Engine (`apps/web/js/audioEngine.js`, `apps/api/src/audioSynth.mjs`)
- **Real Playable Audio**: 16 distinct procedurally synthesized tracks served over HTTP **`206 Partial Content` Range streaming** with quality-tier sample rates (`data_saver`, `normal`, `high`, `lossless`).
- **Dual-Deck Engine**: equal-power crossfade (`0–12 s`) and gapless track handoff.
- **5-Band Parametric Equalizer**: `60 Hz`, `230 Hz`, `910 Hz`, `3.6 kHz`, `14 kHz` real `BiquadFilterNode` sliders + presets (*Flat*, *Bass Boost*, *Vocal*, *Acoustic*, *Electronic*, *Late Night*).
- **Sleep Timer** (off / 5 / 15 / 30 / 60 min + fade-out).
- **OS Media Controls**: Media Session API integration for lock-screen metadata, play/pause, seek, and next/previous buttons.
- **Offline Downloads**: real Cache API + Service Worker caching (`sw.js`) tracked in `offline_downloads`.
- **Drag-and-Drop Queue Management**, shuffle, repeat (`off` / `all` / `one`), volume normalization toggle, and **real-time playback sync** via SSE across browser tabs/sessions.

### 3. Full Songs + Official YouTube In-App Player + Live Releases (`apps/api/src/`)
- **In-App Official YouTube Player (`/api/youtube/*`)**: Docked official `youtube-nocookie.com` IFrame Player lets you play **full 3–5+ min official songs** right inside Wow Music — paste any YouTube URL with zero setup, or add a free **YouTube Data API v3 key** from inside the UI for live search across all singers & languages.
- **Live Trending Full Songs (`/api/full/trending`)**: Automatically pulls fresh weekly full-length (2–6 min) songs from the **Audius public API** onto the Home screen.
- **Live New & Top Releases (`/api/online/new`)**: Automatically fetches live charts by country (`India`, `US`, `Korea`, `Japan`, `Latin`, `France`, `Brazil`) from Apple iTunes RSS whenever new songs drop — with 1-click `↗ Full` links to official full audio on YouTube.
- **Free Full-Length Songs Search (`/api/full/search`)**: Powered by Audius (legal, free, no API key needed) — stream full 2–6 minute songs directly inside the player.
- **Global Singers Directory (`/api/singers` & `/api/online/search`)**: 149 curated Indian & global singers across all 15 languages (with 30s Apple iTunes previews + 1-click official `↗ Full` YouTube links).
- **Multi-File Full Song Upload (`/api/uploads/track`)**: Select one or multiple MP3/M4A/WAV/OGG/FLAC files (max 25 MB each) and play them full-length with 5-band EQ, crossfade, dynamic theme colors, and playlists.
- **15 Languages in one app**: Hindi (`हिन्दी`), Nepali (`नेपाली`), English, Punjabi (`ਪੰਜਾਬੀ`), Tamil (`தமிழ்`), Telugu (`తెలుగు`), Bengali (`বাংলা`), Marathi (`मराठी`), Malayalam (`മലയാളം`), Korean (`한국어`), Spanish (`Español`), Japanese (`日本語`), French (`Français`), Arabic (`العربية`), and Portuguese (`Português`).
- **Explore by Language Hub** on the Home screen, language filter chips in Search, `language` smart-playlist rules, `/api/languages` endpoint, and `preferredLanguages` recommendation boosting.
- **Email & Phone OTP Auth (`/api/auth/otp/request` & `/api/auth/otp/verify`)**: 6-digit HMAC-hashed single-use OTPs with 5-minute expiry, 30s resend cooldown, max-5 attempt lockout, Dev Mode preview for local testing, plus production provider hooks for **Resend Email** (`RESEND_API_KEY`) and **Twilio SMS** (`TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_FROM_NUMBER`).
- JWT (HS256) auth with `scrypt` password hashing + OAuth-ready provider field.
- Full CRUD for playlists: standard, **collaborative** (with collaborator management), and **smart auto-playlists** (rule-based on mood, genre, BPM, likes, or play count).
- Fast search & filtering across tracks, albums, artists, playlists, genres, and moods.
- Personalized home feed & recommendations weighted by listening history, likes, skips, and affinity.
- Full production PostgreSQL schema in [`database/schema.postgres.sql`](./database/schema.postgres.sql).
- Production React Native mobile reference in [`apps/mobile-starter/`](./apps/mobile-starter/).

## Admin Dashboard
Sign in with `demo@wowmusic.app` / `Password123!` and open **Admin** in the sidebar to view live KPIs, language breakdown, user roles & plans, catalog tracks (with delete & upload), recent OTP logs, provider status, and **1-click database exports** (viewer-ready `.sqlite`, Excel `.csv`, and `.json`).

## Architecture & Roadmap

See [`ARCHITECTURE.md`](./ARCHITECTURE.md) for the complete system diagram, quality tier matrix, edge-case mitigation playbook (network drops, OS background limits, audio focus interruptions), and 14-week development roadmap.
