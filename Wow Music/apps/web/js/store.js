export const DEFAULT_LAYOUT = [
  { id: 'quick_picks', title: 'Quick Picks', enabled: true, pinned: true },
  { id: 'languages_hub', title: 'Explore by Language', enabled: true, pinned: false },
  { id: 'recently_played', title: 'Recently Played', enabled: true, pinned: false },
  { id: 'mood_mixes', title: 'Mood Mixes', enabled: true, pinned: false },
  { id: 'focus_mix', title: 'Focus Mix', enabled: true, pinned: false },
  { id: 'workout', title: 'Workout', enabled: true, pinned: false },
  { id: 'artist_radio', title: 'Artist Radio', enabled: true, pinned: false },
  { id: 'new_releases', title: 'New Releases', enabled: true, pinned: false },
];

export const DEFAULT_PREFS = {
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
  homeLayout: DEFAULT_LAYOUT,
};

function loadLocalPrefs() {
  try {
    const raw = localStorage.getItem('wow_music_prefs');
    return raw ? { ...DEFAULT_PREFS, ...JSON.parse(raw) } : { ...DEFAULT_PREFS };
  } catch {
    return { ...DEFAULT_PREFS };
  }
}

export const state = {
  view: 'home', // home | search | library | playlist | customize | audio
  activePlaylistId: null,
  user: null,
  syncStatus: 'local', // local | live | reconnecting
  preferences: loadLocalPrefs(),

  feed: { layout: DEFAULT_LAYOUT, sections: [], topGenres: [], languages: [] },
  live: {
    trendingFull: [],
    charts: [],
    chartCountry: 'in',
    loading: false,
    error: '',
  },
  languages: [],
  singers: { list: [], countries: [], languages: [], filterCountry: '', filterLanguage: '', query: '' },
  admin: { overview: null, users: [], loading: false, error: '', trackFilter: '' },
  tracks: [],
  playlists: [],
  offlineDownloads: [],
  offlineBytes: 0,

  search: {
    query: '',
    genre: '',
    mood: '',
    language: '',
    tab: 'youtube', // 'youtube' (in-app full official) | 'full' (Audius full) | 'online' (iTunes 30s) | 'local' (tunes & MP3s)
    results: null,
    ytResults: [],
    ytConfigured: false,
    ytSource: 'none',
    ytLoading: false,
    ytError: '',
    fullResults: [],
    fullLoading: false,
    fullError: '',
    onlineResults: [],
    onlineLoading: false,
    onlineError: '',
  },

  player: {
    currentTrack: null,
    queue: [],
    queueIndex: -1,
    isPlaying: false,
    currentTime: 0,
    duration: 0,
    shuffle: false,
    repeatMode: 'off', // off | all | one
    sourceContext: 'Home Feed',
    playingOffline: false,
    sleepMinutes: 0,
  },
};

export function saveLocalPrefs() {
  try {
    localStorage.setItem('wow_music_prefs', JSON.stringify(state.preferences));
  } catch {
    // Ignore storage quota errors
  }
}

export function formatTime(sec) {
  const s = Math.max(0, Math.floor(Number(sec) || 0));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${r.toString().padStart(2, '0')}`;
}

export function formatBytes(bytes) {
  const n = Number(bytes) || 0;
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(2)} MB`;
}

export function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
