const artCache = new Map();

function seededRand(seed) {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

/**
 * Generate a rich geometric SVG album artwork data URI unique to each album/seed.
 */
export function getArtworkUrl(item = {}) {
  if (item.artworkUrl && /^https?:\/\//i.test(item.artworkUrl)) {
    return item.artworkUrl;
  }
  const primary = item.dominantColor || item.accentColor || item.color || '#1DB954';
  const secondary = item.secondaryColor || '#101827';
  const seed = Number(item.artSeed || item.seed || (item.title ? item.title.length * 17 : 7));
  const label = (item.title || item.name || item.label || 'W').slice(0, 1).toUpperCase();
  const key = `${primary}|${secondary}|${seed}|${label}`;
  if (artCache.has(key)) return artCache.get(key);

  const rand = seededRand(seed * 31 + 7);
  const cx1 = Math.round(70 + rand() * 160);
  const cy1 = Math.round(60 + rand() * 140);
  const r1 = Math.round(90 + rand() * 70);
  const cx2 = Math.round(50 + rand() * 220);
  const cy2 = Math.round(140 + rand() * 120);
  const r2 = Math.round(70 + rand() * 65);
  const ringR = Math.round(72 + rand() * 42);
  const angle = Math.round(rand() * 360);

  const bars = Array.from({ length: 7 }, (_, i) => {
    const h = Math.round(28 + rand() * 88);
    const x = 66 + i * 26;
    const y = 160 - h / 2;
    return `<rect x="${x}" y="${y}" width="12" height="${h}" rx="6" fill="rgba(255,255,255,${(0.18 + rand() * 0.35).toFixed(2)})" />`;
  }).join('');

  const svg = `
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 300">
      <defs>
        <linearGradient id="bg" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stop-color="${primary}" />
          <stop offset="100%" stop-color="${secondary}" />
        </linearGradient>
        <radialGradient id="orb1" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stop-color="rgba(255,255,255,0.45)" />
          <stop offset="100%" stop-color="rgba(255,255,255,0)" />
        </radialGradient>
        <radialGradient id="orb2" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stop-color="${primary}" stop-opacity="0.85" />
          <stop offset="100%" stop-color="${secondary}" stop-opacity="0" />
        </radialGradient>
      </defs>
      <rect width="300" height="300" fill="url(#bg)" />
      <circle cx="${cx1}" cy="${cy1}" r="${r1}" fill="url(#orb1)" />
      <circle cx="${cx2}" cy="${cy2}" r="${r2}" fill="url(#orb2)" />
      <g transform="rotate(${angle} 150 150)">
        <circle cx="150" cy="150" r="${ringR}" fill="none" stroke="rgba(255,255,255,0.22)" stroke-width="2" stroke-dasharray="10 8" />
        <circle cx="150" cy="150" r="${ringR - 22}" fill="none" stroke="rgba(255,255,255,0.12)" stroke-width="1.5" />
      </g>
      ${bars}
      <circle cx="256" cy="44" r="18" fill="rgba(0,0,0,0.28)" />
      <text x="256" y="50" text-anchor="middle" fill="#fff" font-family="system-ui, sans-serif" font-size="16" font-weight="800">${label}</text>
    </svg>
  `.trim();

  const uri = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  artCache.set(key, uri);
  return uri;
}

/**
 * Sample dominant & secondary vibrant colors from any image/artwork URL using an
 * offscreen 24x24 canvas. Falls back gracefully to track metadata colors.
 */
export async function extractPaletteFromArtwork(imgUrl, fallbackPrimary = '#1DB954', fallbackSecondary = '#101827') {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    // Guard with timeout so blocked/slow external artwork never hangs color extraction
    let settled = false;
    const done = (val) => { if (!settled) { settled = true; resolve(val); } };
    const timer = setTimeout(() => done({ primary: fallbackPrimary, secondary: fallbackSecondary }), 2500);
    img.onload = () => {
      clearTimeout(timer);
      try {
        const canvas = document.createElement('canvas');
        canvas.width = 24;
        canvas.height = 24;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        ctx.drawImage(img, 0, 0, 24, 24);
        const data = ctx.getImageData(0, 0, 24, 24).data;

        let bestSat = -1;
        let primary = null;
        let sumR = 0; let sumG = 0; let sumB = 0; let count = 0;

        for (let i = 0; i < data.length; i += 4) {
          const r = data[i]; const g = data[i + 1]; const b = data[i + 2]; const a = data[i + 3];
          if (a < 200) continue;
          sumR += r; sumG += g; sumB += b; count += 1;

          const max = Math.max(r, g, b);
          const min = Math.min(r, g, b);
          const lum = (max + min) / 510;
          const sat = max === min ? 0 : (max - min) / (max + min > 255 ? 510 - max - min : max + min);
          if (lum > 0.22 && lum < 0.8 && sat > bestSat) {
            bestSat = sat;
            primary = [r, g, b];
          }
        }

        const toHex = (r, g, b) => '#' + [r, g, b].map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');
        const pHex = primary ? toHex(...primary) : fallbackPrimary;
        const sHex = count ? toHex((sumR / count) * 0.45, (sumG / count) * 0.45, (sumB / count) * 0.45) : fallbackSecondary;
        done({ primary: pHex, secondary: sHex });
      } catch {
        done({ primary: fallbackPrimary, secondary: fallbackSecondary });
      }
    };
    img.onerror = () => { clearTimeout(timer); done({ primary: fallbackPrimary, secondary: fallbackSecondary }); };
    img.src = imgUrl;
  });
}
