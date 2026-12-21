import { DatabaseSync } from 'node:sqlite';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  DATA_DIR,
  DEFAULT_HOME_LAYOUT,
  EQ_PRESETS,
  QUALITY_TIERS,
  UPLOADS_DIR,
  YOUTUBE_CONFIG_PATH,
  normalizeQualityTier,
} from './config.mjs';
import {
  extractBearerToken,
  hashPassword,
  sanitizeUser,
  signJwt,
  verifyJwt,
  verifyPassword,
} from './auth.mjs';
import {
  OTP_COOLDOWN_SECONDS,
  OTP_MAX_ATTEMPTS,
  OTP_TTL_SECONDS,
  deliverOtp,
  generateOtpCode,
  getOtpProviderStatus,
  hashOtpCode,
  normalizeIdentifier,
  saveLocalOtpConfig,
  verifyOtpHash,
} from './otp.mjs';
import { safeJsonParse } from './db.mjs';
import { estimateTrackSizeBytes, getOrGenerateTrackWav } from './audioSynth.mjs';
import {
  buildLanguageSummary,
  buildPersonalizedFeed,
  fetchAllTracksRaw,
  formatTrackRow,
  getUserSignalSets,
  resolveSmartPlaylistTracks,
} from './recommendations.mjs';
import { filterSingers } from './singers.mjs';

function sendJson(res, status, data) {
  const payload = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(payload),
    'Cache-Control': 'no-store',
  });
  res.end(payload);
}

async function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > 1_048_576) {
        reject(new Error('Payload too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (chunks.length === 0) return resolve({});
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        reject(new Error('Invalid JSON body'));
      }
    });
    req.on('error', reject);
  });
}

const onlineCache = new Map();
const fullSongCache = new Map();
const trendingCache = new Map();
const ytSearchCache = new Map();
const ONLINE_CACHE_TTL_MS = 5 * 60 * 1000;

function getYouTubeApiKeyInfo() {
  if (process.env.YOUTUBE_API_KEY && process.env.YOUTUBE_API_KEY.trim()) {
    return { key: process.env.YOUTUBE_API_KEY.trim(), source: 'env' };
  }
  try {
    if (fs.existsSync(YOUTUBE_CONFIG_PATH)) {
      const parsed = JSON.parse(fs.readFileSync(YOUTUBE_CONFIG_PATH, 'utf8'));
      if (parsed?.apiKey && String(parsed.apiKey).trim()) {
        return { key: String(parsed.apiKey).trim(), source: 'local' };
      }
    }
  } catch {
    // Ignore malformed config file
  }
  return { key: '', source: 'none' };
}
let cachedAudiusHost = null;
let cachedAudiusHostAt = 0;

async function getAudiusHost() {
  if (cachedAudiusHost && Date.now() - cachedAudiusHostAt < 15 * 60 * 1000) {
    return cachedAudiusHost;
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 6000);
  try {
    const res = await fetch('https://api.audius.co', { signal: controller.signal });
    if (!res.ok) throw new Error(`Audius discovery HTTP ${res.status}`);
    const json = await res.json();
    const host = Array.isArray(json.data) && json.data[0] ? json.data[0] : 'https://discoveryprovider.audius.co';
    cachedAudiusHost = host;
    cachedAudiusHostAt = Date.now();
    return host;
  } finally {
    clearTimeout(timer);
  }
}

const LANG_COUNTRY_MAP = {
  hindi: 'IN',
  punjabi: 'IN',
  tamil: 'IN',
  telugu: 'IN',
  bengali: 'IN',
  marathi: 'IN',
  malayalam: 'IN',
  nepali: 'IN',
  korean: 'KR',
  japanese: 'JP',
  spanish: 'MX',
  french: 'FR',
  portuguese: 'BR',
  arabic: 'AE',
  english: 'US',
};

const AUDIO_EXT_MIME = {
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.m4a': 'audio/mp4',
  '.mp4': 'audio/mp4',
  '.aac': 'audio/aac',
  '.ogg': 'audio/ogg',
  '.flac': 'audio/flac',
  '.webm': 'audio/webm',
};

async function readBinaryBody(req, maxBytes = 25 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > maxBytes) {
        reject(new Error('File too large (max 25 MB)'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

function getOptionalUser(db, req, urlObj) {
  const token = extractBearerToken(req, urlObj);
  if (!token) return null;
  const decoded = verifyJwt(token);
  if (!decoded?.sub) return null;
  return db.prepare('SELECT * FROM users WHERE id = ?').get(decoded.sub) || null;
}

function requireAdmin(db, req, res, urlObj) {
  const user = getOptionalUser(db, req, urlObj);
  if (!user) {
    sendJson(res, 401, { error: 'Admin sign-in required.' });
    return null;
  }
  if (user.role !== 'admin') {
    sendJson(res, 403, { error: 'Admin privileges required.' });
    return null;
  }
  return user;
}

function formatPreferences(row) {
  if (!row) {
    return {
      themeMode: 'dark',
      dynamicAccent: true,
      accentOverride: '#1DB954',
      cardDensity: 'comfortable',
      audioQuality: 'high',
      downloadQuality: 'high',
      crossfadeSeconds: 4,
      gaplessPlayback: true,
      normalizeVolume: true,
      eqPreset: 'flat',
      eqBands: [0, 0, 0, 0, 0],
      sleepTimerDefault: 0,
      preferredLanguages: [],
      homeLayout: DEFAULT_HOME_LAYOUT,
    };
  }
  return {
    themeMode: row.theme_mode,
    dynamicAccent: Boolean(row.dynamic_accent),
    accentOverride: row.accent_override,
    cardDensity: row.card_density,
    audioQuality: row.audio_quality,
    downloadQuality: row.download_quality,
    crossfadeSeconds: row.crossfade_seconds,
    gaplessPlayback: Boolean(row.gapless_playback),
    normalizeVolume: Boolean(row.normalize_volume),
    eqPreset: row.eq_preset,
    eqBands: safeJsonParse(row.eq_bands, [0, 0, 0, 0, 0]),
    sleepTimerDefault: row.sleep_timer_default,
    preferredLanguages: safeJsonParse(row.preferred_languages, []),
    homeLayout: safeJsonParse(row.home_layout, DEFAULT_HOME_LAYOUT),
  };
}

function ensureUserPreferences(db, userId) {
  let row = db.prepare('SELECT * FROM user_preferences WHERE user_id = ?').get(userId);
  if (!row) {
    db.prepare(`
      INSERT INTO user_preferences (user_id, home_layout) VALUES (?, ?)
    `).run(userId, JSON.stringify(DEFAULT_HOME_LAYOUT));
    row = db.prepare('SELECT * FROM user_preferences WHERE user_id = ?').get(userId);
  }
  return row;
}

function formatPlaylist(db, row, userId) {
  let tracks;
  if (row.is_smart) {
    tracks = resolveSmartPlaylistTracks(db, row.smart_rules, userId);
  } else {
    const { likedSet, downloadedSet } = getUserSignalSets(db, userId);
    const trackRows = db.prepare(`
      SELECT t.*, al.title AS album_title, al.dominant_color, al.secondary_color,
             al.art_seed, al.release_date, ar.name AS artist_name, pt.position, pt.added_by
      FROM playlist_tracks pt
      JOIN tracks t ON t.id = pt.track_id
      JOIN albums al ON al.id = t.album_id
      JOIN artists ar ON ar.id = t.artist_id
      WHERE pt.playlist_id = ?
      ORDER BY pt.position ASC
    `).all(row.id);
    tracks = trackRows.map((tr) => ({
      ...formatTrackRow(tr, likedSet, downloadedSet),
      position: tr.position,
      addedBy: tr.added_by,
    }));
  }

  const collaborators = db.prepare(`
    SELECT u.id, u.display_name AS displayName, u.username, pc.role
    FROM playlist_collaborators pc
    JOIN users u ON u.id = pc.user_id
    WHERE pc.playlist_id = ?
  `).all(row.id);

  return {
    id: row.id,
    ownerId: row.owner_id,
    title: row.title,
    description: row.description,
    accentColor: row.accent_color,
    isPublic: Boolean(row.is_public),
    isCollaborative: Boolean(row.is_collaborative),
    isSmart: Boolean(row.is_smart),
    smartRules: row.smart_rules ? safeJsonParse(row.smart_rules, null) : null,
    trackCount: tracks.length,
    totalDurationMs: tracks.reduce((acc, t) => acc + t.durationMs, 0),
    collaborators,
    tracks,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function canEditPlaylist(db, playlist, userId) {
  if (!userId || !playlist) return false;
  if (playlist.owner_id === userId) return true;
  if (playlist.is_collaborative) {
    const collab = db.prepare(
      'SELECT 1 FROM playlist_collaborators WHERE playlist_id = ? AND user_id = ?',
    ).get(playlist.id, userId);
    return Boolean(collab);
  }
  return false;
}

export async function handleApiRequest(req, res, urlObj, { db, syncHub }) {
  const { pathname, searchParams } = urlObj;
  const method = req.method || 'GET';

  try {
    // Health & metadata
    if (method === 'GET' && pathname === '/api/health') {
      return sendJson(res, 200, {
        status: 'ok',
        service: 'wow-music-api',
        timestamp: new Date().toISOString(),
        eqPresets: EQ_PRESETS,
        qualityTiers: QUALITY_TIERS,
      });
    }

    // ---------------- AUTH ----------------
    if (method === 'GET' && pathname === '/api/auth/otp/status') {
      return sendJson(res, 200, getOtpProviderStatus());
    }

    if (method === 'POST' && pathname === '/api/auth/otp/config') {
      const body = await readJsonBody(req);
      const status = saveLocalOtpConfig({
        resendApiKey: body.resendApiKey,
        resendFrom: body.resendFrom,
        twilioSid: body.twilioSid,
        twilioAuthToken: body.twilioAuthToken,
        twilioFromNumber: body.twilioFromNumber,
      });
      return sendJson(res, 200, status);
    }

    if (method === 'POST' && pathname === '/api/auth/otp/request') {
      const body = await readJsonBody(req);
      const parsed = normalizeIdentifier(body.identifier, body.channel);
      if (!parsed) {
        return sendJson(res, 400, {
          error: 'Enter a valid email address or phone number (e.g., +919876543210 or +97798XXXXXXXX).',
        });
      }
      const { identifier, channel } = parsed;
      const now = Date.now();

      // Enforce resend cooldown per email/phone to prevent OTP spam
      const latest = db.prepare(`
        SELECT created_at FROM otp_codes WHERE identifier = ? ORDER BY created_at DESC LIMIT 1
      `).get(identifier);
      if (latest && now - latest.created_at < OTP_COOLDOWN_SECONDS * 1000) {
        const waitSec = Math.ceil((OTP_COOLDOWN_SECONDS * 1000 - (now - latest.created_at)) / 1000);
        return sendJson(res, 429, {
          error: `Please wait ${waitSec}s before requesting another OTP.`,
          retryAfterSeconds: waitSec,
        });
      }

      const code = generateOtpCode();
      const id = `otp-${crypto.randomUUID().slice(0, 12)}`;
      const expiresAt = now + OTP_TTL_SECONDS * 1000;
      db.prepare(`
        INSERT INTO otp_codes (id, identifier, channel, code_hash, attempts, expires_at, created_at)
        VALUES (?, ?, ?, ?, 0, ?, ?)
      `).run(id, identifier, channel, hashOtpCode(identifier, code), expiresAt, now);

      const delivery = await deliverOtp({ identifier, channel, code });
      return sendJson(res, 200, {
        sent: true,
        identifier,
        channel,
        expiresInSeconds: OTP_TTL_SECONDS,
        cooldownSeconds: OTP_COOLDOWN_SECONDS,
        deliveryMode: delivery.deliveryMode,
        provider: delivery.provider,
        // Only echoed in local dev mode when no real SMS/Email provider key is configured
        ...(delivery.deliveryMode === 'dev' ? { devOtp: code } : {}),
      });
    }

    if (method === 'POST' && pathname === '/api/auth/otp/verify') {
      const body = await readJsonBody(req);
      const parsed = normalizeIdentifier(body.identifier, body.channel);
      const code = String(body.code || '').trim();
      if (!parsed || !/^\d{6}$/.test(code)) {
        return sendJson(res, 400, { error: 'Enter a valid email/phone and 6-digit OTP code.' });
      }
      const { identifier, channel } = parsed;
      const otpRow = db.prepare(`
        SELECT * FROM otp_codes
        WHERE identifier = ? AND consumed_at IS NULL
        ORDER BY created_at DESC LIMIT 1
      `).get(identifier);

      if (!otpRow) {
        return sendJson(res, 400, { error: 'No active OTP found. Please request a new OTP.' });
      }
      if (Date.now() > otpRow.expires_at) {
        return sendJson(res, 400, { error: 'OTP expired. Please request a new one.' });
      }
      if (otpRow.attempts >= OTP_MAX_ATTEMPTS) {
        return sendJson(res, 429, { error: 'Too many wrong attempts. Request a fresh OTP.' });
      }

      if (!verifyOtpHash(identifier, code, otpRow.code_hash)) {
        db.prepare('UPDATE otp_codes SET attempts = attempts + 1 WHERE id = ?').run(otpRow.id);
        const left = Math.max(0, OTP_MAX_ATTEMPTS - (otpRow.attempts + 1));
        return sendJson(res, 401, { error: `Invalid OTP code. ${left} attempt(s) left.` });
      }

      // Mark OTP consumed (single-use)
      db.prepare("UPDATE otp_codes SET consumed_at = datetime('now') WHERE id = ?").run(otpRow.id);

      // Find existing user by email or phone, or auto-create a new account
      let user = channel === 'email'
        ? db.prepare('SELECT * FROM users WHERE email = ?').get(identifier)
        : db.prepare('SELECT * FROM users WHERE phone = ?').get(identifier);
      let isNewUser = false;

      if (!user) {
        isNewUser = true;
        const userId = `usr-${crypto.randomUUID().slice(0, 8)}`;
        const digits = identifier.replace(/\D/g, '').slice(-4) || 'user';
        const emailVal = channel === 'email' ? identifier : `phone_${identifier.replace(/\D/g, '')}@wowmusic.local`;
        const phoneVal = channel === 'phone' ? identifier : null;
        const defaultName = String(body.displayName || '').trim()
          || (channel === 'email' ? identifier.split('@')[0] : `Listener ${digits}`);
        const username = `u_${crypto.randomBytes(3).toString('hex')}_${digits}`;
        db.prepare(`
          INSERT INTO users (id, email, phone, username, display_name, auth_provider, subscription)
          VALUES (?, ?, ?, ?, ?, ?, 'plus')
        `).run(userId, emailVal, phoneVal, username, defaultName, channel === 'phone' ? 'phone_otp' : 'email_otp');
        ensureUserPreferences(db, userId);
        user = db.prepare('SELECT * FROM users WHERE id = ?').get(userId);
      }

      const token = signJwt({ sub: user.id, email: user.email, phone: user.phone || undefined });
      const prefs = ensureUserPreferences(db, user.id);
      return sendJson(res, 200, {
        token,
        isNewUser,
        user: sanitizeUser(user),
        preferences: formatPreferences(prefs),
      });
    }

    if (method === 'POST' && pathname === '/api/auth/register') {
      const body = await readJsonBody(req);
      const email = String(body.email || '').trim().toLowerCase();
      const password = String(body.password || '');
      const displayName = String(body.displayName || '').trim() || email.split('@')[0];
      if (!email || !email.includes('@') || password.length < 6) {
        return sendJson(res, 400, { error: 'Valid email and password (min 6 chars) are required.' });
      }
      const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(email);
      if (existing) {
        return sendJson(res, 409, { error: 'An account with this email already exists.' });
      }
      const id = `usr-${crypto.randomUUID().slice(0, 8)}`;
      const baseUser = email.split('@')[0].replace(/[^a-z0-9]/gi, '').toLowerCase() || 'listener';
      const username = `${baseUser}_${crypto.randomBytes(2).toString('hex')}`;
      db.prepare(`
        INSERT INTO users (id, email, username, display_name, password_hash, subscription)
        VALUES (?, ?, ?, ?, ?, 'plus')
      `).run(id, email, username, displayName, hashPassword(password));
      ensureUserPreferences(db, id);
      const user = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
      const token = signJwt({ sub: id, email });
      return sendJson(res, 201, {
        token,
        user: sanitizeUser(user),
        preferences: formatPreferences(ensureUserPreferences(db, id)),
      });
    }

    if (method === 'POST' && pathname === '/api/auth/login') {
      const body = await readJsonBody(req);
      const email = String(body.email || '').trim().toLowerCase();
      const password = String(body.password || '');
      const user = db.prepare('SELECT * FROM users WHERE email = ?').get(email);
      if (!user || !verifyPassword(password, user.password_hash)) {
        return sendJson(res, 401, { error: 'Invalid email or password.' });
      }
      const token = signJwt({ sub: user.id, email: user.email });
      const prefs = ensureUserPreferences(db, user.id);
      return sendJson(res, 200, {
        token,
        user: sanitizeUser(user),
        preferences: formatPreferences(prefs),
      });
    }

    if (method === 'GET' && pathname === '/api/auth/me') {
      const user = getOptionalUser(db, req, urlObj);
      if (!user) return sendJson(res, 401, { error: 'Authentication required.' });
      const prefs = ensureUserPreferences(db, user.id);
      return sendJson(res, 200, {
        user: sanitizeUser(user),
        preferences: formatPreferences(prefs),
        activeDevices: syncHub.getActiveDeviceCount(user.id),
      });
    }

    // ---------------- PREFERENCES ----------------
    if (method === 'GET' && pathname === '/api/preferences') {
      const user = getOptionalUser(db, req, urlObj);
      if (!user) return sendJson(res, 401, { error: 'Authentication required.' });
      const prefs = ensureUserPreferences(db, user.id);
      return sendJson(res, 200, {
        preferences: formatPreferences(prefs),
        eqPresets: EQ_PRESETS,
        qualityTiers: QUALITY_TIERS,
      });
    }

    if (method === 'PATCH' && pathname === '/api/preferences') {
      const user = getOptionalUser(db, req, urlObj);
      if (!user) return sendJson(res, 401, { error: 'Authentication required.' });
      const body = await readJsonBody(req);
      const current = ensureUserPreferences(db, user.id);

      const themeMode = ['light', 'dark', 'amoled'].includes(body.themeMode) ? body.themeMode : current.theme_mode;
      const dynamicAccent = typeof body.dynamicAccent === 'boolean' ? (body.dynamicAccent ? 1 : 0) : current.dynamic_accent;
      const accentOverride = typeof body.accentOverride === 'string' && /^#[0-9a-fA-F]{6}$/.test(body.accentOverride)
        ? body.accentOverride : current.accent_override;
      const cardDensity = ['compact', 'comfortable', 'spacious'].includes(body.cardDensity)
        ? body.cardDensity : current.card_density;
      const audioQuality = QUALITY_TIERS[body.audioQuality] ? body.audioQuality : current.audio_quality;
      const downloadQuality = QUALITY_TIERS[body.downloadQuality] ? body.downloadQuality : current.download_quality;
      const crossfadeSeconds = Number.isFinite(Number(body.crossfadeSeconds))
        ? Math.max(0, Math.min(12, Math.round(Number(body.crossfadeSeconds))))
        : current.crossfade_seconds;
      const gaplessPlayback = typeof body.gaplessPlayback === 'boolean'
        ? (body.gaplessPlayback ? 1 : 0) : current.gapless_playback;
      const normalizeVolume = typeof body.normalizeVolume === 'boolean'
        ? (body.normalizeVolume ? 1 : 0) : current.normalize_volume;
      const eqPreset = typeof body.eqPreset === 'string' ? body.eqPreset : current.eq_preset;
      const eqBands = Array.isArray(body.eqBands) && body.eqBands.length === 5
        ? body.eqBands.map((v) => Math.max(-12, Math.min(12, Number(v) || 0)))
        : safeJsonParse(current.eq_bands, [0, 0, 0, 0, 0]);
      const sleepTimerDefault = Number.isFinite(Number(body.sleepTimerDefault))
        ? Math.max(0, Math.min(120, Math.round(Number(body.sleepTimerDefault))))
        : current.sleep_timer_default;
      const preferredLanguages = Array.isArray(body.preferredLanguages)
        ? [...new Set(body.preferredLanguages.map((l) => String(l).trim()).filter(Boolean))]
        : safeJsonParse(current.preferred_languages, []);
      const homeLayout = Array.isArray(body.homeLayout)
        ? body.homeLayout.map((s) => ({
            id: String(s.id),
            title: String(s.title || s.id),
            enabled: Boolean(s.enabled),
            pinned: Boolean(s.pinned),
          }))
        : safeJsonParse(current.home_layout, DEFAULT_HOME_LAYOUT);

      db.prepare(`
        UPDATE user_preferences SET
          theme_mode = ?, dynamic_accent = ?, accent_override = ?, card_density = ?,
          audio_quality = ?, download_quality = ?, crossfade_seconds = ?,
          gapless_playback = ?, normalize_volume = ?, eq_preset = ?, eq_bands = ?,
          sleep_timer_default = ?, preferred_languages = ?, home_layout = ?, updated_at = datetime('now')
        WHERE user_id = ?
      `).run(
        themeMode, dynamicAccent, accentOverride, cardDensity,
        audioQuality, downloadQuality, crossfadeSeconds,
        gaplessPlayback, normalizeVolume, eqPreset, JSON.stringify(eqBands),
        sleepTimerDefault, JSON.stringify(preferredLanguages), JSON.stringify(homeLayout), user.id,
      );

      const updated = formatPreferences(db.prepare('SELECT * FROM user_preferences WHERE user_id = ?').get(user.id));
      syncHub.broadcast(user.id, 'preferences_updated', updated, body.deviceId || null);
      return sendJson(res, 200, { preferences: updated });
    }

    // ---------------- PERSONALIZED HOME FEED ----------------
    if (method === 'GET' && pathname === '/api/feed/home') {
      const user = getOptionalUser(db, req, urlObj);
      const feed = buildPersonalizedFeed(db, user?.id || null);
      return sendJson(res, 200, feed);
    }

    // ---------------- CATALOG & SEARCH ----------------
    if (method === 'GET' && pathname === '/api/singers') {
      const result = filterSingers({
        language: String(searchParams.get('language') || ''),
        country: String(searchParams.get('country') || ''),
        q: String(searchParams.get('q') || ''),
      });
      return sendJson(res, 200, result);
    }

    if (method === 'GET' && pathname === '/api/languages') {
      const tracks = fetchAllTracksRaw(db).map((r) => formatTrackRow(r));
      return sendJson(res, 200, {
        languages: buildLanguageSummary(tracks),
        totalTracks: tracks.length,
      });
    }

    if (method === 'GET' && pathname === '/api/tracks') {
      const user = getOptionalUser(db, req, urlObj);
      const { likedSet, downloadedSet } = getUserSignalSets(db, user?.id || null);
      const langFilter = String(searchParams.get('language') || '').trim().toLowerCase();
      const rows = fetchAllTracksRaw(db);
      const tracks = rows
        .map((r) => formatTrackRow(r, likedSet, downloadedSet))
        .filter((t) => !langFilter || t.language.toLowerCase() === langFilter);
      return sendJson(res, 200, { tracks });
    }

    // ---------------- ADMIN DASHBOARD & DB EXPORTS ----------------
    if (method === 'GET' && pathname === '/api/admin/overview') {
      const admin = requireAdmin(db, req, res, urlObj);
      if (!admin) return;
      const tracks = db.prepare('SELECT COUNT(*) AS c FROM tracks').get().c;
      const uploads = db.prepare("SELECT COUNT(*) AS c FROM tracks WHERE source_type = 'upload'").get().c;
      const artists = db.prepare('SELECT COUNT(*) AS c FROM artists').get().c;
      const albums = db.prepare('SELECT COUNT(*) AS c FROM albums').get().c;
      const users = db.prepare('SELECT COUNT(*) AS c FROM users').get().c;
      const playlists = db.prepare('SELECT COUNT(*) AS c FROM playlists').get().c;
      const likes = db.prepare('SELECT COUNT(*) AS c FROM user_likes').get().c;
      const plays = db.prepare('SELECT COUNT(*) AS c FROM playback_history').get().c;
      const downloads = db.prepare('SELECT COUNT(*) AS c FROM offline_downloads').get().c;
      const languages = db.prepare('SELECT COUNT(DISTINCT language) AS c FROM tracks').get().c;
      const totalPlays = db.prepare('SELECT COALESCE(SUM(play_count), 0) AS s FROM tracks').get().s;

      const byLanguage = db.prepare(`
        SELECT language, COUNT(*) AS trackCount, COALESCE(SUM(play_count), 0) AS plays
        FROM tracks GROUP BY language ORDER BY trackCount DESC, language ASC
      `).all();

      const recentOtps = db.prepare(`
        SELECT id, identifier, channel, attempts, consumed_at, created_at, expires_at
        FROM otp_codes ORDER BY created_at DESC LIMIT 15
      `).all().map((r) => ({
        id: r.id,
        identifier: r.identifier,
        channel: r.channel,
        attempts: r.attempts,
        verified: Boolean(r.consumed_at),
        expired: Date.now() > r.expires_at,
        createdAt: new Date(r.created_at).toISOString(),
      }));

      const { key: ytKey, source: ytSource } = getYouTubeApiKeyInfo();
      return sendJson(res, 200, {
        stats: {
          tracks,
          uploads,
          tunes: tracks - uploads,
          artists,
          albums,
          users,
          playlists,
          likes,
          plays,
          totalPlays,
          downloads,
          languages,
        },
        integrations: {
          ...getOtpProviderStatus(),
          youtubeConfigured: Boolean(ytKey),
          youtubeSource: ytSource,
        },
        byLanguage,
        recentOtps,
      });
    }

    if (method === 'GET' && pathname === '/api/admin/users') {
      const admin = requireAdmin(db, req, res, urlObj);
      if (!admin) return;
      const rows = db.prepare('SELECT * FROM users ORDER BY created_at DESC').all();
      return sendJson(res, 200, { users: rows.map(sanitizeUser) });
    }

    const adminUserMatch = pathname.match(/^\/api\/admin\/users\/([^/]+)$/);
    if (adminUserMatch) {
      const admin = requireAdmin(db, req, res, urlObj);
      if (!admin) return;
      const targetId = decodeURIComponent(adminUserMatch[1]);
      const targetUser = db.prepare('SELECT * FROM users WHERE id = ?').get(targetId);
      if (!targetUser) return sendJson(res, 404, { error: 'User not found.' });

      if (method === 'PATCH') {
        const body = await readJsonBody(req);
        const role = ['listener', 'artist', 'admin'].includes(body.role) ? body.role : targetUser.role;
        const subscription = ['free', 'plus', 'lossless'].includes(body.subscription)
          ? body.subscription : targetUser.subscription;
        db.prepare("UPDATE users SET role = ?, subscription = ?, updated_at = datetime('now') WHERE id = ?")
          .run(role, subscription, targetId);
        return sendJson(res, 200, { user: sanitizeUser(db.prepare('SELECT * FROM users WHERE id = ?').get(targetId)) });
      }
      if (method === 'DELETE') {
        if (targetId === admin.id) {
          return sendJson(res, 400, { error: 'Cannot delete the currently signed-in admin account.' });
        }
        db.prepare('DELETE FROM users WHERE id = ?').run(targetId);
        return sendJson(res, 200, { deleted: true, id: targetId });
      }
    }

    const adminTrackDelMatch = pathname.match(/^\/api\/admin\/tracks\/([^/]+)$/);
    if (method === 'DELETE' && adminTrackDelMatch) {
      const admin = requireAdmin(db, req, res, urlObj);
      if (!admin) return;
      const trackId = decodeURIComponent(adminTrackDelMatch[1]);
      const track = db.prepare('SELECT * FROM tracks WHERE id = ?').get(trackId);
      if (!track) return sendJson(res, 404, { error: 'Track not found.' });
      if (track.file_path) {
        const abs = path.join(UPLOADS_DIR, path.basename(track.file_path));
        if (fs.existsSync(abs)) {
          try { fs.unlinkSync(abs); } catch { /* ignore */ }
        }
      }
      db.prepare('DELETE FROM tracks WHERE id = ?').run(trackId);
      return sendJson(res, 200, { deleted: true, id: trackId });
    }

    if (method === 'GET' && pathname === '/api/admin/export/json') {
      const admin = requireAdmin(db, req, res, urlObj);
      if (!admin) return;
      const snapshot = {
        exportedAt: new Date().toISOString(),
        users: db.prepare('SELECT * FROM users').all().map(sanitizeUser),
        artists: db.prepare('SELECT * FROM artists').all(),
        albums: db.prepare('SELECT * FROM albums').all(),
        tracks: db.prepare('SELECT * FROM tracks').all(),
        playlists: db.prepare('SELECT * FROM playlists').all(),
        playlist_tracks: db.prepare('SELECT * FROM playlist_tracks').all(),
        user_likes: db.prepare('SELECT * FROM user_likes').all(),
        playback_history: db.prepare('SELECT * FROM playback_history').all(),
        offline_downloads: db.prepare('SELECT * FROM offline_downloads').all(),
      };
      const payload = JSON.stringify(snapshot, null, 2);
      res.writeHead(200, {
        'Content-Type': 'application/json; charset=utf-8',
        'Content-Disposition': 'attachment; filename="wow-music-export.json"',
        'Content-Length': Buffer.byteLength(payload),
      });
      res.end(payload);
      return;
    }

    if (method === 'GET' && pathname === '/api/admin/export/tracks.csv') {
      const admin = requireAdmin(db, req, res, urlObj);
      if (!admin) return;
      const rows = fetchAllTracksRaw(db);
      const csvEsc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
      const header = 'id,title,artist,album,language,genre,mood,bpm,duration_ms,play_count,source_type';
      const lines = rows.map((r) => [
        r.id, r.title, r.artist_name, r.album_title, r.language,
        r.genre, r.mood, r.bpm, r.duration_ms, r.play_count, r.source_type || 'tune',
      ].map(csvEsc).join(','));
      const csv = [header, ...lines].join('\n');
      res.writeHead(200, {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': 'attachment; filename="wow-music-tracks.csv"',
        'Content-Length': Buffer.byteLength(csv),
      });
      res.end(csv);
      return;
    }

    if (method === 'GET' && pathname === '/api/admin/export/sqlite') {
      const admin = requireAdmin(db, req, res, urlObj);
      if (!admin) return;
      fs.mkdirSync(DATA_DIR, { recursive: true });
      const tmpExport = path.join(DATA_DIR, `wow-music-export-${Date.now()}.sqlite`);
      try {
        db.exec(`VACUUM INTO '${tmpExport.replace(/'/g, "''")}'`);
        const expDb = new DatabaseSync(tmpExport);
        expDb.exec('PRAGMA journal_mode = DELETE;');
        expDb.close();
        const buf = fs.readFileSync(tmpExport);
        res.writeHead(200, {
          'Content-Type': 'application/octet-stream',
          'Content-Disposition': 'attachment; filename="wow-music-viewer.sqlite"',
          'Content-Length': buf.length,
        });
        res.end(buf);
      } finally {
        if (fs.existsSync(tmpExport)) {
          try { fs.unlinkSync(tmpExport); } catch { /* ignore */ }
        }
      }
      return;
    }

    // ---------------- OFFICIAL YOUTUBE DATA API v3 (IN-APP FULL SONGS) ----------------
    if (method === 'GET' && pathname === '/api/youtube/status') {
      const { key, source } = getYouTubeApiKeyInfo();
      return sendJson(res, 200, { configured: Boolean(key), source });
    }

    if (method === 'POST' && pathname === '/api/youtube/config') {
      const body = await readJsonBody(req);
      const rawKey = String(body.apiKey || '').trim();
      fs.mkdirSync(path.dirname(YOUTUBE_CONFIG_PATH), { recursive: true });
      if (!rawKey) {
        if (fs.existsSync(YOUTUBE_CONFIG_PATH)) fs.unlinkSync(YOUTUBE_CONFIG_PATH);
        ytSearchCache.clear();
        return sendJson(res, 200, { configured: false, source: 'none' });
      }
      if (rawKey.length < 15) {
        return sendJson(res, 400, { error: 'Please paste a valid Google YouTube Data API v3 key.' });
      }
      fs.writeFileSync(YOUTUBE_CONFIG_PATH, JSON.stringify({ apiKey: rawKey }, null, 2), 'utf8');
      ytSearchCache.clear();
      return sendJson(res, 200, { configured: true, source: 'local' });
    }

    if (method === 'GET' && pathname === '/api/youtube/search') {
      const q = String(searchParams.get('q') || '').trim();
      const maxResults = Math.max(1, Math.min(20, Number(searchParams.get('limit')) || 10));
      if (!q) return sendJson(res, 400, { error: 'Search query q is required.', tracks: [] });

      const { key } = getYouTubeApiKeyInfo();
      if (!key) {
        return sendJson(res, 200, {
          configured: false,
          tracks: [],
          error: 'YouTube API key not configured yet. Add your free key in Settings or paste any YouTube link directly!',
        });
      }

      const cacheKey = `${maxResults}|${q.toLowerCase()}`;
      const cached = ytSearchCache.get(cacheKey);
      if (cached && Date.now() - cached.ts < ONLINE_CACHE_TTL_MS) {
        return sendJson(res, 200, cached.data);
      }

      const apiUrl = `https://www.googleapis.com/youtube/v3/search?part=snippet&type=video&videoCategoryId=10&videoEmbeddable=true&maxResults=${maxResults}&q=${encodeURIComponent(q)}&key=${encodeURIComponent(key)}`;
      try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 8000);
        const upstream = await fetch(apiUrl, { signal: controller.signal });
        clearTimeout(timer);
        const json = await upstream.json().catch(() => ({}));
        if (!upstream.ok) {
          const msg = json?.error?.message || `YouTube API returned HTTP ${upstream.status}`;
          return sendJson(res, upstream.status === 400 || upstream.status === 403 ? 400 : 502, {
            configured: true,
            tracks: [],
            error: msg,
          });
        }
        const tracks = (json.items || [])
          .filter((item) => item?.id?.videoId && /^[a-zA-Z0-9_-]{11}$/.test(item.id.videoId))
          .map((item) => ({
            id: `yt-${item.id.videoId}`,
            videoId: item.id.videoId,
            title: item.snippet?.title || 'YouTube Track',
            artistName: item.snippet?.channelTitle || 'Official Channel',
            thumbnail: item.snippet?.thumbnails?.high?.url || item.snippet?.thumbnails?.medium?.url || '',
            publishedAt: (item.snippet?.publishedAt || '').slice(0, 10),
            sourceType: 'youtube',
            isFullLength: true,
          }));
        const data = { configured: true, query: q, tracks, total: tracks.length };
        ytSearchCache.set(cacheKey, { ts: Date.now(), data });
        return sendJson(res, 200, data);
      } catch {
        return sendJson(res, 200, {
          configured: true,
          tracks: [],
          offline: true,
          error: 'Could not reach YouTube Data API (check internet connection).',
        });
      }
    }

    // ---------------- LIVE TRENDING FULL-LENGTH SONGS (Audius Official API) ----------------
    if (method === 'GET' && pathname === '/api/full/trending') {
      const time = ['week', 'month', 'allTime'].includes(searchParams.get('time')) ? searchParams.get('time') : 'week';
      const limit = Math.max(1, Math.min(24, Number(searchParams.get('limit')) || 12));
      const cacheKey = `trending|${time}|${limit}`;

      const cached = trendingCache.get(cacheKey);
      if (cached && Date.now() - cached.ts < ONLINE_CACHE_TTL_MS) {
        return sendJson(res, 200, cached.data);
      }

      try {
        const host = await getAudiusHost();
        const apiUrl = `${host}/v1/tracks/trending?app_name=WowMusic&time=${encodeURIComponent(time)}&limit=${limit}`;
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 9000);
        const upstream = await fetch(apiUrl, { signal: controller.signal });
        clearTimeout(timer);
        if (!upstream.ok) {
          return sendJson(res, 502, { tracks: [], offline: true, error: `Trending API returned HTTP ${upstream.status}` });
        }
        const json = await upstream.json();
        const tracks = (json.data || [])
          .filter((item) => item && item.id && item.is_streamable !== false && (item.duration || 0) >= 45)
          .map((item) => ({
            id: `audius-${item.id}`,
            externalId: item.id,
            title: item.title || 'Untitled Track',
            artistName: item.user?.name || 'Independent Artist',
            albumTitle: item.genre || 'Trending Full Track',
            genre: item.genre || 'Music',
            mood: item.mood || 'Trending',
            language: 'Global',
            bpm: 108,
            durationMs: Math.max(30000, Number(item.duration || 180) * 1000),
            fullDurationMs: Math.max(30000, Number(item.duration || 180) * 1000),
            artworkUrl: item.artwork?.['480x480'] || item.artwork?.['1000x1000'] || item.artwork?.['150x150'] || '',
            streamUrl: `${host}/v1/tracks/${encodeURIComponent(item.id)}/stream?app_name=WowMusic`,
            sourceType: 'online',
            isPreview: false,
            isFullLength: true,
            dominantColor: '#1DB954',
            secondaryColor: '#0F172A',
            releaseDate: (item.release_date || '').slice(0, 10),
            liked: false,
            downloaded: false,
          }));
        const data = { time, tracks, total: tracks.length, source: 'audius', updatedAt: new Date().toISOString() };
        trendingCache.set(cacheKey, { ts: Date.now(), data });
        return sendJson(res, 200, data);
      } catch {
        return sendJson(res, 200, {
          time,
          tracks: [],
          offline: true,
          error: 'Offline right now — connect to internet to load live trending full songs.',
        });
      }
    }

    // ---------------- LIVE NEW / TOP CHARTS BY COUNTRY (Apple iTunes RSS) ----------------
    if (method === 'GET' && pathname === '/api/online/new') {
      const countryRaw = String(searchParams.get('country') || 'in').trim().toLowerCase();
      const country = /^[a-z]{2}$/.test(countryRaw) ? countryRaw : 'in';
      const limit = Math.max(1, Math.min(25, Number(searchParams.get('limit')) || 12));
      const cacheKey = `new|${country}|${limit}`;

      const cached = onlineCache.get(cacheKey);
      if (cached && Date.now() - cached.ts < ONLINE_CACHE_TTL_MS) {
        return sendJson(res, 200, cached.data);
      }

      const apiUrl = `https://itunes.apple.com/${country}/rss/topsongs/limit=${limit}/json`;
      try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 8000);
        const upstream = await fetch(apiUrl, { signal: controller.signal });
        clearTimeout(timer);
        if (!upstream.ok) {
          return sendJson(res, 502, { tracks: [], offline: true, error: `Charts API returned HTTP ${upstream.status}` });
        }
        const json = await upstream.json();
        const entries = json?.feed?.entry || [];
        const tracks = entries.map((e) => {
          const links = Array.isArray(e.link) ? e.link : [];
          const audioLink = links.find((l) => l?.attributes?.type?.startsWith('audio/'));
          const previewUrl = audioLink?.attributes?.href || '';
          const imgs = Array.isArray(e['im:image']) ? e['im:image'] : [];
          const art = imgs[imgs.length - 1]?.label?.replace('170x170bb', '600x600bb') || '';
          const idVal = e.id?.attributes?.['im:id'] || Math.random().toString(36).slice(2);
          return {
            id: `chart-${country}-${idVal}`,
            externalId: idVal,
            title: e['im:name']?.label || 'New Song',
            artistName: e['im:artist']?.label || 'Artist',
            albumTitle: e['im:collection']?.['im:name']?.label || 'Top Chart',
            genre: e.category?.attributes?.label || 'Chart Hit',
            mood: 'Trending',
            language: country.toUpperCase(),
            bpm: 112,
            durationMs: 30000,
            fullDurationMs: 30000,
            artworkUrl: art,
            streamUrl: previewUrl,
            sourceType: 'online',
            isPreview: true,
            isFullLength: false,
            dominantColor: '#FF4D79',
            secondaryColor: '#111827',
            releaseDate: (e['im:releaseDate']?.label || '').slice(0, 10),
            liked: false,
            downloaded: false,
          };
        }).filter((t) => t.streamUrl);
        const data = { country, tracks, total: tracks.length, source: 'itunes-rss', updatedAt: new Date().toISOString() };
        onlineCache.set(cacheKey, { ts: Date.now(), data });
        return sendJson(res, 200, data);
      } catch {
        return sendJson(res, 200, {
          country,
          tracks: [],
          offline: true,
          error: 'Could not reach live charts (check internet connection).',
        });
      }
    }

    // ---------------- FULL-LENGTH FREE SONGS SEARCH (Audius Official Public API) ----------------
    if (method === 'GET' && pathname === '/api/full/search') {
      const rawQ = String(searchParams.get('q') || '').trim();
      const language = String(searchParams.get('language') || '').trim();
      const term = rawQ || (language ? `${language} music` : 'hindi lofi');
      const limit = Math.max(1, Math.min(30, Number(searchParams.get('limit')) || 24));
      const cacheKey = `${limit}|${term.toLowerCase()}`;

      const cached = fullSongCache.get(cacheKey);
      if (cached && Date.now() - cached.ts < ONLINE_CACHE_TTL_MS) {
        return sendJson(res, 200, cached.data);
      }

      try {
        const host = await getAudiusHost();
        const apiUrl = `${host}/v1/tracks/search?query=${encodeURIComponent(term)}&app_name=WowMusic&limit=${limit}`;
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 9000);
        const upstream = await fetch(apiUrl, { signal: controller.signal });
        clearTimeout(timer);
        if (!upstream.ok) {
          return sendJson(res, 502, {
            tracks: [],
            offline: true,
            error: `Full-song service returned HTTP ${upstream.status}`,
          });
        }
        const json = await upstream.json();
        const tracks = (json.data || [])
          .filter((item) => item && item.id && item.is_streamable !== false && (item.duration || 0) >= 45)
          .map((item) => ({
            id: `audius-${item.id}`,
            externalId: item.id,
            title: item.title || 'Untitled Track',
            artistName: item.user?.name || 'Independent Artist',
            albumTitle: item.genre || 'Audius Full Track',
            genre: item.genre || 'Music',
            mood: item.mood || 'Full Song',
            language: language || 'Global',
            bpm: 105,
            durationMs: Math.max(30000, Number(item.duration || 180) * 1000),
            fullDurationMs: Math.max(30000, Number(item.duration || 180) * 1000),
            artworkUrl: item.artwork?.['480x480'] || item.artwork?.['1000x1000'] || item.artwork?.['150x150'] || '',
            streamUrl: `${host}/v1/tracks/${encodeURIComponent(item.id)}/stream?app_name=WowMusic`,
            sourceType: 'online',
            isPreview: false,
            isFullLength: true,
            dominantColor: '#1DB954',
            secondaryColor: '#0F172A',
            releaseDate: (item.release_date || '').slice(0, 10),
            liked: false,
            downloaded: false,
          }));

        const data = { query: term, tracks, total: tracks.length, source: 'audius' };
        fullSongCache.set(cacheKey, { ts: Date.now(), data });
        return sendJson(res, 200, data);
      } catch {
        return sendJson(res, 200, {
          query: term,
          tracks: [],
          offline: true,
          error: 'Could not reach Audius full-song search (check internet connection). You can still upload full MP3/M4A files!',
        });
      }
    }

    // ---------------- REAL ONLINE SONGS SEARCH (Apple iTunes Search API) ----------------
    if (method === 'GET' && pathname === '/api/online/search') {
      const rawQ = String(searchParams.get('q') || '').trim();
      const language = String(searchParams.get('language') || '').trim();
      const term = rawQ || (language ? `${language} songs` : 'top hindi songs');
      const country = LANG_COUNTRY_MAP[language.toLowerCase()] || 'IN';
      const limit = Math.max(1, Math.min(30, Number(searchParams.get('limit')) || 24));
      const cacheKey = `${country}|${limit}|${term.toLowerCase()}`;

      const cached = onlineCache.get(cacheKey);
      if (cached && Date.now() - cached.ts < ONLINE_CACHE_TTL_MS) {
        return sendJson(res, 200, cached.data);
      }

      const apiUrl = `https://itunes.apple.com/search?term=${encodeURIComponent(term)}&media=music&entity=song&country=${country}&limit=${limit}`;
      try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 8000);
        const upstream = await fetch(apiUrl, { signal: controller.signal });
        clearTimeout(timer);
        if (!upstream.ok) {
          return sendJson(res, 502, {
            tracks: [],
            offline: true,
            error: `Online song catalog returned HTTP ${upstream.status}`,
          });
        }
        const json = await upstream.json();
        const tracks = (json.results || [])
          .filter((item) => item.previewUrl)
          .map((item) => ({
            id: `online-${item.trackId}`,
            externalId: item.trackId,
            title: item.trackName || 'Untitled Song',
            artistName: item.artistName || 'Unknown Artist',
            albumTitle: item.collectionName || 'Single',
            genre: item.primaryGenreName || 'Pop',
            mood: 'Song',
            language: language || 'Global',
            bpm: 110,
            durationMs: 30000, // Standard preview length
            fullDurationMs: item.trackTimeMillis || 30000,
            artworkUrl: (item.artworkUrl100 || '').replace('100x100bb', '600x600bb'),
            streamUrl: item.previewUrl,
            sourceType: 'online',
            isPreview: true,
            dominantColor: '#1DB954',
            secondaryColor: '#0F172A',
            releaseDate: (item.releaseDate || '').slice(0, 10),
            liked: false,
            downloaded: false,
          }));

        const data = { query: term, country, tracks, total: tracks.length, source: 'itunes' };
        onlineCache.set(cacheKey, { ts: Date.now(), data });
        return sendJson(res, 200, data);
      } catch (err) {
        return sendJson(res, 200, {
          query: term,
          country,
          tracks: [],
          offline: true,
          error: 'Could not reach online song search (check internet connection). Local tunes & uploads still work!',
        });
      }
    }

    // ---------------- UPLOAD REAL FULL SONGS (MP3 / M4A / WAV / OGG) ----------------
    if (method === 'POST' && pathname === '/api/uploads/track') {
      const title = decodeURIComponent(String(req.headers['x-track-title'] || '')).trim();
      const artistName = decodeURIComponent(String(req.headers['x-track-artist'] || '')).trim() || 'Uploaded Artist';
      const language = decodeURIComponent(String(req.headers['x-track-language'] || 'Hindi')).trim() || 'Hindi';
      const genre = decodeURIComponent(String(req.headers['x-track-genre'] || 'Vocal Song')).trim() || 'Vocal Song';
      const mood = decodeURIComponent(String(req.headers['x-track-mood'] || 'Chill')).trim() || 'Chill';
      const fileName = decodeURIComponent(String(req.headers['x-file-name'] || 'song.mp3')).trim();
      const rawExt = path.extname(fileName).toLowerCase();
      const ext = AUDIO_EXT_MIME[rawExt] ? rawExt : '.mp3';

      if (!title) {
        return sendJson(res, 400, { error: 'Track title is required (X-Track-Title header).' });
      }
      const audioBuffer = await readBinaryBody(req, 25 * 1024 * 1024);
      if (!audioBuffer.length) {
        return sendJson(res, 400, { error: 'Empty audio file.' });
      }

      fs.mkdirSync(UPLOADS_DIR, { recursive: true });
      const trackId = `upl-${crypto.randomUUID().slice(0, 8)}`;
      const savedFile = `${trackId}${ext}`;
      const absPath = path.join(UPLOADS_DIR, savedFile);
      fs.writeFileSync(absPath, audioBuffer);

      // Ensure artist & album exist for this uploaded track
      const artistSlug = artistName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'uploaded';
      let artist = db.prepare('SELECT id FROM artists WHERE slug = ?').get(artistSlug);
      if (!artist) {
        const artistId = `art-upl-${crypto.randomUUID().slice(0, 6)}`;
        db.prepare(`
          INSERT INTO artists (id, name, slug, bio, primary_genre, accent_color, monthly_listeners, verified)
          VALUES (?, ?, ?, 'User uploaded real song', ?, '#FF6B35', 1, 0)
        `).run(artistId, artistName, artistSlug, genre);
        artist = { id: artistId };
      }

      const albumId = `alb-upl-${trackId}`;
      db.prepare(`
        INSERT INTO albums (id, artist_id, title, release_date, album_type, genre, language, dominant_color, secondary_color, art_seed)
        VALUES (?, ?, ?, date('now'), 'single', ?, ?, '#FF6B35', '#1E1136', ?)
      `).run(albumId, artist.id, `${title} (Uploaded)`, genre, language, Math.floor(Math.random() * 100) + 1);

      const estDurationMs = Math.max(15000, Math.round((audioBuffer.length / 16000) * 1000));
      db.prepare(`
        INSERT INTO tracks (id, album_id, artist_id, title, track_number, duration_ms, genre, mood, language, bpm, musical_key, synth_style, explicit, play_count, source_type, file_path)
        VALUES (?, ?, ?, ?, 1, ?, ?, ?, ?, 100, 'Am', 'upload', 0, 1, 'upload', ?)
      `).run(trackId, albumId, artist.id, title, estDurationMs, genre, mood, language, savedFile);

      const row = db.prepare(`
        SELECT t.*, al.title AS album_title, al.dominant_color, al.secondary_color,
               al.art_seed, al.release_date, ar.name AS artist_name
        FROM tracks t
        JOIN albums al ON al.id = t.album_id
        JOIN artists ar ON ar.id = t.artist_id
        WHERE t.id = ?
      `).get(trackId);

      return sendJson(res, 201, { track: formatTrackRow(row) });
    }

    // HTTP Range Audio Streaming Endpoint (supports BOTH uploaded real songs & built-in tunes)
    const streamMatch = pathname.match(/^\/api\/tracks\/([^/]+)\/stream$/);
    if ((method === 'GET' || method === 'HEAD') && streamMatch) {
      const trackId = decodeURIComponent(streamMatch[1]);
      const track = db.prepare('SELECT * FROM tracks WHERE id = ?').get(trackId);
      if (!track) return sendJson(res, 404, { error: 'Track not found.' });

      // Stream uploaded real audio file from disk if present
      if (track.file_path) {
        const safeName = path.basename(track.file_path);
        const absFile = path.join(UPLOADS_DIR, safeName);
        if (!fs.existsSync(absFile)) {
          return sendJson(res, 404, { error: 'Uploaded audio file missing on server.' });
        }
        const stat = fs.statSync(absFile);
        const total = stat.size;
        const ext = path.extname(safeName).toLowerCase();
        const mime = AUDIO_EXT_MIME[ext] || 'audio/mpeg';
        const rangeHeader = req.headers.range;
        const commonHeaders = {
          'Content-Type': mime,
          'Accept-Ranges': 'bytes',
          'Cache-Control': 'public, max-age=86400',
          'X-Audio-Quality': 'original',
          'X-Audio-Source': 'upload',
        };
        if (rangeHeader) {
          const parts = rangeHeader.replace(/bytes=/, '').split('-');
          const start = parseInt(parts[0], 10);
          const end = parts[1] ? parseInt(parts[1], 10) : Math.min(start + 524287, total - 1);
          if (Number.isNaN(start) || start >= total || end >= total || start > end) {
            res.writeHead(416, { 'Content-Range': `bytes */${total}` });
            res.end();
            return;
          }
          res.writeHead(206, {
            ...commonHeaders,
            'Content-Range': `bytes ${start}-${end}/${total}`,
            'Content-Length': end - start + 1,
          });
          if (method === 'HEAD') res.end();
          else fs.createReadStream(absFile, { start, end }).pipe(res);
          return;
        }
        res.writeHead(200, { ...commonHeaders, 'Content-Length': total });
        if (method === 'HEAD') res.end();
        else fs.createReadStream(absFile).pipe(res);
        return;
      }

      const requestedTier = normalizeQualityTier(searchParams.get('quality') || 'high');
      const { buffer, tier } = getOrGenerateTrackWav(track, requestedTier);
      const total = buffer.length;
      const rangeHeader = req.headers.range;

      const commonHeaders = {
        'Content-Type': 'audio/wav',
        'Accept-Ranges': 'bytes',
        'Cache-Control': 'public, max-age=86400',
        'X-Audio-Quality': tier.id,
        'X-Audio-Codec-Label': tier.codecLabel,
        'X-Sample-Rate': String(tier.sampleRate),
      };

      if (rangeHeader) {
        const parts = rangeHeader.replace(/bytes=/, '').split('-');
        const start = parseInt(parts[0], 10);
        const end = parts[1] ? parseInt(parts[1], 10) : Math.min(start + 262143, total - 1);
        if (Number.isNaN(start) || start >= total || end >= total || start > end) {
          res.writeHead(416, { 'Content-Range': `bytes */${total}` });
          res.end();
          return;
        }
        const chunk = buffer.subarray(start, end + 1);
        res.writeHead(206, {
          ...commonHeaders,
          'Content-Range': `bytes ${start}-${end}/${total}`,
          'Content-Length': chunk.length,
        });
        if (method === 'HEAD') res.end();
        else res.end(chunk);
        return;
      }

      res.writeHead(200, {
        ...commonHeaders,
        'Content-Length': total,
      });
      if (method === 'HEAD') res.end();
      else res.end(buffer);
      return;
    }

    // Artist Radio
    const radioMatch = pathname.match(/^\/api\/artists\/([^/]+)\/radio$/);
    if (method === 'GET' && radioMatch) {
      const artistId = decodeURIComponent(radioMatch[1]);
      const artist = db.prepare('SELECT * FROM artists WHERE id = ?').get(artistId);
      if (!artist) return sendJson(res, 404, { error: 'Artist not found.' });
      const user = getOptionalUser(db, req, urlObj);
      const { likedSet, downloadedSet } = getUserSignalSets(db, user?.id || null);
      const all = fetchAllTracksRaw(db).map((r) => formatTrackRow(r, likedSet, downloadedSet));
      const direct = all.filter((t) => t.artistId === artistId);
      const similar = all.filter((t) => t.artistId !== artistId && (t.genre === artist.primary_genre || t.bpm >= 95));
      const rest = all.filter((t) => t.artistId !== artistId && !similar.includes(t));
      return sendJson(res, 200, {
        artist: {
          id: artist.id,
          name: artist.name,
          genre: artist.primary_genre,
          accentColor: artist.accent_color,
          monthlyListeners: artist.monthly_listeners,
          bio: artist.bio,
        },
        tracks: [...direct, ...similar, ...rest].slice(0, 12),
      });
    }

    // Fast multi-entity Search & Filter
    if (method === 'GET' && pathname === '/api/search') {
      const user = getOptionalUser(db, req, urlObj);
      const { likedSet, downloadedSet } = getUserSignalSets(db, user?.id || null);
      const q = String(searchParams.get('q') || '').trim().toLowerCase();
      const genre = String(searchParams.get('genre') || '').trim().toLowerCase();
      const mood = String(searchParams.get('mood') || '').trim().toLowerCase();
      const language = String(searchParams.get('language') || '').trim().toLowerCase();

      const allTracks = fetchAllTracksRaw(db).map((r) => formatTrackRow(r, likedSet, downloadedSet));
      const tracks = allTracks.filter((t) => {
        const matchQ = !q ||
          t.title.toLowerCase().includes(q) ||
          t.artistName.toLowerCase().includes(q) ||
          t.albumTitle.toLowerCase().includes(q) ||
          t.genre.toLowerCase().includes(q) ||
          t.mood.toLowerCase().includes(q) ||
          t.language.toLowerCase().includes(q);
        const matchGenre = !genre || t.genre.toLowerCase() === genre;
        const matchMood = !mood || t.mood.toLowerCase() === mood;
        const matchLang = !language || t.language.toLowerCase() === language;
        return matchQ && matchGenre && matchMood && matchLang;
      });

      const artists = db.prepare('SELECT * FROM artists').all().filter((a) => (
        (!q || a.name.toLowerCase().includes(q) || a.primary_genre.toLowerCase().includes(q)) &&
        (!genre || a.primary_genre.toLowerCase() === genre)
      )).map((a) => ({
        id: a.id, name: a.name, genre: a.primary_genre,
        accentColor: a.accent_color, monthlyListeners: a.monthly_listeners,
      }));

      const albums = db.prepare(`
        SELECT al.*, ar.name AS artist_name
        FROM albums al JOIN artists ar ON ar.id = al.artist_id
      `).all().filter((al) => (
        (!q || al.title.toLowerCase().includes(q) || al.artist_name.toLowerCase().includes(q) || al.genre.toLowerCase().includes(q) || (al.language || '').toLowerCase().includes(q)) &&
        (!genre || al.genre.toLowerCase() === genre) &&
        (!language || (al.language || '').toLowerCase() === language)
      )).map((al) => ({
        id: al.id, title: al.title, artistName: al.artist_name, genre: al.genre,
        language: al.language || 'English',
        releaseDate: al.release_date, dominantColor: al.dominant_color,
        secondaryColor: al.secondary_color, artSeed: al.art_seed,
      }));

      const playlists = db.prepare('SELECT * FROM playlists WHERE is_public = 1 OR owner_id = ?')
        .all(user?.id || '')
        .filter((p) => !q || p.title.toLowerCase().includes(q) || p.description.toLowerCase().includes(q))
        .map((p) => ({
          id: p.id, title: p.title, description: p.description,
          accentColor: p.accent_color, isSmart: Boolean(p.is_smart),
          isCollaborative: Boolean(p.is_collaborative),
        }));

      const genres = [...new Set(allTracks.map((t) => t.genre))].sort();
      const moods = [...new Set(allTracks.map((t) => t.mood))].sort();
      const languages = buildLanguageSummary(allTracks);

      return sendJson(res, 200, {
        query: q,
        tracks,
        artists,
        albums,
        playlists,
        facets: { genres, moods, languages },
      });
    }

    // ---------------- LIKES ----------------
    const likeMatch = pathname.match(/^\/api\/tracks\/([^/]+)\/like$/);
    if (method === 'POST' && likeMatch) {
      const user = getOptionalUser(db, req, urlObj);
      if (!user) return sendJson(res, 401, { error: 'Authentication required.' });
      const trackId = decodeURIComponent(likeMatch[1]);
      const exists = db.prepare('SELECT 1 FROM user_likes WHERE user_id = ? AND track_id = ?').get(user.id, trackId);
      let liked;
      if (exists) {
        db.prepare('DELETE FROM user_likes WHERE user_id = ? AND track_id = ?').run(user.id, trackId);
        liked = false;
      } else {
        db.prepare('INSERT INTO user_likes (user_id, track_id) VALUES (?, ?)').run(user.id, trackId);
        liked = true;
      }
      syncHub.broadcast(user.id, 'like_updated', { trackId, liked });
      return sendJson(res, 200, { trackId, liked });
    }

    // ---------------- PLAYLISTS CRUD ----------------
    if (method === 'GET' && pathname === '/api/playlists') {
      const user = getOptionalUser(db, req, urlObj);
      const rows = user
        ? db.prepare(`
            SELECT DISTINCT p.* FROM playlists p
            LEFT JOIN playlist_collaborators pc ON pc.playlist_id = p.id
            WHERE p.owner_id = ? OR pc.user_id = ? OR p.is_public = 1
            ORDER BY p.is_smart ASC, p.updated_at DESC
          `).all(user.id, user.id)
        : db.prepare('SELECT * FROM playlists WHERE is_public = 1 ORDER BY is_smart ASC, updated_at DESC').all();
      return sendJson(res, 200, {
        playlists: rows.map((r) => formatPlaylist(db, r, user?.id || null)),
      });
    }

    if (method === 'POST' && pathname === '/api/playlists') {
      const user = getOptionalUser(db, req, urlObj);
      if (!user) return sendJson(res, 401, { error: 'Authentication required.' });
      const body = await readJsonBody(req);
      const title = String(body.title || '').trim();
      if (!title) return sendJson(res, 400, { error: 'Playlist title is required.' });
      const id = `pl-${crypto.randomUUID().slice(0, 8)}`;
      const isSmart = Boolean(body.isSmart);
      const smartRules = isSmart ? JSON.stringify(body.smartRules || { match: 'all', rules: [], sort: 'play_count_desc', limit: 20 }) : null;
      db.prepare(`
        INSERT INTO playlists (id, owner_id, title, description, accent_color, is_public, is_collaborative, is_smart, smart_rules)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        id,
        user.id,
        title,
        String(body.description || ''),
        /^#[0-9a-fA-F]{6}$/.test(body.accentColor || '') ? body.accentColor : '#1DB954',
        body.isPublic === false ? 0 : 1,
        body.isCollaborative ? 1 : 0,
        isSmart ? 1 : 0,
        smartRules,
      );
      const row = db.prepare('SELECT * FROM playlists WHERE id = ?').get(id);
      return sendJson(res, 201, { playlist: formatPlaylist(db, row, user.id) });
    }

    const plMatch = pathname.match(/^\/api\/playlists\/([^/]+)$/);
    if (plMatch) {
      const playlistId = decodeURIComponent(plMatch[1]);
      const user = getOptionalUser(db, req, urlObj);
      const row = db.prepare('SELECT * FROM playlists WHERE id = ?').get(playlistId);
      if (!row) return sendJson(res, 404, { error: 'Playlist not found.' });

      if (method === 'GET') {
        return sendJson(res, 200, { playlist: formatPlaylist(db, row, user?.id || null) });
      }
      if (!user || !canEditPlaylist(db, row, user.id)) {
        return sendJson(res, 403, { error: 'Not authorized to modify this playlist.' });
      }
      if (method === 'PATCH') {
        const body = await readJsonBody(req);
        const title = body.title !== undefined ? String(body.title).trim() || row.title : row.title;
        const description = body.description !== undefined ? String(body.description) : row.description;
        const isCollab = body.isCollaborative !== undefined ? (body.isCollaborative ? 1 : 0) : row.is_collaborative;
        const smartRules = body.smartRules !== undefined ? JSON.stringify(body.smartRules) : row.smart_rules;
        db.prepare(`
          UPDATE playlists SET title = ?, description = ?, is_collaborative = ?, smart_rules = ?, updated_at = datetime('now')
          WHERE id = ?
        `).run(title, description, isCollab, smartRules, playlistId);
        const updated = db.prepare('SELECT * FROM playlists WHERE id = ?').get(playlistId);
        return sendJson(res, 200, { playlist: formatPlaylist(db, updated, user.id) });
      }
      if (method === 'DELETE') {
        if (row.owner_id !== user.id) {
          return sendJson(res, 403, { error: 'Only the playlist owner can delete it.' });
        }
        db.prepare('DELETE FROM playlists WHERE id = ?').run(playlistId);
        return sendJson(res, 200, { deleted: true, id: playlistId });
      }
    }

    const plTracksMatch = pathname.match(/^\/api\/playlists\/([^/]+)\/tracks$/);
    if (method === 'POST' && plTracksMatch) {
      const user = getOptionalUser(db, req, urlObj);
      if (!user) return sendJson(res, 401, { error: 'Authentication required.' });
      const playlistId = decodeURIComponent(plTracksMatch[1]);
      const row = db.prepare('SELECT * FROM playlists WHERE id = ?').get(playlistId);
      if (!row) return sendJson(res, 404, { error: 'Playlist not found.' });
      if (row.is_smart) return sendJson(res, 400, { error: 'Smart playlists update automatically from rules.' });
      if (!canEditPlaylist(db, row, user.id)) return sendJson(res, 403, { error: 'Not authorized to edit this playlist.' });

      const body = await readJsonBody(req);
      const trackId = String(body.trackId || '');
      const track = db.prepare('SELECT id FROM tracks WHERE id = ?').get(trackId);
      if (!track) return sendJson(res, 404, { error: 'Track not found.' });

      const maxPos = db.prepare('SELECT COALESCE(MAX(position), -1) AS m FROM playlist_tracks WHERE playlist_id = ?').get(playlistId).m;
      db.prepare(`
        INSERT OR IGNORE INTO playlist_tracks (playlist_id, track_id, added_by, position)
        VALUES (?, ?, ?, ?)
      `).run(playlistId, trackId, user.id, maxPos + 1);
      db.prepare("UPDATE playlists SET updated_at = datetime('now') WHERE id = ?").run(playlistId);
      const updated = db.prepare('SELECT * FROM playlists WHERE id = ?').get(playlistId);
      return sendJson(res, 200, { playlist: formatPlaylist(db, updated, user.id) });
    }

    const plTrackDelMatch = pathname.match(/^\/api\/playlists\/([^/]+)\/tracks\/([^/]+)$/);
    if (method === 'DELETE' && plTrackDelMatch) {
      const user = getOptionalUser(db, req, urlObj);
      if (!user) return sendJson(res, 401, { error: 'Authentication required.' });
      const playlistId = decodeURIComponent(plTrackDelMatch[1]);
      const trackId = decodeURIComponent(plTrackDelMatch[2]);
      const row = db.prepare('SELECT * FROM playlists WHERE id = ?').get(playlistId);
      if (!row) return sendJson(res, 404, { error: 'Playlist not found.' });
      if (!canEditPlaylist(db, row, user.id)) return sendJson(res, 403, { error: 'Not authorized.' });
      db.prepare('DELETE FROM playlist_tracks WHERE playlist_id = ? AND track_id = ?').run(playlistId, trackId);
      const updated = db.prepare('SELECT * FROM playlists WHERE id = ?').get(playlistId);
      return sendJson(res, 200, { playlist: formatPlaylist(db, updated, user.id) });
    }

    const plReorderMatch = pathname.match(/^\/api\/playlists\/([^/]+)\/reorder$/);
    if (method === 'PATCH' && plReorderMatch) {
      const user = getOptionalUser(db, req, urlObj);
      if (!user) return sendJson(res, 401, { error: 'Authentication required.' });
      const playlistId = decodeURIComponent(plReorderMatch[1]);
      const row = db.prepare('SELECT * FROM playlists WHERE id = ?').get(playlistId);
      if (!row || !canEditPlaylist(db, row, user.id)) return sendJson(res, 403, { error: 'Not authorized.' });
      const body = await readJsonBody(req);
      const orderedIds = Array.isArray(body.trackIds) ? body.trackIds : [];
      const stmt = db.prepare('UPDATE playlist_tracks SET position = ? WHERE playlist_id = ? AND track_id = ?');
      orderedIds.forEach((tid, idx) => stmt.run(idx, playlistId, String(tid)));
      const updated = db.prepare('SELECT * FROM playlists WHERE id = ?').get(playlistId);
      return sendJson(res, 200, { playlist: formatPlaylist(db, updated, user.id) });
    }

    const plCollabMatch = pathname.match(/^\/api\/playlists\/([^/]+)\/collaborators$/);
    if (method === 'POST' && plCollabMatch) {
      const user = getOptionalUser(db, req, urlObj);
      if (!user) return sendJson(res, 401, { error: 'Authentication required.' });
      const playlistId = decodeURIComponent(plCollabMatch[1]);
      const row = db.prepare('SELECT * FROM playlists WHERE id = ?').get(playlistId);
      if (!row || row.owner_id !== user.id) return sendJson(res, 403, { error: 'Only owner can invite collaborators.' });
      const body = await readJsonBody(req);
      const invitee = db.prepare('SELECT * FROM users WHERE email = ? OR username = ?').get(
        String(body.email || '').toLowerCase(),
        String(body.username || '').toLowerCase(),
      );
      if (!invitee) return sendJson(res, 404, { error: 'User not found.' });
      db.prepare('UPDATE playlists SET is_collaborative = 1 WHERE id = ?').run(playlistId);
      db.prepare('INSERT OR REPLACE INTO playlist_collaborators (playlist_id, user_id, role) VALUES (?, ?, ?)')
        .run(playlistId, invitee.id, body.role === 'viewer' ? 'viewer' : 'editor');
      const updated = db.prepare('SELECT * FROM playlists WHERE id = ?').get(playlistId);
      return sendJson(res, 200, { playlist: formatPlaylist(db, updated, user.id) });
    }

    // ---------------- PLAYBACK HISTORY & SYNC ----------------
    if (method === 'POST' && pathname === '/api/playback/history') {
      const user = getOptionalUser(db, req, urlObj);
      if (!user) return sendJson(res, 401, { error: 'Authentication required.' });
      const body = await readJsonBody(req);
      const trackId = String(body.trackId || '');
      const track = db.prepare('SELECT id FROM tracks WHERE id = ?').get(trackId);
      if (!track) return sendJson(res, 404, { error: 'Track not found.' });

      const listenedMs = Math.max(0, Number(body.listenedMs) || 0);
      const completed = body.completed ? 1 : 0;
      const skipped = body.skipped ? 1 : 0;
      db.prepare(`
        INSERT INTO playback_history (user_id, track_id, listened_ms, completed, skipped, source_context, quality_tier, device_id)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        user.id, trackId, listenedMs, completed, skipped,
        String(body.sourceContext || 'home'),
        normalizeQualityTier(body.qualityTier || 'high'),
        String(body.deviceId || 'web-player'),
      );
      if (completed || listenedMs >= 8000) {
        db.prepare('UPDATE tracks SET play_count = play_count + 1 WHERE id = ?').run(trackId);
      }
      return sendJson(res, 201, { recorded: true });
    }

    if (method === 'GET' && pathname === '/api/playback/state') {
      const user = getOptionalUser(db, req, urlObj);
      if (!user) return sendJson(res, 401, { error: 'Authentication required.' });
      const session = db.prepare('SELECT * FROM playback_sessions WHERE user_id = ?').get(user.id);
      if (!session) {
        return sendJson(res, 200, { state: null });
      }
      return sendJson(res, 200, {
        state: {
          trackId: session.track_id,
          positionMs: session.position_ms,
          isPlaying: Boolean(session.is_playing),
          shuffle: Boolean(session.shuffle),
          repeatMode: session.repeat_mode,
          volume: session.volume,
          queueTrackIds: safeJsonParse(session.queue_track_ids, []),
          activeDevice: session.active_device,
          updatedAt: session.updated_at,
        },
      });
    }

    if (method === 'PUT' && pathname === '/api/playback/state') {
      const user = getOptionalUser(db, req, urlObj);
      if (!user) return sendJson(res, 401, { error: 'Authentication required.' });
      const body = await readJsonBody(req);
      const trackId = body.trackId || null;
      const positionMs = Math.max(0, Math.round(Number(body.positionMs) || 0));
      const isPlaying = body.isPlaying ? 1 : 0;
      const shuffle = body.shuffle ? 1 : 0;
      const repeatMode = ['off', 'all', 'one'].includes(body.repeatMode) ? body.repeatMode : 'off';
      const volume = Math.max(0, Math.min(1, Number.isFinite(Number(body.volume)) ? Number(body.volume) : 0.85));
      const queueTrackIds = Array.isArray(body.queueTrackIds) ? body.queueTrackIds.map(String) : [];
      const activeDevice = String(body.activeDevice || 'web-player');

      db.prepare(`
        INSERT OR REPLACE INTO playback_sessions
        (user_id, track_id, position_ms, is_playing, shuffle, repeat_mode, volume, queue_track_ids, active_device, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
      `).run(user.id, trackId, positionMs, isPlaying, shuffle, repeatMode, volume, JSON.stringify(queueTrackIds), activeDevice);

      const state = {
        trackId,
        positionMs,
        isPlaying: Boolean(isPlaying),
        shuffle: Boolean(shuffle),
        repeatMode,
        volume,
        queueTrackIds,
        activeDevice,
        updatedAt: new Date().toISOString(),
      };
      syncHub.broadcast(user.id, 'playback_state', state, activeDevice);
      return sendJson(res, 200, { state, activeDevices: syncHub.getActiveDeviceCount(user.id) });
    }

    if (method === 'GET' && pathname === '/api/sync/stream') {
      const user = getOptionalUser(db, req, urlObj);
      if (!user) return sendJson(res, 401, { error: 'Authentication required.' });
      const deviceId = searchParams.get('deviceId') || 'web-player';
      syncHub.subscribe(user.id, res, deviceId);
      return;
    }

    // ---------------- OFFLINE DOWNLOADS ----------------
    if (method === 'GET' && pathname === '/api/offline') {
      const user = getOptionalUser(db, req, urlObj);
      if (!user) return sendJson(res, 401, { error: 'Authentication required.' });
      const rows = db.prepare(`
        SELECT d.*, t.title, t.duration_ms, t.genre, t.mood, ar.name AS artist_name, al.dominant_color, al.secondary_color, al.art_seed
        FROM offline_downloads d
        JOIN tracks t ON t.id = d.track_id
        JOIN artists ar ON ar.id = t.artist_id
        JOIN albums al ON al.id = t.album_id
        WHERE d.user_id = ?
        ORDER BY d.downloaded_at DESC
      `).all(user.id);
      const totalBytes = rows.reduce((sum, r) => sum + (r.size_bytes || 0), 0);
      return sendJson(res, 200, {
        downloads: rows.map((r) => ({
          trackId: r.track_id,
          title: r.title,
          artistName: r.artist_name,
          qualityTier: r.quality_tier,
          sizeBytes: r.size_bytes,
          status: r.status,
          downloadedAt: r.downloaded_at,
          dominantColor: r.dominant_color,
          secondaryColor: r.secondary_color,
          artSeed: r.art_seed,
          streamUrl: `/api/tracks/${r.track_id}/stream?quality=${r.quality_tier}`,
        })),
        totalBytes,
      });
    }

    const dlMatch = pathname.match(/^\/api\/offline\/([^/]+)$/);
    if (dlMatch) {
      const user = getOptionalUser(db, req, urlObj);
      if (!user) return sendJson(res, 401, { error: 'Authentication required.' });
      const trackId = decodeURIComponent(dlMatch[1]);
      if (method === 'POST') {
        const track = db.prepare('SELECT * FROM tracks WHERE id = ?').get(trackId);
        if (!track) return sendJson(res, 404, { error: 'Track not found.' });
        const body = await readJsonBody(req);
        const tier = normalizeQualityTier(body.qualityTier || 'high');
        const sizeBytes = Number(body.sizeBytes) || estimateTrackSizeBytes(track, tier);
        db.prepare(`
          INSERT OR REPLACE INTO offline_downloads (user_id, track_id, device_id, quality_tier, size_bytes, status, downloaded_at)
          VALUES (?, ?, ?, ?, ?, 'completed', datetime('now'))
        `).run(user.id, trackId, String(body.deviceId || 'web-player'), tier, sizeBytes);
        return sendJson(res, 201, { trackId, qualityTier: tier, sizeBytes, status: 'completed' });
      }
      if (method === 'DELETE') {
        db.prepare('DELETE FROM offline_downloads WHERE user_id = ? AND track_id = ?').run(user.id, trackId);
        return sendJson(res, 200, { removed: true, trackId });
      }
    }

    return sendJson(res, 404, { error: `Unknown API route: ${method} ${pathname}` });
  } catch (err) {
    if (err?.message === 'Invalid JSON body' || err?.message === 'Payload too large') {
      return sendJson(res, 400, { error: err.message });
    }
    console.error('[API Error]', method, pathname, err);
    return sendJson(res, 500, { error: 'Internal server error.' });
  }
}
