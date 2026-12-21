/**
 * Cross-platform Audio Player & Customization Store (Zustand)
 * Manages active queue (with drag-and-drop reorder), shuffle, repeat,
 * crossfade (0-12s), gapless playback, 5-band EQ, sleep timer, and server sync.
 */

import { create } from 'zustand';

export type RepeatMode = 'off' | 'all' | 'one';
export type AudioQuality = 'data_saver' | 'normal' | 'high' | 'lossless';

export interface MobileTrack {
  id: string;
  title: string;
  artistName: string;
  albumTitle: string;
  durationMs: number;
  language: string;
  dominantColor: string;
  streamUrl: string;
  localOfflinePath?: string;
}

interface PlayerState {
  queue: MobileTrack[];
  currentIndex: number;
  isPlaying: boolean;
  positionMs: number;
  shuffle: boolean;
  repeatMode: RepeatMode;
  audioQuality: AudioQuality;
  crossfadeSeconds: number;
  gaplessPlayback: boolean;
  eqPreset: string;
  eqBands: [number, number, number, number, number];
  sleepTimerMinutes: number;

  setQueue: (tracks: MobileTrack[], startIndex?: number) => void;
  reorderQueue: (fromIndex: number, toIndex: number) => void;
  toggleShuffle: () => void;
  cycleRepeat: () => void;
  setCrossfade: (seconds: number) => void;
  setEqPreset: (preset: string, bands: [number, number, number, number, number]) => void;
  setAudioQuality: (quality: AudioQuality) => void;
  setPosition: (positionMs: number) => void;
}

export const usePlayerStore = create<PlayerState>((set) => ({
  queue: [],
  currentIndex: -1,
  isPlaying: false,
  positionMs: 0,
  shuffle: false,
  repeatMode: 'off',
  audioQuality: 'high',
  crossfadeSeconds: 4,
  gaplessPlayback: true,
  eqPreset: 'flat',
  eqBands: [0, 0, 0, 0, 0],
  sleepTimerMinutes: 0,

  setQueue: (tracks, startIndex = 0) => set({
    queue: tracks,
    currentIndex: Math.max(0, Math.min(startIndex, tracks.length - 1)),
    positionMs: 0,
  }),

  reorderQueue: (fromIndex, toIndex) => set((state) => {
    const next = [...state.queue];
    if (fromIndex < 0 || toIndex < 0 || fromIndex >= next.length || toIndex >= next.length) {
      return state;
    }
    const currentId = next[state.currentIndex]?.id;
    const [moved] = next.splice(fromIndex, 1);
    next.splice(toIndex, 0, moved);
    const nextIndex = currentId ? next.findIndex((t) => t.id === currentId) : state.currentIndex;
    return { queue: next, currentIndex: nextIndex };
  }),

  toggleShuffle: () => set((s) => ({ shuffle: !s.shuffle })),

  cycleRepeat: () => set((s) => ({
    repeatMode: s.repeatMode === 'off' ? 'all' : s.repeatMode === 'all' ? 'one' : 'off',
  })),

  setCrossfade: (seconds) => set({
    crossfadeSeconds: Math.max(0, Math.min(12, Math.round(seconds))),
  }),

  setEqPreset: (eqPreset, eqBands) => set({ eqPreset, eqBands }),

  setAudioQuality: (audioQuality) => set({ audioQuality }),

  setPosition: (positionMs) => set({ positionMs: Math.max(0, positionMs) }),
}));
