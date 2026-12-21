import { api, connectSyncStream, getToken, setToken } from './api.js';
import { EQ_PRESETS, WowAudioEngine } from './audioEngine.js';
import { applyDynamicThemeForTrack } from './theme.js';
import {
  DEFAULT_LAYOUT,
  escapeHtml,
  formatTime,
  saveLocalPrefs,
  state,
} from './store.js';
import {
  closeModal,
  openModal,
  renderMainContent,
  renderPlayerChrome,
  renderQueueDrawer,
  renderSidebarPlaylists,
  showToast,
} from './ui.js';

let closeSync = () => {};
let lastSyncedAt = 0;
let dragQueueIdx = null;
let dragLayoutIdx = null;
let searchDebounce = null;
let singerDebounce = null;
let trackStartMs = 0;

const engine = new WowAudioEngine({
  onTimeUpdate: ({ currentTime, duration, isPlaying }) => {
    state.player.currentTime = currentTime;
    state.player.duration = duration;
    state.player.isPlaying = isPlaying;

    const frac = duration > 0 ? Math.round((currentTime / duration) * 1000) : 0;
    const seek = document.getElementById('seek-slider');
    const fsSeek = document.getElementById('fs-seek-slider');
    if (seek && document.activeElement !== seek) seek.value = String(frac);
    if (fsSeek && document.activeElement !== fsSeek) fsSeek.value = String(frac);

    const tc = document.getElementById('time-current');
    const tt = document.getElementById('time-total');
    const ftc = document.getElementById('fs-time-current');
    const ftt = document.getElementById('fs-time-total');
    if (tc) tc.textContent = formatTime(currentTime);
    if (tt) tt.textContent = formatTime(duration);
    if (ftc) ftc.textContent = formatTime(currentTime);
    if (ftt) ftt.textContent = formatTime(duration);

    state.player.sleepMinutes = engine.getSleepRemainingMinutes();

    // Throttle real-time playback state sync every 10s while playing
    if (state.user && isPlaying && Date.now() - lastSyncedAt > 10000) {
      pushPlaybackState();
    }
  },
  onPlayStateChange: (playing) => {
    state.player.isPlaying = playing;
    renderPlayerChrome();
    pushPlaybackState();
  },
  onSourceResolved: ({ offline }) => {
    state.player.playingOffline = offline;
    renderPlayerChrome();
  },
  onCrossfadeTrigger: () => {
    playNext({ crossfade: true, completed: true });
  },
  onTrackEnded: () => {
    playNext({ crossfade: false, completed: true });
  },
  onPrev: () => playPrev(),
  onNext: () => playNext({ skipped: true }),
  onSleepTimerDone: () => {
    state.player.sleepMinutes = 0;
    renderPlayerChrome();
    showToast('Sleep timer complete — playback paused.');
  },
  onError: (msg) => showToast(msg),
});

function syncEngineFromPrefs() {
  engine.setEqBands(state.preferences.eqBands || [0, 0, 0, 0, 0]);
  engine.setCrossfade(state.preferences.crossfadeSeconds);
  engine.setGapless(state.preferences.gaplessPlayback);
  engine.setNormalize(state.preferences.normalizeVolume);
  engine.setQuality(state.preferences.audioQuality);
}

async function persistPreferences(patch) {
  state.preferences = { ...state.preferences, ...patch };
  saveLocalPrefs();
  syncEngineFromPrefs();
  await applyDynamicThemeForTrack(state.player.currentTrack, state.preferences);
  renderPlayerChrome();

  if (state.user) {
    try {
      const res = await api.updatePreferences(patch);
      state.preferences = { ...state.preferences, ...res.preferences };
      saveLocalPrefs();
      if (patch.homeLayout || patch.preferredLanguages) {
        state.feed = await api.getFeed();
      }
    } catch (err) {
      showToast(`Preference sync failed: ${err.message}`);
    }
  } else if (patch.homeLayout) {
    // Reorder local preview feed immediately even before login
    const ordered = [
      ...patch.homeLayout.filter((s) => s.pinned),
      ...patch.homeLayout.filter((s) => !s.pinned),
    ];
    const map = new Map((state.feed.sections || []).map((s) => [s.id, s]));
    state.feed.layout = ordered;
    state.feed.sections = ordered.filter((s) => s.enabled && map.has(s.id)).map((s) => ({ ...map.get(s.id), pinned: s.pinned }));
  }
}

async function pushPlaybackState() {
  if (!state.user) return;
  lastSyncedAt = Date.now();
  try {
    await api.savePlaybackState({
      trackId: state.player.currentTrack?.id || null,
      positionMs: Math.round((state.player.currentTime || 0) * 1000),
      isPlaying: state.player.isPlaying,
      shuffle: state.player.shuffle,
      repeatMode: state.player.repeatMode,
      volume: engine.volume,
      queueTrackIds: state.player.queue.map((t) => t.id),
    });
  } catch {
    // Non-fatal
  }
}

async function recordTrackOutcome({ track, completed = false, skipped = false }) {
  if (!state.user || !track) return;
  const listenedMs = Math.max(0, Date.now() - trackStartMs);
  try {
    await api.recordHistory({
      trackId: track.id,
      listenedMs,
      completed,
      skipped,
      sourceContext: state.player.sourceContext,
      qualityTier: state.preferences.audioQuality,
    });
  } catch {
    // Non-fatal
  }
}

async function playTrack(track, { queue = null, context = null, startSeconds = 0, crossfade = false } = {}) {
  if (!track) return;
  if (context) state.player.sourceContext = context;
  if (queue && queue.length) {
    state.player.queue = [...queue];
    state.player.queueIndex = state.player.queue.findIndex((t) => t.id === track.id);
    if (state.player.queueIndex === -1) {
      state.player.queue.unshift(track);
      state.player.queueIndex = 0;
    }
  } else {
    const existingIdx = state.player.queue.findIndex((t) => t.id === track.id);
    if (existingIdx !== -1) {
      state.player.queueIndex = existingIdx;
    } else {
      state.player.queue = [track, ...state.player.queue];
      state.player.queueIndex = 0;
    }
  }

  state.player.currentTrack = track;
  trackStartMs = Date.now();
  // Start audio playback IMMEDIATELY inside the user's click gesture so
  // browsers never block autoplay or stall waiting for album art color sampling!
  const playPromise = engine.loadAndPlay(track, { startSeconds, crossfade });
  renderPlayerChrome();
  renderQueueDrawer();
  if (state.view === 'home' || state.view === 'search' || state.view === 'playlist') {
    renderMainContent();
  }
  applyDynamicThemeForTrack(track, state.preferences).catch(() => {});
  await playPromise;
  pushPlaybackState();
}

function playNext({ crossfade = false, completed = false, skipped = false } = {}) {
  const prev = state.player.currentTrack;
  if (prev && (completed || skipped)) {
    recordTrackOutcome({ track: prev, completed, skipped });
  }
  const q = state.player.queue;
  if (!q.length) return;

  if (state.player.repeatMode === 'one' && completed) {
    playTrack(prev, { startSeconds: 0, crossfade: false });
    return;
  }

  let nextIdx;
  if (state.player.shuffle && q.length > 1) {
    do {
      nextIdx = Math.floor(Math.random() * q.length);
    } while (nextIdx === state.player.queueIndex);
  } else {
    nextIdx = state.player.queueIndex + 1;
    if (nextIdx >= q.length) {
      if (state.player.repeatMode === 'all') nextIdx = 0;
      else {
        engine.pause();
        return;
      }
    }
  }
  state.player.queueIndex = nextIdx;
  playTrack(q[nextIdx], { crossfade });
}

function playPrev() {
  if (state.player.currentTime > 3) {
    engine.seekToSeconds(0);
    return;
  }
  const q = state.player.queue;
  if (!q.length) return;
  let prevIdx = state.player.queueIndex - 1;
  if (prevIdx < 0) prevIdx = state.player.repeatMode === 'all' ? q.length - 1 : 0;
  state.player.queueIndex = prevIdx;
  playTrack(q[prevIdx]);
}

async function loadAdminData() {
  if (!state.user || state.user.role !== 'admin') return;
  state.admin.loading = true;
  state.admin.error = '';
  if (state.view === 'admin') renderMainContent();
  try {
    const [ov, us] = await Promise.all([api.getAdminOverview(), api.getAdminUsers()]);
    state.admin.overview = ov;
    state.admin.users = us.users || [];
  } catch (err) {
    state.admin.error = err.message;
  } finally {
    state.admin.loading = false;
    if (state.view === 'admin') renderMainContent();
  }
}

async function downloadAdminExport(urlPath) {
  const token = getToken();
  try {
    const res = await fetch(urlPath, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error || `Export failed (${res.status})`);
    }
    const blob = await res.blob();
    const cd = res.headers.get('content-disposition') || '';
    const match = cd.match(/filename="([^"]+)"/);
    const filename = match ? match[1] : urlPath.split('/').pop();
    const objUrl = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = objUrl;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(objUrl), 2000);
    showToast(`Downloaded ${filename}!`);
  } catch (err) {
    showToast(err.message);
  }
}

async function loadSingers() {
  try {
    const res = await api.getSingers({
      country: state.singers.filterCountry,
      language: state.singers.filterLanguage,
      q: state.singers.query,
    });
    state.singers.list = res.singers || [];
    state.singers.countries = res.countries || [];
    state.singers.languages = res.languages || [];
    if (state.view === 'singers') {
      renderMainContent();
      const inp = document.getElementById('singer-search-input');
      if (inp && document.activeElement !== inp && state.singers.query) {
        inp.focus();
        inp.setSelectionRange(inp.value.length, inp.value.length);
      }
    }
  } catch (err) {
    showToast(`Could not load singers: ${err.message}`);
  }
}

async function loadLiveReleases(country = state.live.chartCountry || 'in') {
  state.live.loading = true;
  state.live.chartCountry = country;
  state.live.error = '';
  try {
    const [trendRes, chartRes] = await Promise.allSettled([
      api.getTrendingFullSongs('week', 12),
      api.getLiveCharts(country, 12),
    ]);
    if (trendRes.status === 'fulfilled') {
      state.live.trendingFull = trendRes.value.tracks || [];
      if (trendRes.value.error) state.live.error = trendRes.value.error;
    }
    if (chartRes.status === 'fulfilled') {
      state.live.charts = chartRes.value.tracks || [];
      if (!state.live.charts.length && chartRes.value.error) state.live.error = chartRes.value.error;
    }
  } finally {
    state.live.loading = false;
    if (state.view === 'home') renderMainContent();
  }
}

async function refreshAllData() {
  const [feedRes, tracksRes, plRes, langRes, singerRes] = await Promise.all([
    api.getFeed(),
    api.getTracks(),
    api.getPlaylists(),
    api.getLanguages(),
    api.getSingers(),
  ]);
  state.feed = feedRes;
  state.tracks = tracksRes.tracks || [];
  state.playlists = plRes.playlists || [];
  state.languages = langRes.languages || feedRes.languages || [];
  state.singers.list = singerRes.singers || [];
  state.singers.countries = singerRes.countries || [];
  state.singers.languages = singerRes.languages || [];

  try {
    const ytStatus = await api.getYouTubeStatus();
    state.search.ytConfigured = Boolean(ytStatus.configured);
    state.search.ytSource = ytStatus.source || 'none';
  } catch {
    // Non-fatal
  }

  if (state.user) {
    const offRes = await api.getOffline();
    state.offlineDownloads = offRes.downloads || [];
    state.offlineBytes = offRes.totalBytes || 0;
  } else {
    state.offlineDownloads = [];
    state.offlineBytes = 0;
  }

  if (!state.player.queue.length && state.tracks.length) {
    state.player.queue = state.tracks.slice(0, 6);
    state.player.queueIndex = 0;
    state.player.currentTrack = state.tracks[0];
    engine.setCurrentTrack(state.player.currentTrack);
    applyDynamicThemeForTrack(state.player.currentTrack, state.preferences).catch(() => {});
  }

  renderSidebarPlaylists();
  renderQueueDrawer();
  renderMainContent();
  renderPlayerChrome();
  loadLiveReleases(state.live.chartCountry);
}

function setupSyncListener() {
  closeSync();
  closeSync = connectSyncStream(
    (evt, payload) => {
      if (evt === 'preferences_updated') {
        state.preferences = { ...state.preferences, ...payload };
        saveLocalPrefs();
        syncEngineFromPrefs();
        applyDynamicThemeForTrack(state.player.currentTrack, state.preferences);
        renderPlayerChrome();
        if (state.view === 'customize' || state.view === 'audio') renderMainContent();
        showToast('Preferences synced from another device.');
      } else if (evt === 'playback_state' && payload.trackId) {
        const match = state.tracks.find((t) => t.id === payload.trackId);
        if (match && state.player.currentTrack?.id !== match.id) {
          state.player.currentTrack = match;
          renderPlayerChrome();
          showToast(`Synced active track: ${match.title}`);
        }
      } else if (evt === 'like_updated') {
        const t = state.tracks.find((x) => x.id === payload.trackId);
        if (t) t.liked = payload.liked;
        if (state.player.currentTrack?.id === payload.trackId) state.player.currentTrack.liked = payload.liked;
        renderPlayerChrome();
        if (state.view === 'library' || state.view === 'search') renderMainContent();
      }
    },
    (status) => {
      state.syncStatus = status;
      renderPlayerChrome();
    },
  );
}

function extractYouTubeVideoId(input = '') {
  const s = String(input).trim();
  if (/^[a-zA-Z0-9_-]{11}$/.test(s)) return s;
  try {
    const url = new URL(s);
    if (url.hostname.includes('youtu.be')) {
      const id = url.pathname.replace(/^\//, '').slice(0, 11);
      return /^[a-zA-Z0-9_-]{11}$/.test(id) ? id : '';
    }
    const v = url.searchParams.get('v');
    if (v && /^[a-zA-Z0-9_-]{11}$/.test(v)) return v;
    const match = url.pathname.match(/\/(?:embed|shorts|v)\/([a-zA-Z0-9_-]{11})/);
    return match ? match[1] : '';
  } catch {
    return '';
  }
}

function openYouTubeDock({ videoId, title = 'YouTube Full Song', artistName = 'Official Video' }) {
  if (!/^[a-zA-Z0-9_-]{11}$/.test(videoId || '')) {
    showToast('Invalid YouTube video ID or link.');
    return;
  }
  // Pause local deck so audio never overlaps
  engine.pause();
  const dock = document.getElementById('yt-player-dock');
  const wrap = document.getElementById('yt-dock-frame-wrap');
  const titleEl = document.getElementById('yt-dock-title');
  const subEl = document.getElementById('yt-dock-sub');
  if (!dock || !wrap) return;

  if (titleEl) titleEl.textContent = title;
  if (subEl) subEl.textContent = `${artistName} · Official In-App Full Playback`;
  wrap.innerHTML = `<iframe src="https://www.youtube-nocookie.com/embed/${videoId}?autoplay=1&rel=0&modestbranding=1" title="${escapeHtml(title)}" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture" allowfullscreen></iframe>`;
  dock.classList.remove('hidden', 'minimized');
}

function closeYouTubeDock() {
  const dock = document.getElementById('yt-player-dock');
  const wrap = document.getElementById('yt-dock-frame-wrap');
  if (wrap) wrap.innerHTML = '';
  dock?.classList.add('hidden');
}

function openYouTubeKeyModal() {
  openModal(`
    <h3>🔑 Free YouTube Data API v3 Key</h3>
    <p class="muted small">Stored locally only in <code>data/youtube-config.json</code>. Lets you search &amp; play FULL 3–5+ min official songs right inside Wow Music.</p>
    <ol class="small muted" style="padding-left:18px;line-height:1.7">
      <li>Open <strong>console.cloud.google.com</strong> (free Google account)</li>
      <li>Enable <strong>YouTube Data API v3</strong></li>
      <li>Create Credentials → <strong>API Key</strong> and paste below</li>
    </ol>
    <div class="form-group">
      <label for="yt-api-key-input">YouTube API Key</label>
      <input id="yt-api-key-input" class="text-input" type="password" placeholder="AIzaSy..." />
    </div>
    <div class="modal-actions" style="justify-content:space-between;flex-wrap:wrap">
      ${state.search.ytConfigured ? '<button class="btn-danger" id="btn-yt-clear-key">Remove Key</button>' : '<span></span>'}
      <div style="display:flex;gap:8px">
        <button class="btn-secondary" data-close-modal>Cancel</button>
        <button class="btn-primary" id="btn-yt-save-key">Save Key</button>
      </div>
    </div>
  `);
}

async function runSearch() {
  if (state.search.tab === 'youtube') {
    state.search.ytLoading = true;
    state.search.ytError = '';
    renderMainContent();
    try {
      const status = await api.getYouTubeStatus();
      state.search.ytConfigured = Boolean(status.configured);
      state.search.ytSource = status.source || 'none';
      if (state.search.ytConfigured) {
        const q = state.search.query.trim() || (state.search.language ? `${state.search.language} official songs` : 'latest hindi songs official');
        const res = await api.searchYouTube(q, 12);
        state.search.ytResults = res.tracks || [];
        state.search.ytError = res.error || '';
      } else {
        state.search.ytResults = [];
      }
    } catch (err) {
      state.search.ytResults = [];
      state.search.ytError = err.message;
    } finally {
      state.search.ytLoading = false;
      renderMainContent();
      const inp = document.getElementById('search-input');
      if (inp && state.view === 'search') {
        inp.focus();
        inp.setSelectionRange(inp.value.length, inp.value.length);
      }
    }
    return;
  }

  if (state.search.tab === 'full') {
    state.search.fullLoading = true;
    state.search.fullError = '';
    renderMainContent();
    try {
      const res = await api.searchFullSongs({
        q: state.search.query,
        language: state.search.language,
      });
      state.search.fullResults = res.tracks || [];
      state.search.fullError = res.error || '';
    } catch (err) {
      state.search.fullResults = [];
      state.search.fullError = err.message;
    } finally {
      state.search.fullLoading = false;
      renderMainContent();
      const inp = document.getElementById('search-input');
      if (inp && state.view === 'search') {
        inp.focus();
        inp.setSelectionRange(inp.value.length, inp.value.length);
      }
    }
    return;
  }

  if (state.search.tab === 'online') {
    state.search.onlineLoading = true;
    state.search.onlineError = '';
    renderMainContent();
    try {
      const res = await api.searchOnline({
        q: state.search.query,
        language: state.search.language,
      });
      state.search.onlineResults = res.tracks || [];
      state.search.onlineError = res.error || '';
    } catch (err) {
      state.search.onlineResults = [];
      state.search.onlineError = err.message;
    } finally {
      state.search.onlineLoading = false;
      renderMainContent();
      const inp = document.getElementById('search-input');
      if (inp && state.view === 'search') {
        inp.focus();
        const len = inp.value.length;
        inp.setSelectionRange(len, len);
      }
    }
    return;
  }

  try {
    state.search.results = await api.search({
      q: state.search.query,
      genre: state.search.genre,
      mood: state.search.mood,
      language: state.search.language,
    });
    renderMainContent();
    const inp = document.getElementById('search-input');
    if (inp && state.view === 'search') {
      inp.focus();
      const len = inp.value.length;
      inp.setSelectionRange(len, len);
    }
  } catch (err) {
    showToast(`Search failed: ${err.message}`);
  }
}

function openUploadSongModal() {
  const langs = (state.languages || []).map((l) => l.code);
  const langList = langs.length ? langs : ['Hindi', 'Nepali', 'Punjabi', 'Tamil', 'Telugu', 'English', 'Korean', 'Spanish'];
  openModal(`
    <h3>Upload Your Full Real Song</h3>
    <p class="muted small">Upload an MP3, M4A, WAV, or OGG file from your device. Plays full-length with 5-band EQ, crossfade &amp; playlists!</p>
    <div class="form-group">
      <label for="upl-file">Audio File(s) — select one or multiple MP3/M4A/WAV/OGG files (max 25 MB each)</label>
      <input id="upl-file" class="text-input" type="file" multiple accept="audio/*,.mp3,.m4a,.wav,.ogg,.flac" />
    </div>
    <div class="form-group">
      <label for="upl-title">Song Title (auto-filled from filenames if uploading multiple)</label>
      <input id="upl-title" class="text-input" placeholder="e.g., Kesariya" />
    </div>
    <div class="form-group">
      <label for="upl-artist">Artist Name</label>
      <input id="upl-artist" class="text-input" placeholder="e.g., Arijit Singh" />
    </div>
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">
      <div class="form-group">
        <label for="upl-lang">Language</label>
        <select id="upl-lang" class="select-input">
          ${langList.map((l) => `<option value="${escapeHtml(l)}">${escapeHtml(l)}</option>`).join('')}
        </select>
      </div>
      <div class="form-group">
        <label for="upl-mood">Mood</label>
        <select id="upl-mood" class="select-input">
          ${['Chill', 'Focus', 'Workout', 'Night Drive', 'Happy', 'Energetic'].map((m) => `<option value="${m}">${m}</option>`).join('')}
        </select>
      </div>
    </div>
    <div class="modal-actions">
      <button class="btn-secondary" data-close-modal>Cancel</button>
      <button class="btn-primary" id="btn-submit-upload">Upload &amp; Play</button>
    </div>
  `);
}

async function toggleLikeTrack(trackId) {
  if (!state.user) return openAuthModal();
  try {
    const { liked } = await api.toggleLike(trackId);
    state.tracks.forEach((t) => { if (t.id === trackId) t.liked = liked; });
    state.playlists.forEach((pl) => pl.tracks.forEach((t) => { if (t.id === trackId) t.liked = liked; }));
    (state.feed.sections || []).forEach((s) => {
      s.items.forEach((item) => { if (item.id === trackId) item.liked = liked; });
    });
    if (state.player.currentTrack?.id === trackId) state.player.currentTrack.liked = liked;
    if (state.search.results) state.search.results.tracks.forEach((t) => { if (t.id === trackId) t.liked = liked; });
    renderPlayerChrome();
    renderMainContent();
    showToast(liked ? 'Added to Liked Tracks' : 'Removed from Liked Tracks');
  } catch (err) {
    showToast(err.message);
  }
}

async function toggleOfflineDownload(trackId) {
  if (!state.user) return openAuthModal();
  const track = state.tracks.find((t) => t.id === trackId);
  if (!track) return;
  try {
    if (track.downloaded) {
      await engine.removeOfflineCache(trackId);
      await api.removeOfflineDownload(trackId);
      track.downloaded = false;
      showToast(`Removed offline cache for ${track.title}`);
    } else {
      showToast(`Caching ${track.title} for offline playback...`);
      const sizeBytes = await engine.cacheTrackOffline(track, state.preferences.downloadQuality);
      await api.markOfflineDownloaded(trackId, state.preferences.downloadQuality, sizeBytes);
      track.downloaded = true;
      showToast(`Saved offline: ${track.title}`);
    }
    const offRes = await api.getOffline();
    state.offlineDownloads = offRes.downloads || [];
    state.offlineBytes = offRes.totalBytes || 0;
    if (state.player.currentTrack?.id === trackId) state.player.currentTrack.downloaded = track.downloaded;
    renderPlayerChrome();
    renderMainContent();
  } catch (err) {
    showToast(`Offline cache error: ${err.message}`);
  }
}

let otpFlow = { tab: 'otp', identifier: '', channel: '', sent: false, devOtp: '', cooldown: 0, timer: null };

function stopOtpCountdown() {
  if (otpFlow.timer) {
    clearInterval(otpFlow.timer);
    otpFlow.timer = null;
  }
}

function startOtpCountdown(seconds = 30) {
  stopOtpCountdown();
  otpFlow.cooldown = seconds;
  otpFlow.timer = setInterval(() => {
    otpFlow.cooldown = Math.max(0, otpFlow.cooldown - 1);
    const btn = document.getElementById('btn-otp-send');
    if (btn) {
      btn.disabled = otpFlow.cooldown > 0;
      btn.textContent = otpFlow.cooldown > 0 ? `Resend in ${otpFlow.cooldown}s` : 'Resend OTP';
    }
    if (otpFlow.cooldown === 0) stopOtpCountdown();
  }, 1000);
}

function openAuthModal(activeTab = otpFlow.tab || 'otp') {
  if (state.user) {
    openModal(`
      <h3>${escapeHtml(state.user.displayName)}</h3>
      <p class="muted small">${escapeHtml(state.user.phone || state.user.email)} · ${escapeHtml(state.user.subscription.toUpperCase())} tier</p>
      <div class="setting-row"><span>Auth Method</span><span class="tag">${escapeHtml(state.user.authProvider || 'local')}</span></div>
      <div class="setting-row"><span>Sync Status</span><span class="tag accent">${escapeHtml(state.syncStatus.toUpperCase())}</span></div>
      <div class="setting-row"><span>Offline Tracks</span><span>${state.offlineDownloads.length} saved</span></div>
      <div class="modal-actions">
        <button class="btn-secondary" data-close-modal>Close</button>
        <button class="btn-danger" id="btn-logout">Sign Out</button>
      </div>
    `);
    return;
  }

  otpFlow.tab = activeTab;
  const isOtp = activeTab === 'otp';

  openModal(`
    <h3>Sign in to Wow Music</h3>
    <p class="muted small">Login with Email / Phone OTP or password to sync themes, EQ, playlists &amp; likes.</p>
    <div style="display:flex;gap:8px;margin:12px 0">
      <button class="chip-btn ${isOtp ? 'active' : ''}" data-auth-tab="otp">📱 Email / Phone OTP</button>
      <button class="chip-btn ${!isOtp ? 'active' : ''}" data-auth-tab="password">🔑 Password</button>
    </div>

    ${isOtp ? `
      <div class="form-group">
        <label for="otp-identifier">Email Address or Phone Number</label>
        <input id="otp-identifier" class="text-input" placeholder="you@gmail.com or +919876543210 / +97798..." value="${escapeHtml(otpFlow.identifier)}" />
      </div>
      <div style="display:flex;gap:8px;align-items:center;margin:8px 0">
        <button class="btn-primary-sm" id="btn-otp-send" ${otpFlow.cooldown > 0 ? 'disabled' : ''}>${otpFlow.cooldown > 0 ? `Resend in ${otpFlow.cooldown}s` : (otpFlow.sent ? 'Resend OTP' : 'Send OTP')}</button>
        <span class="xs muted">${otpFlow.sent ? `Sent via ${otpFlow.channel.toUpperCase()}` : '6-digit code · valid 5 min'}</span>
      </div>
      ${otpFlow.devOtp ? `
        <div class="panel" style="padding:10px 12px;margin:10px 0;border-color:var(--accent-border);background:var(--accent-soft)">
          <span class="xs" style="color:var(--accent)">LOCAL DEV MODE (no SMS/Email key set)</span>
          <div style="font-size:1.15rem;font-weight:800;letter-spacing:4px;margin-top:2px">${escapeHtml(otpFlow.devOtp)}</div>
        </div>
      ` : ''}
      ${otpFlow.sent ? `
        <div class="form-group">
          <label for="otp-code">Enter 6-Digit OTP</label>
          <input id="otp-code" class="text-input" inputmode="numeric" maxlength="6" placeholder="123456" style="letter-spacing:5px;font-weight:700;font-size:1.05rem" />
        </div>
        <div class="form-group">
          <label for="otp-name">Your Name (for new accounts)</label>
          <input id="otp-name" class="text-input" placeholder="Optional" />
        </div>
      ` : ''}
      <div class="modal-actions" style="justify-content:space-between;flex-wrap:wrap">
        <button class="chip-btn" id="btn-open-otp-config">⚙ Real Email / SMS Setup</button>
        <div style="display:flex;gap:8px">
          <button class="btn-secondary" data-close-modal>Cancel</button>
          ${otpFlow.sent ? '<button class="btn-primary" id="btn-otp-verify">Verify &amp; Sign In</button>' : ''}
        </div>
      </div>
    ` : `
      <div class="form-group">
        <label for="auth-email">Email</label>
        <input id="auth-email" class="text-input" type="email" value="demo@wowmusic.app" />
      </div>
      <div class="form-group">
        <label for="auth-password">Password</label>
        <input id="auth-password" class="text-input" type="password" value="Password123!" />
      </div>
      <div class="form-group">
        <label for="auth-name">Display Name (for new accounts)</label>
        <input id="auth-name" class="text-input" type="text" placeholder="Optional on login" />
      </div>
      <div class="modal-actions" style="justify-content:space-between;flex-wrap:wrap">
        <button class="btn-secondary" id="btn-auth-register">Create Account</button>
        <div style="display:flex;gap:8px">
          <button class="btn-secondary" data-close-modal>Cancel</button>
          <button class="btn-primary" id="btn-auth-login">Sign In</button>
        </div>
      </div>
    `}
  `);
}

function openCreatePlaylistModal(isSmart = false) {
  if (!state.user) return openAuthModal();
  openModal(`
    <h3>${isSmart ? 'Create Smart Auto-Playlist' : 'Create Playlist'}</h3>
    <p class="muted small">${isSmart ? 'Automatically matches tracks using rules on mood, genre, BPM, or play count.' : 'Make it collaborative to invite friends to add & reorder tracks.'}</p>
    <div class="form-group">
      <label>Title</label>
      <input id="pl-title" class="text-input" placeholder="${isSmart ? 'e.g., High Energy Coding' : 'e.g., Weekend Roadtrip'}" />
    </div>
    <div class="form-group">
      <label>Description</label>
      <input id="pl-desc" class="text-input" placeholder="Optional subtitle" />
    </div>
    ${isSmart ? `
      <div class="form-group">
        <label>Match Rule</label>
        <div style="display:grid;grid-template-columns:1fr 80px 1fr;gap:8px">
          <select id="smart-field" class="select-input">
            <option value="language">Language</option>
            <option value="mood">Mood</option>
            <option value="genre">Genre</option>
            <option value="bpm">BPM</option>
            <option value="play_count">Play Count</option>
          </select>
          <select id="smart-op" class="select-input">
            <option value="eq">=</option>
            <option value="gte">≥</option>
            <option value="lte">≤</option>
          </select>
          <input id="smart-val" class="text-input" value="Hindi" placeholder="Value (e.g. Hindi, Korean)" />
        </div>
      </div>
    ` : `
      <div class="setting-row">
        <span>Collaborative Playlist</span>
        <label class="switch"><input id="pl-collab" type="checkbox" /><span class="slider-toggle"></span></label>
      </div>
    `}
    <div class="modal-actions">
      <button class="btn-secondary" data-close-modal>Cancel</button>
      <button class="btn-primary" id="btn-submit-playlist" data-smart="${isSmart ? '1' : '0'}">Create</button>
    </div>
  `);
}

function openAddToPlaylistModal(trackId) {
  if (!state.user) return openAuthModal();
  const manual = state.playlists.filter((p) => !p.isSmart);
  openModal(`
    <h3>Add to Playlist</h3>
    <p class="muted small">Choose a playlist for this track.</p>
    <div style="display:flex;flex-direction:column;gap:8px;margin-top:12px">
      ${manual.map((p) => `
        <button class="quick-tile" data-confirm-add-pl="${escapeHtml(p.id)}|${escapeHtml(trackId)}">
          <span class="pl-dot" style="background:${escapeHtml(p.accentColor)};width:14px;height:14px"></span>
          <div class="quick-tile-info">
            <div class="quick-tile-title">${escapeHtml(p.title)}</div>
            <div class="quick-tile-sub">${p.trackCount} tracks ${p.isCollaborative ? '· Collaborative' : ''}</div>
          </div>
          <span>+</span>
        </button>
      `).join('') || '<div class="muted small">Create a standard playlist first.</div>'}
    </div>
    <div class="modal-actions"><button class="btn-secondary" data-close-modal>Close</button></div>
  `);
}

function startVisualizer() {
  const canvas = document.getElementById('visualizer-canvas');
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  const draw = () => {
    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);
    const data = engine.getFrequencyData();
    const accent = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || '#1DB954';
    const bars = 36;
    const gap = 4;
    const barW = (w - gap * (bars - 1)) / bars;

    for (let i = 0; i < bars; i += 1) {
      const v = data ? data[Math.min(i, data.length - 1)] / 255 : (state.player.isPlaying ? 0.3 : 0.08);
      const bh = Math.max(4, v * (h - 10));
      ctx.fillStyle = accent;
      ctx.globalAlpha = 0.35 + v * 0.65;
      const x = i * (barW + gap);
      const y = h - bh;
      ctx.beginPath();
      ctx.roundRect(x, y, barW, bh, 4);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    requestAnimationFrame(draw);
  };
  requestAnimationFrame(draw);
}

function bindEvents() {
  document.addEventListener('click', async (e) => {
    const target = e.target;

    // Navigation
    const navBtn = target.closest('[data-view], [data-nav-view]');
    if (navBtn) {
      state.view = navBtn.dataset.view || navBtn.dataset.navView;
      renderMainContent();
      renderPlayerChrome();
      if (state.view === 'search' && !state.search.results) runSearch();
      if (state.view === 'singers' && !state.singers.list.length) loadSingers();
      if (state.view === 'admin') loadAdminData();
      return;
    }

    // Admin Dashboard actions
    if (target.closest('#btn-admin-signin')) { openAuthModal('password'); return; }
    if (target.closest('#btn-admin-refresh')) { loadAdminData(); showToast('Admin stats refreshed.'); return; }
    if (target.closest('#btn-admin-upload')) { openUploadSongModal(); return; }
    const expBtn = target.closest('[data-admin-export]');
    if (expBtn) { downloadAdminExport(expBtn.dataset.adminExport); return; }
    const delUserBtn = target.closest('[data-admin-del-user]');
    if (delUserBtn) {
      try {
        await api.deleteAdminUser(delUserBtn.dataset.adminDelUser);
        await loadAdminData();
        showToast('User deleted.');
      } catch (err) { showToast(err.message); }
      return;
    }
    const delTrackBtn = target.closest('[data-admin-del-track]');
    if (delTrackBtn) {
      try {
        await api.deleteAdminTrack(delTrackBtn.dataset.adminDelTrack);
        await refreshAllData();
        await loadAdminData();
        showToast('Track deleted from catalog.');
      } catch (err) { showToast(err.message); }
      return;
    }

    // In-app Official YouTube Full-Song Player actions
    if (target.closest('#btn-yt-close')) { closeYouTubeDock(); return; }
    if (target.closest('#btn-yt-minimize')) {
      document.getElementById('yt-player-dock')?.classList.toggle('minimized');
      return;
    }
    if (target.closest('#btn-open-yt-key-modal')) { openYouTubeKeyModal(); return; }
    if (target.closest('#btn-yt-save-key')) {
      const key = document.getElementById('yt-api-key-input')?.value.trim() || '';
      try {
        const res = await api.saveYouTubeKey(key);
        state.search.ytConfigured = Boolean(res.configured);
        state.search.ytSource = res.source;
        closeModal();
        showToast('YouTube API Key saved! Searching full songs...');
        state.search.tab = 'youtube';
        state.view = 'search';
        runSearch();
      } catch (err) { showToast(err.message); }
      return;
    }
    if (target.closest('#btn-yt-clear-key')) {
      try {
        await api.saveYouTubeKey('');
        state.search.ytConfigured = false;
        state.search.ytSource = 'none';
        state.search.ytResults = [];
        closeModal();
        renderMainContent();
        showToast('YouTube API key removed.');
      } catch (err) { showToast(err.message); }
      return;
    }
    if (target.closest('#btn-yt-play-url')) {
      const raw = document.getElementById('yt-url-input')?.value || '';
      const vid = extractYouTubeVideoId(raw);
      if (!vid) return showToast('Paste a valid YouTube URL or 11-character video ID.');
      openYouTubeDock({ videoId: vid, title: 'YouTube Full Song', artistName: 'Direct Official Embed' });
      return;
    }
    if (target.closest('#btn-hero-yt-songs')) {
      state.search.tab = 'youtube';
      state.view = 'search';
      runSearch();
      return;
    }
    const quickYt = target.closest('[data-quick-yt]');
    if (quickYt) {
      state.search.tab = 'youtube';
      state.search.query = quickYt.dataset.quickYt;
      runSearch();
      return;
    }
    const playYtCard = target.closest('[data-play-yt-id]');
    if (playYtCard) {
      openYouTubeDock({
        videoId: playYtCard.dataset.playYtId,
        title: playYtCard.dataset.ytTitle,
        artistName: playYtCard.dataset.ytArtist,
      });
      return;
    }
    const ytAuto = target.closest('[data-yt-auto-play]');
    if (ytAuto) {
      e.stopPropagation();
      const query = ytAuto.dataset.ytAutoPlay;
      if (!state.search.ytConfigured) {
        showToast('Add your free YouTube API key once to play full songs in-app!');
        openYouTubeKeyModal();
        return;
      }
      showToast(`Loading full song: ${ytAuto.dataset.ytTitle}...`);
      try {
        const res = await api.searchYouTube(query, 1);
        const top = res.tracks?.[0];
        if (top?.videoId) {
          openYouTubeDock({ videoId: top.videoId, title: ytAuto.dataset.ytTitle || top.title, artistName: ytAuto.dataset.ytArtist || top.artistName });
        } else {
          showToast(res.error || 'No embeddable official video found.');
        }
      } catch (err) { showToast(err.message); }
      return;
    }

    // Live trending & new releases on Home
    const liveCountry = target.closest('[data-live-country]');
    if (liveCountry) {
      loadLiveReleases(liveCountry.dataset.liveCountry);
      return;
    }
    if (target.closest('[data-refresh-live]')) {
      loadLiveReleases(state.live.chartCountry);
      showToast('Refreshing latest songs...');
      return;
    }
    const playTrend = target.closest('[data-play-live-trending]');
    if (playTrend) {
      const idx = Number(playTrend.dataset.playLiveTrending);
      const track = state.live.trendingFull[idx];
      if (track) await playTrack(track, { queue: state.live.trendingFull, context: 'Live Trending Full Songs' });
      return;
    }
    const playChart = target.closest('[data-play-live-chart]');
    if (playChart && !target.closest('[data-external-link], [data-yt-auto-play]')) {
      const idx = Number(playChart.dataset.playLiveChart);
      const track = state.live.charts[idx];
      if (track) await playTrack(track, { queue: state.live.charts, context: `Live Top Charts (${state.live.chartCountry.toUpperCase()})` });
      return;
    }

    // Singers tab filters & 1-click live song lookup
    const sc = target.closest('[data-singer-country]');
    if (sc) { state.singers.filterCountry = sc.dataset.singerCountry; loadSingers(); return; }
    const slBtn = target.closest('[data-singer-language]');
    if (slBtn) { state.singers.filterLanguage = slBtn.dataset.singerLanguage; loadSingers(); return; }
    const openSinger = target.closest('[data-open-singer]');
    if (openSinger) {
      state.search.tab = 'online';
      state.search.query = openSinger.dataset.openSinger;
      state.search.language = openSinger.dataset.singerLang || '';
      state.view = 'search';
      runSearch();
      showToast(`Loading songs by ${openSinger.dataset.openSinger}...`);
      return;
    }
    if (target.closest('#btn-singers-clear')) {
      state.singers.filterCountry = '';
      state.singers.filterLanguage = '';
      state.singers.query = '';
      loadSingers();
      return;
    }
    if (target.closest('#btn-singer-live-search')) {
      const inp = document.getElementById('singer-search-input');
      const q = (inp?.value ?? state.singers.query).trim();
      state.search.tab = 'online';
      state.search.query = q || 'top songs';
      state.search.language = state.singers.filterLanguage || '';
      state.view = 'search';
      runSearch();
      return;
    }

    // Quick theme pills & mode selector
    const themeBtn = target.closest('[data-quick-theme], [data-set-theme]');
    if (themeBtn) {
      const mode = themeBtn.dataset.quickTheme || themeBtn.dataset.setTheme;
      await persistPreferences({ themeMode: mode });
      if (state.view === 'customize') renderMainContent();
      return;
    }

    const accentBtn = target.closest('[data-set-accent]');
    if (accentBtn) {
      await persistPreferences({ accentOverride: accentBtn.dataset.setAccent, dynamicAccent: false });
      renderMainContent();
      return;
    }

    const densityBtn = target.closest('[data-set-density]');
    if (densityBtn) {
      await persistPreferences({ cardDensity: densityBtn.dataset.setDensity });
      renderMainContent();
      return;
    }

    // Play track
    const playEl = target.closest('[data-play-track]');
    if (playEl && !target.closest('[data-like-track], [data-queue-track], [data-open-add-playlist], [data-download-track], [data-remove-pl-track]')) {
      const tid = playEl.dataset.playTrack;
      const track = state.tracks.find((t) => t.id === tid);
      if (track) await playTrack(track, { context: playEl.dataset.context || state.view });
      return;
    }

    // Play section
    const secBtn = target.closest('[data-play-section]');
    if (secBtn) {
      const sec = state.feed.sections.find((s) => s.id === secBtn.dataset.playSection);
      if (sec?.items?.length) await playTrack(sec.items[0], { queue: sec.items, context: sec.title });
      return;
    }

    // Play playlist
    const playPl = target.closest('[data-play-playlist]');
    if (playPl) {
      e.stopPropagation();
      const pl = state.playlists.find((p) => p.id === playPl.dataset.playPlaylist);
      if (pl?.tracks?.length) await playTrack(pl.tracks[0], { queue: pl.tracks, context: pl.title });
      else showToast('Playlist has no tracks yet.');
      return;
    }

    // Open playlist detail
    const openPl = target.closest('[data-open-playlist]');
    if (openPl) {
      state.activePlaylistId = openPl.dataset.openPlaylist;
      state.view = 'playlist';
      renderMainContent();
      return;
    }

    // Language filter from home
    const langCard = target.closest('[data-filter-language]');
    if (langCard) {
      state.search.language = langCard.dataset.filterLanguage;
      state.search.query = '';
      state.view = 'search';
      runSearch();
      return;
    }

    // Search tabs (Real Online Songs vs Local Tunes & Uploads)
    const tabBtn = target.closest('[data-search-tab]');
    if (tabBtn) {
      state.search.tab = tabBtn.dataset.searchTab;
      runSearch();
      return;
    }

    const quickOnline = target.closest('[data-quick-online]');
    if (quickOnline) {
      state.search.tab = 'online';
      state.search.query = quickOnline.dataset.quickOnline;
      runSearch();
      return;
    }

    const playFullEl = target.closest('[data-play-full-idx]');
    if (playFullEl && !target.closest('[data-queue-full-idx]')) {
      const track = state.search.fullResults[Number(playFullEl.dataset.playFullIdx)];
      if (track) await playTrack(track, { queue: state.search.fullResults, context: 'Full Songs (Audius)' });
      return;
    }

    const queueFullBtn = target.closest('[data-queue-full-idx]');
    if (queueFullBtn) {
      e.stopPropagation();
      const track = state.search.fullResults[Number(queueFullBtn.dataset.queueFullIdx)];
      if (track) { state.player.queue.push(track); renderQueueDrawer(); showToast(`Queued full song: ${track.title}`); }
      return;
    }

    if (target.closest('#btn-play-full-results')) {
      const items = state.search.fullResults || [];
      if (items.length) playTrack(items[0], { queue: items, context: 'Full Songs (Audius)' });
      return;
    }

    const quickFull = target.closest('[data-quick-full]');
    if (quickFull) {
      state.search.tab = 'full';
      state.search.query = quickFull.dataset.quickFull;
      runSearch();
      return;
    }

    if (target.closest('#btn-hero-full-songs')) {
      state.search.tab = 'full';
      state.view = 'search';
      runSearch();
      return;
    }

    const playOnlineEl = target.closest('[data-play-online-idx]');
    if (playOnlineEl && !target.closest('[data-queue-online-idx], [data-external-link], [data-yt-auto-play]')) {
      const idx = Number(playOnlineEl.dataset.playOnlineIdx);
      const track = state.search.onlineResults[idx];
      if (track) await playTrack(track, { queue: state.search.onlineResults, context: 'Real Songs Search' });
      return;
    }

    const queueOnlineBtn = target.closest('[data-queue-online-idx]');
    if (queueOnlineBtn) {
      e.stopPropagation();
      const track = state.search.onlineResults[Number(queueOnlineBtn.dataset.queueOnlineIdx)];
      if (track) { state.player.queue.push(track); renderQueueDrawer(); showToast(`Queued: ${track.title}`); }
      return;
    }

    if (target.closest('#btn-play-online-results')) {
      const items = state.search.onlineResults || [];
      if (items.length) playTrack(items[0], { queue: items, context: 'Real Songs Search' });
      return;
    }

    if (target.closest('#btn-search-submit')) {
      const inp = document.getElementById('search-input');
      if (inp) state.search.query = inp.value;
      runSearch();
      return;
    }

    if (target.closest('#btn-hero-online-songs')) {
      state.search.tab = 'online';
      state.view = 'search';
      runSearch();
      return;
    }

    if (target.closest('#btn-open-upload-modal')) {
      openUploadSongModal();
      return;
    }

    if (target.closest('#btn-submit-upload')) {
      const fileInput = document.getElementById('upl-file');
      const files = Array.from(fileInput?.files || []);
      if (!files.length) return showToast('Please choose one or more MP3/M4A/WAV audio files.');
      const singleTitle = document.getElementById('upl-title').value.trim();
      const artistName = document.getElementById('upl-artist').value.trim() || 'Uploaded Artist';
      const language = document.getElementById('upl-lang').value;
      const mood = document.getElementById('upl-mood').value;
      const btn = target.closest('#btn-submit-upload');
      btn.disabled = true;
      try {
        let lastTrack = null;
        for (let i = 0; i < files.length; i += 1) {
          const file = files[i];
          btn.textContent = `Uploading ${i + 1}/${files.length}...`;
          const title = files.length === 1 && singleTitle
            ? singleTitle
            : file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ');
          const { track } = await api.uploadTrack({ file, title, artistName, language, mood, genre: 'Vocal Song' });
          lastTrack = track;
        }
        await refreshAllData();
        closeModal();
        if (lastTrack) await playTrack(lastTrack, { context: 'Uploaded Full Songs' });
        showToast(files.length === 1 ? `Uploaded full song "${lastTrack.title}"!` : `Uploaded ${files.length} full songs!`);
      } catch (err) {
        showToast(err.message);
        btn.disabled = false;
        btn.textContent = 'Upload & Play';
      }
      return;
    }

    // Mood filter from home
    const moodCard = target.closest('[data-filter-mood]');
    if (moodCard) {
      state.search.mood = moodCard.dataset.filterMood;
      state.search.query = '';
      state.view = 'search';
      runSearch();
      return;
    }

    // Artist radio
    const radioCard = target.closest('[data-play-artist-radio]');
    if (radioCard) {
      try {
        const res = await api.getArtistRadio(radioCard.dataset.playArtistRadio);
        if (res.tracks?.length) {
          await playTrack(res.tracks[0], { queue: res.tracks, context: `${res.artist.name} Radio` });
          showToast(`Started ${res.artist.name} Radio`);
        }
      } catch (err) {
        showToast(err.message);
      }
      return;
    }

    // Search facet buttons
    const sl = target.closest('[data-search-language]');
    if (sl) { state.search.language = sl.dataset.searchLanguage; runSearch(); return; }
    const sg = target.closest('[data-search-genre]');
    if (sg) { state.search.genre = sg.dataset.searchGenre; runSearch(); return; }
    const sm = target.closest('[data-search-mood]');
    if (sm) { state.search.mood = sm.dataset.searchMood; runSearch(); return; }

    // Preferred languages toggle in Theme & Layout Studio
    const prefLangBtn = target.closest('[data-toggle-pref-lang]');
    if (prefLangBtn) {
      const code = prefLangBtn.dataset.togglePrefLang;
      const cur = new Set(state.preferences.preferredLanguages || []);
      if (cur.has(code)) cur.delete(code);
      else cur.add(code);
      await persistPreferences({ preferredLanguages: [...cur] });
      state.feed = await api.getFeed();
      renderMainContent();
      showToast(cur.size ? `Prioritizing: ${[...cur].join(', ')}` : 'Showing all languages equally');
      return;
    }
    if (target.closest('#btn-lang-all')) {
      await persistPreferences({ preferredLanguages: [] });
      state.feed = await api.getFeed();
      renderMainContent();
      showToast('All languages enabled equally');
      return;
    }

    // Track actions
    const likeBtn = target.closest('[data-like-track]');
    if (likeBtn) { e.stopPropagation(); toggleLikeTrack(likeBtn.dataset.likeTrack); return; }

    const qBtn = target.closest('[data-queue-track]');
    if (qBtn) {
      e.stopPropagation();
      const t = state.tracks.find((x) => x.id === qBtn.dataset.queueTrack);
      if (t) { state.player.queue.push(t); renderQueueDrawer(); showToast(`Queued: ${t.title}`); }
      return;
    }

    const addPlBtn = target.closest('[data-open-add-playlist]');
    if (addPlBtn) { e.stopPropagation(); openAddToPlaylistModal(addPlBtn.dataset.openAddPlaylist); return; }

    const dlBtn = target.closest('[data-download-track]');
    if (dlBtn) { e.stopPropagation(); toggleOfflineDownload(dlBtn.dataset.downloadTrack); return; }

    const rmOff = target.closest('[data-remove-offline]');
    if (rmOff) { toggleOfflineDownload(rmOff.dataset.removeOffline); return; }

    const confirmAdd = target.closest('[data-confirm-add-pl]');
    if (confirmAdd) {
      const [plId, trackId] = confirmAdd.dataset.confirmAddPl.split('|');
      try {
        await api.addTrackToPlaylist(plId, trackId);
        state.playlists = (await api.getPlaylists()).playlists;
        renderSidebarPlaylists();
        closeModal();
        showToast('Added track to playlist!');
      } catch (err) { showToast(err.message); }
      return;
    }

    const rmPlTrack = target.closest('[data-remove-pl-track]');
    if (rmPlTrack) {
      const [plId, trackId] = rmPlTrack.dataset.removePlTrack.split('|');
      try {
        await api.removeTrackFromPlaylist(plId, trackId);
        state.playlists = (await api.getPlaylists()).playlists;
        renderMainContent();
        showToast('Removed track from playlist.');
      } catch (err) { showToast(err.message); }
      return;
    }

    const delPl = target.closest('[data-delete-playlist]');
    if (delPl) {
      try {
        await api.deletePlaylist(delPl.dataset.deletePlaylist);
        state.playlists = (await api.getPlaylists()).playlists;
        state.view = 'library';
        renderSidebarPlaylists();
        renderMainContent();
        showToast('Playlist deleted.');
      } catch (err) { showToast(err.message); }
      return;
    }

    const inviteBtn = target.closest('[data-invite-collab]');
    if (inviteBtn) {
      const plId = inviteBtn.dataset.inviteCollab;
      openModal(`
        <h3>Invite Collaborator</h3>
        <p class="muted small">Try <code>aria@wowmusic.app</code> (seeded demo collaborator).</p>
        <div class="form-group"><label>Collaborator Email</label><input id="collab-email" class="text-input" value="aria@wowmusic.app" /></div>
        <div class="modal-actions">
          <button class="btn-secondary" data-close-modal>Cancel</button>
          <button class="btn-primary" id="btn-submit-collab" data-pl-id="${escapeHtml(plId)}">Invite</button>
        </div>
      `);
      return;
    }

    // Layout builder controls
    const pinBtn = target.closest('[data-layout-pin]');
    if (pinBtn) {
      const idx = Number(pinBtn.dataset.layoutPin);
      const layout = structuredClone(state.preferences.homeLayout);
      layout[idx].pinned = !layout[idx].pinned;
      await persistPreferences({ homeLayout: layout });
      renderMainContent();
      return;
    }

    const moveBtn = target.closest('[data-layout-move]');
    if (moveBtn) {
      const [iStr, dirStr] = moveBtn.dataset.layoutMove.split('|');
      const idx = Number(iStr); const targetIdx = idx + Number(dirStr);
      const layout = structuredClone(state.preferences.homeLayout);
      if (targetIdx >= 0 && targetIdx < layout.length) {
        [layout[idx], layout[targetIdx]] = [layout[targetIdx], layout[idx]];
        await persistPreferences({ homeLayout: layout });
        renderMainContent();
      }
      return;
    }

    // EQ preset & Quality & Sleep timer
    const eqPreset = target.closest('[data-eq-preset]');
    if (eqPreset) {
      const key = eqPreset.dataset.eqPreset;
      const bands = EQ_PRESETS[key] || [0, 0, 0, 0, 0];
      await persistPreferences({ eqPreset: key, eqBands: bands });
      renderMainContent();
      showToast(`EQ preset: ${key.replace('_', ' ')}`);
      return;
    }

    const qualBtn = target.closest('[data-set-quality]');
    if (qualBtn) {
      const tier = qualBtn.dataset.setQuality;
      await persistPreferences({ audioQuality: tier, downloadQuality: tier });
      renderMainContent();
      showToast(`Streaming quality set to ${tier.replace('_', ' ').toUpperCase()}`);
      return;
    }

    const sleepBtn = target.closest('[data-set-sleep]');
    if (sleepBtn) {
      const mins = Number(sleepBtn.dataset.setSleep);
      engine.setSleepTimer(mins);
      state.player.sleepMinutes = mins;
      renderPlayerChrome();
      if (state.view === 'audio') renderMainContent();
      showToast(mins ? `Sleep timer set for ${mins} minutes` : 'Sleep timer off');
      return;
    }

    // Queue actions
    const playQ = target.closest('[data-play-queue-index]');
    if (playQ) {
      const idx = Number(playQ.dataset.playQueueIndex);
      if (state.player.queue[idx]) {
        state.player.queueIndex = idx;
        playTrack(state.player.queue[idx]);
      }
      return;
    }
    const rmQ = target.closest('[data-remove-queue-index]');
    if (rmQ) {
      const idx = Number(rmQ.dataset.removeQueueIndex);
      state.player.queue.splice(idx, 1);
      if (idx < state.player.queueIndex) state.player.queueIndex -= 1;
      renderQueueDrawer();
      return;
    }

    // Specific button IDs
    if (target.closest('#btn-hero-play-mix')) {
      const items = state.feed.sections?.[0]?.items || state.tracks;
      if (items.length) playTrack(items[0], { queue: items, context: 'Personalized Mix' });
      return;
    }
    if (target.closest('#btn-play-search-results')) {
      const list = state.search.results?.tracks || [];
      if (list.length) playTrack(list[0], { queue: list, context: 'Search Results' });
      return;
    }
    if (target.closest('#btn-search-clear')) {
      state.search = {
        ...state.search,
        query: '',
        genre: '',
        mood: '',
        language: '',
        results: null,
        ytResults: [],
        ytError: '',
        fullResults: [],
        fullError: '',
        onlineResults: [],
        onlineError: '',
      };
      runSearch();
      return;
    }
    if (target.closest('#btn-reset-layout')) {
      await persistPreferences({ homeLayout: structuredClone(DEFAULT_LAYOUT), themeMode: 'dark', dynamicAccent: true, cardDensity: 'comfortable' });
      renderMainContent();
      showToast('Theme & Home layout reset.');
      return;
    }
    if (target.closest('#btn-auth-trigger')) return openAuthModal();
    if (target.closest('#btn-sidebar-new-playlist, #btn-lib-new-playlist')) return openCreatePlaylistModal(false);
    if (target.closest('#btn-lib-new-smart')) return openCreatePlaylistModal(true);
    if (target.closest('[data-close-modal]') || target.id === 'modal-overlay') return closeModal();

    if (target.closest('#btn-open-queue, #btn-mini-queue')) {
      document.getElementById('queue-drawer')?.classList.toggle('hidden');
      return;
    }
    if (target.closest('#btn-close-queue')) {
      document.getElementById('queue-drawer')?.classList.add('hidden');
      return;
    }

    // Transport buttons
    if (target.closest('#btn-play-pause, #btn-fs-play')) { engine.togglePlayPause(); return; }
    if (target.closest('#btn-next, #btn-fs-next')) { playNext({ skipped: true }); return; }
    if (target.closest('#btn-prev, #btn-fs-prev')) { playPrev(); return; }
    if (target.closest('#btn-shuffle, #btn-fs-shuffle')) {
      state.player.shuffle = !state.player.shuffle;
      renderPlayerChrome();
      pushPlaybackState();
      return;
    }
    if (target.closest('#btn-repeat, #btn-fs-repeat')) {
      const order = ['off', 'all', 'one'];
      state.player.repeatMode = order[(order.indexOf(state.player.repeatMode) + 1) % order.length];
      renderPlayerChrome();
      pushPlaybackState();
      return;
    }
    if (target.closest('#btn-mute')) {
      const muted = engine.toggleMute();
      const b = document.getElementById('btn-mute');
      if (b) b.textContent = muted ? '🔇' : '🔊';
      return;
    }
    if (target.closest('#btn-mini-like, #btn-fs-like')) {
      if (state.player.currentTrack) toggleLikeTrack(state.player.currentTrack.id);
      return;
    }
    if (target.closest('#btn-mini-download, #btn-fs-download')) {
      if (state.player.currentTrack) toggleOfflineDownload(state.player.currentTrack.id);
      return;
    }
    if (target.closest('#btn-mini-quality')) {
      state.view = 'audio';
      renderMainContent();
      renderPlayerChrome();
      return;
    }

    // Expand / close full-screen player
    if (target.closest('#player-expand-trigger') && !target.closest('#btn-mini-like')) {
      document.getElementById('fullscreen-player')?.classList.remove('hidden');
      return;
    }
    if (target.closest('#btn-fs-close')) {
      document.getElementById('fullscreen-player')?.classList.add('hidden');
      return;
    }
    if (target.closest('#btn-fs-open-eq')) {
      document.getElementById('fullscreen-player')?.classList.add('hidden');
      state.view = 'audio';
      renderMainContent();
      renderPlayerChrome();
      return;
    }
    if (target.closest('#btn-fs-add-pl')) {
      if (state.player.currentTrack) openAddToPlaylistModal(state.player.currentTrack.id);
      return;
    }
    if (target.closest('#btn-fs-sleep')) {
      const steps = [0, 5, 15, 30, 60];
      const next = steps[(steps.indexOf(state.player.sleepMinutes) + 1) % steps.length] || 15;
      engine.setSleepTimer(next);
      state.player.sleepMinutes = next;
      renderPlayerChrome();
      showToast(next ? `Sleep timer: ${next} min` : 'Sleep timer off');
      return;
    }

    // Modal submits — Auth tabs & OTP Login
    const authTabBtn = target.closest('[data-auth-tab]');
    if (authTabBtn) {
      openAuthModal(authTabBtn.dataset.authTab);
      return;
    }

    if (target.closest('#btn-open-otp-config')) {
      let status = { emailConfigured: false, smsConfigured: false };
      try { status = await api.getOtpStatus(); } catch { /* ignore */ }
      openModal(`
        <h3>Real Email &amp; Phone SMS OTP Setup</h3>
        <p class="muted small">Saved locally only in <code>data/otp-config.json</code>. Leave any field blank to keep existing value.</p>

        <div class="panel" style="padding:12px;margin:10px 0">
          <div style="display:flex;justify-content:space-between;align-items:center">
            <strong>📧 Real Email OTP (Resend)</strong>
            <span class="tag ${status.emailConfigured ? 'accent' : ''}">${status.emailConfigured ? 'CONNECTED' : 'DEV MODE'}</span>
          </div>
          <p class="xs muted" style="margin:6px 0">Free 3,000 emails/mo at <strong>resend.com</strong> → API Keys → Create Key</p>
          <div class="form-group" style="margin:6px 0">
            <label>Resend API Key</label>
            <input id="cfg-resend-key" class="text-input" type="password" placeholder="re_..." />
          </div>
          <div class="form-group" style="margin:6px 0">
            <label>Sender Email (optional)</label>
            <input id="cfg-resend-from" class="text-input" placeholder="Wow Music <onboarding@resend.dev>" />
          </div>
        </div>

        <div class="panel" style="padding:12px;margin:10px 0">
          <div style="display:flex;justify-content:space-between;align-items:center">
            <strong>📱 Real SMS OTP (Twilio)</strong>
            <span class="tag ${status.smsConfigured ? 'accent' : ''}">${status.smsConfigured ? 'CONNECTED' : 'DEV MODE'}</span>
          </div>
          <p class="xs muted" style="margin:6px 0">Free trial credit at <strong>twilio.com</strong> (works on verified +91/+977 numbers)</p>
          <div class="form-group" style="margin:6px 0">
            <label>Twilio Account SID</label>
            <input id="cfg-twilio-sid" class="text-input" placeholder="AC..." />
          </div>
          <div class="form-group" style="margin:6px 0">
            <label>Twilio Auth Token</label>
            <input id="cfg-twilio-token" class="text-input" type="password" placeholder="Auth token..." />
          </div>
          <div class="form-group" style="margin:6px 0">
            <label>Twilio From Number</label>
            <input id="cfg-twilio-from" class="text-input" placeholder="+1..." />
          </div>
        </div>

        <div class="modal-actions" style="justify-content:space-between;flex-wrap:wrap">
          <button class="btn-secondary" data-auth-tab="otp">← Back to OTP Login</button>
          <button class="btn-primary" id="btn-save-otp-config">Save Provider Keys</button>
        </div>
      `);
      return;
    }

    if (target.closest('#btn-save-otp-config')) {
      const payload = {};
      const rk = document.getElementById('cfg-resend-key')?.value.trim();
      const rf = document.getElementById('cfg-resend-from')?.value.trim();
      const ts = document.getElementById('cfg-twilio-sid')?.value.trim();
      const tt = document.getElementById('cfg-twilio-token')?.value.trim();
      const tf = document.getElementById('cfg-twilio-from')?.value.trim();
      if (rk) payload.resendApiKey = rk;
      if (rf) payload.resendFrom = rf;
      if (ts) payload.twilioSid = ts;
      if (tt) payload.twilioAuthToken = tt;
      if (tf) payload.twilioFromNumber = tf;
      try {
        const res = await api.saveOtpConfig(payload);
        showToast(`Saved! Email: ${res.emailProvider.toUpperCase()} · SMS: ${res.smsProvider.toUpperCase()}`);
        openAuthModal('otp');
      } catch (err) { showToast(err.message); }
      return;
    }

    if (target.closest('#btn-otp-send')) {
      const raw = document.getElementById('otp-identifier')?.value.trim() || '';
      if (!raw) return showToast('Enter your email or phone number.');
      const btn = target.closest('#btn-otp-send');
      btn.disabled = true;
      btn.textContent = 'Sending...';
      try {
        const res = await api.requestOtp(raw);
        otpFlow.identifier = res.identifier;
        otpFlow.channel = res.channel;
        otpFlow.sent = true;
        otpFlow.devOtp = res.devOtp || '';
        startOtpCountdown(res.cooldownSeconds || 30);
        openAuthModal('otp');
        showToast(res.deliveryMode === 'dev'
          ? `DEV OTP generated for ${res.identifier}`
          : `OTP sent to ${res.identifier}!`);
      } catch (err) {
        showToast(err.message);
        btn.disabled = false;
        btn.textContent = 'Send OTP';
      }
      return;
    }

    if (target.closest('#btn-otp-verify')) {
      const identifier = document.getElementById('otp-identifier')?.value.trim() || otpFlow.identifier;
      const code = document.getElementById('otp-code')?.value.trim() || '';
      const displayName = document.getElementById('otp-name')?.value.trim() || '';
      if (!/^\d{6}$/.test(code)) return showToast('Enter the 6-digit OTP code.');
      try {
        const res = await api.verifyOtp(identifier, code, displayName);
        stopOtpCountdown();
        otpFlow = { tab: 'otp', identifier: '', channel: '', sent: false, devOtp: '', cooldown: 0, timer: null };
        setToken(res.token);
        state.user = res.user;
        state.preferences = { ...state.preferences, ...res.preferences };
        saveLocalPrefs();
        syncEngineFromPrefs();
        closeModal();
        await refreshAllData();
        setupSyncListener();
        showToast(res.isNewUser ? `Account created! Welcome, ${res.user.displayName}!` : `Welcome back, ${res.user.displayName}!`);
      } catch (err) {
        showToast(err.message);
      }
      return;
    }

    if (target.closest('#btn-auth-login')) {
      const email = document.getElementById('auth-email').value.trim();
      const password = document.getElementById('auth-password').value;
      try {
        const res = await api.login(email, password);
        setToken(res.token);
        state.user = res.user;
        state.preferences = { ...state.preferences, ...res.preferences };
        saveLocalPrefs();
        syncEngineFromPrefs();
        closeModal();
        await refreshAllData();
        setupSyncListener();
        showToast(`Welcome back, ${res.user.displayName}!`);
      } catch (err) { showToast(err.message); }
      return;
    }

    if (target.closest('#btn-auth-register')) {
      const email = document.getElementById('auth-email').value.trim();
      const password = document.getElementById('auth-password').value;
      const displayName = document.getElementById('auth-name').value.trim();
      try {
        const res = await api.register(email, password, displayName);
        setToken(res.token);
        state.user = res.user;
        state.preferences = { ...state.preferences, ...res.preferences };
        saveLocalPrefs();
        closeModal();
        await refreshAllData();
        setupSyncListener();
        showToast('Account created & signed in!');
      } catch (err) { showToast(err.message); }
      return;
    }

    if (target.closest('#btn-logout')) {
      setToken('');
      state.user = null;
      state.syncStatus = 'local';
      closeSync();
      closeModal();
      await refreshAllData();
      showToast('Signed out.');
      return;
    }

    if (target.closest('#btn-submit-playlist')) {
      const isSmart = target.closest('#btn-submit-playlist').dataset.smart === '1';
      const title = document.getElementById('pl-title').value.trim();
      const description = document.getElementById('pl-desc').value.trim();
      if (!title) return showToast('Enter a playlist title.');
      const payload = { title, description, isSmart };
      if (isSmart) {
        const field = document.getElementById('smart-field').value;
        const op = document.getElementById('smart-op').value;
        const rawVal = document.getElementById('smart-val').value.trim();
        payload.smartRules = {
          match: 'all',
          rules: [{ field, op, value: field === 'bpm' || field === 'play_count' ? Number(rawVal) : rawVal }],
          sort: 'play_count_desc',
          limit: 20,
        };
      } else {
        payload.isCollaborative = document.getElementById('pl-collab').checked;
      }
      try {
        const { playlist } = await api.createPlaylist(payload);
        state.playlists = (await api.getPlaylists()).playlists;
        state.activePlaylistId = playlist.id;
        state.view = 'playlist';
        renderSidebarPlaylists();
        renderMainContent();
        closeModal();
        showToast(`Created "${playlist.title}"`);
      } catch (err) { showToast(err.message); }
      return;
    }

    if (target.closest('#btn-submit-collab')) {
      const plId = target.closest('#btn-submit-collab').dataset.plId;
      const email = document.getElementById('collab-email').value.trim();
      try {
        await api.inviteCollaborator(plId, email);
        state.playlists = (await api.getPlaylists()).playlists;
        renderMainContent();
        closeModal();
        showToast(`Invited ${email} as collaborator!`);
      } catch (err) { showToast(err.message); }
    }
  });

  // Inputs & Sliders
  document.addEventListener('input', (e) => {
    const t = e.target;
    if (t.id === 'seek-slider' || t.id === 'fs-seek-slider') {
      engine.seekToFraction(Number(t.value) / 1000);
    } else if (t.id === 'volume-slider') {
      engine.setVolume(Number(t.value));
    } else if (t.id === 'search-input') {
      state.search.query = t.value;
      clearTimeout(searchDebounce);
      searchDebounce = setTimeout(runSearch, state.search.tab === 'online' ? 450 : 180);
    } else if (t.id === 'singer-search-input') {
      state.singers.query = t.value;
      clearTimeout(singerDebounce);
      singerDebounce = setTimeout(loadSingers, 160);
    } else if (t.id === 'admin-track-filter') {
      state.admin.trackFilter = t.value;
      renderMainContent();
      const inp = document.getElementById('admin-track-filter');
      if (inp) { inp.focus(); inp.setSelectionRange(inp.value.length, inp.value.length); }
    } else if (t.id === 'crossfade-slider') {
      const sec = Number(t.value);
      const lbl = document.getElementById('crossfade-label');
      if (lbl) lbl.textContent = `${sec}s`;
      engine.setCrossfade(sec);
    } else if (t.dataset.eqBand !== undefined) {
      const idx = Number(t.dataset.eqBand);
      const val = Number(t.value);
      const lbl = document.getElementById(`eq-val-${idx}`);
      if (lbl) lbl.textContent = `${val > 0 ? `+${val}` : val} dB`;
      const bands = [...(state.preferences.eqBands || [0, 0, 0, 0, 0])];
      bands[idx] = val;
      state.preferences.eqBands = bands;
      engine.setEqBands(bands);
    }
  });

  document.addEventListener('change', async (e) => {
    const t = e.target;
    if (t.id === 'toggle-dynamic-accent') {
      await persistPreferences({ dynamicAccent: t.checked });
      renderMainContent();
    } else if (t.id === 'toggle-gapless') {
      await persistPreferences({ gaplessPlayback: t.checked });
    } else if (t.id === 'toggle-normalize') {
      await persistPreferences({ normalizeVolume: t.checked });
    } else if (t.id === 'crossfade-slider') {
      await persistPreferences({ crossfadeSeconds: Number(t.value) });
    } else if (t.dataset.eqBand !== undefined) {
      await persistPreferences({ eqPreset: 'custom', eqBands: state.preferences.eqBands });
    } else if (t.id === 'upl-file') {
      const f = t.files?.[0];
      const titleInput = document.getElementById('upl-title');
      if (f && titleInput && !titleInput.value.trim()) {
        titleInput.value = f.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ');
      }
    } else if (t.dataset.adminUserRole) {
      try {
        await api.updateAdminUser(t.dataset.adminUserRole, { role: t.value });
        await loadAdminData();
        showToast(`Role updated to ${t.value}.`);
      } catch (err) { showToast(err.message); }
    } else if (t.dataset.adminUserSub) {
      try {
        await api.updateAdminUser(t.dataset.adminUserSub, { subscription: t.value });
        await loadAdminData();
        showToast(`Plan updated to ${t.value}.`);
      } catch (err) { showToast(err.message); }
    } else if (t.dataset.layoutToggle !== undefined) {
      const idx = Number(t.dataset.layoutToggle);
      const layout = structuredClone(state.preferences.homeLayout);
      layout[idx].enabled = t.checked;
      await persistPreferences({ homeLayout: layout });
      renderMainContent();
    }
  });

  // Drag-and-drop for Queue & Modular Home Layout
  document.addEventListener('dragstart', (e) => {
    const qi = e.target.closest('[data-queue-index]');
    if (qi) { dragQueueIdx = Number(qi.dataset.queueIndex); qi.classList.add('dragging'); return; }
    const li = e.target.closest('[data-layout-index]');
    if (li) { dragLayoutIdx = Number(li.dataset.layoutIndex); li.classList.add('dragging'); }
  });
  document.addEventListener('dragend', (e) => {
    e.target.classList?.remove('dragging');
    dragQueueIdx = null;
    dragLayoutIdx = null;
  });
  document.addEventListener('dragover', (e) => {
    if (e.target.closest('[data-queue-index], [data-layout-index]')) e.preventDefault();
  });
  document.addEventListener('drop', async (e) => {
    const qi = e.target.closest('[data-queue-index]');
    if (qi && dragQueueIdx !== null) {
      e.preventDefault();
      const targetIdx = Number(qi.dataset.queueIndex);
      if (targetIdx !== dragQueueIdx) {
        const currentId = state.player.currentTrack?.id;
        const [moved] = state.player.queue.splice(dragQueueIdx, 1);
        state.player.queue.splice(targetIdx, 0, moved);
        state.player.queueIndex = state.player.queue.findIndex((x) => x.id === currentId);
        renderQueueDrawer();
        pushPlaybackState();
      }
      return;
    }
    const li = e.target.closest('[data-layout-index]');
    if (li && dragLayoutIdx !== null) {
      e.preventDefault();
      const targetIdx = Number(li.dataset.layoutIndex);
      if (targetIdx !== dragLayoutIdx) {
        const layout = structuredClone(state.preferences.homeLayout);
        const [moved] = layout.splice(dragLayoutIdx, 1);
        layout.splice(targetIdx, 0, moved);
        await persistPreferences({ homeLayout: layout });
        renderMainContent();
        showToast('Home layout reordered.');
      }
    }
  });

  // Keyboard shortcuts
  document.addEventListener('keydown', (e) => {
    if (e.target.id === 'yt-url-input' && e.key === 'Enter') {
      e.preventDefault();
      const vid = extractYouTubeVideoId(e.target.value);
      if (vid) openYouTubeDock({ videoId: vid, title: 'YouTube Full Song', artistName: 'Direct Official Embed' });
      else showToast('Paste a valid YouTube URL or 11-character video ID.');
      return;
    }
    if (e.target.id === 'singer-search-input' && e.key === 'Enter') {
      e.preventDefault();
      const q = e.target.value.trim();
      if (q) {
        state.search.tab = 'online';
        state.search.query = q;
        state.search.language = state.singers.filterLanguage || '';
        state.view = 'search';
        runSearch();
      }
      return;
    }
    if (e.target.id === 'search-input' && e.key === 'Enter') {
      e.preventDefault();
      state.search.query = e.target.value;
      clearTimeout(searchDebounce);
      runSearch();
      return;
    }
    if (e.target.matches('input, textarea, select')) return;
    if (e.code === 'Space') { e.preventDefault(); engine.togglePlayPause(); }
    else if (e.code === 'ArrowRight' && e.shiftKey) playNext({ skipped: true });
    else if (e.code === 'ArrowLeft' && e.shiftKey) playPrev();
    else if (e.key === 'Escape') {
      closeModal();
      document.getElementById('fullscreen-player')?.classList.add('hidden');
    }
  });
}

async function init() {
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('/sw.js').then((reg) => reg.update()).catch(() => {});
  }

  try {
    bindEvents();
    syncEngineFromPrefs();
    startVisualizer();

    if (getToken()) {
      try {
        const me = await api.me();
        state.user = me.user;
        state.preferences = { ...state.preferences, ...me.preferences };
        saveLocalPrefs();
        syncEngineFromPrefs();
        setupSyncListener();
      } catch {
        setToken('');
      }
    }

    await refreshAllData();

    // Restore last playback session queue if signed in
    if (state.user) {
      try {
        const { state: remote } = await api.getPlaybackState();
        if (remote?.queueTrackIds?.length) {
          const map = new Map(state.tracks.map((t) => [t.id, t]));
          const q = remote.queueTrackIds.map((id) => map.get(id)).filter(Boolean);
          if (q.length) {
            state.player.queue = q;
            state.player.shuffle = remote.shuffle;
            state.player.repeatMode = remote.repeatMode;
            const idx = Math.max(0, q.findIndex((t) => t.id === remote.trackId));
            state.player.queueIndex = idx;
            state.player.currentTrack = q[idx];
            engine.setCurrentTrack(state.player.currentTrack);
            applyDynamicThemeForTrack(state.player.currentTrack, state.preferences).catch(() => {});
            renderQueueDrawer();
            renderPlayerChrome();
          }
        }
      } catch {
        // Non-fatal
      }
    }
  } catch (err) {
    console.error('Wow Music init failed:', err);
    const main = document.getElementById('main-content');
    if (main) {
      main.innerHTML = `<div class="panel"><h2>Could not load Wow Music</h2><p class="sub">${escapeHtml(err?.message || 'Please make sure npm start is running and reload this page.')}</p><button class="btn-primary" onclick="location.reload()">Reload App</button></div>`;
    }
  }
}

init();
