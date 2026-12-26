import { YOUTUBE_API_KEY, hasYoutubeKey } from '../config';
import { fileCache } from '../services/cache';
import { MediaCategory, MediaItem, StreamSource } from '../types';
import { VideoProvider } from './types';

interface RutubeVideoRow {
  id?: string;
  title?: string;
  description?: string;
  thumbnail_url?: string;
  embed_url?: string;
  video_url?: string;
  duration?: number;
  created_ts?: string;
}

interface RutubeSearchResponse {
  results?: RutubeVideoRow[];
}

interface DailymotionVideoRow {
  id?: string;
  title?: string;
  duration?: number;
  embed_url?: string;
  thumbnail_360_url?: string;
  created_time?: number;
}

interface DailymotionSearchResponse {
  list?: DailymotionVideoRow[];
}

interface YouTubeSearchItem {
  id?: { videoId?: string };
  snippet?: {
    title?: string;
    channelTitle?: string;
  };
}

interface YouTubeSearchResponse {
  items?: YouTubeSearchItem[];
}

const STOP_WORDS = new Set([
  'в', 'на', 'и', 'с', 'по', 'из', 'к', 'от', 'до', 'за', 'о', 'об', 'у', 'не', 'но', 'а', 'для',
  'the', 'a', 'an', 'of', 'in', 'on', 'to', 'for', 'and', 'or', 'my', 'your', 'part', 'часть',
]);

const JUNK_MARKERS = [
  'трейлер',
  'тизер',
  'обзор',
  'пересказ',
  'разбор',
  'реакция',
  'мнение',
  'анонс',
  'фрагмент',
  'отрывок',
  'клип',
  'интервью',
  'shorts',
  'trailer',
  'teaser',
  'review',
  'reaction',
];

function normalizeText(value: string): string {
  return value
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/[^a-zа-я0-9\s]/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractKeywords(value: string): string[] {
  return normalizeText(value)
    .split(' ')
    .filter((word) => word.length >= 2 && !STOP_WORDS.has(word));
}

function matchesTitleKeywords(candidateNorm: string, targetTitle: string): boolean {
  const normTarget = normalizeText(targetTitle);
  if (!normTarget) return false;

  if (candidateNorm.includes(normTarget)) {
    return true;
  }

  const keywords = extractKeywords(targetTitle);
  if (keywords.length === 0) return false;

  const matched = keywords.filter((kw) => {
    const stem = kw.length >= 5 ? kw.slice(0, kw.length - 1) : kw;
    return candidateNorm.includes(stem);
  }).length;

  const minRatio = keywords.length <= 2 ? 1 : 0.7;
  return matched / keywords.length >= minRatio;
}

/** Извлекает номера сезонов в обоих порядках: «24 сезон», «сезон 24», «s24e05» (корректно для кириллицы!) */
function extractSeasonNumbers(normTitle: string): number[] {
  const found = new Set<number>();
  const patterns = [
    /(?:^|[^a-zа-я0-9])(\d{1,2})\s*(?:[сc]езон[аеу]?|season)(?=$|[^a-zа-я0-9])/gi,
    /(?:^|[^a-zа-я0-9])(?:[сc]езон[аеу]?|season)\s*(\d{1,2})(?=$|[^a-zа-я0-9])/gi,
    /(?:^|[^a-zа-я0-9])s0?(\d{1,2})\s*e0?\d{1,3}(?=$|[^a-zа-я0-9])/gi,
  ];
  for (const re of patterns) {
    for (const m of normTitle.matchAll(re)) {
      const n = Number(m[1]);
      if (Number.isFinite(n) && n >= 1 && n <= 60) {
        found.add(n);
      }
    }
  }
  return Array.from(found);
}

/** Извлекает номера серий и выпусков в обоих порядках: «5 серия», «5 выпуск», «выпуск 5», «s24e05» */
function extractEpisodeNumbers(normTitle: string): number[] {
  const found = new Set<number>();
  const patterns = [
    /(?:^|[^a-zа-я0-9])(\d{1,3})\s*(?:[сc]ери[яийю]?|выпуск[аеиов]?|bolum|ep|episode)(?=$|[^a-zа-я0-9])/gi,
    /(?:^|[^a-zа-я0-9])(?:[сc]ери[яийю]?|выпуск[аеиов]?|ep|episode)\s*(\d{1,3})(?=$|[^a-zа-я0-9])/gi,
    /(?:^|[^a-zа-я0-9])s0?\d{1,2}\s*e0?(\d{1,3})(?=$|[^a-zа-я0-9])/gi,
  ];
  for (const re of patterns) {
    for (const m of normTitle.matchAll(re)) {
      const n = Number(m[1]);
      if (Number.isFinite(n) && n >= 1 && n <= 999) {
        found.add(n);
      }
    }
  }
  return Array.from(found);
}

function isRelevantVideoMeta(
  rawTitle: string,
  durationSeconds: number,
  item: MediaItem,
  season?: number,
  episode?: number
): boolean {
  const normTitle = normalizeText(rawTitle);
  if (!normTitle) return false;

  const minDuration = item.type === 'tv' ? 900 : 1200;
  if (durationSeconds > 0 && durationSeconds < minDuration) {
    return false;
  }

  if (JUNK_MARKERS.some((marker) => normTitle.includes(marker))) {
    return false;
  }

  const titles = [item.title, item.originalTitle].filter(
    (t): t is string => Boolean(t && t.trim())
  );
  const titleMatched = titles.some((t) => matchesTitleKeywords(normTitle, t));
  if (!titleMatched) {
    return false;
  }

  if (
    item.type === 'movie' &&
    /(?:^|[^a-zа-я0-9])\d+\s*(?:[сc]ери[яий]|выпуск)(?=$|[^a-zа-я0-9])/i.test(normTitle)
  ) {
    return false;
  }

  if (item.type === 'tv') {
    if (episode) {
      const epNumbers = extractEpisodeNumbers(normTitle);
      if (epNumbers.length > 0 && !epNumbers.includes(episode)) {
        return false;
      }
    }

    if (season) {
      const seasonNumbers = extractSeasonNumbers(normTitle);
      if (seasonNumbers.length > 0 && !seasonNumbers.includes(season)) {
        return false;
      }
    }
  }

  return true;
}

function scoreCandidate(
  rawTitle: string,
  durationSeconds: number,
  item: MediaItem,
  season?: number,
  episode?: number
): number {
  let score = 0;
  const mins = durationSeconds / 60;
  if (item.type === 'movie') {
    if (item.runtimeMinutes && item.runtimeMinutes > 40) {
      const diff = Math.abs(mins - item.runtimeMinutes);
      score += Math.max(0, 100 - diff);
    } else {
      score += mins >= 70 && mins <= 220 ? 85 : mins >= 45 ? 55 : 25;
    }
  } else {
    score += mins >= 35 && mins <= 180 ? 80 : 40;
    const normTitle = normalizeText(rawTitle);
    const seasons = extractSeasonNumbers(normTitle);
    const episodes = extractEpisodeNumbers(normTitle);

    // Огромный приоритет роликам, где явно указаны нужный сезон и серия/выпуск
    if (season && seasons.includes(season)) {
      score += 120;
    } else if (season && season > 1 && seasons.length === 0) {
      score -= 40;
    }
    if (episode && episodes.includes(episode)) {
      score += 120;
    } else if (episode && episodes.length === 0) {
      score -= 30;
    }
  }

  return score;
}

async function queryRutube(searchQuery: string): Promise<RutubeVideoRow[]> {
  const url = `https://rutube.ru/api/search/video/?query=${encodeURIComponent(
    searchQuery
  )}&format=json`;
  const response = await fetch(url, {
    headers: {
      Accept: 'application/json',
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) LisaCinema/1.0',
    },
    signal: AbortSignal.timeout(4500),
  });

  if (!response.ok) return [];
  const data = (await response.json()) as RutubeSearchResponse;
  return Array.isArray(data?.results) ? data.results : [];
}

async function queryDailymotion(searchQuery: string): Promise<DailymotionVideoRow[]> {
  const url = `https://api.dailymotion.com/videos?fields=id,title,duration,embed_url,thumbnail_360_url,created_time&longer_than=20&limit=10&search=${encodeURIComponent(
    searchQuery
  )}`;
  const response = await fetch(url, {
    headers: {
      Accept: 'application/json',
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) LisaCinema/1.0',
    },
    signal: AbortSignal.timeout(4500),
  });

  if (!response.ok) return [];
  const data = (await response.json()) as DailymotionSearchResponse;
  return Array.isArray(data?.list) ? data.list : [];
}

async function queryYouTubeOfficial(searchQuery: string): Promise<YouTubeSearchItem[]> {
  if (!hasYoutubeKey()) return [];
  const params = new URLSearchParams({
    part: 'snippet',
    type: 'video',
    videoDuration: 'long',
    videoEmbeddable: 'true',
    maxResults: '8',
    q: searchQuery,
    key: YOUTUBE_API_KEY,
  });
  const response = await fetch(
    `https://www.googleapis.com/youtube/v3/search?${params.toString()}`,
    {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(4500),
    }
  );
  if (!response.ok) return [];
  const data = (await response.json()) as YouTubeSearchResponse;
  return Array.isArray(data?.items) ? data.items : [];
}

export class FallbackSearchProvider implements VideoProvider {
  readonly name = 'FallbackSearch';
  readonly enabled = true;

  async search(query: string, category?: MediaCategory | 'all'): Promise<MediaItem[]> {
    const cleanQuery = query.trim();
    if (cleanQuery.length < 2) {
      return [];
    }

    const searchPhrase =
      category === 'turkish' ? `${cleanQuery} турецкий сериал` : cleanQuery;

    const cacheKey = `fallback:v5:open:search:${searchPhrase.toLowerCase()}`;

    try {
      return await fileCache.getOrSet(
        cacheKey,
        3600,
        async () => {
          const [rutubeRows, dmRows] = await Promise.all([
            queryRutube(searchPhrase).catch(() => [] as RutubeVideoRow[]),
            queryDailymotion(searchPhrase).catch(() => [] as DailymotionVideoRow[]),
          ]);

          const rutubeItems = rutubeRows
            .filter((row) => {
              if (!row.id || !row.title || (row.duration ?? 0) < 900) return false;
              const norm = normalizeText(row.title);
              if (JUNK_MARKERS.some((j) => norm.includes(j))) return false;
              return matchesTitleKeywords(norm, cleanQuery);
            })
            .slice(0, 5)
            .map((row): MediaItem => {
              const id = `prov-rutube-${row.id}`;
              const yearMatch = row.created_ts?.match(/(20\d{2})/);
              const mappedCategory: MediaCategory =
                category && category !== 'all' ? category : 'provider';

              return {
                id,
                source: 'provider',
                type: mappedCategory === 'turkish' ? 'tv' : 'movie',
                category: mappedCategory,
                title: row.title || cleanQuery,
                year: yearMatch ? Number(yearMatch[1]) : new Date().getFullYear(),
                rating: 0,
                overview:
                  row.description?.trim() ||
                  'Найдено через поиск на открытом видеохостинге Rutube.',
                posterUrl: row.thumbnail_url || `/api/mock-poster/${encodeURIComponent(id)}.svg`,
                backdropUrl: row.thumbnail_url || `/api/mock-backdrop/${encodeURIComponent(id)}.svg`,
                genres: ['Открытый источник'],
                runtimeMinutes: row.duration ? Math.round(row.duration / 60) : undefined,
                providerName: 'Rutube',
                providerUrl: row.embed_url || `https://rutube.ru/play/embed/${row.id}/`,
                foundInProviders: true,
              };
            });

          const dmItems = dmRows
            .filter((row) => {
              if (!row.id || !row.title || (row.duration ?? 0) < 1200) return false;
              const norm = normalizeText(row.title);
              if (JUNK_MARKERS.some((j) => norm.includes(j))) return false;
              return matchesTitleKeywords(norm, cleanQuery);
            })
            .slice(0, 3)
            .map((row): MediaItem => {
              const id = `prov-dm-${row.id}`;
              const year = row.created_time
                ? new Date(row.created_time * 1000).getFullYear()
                : new Date().getFullYear();
              const mappedCategory: MediaCategory =
                category && category !== 'all' ? category : 'provider';

              return {
                id,
                source: 'provider',
                type: mappedCategory === 'turkish' ? 'tv' : 'movie',
                category: mappedCategory,
                title: row.title || cleanQuery,
                year,
                rating: 0,
                overview: 'Найдено на открытом видеохостинге Dailymotion.',
                posterUrl: row.thumbnail_360_url || `/api/mock-poster/${encodeURIComponent(id)}.svg`,
                backdropUrl:
                  row.thumbnail_360_url || `/api/mock-backdrop/${encodeURIComponent(id)}.svg`,
                genres: ['Открытый источник'],
                runtimeMinutes: row.duration ? Math.round(row.duration / 60) : undefined,
                providerName: 'Dailymotion',
                providerUrl: row.embed_url || `https://www.dailymotion.com/embed/video/${row.id}`,
                foundInProviders: true,
              };
            });

          return [...rutubeItems, ...dmItems];
        },
        { emptyTtlSeconds: 90 }
      );
    } catch {
      return [];
    }
  }

  async getStreams(item: MediaItem, season?: number, episode?: number): Promise<StreamSource[]> {
    if (item.source === 'local') {
      return [];
    }

    if (item.id.startsWith('prov-rutube-') && item.providerUrl) {
      return [
        {
          id: `${item.id}-embed`,
          provider: 'Rutube',
          label: 'Rutube (встроенный плеер)',
          kind: 'iframe',
          url: item.providerUrl,
          translation: 'Открытый источник',
        },
      ];
    }

    if (item.id.startsWith('prov-dm-') && item.providerUrl) {
      return [
        {
          id: `${item.id}-embed`,
          provider: 'Dailymotion',
          label: 'Dailymotion (встроенный плеер)',
          kind: 'iframe',
          url: item.providerUrl,
          translation: 'Открытый источник',
        },
      ];
    }

    const rutubeQueries: string[] = [];
    const dmQueries: string[] = [];
    let ytQuery = '';

    if (item.type === 'tv') {
      const s = season || 1;
      const ep = episode || 1;
      // Ищем и «выпуск» (для ТВ-шоу вроде «Битвы экстрасенсов»), и «серия» (для сериалов)
      rutubeQueries.push(`${item.title} ${s} сезон ${ep} выпуск`);
      rutubeQueries.push(`${item.title} ${s} сезон ${ep} серия`);
      if (s === 1) {
        rutubeQueries.push(`${item.title} ${ep} серия`);
      }
      dmQueries.push(`${item.title} ${s > 1 ? `${s} сезон ` : ''}${ep} серия`);
      dmQueries.push(`${item.title} ${s} сезон ${ep} выпуск`);
      ytQuery = `${item.title} ${s} сезон ${ep} серия`;
    } else {
      rutubeQueries.push(`${item.title} ${item.year} фильм`);
      rutubeQueries.push(`${item.title} фильм`);
      if (item.originalTitle && item.originalTitle !== item.title) {
        rutubeQueries.push(`${item.title} ${item.originalTitle}`);
      }
      dmQueries.push(`${item.title} ${item.year} фильм`);
      dmQueries.push(`${item.title} фильм`);
      ytQuery = `${item.title} ${item.year} фильм полностью`;
    }

    const cacheKey = `fallback:v6:open:streams:${item.id}:${season ?? ''}:${episode ?? ''}`;

    let embedSources: StreamSource[] = [];
    try {
      embedSources = await fileCache.getOrSet(
        cacheKey,
        3600,
        async () => {
          const [rutubeSettled, dmSettled, ytRows] = await Promise.all([
            Promise.allSettled(rutubeQueries.slice(0, 3).map((q) => queryRutube(q))),
            Promise.allSettled(dmQueries.slice(0, 2).map((q) => queryDailymotion(q))),
            hasYoutubeKey() ? queryYouTubeOfficial(ytQuery).catch(() => [] as YouTubeSearchItem[]) : Promise.resolve([] as YouTubeSearchItem[]),
          ]);

          const rutubeCandidates: RutubeVideoRow[] = [];
          const seenRutube = new Set<string>();
          for (const res of rutubeSettled) {
            if (res.status !== 'fulfilled') continue;
            for (const row of res.value) {
              if (!row.id || seenRutube.has(row.id)) continue;
              if (isRelevantVideoMeta(row.title || '', row.duration ?? 0, item, season, episode)) {
                seenRutube.add(row.id);
                rutubeCandidates.push(row);
              }
            }
          }

          rutubeCandidates.sort(
            (a, b) =>
              scoreCandidate(b.title || '', b.duration ?? 0, item, season, episode) -
              scoreCandidate(a.title || '', a.duration ?? 0, item, season, episode)
          );

          const rutubeStreams: StreamSource[] = rutubeCandidates.slice(0, 4).map((row, idx) => ({
            id: `rutube-fallback-${row.id}`,
            provider: 'Rutube',
            label: row.title ? `Rutube: ${row.title.slice(0, 56)}` : `Rutube (вариант ${idx + 1})`,
            kind: 'iframe',
            url: row.embed_url || `https://rutube.ru/play/embed/${row.id}/`,
            translation: row.duration ? `≈ ${Math.round(row.duration / 60)} мин` : 'Открытый источник',
          }));

          const dmCandidates: DailymotionVideoRow[] = [];
          const seenDm = new Set<string>();
          for (const res of dmSettled) {
            if (res.status !== 'fulfilled') continue;
            for (const row of res.value) {
              if (!row.id || seenDm.has(row.id)) continue;
              if (isRelevantVideoMeta(row.title || '', row.duration ?? 0, item, season, episode)) {
                seenDm.add(row.id);
                dmCandidates.push(row);
              }
            }
          }

          dmCandidates.sort(
            (a, b) =>
              scoreCandidate(b.title || '', b.duration ?? 0, item, season, episode) -
              scoreCandidate(a.title || '', a.duration ?? 0, item, season, episode)
          );

          const dmStreams: StreamSource[] = dmCandidates.slice(0, 3).map((row, idx) => ({
            id: `dm-fallback-${row.id}`,
            provider: 'Dailymotion',
            label: row.title
              ? `Dailymotion: ${row.title.slice(0, 52)}`
              : `Dailymotion (вариант ${idx + 1})`,
            kind: 'iframe',
            url: row.embed_url || `https://www.dailymotion.com/embed/video/${row.id}`,
            translation: row.duration ? `≈ ${Math.round(row.duration / 60)} мин` : 'Открытый источник',
          }));

          const ytStreams: StreamSource[] = [];
          const seenYt = new Set<string>();
          for (const row of ytRows) {
            const vid = row.id?.videoId;
            const title = row.snippet?.title || '';
            if (!vid || seenYt.has(vid)) continue;
            if (!isRelevantVideoMeta(title, 0, item, season, episode)) continue;
            seenYt.add(vid);
            ytStreams.push({
              id: `yt-official-${vid}`,
              provider: 'YouTube',
              label: `YouTube: ${title.slice(0, 52)}`,
              kind: 'iframe',
              url: `https://www.youtube.com/embed/${encodeURIComponent(vid)}?rel=0`,
              translation: row.snippet?.channelTitle || 'YouTube (длинное видео)',
            });
            if (ytStreams.length >= 3) break;
          }

          return [...rutubeStreams, ...ytStreams, ...dmStreams];
        },
        { emptyTtlSeconds: 90 }
      );
    } catch {
      embedSources = [];
    }

    const isRussianOrigin = Boolean(item.originCountry?.includes('RU'));
    const epSuffix =
      item.type === 'tv' && episode
        ? season && season > 1
          ? ` ${season} сезон ${episode} серия`
          : ` ${episode} серия`
        : ` ${item.year}`;
    const externalQuery = `${item.title}${epSuffix}${isRussianOrigin ? '' : ' русская озвучка'}`.trim();
    const showQuery =
      item.type === 'tv' && episode
        ? `${item.title} ${season || 1} сезон ${episode} выпуск`
        : `${item.title} ${item.year}`;

    const externalFallback: StreamSource[] = [
      {
        id: 'fallback-rutube-search',
        provider: 'Rutube',
        label: 'Найти на Rutube',
        kind: 'external',
        url: `https://rutube.ru/search/?query=${encodeURIComponent(isRussianOrigin ? showQuery : externalQuery)}`,
        note: 'Официальные каналы ТНТ, Домашний, Мосфильм и др.',
      },
      {
        id: 'fallback-vk-search',
        provider: 'VK Видео',
        label: 'Найти на VK Видео',
        kind: 'external',
        url: `https://vkvideo.ru/?q=${encodeURIComponent(isRussianOrigin ? showQuery : externalQuery)}`,
        note: 'Удобно для старых сезонов, шоу и турецких сериалов',
      },
      {
        id: 'fallback-ok-search',
        provider: 'OK.ru Видео',
        label: 'Найти на OK.ru Видео',
        kind: 'external',
        url: `https://ok.ru/video/search?st.query=${encodeURIComponent(isRussianOrigin ? showQuery : externalQuery)}`,
        note: 'Большая коллекция сериалов, мелодрам и архивных выпусков',
      },
      {
        id: 'fallback-smotrim-search',
        provider: 'Смотрим',
        label: 'Найти на Смотрим (ВГТРК)',
        kind: 'external',
        url: `https://smotrim.ru/search?q=${encodeURIComponent(item.title)}`,
        note: 'Официальный бесплатный каталог сериалов и кино',
      },
      {
        id: 'fallback-youtube-search',
        provider: 'YouTube',
        label: 'Найти на YouTube (>20 мин)',
        kind: 'external',
        url: `https://www.youtube.com/results?search_query=${encodeURIComponent(isRussianOrigin ? showQuery : externalQuery)}&sp=EgIYAg%3D%3D`,
        note: 'Фильтр только полных видео дольше 20 минут',
      },
    ];

    return [...embedSources, ...externalFallback];
  }
}
