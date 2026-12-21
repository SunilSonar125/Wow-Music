import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const ROOT_DIR = path.resolve(__dirname, '..', '..', '..');
export const WEB_DIR = path.join(ROOT_DIR, 'apps', 'web');
export const DATA_DIR = path.join(ROOT_DIR, 'data');
export const UPLOADS_DIR = path.join(DATA_DIR, 'uploads');
export const YOUTUBE_CONFIG_PATH = path.join(DATA_DIR, 'youtube-config.json');
export const OTP_CONFIG_PATH = path.join(DATA_DIR, 'otp-config.json');
export const SCHEMA_SQLITE_PATH = path.join(ROOT_DIR, 'database', 'schema.sqlite.sql');

export const PORT = Number(process.env.PORT || 3000);
export const DB_PATH = process.env.DB_PATH || path.join(DATA_DIR, 'wow-music.sqlite');
export const JWT_SECRET = process.env.JWT_SECRET || 'wow-music-local-dev-secret-change-in-production-2026';
export const JWT_TTL_SECONDS = 60 * 60 * 24 * 7; // 7 days

export const DEFAULT_HOME_LAYOUT = [
  { id: 'quick_picks', title: 'Quick Picks', enabled: true, pinned: true },
  { id: 'languages_hub', title: 'Explore by Language', enabled: true, pinned: false },
  { id: 'recently_played', title: 'Recently Played', enabled: true, pinned: false },
  { id: 'mood_mixes', title: 'Mood Mixes', enabled: true, pinned: false },
  { id: 'focus_mix', title: 'Focus Mix', enabled: true, pinned: false },
  { id: 'workout', title: 'Workout', enabled: true, pinned: false },
  { id: 'artist_radio', title: 'Artist Radio', enabled: true, pinned: false },
  { id: 'new_releases', title: 'New Releases', enabled: true, pinned: false },
];

export const LANGUAGE_META = [
  { code: 'Hindi', native: 'हिन्दी', region: 'India', color: '#FF6B35' },
  { code: 'English', native: 'English', region: 'Global', color: '#1DB954' },
  { code: 'Nepali', native: 'नेपाली', region: 'Nepal', color: '#E11D48' },
  { code: 'Punjabi', native: 'ਪੰਜਾਬੀ', region: 'India', color: '#F59E0B' },
  { code: 'Tamil', native: 'தமிழ்', region: 'India', color: '#EC4899' },
  { code: 'Telugu', native: 'తెలుగు', region: 'India', color: '#00C9FF' },
  { code: 'Bengali', native: 'বাংলা', region: 'India', color: '#10B981' },
  { code: 'Marathi', native: 'मराठी', region: 'India', color: '#F97316' },
  { code: 'Malayalam', native: 'മലയാളം', region: 'India', color: '#14B8A6' },
  { code: 'Korean', native: '한국어', region: 'Global', color: '#A855F7' },
  { code: 'Spanish', native: 'Español', region: 'Global', color: '#EF4444' },
  { code: 'Japanese', native: '日本語', region: 'Global', color: '#FB7185' },
  { code: 'French', native: 'Français', region: 'Global', color: '#6366F1' },
  { code: 'Arabic', native: 'العربية', region: 'Global', color: '#D97706' },
  { code: 'Portuguese', native: 'Português', region: 'Global', color: '#22C55E' },
];

export const EQ_PRESETS = {
  flat: [0, 0, 0, 0, 0],
  bass_boost: [6, 4, 0, 1, 1],
  vocal: [-2, 0, 4, 5, 1],
  acoustic: [3, 2, 1, 3, 2],
  electronic: [5, 2, -1, 3, 5],
  late_night: [3, 1, -2, -2, -3],
};

export const QUALITY_TIERS = {
  data_saver: {
    id: 'data_saver',
    label: 'Data Saver',
    codecLabel: 'Opus 64 kbps',
    sampleRate: 11025,
    channels: 1,
    bitrateKbps: 64,
  },
  normal: {
    id: 'normal',
    label: 'Normal',
    codecLabel: 'AAC 160 kbps',
    sampleRate: 22050,
    channels: 1,
    bitrateKbps: 160,
  },
  high: {
    id: 'high',
    label: 'High',
    codecLabel: 'AAC 320 kbps',
    sampleRate: 44100,
    channels: 1,
    bitrateKbps: 320,
  },
  lossless: {
    id: 'lossless',
    label: 'Lossless',
    codecLabel: 'FLAC 16-bit',
    sampleRate: 44100,
    channels: 2,
    bitrateKbps: 1411,
  },
};

export function normalizeQualityTier(tier) {
  return QUALITY_TIERS[tier] ? tier : 'high';
}
