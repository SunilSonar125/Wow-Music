import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { getDb, closeDb } from './db.mjs';
import { hashPassword } from './auth.mjs';
import { DEFAULT_HOME_LAYOUT } from './config.mjs';

const DEMO_USER_ID = 'usr-demo-001';
const COLLAB_USER_ID = 'usr-aria-002';

const ARTISTS = [
  { id: 'art-aurora', name: 'Aurora Drift', slug: 'aurora-drift', primary_genre: 'Synthwave', accent_color: '#FF5E7E', monthly_listeners: 1840000, bio: 'Analog midnight synthscapes crafted for late-night drives.' },
  { id: 'art-kairo', name: 'Kairo Pulse', slug: 'kairo-pulse', primary_genre: 'Electronic', accent_color: '#00D4FF', monthly_listeners: 2450000, bio: 'High-energy kinetic electronics and crisp festival rhythms.' },
  { id: 'art-mira', name: 'Mira Solis', slug: 'mira-solis', primary_genre: 'Lo-Fi', accent_color: '#F59E0B', monthly_listeners: 1320000, bio: 'Warm tape-saturated beats designed for deep focus and rainy days.' },
  { id: 'art-dev', name: 'Dev & The Echoes', slug: 'dev-and-the-echoes', primary_genre: 'Indie Pop', accent_color: '#FF6B35', monthly_listeners: 2980000, bio: 'Dreamy Hindi-English indie hooks blending nostalgia with modern guitars.' },
  { id: 'art-diljeet', name: 'Veer Malhotra', slug: 'veer-malhotra', primary_genre: 'Punjabi Pop', accent_color: '#F59E0B', monthly_listeners: 3820000, bio: 'Infectious dhol-infused Punjabi anthems for drives and gym sessions.' },
  { id: 'art-ananya', name: 'Ananya Iyer', slug: 'ananya-iyer', primary_genre: 'Kollywood', accent_color: '#EC4899', monthly_listeners: 2140000, bio: 'Contemporary Tamil melodies layered with warm Carnatic strings.' },
  { id: 'art-arjun', name: 'Arjun Varma', slug: 'arjun-varma', primary_genre: 'Tollywood', accent_color: '#00C9FF', monthly_listeners: 1960000, bio: 'Cinematic Telugu energy and modern folk percussion.' },
  { id: 'art-ishani', name: 'Ishani Sen', slug: 'ishani-sen', primary_genre: 'Acoustic', accent_color: '#10B981', monthly_listeners: 940000, bio: 'Soulful Bengali acoustic storytelling and monsoon harmonies.' },
  { id: 'art-rohan', name: 'Rohan Joshi', slug: 'rohan-joshi', primary_genre: 'Indie Folk', accent_color: '#F97316', monthly_listeners: 820000, bio: 'Modern Marathi indie folk celebrating coastal rhythms and warmth.' },
  { id: 'art-meera', name: 'Meera Nair', slug: 'meera-nair', primary_genre: 'Acoustic', accent_color: '#14B8A6', monthly_listeners: 1120000, bio: 'Serene Malayalam melodies inspired by Kerala backwaters and rain.' },
  { id: 'art-aarav-np', name: 'Aarav Gurung', slug: 'aarav-gurung', primary_genre: 'Nepali Folk', accent_color: '#E11D48', monthly_listeners: 1380000, bio: 'Soulful Nepali acoustic folk blending Himalayan warmth and modern indie.' },
  { id: 'art-kripa-np', name: 'Kripa Lama', slug: 'kripa-lama', primary_genre: 'Nepali Pop', accent_color: '#F43F5E', monthly_listeners: 960000, bio: 'Late-night Kathmandu indie pop and serene Pokhara lo-fi grooves.' },
  { id: 'art-hana', name: 'Hana & Min', slug: 'hana-and-min', primary_genre: 'K-Pop', accent_color: '#A855F7', monthly_listeners: 4120000, bio: 'Shimmering Seoul pop grooves and late-night neon R&B.' },
  { id: 'art-mateo', name: 'Mateo Sol', slug: 'mateo-sol', primary_genre: 'Latin Pop', accent_color: '#EF4444', monthly_listeners: 3650000, bio: 'Sunlit Spanish grooves blending coastal guitars and reggaeton bounce.' },
  { id: 'art-sora', name: 'Sora Takahashi', slug: 'sora-takahashi', primary_genre: 'City Pop', accent_color: '#FB7185', monthly_listeners: 1750000, bio: 'Tokyo Lo-Fi beats and nostalgic Japanese synth-pop melodies.' },
  { id: 'art-claire', name: 'Claire Moreau', slug: 'claire-moreau', primary_genre: 'Chill Indie', accent_color: '#6366F1', monthly_listeners: 1290000, bio: 'Effortless Parisian acoustic pop made for café mornings.' },
  { id: 'art-tariq', name: 'Tariq Al-Noor', slug: 'tariq-al-noor', primary_genre: 'World Fusion', accent_color: '#D97706', monthly_listeners: 1050000, bio: 'Hypnotic Arabic desert fusion weaving electronic pads with warm scales.' },
  { id: 'art-lucas', name: 'Lucas Verde', slug: 'lucas-verde', primary_genre: 'Bossa Nova', accent_color: '#22C55E', monthly_listeners: 1480000, bio: 'Breezy Portuguese bossa nova chords and sunset beach percussion.' },
];

const ALBUMS = [
  { id: 'alb-neon', artist_id: 'art-aurora', title: 'Neon Raindrops', release_date: '2026-10-18', album_type: 'album', genre: 'Synthwave', language: 'English', dominant_color: '#FF4D79', secondary_color: '#2B1055', art_seed: 11 },
  { id: 'alb-kinetic', artist_id: 'art-kairo', title: 'Pulse Protocol', release_date: '2026-11-22', album_type: 'album', genre: 'Electronic', language: 'English', dominant_color: '#00C9FF', secondary_color: '#09203F', art_seed: 23 },
  { id: 'alb-coffee', artist_id: 'art-mira', title: 'Paper & Rain', release_date: '2026-08-05', album_type: 'ep', genre: 'Lo-Fi', language: 'English', dominant_color: '#F59E0B', secondary_color: '#3B1D0A', art_seed: 37 },
  { id: 'alb-monsoon', artist_id: 'art-dev', title: 'Monsoon Postcards', release_date: '2026-12-01', album_type: 'album', genre: 'Indie Pop', language: 'Hindi', dominant_color: '#FF6B35', secondary_color: '#2B142C', art_seed: 49 },
  { id: 'alb-highway', artist_id: 'art-diljeet', title: 'GT Road Nights', release_date: '2026-12-08', album_type: 'album', genre: 'Punjabi Pop', language: 'Punjabi', dominant_color: '#F59E0B', secondary_color: '#291506', art_seed: 55 },
  { id: 'alb-marina', artist_id: 'art-ananya', title: 'Marina Lights', release_date: '2026-11-15', album_type: 'ep', genre: 'Kollywood', language: 'Tamil', dominant_color: '#EC4899', secondary_color: '#28102B', art_seed: 61 },
  { id: 'alb-deccan', artist_id: 'art-arjun', title: 'Deccan Thunder', release_date: '2026-12-04', album_type: 'ep', genre: 'Tollywood', language: 'Telugu', dominant_color: '#00C9FF', secondary_color: '#072436', art_seed: 67 },
  { id: 'alb-hooghly', artist_id: 'art-ishani', title: 'Hooghly Mist', release_date: '2026-09-10', album_type: 'ep', genre: 'Acoustic', language: 'Bengali', dominant_color: '#10B981', secondary_color: '#082F24', art_seed: 73 },
  { id: 'alb-sahyadri', artist_id: 'art-rohan', title: 'Sahyadri Echo', release_date: '2026-10-02', album_type: 'ep', genre: 'Indie Folk', language: 'Marathi', dominant_color: '#F97316', secondary_color: '#341509', art_seed: 79 },
  { id: 'alb-alleppey', artist_id: 'art-meera', title: 'Backwater Rain', release_date: '2026-10-28', album_type: 'ep', genre: 'Acoustic', language: 'Malayalam', dominant_color: '#14B8A6', secondary_color: '#06282A', art_seed: 85 },
  { id: 'alb-himalaya', artist_id: 'art-aarav-np', title: 'Himalayan Twilight', release_date: '2026-12-10', album_type: 'ep', genre: 'Nepali Folk', language: 'Nepali', dominant_color: '#E11D48', secondary_color: '#2A0A18', art_seed: 88 },
  { id: 'alb-pokhara', artist_id: 'art-kripa-np', title: 'Pokhara Morning', release_date: '2026-11-26', album_type: 'ep', genre: 'Nepali Pop', language: 'Nepali', dominant_color: '#F43F5E', secondary_color: '#1E0D24', art_seed: 89 },
  { id: 'alb-seoul', artist_id: 'art-hana', title: 'Seoul After Dark', release_date: '2026-12-12', album_type: 'album', genre: 'K-Pop', language: 'Korean', dominant_color: '#A855F7', secondary_color: '#1B0E38', art_seed: 91 },
  { id: 'alb-costa', artist_id: 'art-mateo', title: 'Costa Caliente', release_date: '2026-11-30', album_type: 'album', genre: 'Latin Pop', language: 'Spanish', dominant_color: '#EF4444', secondary_color: '#350B11', art_seed: 97 },
  { id: 'alb-shibuya', artist_id: 'art-sora', title: 'Shibuya Breeze', release_date: '2026-11-18', album_type: 'ep', genre: 'City Pop', language: 'Japanese', dominant_color: '#FB7185', secondary_color: '#2B0E24', art_seed: 103 },
  { id: 'alb-seine', artist_id: 'art-claire', title: 'Matin sur Seine', release_date: '2026-09-24', album_type: 'ep', genre: 'Chill Indie', language: 'French', dominant_color: '#6366F1', secondary_color: '#111432', art_seed: 109 },
  { id: 'alb-dunes', artist_id: 'art-tariq', title: 'Amber Dunes', release_date: '2026-10-14', album_type: 'ep', genre: 'World Fusion', language: 'Arabic', dominant_color: '#D97706', secondary_color: '#2A1806', art_seed: 115 },
  { id: 'alb-rio', artist_id: 'art-lucas', title: 'Brisa do Rio', release_date: '2026-08-22', album_type: 'ep', genre: 'Bossa Nova', language: 'Portuguese', dominant_color: '#22C55E', secondary_color: '#092B19', art_seed: 121 },
];

const TRACKS = [
  // English
  { id: 'trk-01', album_id: 'alb-neon', artist_id: 'art-aurora', title: 'Midnight Express', track_number: 1, duration_ms: 32000, genre: 'Synthwave', mood: 'Night Drive', language: 'English', bpm: 108, musical_key: 'Am', synth_style: 'synthwave', play_count: 142 },
  { id: 'trk-02', album_id: 'alb-neon', artist_id: 'art-aurora', title: 'Chrome Horizon', track_number: 2, duration_ms: 34000, genre: 'Synthwave', mood: 'Energetic', language: 'English', bpm: 118, musical_key: 'Em', synth_style: 'synthwave', play_count: 98 },
  { id: 'trk-04', album_id: 'alb-kinetic', artist_id: 'art-kairo', title: 'Zero Gravity Sprint', track_number: 1, duration_ms: 30000, genre: 'Electronic', mood: 'Workout', language: 'English', bpm: 132, musical_key: 'Fm', synth_style: 'workout', play_count: 165 },
  { id: 'trk-07', album_id: 'alb-coffee', artist_id: 'art-mira', title: 'Paper Rain Focus', track_number: 1, duration_ms: 36000, genre: 'Lo-Fi', mood: 'Focus', language: 'English', bpm: 84, musical_key: 'F', synth_style: 'lofi', play_count: 205 },

  // Hindi
  { id: 'trk-hi-1', album_id: 'alb-monsoon', artist_id: 'art-dev', title: 'Baarish Ki Sham', track_number: 1, duration_ms: 34000, genre: 'Indie Pop', mood: 'Chill', language: 'Hindi', bpm: 94, musical_key: 'D', synth_style: 'acoustic', play_count: 248 },
  { id: 'trk-hi-2', album_id: 'alb-monsoon', artist_id: 'art-dev', title: 'Sitare Aur Tum', track_number: 2, duration_ms: 32000, genre: 'Indie Pop', mood: 'Night Drive', language: 'Hindi', bpm: 106, musical_key: 'Bm', synth_style: 'synthwave', play_count: 184 },
  { id: 'trk-hi-3', album_id: 'alb-monsoon', artist_id: 'art-dev', title: 'Chai Pe Baatein', track_number: 3, duration_ms: 30000, genre: 'Lo-Fi', mood: 'Focus', language: 'Hindi', bpm: 82, musical_key: 'G', synth_style: 'lofi', play_count: 162 },

  // Punjabi
  { id: 'trk-pa-1', album_id: 'alb-highway', artist_id: 'art-diljeet', title: 'Patiala Pulse', track_number: 1, duration_ms: 30000, genre: 'Punjabi Pop', mood: 'Workout', language: 'Punjabi', bpm: 136, musical_key: 'Gm', synth_style: 'workout', play_count: 276 },
  { id: 'trk-pa-2', album_id: 'alb-highway', artist_id: 'art-diljeet', title: 'Raat Di Gedi', track_number: 2, duration_ms: 32000, genre: 'Punjabi Pop', mood: 'Night Drive', language: 'Punjabi', bpm: 114, musical_key: 'Dm', synth_style: 'electronic', play_count: 193 },

  // Tamil
  { id: 'trk-ta-1', album_id: 'alb-marina', artist_id: 'art-ananya', title: 'Kadhal Alai', track_number: 1, duration_ms: 34000, genre: 'Kollywood', mood: 'Happy', language: 'Tamil', bpm: 110, musical_key: 'C', synth_style: 'acoustic', play_count: 171 },
  { id: 'trk-ta-2', album_id: 'alb-marina', artist_id: 'art-ananya', title: 'Chennai Mazhai', track_number: 2, duration_ms: 32000, genre: 'Kollywood', mood: 'Chill', language: 'Tamil', bpm: 88, musical_key: 'Am', synth_style: 'lofi', play_count: 139 },

  // Telugu
  { id: 'trk-te-1', album_id: 'alb-deccan', artist_id: 'art-arjun', title: 'Vennela Beats', track_number: 1, duration_ms: 30000, genre: 'Tollywood', mood: 'Energetic', language: 'Telugu', bpm: 128, musical_key: 'Fm', synth_style: 'electronic', play_count: 188 },
  { id: 'trk-te-2', album_id: 'alb-deccan', artist_id: 'art-arjun', title: 'Charminar Nights', track_number: 2, duration_ms: 32000, genre: 'Tollywood', mood: 'Night Drive', language: 'Telugu', bpm: 116, musical_key: 'Em', synth_style: 'synthwave', play_count: 145 },

  // Bengali
  { id: 'trk-bn-1', album_id: 'alb-hooghly', artist_id: 'art-ishani', title: 'Brishtir Gaan', track_number: 1, duration_ms: 34000, genre: 'Acoustic', mood: 'Focus', language: 'Bengali', bpm: 84, musical_key: 'G', synth_style: 'acoustic', play_count: 129 },
  { id: 'trk-bn-2', album_id: 'alb-hooghly', artist_id: 'art-ishani', title: 'Sondha Tara', track_number: 2, duration_ms: 32000, genre: 'Acoustic', mood: 'Chill', language: 'Bengali', bpm: 78, musical_key: 'Em', synth_style: 'ambient', play_count: 108 },

  // Marathi
  { id: 'trk-mr-1', album_id: 'alb-sahyadri', artist_id: 'art-rohan', title: 'Paus Aala Re', track_number: 1, duration_ms: 32000, genre: 'Indie Folk', mood: 'Happy', language: 'Marathi', bpm: 104, musical_key: 'D', synth_style: 'acoustic', play_count: 119 },

  // Malayalam
  { id: 'trk-ml-1', album_id: 'alb-alleppey', artist_id: 'art-meera', title: 'Kayal Kaatu', track_number: 1, duration_ms: 36000, genre: 'Acoustic', mood: 'Chill', language: 'Malayalam', bpm: 80, musical_key: 'F', synth_style: 'ambient', play_count: 134 },

  // Nepali
  { id: 'trk-ne-1', album_id: 'alb-himalaya', artist_id: 'art-aarav-np', title: 'Himali Batas (हिमाली बतास)', track_number: 1, duration_ms: 34000, genre: 'Nepali Folk', mood: 'Chill', language: 'Nepali', bpm: 90, musical_key: 'G', synth_style: 'acoustic', play_count: 218 },
  { id: 'trk-ne-2', album_id: 'alb-himalaya', artist_id: 'art-aarav-np', title: 'Kathmandu Raat (काठमाडौँ रात)', track_number: 2, duration_ms: 32000, genre: 'Nepali Pop', mood: 'Night Drive', language: 'Nepali', bpm: 108, musical_key: 'Em', synth_style: 'synthwave', play_count: 179 },
  { id: 'trk-ne-3', album_id: 'alb-pokhara', artist_id: 'art-kripa-np', title: 'Pokhara Bihani (पोखरा बिहानी)', track_number: 1, duration_ms: 34000, genre: 'Lo-Fi', mood: 'Focus', language: 'Nepali', bpm: 82, musical_key: 'D', synth_style: 'lofi', play_count: 152 },

  // Korean
  { id: 'trk-ko-1', album_id: 'alb-seoul', artist_id: 'art-hana', title: 'Neon Seoul (네온 서울)', track_number: 1, duration_ms: 30000, genre: 'K-Pop', mood: 'Energetic', language: 'Korean', bpm: 124, musical_key: 'Am', synth_style: 'electronic', play_count: 264 },
  { id: 'trk-ko-2', album_id: 'alb-seoul', artist_id: 'art-hana', title: 'Starlight Café (별빛 카페)', track_number: 2, duration_ms: 32000, genre: 'K-Pop', mood: 'Happy', language: 'Korean', bpm: 112, musical_key: 'C', synth_style: 'synthwave', play_count: 211 },

  // Spanish
  { id: 'trk-es-1', album_id: 'alb-costa', artist_id: 'art-mateo', title: 'Fuego en la Playa', track_number: 1, duration_ms: 30000, genre: 'Latin Pop', mood: 'Workout', language: 'Spanish', bpm: 122, musical_key: 'Dm', synth_style: 'workout', play_count: 238 },
  { id: 'trk-es-2', album_id: 'alb-costa', artist_id: 'art-mateo', title: 'Noche de Verano', track_number: 2, duration_ms: 32000, genre: 'Latin Pop', mood: 'Happy', language: 'Spanish', bpm: 108, musical_key: 'G', synth_style: 'acoustic', play_count: 182 },

  // Japanese
  { id: 'trk-ja-1', album_id: 'alb-shibuya', artist_id: 'art-sora', title: 'Midnight Tokyo (東京の夜)', track_number: 1, duration_ms: 34000, genre: 'City Pop', mood: 'Night Drive', language: 'Japanese', bpm: 112, musical_key: 'Fm', synth_style: 'synthwave', play_count: 204 },
  { id: 'trk-ja-2', album_id: 'alb-shibuya', artist_id: 'art-sora', title: 'Sakura Lo-Fi (桜ロファイ)', track_number: 2, duration_ms: 36000, genre: 'Lo-Fi', mood: 'Focus', language: 'Japanese', bpm: 82, musical_key: 'D', synth_style: 'lofi', play_count: 196 },

  // French
  { id: 'trk-fr-1', album_id: 'alb-seine', artist_id: 'art-claire', title: 'Lumière Douce', track_number: 1, duration_ms: 34000, genre: 'Chill Indie', mood: 'Chill', language: 'French', bpm: 92, musical_key: 'A', synth_style: 'acoustic', play_count: 147 },

  // Arabic
  { id: 'trk-ar-1', album_id: 'alb-dunes', artist_id: 'art-tariq', title: 'Layali Desert Drift', track_number: 1, duration_ms: 36000, genre: 'World Fusion', mood: 'Night Drive', language: 'Arabic', bpm: 98, musical_key: 'Em', synth_style: 'ambient', play_count: 156 },

  // Portuguese
  { id: 'trk-pt-1', album_id: 'alb-rio', artist_id: 'art-lucas', title: 'Sol de Ipanema', track_number: 1, duration_ms: 34000, genre: 'Bossa Nova', mood: 'Chill', language: 'Portuguese', bpm: 90, musical_key: 'C', synth_style: 'acoustic', play_count: 168 },
];

export function seedDatabase(db, { force = false } = {}) {
  const existing = db.prepare('SELECT COUNT(*) AS count FROM tracks').get();
  const langCount = db.prepare('SELECT COUNT(DISTINCT language) AS count FROM tracks').get().count;
  const hasNepali = db.prepare("SELECT COUNT(*) AS count FROM tracks WHERE language = 'Nepali'").get().count > 0;
  const needsUpgrade = existing.count > 0 && (langCount < 6 || !hasNepali);

  if (existing.count > 0 && !force && !needsUpgrade) {
    return false;
  }

  if (force) {
    db.exec(`
      DELETE FROM playback_sessions;
      DELETE FROM offline_downloads;
      DELETE FROM playback_history;
      DELETE FROM user_likes;
      DELETE FROM playlist_collaborators;
      DELETE FROM playlist_tracks;
      DELETE FROM playlists;
      DELETE FROM user_preferences;
      DELETE FROM tracks;
      DELETE FROM albums;
      DELETE FROM artists;
      DELETE FROM users;
    `);
  } else if (needsUpgrade) {
    db.exec(`
      DELETE FROM playlist_tracks;
      DELETE FROM tracks;
      DELETE FROM albums;
      DELETE FROM artists;
    `);
  }

  const insertUser = db.prepare(`
    INSERT OR IGNORE INTO users (id, email, username, display_name, password_hash, subscription, role)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);
  insertUser.run(DEMO_USER_ID, 'demo@wowmusic.app', 'sunil', 'Sunil Demo', hashPassword('Password123!'), 'lossless', 'admin');
  insertUser.run(COLLAB_USER_ID, 'aria@wowmusic.app', 'aria', 'Aria Patel', hashPassword('Password123!'), 'plus', 'listener');

  const insertArtist = db.prepare(`
    INSERT OR REPLACE INTO artists (id, name, slug, bio, primary_genre, accent_color, monthly_listeners, verified)
    VALUES (?, ?, ?, ?, ?, ?, ?, 1)
  `);
  for (const a of ARTISTS) {
    insertArtist.run(a.id, a.name, a.slug, a.bio, a.primary_genre, a.accent_color, a.monthly_listeners);
  }

  const insertAlbum = db.prepare(`
    INSERT OR REPLACE INTO albums (id, artist_id, title, release_date, album_type, genre, language, dominant_color, secondary_color, art_seed)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  for (const al of ALBUMS) {
    insertAlbum.run(al.id, al.artist_id, al.title, al.release_date, al.album_type, al.genre, al.language, al.dominant_color, al.secondary_color, al.art_seed);
  }

  const insertTrack = db.prepare(`
    INSERT OR REPLACE INTO tracks (id, album_id, artist_id, title, track_number, duration_ms, genre, mood, language, bpm, musical_key, synth_style, explicit, play_count)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)
  `);
  for (const t of TRACKS) {
    insertTrack.run(t.id, t.album_id, t.artist_id, t.title, t.track_number, t.duration_ms, t.genre, t.mood, t.language, t.bpm, t.musical_key, t.synth_style, t.play_count);
  }

  const insertPrefs = db.prepare(`
    INSERT OR IGNORE INTO user_preferences
    (user_id, theme_mode, dynamic_accent, accent_override, card_density, audio_quality, download_quality, crossfade_seconds, gapless_playback, normalize_volume, eq_preset, eq_bands, preferred_languages, home_layout)
    VALUES (?, 'dark', 1, '#1DB954', 'comfortable', 'high', 'high', 4, 1, 1, 'flat', '[0,0,0,0,0]', '[]', ?)
  `);
  insertPrefs.run(DEMO_USER_ID, JSON.stringify(DEFAULT_HOME_LAYOUT));
  insertPrefs.run(COLLAB_USER_ID, JSON.stringify(DEFAULT_HOME_LAYOUT));

  const insertPlaylist = db.prepare(`
    INSERT OR REPLACE INTO playlists (id, owner_id, title, description, accent_color, is_public, is_collaborative, is_smart, smart_rules)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  insertPlaylist.run(
    'pl-world-mix',
    DEMO_USER_ID,
    'All-Language Roadtrip',
    'Hindi, Punjabi, English, Korean, Spanish & more in one queue.',
    '#FF6B35',
    1,
    1,
    0,
    null,
  );
  insertPlaylist.run(
    'pl-smart-desi',
    DEMO_USER_ID,
    'Smart South Asian Hits',
    'Auto-collected Hindi, Nepali, Punjabi, Tamil, Telugu, Bengali, Marathi & Malayalam.',
    '#F59E0B',
    1,
    0,
    1,
    JSON.stringify({
      match: 'any',
      rules: [
        { field: 'language', op: 'eq', value: 'Hindi' },
        { field: 'language', op: 'eq', value: 'Nepali' },
        { field: 'language', op: 'eq', value: 'Punjabi' },
        { field: 'language', op: 'eq', value: 'Tamil' },
        { field: 'language', op: 'eq', value: 'Telugu' },
        { field: 'language', op: 'eq', value: 'Bengali' },
        { field: 'language', op: 'eq', value: 'Marathi' },
        { field: 'language', op: 'eq', value: 'Malayalam' },
      ],
      sort: 'play_count_desc',
      limit: 30,
    }),
  );
  insertPlaylist.run(
    'pl-smart-global',
    DEMO_USER_ID,
    'Smart Global Waves',
    'Korean, Spanish, Japanese, French, Arabic & Portuguese picks.',
    '#A855F7',
    1,
    0,
    1,
    JSON.stringify({
      match: 'any',
      rules: [
        { field: 'language', op: 'eq', value: 'Korean' },
        { field: 'language', op: 'eq', value: 'Spanish' },
        { field: 'language', op: 'eq', value: 'Japanese' },
        { field: 'language', op: 'eq', value: 'French' },
        { field: 'language', op: 'eq', value: 'Arabic' },
        { field: 'language', op: 'eq', value: 'Portuguese' },
      ],
      sort: 'play_count_desc',
      limit: 25,
    }),
  );
  insertPlaylist.run(
    'pl-smart-focus',
    DEMO_USER_ID,
    'Smart Focus Flow',
    'Auto-populated Focus mood tracks across every language.',
    '#10B981',
    1,
    0,
    1,
    JSON.stringify({ match: 'all', rules: [{ field: 'mood', op: 'eq', value: 'Focus' }], sort: 'play_count_desc', limit: 20 }),
  );
  insertPlaylist.run(
    'pl-smart-workout',
    DEMO_USER_ID,
    'Smart High-BPM Workout',
    'Tracks at 120+ BPM across Punjabi, Telugu, Spanish, Korean & English.',
    '#00C9FF',
    1,
    0,
    1,
    JSON.stringify({ match: 'all', rules: [{ field: 'bpm', op: 'gte', value: 120 }], sort: 'bpm_desc', limit: 20 }),
  );

  const insertPt = db.prepare(`
    INSERT OR IGNORE INTO playlist_tracks (playlist_id, track_id, added_by, position)
    VALUES (?, ?, ?, ?)
  `);
  insertPt.run('pl-world-mix', 'trk-hi-1', DEMO_USER_ID, 0);
  insertPt.run('pl-world-mix', 'trk-pa-1', COLLAB_USER_ID, 1);
  insertPt.run('pl-world-mix', 'trk-ko-1', DEMO_USER_ID, 2);
  insertPt.run('pl-world-mix', 'trk-es-1', COLLAB_USER_ID, 3);
  insertPt.run('pl-world-mix', 'trk-ta-1', DEMO_USER_ID, 4);
  insertPt.run('pl-world-mix', 'trk-ja-1', COLLAB_USER_ID, 5);
  insertPt.run('pl-world-mix', 'trk-01', DEMO_USER_ID, 6);

  db.prepare(`
    INSERT OR IGNORE INTO playlist_collaborators (playlist_id, user_id, role)
    VALUES ('pl-world-mix', ?, 'editor')
  `).run(COLLAB_USER_ID);

  const insertLike = db.prepare('INSERT OR IGNORE INTO user_likes (user_id, track_id) VALUES (?, ?)');
  ['trk-hi-1', 'trk-pa-1', 'trk-ko-1', 'trk-01', 'trk-ta-1'].forEach((tid) => insertLike.run(DEMO_USER_ID, tid));

  if (!needsUpgrade) {
    const insertHist = db.prepare(`
      INSERT INTO playback_history (user_id, track_id, listened_ms, completed, skipped, source_context, quality_tier, played_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, datetime('now', ?))
    `);
    insertHist.run(DEMO_USER_ID, 'trk-hi-1', 33000, 1, 0, 'home', 'high', '-35 minutes');
    insertHist.run(DEMO_USER_ID, 'trk-ko-1', 29000, 1, 0, 'playlist', 'lossless', '-25 minutes');
    insertHist.run(DEMO_USER_ID, 'trk-pa-1', 29000, 1, 0, 'home', 'high', '-18 minutes');
    insertHist.run(DEMO_USER_ID, 'trk-es-1', 28000, 1, 0, 'search', 'normal', '-10 minutes');
    insertHist.run(DEMO_USER_ID, 'trk-01', 31000, 1, 0, 'home', 'high', '-4 minutes');
  } else {
    db.prepare('UPDATE user_preferences SET home_layout = ? WHERE user_id = ?')
      .run(JSON.stringify(DEFAULT_HOME_LAYOUT), DEMO_USER_ID);
  }

  db.prepare(`
    INSERT OR REPLACE INTO playback_sessions
    (user_id, track_id, position_ms, is_playing, shuffle, repeat_mode, volume, queue_track_ids, active_device)
    VALUES (?, 'trk-hi-1', 0, 0, 0, 'off', 0.82, ?, 'web-player')
  `).run(DEMO_USER_ID, JSON.stringify(['trk-hi-1', 'trk-pa-1', 'trk-ko-1', 'trk-es-1', 'trk-ta-1', 'trk-ja-1', 'trk-01']));

  return true;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const force = process.argv.includes('--force');
  const db = getDb();
  const didSeed = seedDatabase(db, { force });
  console.log(didSeed ? 'Seeded Wow Music 15-language SQLite database (including Nepali).' : 'Database already seeded (pass --force to reset).');
  closeDb();
}
