import {
  ENABLE_MOCK_FALLBACK,
  KP_API_KEY,
  TMDB_API_KEY,
  hasKpKey,
  isMockMode,
} from '../config';
import { providerRegistry } from '../providers/registry';
import {
  CastMember,
  EpisodeBrief,
  MediaCategory,
  MediaItem,
  MediaType,
  SeasonSummary,
} from '../types';
import { fileCache } from './cache';
import { localLibraryService } from './localLibrary';
import {
  ALL_MOCK_ITEMS,
  MOCK_HORRORS,
  MOCK_MOVIES,
  MOCK_RARE_PROVIDER_ITEMS,
  MOCK_TURKISH_SERIES,
} from './mockData';

const TMDB_BASE = 'https://api.themoviedb.org/3';
// Картинки отдаются через локальный прокси /api/images/tmdb/... и кэшируются на диске на 7 дней
const TMDB_IMG_PROXY = '/api/images/tmdb';

const GENRE_ID_TO_RU: Record<number, string> = {
  28: 'Боевик',
  12: 'Приключения',
  16: 'Мультфильм',
  35: 'Комедия',
  80: 'Криминал',
  99: 'Документальный',
  18: 'Драма',
  10751: 'Семейный',
  14: 'Фэнтези',
  36: 'Исторический',
  27: 'Ужасы',
  10402: 'Музыка',
  9648: 'Детектив',
  10749: 'Мелодрама',
  878: 'Фантастика',
  53: 'Триллер',
  10752: 'Военный',
  37: 'Вестерн',
  10759: 'Боевик',
  10765: 'Фантастика',
  10768: 'Исторический',
};

const MOVIE_GENRE_SLUGS: Record<string, number> = {
  romance: 10749,
  comedy: 35,
  drama: 18,
  family: 10751,
  detective: 9648,
  thriller: 53,
  adventure: 12,
  history: 36,
  scifi: 878,
  fantasy: 14,
  action: 28,
  crime: 80,
  animation: 16,
};

const TURKISH_GENRE_SLUGS: Record<string, number> = {
  romance: 10749,
  drama: 18,
  comedy: 35,
  history: 36,
};

const SLUG_TO_RU_GENRE: Record<string, string> = {
  romance: 'Мелодрама',
  comedy: 'Комедия',
  drama: 'Драма',
  family: 'Семейный',
  detective: 'Детектив',
  thriller: 'Триллер',
  adventure: 'Приключения',
  history: 'Исторический',
  scifi: 'Фантастика',
  fantasy: 'Фэнтези',
  action: 'Боевик',
  crime: 'Криминал',
  animation: 'Мультфильм',
};

const MOVIE_COUNTRY_PARAMS: Record<string, string> = {
  ru: 'RU',
  tr: 'TR',
  eu: 'FR|IT|GB|ES|DE',
  us: 'US',
  asia: 'KR|JP|CN',
};

interface TmdbEpisodeRaw {
  season_number?: number;
  episode_number?: number;
  name?: string;
  air_date?: string | null;
  overview?: string;
  still_path?: string | null;
}

interface TmdbSeasonRaw {
  season_number?: number;
  name?: string;
  episode_count?: number;
  air_date?: string | null;
  poster_path?: string | null;
}

interface TmdbCastRaw {
  id: number;
  name?: string;
  character?: string;
  profile_path?: string | null;
}

interface TmdbRawResult {
  id: number;
  media_type?: 'movie' | 'tv' | 'person';
  title?: string;
  name?: string;
  original_title?: string;
  original_name?: string;
  overview?: string;
  poster_path?: string | null;
  backdrop_path?: string | null;
  release_date?: string;
  first_air_date?: string;
  vote_average?: number;
  genre_ids?: number[];
  genres?: Array<{ id: number; name: string }>;
  origin_country?: string[];
  runtime?: number;
  episode_run_time?: number[];
  number_of_seasons?: number;
  number_of_episodes?: number;
  tagline?: string;
  external_ids?: { imdb_id?: string | null };
  videos?: {
    results?: Array<{
      key?: string;
      site?: string;
      type?: string;
      name?: string;
      official?: boolean;
    }>;
  };
  credits?: {
    cast?: TmdbCastRaw[];
  };
  recommendations?: {
    results?: TmdbRawResult[];
  };
  seasons?: TmdbSeasonRaw[];
  last_episode_to_air?: TmdbEpisodeRaw | null;
  next_episode_to_air?: TmdbEpisodeRaw | null;
}

function mapEpisodeBrief(raw?: TmdbEpisodeRaw | null): EpisodeBrief | undefined {
  if (!raw || typeof raw.season_number !== 'number' || typeof raw.episode_number !== 'number') {
    return undefined;
  }
  return {
    seasonNumber: raw.season_number,
    episodeNumber: raw.episode_number,
    name: raw.name?.trim() || `Серия ${raw.episode_number}`,
    airDate: raw.air_date || undefined,
    overview: raw.overview?.trim() || undefined,
    stillUrl: raw.still_path ? `${TMDB_IMG_PROXY}/w300${raw.still_path}` : undefined,
  };
}

function pickBestTrailer(
  videos?: Array<{ key?: string; site?: string; type?: string; name?: string; official?: boolean }>
): { url: string; title: string } | null {
  if (!Array.isArray(videos) || videos.length === 0) return null;
  const yt = videos.filter((v) => v.site === 'YouTube' && v.key);
  if (yt.length === 0) return null;
  const chosen =
    yt.find((v) => v.type === 'Trailer' && v.official) ||
    yt.find((v) => v.type === 'Trailer') ||
    yt.find((v) => v.type === 'Teaser') ||
    yt[0];
  if (!chosen?.key) return null;
  return {
    url: `https://www.youtube.com/embed/${chosen.key}?rel=0`,
    title: chosen.name ? `Трейлер: ${chosen.name}` : 'Официальный трейлер',
  };
}

interface TmdbListResponse {
  page?: number;
  total_pages?: number;
  results?: TmdbRawResult[];
}

async function tmdbFetch<T>(endpoint: string, params: Record<string, string> = {}): Promise<T> {
  const url = new URL(`${TMDB_BASE}${endpoint}`);
  url.searchParams.set('language', 'ru-RU');
  for (const [key, val] of Object.entries(params)) {
    if (val !== undefined && val !== '') {
      url.searchParams.set(key, val);
    }
  }

  const headers: Record<string, string> = {
    Accept: 'application/json',
  };

  // TMDB v4 токены обычно длиннее 60 символов (JWT), v3 ключи — 32 символа
  if (TMDB_API_KEY.length > 50 || TMDB_API_KEY.includes('.')) {
    headers.Authorization = `Bearer ${TMDB_API_KEY}`;
  } else {
    url.searchParams.set('api_key', TMDB_API_KEY);
  }

  const response = await fetch(url.toString(), {
    headers,
    signal: AbortSignal.timeout(7000),
  });

  if (!response.ok) {
    throw new Error(`TMDB HTTP ${response.status}`);
  }

  return (await response.json()) as T;
}

function mapTmdbItem(raw: TmdbRawResult, forcedType?: MediaType, forcedCategory?: MediaCategory): MediaItem {
  const type: MediaType = forcedType || (raw.media_type === 'tv' || raw.name ? 'tv' : 'movie');
  const genreIds = raw.genres ? raw.genres.map((g) => g.id) : raw.genre_ids || [];
  const genres =
    raw.genres && raw.genres.length > 0
      ? raw.genres.map((g) => GENRE_ID_TO_RU[g.id] || g.name)
      : genreIds.map((gid) => GENRE_ID_TO_RU[gid]).filter(Boolean);

  let category: MediaCategory = forcedCategory || 'movie';
  if (!forcedCategory) {
    if (genreIds.includes(27)) {
      category = 'horror';
    } else if (type === 'tv' && (raw.origin_country || []).includes('TR')) {
      category = 'turkish';
    } else {
      category = 'movie';
    }
  }

  const dateStr = raw.release_date || raw.first_air_date || '';
  const year = dateStr ? Number(dateStr.slice(0, 4)) || new Date().getFullYear() : new Date().getFullYear();
  const id = `tmdb-${type}-${raw.id}`;

  return {
    id,
    source: 'tmdb',
    tmdbId: raw.id,
    imdbId: raw.external_ids?.imdb_id || undefined,
    type,
    category,
    title: raw.title || raw.name || raw.original_title || raw.original_name || 'Без названия',
    originalTitle: raw.original_title || raw.original_name,
    year,
    rating: Number((raw.vote_average || 0).toFixed(1)),
    overview:
      raw.overview?.trim() ||
      'Описание на русском языке готовится. Вы уже можете открыть плеер и выбрать озвучку.',
    posterUrl: raw.poster_path
      ? `${TMDB_IMG_PROXY}/w500${raw.poster_path}`
      : `/api/mock-poster/${encodeURIComponent(id)}.svg`,
    backdropUrl: raw.backdrop_path
      ? `${TMDB_IMG_PROXY}/w1280${raw.backdrop_path}`
      : `/api/mock-backdrop/${encodeURIComponent(id)}.svg`,
    genres: genres.length > 0 ? genres : category === 'horror' ? ['Ужасы'] : ['Кино'],
    genreIds,
    runtimeMinutes: raw.runtime || raw.episode_run_time?.[0],
    seasonsCount: raw.number_of_seasons,
    episodesCount: raw.number_of_episodes,
    originCountry: raw.origin_country,
    tagline: raw.tagline || undefined,
  };
}

interface KpFilmSearchResult {
  filmId?: number;
  kinopoiskId?: number;
  rating?: string;
  ratingKinopoisk?: number;
  description?: string;
}

async function enrichWithKinopoisk(item: MediaItem): Promise<MediaItem> {
  if (!hasKpKey()) {
    return item;
  }

  const cacheKey = `kp:enrich:${item.id}:${item.imdbId || item.title}`;
  try {
    const kpData = await fileCache.getOrSet(cacheKey, 86400, async () => {
      // 1. Точный поиск по imdbId через v2.2
      if (item.imdbId) {
        const res = await fetch(
          `https://kinopoiskapiunofficial.tech/api/v2.2/films?imdbId=${encodeURIComponent(item.imdbId)}`,
          {
            headers: { 'X-API-KEY': KP_API_KEY, Accept: 'application/json' },
            signal: AbortSignal.timeout(5000),
          }
        );
        if (res.ok) {
          const data = (await res.json()) as { items?: KpFilmSearchResult[] };
          const first = data.items?.[0];
          if (first?.kinopoiskId) {
            return {
              kinopoiskId: first.kinopoiskId,
              kpRating: first.ratingKinopoisk,
            };
          }
        }
      }

      // 2. Запасной поиск по названию и году через v2.1
      const query = item.originalTitle || item.title;
      const res = await fetch(
        `https://kinopoiskapiunofficial.tech/api/v2.1/films/search-by-keyword?keyword=${encodeURIComponent(
          query
        )}&page=1`,
        {
          headers: { 'X-API-KEY': KP_API_KEY, Accept: 'application/json' },
          signal: AbortSignal.timeout(5000),
        }
      );
      if (!res.ok) return null;

      const data = (await res.json()) as { films?: Array<KpFilmSearchResult & { year?: string }> };
      const match =
        data.films?.find((f) => Number(f.year) === item.year) || data.films?.[0];
      if (!match) return null;

      return {
        kinopoiskId: match.filmId || match.kinopoiskId,
        kpRating: match.rating ? Number(match.rating) || undefined : undefined,
        description: match.description,
      };
    });

    if (!kpData) return item;
    return {
      ...item,
      kinopoiskId: kpData.kinopoiskId ?? item.kinopoiskId,
      kpRating: kpData.kpRating ?? item.kpRating,
      overview:
        item.overview.includes('готовится') && kpData.description
          ? kpData.description
          : item.overview,
    };
  } catch {
    return item;
  }
}

function matchesYearRange(year: number, yearRange?: string): boolean {
  if (!yearRange || yearRange === 'all') return true;
  const currentYear = new Date().getFullYear();
  if (yearRange === 'recent') return year >= currentYear - 1 && year <= currentYear;
  if (yearRange === '2025-2026') return year >= 2025 && year <= Math.max(2026, currentYear);
  if (yearRange === '2023-2024') return year >= 2023 && year <= 2024;
  if (yearRange === '2020-2022') return year >= 2020 && year <= 2022;
  if (yearRange === '2010-2019') return year >= 2010 && year <= 2019;
  if (yearRange === 'classic') return year < 2010;
  return true;
}

function yearRangeParams(yearRange?: string): Record<string, string> {
  const today = new Date().toISOString().slice(0, 10);
  const currentYear = new Date().getFullYear();
  if (yearRange === 'recent') {
    return {
      'primary_release_date.gte': `${currentYear - 1}-01-01`,
      'primary_release_date.lte': today,
    };
  }
  if (yearRange === '2025-2026') {
    return { 'primary_release_date.gte': '2025-01-01', 'primary_release_date.lte': today };
  }
  if (yearRange === '2023-2024') {
    return { 'primary_release_date.gte': '2023-01-01', 'primary_release_date.lte': '2024-12-31' };
  }
  if (yearRange === '2020-2022') {
    return { 'primary_release_date.gte': '2020-01-01', 'primary_release_date.lte': '2022-12-31' };
  }
  if (yearRange === '2010-2019') {
    return { 'primary_release_date.gte': '2010-01-01', 'primary_release_date.lte': '2019-12-31' };
  }
  if (yearRange === 'classic') {
    return { 'primary_release_date.lte': '2009-12-31' };
  }
  return {};
}

function getDaySeed(): number {
  const now = new Date();
  return now.getFullYear() * 10000 + (now.getMonth() + 1) * 100 + now.getDate();
}

function normalizeTitleKey(title: string): string {
  return title
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/\([^)]*\)/g, ' ')
    .replace(/[^a-zа-я0-9\s]/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

class MetadataService {
  async getHomeCollections() {
    if (!isMockMode()) {
      try {
        const data = await fileCache.getOrSet('catalog:home:v2:tmdb', 1800, async () => {
          const [turkishRes, moviesRes, romComRes, thrillerRes, classicsRes, horrorRes] =
            await Promise.all([
              tmdbFetch<TmdbListResponse>('/discover/tv', {
                with_origin_country: 'TR',
                sort_by: 'popularity.desc',
                page: '1',
              }),
              tmdbFetch<TmdbListResponse>('/discover/movie', {
                without_genres: '27',
                sort_by: 'popularity.desc',
                'vote_count.gte': '100',
                page: '1',
              }),
              tmdbFetch<TmdbListResponse>('/discover/movie', {
                with_genres: '10749|35',
                without_genres: '27',
                sort_by: 'popularity.desc',
                'vote_average.gte': '6.7',
                'vote_count.gte': '120',
                page: '1',
              }),
              tmdbFetch<TmdbListResponse>('/discover/movie', {
                with_genres: '9648|53',
                without_genres: '27',
                sort_by: 'popularity.desc',
                'vote_average.gte': '6.7',
                'vote_count.gte': '150',
                page: '1',
              }),
              tmdbFetch<TmdbListResponse>('/discover/movie', {
                without_genres: '27',
                'primary_release_date.lte': '2015-12-31',
                sort_by: 'vote_average.desc',
                'vote_count.gte': '1500',
                page: '1',
              }),
              tmdbFetch<TmdbListResponse>('/discover/movie', {
                with_genres: '27',
                sort_by: 'popularity.desc',
                'vote_count.gte': '80',
                page: '1',
              }),
            ]);

          const turkish = (turkishRes.results || [])
            .slice(0, 14)
            .map((r) => mapTmdbItem(r, 'tv', 'turkish'));
          const movies = (moviesRes.results || [])
            .slice(0, 14)
            .map((r) => mapTmdbItem(r, 'movie', 'movie'));
          const cozyRomComs = (romComRes.results || [])
            .slice(0, 14)
            .map((r) => mapTmdbItem(r, 'movie', 'movie'));
          const grippingThrillers = (thrillerRes.results || [])
            .slice(0, 14)
            .map((r) => mapTmdbItem(r, 'movie', 'movie'));
          const belovedClassics = (classicsRes.results || [])
            .slice(0, 14)
            .map((r) => mapTmdbItem(r, 'movie', 'movie'));
          const horrors = (horrorRes.results || [])
            .slice(0, 14)
            .map((r) => mapTmdbItem(r, 'movie', 'horror'));

          const candidatePool = [
            ...turkish.slice(0, 4),
            ...movies.slice(0, 4),
            ...cozyRomComs.slice(0, 3),
            ...belovedClassics.slice(0, 3),
          ].filter((item) => !item.overview.includes('готовится'));

          const uniqueCandidates: MediaItem[] = [];
          const seenHero = new Set<string>();
          for (const c of candidatePool) {
            if (!seenHero.has(c.id)) {
              seenHero.add(c.id);
              uniqueCandidates.push(c);
            }
          }

          const fallbackPool = uniqueCandidates.length > 0 ? uniqueCandidates : [...turkish, ...movies];

          return {
            mockMode: false,
            heroCandidates: fallbackPool.slice(0, 10),
            freshTurkish: turkish,
            newMovies: movies,
            cozyRomComs,
            grippingThrillers,
            belovedClassics,
            topHorrors: horrors,
          };
        });

        const dayIdx =
          data.heroCandidates.length > 0 ? getDaySeed() % data.heroCandidates.length : 0;
        const hero = data.heroCandidates[dayIdx] || data.freshTurkish[0] || data.newMovies[0];

        providerRegistry.rememberItems([
          ...(hero ? [hero] : []),
          ...data.heroCandidates,
          ...data.freshTurkish,
          ...data.newMovies,
          ...data.cozyRomComs,
          ...data.grippingThrillers,
          ...data.belovedClassics,
          ...data.topHorrors,
        ]);
        return { ...data, hero };
      } catch {
        if (!ENABLE_MOCK_FALLBACK) throw new Error('Не удалось загрузить каталог TMDB');
      }
    }

    const freshTurkish = [...MOCK_TURKISH_SERIES].sort((a, b) => b.year - a.year);
    const newMovies = [...MOCK_MOVIES].sort((a, b) => b.year - a.year);
    const cozyRomComs = MOCK_MOVIES.filter(
      (m) => m.genres.includes('Комедия') || m.genres.includes('Мелодрама')
    );
    const grippingThrillers = MOCK_MOVIES.filter(
      (m) => m.genres.includes('Детектив') || m.genres.includes('Триллер')
    );
    const belovedClassics = [...MOCK_MOVIES]
      .filter((m) => m.year <= 2015)
      .sort((a, b) => b.rating - a.rating);
    const topHorrors = [...MOCK_HORRORS].sort((a, b) => b.rating - a.rating);
    const heroCandidates = [...freshTurkish.slice(0, 4), ...newMovies.slice(0, 4)];
    const hero = heroCandidates[getDaySeed() % heroCandidates.length] || freshTurkish[0];

    providerRegistry.rememberItems([...freshTurkish, ...newMovies, ...topHorrors]);

    return {
      mockMode: true,
      hero,
      heroCandidates,
      freshTurkish,
      newMovies,
      cozyRomComs,
      grippingThrillers,
      belovedClassics,
      topHorrors,
    };
  }

  async getTurkish(options: {
    tab?: 'new' | 'popular' | 'rare';
    genre?: string;
    rareQuery?: string;
    page?: number;
  }) {
    const tab = options.tab || 'popular';
    const genreSlug = options.genre || 'all';
    const page = options.page || 1;

    if (tab === 'rare') {
      const items = await providerRegistry.getCustomRareItems(options.rareQuery || '');
      return {
        mockMode: isMockMode(),
        items,
        page: 1,
        totalPages: 1,
        hasMore: false,
      };
    }

    if (!isMockMode()) {
      try {
        const cacheKey = `catalog:turkish:v2:${tab}:${genreSlug}:${page}`;
        const result = await fileCache.getOrSet(cacheKey, 1800, async () => {
          const genreId = TURKISH_GENRE_SLUGS[genreSlug];
          const res = await tmdbFetch<TmdbListResponse>('/discover/tv', {
            with_origin_country: 'TR',
            sort_by: tab === 'new' ? 'first_air_date.desc' : 'popularity.desc',
            ...(tab === 'new' ? { 'first_air_date.lte': new Date().toISOString().slice(0, 10) } : {}),
            ...(genreId ? { with_genres: String(genreId) } : {}),
            page: String(page),
          });
          const totalPages = Math.min(res.total_pages || 1, 500);
          return {
            items: (res.results || []).map((r) => mapTmdbItem(r, 'tv', 'turkish')),
            page,
            totalPages,
            hasMore: page < totalPages,
          };
        });
        providerRegistry.rememberItems(result.items);
        return { mockMode: false, ...result };
      } catch {
        if (!ENABLE_MOCK_FALLBACK) throw new Error('Ошибка TMDB при загрузке турецких сериалов');
      }
    }

    let list = [...MOCK_TURKISH_SERIES];
    if (genreSlug !== 'all' && SLUG_TO_RU_GENRE[genreSlug]) {
      const targetGenre = SLUG_TO_RU_GENRE[genreSlug];
      list = list.filter((item) => item.genres.includes(targetGenre));
    }
    list.sort((a, b) => (tab === 'new' ? b.year - a.year : b.rating - a.rating));
    providerRegistry.rememberItems(list);
    return { mockMode: true, items: page === 1 ? list : [], page, totalPages: 1, hasMore: false };
  }

  async getMovies(options: {
    sort?: 'new' | 'popular' | 'rating';
    genre?: string;
    yearRange?: string;
    country?: string;
    page?: number;
  }) {
    const sort = options.sort || 'popular';
    const genreSlug = options.genre || 'all';
    const yearRange = options.yearRange || 'all';
    const countrySlug = options.country || 'all';
    const page = options.page || 1;

    if (!isMockMode()) {
      try {
        const cacheKey = `catalog:movies:v3:${sort}:${genreSlug}:${yearRange}:${countrySlug}:${page}`;
        const result = await fileCache.getOrSet(cacheKey, 1800, async () => {
          const genreId = MOVIE_GENRE_SLUGS[genreSlug];
          const originCountry = MOVIE_COUNTRY_PARAMS[countrySlug];
          const isLocalCountry = countrySlug === 'ru' || countrySlug === 'tr';
          const minVotes =
            sort === 'rating'
              ? isLocalCountry
                ? '45'
                : '350'
              : isLocalCountry
                ? '10'
                : '50';

          const sortBy =
            sort === 'new'
              ? 'primary_release_date.desc'
              : sort === 'rating'
                ? 'vote_average.desc'
                : 'popularity.desc';
          const res = await tmdbFetch<TmdbListResponse>('/discover/movie', {
            without_genres: '27',
            sort_by: sortBy,
            'vote_count.gte': minVotes,
            ...(sort === 'new' ? { 'primary_release_date.lte': new Date().toISOString().slice(0, 10) } : {}),
            ...(genreId ? { with_genres: String(genreId) } : {}),
            ...(originCountry ? { with_origin_country: originCountry } : {}),
            ...yearRangeParams(yearRange),
            page: String(page),
          });
          const totalPages = Math.min(res.total_pages || 1, 500);
          return {
            items: (res.results || []).map((r) => mapTmdbItem(r, 'movie', 'movie')),
            page,
            totalPages,
            hasMore: page < totalPages,
          };
        });
        providerRegistry.rememberItems(result.items);
        return { mockMode: false, ...result };
      } catch {
        if (!ENABLE_MOCK_FALLBACK) throw new Error('Ошибка TMDB при загрузке фильмов');
      }
    }

    let list = [...MOCK_MOVIES];
    if (genreSlug !== 'all' && SLUG_TO_RU_GENRE[genreSlug]) {
      const targetGenre = SLUG_TO_RU_GENRE[genreSlug];
      list = list.filter((item) => item.genres.includes(targetGenre));
    }
    if (countrySlug !== 'all' && MOVIE_COUNTRY_PARAMS[countrySlug]) {
      const allowedCountries = MOVIE_COUNTRY_PARAMS[countrySlug].split('|');
      list = list.filter((item) =>
        item.originCountry?.some((c) => allowedCountries.includes(c))
      );
    }
    list = list.filter((item) => matchesYearRange(item.year, yearRange));

    if (sort === 'new') {
      list.sort((a, b) => b.year - a.year);
    } else if (sort === 'rating') {
      list.sort((a, b) => (b.kpRating || b.rating) - (a.kpRating || a.rating));
    }
    providerRegistry.rememberItems(list);
    return { mockMode: true, items: page === 1 ? list : [], page, totalPages: 1, hasMore: false };
  }

  async getRandomMovie(options: {
    genre?: string;
    country?: string;
    yearRange?: string;
    excludeIds?: string[];
  }) {
    const genre = options.genre || 'all';
    const country = options.country || 'all';
    const yearRange = options.yearRange || 'all';
    const excludeSet = new Set(options.excludeIds || []);
    const firstPage = await this.getMovies({ sort: 'popular', genre, country, yearRange, page: 1 });
    const maxPage = Math.min(5, Math.max(1, firstPage.totalPages || 1));
    const randomPage = Math.floor(Math.random() * maxPage) + 1;
    const poolRes =
      randomPage === 1
        ? firstPage
        : await this.getMovies({ sort: 'popular', genre, country, yearRange, page: randomPage });

    const freshItems = poolRes.items.filter((i) => !excludeSet.has(i.id));
    const basePool = freshItems.length > 0 ? freshItems : poolRes.items;
    const goodPool = basePool.filter((i) => i.rating >= 6.5);
    const pool = goodPool.length > 0 ? goodPool : basePool;
    const picked = pool[Math.floor(Math.random() * pool.length)] || firstPage.items[0] || null;
    return { item: picked };
  }

  async getMoodCollection(mood: string): Promise<{
    mood: string;
    title: string;
    subtitle: string;
    items: MediaItem[];
  }> {
    const moods: Record<
      string,
      {
        title: string;
        subtitle: string;
        tmdbType: 'movie' | 'tv';
        params: Record<string, string>;
        mockFilter: (item: MediaItem) => boolean;
      }
    > = {
      laugh: {
        title: 'Посмеяться от души',
        subtitle: 'Лёгкие и добрые комедии для хорошего настроения',
        tmdbType: 'movie',
        params: {
          with_genres: '35',
          without_genres: '27',
          sort_by: 'popularity.desc',
          'vote_average.gte': '6.5',
          'vote_count.gte': '180',
        },
        mockFilter: (i) => i.genres.includes('Комедия'),
      },
      romance: {
        title: 'Красивая любовь',
        subtitle: 'Романтические истории и турецкие мелодрамы',
        tmdbType: 'movie',
        params: {
          with_genres: '10749',
          without_genres: '27',
          sort_by: 'popularity.desc',
          'vote_average.gte': '6.5',
          'vote_count.gte': '120',
        },
        mockFilter: (i) => i.genres.includes('Мелодрама'),
      },
      detective: {
        title: 'Загадочный детектив',
        subtitle: 'Тайны, расследования и неожиданные развязки',
        tmdbType: 'movie',
        params: {
          with_genres: '9648',
          without_genres: '27',
          sort_by: 'vote_average.desc',
          'vote_count.gte': '250',
        },
        mockFilter: (i) => i.genres.includes('Детектив') || i.genres.includes('Триллер'),
      },
      russian: {
        title: 'Душевное русское и советское кино',
        subtitle: 'Тёплая классика и любимые отечественные фильмы',
        tmdbType: 'movie',
        params: {
          with_origin_country: 'RU|SU',
          without_genres: '27',
          sort_by: 'vote_average.desc',
          'vote_count.gte': '45',
        },
        mockFilter: (i) => i.type === 'movie',
      },
      turkish: {
        title: 'Уютные турецкие вечера',
        subtitle: 'Лучшие турецкие сериалы с высоким рейтингом',
        tmdbType: 'tv',
        params: {
          with_origin_country: 'TR',
          sort_by: 'vote_average.desc',
          'vote_count.gte': '40',
        },
        mockFilter: (i) => i.category === 'turkish',
      },
      thrill: {
        title: 'Пощекотать нервы',
        subtitle: 'Атмосферные триллеры и лучшие фильмы ужасов',
        tmdbType: 'movie',
        params: {
          with_genres: '27',
          sort_by: 'vote_average.desc',
          'vote_count.gte': '350',
        },
        mockFilter: (i) => i.category === 'horror',
      },
    };

    const cfg = moods[mood] || moods.laugh;
    const moodKey = moods[mood] ? mood : 'laugh';

    if (!isMockMode()) {
      try {
        const items = await fileCache.getOrSet(`catalog:mood:v1:${moodKey}`, 1800, async () => {
          const endpoint = cfg.tmdbType === 'tv' ? '/discover/tv' : '/discover/movie';
          const res = await tmdbFetch<TmdbListResponse>(endpoint, { ...cfg.params, page: '1' });
          const forcedCategory: MediaCategory | undefined =
            moodKey === 'turkish' ? 'turkish' : moodKey === 'thrill' ? 'horror' : 'movie';
          return (res.results || [])
            .slice(0, 18)
            .map((r) => mapTmdbItem(r, cfg.tmdbType, forcedCategory));
        });
        providerRegistry.rememberItems(items);
        return { mood: moodKey, title: cfg.title, subtitle: cfg.subtitle, items };
      } catch {
        if (!ENABLE_MOCK_FALLBACK) throw new Error('Ошибка загрузки подборки по настроению');
      }
    }

    const items = ALL_MOCK_ITEMS.filter(cfg.mockFilter);
    return {
      mood: moodKey,
      title: cfg.title,
      subtitle: cfg.subtitle,
      items: items.length > 0 ? items : ALL_MOCK_ITEMS.slice(0, 10),
    };
  }

  async getHorrorsPage(options: {
    tab: 'newHorrors' | 'topRated' | 'mysteryThrillers' | 'classics';
    page?: number;
  }) {
    const page = options.page || 1;
    const tab = options.tab;

    if (!isMockMode()) {
      try {
        const cacheKey = `catalog:horror:page:${tab}:${page}`;
        const result = await fileCache.getOrSet(cacheKey, 1800, async () => {
          let params: Record<string, string> = { with_genres: '27', page: String(page) };
          if (tab === 'newHorrors') {
            params = {
              with_genres: '27',
              sort_by: 'primary_release_date.desc',
              'primary_release_date.lte': new Date().toISOString().slice(0, 10),
              'vote_count.gte': '40',
              page: String(page),
            };
          } else if (tab === 'topRated') {
            params = {
              with_genres: '27',
              sort_by: 'vote_average.desc',
              'vote_count.gte': '600',
              page: String(page),
            };
          } else if (tab === 'mysteryThrillers') {
            params = {
              with_genres: '27,53',
              sort_by: 'popularity.desc',
              'vote_count.gte': '150',
              page: String(page),
            };
          } else {
            params = {
              with_genres: '27',
              'primary_release_date.lte': '2005-12-31',
              sort_by: 'vote_average.desc',
              'vote_count.gte': '400',
              page: String(page),
            };
          }

          const res = await tmdbFetch<TmdbListResponse>('/discover/movie', params);
          const totalPages = Math.min(res.total_pages || 1, 500);
          return {
            items: (res.results || []).map((r) => mapTmdbItem(r, 'movie', 'horror')),
            page,
            totalPages,
            hasMore: page < totalPages,
          };
        });
        providerRegistry.rememberItems(result.items);
        return { mockMode: false, ...result };
      } catch {
        if (!ENABLE_MOCK_FALLBACK) throw new Error('Ошибка TMDB при загрузке хорроров');
      }
    }

    const base = await this.getHorrors();
    const list = base.collections[tab] || [];
    return { mockMode: true, items: page === 1 ? list : [], page, totalPages: 1, hasMore: false };
  }

  async getHorrors() {
    if (!isMockMode()) {
      try {
        const data = await fileCache.getOrSet('catalog:horrors:tmdb', 1800, async () => {
          const [newestRes, topRatedRes, mysteryRes, classicsRes] = await Promise.all([
            tmdbFetch<TmdbListResponse>('/discover/movie', {
              with_genres: '27',
              sort_by: 'primary_release_date.desc',
              'primary_release_date.lte': new Date().toISOString().slice(0, 10),
              'vote_count.gte': '40',
              page: '1',
            }),
            tmdbFetch<TmdbListResponse>('/discover/movie', {
              with_genres: '27',
              sort_by: 'vote_average.desc',
              'vote_count.gte': '600',
              page: '1',
            }),
            tmdbFetch<TmdbListResponse>('/discover/movie', {
              with_genres: '27,53',
              sort_by: 'popularity.desc',
              'vote_count.gte': '150',
              page: '1',
            }),
            tmdbFetch<TmdbListResponse>('/discover/movie', {
              with_genres: '27',
              'primary_release_date.lte': '2005-12-31',
              sort_by: 'vote_average.desc',
              'vote_count.gte': '400',
              page: '1',
            }),
          ]);

          return {
            mockMode: false,
            collections: {
              newHorrors: (newestRes.results || []).slice(0, 14).map((r) => mapTmdbItem(r, 'movie', 'horror')),
              topRated: (topRatedRes.results || []).slice(0, 14).map((r) => mapTmdbItem(r, 'movie', 'horror')),
              mysteryThrillers: (mysteryRes.results || []).slice(0, 14).map((r) => mapTmdbItem(r, 'movie', 'horror')),
              classics: (classicsRes.results || []).slice(0, 14).map((r) => mapTmdbItem(r, 'movie', 'horror')),
            },
          };
        });

        providerRegistry.rememberItems([
          ...data.collections.newHorrors,
          ...data.collections.topRated,
          ...data.collections.mysteryThrillers,
          ...data.collections.classics,
        ]);
        return data;
      } catch {
        if (!ENABLE_MOCK_FALLBACK) throw new Error('Ошибка TMDB при загрузке хорроров');
      }
    }

    const newHorrors = [...MOCK_HORRORS].sort((a, b) => b.year - a.year);
    const topRated = [...MOCK_HORRORS].sort((a, b) => b.rating - a.rating);
    const mysteryThrillers = MOCK_HORRORS.filter(
      (item) => item.genres.includes('Мистика') || item.genres.includes('Триллер')
    );
    const classics = MOCK_HORRORS.filter((item) => item.year <= 2010);

    providerRegistry.rememberItems(MOCK_HORRORS);
    return {
      mockMode: true,
      collections: {
        newHorrors,
        topRated,
        mysteryThrillers,
        classics,
      },
    };
  }

  async searchCatalog(query: string, category: 'all' | 'turkish' | 'movie' | 'horror' = 'all') {
    const clean = query.trim();
    if (!clean) {
      const [home, rareTurkish] = await Promise.all([
        this.getHomeCollections(),
        category === 'all' || category === 'turkish'
          ? providerRegistry.getCustomRareItems('')
          : Promise.resolve([] as MediaItem[]),
      ]);

      let suggestions: MediaItem[] = [];
      if (category === 'turkish') {
        suggestions = [...rareTurkish.slice(0, 8), ...home.freshTurkish.slice(0, 12)];
      } else if (category === 'movie') {
        suggestions = [...home.newMovies.slice(0, 10), ...(home.cozyRomComs || []).slice(0, 10)];
      } else if (category === 'horror') {
        suggestions = home.topHorrors.slice(0, 15);
      } else {
        suggestions = [
          ...rareTurkish.slice(0, 5),
          ...home.newMovies.slice(0, 8),
          ...home.freshTurkish.slice(0, 7),
        ];
      }

      const uniqueSuggestions: MediaItem[] = [];
      const seenIds = new Set<string>();
      for (const s of suggestions) {
        if (!seenIds.has(s.id)) {
          seenIds.add(s.id);
          uniqueSuggestions.push(s);
        }
      }

      return {
        mockMode: isMockMode(),
        catalogItems: [] as MediaItem[],
        providerItems: [] as MediaItem[],
        mergedItems: [] as MediaItem[],
        suggestions: uniqueSuggestions,
      };
    }

    let catalogItems: MediaItem[] = [];
    let tmdbFailed = false;

    if (!isMockMode()) {
      try {
        const cacheKey = `catalog:search:v3:${category}:${clean.toLowerCase()}`;
        catalogItems = await fileCache.getOrSet(
          cacheKey,
          900,
          async () => {
            const endpoint =
              category === 'turkish'
                ? '/search/tv'
                : category === 'movie' || category === 'horror'
                  ? '/search/movie'
                  : '/search/multi';
            const res = await tmdbFetch<TmdbListResponse>(endpoint, {
              query: clean,
              include_adult: 'false',
              page: '1',
            });

            return (res.results || [])
              .filter((r) => r.media_type !== 'person')
              .map((r) =>
                mapTmdbItem(
                  r,
                  category === 'turkish'
                    ? 'tv'
                    : category === 'movie' || category === 'horror'
                      ? 'movie'
                      : undefined
                )
              )
              .filter((item) => {
                if (category === 'all') return true;
                if (category === 'turkish') {
                  return (
                    item.type === 'tv' &&
                    (!item.originCountry ||
                      item.originCountry.length === 0 ||
                      item.originCountry.includes('TR'))
                  );
                }
                if (category === 'horror') {
                  return item.genreIds?.includes(27) || item.genres.includes('Ужасы');
                }
                return item.type === 'movie' && !item.genreIds?.includes(27);
              });
          },
          { emptyTtlSeconds: 60 }
        );
      } catch {
        tmdbFailed = true;
        catalogItems = [];
      }
    }

    // Демо-каталог подмешиваем только в демо-режиме или если TMDB реально недоступен
    if (isMockMode() || (tmdbFailed && ENABLE_MOCK_FALLBACK)) {
      const lower = clean.toLowerCase();
      catalogItems = ALL_MOCK_ITEMS.filter((item) => {
        const catOk = category === 'all' || item.category === category;
        const textOk =
          item.title.toLowerCase().includes(lower) ||
          (item.originalTitle || '').toLowerCase().includes(lower) ||
          item.genres.some((g) => g.toLowerCase().includes(lower));
        return catOk && textOk;
      });
    }

    const [providerRaw, localMatches] = await Promise.all([
      providerRegistry.searchProviders(clean, category),
      category === 'all' ? localLibraryService.search(clean) : Promise.resolve([] as MediaItem[]),
    ]);
    const catalogTitleKeys = new Set(catalogItems.map((i) => normalizeTitleKey(i.title)));
    const providerItems = providerRaw.filter(
      (p) => !catalogTitleKeys.has(normalizeTitleKey(p.title))
    );

    // В единой выдаче ставим локальные файлы с ПК, затем карточки TMDB + профильные парсеры
    const customParserItems = providerItems.filter(
      (p) => p.providerName && p.providerName !== 'Rutube' && p.providerName !== 'Dailymotion'
    );
    const otherProviderItems = providerItems.filter(
      (p) => !p.providerName || p.providerName === 'Rutube' || p.providerName === 'Dailymotion'
    );

    const mergedItems: MediaItem[] = [
      ...localMatches,
      ...catalogItems.slice(0, 6),
      ...customParserItems,
      ...catalogItems.slice(6),
      ...otherProviderItems,
    ];

    providerRegistry.rememberItems([...localMatches, ...catalogItems, ...providerItems]);

    return {
      mockMode: isMockMode(),
      catalogItems,
      providerItems,
      mergedItems,
      suggestions: [] as MediaItem[],
    };
  }

  async getItemDetails(id: string): Promise<MediaItem | null> {
    if (id.startsWith('local-')) {
      const localItem = await localLibraryService.getItem(id);
      if (localItem) return localItem;
    }

    const mockItem = [...ALL_MOCK_ITEMS, ...MOCK_RARE_PROVIDER_ITEMS].find((item) => item.id === id);
    if (mockItem) {
      return mockItem;
    }

    if (id.startsWith('tmdb-')) {
      const match = id.match(/^tmdb-(movie|tv)-(\d+)$/);
      if (match && !isMockMode()) {
        const mediaType = match[1] as MediaType;
        const tmdbId = match[2];
        const cacheKey = `catalog:detail:v3:${id}`;
        try {
          const item = await fileCache.getOrSet(cacheKey, 43200, async () => {
            const raw = await tmdbFetch<TmdbRawResult>(`/${mediaType}/${tmdbId}`, {
              append_to_response: 'external_ids,videos,credits,recommendations',
            });
            let trailer = pickBestTrailer(raw.videos?.results);
            if (!trailer) {
              try {
                const enVideos = await tmdbFetch<{
                  results?: Array<{
                    key?: string;
                    site?: string;
                    type?: string;
                    name?: string;
                    official?: boolean;
                  }>;
                }>(`/${mediaType}/${tmdbId}/videos`, { language: 'en-US' });
                trailer = pickBestTrailer(enVideos.results);
              } catch {
                // Игнорируем ошибку дозапроса трейлера
              }
            }
            const mapped = mapTmdbItem(raw, mediaType);
            if (trailer) {
              mapped.trailerUrl = trailer.url;
              mapped.trailerTitle = trailer.title;
            }

            if (Array.isArray(raw.credits?.cast) && raw.credits.cast.length > 0) {
              mapped.cast = raw.credits.cast
                .filter((c) => c && c.id && c.name)
                .slice(0, 10)
                .map(
                  (c): CastMember => ({
                    id: c.id,
                    name: c.name!,
                    character: c.character?.trim() || undefined,
                    profileUrl: c.profile_path
                      ? `${TMDB_IMG_PROXY}/w185${c.profile_path}`
                      : undefined,
                  })
                );
            }

            if (
              Array.isArray(raw.recommendations?.results) &&
              raw.recommendations.results.length > 0
            ) {
              mapped.similar = raw.recommendations.results
                .filter((r) => r && r.id && r.media_type !== 'person')
                .slice(0, 12)
                .map((r) => mapTmdbItem(r, r.media_type === 'tv' ? 'tv' : r.media_type === 'movie' ? 'movie' : mediaType));
            }

            if (mediaType === 'tv' && Array.isArray(raw.seasons) && raw.seasons.length > 0) {
              const regularSeasons = raw.seasons.filter(
                (s) => typeof s.season_number === 'number' && s.season_number >= 1 && (s.episode_count || 0) > 0
              );
              const seasonSource = regularSeasons.length > 0 ? regularSeasons : raw.seasons;
              mapped.seasons = seasonSource
                .filter((s) => typeof s.season_number === 'number' && (s.episode_count || 0) > 0)
                .map(
                  (s): SeasonSummary => ({
                    seasonNumber: s.season_number!,
                    name: s.name?.trim() || `Сезон ${s.season_number}`,
                    episodeCount: s.episode_count || 1,
                    airDate: s.air_date || undefined,
                    posterUrl: s.poster_path ? `${TMDB_IMG_PROXY}/w342${s.poster_path}` : undefined,
                  })
                );
            }

            mapped.lastEpisode = mapEpisodeBrief(raw.last_episode_to_air);
            mapped.nextEpisode = mapEpisodeBrief(raw.next_episode_to_air);

            return enrichWithKinopoisk(mapped);
          });
          providerRegistry.rememberItems([item, ...(item.similar || [])]);
          return item;
        } catch {
          // Если TMDB недоступен — пробуем достать из памяти/кэша
        }
      }
    }

    return providerRegistry.getRememberedItem(id);
  }

  async getTvSeasonEpisodes(tmdbId: number, seasonNumber: number): Promise<EpisodeBrief[]> {
    if (isMockMode() || !Number.isFinite(tmdbId) || tmdbId <= 0 || seasonNumber < 1) {
      return [];
    }
    const cacheKey = `catalog:tv:season:v1:${tmdbId}:${seasonNumber}`;
    try {
      return await fileCache.getOrSet(
        cacheKey,
        21600,
        async () => {
          const data = await tmdbFetch<{ episodes?: TmdbEpisodeRaw[] }>(
            `/tv/${tmdbId}/season/${seasonNumber}`
          );
          return (data.episodes || [])
            .map((ep) => mapEpisodeBrief(ep))
            .filter((ep): ep is EpisodeBrief => Boolean(ep));
        },
        { emptyTtlSeconds: 300 }
      );
    } catch {
      return [];
    }
  }

  async getPersonFilmography(personId: number): Promise<{
    id: number;
    name: string;
    biography?: string;
    profileUrl?: string;
    items: MediaItem[];
  } | null> {
    if (isMockMode() || !Number.isFinite(personId) || personId <= 0) {
      return null;
    }
    const cacheKey = `catalog:person:v1:${personId}`;
    try {
      const result = await fileCache.getOrSet(
        cacheKey,
        43200,
        async () => {
          const raw = await tmdbFetch<{
            id: number;
            name?: string;
            biography?: string;
            profile_path?: string | null;
            combined_credits?: {
              cast?: Array<TmdbRawResult & { popularity?: number; vote_count?: number }>;
            };
          }>(`/person/${personId}`, { append_to_response: 'combined_credits' });

          const castEntries = raw.combined_credits?.cast || [];
          const seen = new Set<string>();
          const sorted = [...castEntries]
            .filter((c) => c && c.id && (c.media_type === 'movie' || c.media_type === 'tv'))
            .sort((a, b) => (b.popularity || 0) - (a.popularity || 0));

          const items: MediaItem[] = [];
          for (const entry of sorted) {
            const mapped = mapTmdbItem(entry, entry.media_type as MediaType);
            if (seen.has(mapped.id)) continue;
            seen.add(mapped.id);
            items.push(mapped);
            if (items.length >= 24) break;
          }

          return {
            id: raw.id,
            name: raw.name || 'Актёр',
            biography: raw.biography?.trim() || undefined,
            profileUrl: raw.profile_path ? `${TMDB_IMG_PROXY}/w342${raw.profile_path}` : undefined,
            items,
          };
        },
        { emptyTtlSeconds: 600 }
      );
      if (result) {
        providerRegistry.rememberItems(result.items);
      }
      return result;
    } catch {
      return null;
    }
  }

  async checkNewEpisodes(
    tracked: Array<{ item: MediaItem; watchedSeason?: number; watchedEpisode?: number }>
  ): Promise<
    Array<{
      mediaId: string;
      item: MediaItem;
      latestSeason: number;
      latestEpisode: number;
      episodeName?: string;
      airDate?: string;
      watchedSeason?: number;
      watchedEpisode?: number;
    }>
  > {
    if (isMockMode() || tracked.length === 0) {
      return [];
    }

    const candidates = tracked
      .filter((t) => t.item.type === 'tv' && t.item.id.startsWith('tmdb-tv-'))
      .slice(0, 8);

    const results = await Promise.allSettled(
      candidates.map(async (entry) => {
        const details = await this.getItemDetails(entry.item.id);
        const latest = details?.lastEpisode;
        if (!details || !latest) return null;

        const wS = entry.watchedSeason ?? 0;
        const wE = entry.watchedEpisode ?? 0;
        const isAheadOfWatched =
          wS > 0 &&
          (latest.seasonNumber > wS ||
            (latest.seasonNumber === wS && latest.episodeNumber > wE));

        const airMs = latest.airDate ? Date.parse(latest.airDate) : NaN;
        const isRecent =
          Number.isFinite(airMs) &&
          Date.now() - airMs >= 0 &&
          Date.now() - airMs <= 21 * 24 * 60 * 60 * 1000;

        if (!isAheadOfWatched && !isRecent) {
          return null;
        }

        return {
          mediaId: details.id,
          item: details,
          latestSeason: latest.seasonNumber,
          latestEpisode: latest.episodeNumber,
          episodeName: latest.name,
          airDate: latest.airDate,
          watchedSeason: wS > 0 ? wS : undefined,
          watchedEpisode: wE > 0 ? wE : undefined,
        };
      })
    );

    const updates: Array<{
      mediaId: string;
      item: MediaItem;
      latestSeason: number;
      latestEpisode: number;
      episodeName?: string;
      airDate?: string;
      watchedSeason?: number;
      watchedEpisode?: number;
    }> = [];
    for (const r of results) {
      if (r.status === 'fulfilled' && r.value) {
        updates.push(r.value);
      }
    }
    return updates;
  }
}

export const metadataService = new MetadataService();
