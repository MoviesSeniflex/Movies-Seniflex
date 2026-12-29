/**
 * Generates deterministic, self-contained SVG data URIs for movie posters and actor portraits
 * so every card renders crisply without external image host failures.
 */

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function hashString(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

const POSTER_THEMES: Array<{ bg1: string; bg2: string; accent: string; glow: string }> = [
  { bg1: '#0f172a', bg2: '#1e1b4b', accent: '#f5b915', glow: '#14b8a6' },
  { bg1: '#1c1917', bg2: '#450a0a', accent: '#f59e0b', glow: '#e11d48' },
  { bg1: '#091521', bg2: '#0f2e3a', accent: '#14b8a6', glow: '#38bdf8' },
  { bg1: '#18181b', bg2: '#2e1065', accent: '#eab308', glow: '#a855f7' },
  { bg1: '#0c1a14', bg2: '#134e4a', accent: '#fbbf24', glow: '#2dd4bf' },
  { bg1: '#171223', bg2: '#3b0764', accent: '#f43f5e', glow: '#f5b915' },
  { bg1: '#111827', bg2: '#1e3a5f', accent: '#38bdf8', glow: '#f5b915' },
  { bg1: '#1f1612', bg2: '#431407', accent: '#fb923c', glow: '#facc15' },
];

export function createPosterSvgUri(
  title: string,
  subtitle: string,
  genreHint: string = 'Cinema'
): string {
  const h = hashString(title);
  const theme = POSTER_THEMES[h % POSTER_THEMES.length];
  const patternType = h % 4;

  const cleanTitle = title.replace(/\s*\([^)]*\)\s*$/, '').trim();
  const words = cleanTitle.split(/\s+/).slice(0, 3);
  const line1 = escapeXml(words[0] || cleanTitle);
  const line2 = escapeXml(words.slice(1).join(' '));
  const safeGenre = escapeXml(genreHint.toUpperCase());
  const safeSub = escapeXml(subtitle);

  let motif = '';
  if (patternType === 0) {
    motif = `
      <circle cx="200" cy="210" r="115" fill="none" stroke="${theme.accent}" stroke-width="1.5" opacity="0.35"/>
      <circle cx="200" cy="210" r="78" fill="${theme.glow}" opacity="0.16"/>
      <polygon points="200,115 268,265 132,265" fill="none" stroke="${theme.accent}" stroke-width="2" opacity="0.55"/>
    `;
  } else if (patternType === 1) {
    motif = `
      <rect x="70" y="95" width="260" height="230" rx="16" fill="none" stroke="${theme.glow}" stroke-width="1.5" opacity="0.35"/>
      <path d="M50 280 Q200 120 350 280" fill="none" stroke="${theme.accent}" stroke-width="3" opacity="0.55"/>
      <circle cx="200" cy="180" r="46" fill="${theme.accent}" opacity="0.2"/>
    `;
  } else if (patternType === 2) {
    motif = `
      <line x1="60" y1="110" x2="340" y2="310" stroke="${theme.accent}" stroke-width="1.5" opacity="0.3"/>
      <line x1="340" y1="110" x2="60" y2="310" stroke="${theme.glow}" stroke-width="1.5" opacity="0.3"/>
      <circle cx="200" cy="210" r="90" fill="${theme.accent}" opacity="0.12"/>
      <circle cx="200" cy="210" r="52" fill="none" stroke="${theme.accent}" stroke-width="2.5" opacity="0.6"/>
    `;
  } else {
    motif = `
      <path d="M90 140 L200 95 L310 140 L310 270 L200 315 L90 270 Z" fill="${theme.glow}" fill-opacity="0.12" stroke="${theme.accent}" stroke-width="1.5" stroke-opacity="0.45"/>
      <circle cx="200" cy="205" r="36" fill="${theme.accent}" opacity="0.28"/>
    `;
  }

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 600" width="400" height="600">
    <defs>
      <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="${theme.bg1}"/>
        <stop offset="55%" stop-color="${theme.bg2}"/>
        <stop offset="100%" stop-color="#090d16"/>
      </linearGradient>
      <radialGradient id="spot" cx="50%" cy="35%" r="55%">
        <stop offset="0%" stop-color="${theme.glow}" stop-opacity="0.32"/>
        <stop offset="100%" stop-color="${theme.bg1}" stop-opacity="0"/>
      </radialGradient>
    </defs>
    <rect width="400" height="600" fill="url(#bg)"/>
    <rect width="400" height="600" fill="url(#spot)"/>
    ${motif}
    <text x="200" y="72" text-anchor="middle" fill="${theme.accent}" font-family="system-ui, sans-serif" font-size="13" font-weight="700" letter-spacing="4">${safeGenre}</text>
    <text x="200" y="366" text-anchor="middle" fill="#f8fafc" font-family="system-ui, sans-serif" font-size="32" font-weight="800" letter-spacing="1">${line1}</text>
    ${line2 ? `<text x="200" y="404" text-anchor="middle" fill="${theme.accent}" font-family="system-ui, sans-serif" font-size="23" font-weight="700" letter-spacing="1">${line2}</text>` : ''}
    <text x="200" y="${line2 ? '442' : '412'}" text-anchor="middle" fill="#94a3b8" font-family="system-ui, sans-serif" font-size="13" font-weight="600">${safeSub}</text>
  </svg>`;

  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

const PORTRAIT_PALETTES: Array<{ bg: string; ring: string; skin: string; hair: string; suit: string }> = [
  { bg: '#1e293b', ring: '#f5b915', skin: '#d8a483', hair: '#18181b', suit: '#0f172a' },
  { bg: '#172554', ring: '#14b8a6', skin: '#c68b67', hair: '#09090b', suit: '#1e1b4b' },
  { bg: '#272038', ring: '#f59e0b', skin: '#e2b293', hair: '#27272a', suit: '#312e81' },
  { bg: '#14262b', ring: '#2dd4bf', skin: '#ba8262', hair: '#111827', suit: '#134e4a' },
  { bg: '#2c1922', ring: '#fbbf24', skin: '#d49a77', hair: '#1c1917', suit: '#4c0519' },
  { bg: '#1c2434', ring: '#38bdf8', skin: '#e6b89c', hair: '#292524', suit: '#1e293b' },
];

export function createActorAvatarUri(name: string, industry: 'bollywood' | 'south'): string {
  const h = hashString(name);
  const p = PORTRAIT_PALETTES[h % PORTRAIT_PALETTES.length];
  const initials = name
    .split(/\s+/)
    .map((part) => part[0] || '')
    .slice(0, 2)
    .join('')
    .toUpperCase();

  const isFemale =
    /kapoor|kaif|sharma|advani|padukone|pednekar|sanon|bhatt|dixit|mandanna|bhatia|shetty|prabhu|motwani|krishnan|nayanthara|suresh|parameswaran/i.test(
      name
    ) && !/ranbir|shahid|anil|rishi/i.test(name);

  const hairPath = isFemale
    ? `<path d="M62 115 Q60 44 120 42 Q180 44 178 115 L176 155 Q160 140 152 108 Q120 96 88 108 Q80 140 64 155 Z" fill="${p.hair}"/>`
    : `<path d="M74 96 Q74 44 120 42 Q166 44 166 96 Q150 74 120 74 Q90 74 74 96 Z" fill="${p.hair}"/>`;

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 240" width="240" height="240">
    <defs>
      <radialGradient id="g" cx="50%" cy="35%" r="65%">
        <stop offset="0%" stop-color="${p.ring}" stop-opacity="0.28"/>
        <stop offset="100%" stop-color="${p.bg}" stop-opacity="1"/>
      </radialGradient>
    </defs>
    <rect width="240" height="240" fill="url(#g)"/>
    <circle cx="120" cy="120" r="108" fill="none" stroke="${p.ring}" stroke-width="2" stroke-opacity="0.45"/>
    <!-- Shoulders -->
    <path d="M40 240 C44 185 78 168 120 168 C162 168 196 185 200 240 Z" fill="${p.suit}"/>
    <path d="M102 168 L120 198 L138 168 Z" fill="#f8fafc" fill-opacity="0.16"/>
    <!-- Neck & Head -->
    <rect x="106" y="138" width="28" height="34" rx="10" fill="${p.skin}"/>
    <ellipse cx="120" cy="106" rx="40" ry="48" fill="${p.skin}"/>
    ${hairPath}
    <!-- Subtle facial definition -->
    <ellipse cx="104" cy="106" rx="4" ry="2.6" fill="#0f172a" opacity="0.72"/>
    <ellipse cx="136" cy="106" rx="4" ry="2.6" fill="#0f172a" opacity="0.72"/>
    <path d="M109 128 Q120 135 131 128" fill="none" stroke="#7c2d12" stroke-width="2.2" stroke-linecap="round" opacity="0.55"/>
    <!-- Editorial Monogram Badge -->
    <rect x="158" y="176" width="54" height="26" rx="13" fill="#0e131f" fill-opacity="0.88" stroke="${p.ring}" stroke-width="1.2"/>
    <text x="185" y="193" text-anchor="middle" fill="${p.ring}" font-family="system-ui, sans-serif" font-size="12" font-weight="700">${escapeXml(initials)}</text>
    <text x="120" y="226" text-anchor="middle" fill="#94a3b8" font-family="system-ui, sans-serif" font-size="9" font-weight="600" letter-spacing="1.5">${industry === 'bollywood' ? 'BOLLYWOOD' : 'SOUTH CINEMA'}</text>
  </svg>`;

  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}
