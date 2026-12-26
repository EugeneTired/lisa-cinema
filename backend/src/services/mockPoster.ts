import { MediaCategory } from '../types';

interface PosterTheme {
  bgTop: string;
  bgBottom: string;
  accent: string;
  glow: string;
  badgeText: string;
  motif: 'istanbul' | 'cinema' | 'horror' | 'fox';
}

const THEMES: Record<MediaCategory, PosterTheme> = {
  turkish: {
    bgTop: '#331A14',
    bgBottom: '#140E14',
    accent: '#F59E0B',
    glow: '#F97316',
    badgeText: 'ТУРЕЦКИЙ СЕРИАЛ',
    motif: 'istanbul',
  },
  movie: {
    bgTop: '#1A2334',
    bgBottom: '#101218',
    accent: '#FB923C',
    glow: '#38BDF8',
    badgeText: 'КИНО',
    motif: 'cinema',
  },
  horror: {
    bgTop: '#2A1018',
    bgBottom: '#0D0B12',
    accent: '#F43F5E',
    glow: '#EA580C',
    badgeText: 'ХОРРОР',
    motif: 'horror',
  },
  provider: {
    bgTop: '#2B1B12',
    bgBottom: '#13131A',
    accent: '#FB923C',
    glow: '#FBBF24',
    badgeText: 'РЕДКИЙ ИСТОЧНИК',
    motif: 'fox',
  },
  local: {
    bgTop: '#162825',
    bgBottom: '#10131A',
    accent: '#34D399',
    glow: '#FB923C',
    badgeText: 'НА КОМПЬЮТЕРЕ',
    motif: 'cinema',
  },
};

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function wrapTitle(title: string, maxChars = 17, maxLines = 4): string[] {
  const words = title.trim().split(/\s+/);
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (candidate.length <= maxChars) {
      current = candidate;
    } else {
      if (current) {
        lines.push(current);
      }
      current = word.length > maxChars ? `${word.slice(0, maxChars - 1)}…` : word;
      if (lines.length >= maxLines - 1) {
        break;
      }
    }
  }

  if (current && lines.length < maxLines) {
    lines.push(current);
  }
  return lines.length > 0 ? lines : [title.slice(0, maxChars)];
}

function renderMotif(motif: PosterTheme['motif'], accent: string): string {
  if (motif === 'istanbul') {
    return `
      <circle cx="375" cy="195" r="76" fill="${accent}" fill-opacity="0.16" />
      <path d="M398 138 A60 60 0 1 0 398 252 A46 46 0 1 1 398 138 Z" fill="${accent}" fill-opacity="0.55" />
      <path d="M0 570 Q120 515 245 555 T500 545 L500 750 L0 750 Z" fill="#0E0A0D" fill-opacity="0.72" />
      <path d="M60 560 L60 495 Q85 455 110 495 L110 560 Z" fill="${accent}" fill-opacity="0.22" />
      <path d="M128 552 L128 505 Q148 475 168 505 L168 552 Z" fill="${accent}" fill-opacity="0.16" />
    `;
  }
  if (motif === 'horror') {
    return `
      <circle cx="250" cy="215" r="95" fill="${accent}" fill-opacity="0.14" />
      <circle cx="250" cy="215" r="56" fill="#FDE68A" fill-opacity="0.14" />
      <path d="M0 595 L45 505 L75 565 L125 460 L175 570 L235 495 L290 580 L360 475 L415 565 L465 495 L500 575 L500 750 L0 750 Z" fill="#09070D" fill-opacity="0.88" />
    `;
  }
  if (motif === 'fox') {
    return `
      <circle cx="250" cy="240" r="115" fill="${accent}" fill-opacity="0.18" />
      <polygon points="180,260 205,175 250,225 295,175 320,260 250,315" fill="${accent}" fill-opacity="0.48" />
      <polygon points="222,265 250,315 278,265 250,285" fill="#FFF7ED" fill-opacity="0.65" />
    `;
  }
  return `
    <circle cx="385" cy="180" r="110" fill="${accent}" fill-opacity="0.14" />
    <rect x="42" y="128" width="416" height="2" fill="${accent}" fill-opacity="0.25" />
    <rect x="42" y="618" width="416" height="2" fill="${accent}" fill-opacity="0.25" />
    <circle cx="110" cy="245" r="44" stroke="${accent}" stroke-opacity="0.25" stroke-width="4" fill="none" />
    <polygon points="98,225 134,245 98,265" fill="${accent}" fill-opacity="0.35" />
  `;
}

export function renderPosterSvg(options: {
  title: string;
  year?: number;
  rating?: number;
  category: MediaCategory;
  subtitle?: string;
}): string {
  const theme = THEMES[options.category] || THEMES.movie;
  const lines = wrapTitle(options.title);
  const startY = 395 - (lines.length - 1) * 26;

  const titleSvg = lines
    .map(
      (line, index) =>
        `<text x="42" y="${startY + index * 52}" font-family="Segoe UI, Arial, sans-serif" font-size="40" font-weight="800" fill="#F8FAFC">${escapeXml(line)}</text>`
    )
    .join('\n');

  const metaParts: string[] = [];
  if (options.year) metaParts.push(String(options.year));
  if (options.rating) metaParts.push(`★ ${options.rating.toFixed(1)}`);
  if (options.subtitle) metaParts.push(options.subtitle);

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="500" height="750" viewBox="0 0 500 750">
  <defs>
    <linearGradient id="bg" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="${theme.bgTop}" />
      <stop offset="100%" stop-color="${theme.bgBottom}" />
    </linearGradient>
    <radialGradient id="glow" cx="75%" cy="22%" r="65%">
      <stop offset="0%" stop-color="${theme.glow}" stop-opacity="0.28" />
      <stop offset="100%" stop-color="${theme.bgBottom}" stop-opacity="0" />
    </radialGradient>
  </defs>

  <rect width="500" height="750" fill="url(#bg)" />
  <rect width="500" height="750" fill="url(#glow)" />
  ${renderMotif(theme.motif, theme.accent)}

  <rect x="40" y="42" width="248" height="38" rx="19" fill="${theme.accent}" fill-opacity="0.18" stroke="${theme.accent}" stroke-opacity="0.55" />
  <text x="164" y="67" text-anchor="middle" font-family="Segoe UI, Arial, sans-serif" font-size="16" font-weight="700" letter-spacing="1.4" fill="${theme.accent}">${escapeXml(theme.badgeText)}</text>

  ${titleSvg}

  <text x="42" y="662" font-family="Segoe UI, Arial, sans-serif" font-size="22" font-weight="600" fill="#CBD5E1">${escapeXml(metaParts.join('   •   '))}</text>

  <g transform="translate(42, 688)">
    <polygon points="0,12 6,0 14,9 22,0 28,12 14,24" fill="#FB923C" />
    <text x="38" y="18" font-family="Segoe UI, Arial, sans-serif" font-size="16" font-weight="700" fill="#94A3B8">ЛИСИЙ КИНОЗАЛ</text>
  </g>
</svg>`;
}

export function renderBackdropSvg(options: {
  title: string;
  year?: number;
  category: MediaCategory;
}): string {
  const theme = THEMES[options.category] || THEMES.movie;
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="720" viewBox="0 0 1280 720">
  <defs>
    <linearGradient id="heroBg" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="${theme.bgTop}" />
      <stop offset="100%" stop-color="${theme.bgBottom}" />
    </linearGradient>
    <radialGradient id="heroGlow" cx="78%" cy="32%" r="60%">
      <stop offset="0%" stop-color="${theme.glow}" stop-opacity="0.38" />
      <stop offset="100%" stop-color="${theme.bgBottom}" stop-opacity="0" />
    </radialGradient>
  </defs>
  <rect width="1280" height="720" fill="url(#heroBg)" />
  <rect width="1280" height="720" fill="url(#heroGlow)" />
  <circle cx="960" cy="240" r="220" fill="${theme.accent}" fill-opacity="0.12" />
  <circle cx="1050" cy="430" r="150" fill="${theme.glow}" fill-opacity="0.1" />
  <text x="1200" y="665" text-anchor="end" font-family="Segoe UI, Arial, sans-serif" font-size="24" font-weight="700" fill="#F8FAFC" fill-opacity="0.18">${escapeXml(options.title)}${options.year ? ` (${options.year})` : ''}</text>
</svg>`;
}
