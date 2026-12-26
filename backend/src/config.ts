import dotenv from 'dotenv';
import fs from 'fs';
import os from 'os';
import path from 'path';

const rootCandidates = [
  path.resolve(__dirname, '../..'),
  process.cwd(),
  path.resolve(process.cwd(), '..'),
];

export const ROOT_DIR =
  rootCandidates.find((dir) => fs.existsSync(path.join(dir, 'package.json'))) ||
  path.resolve(__dirname, '../..');

const envPath = path.join(ROOT_DIR, '.env');
if (fs.existsSync(envPath)) {
  dotenv.config({ path: envPath });
} else {
  dotenv.config();
}

export const PORT = Number(process.env.PORT || 3456);
export const PUBLIC_HOST = (process.env.PUBLIC_HOST || '').trim();
export const TMDB_API_KEY = (process.env.TMDB_API_KEY || '').trim();
export const KP_API_KEY = (process.env.KP_API_KEY || '').trim();
export const YOUTUBE_API_KEY = (process.env.YOUTUBE_API_KEY || '').trim();
export const KINOBOX_API_URL = (process.env.KINOBOX_API_URL || 'https://kinobox.tv/api/players').trim();
export const ENABLE_MOCK_FALLBACK =
  (process.env.ENABLE_MOCK_FALLBACK || 'true').toLowerCase() !== 'false';

export const DATA_DIR = path.join(ROOT_DIR, 'data');
export const CACHE_DIR = path.join(DATA_DIR, 'cache');
export const IMAGE_CACHE_DIR = path.join(DATA_DIR, 'images');
export const USER_DATA_FILE = path.join(DATA_DIR, 'user-data.json');
export const FRONTEND_DIST_DIR = path.join(ROOT_DIR, 'frontend', 'dist');

const rawLocalMediaDir = (process.env.LOCAL_MEDIA_DIR || '').trim();
export const LOCAL_MEDIA_DIR = rawLocalMediaDir
  ? path.isAbsolute(rawLocalMediaDir)
    ? rawLocalMediaDir
    : path.resolve(ROOT_DIR, rawLocalMediaDir)
  : path.join(ROOT_DIR, 'library');

const rawParsersFile = (process.env.CUSTOM_PARSERS_FILE || './backend/parsers.config.json').trim();
export const PARSERS_CONFIG_FILE = path.isAbsolute(rawParsersFile)
  ? rawParsersFile
  : path.resolve(ROOT_DIR, rawParsersFile);
export const LOCAL_PARSERS_CONFIG_FILE = path.join(
  path.dirname(PARSERS_CONFIG_FILE),
  'parsers.local.json'
);

export const CUSTOM_PARSERS_JSON = (process.env.CUSTOM_PARSERS_JSON || '').trim();

export function hasTmdbKey(): boolean {
  return TMDB_API_KEY.length > 0;
}

export function hasKpKey(): boolean {
  return KP_API_KEY.length > 0;
}

export function hasYoutubeKey(): boolean {
  return YOUTUBE_API_KEY.length > 0;
}

export function isMockMode(): boolean {
  return !hasTmdbKey();
}

function scoreNetworkInterface(name: string, address: string): number {
  const lower = name.toLowerCase();
  let score = 0;

  // Приоритет домашним Wi-Fi и Ethernet интерфейсам
  if (lower.includes('wi-fi') || lower.includes('wifi') || lower.includes('wlan') || lower.includes('беспровод')) {
    score += 40;
  } else if (lower.includes('ethernet') || lower.includes('lan')) {
    score += 30;
  }

  // Понижаем виртуальные адаптеры
  const virtualMarkers = ['vethernet', 'wsl', 'hyper-v', 'docker', 'virtualbox', 'vmware', 'loopback', 'vbox', 'tun', 'tap', 'zerotier', 'tailscale', 'hamachi'];
  if (virtualMarkers.some((marker) => lower.includes(marker))) {
    score -= 100;
  }

  // Классические частные подсети домашнего роутера
  if (address.startsWith('192.168.')) {
    score += 50;
  } else if (address.startsWith('10.')) {
    score += 35;
  } else if (/^172\.(1[6-9]|2\d|3[0-1])\./.test(address)) {
    score += 20;
  }

  return score;
}

export function getLocalLanIp(): string {
  if (PUBLIC_HOST) {
    return PUBLIC_HOST;
  }

  const interfaces = os.networkInterfaces();
  const candidates: Array<{ address: string; score: number }> = [];

  for (const [name, entries] of Object.entries(interfaces)) {
    if (!entries) continue;
    for (const entry of entries) {
      if (entry.family === 'IPv4' && !entry.internal && !entry.address.startsWith('169.254.')) {
        candidates.push({
          address: entry.address,
          score: scoreNetworkInterface(name, entry.address),
        });
      }
    }
  }

  candidates.sort((a, b) => b.score - a.score);
  return candidates[0]?.address || '127.0.0.1';
}

export function isPrivateLanAddress(rawIp?: string | null): boolean {
  if (!rawIp) return false;
  const ip = rawIp.replace(/^::ffff:/i, '').trim().toLowerCase();
  if (ip === '127.0.0.1' || ip === '::1' || ip === 'localhost') {
    return true;
  }
  if (ip.startsWith('192.168.') || ip.startsWith('10.')) {
    return true;
  }
  if (/^172\.(1[6-9]|2\d|3[0-1])\./.test(ip)) {
    return true;
  }
  if (ip.startsWith('fc') || ip.startsWith('fd') || ip.startsWith('fe80:')) {
    return true;
  }
  return false;
}
