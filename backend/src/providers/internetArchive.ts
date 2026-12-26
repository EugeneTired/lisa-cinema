import { fileCache } from '../services/cache';
import { MediaCategory, MediaItem, StreamSource } from '../types';
import { VideoProvider } from './types';

interface ArchiveDoc {
  identifier?: string;
  title?: string;
  year?: string | number;
}

interface ArchiveSearchResponse {
  response?: {
    docs?: ArchiveDoc[];
  };
}

interface ArchiveMetadataFile {
  name?: string;
  format?: string;
  size?: string | number;
  length?: string | number;
}

interface ArchiveMetadataResponse {
  files?: ArchiveMetadataFile[];
}

function normalizeTitle(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9\s]/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function isGoodArchiveTitle(docTitle: string, target: string): boolean {
  const cand = normalizeTitle(docTitle);
  const norm = normalizeTitle(target);
  if (!cand || !norm || norm.length < 3) return false;
  if (cand === norm) return true;
  // Избегаем подкастов, обзоров и трейлеров
  if (/(trailer|review|podcast|interview|rifftrax|commentary|teaser|clip)/i.test(cand)) {
    return false;
  }
  return cand.includes(norm) && cand.length <= norm.length + 28;
}

function parseArchiveLengthSeconds(raw?: string | number): number {
  if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
  if (typeof raw !== 'string') return 0;
  const trimmed = raw.trim();
  if (!trimmed) return 0;
  if (trimmed.includes(':')) {
    const parts = trimmed.split(':').map((p) => Number(p));
    if (parts.every((n) => Number.isFinite(n))) {
      if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
      if (parts.length === 2) return parts[0] * 60 + parts[1];
    }
  }
  const asNum = Number(trimmed);
  return Number.isFinite(asNum) ? asNum : 0;
}

function scoreArchiveMp4(f: ArchiveMetadataFile): number {
  const name = (f.name || '').toLowerCase();
  const sizeMb = Number(f.size || 0) / (1024 * 1024);
  let score = 0;
  if (name.includes('1080p')) score += 60;
  else if (name.includes('720p')) score += 50;
  if (/(ipod|iphone|psp|ps3|mobile|512kb)/i.test(name)) score -= 45;
  if (sizeMb >= 200 && sizeMb <= 2500) score += 30;
  return score;
}

async function resolveArchiveMp4(identifier: string): Promise<{ url: string; labelNote?: string } | null> {
  try {
    const res = await fetch(`https://archive.org/metadata/${encodeURIComponent(identifier)}`, {
      headers: { Accept: 'application/json', 'User-Agent': 'LisaCinema/1.1' },
      signal: AbortSignal.timeout(8500),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as ArchiveMetadataResponse;
    const files = Array.isArray(data?.files) ? data.files : [];

    const mp4Candidates = files
      .filter((f) => {
        if (!f.name || !/\.mp4$/i.test(f.name)) return false;
        if (/_512kb\.mp4$/i.test(f.name)) return false;
        const sizeBytes = Number(f.size || 0);
        if (sizeBytes > 0 && sizeBytes < 25 * 1024 * 1024) return false;
        const lengthSec = parseArchiveLengthSeconds(f.length);
        if (lengthSec > 0 && lengthSec < 1200) return false;
        return true;
      })
      .sort((a, b) => scoreArchiveMp4(b) - scoreArchiveMp4(a) || Number(b.size || 0) - Number(a.size || 0));

    const best = mp4Candidates[0];
    if (!best?.name) return null;

    const secs = parseArchiveLengthSeconds(best.length);
    const mins = secs > 0 ? Math.round(secs / 60) : 0;
    const encodedPath = best.name
      .split('/')
      .map((seg) => encodeURIComponent(seg))
      .join('/');

    return {
      url: `https://archive.org/download/${encodeURIComponent(identifier)}/${encodedPath}`,
      labelNote: mins > 0 ? `Прямой MP4 • ≈ ${mins} мин` : 'Прямой MP4 • Public Domain',
    };
  } catch {
    return null;
  }
}

/**
 * Официальная открытая медиатека Internet Archive (archive.org).
 * Работает для классических фильмов в общественном достоянии (до 1978 года),
 * отдаёт прямые MP4-потоки без рекламы прямо в нативный плеер.
 */
export class InternetArchiveProvider implements VideoProvider {
  readonly name = 'InternetArchive';
  readonly enabled = true;

  async search(_query: string, _category?: MediaCategory | 'all'): Promise<MediaItem[]> {
    return [];
  }

  async getStreams(item: MediaItem): Promise<StreamSource[]> {
    if (item.source === 'local' || item.type !== 'movie') {
      return [];
    }
    // В общественном достоянии в основном классика кино и хоррора до конца 1970-х
    if (!item.year || item.year > 1978) {
      return [];
    }

    const searchTitle = (item.originalTitle || item.title || '').trim();
    if (!searchTitle || !/[a-zA-Z]/.test(searchTitle)) {
      return [];
    }

    const cleanTitle = searchTitle.replace(/["()]/g, ' ').replace(/\s+/g, ' ').trim();
    const cacheKey = `archive-org:v2:streams:${item.id}:${cleanTitle.toLowerCase()}`;

    try {
      return await fileCache.getOrSet(
        cacheKey,
        86400,
        async () => {
          const query = `title:("${cleanTitle}") AND mediatype:(movies)`;
          const url = `https://archive.org/advancedsearch.php?q=${encodeURIComponent(
            query
          )}&fl[]=identifier&fl[]=title&fl[]=year&sort[]=downloads+desc&rows=8&output=json`;

          const res = await fetch(url, {
            headers: {
              Accept: 'application/json',
              'User-Agent': 'LisaCinema/1.1',
            },
            signal: AbortSignal.timeout(8500),
          });
          if (!res.ok) {
            throw new Error(`Archive.org HTTP ${res.status}`);
          }

          const data = (await res.json()) as ArchiveSearchResponse;
          const docs = (data.response?.docs || []).filter((doc) => {
            if (!doc.identifier || !doc.title) return false;
            if (!isGoodArchiveTitle(doc.title, cleanTitle)) return false;
            const docYear = Number(String(doc.year || '').slice(0, 4));
            if (Number.isFinite(docYear) && docYear > 1900 && Math.abs(docYear - item.year) > 4) {
              return false;
            }
            return true;
          });

          const resolvedPairs = await Promise.all(
            docs.slice(0, 2).map(async (doc) => {
              if (!doc.identifier) return null;
              const resolved = await resolveArchiveMp4(doc.identifier);
              if (!resolved) return null;
              return { doc, resolved };
            })
          );

          const streams: StreamSource[] = [];
          for (const pair of resolvedPairs) {
            if (!pair) continue;
            streams.push({
              id: `archive-mp4-${pair.doc.identifier}`,
              provider: 'Internet Archive',
              label: `Internet Archive • ${pair.doc.title?.slice(0, 42) || item.title}`,
              kind: 'mp4',
              url: pair.resolved.url,
              translation: pair.resolved.labelNote,
              note: 'Открытый архив классики кино — прямой поток без рекламы',
            });
          }

          return streams;
        },
        { emptyTtlSeconds: 600 }
      );
    } catch {
      return [];
    }
  }
}
