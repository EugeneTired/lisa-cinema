import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Loader2, Search, Sparkles, X } from 'lucide-react';
import { api } from '../api/client';
import { MediaCard } from '../components/MediaCard';
import { MediaItem, UserDataState } from '../types';

interface Props {
  userState: UserDataState;
  onOpenItem: (item: MediaItem) => void;
}

const TABS: Array<{ id: 'popular' | 'new' | 'rare'; label: string }> = [
  { id: 'popular', label: 'Популярные' },
  { id: 'new', label: 'Новинки' },
  { id: 'rare', label: 'Свежие из источников' },
];

const GENRES: Array<{ id: string; label: string }> = [
  { id: 'all', label: 'Все жанры' },
  { id: 'romance', label: 'Мелодрама' },
  { id: 'drama', label: 'Драма' },
  { id: 'comedy', label: 'Комедия' },
  { id: 'history', label: 'Исторический' },
];

export const TurkishPage: React.FC<Props> = ({ userState, onOpenItem }) => {
  const [tab, setTab] = useState<'popular' | 'new' | 'rare'>('popular');
  const [genre, setGenre] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [items, setItems] = useState<MediaItem[]>([]);
  const [searchResults, setSearchResults] = useState<MediaItem[]>([]);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [retrySeq, setRetrySeq] = useState(0);
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);

  const sentinelRef = useRef<HTMLDivElement>(null);
  const filterKeyRef = useRef('');

  const favoriteIds = useMemo(
    () => new Set(userState.favorites.map((f) => f.id)),
    [userState.favorites]
  );
  const isSearching = searchQuery.trim().length > 0;

  // Загрузка полок каталога (когда строка поиска пустая)
  useEffect(() => {
    if (isSearching) return;
    const key = `${tab}:${genre}:${retrySeq}`;
    filterKeyRef.current = key;
    setLoading(true);
    setError(null);
    setPage(1);
    setHasMore(false);

    api
      .getTurkish({ tab, genre, q: '', page: 1 })
      .then((res) => {
        if (filterKeyRef.current !== key) return;
        setItems(res.items);
        setPage(res.page || 1);
        setHasMore(Boolean(res.hasMore));
      })
      .catch((err) => {
        if (filterKeyRef.current !== key) return;
        setItems([]);
        setHasMore(false);
        setError((err as Error).message || 'Не удалось загрузить турецкие сериалы');
      })
      .finally(() => {
        if (filterKeyRef.current === key) setLoading(false);
      });
  }, [tab, genre, isSearching, retrySeq]);

  // Единый поиск сразу по каталогу TMDB + всем подключённым парсерам (с отменой старых запросов)
  useEffect(() => {
    const clean = searchQuery.trim();
    if (!clean) {
      setSearchResults([]);
      setSearchLoading(false);
      return;
    }

    let cancelled = false;
    const controller = new AbortController();
    setSearchLoading(true);
    setSearchError(null);
    const timer = window.setTimeout(() => {
      api
        .search(clean, 'turkish', controller.signal)
        .then((res) => {
          if (cancelled) return;
          const combined = res.mergedItems || [...res.catalogItems, ...res.providerItems];
          setSearchResults(combined);
        })
        .catch((err) => {
          if (!cancelled && (err as Error).name !== 'AbortError') {
            setSearchResults([]);
            setSearchError('Не удалось выполнить поиск — проверьте связь с сервером.');
          }
        })
        .finally(() => {
          if (!cancelled) setSearchLoading(false);
        });
    }, 320);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [searchQuery]);

  const loadNextPage = useCallback(() => {
    if (isSearching || tab === 'rare' || loading || loadingMore || !hasMore) return;
    const key = `${tab}:${genre}:${retrySeq}`;
    const nextPage = page + 1;
    setLoadingMore(true);

    api
      .getTurkish({ tab, genre, q: '', page: nextPage })
      .then((res) => {
        if (filterKeyRef.current !== key) return;
        setItems((prev) => {
          const existing = new Set(prev.map((p) => p.id));
          const unique = res.items.filter((i) => !existing.has(i.id));
          return [...prev, ...unique];
        });
        setPage(res.page || nextPage);
        setHasMore(Boolean(res.hasMore));
      })
      .catch(() => {
        if (filterKeyRef.current === key) setHasMore(false);
      })
      .finally(() => {
        if (filterKeyRef.current === key) setLoadingMore(false);
      });
  }, [genre, hasMore, isSearching, loading, loadingMore, page, retrySeq, tab]);

  useEffect(() => {
    const node = sentinelRef.current;
    if (!node || !hasMore || tab === 'rare' || isSearching) return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          loadNextPage();
        }
      },
      { rootMargin: '360px' }
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [hasMore, isSearching, loadNextPage, tab]);

  const displayedItems = isSearching ? searchResults : items;
  const isBusy = isSearching ? searchLoading : loading;

  return (
    <div className="space-y-7">
      <div className="space-y-2">
        <div className="inline-flex items-center gap-2 rounded-full bg-orange-500/20 px-4 py-1.5 text-sm font-bold text-orange-300">
          <Sparkles className="h-4 w-4" />
          Турецкие сериалы
        </div>
        <h1 className="text-3xl font-extrabold text-white lg:text-4xl">
          Уютные истории и страсти Босфора
        </h1>
      </div>

      {/* Единая строка поиска по всем турецким сериалам (каталог + подключённые парсеры сразу!) */}
      <div className="relative max-w-3xl">
        <Search className="pointer-events-none absolute left-5 top-1/2 h-6 w-6 -translate-y-1/2 text-orange-400" />
        <input
          type="text"
          data-focusable="true"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder="Найти любой турецкий сериал (ищет везде сразу)..."
          className="w-full rounded-3xl border-2 border-cinema-border bg-cinema-surface py-4 pl-14 pr-14 text-lg font-semibold text-white placeholder:text-slate-500 focus:border-orange-400"
        />
        {searchQuery && (
          <button
            type="button"
            data-focusable="true"
            onClick={() => setSearchQuery('')}
            aria-label="Очистить поиск"
            className="absolute right-4 top-1/2 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full bg-white/10 text-slate-300 hover:bg-orange-500 hover:text-slate-950"
          >
            <X className="h-5 w-5" />
          </button>
        )}
      </div>

      {/* Вкладки и жанры показываются, когда не введён поисковый запрос */}
      {!isSearching ? (
        <>
          <div className="flex flex-wrap gap-3">
            {TABS.map((t) => (
              <button
                key={t.id}
                type="button"
                data-focusable="true"
                onClick={() => setTab(t.id)}
                className={`rounded-2xl px-6 py-3.5 text-base font-extrabold transition ${
                  tab === t.id
                    ? 'bg-orange-500 text-slate-950 shadow-foxGlow'
                    : 'border border-cinema-border bg-cinema-card text-slate-200 hover:bg-cinema-hover'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          {tab !== 'rare' && (
            <div className="flex flex-wrap gap-2.5">
              {GENRES.map((g) => (
                <button
                  key={g.id}
                  type="button"
                  data-focusable="true"
                  onClick={() => setGenre(g.id)}
                  className={`rounded-xl px-5 py-2.5 text-base font-bold transition ${
                    genre === g.id
                      ? 'bg-amber-400/25 text-orange-200 ring-2 ring-orange-400'
                      : 'bg-cinema-surface text-slate-300 hover:bg-cinema-hover hover:text-white'
                  }`}
                >
                  {g.label}
                </button>
              ))}
            </div>
          )}
        </>
      ) : (
        <div className="flex items-center justify-between gap-3 rounded-2xl border border-orange-500/30 bg-cinema-surface/80 px-5 py-3 text-sm text-slate-300">
          <span>
            Единый поиск по каталогу и всем подключённым источникам: <b>«{searchQuery.trim()}»</b>
          </span>
          <button
            type="button"
            data-focusable="true"
            onClick={() => setSearchQuery('')}
            className="rounded-xl bg-white/10 px-3.5 py-1.5 font-bold text-orange-300 hover:bg-orange-500 hover:text-slate-950"
          >
            Вернуться к подборкам
          </button>
        </div>
      )}

      {/* Сетка карточек */}
      {isBusy ? (
        <div className="grid grid-cols-2 gap-5 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5">
          {Array.from({ length: 10 }).map((_, idx) => (
            <div key={idx} className="aspect-[2/3] animate-pulse rounded-2xl bg-cinema-card" />
          ))}
        </div>
      ) : !isSearching && error ? (
        <div className="space-y-4 rounded-3xl border border-red-500/40 bg-red-950/30 p-8 text-center">
          <p className="text-lg text-red-200">{error}</p>
          <button
            type="button"
            data-focusable="true"
            onClick={() => setRetrySeq((s) => s + 1)}
            className="rounded-2xl bg-orange-500 px-6 py-3 text-base font-extrabold text-slate-950 hover:bg-orange-400"
          >
            Повторить
          </button>
        </div>
      ) : isSearching && searchError ? (
        <div className="rounded-3xl border border-red-500/40 bg-red-950/30 p-8 text-center text-lg text-red-200">
          {searchError}
        </div>
      ) : displayedItems.length === 0 ? (
        <div className="rounded-3xl border border-cinema-border bg-cinema-surface p-8 text-center text-lg text-slate-300">
          {isSearching
            ? `По запросу «${searchQuery}» сериалов не нашлось. Попробуйте написать название короче.`
            : 'По выбранным фильтрам сериалов пока не нашлось. Попробуйте выбрать «Все жанры».'}
        </div>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-5 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5">
            {displayedItems.map((item) => (
              <MediaCard
                key={item.id}
                item={item}
                isFavorite={favoriteIds.has(item.id)}
                onOpen={onOpenItem}
              />
            ))}
          </div>

          {!isSearching && tab !== 'rare' && (
            <div ref={sentinelRef} className="flex justify-center py-6">
              {loadingMore ? (
                <div className="inline-flex items-center gap-3 rounded-2xl border border-orange-500/30 bg-cinema-surface px-6 py-3.5 text-base font-bold text-orange-200">
                  <Loader2 className="h-5 w-5 animate-spin text-orange-400" />
                  Подгружаем ещё сериалы...
                </div>
              ) : hasMore ? (
                <button
                  type="button"
                  data-focusable="true"
                  onClick={loadNextPage}
                  className="rounded-2xl border border-orange-500/40 bg-cinema-card px-8 py-4 text-lg font-extrabold text-orange-200 transition hover:bg-orange-500 hover:text-slate-950"
                >
                  Показать ещё сериалы
                </button>
              ) : null}
            </div>
          )}
        </>
      )}
    </div>
  );
};
