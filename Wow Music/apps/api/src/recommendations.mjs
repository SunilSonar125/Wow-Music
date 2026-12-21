import { safeJsonParse } from './db.mjs';
import { DEFAULT_HOME_LAYOUT, LANGUAGE_META } from './config.mjs';

export function formatTrackRow(row, likedSet = new Set(), downloadedSet = new Set()) {
  return {
    id: row.id,
    albumId: row.album_id,
    albumTitle: row.album_title,
    artistId: row.artist_id,
    artistName: row.artist_name,
    title: row.title,
    trackNumber: row.track_number,
    durationMs: row.duration_ms,
    genre: row.genre,
    mood: row.mood,
    language: row.language || 'English',
    bpm: row.bpm,
    musicalKey: row.musical_key,
    synthStyle: row.synth_style,
    explicit: Boolean(row.explicit),
    playCount: row.play_count,
    sourceType: row.source_type || 'tune',
    hasCustomFile: Boolean(row.file_path),
    dominantColor: row.dominant_color,
    secondaryColor: row.secondary_color,
    artSeed: row.art_seed,
    releaseDate: row.release_date,
    liked: likedSet.has(row.id),
    downloaded: downloadedSet.has(row.id),
    streamUrl: `/api/tracks/${row.id}/stream`,
  };
}

export function fetchAllTracksRaw(db) {
  return db.prepare(`
    SELECT t.*, al.title AS album_title, al.dominant_color, al.secondary_color,
           al.art_seed, al.release_date, ar.name AS artist_name
    FROM tracks t
    JOIN albums al ON al.id = t.album_id
    JOIN artists ar ON ar.id = t.artist_id
    ORDER BY al.release_date DESC, t.track_number ASC
  `).all();
}

export function getUserSignalSets(db, userId) {
  if (!userId) {
    return { likedSet: new Set(), downloadedSet: new Set() };
  }
  const likes = db.prepare('SELECT track_id FROM user_likes WHERE user_id = ?').all(userId);
  const downs = db.prepare("SELECT track_id FROM offline_downloads WHERE user_id = ? AND status = 'completed'").all(userId);
  return {
    likedSet: new Set(likes.map((r) => r.track_id)),
    downloadedSet: new Set(downs.map((r) => r.track_id)),
  };
}

/**
 * Evaluate a Smart Auto-Playlist DSL against the catalog.
 */
export function resolveSmartPlaylistTracks(db, smartRulesRaw, userId) {
  const config = typeof smartRulesRaw === 'string'
    ? safeJsonParse(smartRulesRaw, { match: 'all', rules: [], sort: 'play_count_desc', limit: 25 })
    : (smartRulesRaw || { match: 'all', rules: [], sort: 'play_count_desc', limit: 25 });

  const { likedSet, downloadedSet } = getUserSignalSets(db, userId);
  const allTracks = fetchAllTracksRaw(db).map((r) => formatTrackRow(r, likedSet, downloadedSet));
  const rules = Array.isArray(config.rules) ? config.rules : [];

  const matchesRule = (track, rule) => {
    const { field, op, value } = rule || {};
    const actual = field === 'play_count'
      ? track.playCount
      : field === 'liked'
        ? track.liked
        : track[field];

    switch (op) {
      case 'eq':
        if (typeof actual === 'string' && typeof value === 'string') {
          return actual.toLowerCase() === value.toLowerCase();
        }
        return actual === value;
      case 'contains':
        return String(actual || '').toLowerCase().includes(String(value || '').toLowerCase());
      case 'gte':
        return Number(actual) >= Number(value);
      case 'lte':
        return Number(actual) <= Number(value);
      case 'neq':
        return actual !== value;
      default:
        return true;
    }
  };

  let filtered = allTracks;
  if (rules.length > 0) {
    filtered = allTracks.filter((track) => (
      config.match === 'any'
        ? rules.some((r) => matchesRule(track, r))
        : rules.every((r) => matchesRule(track, r))
    ));
  }

  switch (config.sort) {
    case 'bpm_desc':
      filtered.sort((a, b) => b.bpm - a.bpm);
      break;
    case 'bpm_asc':
      filtered.sort((a, b) => a.bpm - b.bpm);
      break;
    case 'recent':
      filtered.sort((a, b) => String(b.releaseDate).localeCompare(String(a.releaseDate)));
      break;
    case 'play_count_desc':
    default:
      filtered.sort((a, b) => b.playCount - a.playCount);
      break;
  }

  return filtered.slice(0, Math.max(1, Math.min(100, Number(config.limit) || 25)));
}

/**
 * Compute personalized recommendation score per track using likes, completed plays,
 * skips (negative weight), genre/mood affinity, and popularity.
 */
export function buildPersonalizedFeed(db, userId) {
  const { likedSet, downloadedSet } = getUserSignalSets(db, userId);
  const tracks = fetchAllTracksRaw(db).map((r) => formatTrackRow(r, likedSet, downloadedSet));
  const artists = db.prepare('SELECT * FROM artists ORDER BY monthly_listeners DESC').all();

  const genreAffinity = new Map();
  const moodAffinity = new Map();
  const artistAffinity = new Map();
  const skipPenalty = new Map();
  let recentTracks = [];

  if (userId) {
    const historyRows = db.prepare(`
      SELECT h.track_id, h.completed, h.skipped, h.played_at,
             t.genre, t.mood, t.artist_id
      FROM playback_history h
      JOIN tracks t ON t.id = h.track_id
      WHERE h.user_id = ?
      ORDER BY h.played_at DESC
      LIMIT 60
    `).all(userId);

    const seenRecent = new Set();
    const byId = new Map(tracks.map((t) => [t.id, t]));
    for (const h of historyRows) {
      const weight = h.skipped ? -2.0 : (h.completed ? 2.5 : 1.0);
      genreAffinity.set(h.genre, (genreAffinity.get(h.genre) || 0) + weight);
      moodAffinity.set(h.mood, (moodAffinity.get(h.mood) || 0) + weight);
      artistAffinity.set(h.artist_id, (artistAffinity.get(h.artist_id) || 0) + weight);
      if (h.skipped) {
        skipPenalty.set(h.track_id, (skipPenalty.get(h.track_id) || 0) + 1);
      }
      if (!seenRecent.has(h.track_id) && byId.has(h.track_id)) {
        seenRecent.add(h.track_id);
        recentTracks.push(byId.get(h.track_id));
      }
    }

    for (const t of tracks) {
      if (t.liked) {
        genreAffinity.set(t.genre, (genreAffinity.get(t.genre) || 0) + 3.5);
        moodAffinity.set(t.mood, (moodAffinity.get(t.mood) || 0) + 3.0);
        artistAffinity.set(t.artistId, (artistAffinity.get(t.artistId) || 0) + 3.5);
      }
    }
  }

  const prefsRow = userId
    ? db.prepare('SELECT home_layout, preferred_languages FROM user_preferences WHERE user_id = ?').get(userId)
    : null;
  const preferredLanguages = prefsRow
    ? safeJsonParse(prefsRow.preferred_languages, [])
    : [];
  const preferredLangSet = new Set(preferredLanguages.map((l) => String(l).toLowerCase()));

  const scored = tracks.map((t) => {
    const langBoost = preferredLangSet.size > 0 && preferredLangSet.has(t.language.toLowerCase()) ? 50.0 : 0;
    const score =
      langBoost +
      (genreAffinity.get(t.genre) || 0) * 1.4 +
      (moodAffinity.get(t.mood) || 0) * 1.2 +
      (artistAffinity.get(t.artistId) || 0) * 1.5 +
      (t.liked ? 2.0 : 0) -
      (skipPenalty.get(t.id) || 0) * 3.5 +
      Math.log10((t.playCount || 1) + 1) * 2.0;
    return { ...t, recommendationScore: Number(score.toFixed(2)) };
  }).sort((a, b) => b.recommendationScore - a.recommendationScore);

  const rawLayout = prefsRow ? safeJsonParse(prefsRow.home_layout, DEFAULT_HOME_LAYOUT) : DEFAULT_HOME_LAYOUT;
  // Auto-include languages_hub if missing from older saved layouts
  const hasLangHub = rawLayout.some((s) => s.id === 'languages_hub');
  const fullLayout = hasLangHub
    ? rawLayout
    : [rawLayout[0], { id: 'languages_hub', title: 'Explore by Language', enabled: true, pinned: false }, ...rawLayout.slice(1)];

  // Ensure pinned sections float first while preserving relative order
  const orderedLayout = [
    ...fullLayout.filter((s) => s.pinned),
    ...fullLayout.filter((s) => !s.pinned),
  ];

  const languageStats = buildLanguageSummary(tracks);

  const sectionData = {
    quick_picks: {
      subtitle: preferredLanguages.length
        ? `Prioritizing ${preferredLanguages.join(', ')} + all global picks`
        : 'Tuned across all languages from your likes, plays & skips',
      kind: 'track_grid',
      items: scored.slice(0, 6),
    },
    languages_hub: {
      subtitle: `${languageStats.length} languages in one app — tap any to explore or play`,
      kind: 'language_cards',
      items: languageStats,
    },
    recently_played: {
      subtitle: 'Jump back into your latest sessions',
      kind: 'track_cards',
      items: (recentTracks.length ? recentTracks : tracks.slice(0, 6)).slice(0, 6),
    },
    mood_mixes: {
      subtitle: 'Pick a sonic atmosphere',
      kind: 'mood_cards',
      items: [
        { mood: 'Focus', label: 'Deep Focus', color: '#F59E0B', trackCount: tracks.filter((t) => t.mood === 'Focus').length },
        { mood: 'Workout', label: 'High-Tempo Workout', color: '#00C9FF', trackCount: tracks.filter((t) => t.mood === 'Workout').length },
        { mood: 'Night Drive', label: 'Night Drive', color: '#FF4D79', trackCount: tracks.filter((t) => t.mood === 'Night Drive').length },
        { mood: 'Chill', label: 'Chill & Unwind', color: '#10B981', trackCount: tracks.filter((t) => t.mood === 'Chill').length },
        { mood: 'Energetic', label: 'Pure Energy', color: '#A855F7', trackCount: tracks.filter((t) => t.mood === 'Energetic').length },
        { mood: 'Happy', label: 'Feel Good', color: '#EC4899', trackCount: tracks.filter((t) => t.mood === 'Happy').length },
      ],
    },
    focus_mix: {
      subtitle: 'Zero distractions — Lo-Fi, Acoustic & Ambient',
      kind: 'track_cards',
      items: tracks.filter((t) => t.mood === 'Focus' || t.genre === 'Lo-Fi' || t.genre === 'Ambient').slice(0, 6),
    },
    workout: {
      subtitle: 'High-BPM tracks engineered for momentum',
      kind: 'track_cards',
      items: [...tracks].sort((a, b) => b.bpm - a.bpm).slice(0, 6),
    },
    artist_radio: {
      subtitle: 'Endless stations around your top artists',
      kind: 'artist_cards',
      items: artists.map((a) => ({
        id: a.id,
        name: a.name,
        genre: a.primary_genre,
        accentColor: a.accent_color,
        monthlyListeners: a.monthly_listeners,
        bio: a.bio,
      })),
    },
    new_releases: {
      subtitle: 'Fresh drops from across the catalog',
      kind: 'track_cards',
      items: [...tracks].sort((a, b) => String(b.releaseDate).localeCompare(String(a.releaseDate))).slice(0, 6),
    },
  };

  return {
    layout: orderedLayout,
    preferredLanguages,
    languages: languageStats,
    sections: orderedLayout
      .filter((sec) => sec.enabled && sectionData[sec.id])
      .map((sec) => ({
        id: sec.id,
        title: sec.title,
        pinned: Boolean(sec.pinned),
        ...sectionData[sec.id],
      })),
    topGenres: [...genreAffinity.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 4)
      .map(([genre]) => genre),
  };
}

export function buildLanguageSummary(tracks) {
  const counts = new Map();
  for (const t of tracks) {
    counts.set(t.language, (counts.get(t.language) || 0) + 1);
  }
  const metaMap = new Map(LANGUAGE_META.map((m) => [m.code, m]));
  return [...counts.entries()]
    .map(([code, trackCount]) => {
      const m = metaMap.get(code) || { code, native: code, region: 'Global', color: '#1DB954' };
      return { ...m, trackCount };
    })
    .sort((a, b) => b.trackCount - a.trackCount);
}
