-- ============================================================================
-- Wow Music — Production PostgreSQL Schema (v1.0)
-- Designed for PostgreSQL 16+ with pg_trgm & pgcrypto extensions
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- ----------------------------------------------------------------------------
-- USERS & AUTHENTICATION
-- ----------------------------------------------------------------------------
CREATE TABLE users (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    email           TEXT NOT NULL UNIQUE,
    phone           TEXT UNIQUE,
    username        TEXT NOT NULL UNIQUE,
    display_name    TEXT NOT NULL,
    password_hash   TEXT,                        -- NULL when OAuth-only account
    auth_provider   TEXT NOT NULL DEFAULT 'local'
                    CHECK (auth_provider IN ('local', 'google', 'apple', 'spotify', 'email_otp', 'phone_otp')),
    oauth_subject   TEXT,
    avatar_url      TEXT,
    subscription    TEXT NOT NULL DEFAULT 'free'
                    CHECK (subscription IN ('free', 'plus', 'lossless')),
    role            TEXT NOT NULL DEFAULT 'listener'
                    CHECK (role IN ('listener', 'artist', 'admin')),
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_users_oauth ON users (auth_provider, oauth_subject)
    WHERE oauth_subject IS NOT NULL;

CREATE TABLE refresh_tokens (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id         UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    token_hash      TEXT NOT NULL UNIQUE,
    device_name     TEXT,
    expires_at      TIMESTAMPTZ NOT NULL,
    revoked_at      TIMESTAMPTZ,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_refresh_tokens_user ON refresh_tokens (user_id);

CREATE TABLE otp_codes (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    identifier      TEXT NOT NULL,               -- normalized email or E.164 phone
    channel         TEXT NOT NULL CHECK (channel IN ('email', 'phone')),
    code_hash       TEXT NOT NULL,               -- HMAC-SHA256 hash (never plaintext)
    attempts        SMALLINT NOT NULL DEFAULT 0,
    expires_at      TIMESTAMPTZ NOT NULL,
    consumed_at     TIMESTAMPTZ,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_otp_identifier ON otp_codes (identifier, created_at DESC);

-- ----------------------------------------------------------------------------
-- CATALOG: ARTISTS, ALBUMS, TRACKS
-- ----------------------------------------------------------------------------
CREATE TABLE artists (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name            TEXT NOT NULL,
    slug            TEXT NOT NULL UNIQUE,
    bio             TEXT DEFAULT '',
    primary_genre   TEXT NOT NULL,
    avatar_url      TEXT,
    accent_color    CHAR(7) NOT NULL DEFAULT '#1DB954',
    monthly_listeners INTEGER NOT NULL DEFAULT 0,
    verified        BOOLEAN NOT NULL DEFAULT FALSE,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_artists_name_trgm ON artists USING gin (name gin_trgm_ops);
CREATE INDEX idx_artists_genre ON artists (primary_genre);

CREATE TABLE albums (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    artist_id       UUID NOT NULL REFERENCES artists(id) ON DELETE CASCADE,
    title           TEXT NOT NULL,
    release_date    DATE NOT NULL,
    album_type      TEXT NOT NULL DEFAULT 'album'
                    CHECK (album_type IN ('album', 'ep', 'single', 'compilation')),
    genre           TEXT NOT NULL,
    language        TEXT NOT NULL DEFAULT 'English',
    cover_url       TEXT,
    dominant_color  CHAR(7) NOT NULL DEFAULT '#1DB954',
    secondary_color CHAR(7) NOT NULL DEFAULT '#0F172A',
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_albums_artist ON albums (artist_id);
CREATE INDEX idx_albums_title_trgm ON albums USING gin (title gin_trgm_ops);
CREATE INDEX idx_albums_release_date ON albums (release_date DESC);

CREATE TABLE tracks (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    album_id        UUID NOT NULL REFERENCES albums(id) ON DELETE CASCADE,
    artist_id       UUID NOT NULL REFERENCES artists(id) ON DELETE CASCADE,
    title           TEXT NOT NULL,
    track_number    SMALLINT NOT NULL DEFAULT 1,
    duration_ms     INTEGER NOT NULL CHECK (duration_ms > 0),
    genre           TEXT NOT NULL,
    mood            TEXT NOT NULL,
    language        TEXT NOT NULL DEFAULT 'English',
    bpm             SMALLINT,
    explicit        BOOLEAN NOT NULL DEFAULT FALSE,
    isrc            TEXT UNIQUE,
    lyrics_lrc      TEXT,
    -- Audio delivery objects (Cloudflare R2 / AWS S3 + CloudFront/CDN)
    hls_manifest_url TEXT,
    audio_key_low   TEXT,   -- ~64 kbps Opus/AAC (Data Saver)
    audio_key_norm  TEXT,   -- ~160 kbps Opus/AAC (Normal)
    audio_key_high  TEXT,   -- ~320 kbps AAC (High)
    audio_key_flac  TEXT,   -- Lossless FLAC / 16-24 bit
    waveform_peaks  JSONB DEFAULT '[]'::jsonb,
    play_count      BIGINT NOT NULL DEFAULT 0,
    search_vector   TSVECTOR GENERATED ALWAYS AS (
        to_tsvector('english', coalesce(title, '') || ' ' || coalesce(genre, '') || ' ' || coalesce(mood, '') || ' ' || coalesce(language, ''))
    ) STORED,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_tracks_album ON tracks (album_id, track_number);
CREATE INDEX idx_tracks_artist ON tracks (artist_id);
CREATE INDEX idx_tracks_genre_mood ON tracks (genre, mood);
CREATE INDEX idx_tracks_language ON tracks (language);
CREATE INDEX idx_tracks_search ON tracks USING gin (search_vector);
CREATE INDEX idx_tracks_title_trgm ON tracks USING gin (title gin_trgm_ops);

-- ----------------------------------------------------------------------------
-- PLAYLISTS (STANDARD, COLLABORATIVE, SMART AUTO-PLAYLISTS)
-- ----------------------------------------------------------------------------
CREATE TABLE playlists (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_id        UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    title           TEXT NOT NULL,
    description     TEXT DEFAULT '',
    cover_url       TEXT,
    accent_color    CHAR(7),
    is_public       BOOLEAN NOT NULL DEFAULT TRUE,
    is_collaborative BOOLEAN NOT NULL DEFAULT FALSE,
    is_smart        BOOLEAN NOT NULL DEFAULT FALSE,
    -- Smart playlist rule DSL, e.g.:
    -- {"match":"all","rules":[{"field":"mood","op":"eq","value":"Focus"},{"field":"play_count","op":"gte","value":2}],"limit":25,"sort":"play_count_desc"}
    smart_rules     JSONB,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_playlists_owner ON playlists (owner_id);
CREATE INDEX idx_playlists_title_trgm ON playlists USING gin (title gin_trgm_ops);

CREATE TABLE playlist_tracks (
    playlist_id     UUID NOT NULL REFERENCES playlists(id) ON DELETE CASCADE,
    track_id        UUID NOT NULL REFERENCES tracks(id) ON DELETE CASCADE,
    added_by        UUID REFERENCES users(id) ON DELETE SET NULL,
    position        INTEGER NOT NULL,
    added_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (playlist_id, track_id)
);

CREATE INDEX idx_playlist_tracks_order ON playlist_tracks (playlist_id, position);

CREATE TABLE playlist_collaborators (
    playlist_id     UUID NOT NULL REFERENCES playlists(id) ON DELETE CASCADE,
    user_id         UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    role            TEXT NOT NULL DEFAULT 'editor'
                    CHECK (role IN ('editor', 'viewer')),
    invited_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (playlist_id, user_id)
);

-- ----------------------------------------------------------------------------
-- USER ENGAGEMENT: LIKES, PLAYBACK HISTORY, OFFLINE DOWNLOADS
-- ----------------------------------------------------------------------------
CREATE TABLE user_likes (
    user_id         UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    track_id        UUID NOT NULL REFERENCES tracks(id) ON DELETE CASCADE,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (user_id, track_id)
);

-- Partition by month in production when table exceeds ~50M rows
CREATE TABLE playback_history (
    id              BIGSERIAL PRIMARY KEY,
    user_id         UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    track_id        UUID NOT NULL REFERENCES tracks(id) ON DELETE CASCADE,
    played_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    listened_ms     INTEGER NOT NULL DEFAULT 0,
    completed       BOOLEAN NOT NULL DEFAULT FALSE,
    skipped         BOOLEAN NOT NULL DEFAULT FALSE,
    source_context  TEXT NOT NULL DEFAULT 'home', -- home, playlist, search, radio, offline
    quality_tier    TEXT NOT NULL DEFAULT 'normal',
    device_id       TEXT
);

CREATE INDEX idx_history_user_time ON playback_history (user_id, played_at DESC);
CREATE INDEX idx_history_user_track ON playback_history (user_id, track_id);

CREATE TABLE offline_downloads (
    user_id         UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    track_id        UUID NOT NULL REFERENCES tracks(id) ON DELETE CASCADE,
    device_id       TEXT NOT NULL,
    quality_tier    TEXT NOT NULL DEFAULT 'high',
    size_bytes      BIGINT NOT NULL DEFAULT 0,
    status          TEXT NOT NULL DEFAULT 'completed'
                    CHECK (status IN ('queued', 'downloading', 'completed', 'failed', 'expired')),
    expires_at      TIMESTAMPTZ,                  -- Licensing lease renewal window
    downloaded_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (user_id, track_id, device_id)
);

-- ----------------------------------------------------------------------------
-- USER PREFERENCES (THEME, AUDIO SETTINGS, MODULAR HOME LAYOUT)
-- ----------------------------------------------------------------------------
CREATE TABLE user_preferences (
    user_id             UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    theme_mode          TEXT NOT NULL DEFAULT 'dark'
                        CHECK (theme_mode IN ('light', 'dark', 'amoled')),
    dynamic_accent      BOOLEAN NOT NULL DEFAULT TRUE,
    accent_override     CHAR(7) DEFAULT '#1DB954',
    card_density        TEXT NOT NULL DEFAULT 'comfortable'
                        CHECK (card_density IN ('compact', 'comfortable', 'spacious')),
    -- Audio preferences
    audio_quality       TEXT NOT NULL DEFAULT 'high'
                        CHECK (audio_quality IN ('data_saver', 'normal', 'high', 'lossless')),
    download_quality    TEXT NOT NULL DEFAULT 'high'
                        CHECK (download_quality IN ('data_saver', 'normal', 'high', 'lossless')),
    crossfade_seconds   SMALLINT NOT NULL DEFAULT 4 CHECK (crossfade_seconds BETWEEN 0 AND 12),
    gapless_playback    BOOLEAN NOT NULL DEFAULT TRUE,
    normalize_volume    BOOLEAN NOT NULL DEFAULT TRUE,
    eq_preset           TEXT NOT NULL DEFAULT 'flat',
    eq_bands            JSONB NOT NULL DEFAULT '[0, 0, 0, 0, 0]'::jsonb, -- 60Hz, 230Hz, 910Hz, 3.6kHz, 14kHz (dB)
    sleep_timer_default SMALLINT NOT NULL DEFAULT 0,
    -- Multi-language personalization ([] means all languages equally)
    preferred_languages JSONB NOT NULL DEFAULT '[]'::jsonb,
    -- Modular home feed config: ordered array of {id, title, enabled, pinned}
    home_layout         JSONB NOT NULL DEFAULT '[
        {"id":"quick_picks","title":"Quick Picks","enabled":true,"pinned":true},
        {"id":"languages_hub","title":"Explore by Language","enabled":true,"pinned":false},
        {"id":"recently_played","title":"Recently Played","enabled":true,"pinned":false},
        {"id":"mood_mixes","title":"Mood Mixes","enabled":true,"pinned":false},
        {"id":"focus_mix","title":"Focus Mix","enabled":true,"pinned":false},
        {"id":"workout","title":"Workout","enabled":true,"pinned":false},
        {"id":"artist_radio","title":"Artist Radio","enabled":true,"pinned":false},
        {"id":"new_releases","title":"New Releases","enabled":true,"pinned":false}
    ]'::jsonb,
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ----------------------------------------------------------------------------
-- REAL-TIME PLAYBACK STATE SYNC (Mirror to Redis in hot path)
-- ----------------------------------------------------------------------------
CREATE TABLE playback_sessions (
    user_id         UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    track_id        UUID REFERENCES tracks(id) ON DELETE SET NULL,
    position_ms     INTEGER NOT NULL DEFAULT 0,
    is_playing      BOOLEAN NOT NULL DEFAULT FALSE,
    shuffle         BOOLEAN NOT NULL DEFAULT FALSE,
    repeat_mode     TEXT NOT NULL DEFAULT 'off'
                    CHECK (repeat_mode IN ('off', 'all', 'one')),
    volume          REAL NOT NULL DEFAULT 0.85 CHECK (volume BETWEEN 0 AND 1),
    queue_track_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
    active_device   TEXT DEFAULT 'web-player',
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
