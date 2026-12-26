import { KINOBOX_API_URL } from '../config';
import { fileCache } from '../services/cache';
import { MediaCategory, MediaItem, StreamSource } from '../types';
import { VideoProvider } from './types';

interface KinoboxPlayerEntry {
  type?: string;
  iframeUrl?: string;
  url?: string;
  translations?: Array<{ id?: number; name?: string; quality?: string }>;
  success?: boolean;
}

const PROVIDER_LABELS: Record<string, string> = {
  alloha: 'Alloha (озвучка на выбор)',
  collaps: 'Collaps (HD + озвучки)',
  kodik: 'Kodik (сериалы и фильмы)',
  hdvb: 'HDVB (резервный плеер)',
  videocdn: 'VideoCDN',
  ashdi: 'Ashdi',
  turbo: 'Turbo',
  vibix: 'Vibix',
};

function formatKinoboxLabel(rawType?: string, idx = 0): string {
  const key = (rawType || '').trim().toLowerCase();
  if (key && PROVIDER_LABELS[key]) {
    return PROVIDER_LABELS[key];
  }
  return rawType ? `Балансер ${rawType}` : `Балансер #${idx + 1}`;
}

export class KinoboxProvider implements VideoProvider {
  readonly name = 'Kinobox';
  readonly enabled = true;

  async search(_query: string, _category?: MediaCategory | 'all'): Promise<MediaItem[]> {
    // Kinobox работает как агрегатор плееров по ID/названию карточки, отдельный поиск каталога не требуется
    return [];
  }

  async getStreams(item: MediaItem, season?: number, episode?: number): Promise<StreamSource[]> {
    const params = new URLSearchParams();
    if (item.kinopoiskId) {
      params.set('kinopoisk', String(item.kinopoiskId));
    }
    if (item.imdbId) {
      params.set('imdb', item.imdbId);
    }
    if (!item.kinopoiskId && !item.imdbId && item.title) {
      params.set('title', item.title);
    }

    if (!params.toString()) {
      return [];
    }

    const cacheKey = `kinobox:v3:players:${KINOBOX_API_URL}:${params.toString()}:${season ?? ''}:${episode ?? ''}`;

    try {
      return await fileCache.getOrSet(
        cacheKey,
        1800,
        async () => {
          const separator = KINOBOX_API_URL.includes('?') ? '&' : '?';
          const url = `${KINOBOX_API_URL}${separator}${params.toString()}`;
          const response = await fetch(url, {
            headers: {
              Accept: 'application/json',
              'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) LisaCinema/1.0',
            },
            signal: AbortSignal.timeout(3500),
          });

          if (!response.ok) {
            throw new Error(`Kinobox HTTP ${response.status}`);
          }

          const raw = (await response.json()) as
            | KinoboxPlayerEntry[]
            | { data?: KinoboxPlayerEntry[] };
          const entries = Array.isArray(raw) ? raw : Array.isArray(raw?.data) ? raw.data : [];

          const streams: StreamSource[] = [];
          entries.forEach((entry, idx) => {
            const baseIframe = entry.iframeUrl || entry.url;
            if (!baseIframe || typeof baseIframe !== 'string') return;
            if (entry.success === false) return;

            let finalUrl = baseIframe.startsWith('//') ? `https:${baseIframe}` : baseIframe;
            if (item.type === 'tv' && season && episode) {
              try {
                const parsedUrl = new URL(finalUrl);
                // Принудительно подставляем выбранные пользователем сезон и серию
                parsedUrl.searchParams.set('season', String(season));
                parsedUrl.searchParams.set('episode', String(episode));
                finalUrl = parsedUrl.toString();
              } catch {
                // Оставляем исходный URL без модификации
              }
            }

            const translation =
              entry.translations && entry.translations.length > 0
                ? entry.translations
                    .map((t) => t.name)
                    .filter(Boolean)
                    .slice(0, 3)
                    .join(', ')
                : undefined;

            streams.push({
              id: `kinobox-${entry.type || idx}-${idx}`,
              provider: 'Kinobox',
              label: formatKinoboxLabel(entry.type, idx),
              kind: 'iframe',
              url: finalUrl,
              translation,
              quality: 'HD',
            });
          });

          return streams;
        },
        { emptyTtlSeconds: 60 }
      );
    } catch {
      return [];
    }
  }
}
