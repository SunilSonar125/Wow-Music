/**
 * Wow Music Mobile — Theme & Modular Home Layout Engine
 * Supports Light, Dark, AMOLED (#000000), dynamic accent colors extracted
 * from album artwork, and WCAG contrast-safe foreground ink selection.
 */

export type ThemeMode = 'light' | 'dark' | 'amoled';
export type CardDensity = 'compact' | 'comfortable' | 'spacious';

export interface HomeSectionConfig {
  id:
    | 'quick_picks'
    | 'recently_played'
    | 'mood_mixes'
    | 'focus_mix'
    | 'workout'
    | 'artist_radio'
    | 'new_releases';
  title: string;
  enabled: boolean;
  pinned: boolean;
}

export interface ThemeTokens {
  mode: ThemeMode;
  background: string;
  surface: string;
  card: string;
  border: string;
  text: string;
  textMuted: string;
  accent: string;
  accentSecondary: string;
  accentForeground: string;
}

const BASE_PALETTES: Record<ThemeMode, Omit<ThemeTokens, 'mode' | 'accent' | 'accentSecondary' | 'accentForeground'>> = {
  light: {
    background: '#F4F6FA',
    surface: '#FFFFFF',
    card: '#FFFFFF',
    border: 'rgba(15, 23, 42, 0.10)',
    text: '#0F172A',
    textMuted: '#475569',
  },
  dark: {
    background: '#0B0D12',
    surface: '#131620',
    card: '#171B26',
    border: 'rgba(255, 255, 255, 0.08)',
    text: '#F4F6FB',
    textMuted: '#98A2B3',
  },
  amoled: {
    background: '#000000',
    surface: '#050506',
    card: '#0B0C0F',
    border: 'rgba(255, 255, 255, 0.09)',
    text: '#FFFFFF',
    textMuted: '#9CA3AF',
  },
};

export function pickContrastForeground(hex: string): string {
  const clean = hex.replace('#', '');
  const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean;
  const num = parseInt(full, 16);
  const rgb = [(num >> 16) & 255, (num >> 8) & 255, num & 255].map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  const luminance = 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
  return luminance > 0.42 ? '#0B0D12' : '#FFFFFF';
}

export function buildThemeTokens(params: {
  mode: ThemeMode;
  dynamicAccent: boolean;
  accentOverride: string;
  artworkPrimary?: string;
  artworkSecondary?: string;
}): ThemeTokens {
  const accent = params.dynamicAccent && params.artworkPrimary
    ? params.artworkPrimary
    : params.accentOverride;
  const accentSecondary = params.dynamicAccent && params.artworkSecondary
    ? params.artworkSecondary
    : '#12263A';

  return {
    mode: params.mode,
    ...BASE_PALETTES[params.mode],
    accent,
    accentSecondary,
    accentForeground: pickContrastForeground(accent),
  };
}

export function orderHomeSections(layout: HomeSectionConfig[]): HomeSectionConfig[] {
  const pinned = layout.filter((s) => s.pinned && s.enabled);
  const rest = layout.filter((s) => !s.pinned && s.enabled);
  return [...pinned, ...rest];
}
