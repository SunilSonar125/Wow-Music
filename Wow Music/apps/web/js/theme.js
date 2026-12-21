import { extractPaletteFromArtwork, getArtworkUrl } from './artwork.js';

export const ACCENT_SWATCHES = [
  '#1DB954', // Spotify Emerald
  '#00C9FF', // Amazon Electric Cyan
  '#FF4D79', // Neon Rose
  '#A855F7', // Hyper Violet
  '#F59E0B', // Studio Amber
  '#EC4899', // Magenta Glow
  '#6366F1', // Midnight Indigo
];

function hexToRgb(hex) {
  const clean = String(hex || '#1DB954').replace('#', '');
  const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean;
  const n = parseInt(full, 16);
  return Number.isNaN(n) ? [29, 185, 84] : [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/**
 * Compute WCAG relative luminance and return high-contrast foreground text color.
 */
export function getContrastForeground(hexColor) {
  const [r, g, b] = hexToRgb(hexColor).map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return luminance > 0.42 ? '#0B0D12' : '#FFFFFF';
}

export function applyTheme({ themeMode = 'dark', cardDensity = 'comfortable', accent = '#1DB954', secondary = '#101827' }) {
  const root = document.documentElement;
  root.setAttribute('data-theme', ['light', 'dark', 'amoled'].includes(themeMode) ? themeMode : 'dark');
  root.setAttribute('data-density', ['compact', 'comfortable', 'spacious'].includes(cardDensity) ? cardDensity : 'comfortable');
  root.style.setProperty('--accent', accent);
  root.style.setProperty('--accent-secondary', secondary);
  root.style.setProperty('--accent-fg', getContrastForeground(accent));

  const metaTheme = document.querySelector('meta[name="theme-color"]');
  if (metaTheme) {
    metaTheme.setAttribute('content', themeMode === 'amoled' ? '#000000' : themeMode === 'light' ? '#F4F6FA' : '#0B0D12');
  }
}

export async function applyDynamicThemeForTrack(track, preferences) {
  if (!preferences.dynamicAccent || !track) {
    applyTheme({
      themeMode: preferences.themeMode,
      cardDensity: preferences.cardDensity,
      accent: preferences.accentOverride || '#1DB954',
      secondary: '#12263A',
    });
    return;
  }

  const artUrl = getArtworkUrl(track);
  const palette = await extractPaletteFromArtwork(artUrl, track.dominantColor, track.secondaryColor);
  applyTheme({
    themeMode: preferences.themeMode,
    cardDensity: preferences.cardDensity,
    accent: palette.primary,
    secondary: palette.secondary,
  });
}
