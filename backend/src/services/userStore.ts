import fs from 'fs';
import path from 'path';
import { DATA_DIR, USER_DATA_FILE } from '../config';
import {
  MediaItem,
  PersonalRecommendation,
  UiScale,
  UserDataState,
  UserSettings,
  WatchProgress,
} from '../types';

const TMDB_DIRECT_IMG_RE = /^https?:\/\/image\.tmdb\.org\/t\/p\/([A-Za-z0-9_-]+)\/(.+)$/i;
const DEFAULT_SETTINGS: UserSettings = {
  uiScale: 'normal',
  sleepTurnOffDisplay: false,
};
const VALID_SCALES: ReadonlySet<UiScale> = new Set(['normal', 'large', 'xlarge']);
const BACKUP_INTERVAL_MS = 5 * 60 * 1000;

function normalizeTmdbImageUrl(url?: string): string | undefined {
  if (!url) return url;
  const match = url.match(TMDB_DIRECT_IMG_RE);
  if (!match) return url;
  return `/api/images/tmdb/${match[1]}/${match[2]}`;
}

function normalizeMediaItem(item: MediaItem): MediaItem {
  const posterUrl = normalizeTmdbImageUrl(item.posterUrl) || item.posterUrl;
  const backdropUrl = normalizeTmdbImageUrl(item.backdropUrl);
  if (posterUrl === item.posterUrl && backdropUrl === item.backdropUrl) {
    return item;
  }
  return {
    ...item,
    posterUrl,
    backdropUrl,
  };
}

function normalizeSettings(raw?: Partial<UserSettings> | null): UserSettings {
  const scale = raw?.uiScale && VALID_SCALES.has(raw.uiScale) ? raw.uiScale : DEFAULT_SETTINGS.uiScale;
  return {
    uiScale: scale,
    sleepTurnOffDisplay: Boolean(raw?.sleepTurnOffDisplay),
  };
}

function normalizeStateObject(parsed: Partial<UserDataState> | null | undefined): UserDataState {
  const favorites = Array.isArray(parsed?.favorites)
    ? parsed.favorites.filter((x): x is MediaItem => Boolean(x && x.id && x.title)).map(normalizeMediaItem)
    : [];
  const watchLater = Array.isArray(parsed?.watchLater)
    ? parsed.watchLater.filter((x): x is MediaItem => Boolean(x && x.id && x.title)).map(normalizeMediaItem)
    : [];
  const history = Array.isArray(parsed?.history)
    ? parsed.history
        .filter((e): e is WatchProgress => Boolean(e && e.mediaId && e.item && e.item.id))
        .map((entry) => ({
          ...entry,
          item: normalizeMediaItem(entry.item),
        }))
    : [];
  const recommendations = Array.isArray(parsed?.recommendations)
    ? parsed.recommendations
        .filter((r): r is PersonalRecommendation => Boolean(r && r.mediaId && r.item && r.item.id))
        .map((r) => ({
          ...r,
          item: normalizeMediaItem(r.item),
          note: typeof r.note === 'string' ? r.note.trim().slice(0, 280) : '',
          addedAt: typeof r.addedAt === 'number' && Number.isFinite(r.addedAt) ? r.addedAt : Date.now(),
        }))
    : [];
  const recentSearches = Array.isArray(parsed?.recentSearches)
    ? Array.from(
        new Set(
          parsed.recentSearches
            .filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
            .map((s) => s.trim().slice(0, 80))
        )
      ).slice(0, 8)
    : [];
  const settings = normalizeSettings(parsed?.settings);

  return { favorites, watchLater, history, recommendations, recentSearches, settings };
}

function createEmptyState(): UserDataState {
  return {
    favorites: [],
    watchLater: [],
    history: [],
    recommendations: [],
    recentSearches: [],
    settings: { ...DEFAULT_SETTINGS },
  };
}

export class UserStore {
  private readonly filePath: string;
  private readonly backupPath: string;
  private cache: UserDataState | null = null;
  private writeSeq = 0;
  private lastBackupAt = 0;

  constructor(filePath = USER_DATA_FILE) {
    this.filePath = filePath;
    this.backupPath = filePath.replace(/\.json$/i, '.backup.json');
    fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
  }

  private tryReadJson(targetPath: string): UserDataState | null {
    if (!fs.existsSync(targetPath)) {
      return null;
    }
    const raw = fs.readFileSync(targetPath, 'utf8');
    const parsed = JSON.parse(raw) as Partial<UserDataState>;
    if (!parsed || typeof parsed !== 'object') {
      throw new Error('Invalid user-data structure');
    }
    return normalizeStateObject(parsed);
  }

  private loadFromDisk(): UserDataState {
    if (!fs.existsSync(this.filePath)) {
      try {
        const fromBackup = this.tryReadJson(this.backupPath);
        if (fromBackup) {
          return fromBackup;
        }
      } catch {
        // Игнорируем битый бэкап
      }
      return createEmptyState();
    }

    try {
      const loaded = this.tryReadJson(this.filePath);
      return loaded || createEmptyState();
    } catch {
      // Сохраняем повреждённый файл отдельно, чтобы данные не пропали бесследно
      try {
        const corruptPath = this.filePath.replace(
          /\.json$/i,
          `.corrupt.${Date.now()}.json`
        );
        fs.copyFileSync(this.filePath, corruptPath);
      } catch {
        // Игнорируем ошибку копирования
      }

      // Пробуем восстановиться из резервной копии
      try {
        const recovered = this.tryReadJson(this.backupPath);
        if (recovered) {
          return recovered;
        }
      } catch {
        // Бэкап тоже недоступен
      }

      return createEmptyState();
    }
  }

  private getMutableState(): UserDataState {
    if (!this.cache) {
      this.cache = this.loadFromDisk();
    }
    return this.cache;
  }

  private snapshot(state: UserDataState): UserDataState {
    return {
      favorites: [...state.favorites],
      watchLater: [...state.watchLater],
      history: [...state.history].sort((a, b) => b.updatedAt - a.updatedAt),
      recommendations: [...state.recommendations].sort((a, b) => b.addedAt - a.addedAt),
      recentSearches: [...state.recentSearches],
      settings: { ...state.settings },
    };
  }

  private write(state: UserDataState): void {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    this.writeSeq = (this.writeSeq + 1) % 100000;
    const tmp = `${this.filePath}.${process.pid}.${Date.now()}.${this.writeSeq}.tmp`;
    const serialized = JSON.stringify(state, null, 2);

    // Периодически обновляем резервную копию предыдущего валидного файла
    const now = Date.now();
    if (
      fs.existsSync(this.filePath) &&
      (this.lastBackupAt === 0 || now - this.lastBackupAt >= BACKUP_INTERVAL_MS)
    ) {
      try {
        fs.copyFileSync(this.filePath, this.backupPath);
        this.lastBackupAt = now;
      } catch {
        // Не мешаем основной записи
      }
    }

    try {
      fs.writeFileSync(tmp, serialized, 'utf8');
      try {
        fs.renameSync(tmp, this.filePath);
      } catch {
        fs.copyFileSync(tmp, this.filePath);
        fs.unlinkSync(tmp);
      }
      if (!fs.existsSync(this.backupPath)) {
        try {
          fs.copyFileSync(this.filePath, this.backupPath);
          this.lastBackupAt = now;
        } catch {
          // Игнорируем
        }
      }
    } catch {
      if (fs.existsSync(tmp)) {
        try {
          fs.unlinkSync(tmp);
        } catch {
          // Игнорируем ошибку удаления временного файла
        }
      }
    }
  }

  getState(): UserDataState {
    return this.snapshot(this.getMutableState());
  }

  findKnownItem(id: string): MediaItem | null {
    const state = this.getMutableState();
    return (
      state.favorites.find((item) => item.id === id) ||
      state.watchLater.find((item) => item.id === id) ||
      state.history.find((entry) => entry.mediaId === id)?.item ||
      state.recommendations.find((entry) => entry.mediaId === id)?.item ||
      null
    );
  }

  toggleFavorite(item: MediaItem): { added: boolean; state: UserDataState } {
    const cleanItem = normalizeMediaItem(item);
    const state = this.getMutableState();
    const index = state.favorites.findIndex((entry) => entry.id === cleanItem.id);
    let added = false;

    if (index >= 0) {
      state.favorites.splice(index, 1);
    } else {
      state.favorites.unshift(cleanItem);
      added = true;
    }

    this.write(state);
    return { added, state: this.snapshot(state) };
  }

  toggleWatchLater(item: MediaItem): { added: boolean; state: UserDataState } {
    const cleanItem = normalizeMediaItem(item);
    const state = this.getMutableState();
    const index = state.watchLater.findIndex((entry) => entry.id === cleanItem.id);
    let added = false;

    if (index >= 0) {
      state.watchLater.splice(index, 1);
    } else {
      state.watchLater.unshift(cleanItem);
      added = true;
    }

    this.write(state);
    return { added, state: this.snapshot(state) };
  }

  upsertProgress(input: {
    item: MediaItem;
    positionSeconds?: number;
    durationSeconds?: number;
    progressPercent?: number;
    season?: number;
    episode?: number;
    completed?: boolean;
    lastSourceId?: string;
  }): UserDataState {
    const cleanItem = normalizeMediaItem(input.item);
    const state = this.getMutableState();

    const existingIdx = state.history.findIndex((entry) => entry.mediaId === cleanItem.id);
    const prev = existingIdx >= 0 ? state.history[existingIdx] : undefined;

    const nextSeason = input.season ?? prev?.season ?? (cleanItem.type === 'tv' ? 1 : undefined);
    const nextEpisode = input.episode ?? prev?.episode ?? (cleanItem.type === 'tv' ? 1 : undefined);
    const sameEpisode =
      cleanItem.type !== 'tv' || (nextSeason === prev?.season && nextEpisode === prev?.episode);

    const hasExplicitPosition = typeof input.positionSeconds === 'number' && Number.isFinite(input.positionSeconds);
    const hasExplicitDuration = typeof input.durationSeconds === 'number' && Number.isFinite(input.durationSeconds);

    const positionSeconds = hasExplicitPosition
      ? Math.max(0, Math.round(input.positionSeconds!))
      : sameEpisode
        ? prev?.positionSeconds ?? 0
        : 0;

    const durationSeconds =
      hasExplicitDuration && input.durationSeconds! > 0
        ? Math.max(0, Math.round(input.durationSeconds!))
        : sameEpisode
          ? prev?.durationSeconds ?? 0
          : 0;

    let progressPercent =
      typeof input.progressPercent === 'number' && Number.isFinite(input.progressPercent)
        ? input.progressPercent
        : durationSeconds > 0
          ? Math.round((positionSeconds / durationSeconds) * 100)
          : 0;
    progressPercent = Math.min(100, Math.max(0, progressPercent));

    const resolvedPercent =
      progressPercent > 0
        ? progressPercent
        : positionSeconds === 0 && hasExplicitPosition && durationSeconds > 0
          ? 0
          : cleanItem.type === 'tv'
            ? sameEpisode
              ? Math.max(8, prev?.progressPercent ?? 10)
              : 10
            : prev?.progressPercent ?? 5;

    const record: WatchProgress = {
      mediaId: cleanItem.id,
      item: cleanItem,
      updatedAt: Date.now(),
      positionSeconds,
      durationSeconds,
      progressPercent: resolvedPercent,
      season: nextSeason,
      episode: nextEpisode,
      completed: input.completed ?? resolvedPercent >= 95,
      lastSourceId: input.lastSourceId ?? prev?.lastSourceId,
    };

    if (existingIdx >= 0) {
      state.history[existingIdx] = record;
    } else {
      state.history.unshift(record);
    }

    state.history.sort((a, b) => b.updatedAt - a.updatedAt);
    if (state.history.length > 60) {
      state.history = state.history.slice(0, 60);
    }

    this.write(state);
    return this.snapshot(state);
  }

  removeProgress(mediaId: string): UserDataState {
    const state = this.getMutableState();
    state.history = state.history.filter((entry) => entry.mediaId !== mediaId);
    this.write(state);
    return this.snapshot(state);
  }

  upsertRecommendation(item: MediaItem, note: string): UserDataState {
    const cleanItem = normalizeMediaItem(item);
    const cleanNote = note.trim().slice(0, 280);
    const state = this.getMutableState();
    const record: PersonalRecommendation = {
      mediaId: cleanItem.id,
      item: cleanItem,
      note: cleanNote,
      addedAt: Date.now(),
    };
    const idx = state.recommendations.findIndex((r) => r.mediaId === cleanItem.id);
    if (idx >= 0) {
      state.recommendations[idx] = record;
    } else {
      state.recommendations.unshift(record);
    }
    if (state.recommendations.length > 30) {
      state.recommendations = state.recommendations.slice(0, 30);
    }
    this.write(state);
    return this.snapshot(state);
  }

  removeRecommendation(mediaId: string): UserDataState {
    const state = this.getMutableState();
    state.recommendations = state.recommendations.filter((r) => r.mediaId !== mediaId);
    this.write(state);
    return this.snapshot(state);
  }

  addRecentSearch(query: string): UserDataState {
    const clean = query.trim().slice(0, 80);
    if (clean.length < 2) {
      return this.getState();
    }
    const state = this.getMutableState();
    const lower = clean.toLowerCase();
    state.recentSearches = [
      clean,
      ...state.recentSearches.filter((q) => q.toLowerCase() !== lower),
    ].slice(0, 8);
    this.write(state);
    return this.snapshot(state);
  }

  clearRecentSearches(): UserDataState {
    const state = this.getMutableState();
    state.recentSearches = [];
    this.write(state);
    return this.snapshot(state);
  }

  updateSettings(patch: Partial<UserSettings>): UserDataState {
    const state = this.getMutableState();
    state.settings = normalizeSettings({
      ...state.settings,
      ...patch,
    });
    this.write(state);
    return this.snapshot(state);
  }

  importState(raw: Partial<UserDataState>): UserDataState {
    const next = normalizeStateObject(raw);
    this.cache = next;
    this.write(next);
    return this.snapshot(next);
  }
}

export const userStore = new UserStore();
