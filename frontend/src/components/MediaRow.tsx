import React, { useRef } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { MediaItem, WatchProgress } from '../types';
import { MediaCard } from './MediaCard';

interface Props {
  title: string;
  subtitle?: string;
  items: MediaItem[];
  progressMap?: Map<string, WatchProgress>;
  favoriteIds?: Set<string>;
  onOpen: (item: MediaItem) => void;
  onRemoveProgress?: (mediaId: string) => void;
}

export const MediaRow: React.FC<Props> = ({
  title,
  subtitle,
  items,
  progressMap,
  favoriteIds,
  onOpen,
  onRemoveProgress,
}) => {
  const scrollRef = useRef<HTMLDivElement>(null);

  if (items.length === 0) {
    return null;
  }

  const scrollBy = (direction: -1 | 1) => {
    const el = scrollRef.current;
    if (!el) return;
    el.scrollBy({
      left: direction * Math.max(420, el.clientWidth * 0.72),
      behavior: 'smooth',
    });
  };

  return (
    <section className="space-y-4">
      <div className="flex items-end justify-between gap-4">
        <div>
          <h2 className="text-2xl font-extrabold tracking-tight text-white lg:text-3xl">
            {title}
          </h2>
          {subtitle && <p className="mt-1 text-sm text-slate-400">{subtitle}</p>}
        </div>

        <div className="hidden items-center gap-2 sm:flex">
          <button
            type="button"
            data-focusable="true"
            onClick={() => scrollBy(-1)}
            aria-label={`Прокрутить «${title}» влево`}
            className="flex h-12 w-12 items-center justify-center rounded-2xl border border-cinema-border bg-cinema-card text-slate-200 transition hover:border-orange-400 hover:bg-orange-500 hover:text-slate-950"
          >
            <ChevronLeft className="h-6 w-6" />
          </button>
          <button
            type="button"
            data-focusable="true"
            onClick={() => scrollBy(1)}
            aria-label={`Прокрутить «${title}» вправо`}
            className="flex h-12 w-12 items-center justify-center rounded-2xl border border-cinema-border bg-cinema-card text-slate-200 transition hover:border-orange-400 hover:bg-orange-500 hover:text-slate-950"
          >
            <ChevronRight className="h-6 w-6" />
          </button>
        </div>
      </div>

      <div
        ref={scrollRef}
        className="no-scrollbar flex gap-4 overflow-x-auto pb-2 pt-1"
      >
        {items.map((item) => (
          <MediaCard
            key={item.id}
            item={item}
            compact
            progress={progressMap?.get(item.id)}
            isFavorite={favoriteIds?.has(item.id)}
            onOpen={onOpen}
            onRemoveProgress={onRemoveProgress}
          />
        ))}
      </div>
    </section>
  );
};
