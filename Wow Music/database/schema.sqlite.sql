-- ============================================================================
-- Wow Music — Local Runnable SQLite Schema (mirrors schema.postgres.sql)
-- ============================================================================

PRAGMA foreign_keys = ON;
PRAGMA journal_mode = WAL;

CREATE TABLE IF NOT EXISTS users (
    id              TEXT PRIMARY KEY,
    email           TEXT NOT NULL UNIQUE,
    phone           TEXT,
    username        TEXT NOT NULL UNIQUE,
    display_name    TEXT NOT NULL,
    password_hash   TEXT,
    auth_provider   TEXT NOT NULL DEFAULT 'local',
    avatar_url      TEXT,
    subscription    TEXT NOT NULL DEFAULT 'plus',
    role            TEXT NOT NULL DEFAULT 'listener',
    created_at      TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at      TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS otp_codes (
    id              TEXT PRIMARY KEY,
    identifier      TEXT NOT NULL,
    channel         TEXT NOT NULL,
    code_hash       TEXT NOT NULL,
    attempts        INTEGER NOT NULL DEFAULT 0,
    expires_at      INTEGER NOT NULL,
    consumed_at     TEXT,
    created_at      INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_otp_identifier ON otp_codes (identifier, created_at DESC);

CREATE TABLE IF NOT EXISTS artists (
    id                  TEXT PRIMARY KEY,
    name                TEXT NOT NULL,
    slug                TEXT NOT NULL UNIQUE,
    bio                 TEXT NOT NULL DEFAULT '',
    primary_genre       TEXT NOT NULL,
    accent_color        TEXT NOT NULL DEFAULT '#1DB954',
    monthly_listeners   INTEGER NOT NULL DEFAULT 0,
    verified            INTEGER NOT NULL DEFAULT 1,
    created_at          TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS albums (
    id              TEXT PRIMARY KEY,
    artist_id       TEXT NOT NULL REFERENCES artists(id) ON DELETE CASCADE,
    title           TEXT NOT NULL,
    release_date    TEXT NOT NULL,
    album_type      TEXT NOT NULL DEFAULT 'album',
    genre           TEXT NOT NULL,
    language        TEXT NOT NULL DEFAULT 'English',
    dominant_color  TEXT NOT NULL DEFAULT '#1DB954',
    secondary_color TEXT NOT NULL DEFAULT '#0F172A',
    art_seed        INTEGER NOT NULL DEFAULT 1,
    created_at      TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS tracks (
    id              TEXT PRIMARY KEY,
    album_id        TEXT NOT NULL REFERENCES albums(id) ON DELETE CASCADE,
    artist_id       TEXT NOT NULL REFERENCES artists(id) ON DELETE CASCADE,
    title           TEXT NOT NULL,
    track_number    INTEGER NOT NULL DEFAULT 1,
    duration_ms     INTEGER NOT NULL,
    genre           TEXT NOT NULL,
    mood            TEXT NOT NULL,
    language        TEXT NOT NULL DEFAULT 'English',
    bpm             INTEGER NOT NULL DEFAULT 110,
    musical_key     TEXT NOT NULL DEFAULT 'Am',
    synth_style     TEXT NOT NULL DEFAULT 'synthwave',
    explicit        INTEGER NOT NULL DEFAULT 0,
    play_count      INTEGER NOT NULL DEFAULT 0,
    source_type     TEXT NOT NULL DEFAULT 'tune', -- 'tune' | 'upload'
    file_path       TEXT,
    created_at      TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_tracks_genre_mood ON tracks (genre, mood);
CREATE INDEX IF NOT EXISTS idx_tracks_artist ON tracks (artist_id);
CREATE INDEX IF NOT EXISTS idx_tracks_album ON tracks (album_id);

CREATE TABLE IF NOT EXISTS playlists (
    id                  TEXT PRIMARY KEY,
    owner_id            TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    title               TEXT NOT NULL,
    description         TEXT NOT NULL DEFAULT '',
    accent_color        TEXT NOT NULL DEFAULT '#1DB954',
    is_public           INTEGER NOT NULL DEFAULT 1,
    is_collaborative    INTEGER NOT NULL DEFAULT 0,
    is_smart            INTEGER NOT NULL DEFAULT 0,
    smart_rules         TEXT,
    created_at          TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at          TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS playlist_tracks (
    playlist_id     TEXT NOT NULL REFERENCES playlists(id) ON DELETE CASCADE,
    track_id        TEXT NOT NULL REFERENCES tracks(id) ON DELETE CASCADE,
    added_by        TEXT REFERENCES users(id) ON DELETE SET NULL,
    position        INTEGER NOT NULL,
    added_at        TEXT NOT NULL DEFAULT (datetime('now')),
    PRIMARY KEY (playlist_id, track_id)
);

CREATE TABLE IF NOT EXISTS playlist_collaborators (
    playlist_id     TEXT NOT NULL REFERENCES playlists(id) ON DELETE CASCADE,
    user_id         TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    role            TEXT NOT NULL DEFAULT 'editor',
    invited_at      TEXT NOT NULL DEFAULT (datetime('now')),
    PRIMARY KEY (playlist_id, user_id)
);

CREATE TABLE IF NOT EXISTS user_likes (
    user_id         TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    track_id        TEXT NOT NULL REFERENCES tracks(id) ON DELETE CASCADE,
    created_at      TEXT NOT NULL DEFAULT (datetime('now')),
    PRIMARY KEY (user_id, track_id)
);

CREATE TABLE IF NOT EXISTS playback_history (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id         TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    track_id        TEXT NOT NULL REFERENCES tracks(id) ON DELETE CASCADE,
    played_at       TEXT NOT NULL DEFAULT (datetime('now')),
    listened_ms     INTEGER NOT NULL DEFAULT 0,
    completed       INTEGER NOT NULL DEFAULT 0,
    skipped         INTEGER NOT NULL DEFAULT 0,
    source_context  TEXT NOT NULL DEFAULT 'home',
    quality_tier    TEXT NOT NULL DEFAULT 'high',
    device_id       TEXT NOT NULL DEFAULT 'web-player'
);

CREATE INDEX IF NOT EXISTS idx_history_user_time ON playback_history (user_id, played_at DESC);

CREATE TABLE IF NOT EXISTS offline_downloads (
    user_id         TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    track_id        TEXT NOT NULL REFERENCES tracks(id) ON DELETE CASCADE,
    device_id       TEXT NOT NULL DEFAULT 'web-player',
    quality_tier    TEXT NOT NULL DEFAULT 'high',
    size_bytes      INTEGER NOT NULL DEFAULT 0,
    status          TEXT NOT NULL DEFAULT 'completed',
    downloaded_at   TEXT NOT NULL DEFAULT (datetime('now')),
    PRIMARY KEY (user_id, track_id, device_id)
);

CREATE TABLE IF NOT EXISTS user_preferences (
    user_id             TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    theme_mode          TEXT NOT NULL DEFAULT 'dark',
    dynamic_accent      INTEGER NOT NULL DEFAULT 1,
    accent_override     TEXT NOT NULL DEFAULT '#1DB954',
    card_density        TEXT NOT NULL DEFAULT 'comfortable',
    audio_quality       TEXT NOT NULL DEFAULT 'high',
    download_quality    TEXT NOT NULL DEFAULT 'high',
    crossfade_seconds   INTEGER NOT NULL DEFAULT 4,
    gapless_playback    INTEGER NOT NULL DEFAULT 1,
    normalize_volume    INTEGER NOT NULL DEFAULT 1,
    eq_preset           TEXT NOT NULL DEFAULT 'flat',
    eq_bands            TEXT NOT NULL DEFAULT '[0,0,0,0,0]',
    sleep_timer_default INTEGER NOT NULL DEFAULT 0,
    preferred_languages TEXT NOT NULL DEFAULT '[]',
    home_layout         TEXT NOT NULL,
    updated_at          TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS playback_sessions (
    user_id         TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    track_id        TEXT REFERENCES tracks(id) ON DELETE SET NULL,
    position_ms     INTEGER NOT NULL DEFAULT 0,
    is_playing      INTEGER NOT NULL DEFAULT 0,
    shuffle         INTEGER NOT NULL DEFAULT 0,
    repeat_mode     TEXT NOT NULL DEFAULT 'off',
    volume          REAL NOT NULL DEFAULT 0.85,
    queue_track_ids TEXT NOT NULL DEFAULT '[]',
    active_device   TEXT NOT NULL DEFAULT 'web-player',
    updated_at      TEXT NOT NULL DEFAULT (datetime('now'))
);
