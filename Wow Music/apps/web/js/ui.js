import { getArtworkUrl } from './artwork.js';
import { ACCENT_SWATCHES } from './theme.js';
import { EQ_BANDS_META, EQ_PRESETS } from './audioEngine.js';
import { escapeHtml, formatBytes, formatTime, state } from './store.js';

const QUALITY_OPTIONS = [
  { id: 'data_saver', label: 'Data Saver', desc: 'Opus 64 kbps · Lowest data' },
  { id: 'normal', label: 'Normal', desc: 'AAC 160 kbps · Balanced' },
  { id: 'high', label: 'High', desc: 'AAC 320 kbps · Studio crisp' },
  { id: 'lossless', label: 'Lossless', desc: 'FLAC 16-bit · Stereo Hi-Fi' },
];

export function renderSidebarPlaylists() {
  const el = document.getElementById('sidebar-playlists');
  if (!el) return;
  el.innerHTML = state.playlists.map((pl) => `
    <button class="sidebar-pl-btn" data-open-playlist="${escapeHtml(pl.id)}">
      <span class="pl-dot" style="background:${escapeHtml(pl.accentColor || '#1DB954')}"></span>
      <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;flex:1">${escapeHtml(pl.title)}</span>
      ${pl.isSmart ? '<span class="xs" style="color:var(--accent)">AI</span>' : pl.isCollaborative ? '<span class="xs muted">CO</span>' : ''}
    </button>
  `).join('') || '<div class="small muted" style="padding:8px">No playlists yet</div>';
}

export function renderQueueDrawer() {
  const list = document.getElementById('queue-list');
  const badge = document.getElementById('queue-count-badge');
  if (badge) badge.textContent = String(state.player.queue.length);
  if (!list) return;

  if (state.player.queue.length === 0) {
    list.innerHTML = '<div class="muted small" style="padding:20px 8px;text-align:center">Queue is empty. Click any track to start playing.</div>';
    return;
  }

  list.innerHTML = state.player.queue.map((t, idx) => {
    const isCurrent = idx === state.player.queueIndex;
    return `
      <div class="queue-item ${isCurrent ? 'current' : ''}" draggable="true" data-queue-index="${idx}">
        <span class="drag-handle" title="Drag to reorder">⋮⋮</span>
        <img src="${getArtworkUrl(t)}" alt="" />
        <div class="queue-meta" data-play-queue-index="${idx}">
          <div class="queue-title">${escapeHtml(t.title)}</div>
          <div class="queue-artist">${escapeHtml(t.artistName)} · ${formatTime(t.durationMs / 1000)}</div>
        </div>
        <button class="icon-btn-sm" data-remove-queue-index="${idx}" title="Remove from queue">×</button>
      </div>
    `;
  }).join('');
}

export function renderMainContent() {
  const container = document.getElementById('main-content');
  if (!container) return;

  switch (state.view) {
    case 'search':
      container.innerHTML = renderSearchView();
      break;
    case 'singers':
      container.innerHTML = renderSingersView();
      break;
    case 'library':
      container.innerHTML = renderLibraryView();
      break;
    case 'playlist':
      container.innerHTML = renderPlaylistDetailView();
      break;
    case 'customize':
      container.innerHTML = renderCustomizeView();
      break;
    case 'audio':
      container.innerHTML = renderAudioView();
      break;
    case 'admin':
      container.innerHTML = renderAdminView();
      break;
    case 'home':
    default:
      container.innerHTML = renderHomeView();
      break;
  }
}

function renderHomeView() {
  const greeting = (() => {
    const h = new Date().getHours();
    if (h < 12) return 'Good morning';
    if (h < 18) return 'Good afternoon';
    return 'Good evening';
  })();

  const userName = state.user ? `, ${escapeHtml(state.user.displayName.split(' ')[0])}` : '';
  const curTrack = state.player.currentTrack;

  const sectionsHtml = (state.feed.sections || []).map((sec) => {
    const pinBadge = sec.pinned ? '<span class="tag accent">Pinned</span>' : '';
    if (sec.kind === 'track_grid') {
      return `
        <section class="feed-section">
          <div class="section-head">
            <div><h2>${escapeHtml(sec.title)} ${pinBadge}</h2><p>${escapeHtml(sec.subtitle)}</p></div>
            <button class="chip-btn" data-play-section="${escapeHtml(sec.id)}">Play All</button>
          </div>
          <div class="quick-grid">
            ${sec.items.map((t) => `
              <div class="quick-tile ${curTrack?.id === t.id ? 'playing' : ''}" data-play-track="${escapeHtml(t.id)}" data-context="${escapeHtml(sec.title)}">
                <img src="${getArtworkUrl(t)}" alt="" />
                <div class="quick-tile-info">
                  <div class="quick-tile-title">${escapeHtml(t.title)}</div>
                  <div class="quick-tile-sub">${escapeHtml(t.artistName)} · ${escapeHtml(t.mood)}</div>
                </div>
                <span class="tag">${t.bpm} BPM</span>
              </div>
            `).join('')}
          </div>
        </section>
      `;
    }

    if (sec.kind === 'language_cards') {
      return `
        <section class="feed-section">
          <div class="section-head">
            <div><h2>${escapeHtml(sec.title)} ${pinBadge}</h2><p>${escapeHtml(sec.subtitle)}</p></div>
            <button class="chip-btn" data-nav-view="customize">Set Preferred</button>
          </div>
          <div class="card-grid">
            ${sec.items.map((l) => `
              <div class="mood-card" data-filter-language="${escapeHtml(l.code)}"
                   style="background: linear-gradient(135deg, ${escapeHtml(l.color)}, #0f172a)">
                <div>
                  <div style="font-size:1.3rem;font-weight:800;line-height:1.15">${escapeHtml(l.native)}</div>
                  <h3 style="font-size:0.95rem;opacity:0.92;margin-top:4px">${escapeHtml(l.code)}</h3>
                </div>
                <span class="small" style="opacity:0.86">${escapeHtml(l.region)} · ${l.trackCount} track${l.trackCount === 1 ? '' : 's'} →</span>
              </div>
            `).join('')}
          </div>
        </section>
      `;
    }

    if (sec.kind === 'mood_cards') {
      return `
        <section class="feed-section">
          <div class="section-head">
            <div><h2>${escapeHtml(sec.title)} ${pinBadge}</h2><p>${escapeHtml(sec.subtitle)}</p></div>
          </div>
          <div class="card-grid">
            ${sec.items.map((m) => `
              <div class="mood-card" data-filter-mood="${escapeHtml(m.mood)}"
                   style="background: linear-gradient(135deg, ${escapeHtml(m.color)}, #0f172a)">
                <h3>${escapeHtml(m.label)}</h3>
                <span class="small" style="opacity:0.86">${m.trackCount} tracks →</span>
              </div>
            `).join('')}
          </div>
        </section>
      `;
    }

    if (sec.kind === 'artist_cards') {
      return `
        <section class="feed-section">
          <div class="section-head">
            <div><h2>${escapeHtml(sec.title)} ${pinBadge}</h2><p>${escapeHtml(sec.subtitle)}</p></div>
          </div>
          <div class="card-grid">
            ${sec.items.map((a) => `
              <div class="media-card" data-play-artist-radio="${escapeHtml(a.id)}">
                <div class="art-wrap" style="border-radius:50%">
                  <img src="${getArtworkUrl({ title: a.name, accentColor: a.accentColor, secondaryColor: '#111827', artSeed: a.name.length * 13 })}" alt="" />
                  <button class="art-play-btn" title="Start artist radio">▶</button>
                </div>
                <div class="card-title">${escapeHtml(a.name)}</div>
                <div class="card-sub">${escapeHtml(a.genre)} Radio</div>
                <div class="card-meta-row"><span>${(a.monthlyListeners / 1e6).toFixed(2)}M monthly</span></div>
              </div>
            `).join('')}
          </div>
        </section>
      `;
    }

    return `
      <section class="feed-section">
        <div class="section-head">
          <div><h2>${escapeHtml(sec.title)} ${pinBadge}</h2><p>${escapeHtml(sec.subtitle)}</p></div>
          <button class="chip-btn" data-play-section="${escapeHtml(sec.id)}">Play All</button>
        </div>
        <div class="card-grid">
          ${sec.items.map((t) => renderTrackCard(t, sec.title)).join('')}
        </div>
      </section>
    `;
  }).join('');

  const topGenresHtml = (state.feed.topGenres || []).length
    ? `<div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:8px">${state.feed.topGenres.map((g) => `<span class="tag accent">${escapeHtml(g)}</span>`).join('')}</div>`
    : '';

  const langSummary = (state.preferences.preferredLanguages || []).length
    ? state.preferences.preferredLanguages.join(', ')
    : `All ${state.languages?.length || 14} languages`;

  return `
    <div class="hero-banner">
      <div>
        <span class="xs" style="color:var(--accent)">${state.preferences.dynamicAccent ? 'DYNAMIC ARTWORK THEME ACTIVE' : 'CUSTOM ACCENT THEME'} · ${state.preferences.themeMode.toUpperCase()}</span>
        <h1>${greeting}${userName}</h1>
        <p class="muted" style="margin:0">Languages: ${escapeHtml(langSummary)} · Crossfade ${state.preferences.crossfadeSeconds}s · EQ: ${escapeHtml(state.preferences.eqPreset.replace('_', ' '))}</p>
        ${topGenresHtml}
      </div>
      <div class="hero-actions">
        <button class="btn-primary" id="btn-hero-play-mix">▶ Play Personalized Mix</button>
        <button class="btn-secondary" id="btn-hero-yt-songs">▶ Full Songs (YouTube In-App)</button>
        <button class="btn-secondary" id="btn-hero-full-songs">🎵 Audius Free Full</button>
        <button class="btn-secondary" data-nav-view="singers">🌟 All Singers</button>
        <button class="btn-secondary" id="btn-open-upload-modal">⬆ Upload MP3s</button>
      </div>
    </div>
    ${renderLiveNewSongsSection()}
    ${sectionsHtml || '<div class="panel"><h3>All Home sections are hidden</h3><p class="sub">Open Theme & Layout to re-enable your favorite sections.</p><button class="btn-primary" data-nav-view="customize">Customize Home Feed</button></div>'}
  `;
}

function renderLiveNewSongsSection() {
  const live = state.live;
  const countries = [
    { code: 'in', label: 'India' },
    { code: 'us', label: 'Global / US' },
    { code: 'kr', label: 'Korea' },
    { code: 'jp', label: 'Japan' },
    { code: 'mx', label: 'Latin' },
    { code: 'fr', label: 'France' },
    { code: 'br', label: 'Brazil' },
  ];

  const trendingHtml = live.trendingFull?.length ? `
    <div class="section-head" style="margin-top:6px">
      <div>
        <h2>🔥 Live Trending Full Songs <span class="tag accent">AUTO-UPDATED</span></h2>
        <p>Fresh full-length (2–6 min) songs updated automatically every week via Audius</p>
      </div>
      <button class="chip-btn" data-refresh-live="1">🔄 Refresh</button>
    </div>
    <div class="card-grid" style="margin-bottom:26px">
      ${live.trendingFull.slice(0, 6).map((t, idx) => `
        <div class="media-card" data-play-live-trending="${idx}">
          <div class="art-wrap">
            <img src="${escapeHtml(getArtworkUrl(t))}" alt="${escapeHtml(t.title)}" />
            <button class="art-play-btn" aria-label="Play ${escapeHtml(t.title)}">▶</button>
          </div>
          <div class="card-title">${escapeHtml(t.title)}</div>
          <div class="card-sub">${escapeHtml(t.artistName)}</div>
          <div class="card-meta-row"><span>FULL · ${escapeHtml(t.genre)}</span><span>${formatTime(t.durationMs / 1000)}</span></div>
        </div>
      `).join('')}
    </div>
  ` : '';

  const chartsHtml = live.charts?.length ? `
    <div class="card-grid">
      ${live.charts.slice(0, 6).map((t, idx) => {
        const ytUrl = `https://www.youtube.com/results?search_query=${encodeURIComponent(`${t.title} ${t.artistName} official audio`)}`;
        return `
          <div class="media-card" data-play-live-chart="${idx}">
            <div class="art-wrap">
              <img src="${escapeHtml(getArtworkUrl(t))}" alt="${escapeHtml(t.title)}" />
              <button class="art-play-btn" aria-label="Play ${escapeHtml(t.title)}">▶</button>
            </div>
            <div class="card-title">${escapeHtml(t.title)}</div>
            <div class="card-sub">${escapeHtml(t.artistName)}</div>
            <div class="card-meta-row">
              <span>30s · #${idx + 1}</span>
              <button class="chip-btn" data-yt-auto-play="${escapeHtml(`${t.title} ${t.artistName} official audio`)}" data-yt-title="${escapeHtml(t.title)}" data-yt-artist="${escapeHtml(t.artistName)}" style="padding:2px 7px;font-size:0.68rem;border-color:var(--accent-border);color:var(--accent)">▶ Full</button>
            </div>
          </div>
        `;
      }).join('')}
    </div>
  ` : (live.loading
    ? '<div class="panel small muted">Loading latest live releases...</div>'
    : `<div class="panel small muted">${escapeHtml(live.error || 'Connect to internet to see automatically updated new songs!')}</div>`);

  return `
    <section class="feed-section">
      ${trendingHtml}
      <div class="section-head">
        <div>
          <h2>✨ New &amp; Top Releases (Live) <span class="tag accent">AUTO-UPDATED</span></h2>
          <p>Fresh chart hits automatically pulled whenever new songs release — tap ↗ Full for official full audio</p>
        </div>
        <button class="chip-btn" data-refresh-live="1">🔄 Refresh</button>
      </div>
      <div class="filter-chips" style="margin-bottom:14px">
        ${countries.map((c) => `
          <button class="chip-btn ${live.chartCountry === c.code ? 'active' : ''}" data-live-country="${c.code}">${c.label}</button>
        `).join('')}
      </div>
      ${chartsHtml}
    </section>
  `;
}

function renderTrackCard(t, context = 'Home') {
  const isPlaying = state.player.currentTrack?.id === t.id;
  return `
    <div class="media-card ${isPlaying ? 'playing' : ''}" data-play-track="${escapeHtml(t.id)}" data-context="${escapeHtml(context)}">
      <div class="art-wrap">
        <img src="${getArtworkUrl(t)}" alt="${escapeHtml(t.title)}" />
        <button class="art-play-btn" aria-label="Play ${escapeHtml(t.title)}">▶</button>
      </div>
      <div class="card-title">${escapeHtml(t.title)}</div>
      <div class="card-sub">${escapeHtml(t.artistName)}</div>
      <div class="card-meta-row">
        <span>${escapeHtml(t.language || 'English')} · ${escapeHtml(t.genre)}</span>
        <span>${t.liked ? '♥ ' : ''}${t.downloaded ? '↓ ' : ''}${formatTime(t.durationMs / 1000)}</span>
      </div>
    </div>
  `;
}

function renderTrackRow(t, idx, { playlistId = null, canRemove = false } = {}) {
  const isPlaying = state.player.currentTrack?.id === t.id;
  return `
    <div class="track-row ${isPlaying ? 'playing' : ''}">
      <div class="track-idx">${isPlaying ? '▶' : idx + 1}</div>
      <img src="${getArtworkUrl(t)}" alt="" style="cursor:pointer" data-play-track="${escapeHtml(t.id)}" />
      <div style="min-width:0;cursor:pointer" data-play-track="${escapeHtml(t.id)}">
        <div class="card-title">${escapeHtml(t.title)}</div>
        <div class="card-sub">${escapeHtml(t.artistName)} · ${escapeHtml(t.albumTitle)}</div>
      </div>
      <div class="track-hide-sm" style="display:flex;gap:5px;flex-wrap:wrap">
        <span class="tag accent">${escapeHtml(t.language || 'English')}</span>
        <span class="tag">${escapeHtml(t.genre)}</span>
        <span class="tag">${escapeHtml(t.mood)}</span>
      </div>
      <div class="track-hide-sm small muted" style="font-variant-numeric:tabular-nums">${t.bpm} BPM · ${formatTime(t.durationMs / 1000)}</div>
      <div class="track-row-actions">
        <button class="icon-btn ${t.liked ? 'active' : ''}" data-like-track="${escapeHtml(t.id)}" title="Like">${t.liked ? '♥' : '♡'}</button>
        <button class="icon-btn" data-queue-track="${escapeHtml(t.id)}" title="Add to queue">+</button>
        <button class="icon-btn" data-open-add-playlist="${escapeHtml(t.id)}" title="Add to playlist">♫</button>
        <button class="icon-btn ${t.downloaded ? 'active' : ''}" data-download-track="${escapeHtml(t.id)}" title="Offline cache">${t.downloaded ? '✓' : '↓'}</button>
        ${canRemove && playlistId ? `<button class="icon-btn" data-remove-pl-track="${escapeHtml(playlistId)}|${escapeHtml(t.id)}" title="Remove">×</button>` : ''}
      </div>
    </div>
  `;
}

function renderSingersView() {
  const sState = state.singers;
  const list = sState.list || [];
  const countries = sState.countries || [];
  const languages = sState.languages || [];

  return `
    <div class="section-head">
      <div>
        <h2>Global &amp; Indian Singers (${list.length})</h2>
        <p>Every language &amp; country — tap any singer to load &amp; play their real songs live</p>
      </div>
      <button class="btn-secondary" id="btn-singers-clear">Reset Filters</button>
    </div>

    <div class="search-box-row">
      <input id="singer-search-input" class="text-input" type="search" placeholder="Search any singer worldwide (e.g., Arijit Singh, Narayan Gopal, Sidhu, BTS, Bad Bunny...)" value="${escapeHtml(sState.query)}" />
      <button class="btn-primary-sm" id="btn-singer-live-search">Search Live Songs</button>
    </div>

    <div class="filter-chips">
      <button class="chip-btn ${!sState.filterCountry ? 'active' : ''}" data-singer-country="">All Countries</button>
      ${countries.map((c) => `<button class="chip-btn ${sState.filterCountry === c ? 'active' : ''}" data-singer-country="${escapeHtml(c)}">${escapeHtml(c)}</button>`).join('')}
    </div>

    <div class="filter-chips">
      <button class="chip-btn ${!sState.filterLanguage ? 'active' : ''}" data-singer-language="">All Languages</button>
      ${languages.map((l) => `<button class="chip-btn ${sState.filterLanguage === l ? 'active' : ''}" data-singer-language="${escapeHtml(l)}">${escapeHtml(l)}</button>`).join('')}
    </div>

    ${list.length ? `
      <div class="card-grid">
        ${list.map((sg) => `
          <div class="media-card" data-open-singer="${escapeHtml(sg.name)}" data-singer-lang="${escapeHtml(sg.language)}">
            <div class="art-wrap" style="border-radius:50%">
              <img src="${getArtworkUrl({ title: sg.name, accentColor: sg.accentColor, secondaryColor: '#0F172A', artSeed: sg.artSeed })}" alt="${escapeHtml(sg.name)}" />
              <button class="art-play-btn" aria-label="Load songs by ${escapeHtml(sg.name)}">▶</button>
            </div>
            <div class="card-title">${escapeHtml(sg.name)}</div>
            <div class="card-sub">${escapeHtml(sg.language)} · ${escapeHtml(sg.country)}</div>
            <div class="card-meta-row"><span>Real songs →</span></div>
          </div>
        `).join('')}
      </div>
    ` : `
      <div class="panel">
        <h3>"${escapeHtml(sState.query)}" directory me nahi mila — koi baat nahi!</h3>
        <p class="sub">Click below to search this singer LIVE across the global song catalog:</p>
        <button class="btn-primary" id="btn-singer-live-search">🎤 Search "${escapeHtml(sState.query)}" Songs Live</button>
      </div>
    `}
  `;
}

function renderSearchView() {
  const results = state.search.results || { tracks: state.tracks, artists: [], albums: [], playlists: [], facets: { genres: [], moods: [], languages: state.languages } };
  const genres = results.facets?.genres || [...new Set(state.tracks.map((t) => t.genre))];
  const moods = results.facets?.moods || [...new Set(state.tracks.map((t) => t.mood))];
  const languages = results.facets?.languages || state.languages || [];
  const tab = state.search.tab || 'youtube';

  return `
    <div class="section-head">
      <div>
        <h2>Search Songs &amp; Tunes</h2>
        <p>${tab === 'youtube'
          ? 'Official full-length 3–5+ min songs played RIGHT INSIDE Wow Music (100% legal YouTube IFrame Player)'
          : tab === 'full'
            ? 'Full-length 2–6 min free songs via Audius (no API key, no 30s limit!)'
            : tab === 'online'
              ? 'All major singers & Bollywood/Global hits (30s Apple iTunes previews + 1-click ▶ Full In-App)'
              : 'Built-in 15-language studio tunes + all your full uploaded MP3/WAV/M4A songs'}</p>
      </div>
      <div style="display:flex;gap:8px;flex-wrap:wrap">
        <button class="btn-secondary" id="btn-open-yt-key-modal">${state.search.ytConfigured ? '✓ YouTube Key Ready' : '🔑 YouTube Key Setup'}</button>
        <button class="btn-secondary" id="btn-open-upload-modal">⬆ Upload MP3s</button>
      </div>
    </div>

    <div class="search-box-row">
      <input id="search-input" class="text-input" type="search" placeholder="${tab === 'youtube'
        ? 'Search ANY full song or singer: Kesariya, Arijit Singh, Sajjan Raj Vaidya, Diljit, BTS, Bad Bunny...'
        : tab === 'full'
          ? 'Search full-length songs: Hindi lofi, Nepali remix, Punjabi beat, K-Pop, acoustic...'
          : tab === 'online'
            ? 'Search any singer: Arijit Singh, Sajjan Raj Vaidya, Diljit, BTS, Bad Bunny...'
            : 'Search built-in tunes & your uploaded full MP3s...'}" value="${escapeHtml(state.search.query)}" />
      <button class="btn-primary-sm" id="btn-search-submit">Search</button>
      <button class="btn-secondary" id="btn-search-clear">Clear</button>
    </div>

    <div style="display:flex;gap:8px;margin-bottom:14px;flex-wrap:wrap">
      <button class="chip-btn ${tab === 'youtube' ? 'active' : ''}" data-search-tab="youtube">▶ YouTube Full (In-App)</button>
      <button class="chip-btn ${tab === 'full' ? 'active' : ''}" data-search-tab="full">🎵 Audius Full (Free)</button>
      <button class="chip-btn ${tab === 'online' ? 'active' : ''}" data-search-tab="online">🎤 Global Singers (30s)</button>
      <button class="chip-btn ${tab === 'local' ? 'active' : ''}" data-search-tab="local">🎹 Tunes &amp; My MP3s (${results.tracks.length})</button>
    </div>

    <div class="filter-chips">
      <button class="chip-btn ${!state.search.language ? 'active' : ''}" data-search-language="">All Languages</button>
      ${languages.map((l) => {
        const code = typeof l === 'string' ? l : l.code;
        const label = typeof l === 'string' ? l : `${l.native === l.code ? '' : `${l.native} · `}${l.code}`;
        return `<button class="chip-btn ${state.search.language === code ? 'active' : ''}" data-search-language="${escapeHtml(code)}">${escapeHtml(label)}</button>`;
      }).join('')}
    </div>

    ${tab === 'youtube' ? renderYouTubeResultsSection() : tab === 'full' ? renderFullResultsSection() : tab === 'online' ? renderOnlineResultsSection() : `
      <div class="filter-chips">
        <button class="chip-btn ${!state.search.genre ? 'active' : ''}" data-search-genre="">All Genres</button>
        ${genres.map((g) => `<button class="chip-btn ${state.search.genre === g ? 'active' : ''}" data-search-genre="${escapeHtml(g)}">${escapeHtml(g)}</button>`).join('')}
      </div>
      <div class="filter-chips">
        <button class="chip-btn ${!state.search.mood ? 'active' : ''}" data-search-mood="">All Moods</button>
        ${moods.map((m) => `<button class="chip-btn ${state.search.mood === m ? 'active' : ''}" data-search-mood="${escapeHtml(m)}">${escapeHtml(m)}</button>`).join('')}
      </div>

      ${results.artists?.length ? `
        <section class="feed-section">
          <div class="section-head"><h2>Artists</h2></div>
          <div class="quick-grid">
            ${results.artists.map((a) => `
              <div class="quick-tile" data-play-artist-radio="${escapeHtml(a.id)}">
                <img src="${getArtworkUrl({ title: a.name, accentColor: a.accentColor, artSeed: a.name.length * 11 })}" alt="" style="border-radius:50%" />
                <div class="quick-tile-info">
                  <div class="quick-tile-title">${escapeHtml(a.name)}</div>
                  <div class="quick-tile-sub">${escapeHtml(a.genre)} · Start Radio</div>
                </div>
              </div>
            `).join('')}
          </div>
        </section>
      ` : ''}

      <section class="feed-section">
        <div class="section-head">
          <div><h2>Tunes &amp; Uploaded Full Songs (${results.tracks.length})</h2></div>
          ${results.tracks.length ? '<button class="chip-btn" id="btn-play-search-results">Queue All</button>' : ''}
        </div>
        <div class="track-table">
          ${results.tracks.map((t, idx) => renderTrackRow(t, idx)).join('') || '<div class="panel muted">No matching local tracks found. Upload MP3s or switch to Full Songs (Free)!</div>'}
        </div>
      </section>
    `}
  `;
}

function renderYouTubeResultsSection() {
  const pasteBox = `
    <div class="panel" style="margin-bottom:16px">
      <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px;margin-bottom:6px">
        <h3 style="margin:0">Paste Any YouTube Song Link (No API Key Needed!)</h3>
        <span class="tag ${state.search.ytConfigured ? 'accent' : ''}">${state.search.ytConfigured ? 'API Key Connected' : 'Optional Key'}</span>
      </div>
      <p class="sub">Paste any official YouTube URL (or 11-char video ID) to play the FULL 3–5+ min song right inside Wow Music.</p>
      <div style="display:flex;gap:8px;flex-wrap:wrap">
        <input id="yt-url-input" class="text-input" placeholder="https://www.youtube.com/watch?v=... or https://youtu.be/..." style="flex:1;min-width:220px" />
        <button class="btn-primary-sm" id="btn-yt-play-url">▶ Play Full In-App</button>
      </div>
    </div>
  `;

  if (state.search.ytLoading) {
    return `${pasteBox}<div class="panel" style="text-align:center;padding:30px"><strong>Searching official YouTube songs...</strong></div>`;
  }

  if (!state.search.ytConfigured) {
    return `
      ${pasteBox}
      <div class="panel">
        <h3>Enable In-App YouTube Search (Free · 2 Min Setup)</h3>
        <p class="sub">Want to search <strong>Arijit Singh, Sajjan Raj Vaidya, Diljit, BTS, Bad Bunny</strong> and play <strong>FULL songs directly inside Wow Music</strong>? Add a free Google YouTube Data API v3 key once:</p>
        <ol class="small muted" style="padding-left:18px;line-height:1.8;margin:0 0 14px">
          <li>Open <strong>console.cloud.google.com</strong> → Create/select a project</li>
          <li>Enable <strong>YouTube Data API v3</strong></li>
          <li>Go to <strong>Credentials → Create Credentials → API Key</strong> &amp; paste it here</li>
        </ol>
        <button class="btn-primary" id="btn-open-yt-key-modal">🔑 Add Free YouTube API Key</button>
      </div>
    `;
  }

  if (state.search.ytError && !(state.search.ytResults || []).length) {
    return `${pasteBox}<div class="panel"><h3>YouTube Search Error</h3><p class="sub">${escapeHtml(state.search.ytError)}</p><button class="btn-secondary" id="btn-open-yt-key-modal">Update API Key</button></div>`;
  }

  const items = state.search.ytResults || [];
  if (!items.length) {
    return `
      ${pasteBox}
      <div class="panel">
        <h3>Search Any Full Song Worldwide</h3>
        <p class="sub">Pick a starter below or type any song/singer above:</p>
        <div class="filter-chips" style="margin-bottom:0">
          ${['Arijit Singh official', 'Sajjan Raj Vaidya', 'Narayan Gopal', 'Diljit Dosanjh', 'Anirudh Tamil', 'BTS official', 'Bad Bunny', 'YOASOBI', 'Shreya Ghoshal'].map((q) => (
            `<button class="chip-btn" data-quick-yt="${escapeHtml(q)}">${escapeHtml(q)}</button>`
          )).join('')}
        </div>
      </div>
    `;
  }

  return `
    ${pasteBox}
    <section class="feed-section">
      <div class="section-head">
        <div><h2>Official Full Songs (${items.length})</h2><p>Click any song to play full-length right inside Wow Music</p></div>
      </div>
      <div class="track-table">
        ${items.map((t, idx) => `
          <div class="track-row" data-play-yt-id="${escapeHtml(t.videoId)}" data-yt-title="${escapeHtml(t.title)}" data-yt-artist="${escapeHtml(t.artistName)}" style="cursor:pointer">
            <div class="track-idx">▶</div>
            <img src="${escapeHtml(t.thumbnail)}" alt="" style="object-fit:cover" />
            <div style="min-width:0">
              <div class="card-title">${escapeHtml(t.title)}</div>
              <div class="card-sub">${escapeHtml(t.artistName)}</div>
            </div>
            <div class="track-hide-sm"><span class="tag accent">FULL · YOUTUBE</span></div>
            <div class="track-hide-sm small muted">${escapeHtml(t.publishedAt || '')}</div>
            <div class="track-row-actions">
              <button class="chip-btn active" style="padding:4px 10px;font-size:0.74rem">▶ Play</button>
            </div>
          </div>
        `).join('')}
      </div>
    </section>
  `;
}

function renderFullResultsSection() {
  if (state.search.fullLoading) {
    return `<div class="panel" style="text-align:center;padding:34px"><strong>Searching full-length songs...</strong><p class="muted small">Loading 2–6 minute free streams from Audius</p></div>`;
  }
  const items = state.search.fullResults || [];
  if (state.search.fullError && !items.length) {
    return `
      <div class="panel">
        <h3>Full-Song Search Unavailable</h3>
        <p class="sub">${escapeHtml(state.search.fullError)}</p>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <button class="btn-primary-sm" id="btn-open-upload-modal">⬆ Upload Full MP3s</button>
          <button class="btn-secondary" data-search-tab="local">Open Local Tunes</button>
        </div>
      </div>
    `;
  }
  if (!items.length) {
    return `
      <div class="panel">
        <h3>Play Full-Length Songs Free (No 30s Cap)</h3>
        <p class="sub">Pick a style/language starter below, or upload your own full MP3/M4A library:</p>
        <div class="filter-chips" style="margin-bottom:0">
          ${['Hindi lofi', 'Bollywood remix', 'Nepali', 'Punjabi beat', 'Tamil remix', 'Telugu', 'K-Pop', 'Acoustic guitar', 'Workout EDM', 'Spanish latin'].map((q) => (
            `<button class="chip-btn" data-quick-full="${escapeHtml(q)}">${escapeHtml(q)}</button>`
          )).join('')}
        </div>
      </div>
    `;
  }

  return `
    <section class="feed-section">
      <div class="section-head">
        <div><h2>Full-Length Songs (${items.length})</h2><p>Full 2–6 min legal streams via Audius — click any song to play completely</p></div>
        <button class="chip-btn" id="btn-play-full-results">Play All</button>
      </div>
      <div class="track-table">
        ${items.map((t, idx) => {
          const isPlaying = state.player.currentTrack?.id === t.id;
          return `
            <div class="track-row ${isPlaying ? 'playing' : ''}" data-play-full-idx="${idx}" style="cursor:pointer">
              <div class="track-idx">${isPlaying ? '▶' : idx + 1}</div>
              <img src="${escapeHtml(getArtworkUrl(t))}" alt="" />
              <div style="min-width:0">
                <div class="card-title">${escapeHtml(t.title)}</div>
                <div class="card-sub">${escapeHtml(t.artistName)} · ${escapeHtml(t.albumTitle)}</div>
              </div>
              <div class="track-hide-sm" style="display:flex;gap:5px;flex-wrap:wrap">
                <span class="tag accent">FULL SONG</span>
                <span class="tag">${escapeHtml(t.genre)}</span>
              </div>
              <div class="track-hide-sm small muted">${formatTime(t.durationMs / 1000)}</div>
              <div class="track-row-actions">
                <button class="icon-btn" data-queue-full-idx="${idx}" title="Add to queue">+</button>
              </div>
            </div>
          `;
        }).join('')}
      </div>
    </section>
  `;
}

function renderOnlineResultsSection() {
  if (state.search.onlineLoading) {
    return `<div class="panel" style="text-align:center;padding:34px"><strong>Searching global singers...</strong><p class="muted small">Fetching tracks &amp; album art</p></div>`;
  }
  const items = state.search.onlineResults || [];
  if (state.search.onlineError && !items.length) {
    return `
      <div class="panel">
        <h3>Online Search Unavailable</h3>
        <p class="sub">${escapeHtml(state.search.onlineError)}</p>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <button class="btn-primary-sm" data-search-tab="full">Try Full Songs (Free)</button>
          <button class="btn-secondary" id="btn-open-upload-modal">⬆ Upload MP3s</button>
        </div>
      </div>
    `;
  }
  if (!items.length) {
    return `
      <div class="panel">
        <h3>Search Any Major Singer Worldwide</h3>
        <p class="sub">Note: Due to record-label licensing, unauthenticated Apple iTunes previews are limited to <strong>30 seconds</strong>. Click <strong>↗ Full</strong> on any song to open the official full version on YouTube, or use <strong>Full Songs (Free)</strong> / <strong>Upload MP3s</strong> for full in-app playback!</p>
        <div class="filter-chips" style="margin-bottom:0">
          ${['Arijit Singh', 'Sajjan Raj Vaidya', 'Diljit Dosanjh', 'Anirudh Tamil', 'Telugu hits', 'BTS', 'Bad Bunny', 'Taylor Swift', 'Shreya Ghoshal', 'Narayan Gopal'].map((q) => (
            `<button class="chip-btn" data-quick-online="${escapeHtml(q)}">${escapeHtml(q)}</button>`
          )).join('')}
        </div>
      </div>
    `;
  }

  return `
    <section class="feed-section">
      <div class="section-head">
        <div>
          <h2>Global Singers (${items.length})</h2>
          <p>Apple iTunes legally limits free previews to 30s — tap <strong>↗ Full</strong> for official full song, or upload MP3s for full in-app EQ playback.</p>
        </div>
        <button class="chip-btn" id="btn-play-online-results">Play Previews</button>
      </div>
      <div class="track-table">
        ${items.map((t, idx) => {
          const isPlaying = state.player.currentTrack?.id === t.id;
          const ytUrl = `https://www.youtube.com/results?search_query=${encodeURIComponent(`${t.title} ${t.artistName} official audio`)}`;
          return `
            <div class="track-row ${isPlaying ? 'playing' : ''}" data-play-online-idx="${idx}" style="cursor:pointer">
              <div class="track-idx">${isPlaying ? '▶' : idx + 1}</div>
              <img src="${escapeHtml(getArtworkUrl(t))}" alt="" />
              <div style="min-width:0">
                <div class="card-title">${escapeHtml(t.title)}</div>
                <div class="card-sub">${escapeHtml(t.artistName)} · ${escapeHtml(t.albumTitle)}</div>
              </div>
              <div class="track-hide-sm" style="display:flex;gap:5px;flex-wrap:wrap">
                <span class="tag">30s PREVIEW</span>
                <span class="tag">${escapeHtml(t.genre)}</span>
              </div>
              <div class="track-hide-sm small muted">${formatTime((t.fullDurationMs || 30000) / 1000)}</div>
              <div class="track-row-actions">
                <button class="chip-btn active" data-yt-auto-play="${escapeHtml(`${t.title} ${t.artistName} official audio`)}" data-yt-title="${escapeHtml(t.title)}" data-yt-artist="${escapeHtml(t.artistName)}" style="padding:4px 8px;font-size:0.72rem" title="Play full official song in-app">▶ Full</button>
                <a class="chip-btn" href="${ytUrl}" target="_blank" rel="noopener noreferrer" data-external-link="1" title="Open on YouTube" style="text-decoration:none;font-size:0.72rem;padding:4px 7px">↗</a>
                <button class="icon-btn" data-queue-online-idx="${idx}" title="Add preview to queue">+</button>
              </div>
            </div>
          `;
        }).join('')}
      </div>
    </section>
  `;
}

function renderLibraryView() {
  const likedTracks = state.tracks.filter((t) => t.liked);
  return `
    <div class="section-head">
      <div><h2>Your Library</h2><p>Standard, collaborative, smart auto-playlists & offline downloads</p></div>
      <div style="display:flex;gap:8px;flex-wrap:wrap">
        <button class="btn-secondary" id="btn-open-upload-modal">⬆ Upload Song</button>
        <button class="btn-secondary" id="btn-lib-new-smart">+ Smart Playlist</button>
        <button class="btn-primary" id="btn-lib-new-playlist">+ New Playlist</button>
      </div>
    </div>

    <section class="feed-section">
      <div class="section-head"><h2>Playlists (${state.playlists.length})</h2></div>
      <div class="card-grid">
        ${state.playlists.map((pl) => `
          <div class="media-card" data-open-playlist="${escapeHtml(pl.id)}">
            <div class="art-wrap">
              <img src="${getArtworkUrl({ title: pl.title, accentColor: pl.accentColor, secondaryColor: '#111827', artSeed: pl.title.length * 19 })}" alt="" />
              <button class="art-play-btn" data-play-playlist="${escapeHtml(pl.id)}" title="Play playlist">▶</button>
            </div>
            <div class="card-title">${escapeHtml(pl.title)}</div>
            <div class="card-sub">${pl.trackCount} tracks · ${pl.isSmart ? 'Smart Auto' : pl.isCollaborative ? 'Collaborative' : 'Playlist'}</div>
            <div class="card-meta-row">
              <span>${pl.isSmart ? 'Rule-based' : `${pl.collaborators?.length || 0} collabs`}</span>
              <span>${formatTime(pl.totalDurationMs / 1000)}</span>
            </div>
          </div>
        `).join('')}
      </div>
    </section>

    <section class="feed-section">
      <div class="section-head">
        <div><h2>Offline Downloads (${state.offlineDownloads.length})</h2><p>Cached locally in Service Worker Cache Storage · ${formatBytes(state.offlineBytes)}</p></div>
      </div>
      ${state.offlineDownloads.length ? `
        <div class="track-table">
          ${state.offlineDownloads.map((d, i) => `
            <div class="track-row">
              <div class="track-idx">${i + 1}</div>
              <img src="${getArtworkUrl(d)}" alt="" data-play-track="${escapeHtml(d.trackId)}" style="cursor:pointer" />
              <div style="cursor:pointer" data-play-track="${escapeHtml(d.trackId)}">
                <div class="card-title">${escapeHtml(d.title)}</div>
                <div class="card-sub">${escapeHtml(d.artistName)}</div>
              </div>
              <div class="track-hide-sm"><span class="tag accent">${escapeHtml(d.qualityTier.toUpperCase())}</span></div>
              <div class="track-hide-sm small muted">${formatBytes(d.sizeBytes)}</div>
              <div class="track-row-actions">
                <button class="btn-danger" data-remove-offline="${escapeHtml(d.trackId)}">Remove</button>
              </div>
            </div>
          `).join('')}
        </div>
      ` : '<div class="panel muted">No offline tracks yet. Click the ↓ icon on any track to save it for offline playback.</div>'}
    </section>

    <section class="feed-section">
      <div class="section-head"><h2>Liked Tracks (${likedTracks.length})</h2></div>
      <div class="track-table">
        ${likedTracks.map((t, idx) => renderTrackRow(t, idx)).join('') || '<div class="panel muted">Tap ♥ on tracks you love to personalize your feed.</div>'}
      </div>
    </section>
  `;
}

function renderPlaylistDetailView() {
  const pl = state.playlists.find((p) => p.id === state.activePlaylistId);
  if (!pl) {
    return `<div class="panel"><h3>Playlist not found</h3><button class="btn-primary" data-nav-view="library">Back to Library</button></div>`;
  }
  const canEdit = Boolean(state.user && !pl.isSmart && (pl.ownerId === state.user.id || pl.isCollaborative));
  const rulesSummary = pl.isSmart && pl.smartRules
    ? (pl.smartRules.rules || []).map((r) => `${r.field} ${r.op} ${r.value}`).join(' · ')
    : '';

  return `
    <button class="chip-btn" data-nav-view="library" style="margin-bottom:14px">← Back to Library</button>
    <div class="hero-banner">
      <div style="display:flex;align-items:center;gap:18px;flex-wrap:wrap">
        <img src="${getArtworkUrl({ title: pl.title, accentColor: pl.accentColor, secondaryColor: '#111827', artSeed: pl.title.length * 19 })}"
             style="width:116px;height:116px;border-radius:16px;box-shadow:var(--shadow)" alt="" />
        <div>
          <div style="display:flex;gap:6px;margin-bottom:6px">
            <span class="tag accent">${pl.isSmart ? 'SMART AUTO-PLAYLIST' : pl.isCollaborative ? 'COLLABORATIVE' : 'PLAYLIST'}</span>
            ${pl.collaborators?.length ? `<span class="tag">${pl.collaborators.length + 1} members</span>` : ''}
          </div>
          <h1 style="margin:0 0 4px">${escapeHtml(pl.title)}</h1>
          <p class="muted" style="margin:0">${escapeHtml(pl.description || 'Custom Wow Music collection')}</p>
          ${rulesSummary ? `<p class="small" style="color:var(--accent);margin:6px 0 0">Auto-rules: ${escapeHtml(rulesSummary)}</p>` : ''}
        </div>
      </div>
      <div class="hero-actions">
        <button class="btn-primary" data-play-playlist="${escapeHtml(pl.id)}">▶ Play</button>
        ${!pl.isSmart && state.user?.id === pl.ownerId ? `<button class="btn-secondary" data-invite-collab="${escapeHtml(pl.id)}">+ Invite Collaborator</button>` : ''}
        ${state.user?.id === pl.ownerId ? `<button class="btn-danger" data-delete-playlist="${escapeHtml(pl.id)}">Delete</button>` : ''}
      </div>
    </div>

    <div class="track-table">
      ${pl.tracks.map((t, idx) => renderTrackRow(t, idx, { playlistId: pl.id, canRemove: canEdit })).join('') || '<div class="panel muted">No tracks in this playlist yet. Use the ♫ button on any track to add it here.</div>'}
    </div>
  `;
}

function renderCustomizeView() {
  const p = state.preferences;
  const layout = p.homeLayout || [];
  return `
    <div class="section-head">
      <div><h2>Theme & Modular Layout Studio</h2><p>Personalize colors, contrast modes, card density, and drag-and-drop home sections</p></div>
      <button class="chip-btn" id="btn-reset-layout">Reset Defaults</button>
    </div>

    <div class="panel-grid">
      <div class="panel">
        <h3>Appearance & Dynamic Accent</h3>
        <p class="sub">Switches seamlessly between Light, Dark, and true-black AMOLED surfaces.</p>

        <div class="mode-selector">
          ${['light', 'dark', 'amoled'].map((m) => `
            <button class="mode-card ${p.themeMode === m ? 'active' : ''}" data-set-theme="${m}">
              ${m === 'amoled' ? 'AMOLED' : m[0].toUpperCase() + m.slice(1)}
            </button>
          `).join('')}
        </div>

        <div class="setting-row">
          <div>
            <strong>Dynamic Artwork Accent</strong>
            <div class="small muted">Extract primary & secondary colors from the active album cover</div>
          </div>
          <label class="switch">
            <input type="checkbox" id="toggle-dynamic-accent" ${p.dynamicAccent ? 'checked' : ''} />
            <span class="slider-toggle"></span>
          </label>
        </div>

        <div style="padding:12px 0">
          <div class="small" style="font-weight:600;margin-bottom:4px">Manual Accent Swatch ${p.dynamicAccent ? '(used when dynamic is off)' : '(active)'}</div>
          <div class="swatch-row">
            ${ACCENT_SWATCHES.map((hex) => `
              <button class="swatch ${p.accentOverride === hex ? 'active' : ''}" style="background:${hex}" data-set-accent="${hex}" title="${hex}"></button>
            `).join('')}
          </div>
        </div>

        <div style="padding-top:10px">
          <div class="small" style="font-weight:600;margin-bottom:8px">Card Density</div>
          <div style="display:flex;gap:8px">
            ${['compact', 'comfortable', 'spacious'].map((d) => `
              <button class="chip-btn ${p.cardDensity === d ? 'active' : ''}" data-set-density="${d}">${d[0].toUpperCase() + d.slice(1)}</button>
            `).join('')}
          </div>
        </div>
      </div>

      <div class="panel" style="grid-column:1 / -1">
        <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px;margin-bottom:6px">
          <h3 style="margin:0">Preferred Music Languages</h3>
          <button class="chip-btn ${(p.preferredLanguages || []).length === 0 ? 'active' : ''}" id="btn-lang-all">All Languages (Mixed)</button>
        </div>
        <p class="sub">Pick your favorites to boost them at the top of Quick Picks — songs in every other language stay accessible in Search &amp; Explore.</p>
        <div class="filter-chips" style="margin-bottom:0">
          ${(state.languages || []).map((l) => {
            const active = (p.preferredLanguages || []).includes(l.code);
            return `<button class="chip-btn ${active ? 'active' : ''}" data-toggle-pref-lang="${escapeHtml(l.code)}">${escapeHtml(l.native !== l.code ? `${l.native} · ${l.code}` : l.code)}</button>`;
          }).join('')}
        </div>
      </div>

      <div class="panel">
        <h3>Modular Home Feed Builder</h3>
        <p class="sub">Drag rows to reorder, pin favorites to the top, or hide sections you don't need.</p>
        <div id="layout-builder-list" class="layout-list">
          ${layout.map((sec, idx) => `
            <div class="layout-item ${sec.enabled ? '' : 'disabled'}" draggable="true" data-layout-index="${idx}">
              <span class="drag-handle" title="Drag to reorder">⋮⋮</span>
              <span class="layout-title">${escapeHtml(sec.title)}</span>
              <button class="chip-btn ${sec.pinned ? 'active' : ''}" data-layout-pin="${idx}" title="Pin to top">📌</button>
              <button class="icon-btn-sm" data-layout-move="${idx}|-1" title="Move up">↑</button>
              <button class="icon-btn-sm" data-layout-move="${idx}|1" title="Move down">↓</button>
              <label class="switch">
                <input type="checkbox" data-layout-toggle="${idx}" ${sec.enabled ? 'checked' : ''} />
                <span class="slider-toggle"></span>
              </label>
            </div>
          `).join('')}
        </div>
      </div>
    </div>
  `;
}

function renderAdminView() {
  if (!state.user) {
    return `
      <div class="panel" style="max-width:520px;margin:28px auto;text-align:center">
        <h2>🛡️ Admin Dashboard</h2>
        <p class="sub">Sign in with an admin account to manage users, tracks, OTP logs, integrations &amp; database exports.</p>
        <p class="small muted" style="margin-bottom:16px">Demo Admin: <code>demo@wowmusic.app</code> / <code>Password123!</code></p>
        <button class="btn-primary" id="btn-admin-signin">Sign In as Admin</button>
      </div>
    `;
  }
  if (state.user.role !== 'admin') {
    return `
      <div class="panel" style="max-width:520px;margin:28px auto;text-align:center">
        <h2>Access Restricted</h2>
        <p class="sub">Your account (<strong>${escapeHtml(state.user.email)}</strong>) has role <code>${escapeHtml(state.user.role)}</code>. Admin access is required.</p>
        <button class="btn-secondary" data-nav-view="home">← Back to Home</button>
      </div>
    `;
  }

  const adm = state.admin;
  if (adm.loading && !adm.overview) {
    return `<div class="panel" style="text-align:center;padding:34px"><strong>Loading Admin Dashboard...</strong></div>`;
  }
  if (adm.error && !adm.overview) {
    return `<div class="panel"><h3>Admin Error</h3><p class="sub">${escapeHtml(adm.error)}</p><button class="btn-primary" id="btn-admin-refresh">Retry</button></div>`;
  }

  const st = adm.overview?.stats || {};
  const integ = adm.overview?.integrations || {};
  const byLang = adm.overview?.byLanguage || [];
  const otps = adm.overview?.recentOtps || [];
  const users = adm.users || [];
  const filter = (adm.trackFilter || '').trim().toLowerCase();
  const tracks = (state.tracks || []).filter((t) => (
    !filter ||
    t.title.toLowerCase().includes(filter) ||
    t.artistName.toLowerCase().includes(filter) ||
    (t.language || '').toLowerCase().includes(filter)
  ));

  const kpiCard = (label, value, sub = '') => `
    <div class="panel" style="padding:16px">
      <div class="xs muted">${escapeHtml(label)}</div>
      <div style="font-size:1.75rem;font-weight:800;margin:4px 0;color:var(--accent)">${escapeHtml(String(value ?? 0))}</div>
      <div class="small muted">${escapeHtml(sub)}</div>
    </div>
  `;

  return `
    <div class="section-head">
      <div>
        <h2>🛡️ Admin Dashboard</h2>
        <p>Live platform stats, user &amp; catalog management, OTP logs, provider status &amp; 1-click DB exports</p>
      </div>
      <div style="display:flex;gap:8px;flex-wrap:wrap">
        <button class="btn-secondary" id="btn-admin-refresh">🔄 Refresh</button>
        <button class="btn-secondary" id="btn-admin-upload">⬆ Upload Song</button>
      </div>
    </div>

    <div class="card-grid" style="margin-bottom:20px;grid-template-columns:repeat(auto-fit,minmax(165px,1fr))">
      ${kpiCard('TOTAL TRACKS', st.tracks, `${st.uploads || 0} uploads · ${st.tunes || 0} tunes`)}
      ${kpiCard('LANGUAGES', st.languages, `${st.artists || 0} artists · ${st.albums || 0} albums`)}
      ${kpiCard('USERS', st.users, `${st.playlists || 0} playlists`)}
      ${kpiCard('TOTAL PLAYS', st.totalPlays, `${st.likes || 0} likes · ${st.downloads || 0} offline`)}
    </div>

    <div class="panel-grid" style="margin-bottom:20px">
      <div class="panel">
        <h3>Integrations &amp; Providers</h3>
        <p class="sub">Quickly inspect or configure your live OTP &amp; YouTube API keys.</p>
        <div class="setting-row">
          <span>📧 Email OTP</span>
          <span class="tag ${integ.emailConfigured ? 'accent' : ''}">${integ.emailConfigured ? 'RESEND LIVE' : 'DEV MODE'}</span>
        </div>
        <div class="setting-row">
          <span>📱 Phone SMS OTP</span>
          <span class="tag ${integ.smsConfigured ? 'accent' : ''}">${integ.smsConfigured ? 'TWILIO LIVE' : 'DEV MODE'}</span>
        </div>
        <div class="setting-row">
          <span>▶ YouTube Full Search</span>
          <span class="tag ${integ.youtubeConfigured ? 'accent' : ''}">${integ.youtubeConfigured ? 'API KEY READY' : 'NOT SET'}</span>
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:12px">
          <button class="btn-secondary" id="btn-open-otp-config">⚙ Setup OTP Keys</button>
          <button class="btn-secondary" id="btn-open-yt-key-modal">🔑 Setup YouTube Key</button>
        </div>
      </div>

      <div class="panel">
        <h3>1-Click Database Export</h3>
        <p class="sub">Download your live SQLite data in any format — no manual command needed.</p>
        <div style="display:flex;flex-direction:column;gap:8px">
          <button class="btn-primary" data-admin-export="/api/admin/export/sqlite">⬇ Download Viewer-Ready SQLite (.sqlite)</button>
          <button class="btn-secondary" data-admin-export="/api/admin/export/tracks.csv">⬇ Export Tracks as CSV (Excel)</button>
          <button class="btn-secondary" data-admin-export="/api/admin/export/json">⬇ Export Full Database JSON</button>
        </div>
        <p class="xs muted" style="margin:10px 0 0">The exported <code>.sqlite</code> uses standard rollback format so it opens directly in <strong>inloop.github.io/sqlite-viewer</strong> &amp; DB Browser for SQLite.</p>
      </div>
    </div>

    <div class="panel" style="margin-bottom:20px">
      <h3>Tracks by Language (${byLang.length})</h3>
      <p class="sub">Distribution across your catalog</p>
      <div class="filter-chips" style="margin-bottom:0">
        ${byLang.map((row) => `<span class="tag accent">${escapeHtml(row.language)}: ${row.trackCount} track${row.trackCount === 1 ? '' : 's'} · ${row.plays} plays</span>`).join('')}
      </div>
    </div>

    <div class="panel" style="margin-bottom:20px">
      <h3>Users (${users.length})</h3>
      <p class="sub">Manage roles and subscription tiers</p>
      <div class="track-table">
        ${users.map((u) => `
          <div class="track-row" style="grid-template-columns:minmax(150px,1.5fr) minmax(110px,1fr) 110px 110px auto">
            <div style="min-width:0">
              <div class="card-title">${escapeHtml(u.displayName)} ${u.id === state.user.id ? '<span class="tag accent">YOU</span>' : ''}</div>
              <div class="card-sub">${escapeHtml(u.phone || u.email)} · ${escapeHtml(u.authProvider || 'local')}</div>
            </div>
            <div class="track-hide-sm small muted">@${escapeHtml(u.username)}</div>
            <select class="select-input" style="padding:5px 8px;font-size:0.8rem" data-admin-user-role="${escapeHtml(u.id)}">
              ${['listener', 'artist', 'admin'].map((r) => `<option value="${r}" ${u.role === r ? 'selected' : ''}>${r}</option>`).join('')}
            </select>
            <select class="select-input" style="padding:5px 8px;font-size:0.8rem" data-admin-user-sub="${escapeHtml(u.id)}">
              ${['free', 'plus', 'lossless'].map((s) => `<option value="${s}" ${u.subscription === s ? 'selected' : ''}>${s}</option>`).join('')}
            </select>
            ${u.id !== state.user.id
              ? `<button class="btn-danger" data-admin-del-user="${escapeHtml(u.id)}" style="padding:5px 10px">Delete</button>`
              : '<span class="xs muted">—</span>'}
          </div>
        `).join('')}
      </div>
    </div>

    <div class="panel" style="margin-bottom:20px">
      <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px;margin-bottom:10px">
        <div><h3 style="margin:0">Catalog Tracks (${tracks.length})</h3><p class="sub" style="margin:2px 0 0">Manage built-in tunes &amp; uploaded full MP3s</p></div>
        <input id="admin-track-filter" class="text-input" placeholder="Filter title, artist, language..." value="${escapeHtml(adm.trackFilter)}" style="max-width:260px;padding:7px 11px;font-size:0.84rem" />
      </div>
      <div class="track-table" style="max-height:420px;overflow-y:auto">
        ${tracks.map((t, idx) => `
          <div class="track-row">
            <div class="track-idx">${idx + 1}</div>
            <img src="${escapeHtml(getArtworkUrl(t))}" alt="" style="cursor:pointer" data-play-track="${escapeHtml(t.id)}" />
            <div style="min-width:0">
              <div class="card-title">${escapeHtml(t.title)}</div>
              <div class="card-sub">${escapeHtml(t.artistName)} · ${escapeHtml(t.language || 'English')}</div>
            </div>
            <div class="track-hide-sm"><span class="tag ${t.sourceType === 'upload' ? 'accent' : ''}">${t.sourceType === 'upload' ? 'UPLOAD' : 'TUNE'}</span></div>
            <div class="track-hide-sm small muted">${t.playCount} plays</div>
            <div class="track-row-actions">
              <button class="btn-danger" data-admin-del-track="${escapeHtml(t.id)}" style="padding:4px 9px">Delete</button>
            </div>
          </div>
        `).join('') || '<div class="muted small">No tracks match filter.</div>'}
      </div>
    </div>

    <div class="panel">
      <h3>Recent OTP Activity (${otps.length})</h3>
      <p class="sub">Latest 15 OTP verification attempts (codes &amp; hashes are never shown)</p>
      <div class="track-table">
        ${otps.map((o) => `
          <div class="track-row" style="grid-template-columns:1.5fr 80px 90px 100px 1fr">
            <div class="card-title">${escapeHtml(o.identifier)}</div>
            <div><span class="tag">${escapeHtml(o.channel.toUpperCase())}</span></div>
            <div class="small muted">${o.attempts} tries</div>
            <div><span class="tag ${o.verified ? 'accent' : ''}">${o.verified ? 'VERIFIED' : o.expired ? 'EXPIRED' : 'ACTIVE'}</span></div>
            <div class="small muted">${escapeHtml(o.createdAt.replace('T', ' ').slice(0, 19))}</div>
          </div>
        `).join('') || '<div class="muted small">No OTP requests logged yet.</div>'}
      </div>
    </div>
  `;
}

function renderAudioView() {
  const p = state.preferences;
  return `
    <div class="section-head">
      <div><h2>Audio Engine & Equalizer Studio</h2><p>Real 5-band Web Audio API Biquad filters, dual-deck crossfade & quality tiers</p></div>
    </div>

    <div class="panel-grid">
      <div class="panel">
        <h3>5-Band Parametric Equalizer</h3>
        <p class="sub">Changes shape the live audio output in real time.</p>

        <div class="eq-presets">
          ${Object.keys(EQ_PRESETS).map((key) => `
            <button class="chip-btn ${p.eqPreset === key ? 'active' : ''}" data-eq-preset="${key}">
              ${key.replace('_', ' ').replace(/\b\w/g, (c) => c.toUpperCase())}
            </button>
          `).join('')}
          ${p.eqPreset === 'custom' ? '<span class="tag accent">Custom</span>' : ''}
        </div>

        <div class="eq-rack">
          ${EQ_BANDS_META.map((b, idx) => {
            const val = p.eqBands?.[idx] ?? 0;
            return `
              <div class="eq-band">
                <span class="eq-db" id="eq-val-${idx}">${val > 0 ? `+${val}` : val} dB</span>
                <input type="range" min="-12" max="12" step="1" value="${val}" data-eq-band="${idx}" aria-label="${b.label} gain" />
                <span class="eq-freq">${b.label}</span>
              </div>
            `;
          }).join('')}
        </div>
      </div>

      <div class="panel">
        <h3>Playback & Transitions</h3>
        <p class="sub">Tune track handoffs, loudness matching, and sleep timer behavior.</p>

        <div class="setting-row">
          <div style="flex:1">
            <strong>Crossfade Duration: <span id="crossfade-label">${p.crossfadeSeconds}s</span></strong>
            <div class="small muted">Equal-power dual-deck blend (0–12 seconds)</div>
            <input id="crossfade-slider" type="range" min="0" max="12" step="1" value="${p.crossfadeSeconds}" style="width:100%;margin-top:8px" />
          </div>
        </div>

        <div class="setting-row">
          <div>
            <strong>Gapless Playback</strong>
            <div class="small muted">Zero silence between album or queue tracks</div>
          </div>
          <label class="switch">
            <input type="checkbox" id="toggle-gapless" ${p.gaplessPlayback ? 'checked' : ''} />
            <span class="slider-toggle"></span>
          </label>
        </div>

        <div class="setting-row">
          <div>
            <strong>Volume Normalization</strong>
            <div class="small muted">Soft dynamics compression for consistent loudness</div>
          </div>
          <label class="switch">
            <input type="checkbox" id="toggle-normalize" ${p.normalizeVolume ? 'checked' : ''} />
            <span class="slider-toggle"></span>
          </label>
        </div>

        <div class="setting-row">
          <div>
            <strong>Sleep Timer</strong>
            <div class="small muted">${state.player.sleepMinutes ? `Fading out in ~${state.player.sleepMinutes} min` : 'Auto-pause after selected duration'}</div>
          </div>
          <div style="display:flex;gap:5px;flex-wrap:wrap">
            ${[0, 5, 15, 30, 60].map((m) => `
              <button class="chip-btn ${state.player.sleepMinutes === m && m > 0 ? 'active' : ''}" data-set-sleep="${m}">${m === 0 ? 'Off' : `${m}m`}</button>
            `).join('')}
          </div>
        </div>
      </div>

      <div class="panel" style="grid-column:1 / -1">
        <h3>Streaming & Offline Quality Tiers</h3>
        <p class="sub">Switches the HTTP Range audio stream rendition immediately on the next play or download.</p>
        <div class="quick-grid">
          ${QUALITY_OPTIONS.map((q) => `
            <div class="quick-tile ${p.audioQuality === q.id ? 'playing' : ''}" data-set-quality="${q.id}">
              <div class="quick-tile-info">
                <div class="quick-tile-title">${q.label} ${p.audioQuality === q.id ? '· Active' : ''}</div>
                <div class="quick-tile-sub">${q.desc}</div>
              </div>
              <span class="tag ${p.audioQuality === q.id ? 'accent' : ''}">${q.id.toUpperCase()}</span>
            </div>
          `).join('')}
        </div>
      </div>
    </div>
  `;
}

export function renderPlayerChrome() {
  const t = state.player.currentTrack;
  const isPlaying = state.player.isPlaying;
  const art = t ? getArtworkUrl(t) : '/assets/wow-music-logo.png';

  const setText = (id, val) => { const el = document.getElementById(id); if (el) el.textContent = val; };
  const setSrc = (id, val) => { const el = document.getElementById(id); if (el && el.src !== val) el.src = val; };

  setSrc('mini-cover', art);
  setSrc('fs-cover', art);
  setText('mini-title', t ? t.title : 'Select a track');
  setText('mini-artist', t ? `${t.artistName}${state.player.playingOffline ? ' · Offline' : ''}` : 'Wow Music Studio');
  setText('fs-title', t ? t.title : 'Select a track');
  setText('fs-artist', t ? `${t.artistName} — ${t.albumTitle}` : '—');
  setText('fs-source-label', state.player.sourceContext || 'Home Feed');
  setText('fs-language-badge', t ? (t.language || 'English').toUpperCase() : 'ALL');
  setText('fs-mood-badge', t ? t.mood : '—');
  setText('fs-bpm-badge', t ? `${t.bpm} BPM` : '—');
  setText('fs-quality-badge', t?.sourceType === 'online'
    ? (t?.isFullLength ? 'FULL SONG · AUDIUS' : '30s PREVIEW · ITUNES')
    : t?.sourceType === 'upload'
      ? 'UPLOADED FULL SONG'
      : `${state.preferences.audioQuality.replace('_', ' ').toUpperCase()}${state.player.playingOffline ? ' · CACHED' : ''}`);
  setText('fs-crossfade-badge', state.preferences.crossfadeSeconds > 0 ? `Crossfade ${state.preferences.crossfadeSeconds}s` : 'Gapless');
  setText('btn-mini-quality', state.preferences.audioQuality.replace('data_saver', 'SAVER').toUpperCase());
  setText('btn-fs-sleep', state.player.sleepMinutes ? `Sleep: ${state.player.sleepMinutes}m` : 'Sleep: Off');

  document.getElementById('icon-play')?.classList.toggle('hidden', isPlaying);
  document.getElementById('icon-pause')?.classList.toggle('hidden', !isPlaying);
  const fsPlay = document.getElementById('btn-fs-play');
  if (fsPlay) fsPlay.textContent = isPlaying ? '❚❚' : '▶';

  const likeChar = t?.liked ? '♥' : '♡';
  ['btn-mini-like', 'btn-fs-like'].forEach((id) => {
    const btn = document.getElementById(id);
    if (btn) { btn.textContent = likeChar; btn.classList.toggle('active', Boolean(t?.liked)); }
  });

  ['btn-mini-download', 'btn-fs-download'].forEach((id) => {
    const btn = document.getElementById(id);
    if (btn) {
      btn.classList.toggle('active', Boolean(t?.downloaded));
      if (id === 'btn-fs-download') btn.textContent = t?.downloaded ? '✓ Saved Offline' : '↓ Offline Save';
      else btn.textContent = t?.downloaded ? '✓' : '↓';
    }
  });

  ['btn-shuffle', 'btn-fs-shuffle'].forEach((id) => {
    document.getElementById(id)?.classList.toggle('active', state.player.shuffle);
  });
  ['btn-repeat', 'btn-fs-repeat'].forEach((id) => {
    document.getElementById(id)?.classList.toggle('active', state.player.repeatMode !== 'off');
  });
  document.getElementById('repeat-one-dot')?.classList.toggle('hidden', state.player.repeatMode !== 'one');

  // Topbar quick theme pills
  document.querySelectorAll('[data-quick-theme]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.quickTheme === state.preferences.themeMode);
  });

  // Nav active state
  document.querySelectorAll('[data-view]').forEach((btn) => {
    const v = state.view === 'playlist' ? 'library' : state.view;
    btn.classList.toggle('active', btn.dataset.view === v);
  });

  // Auth button
  const authBtn = document.getElementById('btn-auth-trigger');
  if (authBtn) {
    authBtn.textContent = state.user ? state.user.displayName.split(' ')[0] : 'Sign In';
  }

  // Sync pill
  const syncPill = document.getElementById('sync-status-pill');
  const syncText = document.getElementById('sync-status-text');
  if (syncPill && syncText) {
    syncPill.classList.toggle('live', state.syncStatus === 'live');
    syncText.textContent = state.syncStatus === 'live'
      ? 'SSE Sync Live'
      : state.syncStatus === 'reconnecting'
        ? 'Reconnecting...'
        : 'Local Mode';
  }
}

export function showToast(message) {
  const container = document.getElementById('toast-container');
  if (!container) return;
  const el = document.createElement('div');
  el.className = 'toast';
  el.textContent = message;
  container.appendChild(el);
  setTimeout(() => el.remove(), 2900);
}

export function openModal(html) {
  const overlay = document.getElementById('modal-overlay');
  const card = document.getElementById('modal-card');
  if (!overlay || !card) return;
  card.innerHTML = html;
  overlay.classList.remove('hidden');
}

export function closeModal() {
  document.getElementById('modal-overlay')?.classList.add('hidden');
}
