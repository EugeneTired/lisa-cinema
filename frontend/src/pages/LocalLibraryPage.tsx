import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { FolderOpen, HardDrive, RefreshCw, Search, X } from 'lucide-react';
import { api } from '../api/client';
import { MediaCard } from '../components/MediaCard';
import { MediaItem, UserDataState } from '../types';

interface Props {
  userState: UserDataState;
  onOpenItem: (item: MediaItem) => void;
}

export const LocalLibraryPage: React.FC<Props> = ({ userState, onOpenItem }) => {
  const [libraryDir, setLibraryDir] = useState('');
  const [items, setItems] = useState<MediaItem[]>([]);
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const favoriteIds = useMemo(
    () => new Set(userState.favorites.map((f) => f.id)),
    [userState.favorites]
  );

  const progressMap = useMemo(
    () => new Map(userState.history.map((h) => [h.mediaId, h])),
    [userState.history]
  );

  const loadLibrary = useCallback((refresh = false) => {
    if (refresh) {
      setRefreshing(true);
    } else {
      setLoading(true);
    }
    setError(null);

    api
      .getLocalLibrary({ refresh })
      .then((res) => {
        setLibraryDir(res.dir);
        setItems(res.items);
      })
      .catch((err) => {
        setError((err as Error).message || 'Не удалось прочитать домашнюю папку');
      })
      .finally(() => {
        setLoading(false);
        setRefreshing(false);
      });
  }, []);

  useEffect(() => {
    loadLibrary(false);
  }, [loadLibrary]);

  const filteredItems = useMemo(() => {
    const clean = query.trim().toLowerCase();
    if (!clean) return items;
    return items.filter(
      (item) =>
        item.title.toLowerCase().includes(clean) ||
        (item.originalTitle || '').toLowerCase().includes(clean)
    );
  }, [items, query]);

  return (
    <div className="space-y-7">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-2">
          <div className="inline-flex items-center gap-2 rounded-full bg-emerald-500/20 px-4 py-1.5 text-sm font-bold text-emerald-300">
            <HardDrive className="h-4 w-4" />
            Домашняя полка на компьютере
          </div>
          <h1 className="text-3xl font-extrabold text-white lg:text-4xl">
            Фильмы и сериалы с вашего ПК
          </h1>
          <p className="text-base text-slate-400">
            Без рекламы, без блокировок и с мгновенной перемоткой — постеры подтягиваются автоматически
          </p>
        </div>

        <button
          type="button"
          data-focusable="true"
          disabled={refreshing}
          onClick={() => loadLibrary(true)}
          className="inline-flex items-center gap-2.5 rounded-2xl border border-emerald-400/40 bg-emerald-500/15 px-6 py-3.5 text-base font-extrabold text-emerald-200 transition hover:bg-emerald-500 hover:text-slate-950 disabled:opacity-60"
        >
          <RefreshCw className={`h-5 w-5 ${refreshing ? 'animate-spin' : ''}`} />
          Обновить папку
        </button>
      </div>

      {libraryDir && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-cinema-border bg-cinema-surface/80 px-5 py-3.5 text-sm text-slate-300">
          <div className="flex flex-wrap items-center gap-3">
            <FolderOpen className="h-5 w-5 shrink-0 text-orange-400" />
            <span className="font-semibold text-slate-400">Папка с видео:</span>
            <code className="rounded-lg bg-black/40 px-3 py-1 font-mono text-orange-300 break-all">
              {libraryDir}
            </code>
          </div>
          <button
            type="button"
            data-focusable="true"
            onClick={() => api.openLocalFolder().catch(() => undefined)}
            className="inline-flex items-center gap-2 rounded-xl border border-orange-400/40 bg-orange-500/15 px-4 py-2 text-xs font-extrabold text-orange-200 transition hover:bg-orange-500 hover:text-slate-950"
          >
            <FolderOpen className="h-4 w-4" />
            Открыть в Проводнике
          </button>
        </div>
      )}

      {items.length > 0 && (
        <div className="relative max-w-2xl">
          <Search className="pointer-events-none absolute left-5 top-1/2 h-6 w-6 -translate-y-1/2 text-orange-400" />
          <input
            type="text"
            data-focusable="true"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Найти в домашней коллекции..."
            className="w-full rounded-3xl border-2 border-cinema-border bg-cinema-surface py-3.5 pl-14 pr-14 text-lg font-semibold text-white placeholder:text-slate-500 focus:border-orange-400"
          />
          {query && (
            <button
              type="button"
              data-focusable="true"
              onClick={() => setQuery('')}
              aria-label="Очистить поиск"
              className="absolute right-4 top-1/2 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full bg-white/10 text-slate-300 hover:bg-orange-500 hover:text-slate-950"
            >
              <X className="h-5 w-5" />
            </button>
          )}
        </div>
      )}

      {loading ? (
        <div className="grid grid-cols-2 gap-5 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5">
          {Array.from({ length: 5 }).map((_, idx) => (
            <div key={idx} className="aspect-[2/3] animate-pulse rounded-2xl bg-cinema-card" />
          ))}
        </div>
      ) : error ? (
        <div className="space-y-4 rounded-3xl border border-red-500/40 bg-red-950/30 p-8 text-center">
          <p className="text-lg text-red-200">{error}</p>
          <button
            type="button"
            data-focusable="true"
            onClick={() => loadLibrary(true)}
            className="rounded-2xl bg-orange-500 px-6 py-3 text-base font-extrabold text-slate-950 hover:bg-orange-400"
          >
            Повторить
          </button>
        </div>
      ) : items.length === 0 ? (
        <div className="space-y-4 rounded-3xl border border-dashed border-emerald-500/35 bg-cinema-surface/70 p-8">
          <h2 className="text-2xl font-extrabold text-white">
            В домашней папке пока пусто
          </h2>
          <p className="max-w-3xl text-base leading-relaxed text-slate-300">
            Просто скопируйте сюда любые видеофайлы (<code className="text-orange-300">.mp4</code>,{' '}
            <code className="text-orange-300">.mkv</code>, <code className="text-orange-300">.webm</code>) и при желании субтитры (<code className="text-orange-300">.srt</code>, <code className="text-orange-300">.vtt</code> рядом с файлом), затем нажмите
            «Обновить папку» — фильмы и сериалы появятся здесь с постерами и выбором серий:
          </p>
          <div className="grid gap-3 pt-1 sm:grid-cols-2">
            <div className="rounded-2xl border border-cinema-border bg-cinema-card/80 p-4 text-sm">
              <div className="font-extrabold text-orange-300">Для отдельного фильма:</div>
              <code className="mt-1.5 block font-mono text-xs text-slate-200">
                library\Красотка (1990).mp4
              </code>
            </div>
            <div className="rounded-2xl border border-cinema-border bg-cinema-card/80 p-4 text-sm">
              <div className="font-extrabold text-orange-300">Для сериала или шоу:</div>
              <code className="mt-1.5 block font-mono text-xs text-slate-200">
                library\Битва экстрасенсов\12 сезон 5 выпуск.mp4
              </code>
            </div>
          </div>
        </div>
      ) : filteredItems.length === 0 ? (
        <div className="rounded-3xl border border-cinema-border bg-cinema-surface p-8 text-center text-lg text-slate-300">
          По запросу «{query}» на компьютере ничего не нашлось.
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-5 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5">
          {filteredItems.map((item) => (
            <MediaCard
              key={item.id}
              item={item}
              progress={progressMap.get(item.id)}
              isFavorite={favoriteIds.has(item.id)}
              onOpen={onOpenItem}
            />
          ))}
        </div>
      )}
    </div>
  );
};
