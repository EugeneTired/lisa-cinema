import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { LOCAL_MEDIA_DIR, TMDB_API_KEY, isMockMode } from '../config';
import { LocalEpisodeInfo, MediaItem, StreamSource, SubtitleTrack } from '../types';
import { fileCache } from './cache';

const VIDEO_EXTENSIONS = new Set(['.mp4', '.webm', '.m4v', '.mkv', '.mov']);
const SUBTITLE_EXTENSIONS = new Set(['.vtt', '.srt']);
const SCAN_TTL_MS = 10_000;
const TMDB_BASE = 'https://api.themoviedb.org/3';
const TMDB_IMG_PROXY = '/api/images/tmdb';
const TMDB_LOOKUP_CONCURRENCY = 4;

export interface LocalSubtitleFile {
  subId: string;
  filePath: string;
  label: string;
  lang: string;
  ext: string;
}

export interface LocalVideoFile {
  fileId: string;
  filePath: string;
  fileName: string;
  sizeBytes: number;
  season: number;
  episode: number;
  ext: string;
  subtitles: LocalSubtitleFile[];
}

interface LocalLibraryEntry {
  item: MediaItem;
  files: LocalVideoFile[];
}

interface TmdbMiniMatch {
  title?: string;
  originalTitle?: string;
  year?: number;
  rating?: number;
  overview?: string;
  posterUrl?: string;
  backdropUrl?: string;
  genres?: string[];
  tmdbId?: number;
}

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
  9648: 'Детектив',
  10749: 'Мелодрама',
  878: 'Фантастика',
  53: 'Триллер',
  10759: 'Боевик',
  10765: 'Фантастика',
  10768: 'Исторический',
};

function makeHashId(prefix: string, seed: string): string {
  const hash = crypto.createHash('sha1').update(seed.toLowerCase()).digest('hex').slice(0, 12);
  return `${prefix}-${hash}`;
}

function cleanMediaTitle(rawName: string): { title: string; year?: number } {
  const noExt = rawName.replace(/\.[^.]+$/, '');
  const yearMatch = noExt.match(/(?:^|[\s._(-])(19\d{2}|20\d{2})(?:$|[\s._)-])/);
  const year = yearMatch ? Number(yearMatch[1]) : undefined;

  let cleaned = noExt
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/\((?:19\d{2}|20\d{2}|[^)]{0,24})\)/g, ' ')
    .replace(/\b(?:19\d{2}|20\d{2})\b/g, ' ')
    .replace(
      /\b(?:1080p|720p|480p|2160p|4k|uhd|web[-.\s]?dl|webrip|bdrip|hdr|hdrip|dvdrip|hdtv|x264|x265|hevc|h\.?264|h\.?265|aac|ac3|rus|eng|dub|sub|multi|s\d{1,2}e\d{1,3})\b/gi,
      ' '
    )
    .replace(/[._]+/g, ' ')
    .replace(/\s+-\s*$/, '')
    .replace(/\s+/g, ' ')
    .trim();

  if (!cleaned) {
    cleaned = noExt.replace(/[._]+/g, ' ').trim();
  }

  return { title: cleaned, year };
}

function parseSeasonEpisode(relativePath: string): { season?: number; episode?: number } {
  const norm = relativePath.replace(/\\/g, '/').toLowerCase().replace(/ё/g, 'е');
  let season: number | undefined;
  let episode: number | undefined;

  // S12E05 / s1.e5 / 12x05
  const seMatch =
    norm.match(/(?:^|[^a-zа-я0-9])s0?(\d{1,2})[\s._-]*e0?(\d{1,3})(?=$|[^a-zа-я0-9])/i) ||
    norm.match(/(?:^|[^a-zа-я0-9])(\d{1,2})x0?(\d{1,3})(?=$|[^a-zа-я0-9])/i);
  if (seMatch) {
    season = Number(seMatch[1]);
    episode = Number(seMatch[2]);
  }

  if (season === undefined) {
    const sMatch =
      norm.match(/(?:^|[^a-zа-я0-9])(\d{1,2})\s*(?:сезон[аеу]?|season)(?=$|[^a-zа-я0-9])/i) ||
      norm.match(/(?:^|[^a-zа-я0-9])(?:сезон[аеу]?|season)[\s._№#-]*(\d{1,2})(?=$|[^a-zа-я0-9])/i) ||
      norm.match(/(?:^|\/)s0?(\d{1,2})(?:\/|$)/i);
    if (sMatch) {
      season = Number(sMatch[1]);
    }
  }

  if (episode === undefined) {
    const eMatch =
      norm.match(/(?:^|[^a-zа-я0-9])(\d{1,3})\s*(?:сери[яийю]?|выпуск[аеиов]?|ep|episode)(?=$|[^a-zа-я0-9])/i) ||
      norm.match(/(?:^|[^a-zа-я0-9])(?:сери[яийю]?|выпуск[аеиов]?|ep|episode)[\s._№#-]*(\d{1,3})(?=$|[^a-zа-я0-9])/i);
    if (eMatch) {
      episode = Number(eMatch[1]);
    }
  }

  return {
    season: season && season >= 1 && season <= 60 ? season : undefined,
    episode: episode && episode >= 1 && episode <= 999 ? episode : undefined,
  };
}

function inferSubtitleMeta(suffix: string): { lang: string; label: string } {
  const clean = suffix.replace(/^[\s._-]+/, '').toLowerCase();
  if (!clean || clean === 'ru' || clean === 'rus' || clean.includes('рус')) {
    return { lang: 'ru', label: 'Русские' };
  }
  if (clean === 'en' || clean === 'eng') {
    return { lang: 'en', label: 'Английские' };
  }
  if (clean === 'tr' || clean === 'tur') {
    return { lang: 'tr', label: 'Турецкие' };
  }
  return { lang: clean.slice(0, 2) || 'ru', label: `Субтитры (${clean})` };
}

function toSubtitleTracks(subs: LocalSubtitleFile[]): SubtitleTrack[] {
  return subs.map((s) => ({
    id: s.subId,
    label: s.label,
    lang: s.lang,
    url: `/api/local/subtitle/${encodeURIComponent(s.subId)}`,
  }));
}

async function findSiblingSubtitles(videoFullPath: string): Promise<LocalSubtitleFile[]> {
  const dir = path.dirname(videoFullPath);
  const videoBase = path.basename(videoFullPath, path.extname(videoFullPath));
  const videoBaseLower = videoBase.toLowerCase();

  let entries: fs.Dirent[];
  try {
    entries = await fs.promises.readdir(dir, { withFileTypes: true });
  } catch {
    return [];
  }

  const found: LocalSubtitleFile[] = [];
  for (const entry of entries) {
    if (!entry.isFile() || entry.name.startsWith('.')) continue;
    const ext = path.extname(entry.name).toLowerCase();
    if (!SUBTITLE_EXTENSIONS.has(ext)) continue;

    const subBase = entry.name.slice(0, -ext.length);
    const subBaseLower = subBase.toLowerCase();
    if (
      subBaseLower === videoBaseLower ||
      subBaseLower.startsWith(`${videoBaseLower}.`) ||
      subBaseLower.startsWith(`${videoBaseLower}_`) ||
      subBaseLower.startsWith(`${videoBaseLower}-`) ||
      subBaseLower.startsWith(`${videoBaseLower} `)
    ) {
      const suffix = subBase.slice(videoBase.length);
      const meta = inferSubtitleMeta(suffix);
      const fullPath = path.join(dir, entry.name);
      found.push({
        subId: makeHashId('sub', fullPath),
        filePath: fullPath,
        label: meta.label,
        lang: meta.lang,
        ext,
      });
    }
  }

  // Приоритет русским субтитрам
  found.sort((a, b) => (a.lang === 'ru' ? -1 : b.lang === 'ru' ? 1 : a.label.localeCompare(b.label)));
  return found;
}

async function collectVideosRecursive(
  dir: string,
  rootDir: string,
  depth = 0
): Promise<Array<{ fullPath: string; relPath: string; sizeBytes: number }>> {
  if (depth > 3) return [];
  let entries: fs.Dirent[];
  try {
    entries = await fs.promises.readdir(dir, { withFileTypes: true });
  } catch {
    return [];
  }

  const found: Array<{ fullPath: string; relPath: string; sizeBytes: number }> = [];
  for (const entry of entries) {
    if (entry.name.startsWith('.')) continue;
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      found.push(...(await collectVideosRecursive(fullPath, rootDir, depth + 1)));
    } else if (entry.isFile()) {
      const ext = path.extname(entry.name).toLowerCase();
      if (!VIDEO_EXTENSIONS.has(ext)) continue;
      try {
        const stat = await fs.promises.stat(fullPath);
        if (stat.size < 1024) continue;
        found.push({
          fullPath,
          relPath: path.relative(rootDir, fullPath),
          sizeBytes: stat.size,
        });
      } catch {
        // Игнорируем недоступный файл
      }
    }
  }
  return found;
}

async function mapWithConcurrency<T, R>(
  items: T[],
  limit: number,
  worker: (item: T) => Promise<R>
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let cursor = 0;

  const runWorker = async () => {
    while (cursor < items.length) {
      const idx = cursor++;
      results[idx] = await worker(items[idx]);
    }
  };

  const workers = Array.from({ length: Math.min(limit, items.length) }, () => runWorker());
  await Promise.all(workers);
  return results;
}

async function lookupTmdbMetadata(
  title: string,
  type: 'movie' | 'tv',
  year?: number
): Promise<TmdbMiniMatch | null> {
  if (isMockMode() || !title || title.length < 2) {
    return null;
  }

  const cacheKey = `local:tmdb:v1:${type}:${title.toLowerCase()}:${year || ''}`;
  try {
    return await fileCache.getOrSet<TmdbMiniMatch | null>(
      cacheKey,
      7 * 24 * 3600,
      async () => {
        const url = new URL(`${TMDB_BASE}/search/${type}`);
        url.searchParams.set('language', 'ru-RU');
        url.searchParams.set('query', title);
        url.searchParams.set('include_adult', 'false');
        if (year) {
          url.searchParams.set(type === 'movie' ? 'year' : 'first_air_date_year', String(year));
        }

        const headers: Record<string, string> = { Accept: 'application/json' };
        if (TMDB_API_KEY.length > 50 || TMDB_API_KEY.includes('.')) {
          headers.Authorization = `Bearer ${TMDB_API_KEY}`;
        } else {
          url.searchParams.set('api_key', TMDB_API_KEY);
        }

        const res = await fetch(url.toString(), {
          headers,
          signal: AbortSignal.timeout(4000),
        });
        if (!res.ok) return null;

        const data = (await res.json()) as {
          results?: Array<{
            id: number;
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
          }>;
        };

        const best = data.results?.[0];
        if (!best) return null;

        const dateStr = best.release_date || best.first_air_date || '';
        const matchedYear = dateStr ? Number(dateStr.slice(0, 4)) || undefined : undefined;
        const genres = (best.genre_ids || []).map((gid) => GENRE_ID_TO_RU[gid]).filter(Boolean);

        return {
          tmdbId: best.id,
          title: best.title || best.name,
          originalTitle: best.original_title || best.original_name,
          year: matchedYear,
          rating: best.vote_average ? Number(best.vote_average.toFixed(1)) : undefined,
          overview: best.overview?.trim() || undefined,
          posterUrl: best.poster_path ? `${TMDB_IMG_PROXY}/w500${best.poster_path}` : undefined,
          backdropUrl: best.backdrop_path ? `${TMDB_IMG_PROXY}/w1280${best.backdrop_path}` : undefined,
          genres: genres.length > 0 ? genres : undefined,
        };
      },
      { emptyTtlSeconds: 3600 }
    );
  } catch {
    return null;
  }
}

export function videoMimeType(ext: string): string {
  switch (ext.toLowerCase()) {
    case '.webm':
      return 'video/webm';
    case '.mkv':
      return 'video/x-matroska';
    case '.mov':
      return 'video/quicktime';
    default:
      return 'video/mp4';
  }
}

class LocalLibraryService {
  private entries = new Map<string, LocalLibraryEntry>();
  private filesById = new Map<string, LocalVideoFile>();
  private subtitlesById = new Map<string, LocalSubtitleFile>();
  private lastScannedAt = 0;
  private inflightScan: Promise<MediaItem[]> | null = null;

  get libraryDir(): string {
    return LOCAL_MEDIA_DIR;
  }

  private async ensureDir(): Promise<void> {
    try {
      await fs.promises.mkdir(LOCAL_MEDIA_DIR, { recursive: true });
    } catch {
      // Игнорируем, если путь на отключённом диске
    }
  }

  async scan(force = false): Promise<MediaItem[]> {
    const now = Date.now();
    if (!force && this.lastScannedAt > 0 && now - this.lastScannedAt < SCAN_TTL_MS) {
      return Array.from(this.entries.values()).map((e) => e.item);
    }

    if (this.inflightScan) {
      return this.inflightScan;
    }

    this.inflightScan = this.doScan().finally(() => {
      this.inflightScan = null;
    });
    return this.inflightScan;
  }

  private async doScan(): Promise<MediaItem[]> {
    await this.ensureDir();

    let topEntries: fs.Dirent[];
    try {
      topEntries = await fs.promises.readdir(LOCAL_MEDIA_DIR, { withFileTypes: true });
    } catch {
      this.entries.clear();
      this.filesById.clear();
      this.subtitlesById.clear();
      this.lastScannedAt = Date.now();
      return [];
    }

    const nextEntries = new Map<string, LocalLibraryEntry>();
    const nextFilesById = new Map<string, LocalVideoFile>();
    const nextSubtitlesById = new Map<string, LocalSubtitleFile>();

    const rawTasks: Array<{
      id: string;
      type: 'movie' | 'tv';
      rawTitle: string;
      year?: number;
      files: LocalVideoFile[];
    }> = [];

    for (const dirent of topEntries) {
      if (dirent.name.startsWith('.')) continue;
      const fullPath = path.join(LOCAL_MEDIA_DIR, dirent.name);

      if (dirent.isFile()) {
        const ext = path.extname(dirent.name).toLowerCase();
        if (!VIDEO_EXTENSIONS.has(ext)) continue;
        let sizeBytes = 0;
        try {
          sizeBytes = (await fs.promises.stat(fullPath)).size;
        } catch {
          continue;
        }
        if (sizeBytes < 1024) continue;

        const { title, year } = cleanMediaTitle(dirent.name);
        const id = makeHashId('local-movie', dirent.name);
        const fileId = makeHashId('file', fullPath);
        const subtitles = await findSiblingSubtitles(fullPath);
        const videoFile: LocalVideoFile = {
          fileId,
          filePath: fullPath,
          fileName: dirent.name,
          sizeBytes,
          season: 1,
          episode: 1,
          ext,
          subtitles,
        };
        rawTasks.push({ id, type: 'movie', rawTitle: title, year, files: [videoFile] });
      } else if (dirent.isDirectory()) {
        const videos = await collectVideosRecursive(fullPath, fullPath);
        if (videos.length === 0) continue;

        videos.sort((a, b) => a.relPath.localeCompare(b.relPath, 'ru', { numeric: true }));

        const parsedList = videos.map((v) => ({
          ...v,
          parsed: parseSeasonEpisode(v.relPath),
        }));

        const hasEpisodeMarkers = parsedList.some(
          (v) => v.parsed.season !== undefined || v.parsed.episode !== undefined
        );
        const isSeries = videos.length > 1 || hasEpisodeMarkers;
        const { title, year } = cleanMediaTitle(dirent.name);
        const id = makeHashId(isSeries ? 'local-tv' : 'local-movie', dirent.name);

        const seasonFallbackCounters = new Map<number, number>();
        const localFiles: LocalVideoFile[] = [];
        for (const v of parsedList) {
          const s = v.parsed.season ?? 1;
          const nextAutoEp = (seasonFallbackCounters.get(s) || 0) + 1;
          const e = v.parsed.episode ?? nextAutoEp;
          seasonFallbackCounters.set(s, Math.max(nextAutoEp, e));
          const subtitles = await findSiblingSubtitles(v.fullPath);

          localFiles.push({
            fileId: makeHashId('file', v.fullPath),
            filePath: v.fullPath,
            fileName: path.basename(v.fullPath),
            sizeBytes: v.sizeBytes,
            season: s,
            episode: e,
            ext: path.extname(v.fullPath).toLowerCase(),
            subtitles,
          });
        }

        localFiles.sort((a, b) => a.season - b.season || a.episode - b.episode);
        rawTasks.push({
          id,
          type: isSeries ? 'tv' : 'movie',
          rawTitle: title,
          year,
          files: localFiles,
        });
      }
    }

    // Ограничиваем параллельность запросов к TMDB, чтобы не словить 429 на больших папках
    const enriched = await mapWithConcurrency(rawTasks, TMDB_LOOKUP_CONCURRENCY, async (task) => {
      const tmdb = await lookupTmdbMetadata(task.rawTitle, task.type, task.year);
      const maxSeason = task.files.reduce((m, f) => Math.max(m, f.season), 1);

      const localEpisodes: LocalEpisodeInfo[] | undefined =
        task.type === 'tv'
          ? task.files.map((f) => ({
              season: f.season,
              episode: f.episode,
              fileId: f.fileId,
              fileName: f.fileName,
              sizeBytes: f.sizeBytes,
              subtitles: f.subtitles.length > 0 ? toSubtitleTracks(f.subtitles) : undefined,
            }))
          : undefined;

      const item: MediaItem = {
        id: task.id,
        source: 'local',
        tmdbId: tmdb?.tmdbId,
        type: task.type,
        category: 'local',
        title: tmdb?.title || task.rawTitle,
        originalTitle: tmdb?.originalTitle,
        year: tmdb?.year || task.year || new Date().getFullYear(),
        rating: tmdb?.rating || 0,
        overview:
          tmdb?.overview ||
          (task.type === 'tv'
            ? `Локальный сериал на компьютере (${task.files.length} видео). Работает без интернета и рекламы с точным сохранением минуты.`
            : 'Локальный фильм на компьютере. Воспроизводится мгновенно без рекламы и буферизации.'),
        posterUrl: tmdb?.posterUrl || `/api/mock-poster/${encodeURIComponent(task.id)}.svg`,
        backdropUrl: tmdb?.backdropUrl || `/api/mock-backdrop/${encodeURIComponent(task.id)}.svg`,
        genres: tmdb?.genres || [task.type === 'tv' ? 'Сериал с ПК' : 'Фильм с ПК'],
        seasonsCount: task.type === 'tv' ? maxSeason : undefined,
        episodesCount: task.type === 'tv' ? task.files.length : undefined,
        providerName: 'На компьютере',
        localEpisodes,
      };

      return { item, files: task.files };
    });

    enriched.sort((a, b) => a.item.title.localeCompare(b.item.title, 'ru'));

    for (const entry of enriched) {
      nextEntries.set(entry.item.id, entry);
      for (const file of entry.files) {
        nextFilesById.set(file.fileId, file);
        for (const sub of file.subtitles) {
          nextSubtitlesById.set(sub.subId, sub);
        }
      }
    }

    this.entries = nextEntries;
    this.filesById = nextFilesById;
    this.subtitlesById = nextSubtitlesById;
    this.lastScannedAt = Date.now();
    return enriched.map((e) => e.item);
  }

  async search(query: string): Promise<MediaItem[]> {
    const items = await this.scan(false);
    const clean = query.trim().toLowerCase();
    if (!clean) return items;
    return items.filter(
      (item) =>
        item.title.toLowerCase().includes(clean) ||
        (item.originalTitle || '').toLowerCase().includes(clean)
    );
  }

  async getItem(id: string): Promise<MediaItem | null> {
    if (!this.entries.has(id)) {
      await this.scan(false);
    }
    return this.entries.get(id)?.item || null;
  }

  getItemSync(id: string): MediaItem | null {
    return this.entries.get(id)?.item || null;
  }

  async getStreams(item: MediaItem, season?: number, episode?: number): Promise<StreamSource[]> {
    if (!this.entries.has(item.id)) {
      await this.scan(false);
    }
    const entry = this.entries.get(item.id);
    if (!entry || entry.files.length === 0) {
      return [];
    }

    if (item.type === 'movie') {
      return entry.files.map((file, idx) => ({
        id: `local-stream-${file.fileId}`,
        provider: 'На компьютере',
        label: entry.files.length > 1 ? `Файл #${idx + 1}: ${file.fileName}` : 'С компьютера (прямой поток)',
        kind: 'mp4',
        url: `/api/local/stream/${encodeURIComponent(file.fileId)}`,
        translation: `${Math.round(file.sizeBytes / (1024 * 1024))} МБ${
          file.subtitles.length > 0 ? ' • есть субтитры' : ''
        }`,
        note: 'Локальный файл — мгновенная перемотка и точный таймкод',
        subtitles: file.subtitles.length > 0 ? toSubtitleTracks(file.subtitles) : undefined,
        codecWarning:
          file.ext === '.mkv'
            ? 'Если в этом MKV нет звука, значит внутри дорожка AC3/DTS, которую браузер не поддерживает — лучше скачать версию MP4 (AAC).'
            : undefined,
      }));
    }

    const targetSeason = season || entry.files[0].season;
    const targetEpisode = episode || entry.files[0].episode;

    const exact = entry.files.find(
      (f) => f.season === targetSeason && f.episode === targetEpisode
    );
    const sameSeason = entry.files.filter((f) => f.season === targetSeason);
    const chosen = exact || sameSeason[0] || entry.files[0];

    const sources: StreamSource[] = [
      {
        id: `local-stream-${chosen.fileId}`,
        provider: 'На компьютере',
        label: exact
          ? `С компьютера • С${chosen.season} Е${chosen.episode}`
          : `С компьютера • ${chosen.fileName.replace(/\.[^.]+$/, '')}`,
        kind: 'mp4',
        url: `/api/local/stream/${encodeURIComponent(chosen.fileId)}`,
        translation: `${Math.round(chosen.sizeBytes / (1024 * 1024))} МБ${
          chosen.subtitles.length > 0 ? ' • есть субтитры' : ''
        }`,
        note: exact
          ? 'Локальный файл — мгновенная перемотка и точный таймкод'
          : `Файл для С${targetSeason} Е${targetEpisode} не найден, открыта ближайшая серия (С${chosen.season} Е${chosen.episode})`,
        subtitles: chosen.subtitles.length > 0 ? toSubtitleTracks(chosen.subtitles) : undefined,
        codecWarning:
          chosen.ext === '.mkv'
            ? 'Если в этом MKV нет звука, значит внутри дорожка AC3/DTS, которую браузер не поддерживает — лучше скачать версию MP4 (AAC).'
            : undefined,
      },
    ];

    return sources;
  }

  async getFileForStream(fileId: string): Promise<LocalVideoFile | null> {
    if (!this.filesById.has(fileId)) {
      await this.scan(false);
    }
    return this.filesById.get(fileId) || null;
  }

  async getSubtitleForStream(subId: string): Promise<LocalSubtitleFile | null> {
    if (!this.subtitlesById.has(subId)) {
      await this.scan(false);
    }
    return this.subtitlesById.get(subId) || null;
  }
}

export const localLibraryService = new LocalLibraryService();
