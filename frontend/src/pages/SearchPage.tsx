import React, { useEffect, useMemo, useState } from 'react';
import { History, Search, Sparkles, X } from 'lucide-react';
import { api } from '../api/client';
import { MediaCard } from '../components/MediaCard';
import { QrRemoteCard } from '../components/QrRemoteCard';
import { MediaItem, UserDataState } from '../types';

interface Props {
  userState: UserDataState;
  connectedRemotes: number;
  initialQuery?: string;
  initialCategory?: 'all' | 'turkish' | 'movie' | 'horror';
  searchSeedSeq?: number;
  onOpenItem: (item: MediaItem) => void;
  onRecordSearch?: (query: string) => void;
  onClearRecentSearches?: () => void;
}

const CATEGORIES: Array<{ id: 'all' | 'turkish' | 'movie' | 'horror'; label: string }> = [
  { id: 'all', label: 'Всё' },
  { id: 'turkish', label: 'Турецкие сериалы' },
  { id: 'movie', label: 'Фильмы' },
  { id: 'horror', label: 'Хорроры' },
];

const QUICK_HINTS = [
  'Зимородок',
  'Клюквенный щербет',
  'Постучись в мою дверь',
  '1+1',
  'Отпуск по обмену',
  'Достать ножи',
  'Заклятие',
];

export const SearchPage: React.FC<Props> = ({
  userState,
  connectedRemotes,
  initialQuery = '',
  initialCategory = 'all',
  searchSeedSeq = 0,
  onOpenItem,
  onRecordSearch,
  onClearRecentSearches,
}) => {
  const [query, setQuery] = useState(initialQuery);
  const [category, setCategory] = useState<'all' | 'turkish' | 'movie' | 'horror'>(
    initialCategory
  );
  const [mergedItems, setMergedItems] = useState<MediaItem[]>([]);
  const [suggestions, setSuggestions] = useState<MediaItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);

  const favoriteIds = useMemo(
    () => new Set(userState.favorites.map((f) => f.id)),
    [userState.favorites]
  );
  const recentSearches = userState.recentSearches || [];
  const hasQuery = query.trim().length > 0;

  useEffect(() => {
    setQuery(initialQuery);
    setCategory(initialCategory);
  }, [initialQuery, initialCategory, searchSeedSeq]);

  useEffect(() => {
    const clean = query.trim();
    let cancelled = false;
    const controller = new AbortController();
    setLoading(true);
    setSearchError(null);

    const timer = window.setTimeout(
      () => {
        api
          .search(clean, category, controller.signal)
          .then((res) => {
            if (cancelled) return;
            if (!clean) {
              setMergedItems([]);
              setSuggestions(res.suggestions || []);
            } else {
              const combined = res.mergedItems || [...res.catalogItems, ...res.providerItems];
              setMergedItems(combined);
            }
          })
          .catch((err) => {
            if (!cancelled && (err as Error).name !== 'AbortError') {
              setMergedItems([]);
              setSearchError('Не удалось выполнить поиск — проверьте связь с сервером.');
            }
          })
          .finally(() => {
            if (!cancelled) setLoading(false);
          });
      },
      clean ? 320 : 0
    );

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [query, category]);

  return (
    <div className="space-y-8">
      <div className="grid gap-6 xl:grid-cols-[1fr_430px] xl:items-start">
        <div className="space-y-5">
          <div>
            <h1 className="text-3xl font-extrabold text-white lg:text-4xl">
              Единый поиск кино и сериалов
            </h1>
            <p className="mt-1 text-base text-slate-400">
              Ищет сразу везде — в каталоге, турецких парсерах и открытых источниках
            </p>
          </div>

          <div className="relative">
            <Search className="pointer-events-none absolute left-5 top-1/2 h-6 w-6 -translate-y-1/2 text-orange-400" />
            <input
              type="text"
              data-focusable="true"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Введите название фильма или сериала..."
              className="w-full rounded-3xl border-2 border-cinema-border bg-cinema-surface py-4 pl-14 pr-14 text-xl font-semibold text-white placeholder:text-slate-500 focus:border-orange-400"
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

          {/* Фильтры категорий */}
          <div className="flex flex-wrap gap-2.5">
            {CATEGORIES.map((c) => (
              <button
                key={c.id}
                type="button"
                data-focusable="true"
                onClick={() => setCategory(c.id)}
                className={`rounded-2xl px-5 py-3 text-base font-extrabold transition ${
                  category === c.id
                    ? 'bg-orange-500 text-slate-950 shadow-foxGlow'
                    : 'border border-cinema-border bg-cinema-card text-slate-200 hover:bg-cinema-hover'
                }`}
              >
                {c.label}
              </button>
            ))}
          </div>

          {/* Недавние поиски */}
          {!hasQuery && recentSearches.length > 0 && (
            <div className="space-y-2.5 pt-1">
              <div className="flex items-center justify-between gap-2">
                <div className="inline-flex items-center gap-1.5 text-sm font-bold text-slate-400">
                  <History className="h-4 w-4 text-orange-400" />
                  Вы недавно искали:
                </div>
                {onClearRecentSearches && (
                  <button
                    type="button"
                    onClick={onClearRecentSearches}
                    className="text-xs font-bold text-slate-400 hover:text-orange-300"
                  >
                    Очистить
                  </button>
                )}
              </div>
              <div className="flex flex-wrap gap-2">
                {recentSearches.map((recent) => (
                  <button
                    key={recent}
                    type="button"
                    data-focusable="true"
                    onClick={() => setQuery(recent)}
                    className="rounded-xl border border-orange-500/35 bg-orange-500/10 px-4 py-2 text-sm font-bold text-orange-200 transition hover:bg-orange-500 hover:text-slate-950"
                  >
                    {recent}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Быстрые подсказки */}
          {!hasQuery && (
            <div className="space-y-2.5 pt-1">
              <div className="text-sm font-bold text-slate-400">Быстрый выбор в 1 клик:</div>
              <div className="flex flex-wrap gap-2">
                {QUICK_HINTS.map((hint) => (
                  <button
                    key={hint}
                    type="button"
                    data-focusable="true"
                    onClick={() => setQuery(hint)}
                    className="rounded-xl border border-cinema-border bg-cinema-card/70 px-4 py-2 text-sm font-semibold text-slate-200 transition hover:border-orange-400 hover:text-orange-300"
                  >
                    {hint}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        <QrRemoteCard connectedRemotes={connectedRemotes} />
      </div>

      {/* Результаты поиска или стартовые рекомендации */}
      {loading ? (
        <div className="grid grid-cols-2 gap-5 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5">
          {Array.from({ length: 10 }).map((_, idx) => (
            <div key={idx} className="aspect-[2/3] animate-pulse rounded-2xl bg-cinema-card" />
          ))}
        </div>
      ) : hasQuery ? (
        searchError ? (
          <div className="rounded-3xl border border-red-500/40 bg-red-950/30 p-8 text-center text-lg text-red-200">
            {searchError}
          </div>
        ) : mergedItems.length === 0 ? (
          <div className="rounded-3xl border border-cinema-border bg-cinema-surface p-8 text-center text-lg text-slate-300">
            По запросу «{query}» ничего не нашлось. Попробуйте другое название или фильтр «Всё».
          </div>
        ) : (
          <section className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-2xl font-extrabold text-white">
                Результаты по запросу «{query.trim()}»
              </h2>
              <span className="text-sm font-semibold text-slate-400">
                Найдено: {mergedItems.length} (каталог + источники)
              </span>
            </div>
            <div className="grid grid-cols-2 gap-5 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5">
              {mergedItems.map((item) => (
                <MediaCard
                  key={item.id}
                  item={item}
                  isFavorite={favoriteIds.has(item.id)}
                  onOpen={(opened) => {
                    const clean = query.trim();
                    if (clean.length >= 2) {
                      onRecordSearch?.(clean);
                    }
                    onOpenItem(opened);
                  }}
                />
              ))}
            </div>
          </section>
        )
      ) : (
        suggestions.length > 0 && (
          <section className="space-y-4">
            <div className="flex items-center gap-2.5">
              <Sparkles className="h-6 w-6 text-orange-400" />
              <h2 className="text-2xl font-extrabold text-white">
                Сейчас популярно в каталоге и источниках
              </h2>
            </div>
            <div className="grid grid-cols-2 gap-5 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5">
              {suggestions.map((item) => (
                <MediaCard
                  key={item.id}
                  item={item}
                  isFavorite={favoriteIds.has(item.id)}
                  onOpen={onOpenItem}
                />
              ))}
            </div>
          </section>
        )
      )}
    </div>
  );
};
