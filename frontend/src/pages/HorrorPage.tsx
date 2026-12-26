import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Flame, Loader2 } from 'lucide-react';
import { api } from '../api/client';
import { MediaCard } from '../components/MediaCard';
import { MediaRow } from '../components/MediaRow';
import { MediaItem, UserDataState } from '../types';

interface Props {
  userState: UserDataState;
  onOpenItem: (item: MediaItem) => void;
}

type HorrorTab = 'all' | 'newHorrors' | 'topRated' | 'mysteryThrillers' | 'classics';

const TABS: Array<{ id: HorrorTab; label: string }> = [
  { id: 'all', label: 'Все подборки' },
  { id: 'newHorrors', label: 'Новые ужасы' },
  { id: 'topRated', label: 'Лучшие по рейтингу' },
  { id: 'mysteryThrillers', label: 'Мистика и триллеры' },
  { id: 'classics', label: 'Классика хоррора' },
];

export const HorrorPage: React.FC<Props> = ({ userState, onOpenItem }) => {
  const [tab, setTab] = useState<HorrorTab>('all');
  const [collections, setCollections] = useState<{
    newHorrors: MediaItem[];
    topRated: MediaItem[];
    mysteryThrillers: MediaItem[];
    classics: MediaItem[];
  }>({
    newHorrors: [],
    topRated: [],
    mysteryThrillers: [],
    classics: [],
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [retrySeq, setRetrySeq] = useState(0);

  // Пагинация для отдельных вкладок хорроров
  const [tabItems, setTabItems] = useState<MediaItem[]>([]);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [tabLoading, setTabLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);

  const sentinelRef = useRef<HTMLDivElement>(null);
  const tabKeyRef = useRef<HorrorTab>('all');

  const favoriteIds = useMemo(
    () => new Set(userState.favorites.map((f) => f.id)),
    [userState.favorites]
  );

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    api
      .getHorrors()
      .then((res) => {
        if (!cancelled) setCollections(res.collections);
      })
      .catch((err) => {
        if (!cancelled) setError((err as Error).message || 'Не удалось загрузить подборку хорроров');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [retrySeq]);

  useEffect(() => {
    tabKeyRef.current = tab;
    if (tab === 'all') {
      setTabItems([]);
      setHasMore(false);
      return;
    }

    setTabLoading(true);
    setPage(1);
    setHasMore(false);

    api
      .getHorrorsPage({ tab, page: 1 })
      .then((res) => {
        if (tabKeyRef.current !== tab) return;
        setTabItems(res.items);
        setPage(res.page || 1);
        setHasMore(Boolean(res.hasMore));
      })
      .catch(() => {
        if (tabKeyRef.current !== tab) return;
        setTabItems(collections[tab] || []);
        setHasMore(false);
      })
      .finally(() => {
        if (tabKeyRef.current === tab) setTabLoading(false);
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab]);

  const loadNextPage = useCallback(() => {
    if (tab === 'all' || tabLoading || loadingMore || !hasMore) return;
    const currentTab = tab;
    const nextPage = page + 1;
    setLoadingMore(true);

    api
      .getHorrorsPage({ tab: currentTab, page: nextPage })
      .then((res) => {
        if (tabKeyRef.current !== currentTab) return;
        setTabItems((prev) => {
          const existing = new Set(prev.map((p) => p.id));
          const unique = res.items.filter((i) => !existing.has(i.id));
          return [...prev, ...unique];
        });
        setPage(res.page || nextPage);
        setHasMore(Boolean(res.hasMore));
      })
      .catch(() => {
        if (tabKeyRef.current === currentTab) setHasMore(false);
      })
      .finally(() => {
        if (tabKeyRef.current === currentTab) setLoadingMore(false);
      });
  }, [hasMore, loadingMore, page, tab, tabLoading]);

  useEffect(() => {
    const node = sentinelRef.current;
    if (!node || !hasMore || tab === 'all') return;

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
  }, [hasMore, loadNextPage, tab]);

  return (
    <div className="space-y-8">
      <div className="rounded-3xl border border-rose-500/25 bg-gradient-to-r from-[#231018] via-cinema-surface to-cinema-card p-6 sm:p-8">
        <div className="inline-flex items-center gap-2 rounded-full bg-rose-500/20 px-4 py-1.5 text-sm font-bold text-rose-300">
          <Flame className="h-4 w-4" />
          Раздел Хорроры
        </div>
        <h1 className="mt-3 text-3xl font-extrabold text-white lg:text-4xl">
          Мурашки и атмосфера ночного сеанса
        </h1>
        <p className="mt-2 max-w-2xl text-base text-slate-300">
          Подборки лучших фильмов ужасов, мистики и проверенной временем классики.
        </p>
      </div>

      <div className="flex flex-wrap gap-3">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            data-focusable="true"
            onClick={() => setTab(t.id)}
            className={`rounded-2xl px-5 py-3 text-base font-extrabold transition ${
              tab === t.id
                ? 'bg-orange-500 text-slate-950 shadow-foxGlow'
                : 'border border-cinema-border bg-cinema-card text-slate-200 hover:bg-cinema-hover'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="h-64 animate-pulse rounded-3xl bg-cinema-card" />
      ) : error && tab === 'all' ? (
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
      ) : tab === 'all' ? (
        <div className="space-y-10">
          <MediaRow
            title="Новые ужасы"
            items={collections.newHorrors}
            favoriteIds={favoriteIds}
            onOpen={onOpenItem}
          />
          <MediaRow
            title="Лучшие по рейтингу"
            items={collections.topRated}
            favoriteIds={favoriteIds}
            onOpen={onOpenItem}
          />
          <MediaRow
            title="Мистика и триллеры"
            items={collections.mysteryThrillers}
            favoriteIds={favoriteIds}
            onOpen={onOpenItem}
          />
          <MediaRow
            title="Классика хоррора"
            items={collections.classics}
            favoriteIds={favoriteIds}
            onOpen={onOpenItem}
          />
        </div>
      ) : tabLoading ? (
        <div className="grid grid-cols-2 gap-5 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5">
          {Array.from({ length: 10 }).map((_, idx) => (
            <div key={idx} className="aspect-[2/3] animate-pulse rounded-2xl bg-cinema-card" />
          ))}
        </div>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-5 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5">
            {tabItems.map((item) => (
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
                Подгружаем ещё хорроры...
              </div>
            ) : hasMore ? (
              <button
                type="button"
                data-focusable="true"
                onClick={loadNextPage}
                className="rounded-2xl border border-orange-500/40 bg-cinema-card px-8 py-4 text-lg font-extrabold text-orange-200 transition hover:bg-orange-500 hover:text-slate-950"
              >
                Показать ещё хорроры
              </button>
            ) : null}
          </div>
        </>
      )}
    </div>
  );
};
