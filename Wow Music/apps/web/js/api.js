const TOKEN_KEY = 'wow_music_token';
const DEVICE_KEY = 'wow_music_device_id';

export function getDeviceId() {
  let id = localStorage.getItem(DEVICE_KEY);
  if (!id) {
    id = `web-${Math.random().toString(36).slice(2, 10)}`;
    localStorage.setItem(DEVICE_KEY, id);
  }
  return id;
}

export function getToken() {
  return localStorage.getItem(TOKEN_KEY) || '';
}

export function setToken(token) {
  if (token) localStorage.setItem(TOKEN_KEY, token);
  else localStorage.removeItem(TOKEN_KEY);
}

async function request(path, options = {}) {
  const token = getToken();
  const headers = {
    ...(options.body ? { 'Content-Type': 'application/json' } : {}),
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...(options.headers || {}),
  };
  const res = await fetch(path, {
    method: options.method || 'GET',
    headers,
    body: options.body ? JSON.stringify(options.body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || `HTTP ${res.status}`);
    err.status = res.status;
    throw err;
  }
  return data;
}

export const api = {
  health: () => request('/api/health'),
  login: (email, password) => request('/api/auth/login', { method: 'POST', body: { email, password } }),
  register: (email, password, displayName) => request('/api/auth/register', { method: 'POST', body: { email, password, displayName } }),
  getOtpStatus: () => request('/api/auth/otp/status'),
  saveOtpConfig: (payload) => request('/api/auth/otp/config', { method: 'POST', body: payload }),
  requestOtp: (identifier, channel) => request('/api/auth/otp/request', { method: 'POST', body: { identifier, channel } }),
  verifyOtp: (identifier, code, displayName = '') => request('/api/auth/otp/verify', { method: 'POST', body: { identifier, code, displayName } }),
  me: () => request('/api/auth/me'),

  getFeed: () => request('/api/feed/home'),
  getLanguages: () => request('/api/languages'),
  getSingers: ({ language = '', country = '', q = '' } = {}) => {
    const params = new URLSearchParams();
    if (language) params.set('language', language);
    if (country) params.set('country', country);
    if (q) params.set('q', q);
    return request(`/api/singers?${params.toString()}`);
  },
  getTracks: (language = '') => request(language ? `/api/tracks?language=${encodeURIComponent(language)}` : '/api/tracks'),
  getYouTubeStatus: () => request('/api/youtube/status'),
  saveYouTubeKey: (apiKey) => request('/api/youtube/config', { method: 'POST', body: { apiKey } }),
  searchYouTube: (q, limit = 12) => request(`/api/youtube/search?q=${encodeURIComponent(q)}&limit=${limit}`),
  getTrendingFullSongs: (time = 'week', limit = 12) => request(`/api/full/trending?time=${encodeURIComponent(time)}&limit=${limit}`),
  getLiveCharts: (country = 'in', limit = 12) => request(`/api/online/new?country=${encodeURIComponent(country)}&limit=${limit}`),
  searchFullSongs: ({ q = '', language = '', limit = 24 } = {}) => {
    const params = new URLSearchParams();
    if (q) params.set('q', q);
    if (language) params.set('language', language);
    params.set('limit', String(limit));
    return request(`/api/full/search?${params.toString()}`);
  },
  searchOnline: ({ q = '', language = '', limit = 24 } = {}) => {
    const params = new URLSearchParams();
    if (q) params.set('q', q);
    if (language) params.set('language', language);
    params.set('limit', String(limit));
    return request(`/api/online/search?${params.toString()}`);
  },
  uploadTrack: async ({ file, title, artistName, language, genre, mood }) => {
    const token = getToken();
    const res = await fetch('/api/uploads/track', {
      method: 'POST',
      headers: {
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        'Content-Type': file.type || 'application/octet-stream',
        'X-File-Name': encodeURIComponent(file.name || 'song.mp3'),
        'X-Track-Title': encodeURIComponent(title),
        'X-Track-Artist': encodeURIComponent(artistName || 'Uploaded Artist'),
        'X-Track-Language': encodeURIComponent(language || 'Hindi'),
        'X-Track-Genre': encodeURIComponent(genre || 'Vocal Song'),
        'X-Track-Mood': encodeURIComponent(mood || 'Chill'),
      },
      body: file,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `Upload failed (${res.status})`);
    return data;
  },
  search: ({ q = '', genre = '', mood = '', language = '' } = {}) => {
    const params = new URLSearchParams();
    if (q) params.set('q', q);
    if (genre) params.set('genre', genre);
    if (mood) params.set('mood', mood);
    if (language) params.set('language', language);
    return request(`/api/search?${params.toString()}`);
  },
  getArtistRadio: (artistId) => request(`/api/artists/${encodeURIComponent(artistId)}/radio`),
  toggleLike: (trackId) => request(`/api/tracks/${encodeURIComponent(trackId)}/like`, { method: 'POST' }),

  getPreferences: () => request('/api/preferences'),
  updatePreferences: (patch) => request('/api/preferences', {
    method: 'PATCH',
    body: { ...patch, deviceId: getDeviceId() },
  }),

  getPlaylists: () => request('/api/playlists'),
  createPlaylist: (payload) => request('/api/playlists', { method: 'POST', body: payload }),
  deletePlaylist: (id) => request(`/api/playlists/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  addTrackToPlaylist: (playlistId, trackId) => request(`/api/playlists/${encodeURIComponent(playlistId)}/tracks`, {
    method: 'POST', body: { trackId },
  }),
  removeTrackFromPlaylist: (playlistId, trackId) => request(`/api/playlists/${encodeURIComponent(playlistId)}/tracks/${encodeURIComponent(trackId)}`, {
    method: 'DELETE',
  }),
  reorderPlaylist: (playlistId, trackIds) => request(`/api/playlists/${encodeURIComponent(playlistId)}/reorder`, {
    method: 'PATCH', body: { trackIds },
  }),
  inviteCollaborator: (playlistId, email) => request(`/api/playlists/${encodeURIComponent(playlistId)}/collaborators`, {
    method: 'POST', body: { email, role: 'editor' },
  }),

  recordHistory: (payload) => request('/api/playback/history', {
    method: 'POST',
    body: { ...payload, deviceId: getDeviceId() },
  }),
  getPlaybackState: () => request('/api/playback/state'),
  savePlaybackState: (state) => request('/api/playback/state', {
    method: 'PUT',
    body: { ...state, activeDevice: getDeviceId() },
  }),

  getOffline: () => request('/api/offline'),
  markOfflineDownloaded: (trackId, qualityTier, sizeBytes) => request(`/api/offline/${encodeURIComponent(trackId)}`, {
    method: 'POST',
    body: { qualityTier, sizeBytes, deviceId: getDeviceId() },
  }),
  removeOfflineDownload: (trackId) => request(`/api/offline/${encodeURIComponent(trackId)}`, {
    method: 'DELETE',
  }),

  // Admin dashboard
  getAdminOverview: () => request('/api/admin/overview'),
  getAdminUsers: () => request('/api/admin/users'),
  updateAdminUser: (userId, patch) => request(`/api/admin/users/${encodeURIComponent(userId)}`, {
    method: 'PATCH',
    body: patch,
  }),
  deleteAdminUser: (userId) => request(`/api/admin/users/${encodeURIComponent(userId)}`, { method: 'DELETE' }),
  deleteAdminTrack: (trackId) => request(`/api/admin/tracks/${encodeURIComponent(trackId)}`, { method: 'DELETE' }),
};

export function connectSyncStream(onEvent, onStatus) {
  const token = getToken();
  if (!token) {
    onStatus?.('local');
    return () => {};
  }
  const url = `/api/sync/stream?token=${encodeURIComponent(token)}&deviceId=${encodeURIComponent(getDeviceId())}`;
  const es = new EventSource(url);
  es.onopen = () => onStatus?.('live');
  es.onerror = () => onStatus?.('reconnecting');

  ['playback_state', 'preferences_updated', 'like_updated'].forEach((evt) => {
    es.addEventListener(evt, (msg) => {
      try {
        onEvent(evt, JSON.parse(msg.data));
      } catch {
        // Ignore malformed event
      }
    });
  });

  return () => es.close();
}
