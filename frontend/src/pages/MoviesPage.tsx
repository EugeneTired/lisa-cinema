import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Clapperboard, Dices, Loader2 } from 'lucide-react';
import { api } from '../api/client';
import { MediaCard } from '../components/MediaCard';
import { MediaItem, UserDataState } from '../types';

interface Props {
  userState: UserDataState;
  onOpenItem: (item: MediaItem) => void;
}

const SORTS: Array<{ id: 'popular' | 'new' | 'rating'; label: string }> = [
  { id: 'popular', label: 'Популярные' },
  { id: 'new', label: 'Новинки' },
  { id: 'rating', label: 'Высокий рейтинг' },
];

const GENRES: Array<{ id: string; label: string }> = [
  { id: 'all', label: 'Все жанры' },
  { id: 'romance', label: 'Мелодрама' },
  { id: 'comedy', label: 'Комедия' },
  { id: 'drama', label: 'Драма' },
  { id: 'family', label: 'Семейный' },
  { id: 'detective', label: 'Детектив' },
  { id: 'thriller', label: 'Триллер' },
  { id: 'adventure', label: 'Приключения' },
  { id: 'history', label: 'Исторический' },
  { id: 'scifi', label: 'Фантастика' },
  { id: 'fantasy', label: 'Фэнтези' },
  { id: 'action', label: 'Боевик' },
  { id: 'crime', label: 'Криминал' },
  { id: 'animation', label: 'Мультфильм' },
];

const COUNTRIES: Array<{ id: string; label: string }> = [
  { id: 'all', label: 'Все страны' },
  { id: 'ru', label: 'Русское кино' },
  { id: 'tr', label: 'Турецкие фильмы' },
  { id: 'eu', label: 'Европейское кино' },
  { id: 'us', label: 'Голливуд' },
  { id: 'asia', label: 'Корея и Азия' },
];

const CURRENT_YEAR = new Date().getFullYear();

const YEARS: Array<{ id: string; label: string }> = [
  { id: 'all', label: 'Все годы' },
  { id: 'recent', label: `${CURRENT_YEAR - 1}–${CURRENT_YEAR}` },
  ...(CURRENT_YEAR >= 2027 ? [{ id: '2025-2026', label: '2025–2026' }] : []),
  { id: '2023-2024', label: '2023–2024' },
  { id: '2020-2022', label: '2020–2022' },
  { id: '2010-2019', label: '2010–2019' },
  { id: 'classic', label: 'До 2010' },
];

export const MoviesPage: React.FC<Props> = ({ userState, onOpenItem }) => {
  const [sort, setSort] = useState<'popular' | 'new' | 'rating'>('popular');
  const [genre, setGenre] = useState('all');
  const [country, setCountry] = useState('all');
  const [yearRange, setYearRange] = useState('all');
  const [items, setItems] = useState<MediaItem[]>([]);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [retrySeq, setRetrySeq] = useState(0);
  const [loadingMore, setLoadingMore] = useState(false);
  const [pickingRandom, setPickingRandom] = useState(false);
  const [randomNotice, setRandomNotice] = useState<string | null>(null);

  const sentinelRef = useRef<HTMLDivElement>(null);
  const filterKeyRef = useRef('');

  const favoriteIds = useMemo(
    () => new Set(userState.favorites.map((f) => f.id)),
    [userState.favorites]
  );

  // Первая загрузка при смене фильтров
  useEffect(() => {
    const key = `${sort}:${genre}:${country}:${yearRange}:${retrySeq}`;
    filterKeyRef.current = key;
    setLoading(true);
    setError(null);
    setPage(1);
    setHasMore(false);

    api
      .getMovies({ sort, genre, country, yearRange, page: 1 })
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
        setError((err as Error).message || 'Не удалось загрузить фильмы');
      })
      .finally(() => {
        if (filterKeyRef.current === key) setLoading(false);
      });
  }, [sort, genre, country, yearRange, retrySeq]);

  const loadNextPage = useCallback(() => {
    if (loading || loadingMore || !hasMore) return;
    const key = `${sort}:${genre}:${country}:${yearRange}:${retrySeq}`;
    const nextPage = page + 1;
    setLoadingMore(true);

    api
      .getMovies({ sort, genre, country, yearRange, page: nextPage })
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
  }, [country, genre, hasMore, loading, loadingMore, page, retrySeq, sort, yearRange]);

  useEffect(() => {
    const node = sentinelRef.current;
    if (!node || !hasMore) return;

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
  }, [hasMore, loadNextPage]);

  const handleRandomPick = () => {
    if (pickingRandom) return;
    setPickingRandom(true);
    setRandomNotice(null);
    api
      .getRandomMovie({ genre, country, yearRange })
      .then((res) => {
        if (res.item) {
          onOpenItem(res.item);
        } else {
          setRandomNotice('По выбранным фильтрам случайный фильм не нашёлся — попробуйте ослабить фильтры.');
        }
      })
      .catch(() => {
        setRandomNotice('Не удалось подобрать случайный фильм — проверьте связь с сервером.');
      })
      .finally(() => setPickingRandom(false));
  };

  return (
    <div className="space-y-7">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-2">
          <div className="inline-flex items-center gap-2 rounded-full bg-orange-500/20 px-4 py-1.5 text-sm font-bold text-orange-300">
            <Clapperboard className="h-4 w-4" />
            Фильмы
          </div>
          <h1 className="text-3xl font-extrabold text-white lg:text-4xl">
            Кино для любого настроения
          </h1>
        </div>

        <button
          type="button"
          data-focusable="true"
          disabled={pickingRandom}
          onClick={handleRandomPick}
          className="inline-flex items-center gap-2.5 rounded-2xl bg-gradient-to-r from-amber-400 via-orange-500 to-rose-500 px-6 py-3.5 text-base font-extrabold text-slate-950 shadow-foxGlow transition hover:brightness-110 disabled:opacity-60"
        >
          {pickingRandom ? (
            <Loader2 className="h-5 w-5 animate-spin" />
          ) : (
            <Dices className="h-5 w-5" />
          )}
          Случайный фильм на вечер
        </button>
      </div>

      {/* Сортировка и Страны */}
      {randomNotice && (
        <div className="rounded-2xl border border-amber-500/40 bg-amber-500/10 px-5 py-3 text-sm font-bold text-amber-200">
          {randomNotice}
        </div>
      )}
      <div className="flex flex-wrap items-center gap-3">
        {SORTS.map((s) => (
          <button
            key={s.id}
            type="button"
            data-focusable="true"
            onClick={() => setSort(s.id)}
            className={`rounded-2xl px-6 py-3.5 text-base font-extrabold transition ${
              sort === s.id
                ? 'bg-orange-500 text-slate-950 shadow-foxGlow'
                : 'border border-cinema-border bg-cinema-card text-slate-200 hover:bg-cinema-hover'
            }`}
          >
            {s.label}
          </button>
        ))}
      </div>

      {/* Страны, Жанры и Годы */}
      <div className="space-y-3">
        <div className="flex flex-wrap gap-2">
          {COUNTRIES.map((c) => (
            <button
              key={c.id}
              type="button"
              data-focusable="true"
              onClick={() => setCountry(c.id)}
              className={`rounded-xl px-4 py-2.5 text-sm font-extrabold transition ${
                country === c.id
                  ? 'bg-purple-500/35 text-purple-100 ring-2 ring-purple-400'
                  : 'border border-cinema-border bg-cinema-card/70 text-slate-300 hover:bg-cinema-hover hover:text-white'
              }`}
            >
              {c.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap gap-2">
          {GENRES.map((g) => (
            <button
              key={g.id}
              type="button"
              data-focusable="true"
              onClick={() => setGenre(g.id)}
              className={`rounded-xl px-4 py-2.5 text-base font-bold transition ${
                genre === g.id
                  ? 'bg-amber-400/25 text-orange-200 ring-2 ring-orange-400'
                  : 'bg-cinema-surface text-slate-300 hover:bg-cinema-hover hover:text-white'
              }`}
            >
              {g.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap gap-2">
          {YEARS.map((y) => (
            <button
              key={y.id}
              type="button"
              data-focusable="true"
              onClick={() => setYearRange(y.id)}
              className={`rounded-xl px-4 py-2 text-sm font-bold transition ${
                yearRange === y.id
                  ? 'bg-white text-slate-950'
                  : 'border border-cinema-border bg-cinema-bg text-slate-300 hover:bg-cinema-hover'
              }`}
            >
              {y.label}
            </button>
          ))}
        </div>
      </div>

      {loading ? (
        <div className="grid grid-cols-2 gap-5 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5">
          {Array.from({ length: 10 }).map((_, idx) => (
            <div key={idx} className="aspect-[2/3] animate-pulse rounded-2xl bg-cinema-card" />
          ))}
        </div>
      ) : error ? (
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
      ) : items.length === 0 ? (
        <div className="rounded-3xl border border-cinema-border bg-cinema-surface p-8 text-center text-lg text-slate-300">
          По этим фильтрам фильмов не нашлось. Попробуйте сбросить страну, год или жанр.
        </div>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-5 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5">
            {items.map((item) => (
              <MediaCard
                key={item.id}
                item={item}
                isFavorite={favoriteIds.has(item.id)}
                onOpen={onOpenItem}
              />
            ))}
          </div>

          <div ref={sentinelRef} className="flex justify-center py-6">
            {loadingMore ? (
              <div className="inline-flex items-center gap-3 rounded-2xl border border-orange-500/30 bg-cinema-surface px-6 py-3.5 text-base font-bold text-orange-200">
                <Loader2 className="h-5 w-5 animate-spin text-orange-400" />
                Подгружаем ещё фильмы...
              </div>
            ) : hasMore ? (
              <button
                type="button"
                data-focusable="true"
                onClick={loadNextPage}
                className="rounded-2xl border border-orange-500/40 bg-cinema-card px-8 py-4 text-lg font-extrabold text-orange-200 transition hover:bg-orange-500 hover:text-slate-950"
              >
                Показать ещё фильмы
              </button>
            ) : null}
          </div>
        </>
      )}
    </div>
  );
};
