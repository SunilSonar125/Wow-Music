import { getArtworkUrl } from './artwork.js';

export const EQ_BANDS_META = [
  { freq: 60, label: '60 Hz', type: 'lowshelf' },
  { freq: 230, label: '230 Hz', type: 'peaking' },
  { freq: 910, label: '910 Hz', type: 'peaking' },
  { freq: 3600, label: '3.6 kHz', type: 'peaking' },
  { freq: 14000, label: '14 kHz', type: 'highshelf' },
];

export const EQ_PRESETS = {
  flat: [0, 0, 0, 0, 0],
  bass_boost: [6, 4, 0, 1, 1],
  vocal: [-2, 0, 4, 5, 1],
  acoustic: [3, 2, 1, 3, 2],
  electronic: [5, 2, -1, 3, 5],
  late_night: [3, 1, -2, -2, -3],
};

const AUDIO_CACHE_NAME = 'wow-music-audio-v1';

/**
 * Dual-Deck Web Audio API Streaming Engine
 * - Equal-power crossfade (0-12s) between Deck A and Deck B
 * - Gapless pre-load & transition handoff
 * - Real 5-band BiquadFilterNode parametric equalizer + presets
 * - Volume normalization (soft DynamicsCompressorNode)
 * - Live AnalyserNode FFT spectrum data
 * - OS Media Session API (lock-screen / headset controls)
 * - Cache API offline storage integration
 */
export class WowAudioEngine {
  constructor(callbacks = {}) {
    this.cb = callbacks;
    this.ctx = null;
    this.masterGain = null;
    this.compressor = null;
    this.analyser = null;
    this.eqFilters = [];

    this.decks = [this._createDeck('A'), this._createDeck('B')];
    this.activeDeckIdx = 0;

    // Dedicated direct <audio> element for external online preview URLs so
    // CORS restrictions on third-party audio CDNs can never silence playback.
    this.onlineAudio = new Audio();
    this.onlineAudio.preload = 'auto';
    this.onlineAudio.playsInline = true;
    this.usingOnlineElement = false;
    this.onlineAudio.addEventListener('ended', () => {
      if (this.usingOnlineElement) this.cb.onTrackEnded?.(this._currentTrack);
    });
    this.onlineAudio.addEventListener('error', () => {
      if (this.usingOnlineElement) this.cb.onError?.('Could not play online song preview — check internet connection.');
    });

    this.volume = 0.82;
    this.muted = false;
    this.crossfadeSeconds = 4;
    this.gapless = true;
    this.normalize = true;
    this.quality = 'high';
    this.eqBands = [0, 0, 0, 0, 0];

    this.isCrossfading = false;
    this.sleepTimerHandle = null;
    this.sleepEndAt = 0;
    this._currentTrack = null;
    this._crossfadeTriggeredForTrack = null;

    this._bindMediaSession();
    this._raf = null;
    this._startTickLoop();
  }

  _createDeck(name) {
    const audio = new Audio();
    audio.crossOrigin = 'anonymous';
    audio.preload = 'auto';
    audio.playsInline = true;
    return { name, audio, source: null, gain: null, track: null };
  }

  _ensureGraph() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
      return;
    }
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;

    this.ctx = new AudioCtx();
    this.eqFilters = EQ_BANDS_META.map((band, idx) => {
      const f = this.ctx.createBiquadFilter();
      f.type = band.type;
      f.frequency.value = band.freq;
      f.Q.value = 1.1;
      f.gain.value = this.eqBands[idx] || 0;
      return f;
    });

    // Wire EQ chain -> Normalization compressor -> Master gain -> Analyser -> Speakers
    for (let i = 0; i < this.eqFilters.length - 1; i += 1) {
      this.eqFilters[i].connect(this.eqFilters[i + 1]);
    }

    this.compressor = this.ctx.createDynamicsCompressor();
    this.compressor.threshold.value = this.normalize ? -18 : 0;
    this.compressor.ratio.value = this.normalize ? 3.5 : 1;

    this.masterGain = this.ctx.createGain();
    this.masterGain.gain.value = this.muted ? 0 : this.volume;

    this.analyser = this.ctx.createAnalyser();
    this.analyser.fftSize = 128;
    this.analyser.smoothingTimeConstant = 0.8;

    this.eqFilters[this.eqFilters.length - 1].connect(this.compressor);
    this.compressor.connect(this.masterGain);
    this.masterGain.connect(this.analyser);
    this.analyser.connect(this.ctx.destination);

    this.decks.forEach((deck, idx) => {
      deck.source = this.ctx.createMediaElementSource(deck.audio);
      deck.gain = this.ctx.createGain();
      deck.gain.gain.value = idx === this.activeDeckIdx ? 1 : 0;
      deck.source.connect(deck.gain);
      deck.gain.connect(this.eqFilters[0]);

      deck.audio.addEventListener('ended', () => {
        if (this.activeDeckIdx === idx && !this.isCrossfading) {
          this.cb.onTrackEnded?.(deck.track);
        }
      });
      deck.audio.addEventListener('error', () => {
        if (this.activeDeckIdx === idx && deck.audio.src) {
          this.cb.onError?.('Audio stream could not load — try refreshing or switching quality tier.');
        }
      });
    });
  }

  setCurrentTrack(track) {
    this._currentTrack = track || null;
    if (track) this._updateMediaSessionMetadata(track);
  }

  get activeDeck() {
    return this.decks[this.activeDeckIdx];
  }

  get standbyDeck() {
    return this.decks[1 - this.activeDeckIdx];
  }

  async _resolvePlayableUrl(track) {
    const base = `/api/tracks/${encodeURIComponent(track.id)}/stream`;
    if ('caches' in window) {
      try {
        const cache = await caches.open(AUDIO_CACHE_NAME);
        const cached = await cache.match(base);
        if (cached) {
          const blob = await cached.blob();
          return { url: URL.createObjectURL(blob), offline: true };
        }
      } catch {
        // Fallback to network
      }
    }
    return { url: `${base}?quality=${encodeURIComponent(this.quality)}`, offline: false };
  }

  async loadAndPlay(track, { startSeconds = 0, crossfade = false } = {}) {
    if (!track) return;
    this._currentTrack = track;
    this._crossfadeTriggeredForTrack = null;

    // Direct playback for external online vocal song previews (e.g., iTunes) & Audius full songs
    if (track.sourceType === 'online' && track.streamUrl) {
      this.decks.forEach((d) => d.audio.pause());
      this.usingOnlineElement = true;
      this.cb.onSourceResolved?.({ offline: false, track });
      if (this.onlineAudio.src !== track.streamUrl) {
        this.onlineAudio.src = track.streamUrl;
        this.onlineAudio.load();
      }
      this.onlineAudio.volume = this.muted ? 0 : this.volume;
      if (startSeconds > 0) {
        try { this.onlineAudio.currentTime = startSeconds; } catch { /* wait for metadata */ }
      }
      try {
        await this.onlineAudio.play();
        this.cb.onPlayStateChange?.(true);
      } catch (err) {
        console.warn('Online playback error:', err?.message);
        this.cb.onPlayStateChange?.(false);
        this.cb.onError?.(`Could not play song: ${err?.message || 'Check internet or click Play again.'}`);
      }
      this._updateMediaSessionMetadata(track);
      return;
    }

    // Dual-deck Web Audio API playback for local tunes AND uploaded full MP3/M4A/WAV songs
    this.onlineAudio.pause();
    this.usingOnlineElement = false;
    this._ensureGraph();
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }

    const { url, offline } = await this._resolvePlayableUrl(track);
    this.cb.onSourceResolved?.({ offline, track });

    if (crossfade && this.crossfadeSeconds > 0 && !this.activeDeck.audio.paused && this.ctx) {
      await this._crossfadeTo(track, url, this.crossfadeSeconds);
    } else {
      const deck = this.activeDeck;
      const other = this.standbyDeck;
      other.audio.pause();
      if (other.gain && this.ctx) other.gain.gain.setValueAtTime(0, this.ctx.currentTime);
      if (deck.gain && this.ctx) deck.gain.gain.setValueAtTime(1, this.ctx.currentTime);

      deck.track = track;
      const targetHref = new URL(url, window.location.origin).href;
      if (deck.audio.src !== targetHref) {
        deck.audio.src = url;
        deck.audio.load();
      }
      if (startSeconds > 0) {
        try { deck.audio.currentTime = startSeconds; } catch { /* metadata not ready yet */ }
      }
      try {
        await deck.audio.play();
        this.cb.onPlayStateChange?.(true);
      } catch (err) {
        console.warn('Autoplay blocked or interrupted:', err?.message);
        this.cb.onPlayStateChange?.(false);
        this.cb.onError?.(`Playback blocked or failed: ${err?.message || 'Click Play again.'}`);
      }
    }

    this._updateMediaSessionMetadata(track);
  }

  async _crossfadeTo(nextTrack, url, durationSec) {
    const outDeck = this.activeDeck;
    const inDeck = this.standbyDeck;
    this.isCrossfading = true;

    inDeck.track = nextTrack;
    inDeck.audio.src = url;
    inDeck.audio.currentTime = 0;

    const now = this.ctx.currentTime;
    const steps = 20;
    const outCurve = new Float32Array(steps);
    const inCurve = new Float32Array(steps);
    // Equal-power cos/sin crossfade curve prevents volume dip in the middle
    for (let i = 0; i < steps; i += 1) {
      const x = i / (steps - 1);
      outCurve[i] = Math.cos(x * 0.5 * Math.PI);
      inCurve[i] = Math.sin(x * 0.5 * Math.PI);
    }

    inDeck.gain.gain.cancelScheduledValues(now);
    outDeck.gain.gain.cancelScheduledValues(now);
    inDeck.gain.gain.setValueAtTime(0, now);
    outDeck.gain.gain.setValueAtTime(1, now);

    await inDeck.audio.play().catch(() => {});
    outDeck.gain.gain.setValueCurveAtTime(outCurve, now, durationSec);
    inDeck.gain.gain.setValueCurveAtTime(inCurve, now, durationSec);

    this.activeDeckIdx = 1 - this.activeDeckIdx;
    this.cb.onPlayStateChange?.(true);

    setTimeout(() => {
      outDeck.audio.pause();
      outDeck.audio.currentTime = 0;
      this.isCrossfading = false;
    }, durationSec * 1000 + 80);
  }

  get currentAudioEl() {
    return this.usingOnlineElement ? this.onlineAudio : this.activeDeck.audio;
  }

  togglePlayPause() {
    if (!this.usingOnlineElement) this._ensureGraph();
    const audio = this.currentAudioEl;
    if ((!audio.src || audio.readyState === 0) && this._currentTrack) {
      this.loadAndPlay(this._currentTrack);
      return;
    }
    if (audio.paused) {
      if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
      audio.play().then(() => this.cb.onPlayStateChange?.(true)).catch((err) => {
        this.cb.onError?.(`Could not play: ${err?.message || 'Try selecting a track.'}`);
      });
    } else {
      audio.pause();
      this.cb.onPlayStateChange?.(false);
    }
  }

  pause() {
    this.onlineAudio.pause();
    this.activeDeck.audio.pause();
    this.cb.onPlayStateChange?.(false);
  }

  seekToFraction(frac) {
    const audio = this.currentAudioEl;
    if (!Number.isFinite(audio.duration) || audio.duration <= 0) return;
    audio.currentTime = Math.max(0, Math.min(audio.duration, frac * audio.duration));
  }

  seekToSeconds(sec) {
    const audio = this.currentAudioEl;
    if (!Number.isFinite(audio.duration) || audio.duration <= 0) return;
    audio.currentTime = Math.max(0, Math.min(audio.duration, sec));
  }

  setVolume(val) {
    this.volume = Math.max(0, Math.min(1, Number(val)));
    this.muted = this.volume === 0;
    this.onlineAudio.volume = this.muted ? 0 : this.volume;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.muted ? 0 : this.volume, this.ctx.currentTime, 0.04);
    } else {
      this.decks.forEach((d) => { d.audio.volume = this.volume; });
    }
  }

  toggleMute() {
    this.muted = !this.muted;
    this.onlineAudio.volume = this.muted ? 0 : this.volume;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.muted ? 0 : this.volume, this.ctx.currentTime, 0.04);
    }
    return this.muted;
  }

  setEqBands(bands) {
    this.eqBands = bands.slice(0, 5).map((v) => Math.max(-12, Math.min(12, Number(v) || 0)));
    if (this.eqFilters.length === 5 && this.ctx) {
      this.eqFilters.forEach((filter, idx) => {
        filter.gain.setTargetAtTime(this.eqBands[idx], this.ctx.currentTime, 0.05);
      });
    }
  }

  setCrossfade(sec) {
    this.crossfadeSeconds = Math.max(0, Math.min(12, Number(sec) || 0));
  }

  setGapless(enabled) {
    this.gapless = Boolean(enabled);
  }

  setNormalize(enabled) {
    this.normalize = Boolean(enabled);
    if (this.compressor && this.ctx) {
      this.compressor.threshold.setTargetAtTime(this.normalize ? -18 : 0, this.ctx.currentTime, 0.05);
      this.compressor.ratio.setTargetAtTime(this.normalize ? 3.5 : 1, this.ctx.currentTime, 0.05);
    }
  }

  setQuality(tier) {
    this.quality = tier;
  }

  setSleepTimer(minutes) {
    clearTimeout(this.sleepTimerHandle);
    this.sleepTimerHandle = null;
    this.sleepEndAt = 0;
    if (!minutes || minutes <= 0) return;
    this.sleepEndAt = Date.now() + minutes * 60 * 1000;
    this.sleepTimerHandle = setTimeout(() => {
      // Gentle 2s fade out before pause
      if (this.masterGain && this.ctx) {
        const now = this.ctx.currentTime;
        this.masterGain.gain.linearRampToValueAtTime(0, now + 2);
        setTimeout(() => {
          this.pause();
          this.masterGain.gain.setValueAtTime(this.muted ? 0 : this.volume, this.ctx.currentTime);
        }, 2050);
      } else {
        this.pause();
      }
      this.sleepEndAt = 0;
      this.cb.onSleepTimerDone?.();
    }, minutes * 60 * 1000);
  }

  getSleepRemainingMinutes() {
    if (!this.sleepEndAt) return 0;
    return Math.max(0, Math.ceil((this.sleepEndAt - Date.now()) / 60000));
  }

  getFrequencyData() {
    if (!this.analyser) return null;
    const arr = new Uint8Array(this.analyser.frequencyBinCount);
    this.analyser.getByteFrequencyData(arr);
    return arr;
  }

  getState() {
    const audio = this.currentAudioEl;
    return {
      isPlaying: !audio.paused && !audio.ended,
      currentTime: audio.currentTime || 0,
      duration: Number.isFinite(audio.duration) ? audio.duration : (this._currentTrack?.durationMs || 0) / 1000,
    };
  }

  async cacheTrackOffline(track, qualityTier = 'high') {
    const base = `/api/tracks/${encodeURIComponent(track.id)}/stream`;
    const res = await fetch(`${base}?quality=${encodeURIComponent(qualityTier)}`);
    if (!res.ok) throw new Error('Failed to download track audio.');
    const blob = await res.blob();
    if ('caches' in window) {
      const cache = await caches.open(AUDIO_CACHE_NAME);
      await cache.put(base, new Response(blob, { headers: { 'Content-Type': 'audio/wav' } }));
    }
    return blob.size;
  }

  async removeOfflineCache(trackId) {
    if (!('caches' in window)) return;
    const cache = await caches.open(AUDIO_CACHE_NAME);
    await cache.delete(`/api/tracks/${encodeURIComponent(trackId)}/stream`);
  }

  _startTickLoop() {
    const tick = () => {
      const audio = this.currentAudioEl;
      const duration = Number.isFinite(audio.duration) ? audio.duration : 0;
      const currentTime = audio.currentTime || 0;

      // Trigger seamless crossfade before current local track ends
      if (
        !this.usingOnlineElement &&
        !audio.paused &&
        duration > 0 &&
        this.crossfadeSeconds > 0 &&
        !this.isCrossfading &&
        this._currentTrack &&
        this._crossfadeTriggeredForTrack !== this._currentTrack.id &&
        duration - currentTime <= this.crossfadeSeconds + 0.15
      ) {
        this._crossfadeTriggeredForTrack = this._currentTrack.id;
        this.cb.onCrossfadeTrigger?.(this._currentTrack);
      }

      this.cb.onTimeUpdate?.({
        currentTime,
        duration: duration || (this._currentTrack?.durationMs || 0) / 1000,
        isPlaying: !audio.paused && !audio.ended,
      });

      this._raf = requestAnimationFrame(tick);
    };
    this._raf = requestAnimationFrame(tick);
  }

  _bindMediaSession() {
    if (!('mediaSession' in navigator)) return;
    try {
      navigator.mediaSession.setActionHandler('play', () => this.togglePlayPause());
      navigator.mediaSession.setActionHandler('pause', () => this.pause());
      navigator.mediaSession.setActionHandler('previoustrack', () => this.cb.onPrev?.());
      navigator.mediaSession.setActionHandler('nexttrack', () => this.cb.onNext?.());
      navigator.mediaSession.setActionHandler('seekto', (details) => {
        if (details.seekTime !== undefined) this.seekToSeconds(details.seekTime);
      });
    } catch {
      // Some browsers reject individual handlers
    }
  }

  _updateMediaSessionMetadata(track) {
    if (!('mediaSession' in navigator) || !window.MediaMetadata) return;
    try {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: track.title,
        artist: track.artistName,
        album: track.albumTitle,
        artwork: [{
          src: getArtworkUrl(track),
          sizes: track.artworkUrl ? '600x600' : '300x300',
          type: track.artworkUrl ? 'image/jpeg' : 'image/svg+xml',
        }],
      });
    } catch {
      // Non-fatal
    }
  }
}
