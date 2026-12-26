import React, { useEffect, useState } from 'react';
import { Heart, Play, Star, Trash2 } from 'lucide-react';
import { applyImageFallback, posterFallbackUrl } from '../api/client';
import { MediaItem, WatchProgress } from '../types';

interface Props {
  item: MediaItem;
  progress?: WatchProgress;
  isFavorite?: boolean;
  onOpen: (item: MediaItem) => void;
  onRemoveProgress?: (mediaId: string) => void;
  compact?: boolean;
}

function formatRemaining(progress: WatchProgress): string {
  if (progress.item.type === 'tv') {
    const s = progress.season || 1;
    const e = progress.episode || 1;
    return `Сезон ${s} • Серия ${e}`;
  }
  if (progress.durationSeconds > 0 && progress.positionSeconds > 0) {
    const leftMin = Math.max(
      1,
      Math.round((progress.durationSeconds - progress.positionSeconds) / 60)
    );
    return `Осталось ${leftMin} мин`;
  }
  return `Просмотрено ${progress.progressPercent}%`;
}

export const MediaCard: React.FC<Props> = React.memo(({
  item,
  progress,
  isFavorite,
  onOpen,
  onRemoveProgress,
  compact = false,
}) => {
  const hasRemoveButton = Boolean(progress && onRemoveProgress);
  const [confirmRemove, setConfirmRemove] = useState(false);

  useEffect(() => {
    if (!confirmRemove) return;
    const timer = window.setTimeout(() => setConfirmRemove(false), 3000);
    return () => window.clearTimeout(timer);
  }, [confirmRemove]);

  return (
    <div
      className={`group relative flex flex-col ${
        compact ? 'w-44 sm:w-48' : 'w-full'
      } shrink-0`}
    >
      <button
        type="button"
        data-focusable="true"
        onClick={() => onOpen(item)}
        className="relative flex w-full flex-col overflow-hidden rounded-2xl border border-cinema-border bg-cinema-card text-left transition-all duration-200 hover:-translate-y-1 hover:border-orange-400/70 hover:shadow-foxGlow focus-visible:-translate-y-1 focus-visible:border-orange-400"
      >
        <div className="relative aspect-[2/3] w-full overflow-hidden bg-cinema-surface">
          <img
            src={item.posterUrl}
            alt={item.title}
            loading="lazy"
            onError={(e) => applyImageFallback(e.currentTarget, posterFallbackUrl(item.id))}
            className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
          />

          <div className="pointer-events-none absolute inset-x-0 bottom-0 h-24 bg-gradient-to-t from-black/90 via-black/40 to-transparent" />

          {/* Верхние бейджи */}
          <div className="absolute left-2.5 right-2.5 top-2.5 flex items-start justify-between gap-2">
            {(item.kpRating || item.rating > 0) && (
              <span className="inline-flex items-center gap-1 rounded-xl bg-black/75 px-2.5 py-1 text-xs font-bold text-amber-300 backdrop-blur-sm">
                <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" />
                {(item.kpRating || item.rating).toFixed(1)}
              </span>
            )}
            {isFavorite && (
              <span
                className={`rounded-xl bg-black/75 p-1.5 text-orange-400 backdrop-blur-sm ${
                  hasRemoveButton ? 'mr-10' : ''
                }`}
              >
                <Heart className="h-4 w-4 fill-orange-400" />
              </span>
            )}
          </div>

          {item.foundInProviders && (
            <div className="absolute bottom-3 left-2.5 right-2.5">
              <span className="inline-block rounded-lg bg-orange-500/90 px-2.5 py-1 text-[11px] font-extrabold uppercase tracking-wide text-slate-950">
                Найдено в источниках
              </span>
            </div>
          )}

          {/* Значок Play при наведении */}
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center opacity-0 transition-opacity group-hover:opacity-100">
            <div className="flex h-14 w-14 items-center justify-center rounded-full bg-orange-500 text-slate-950 shadow-xl">
              <Play className="ml-1 h-7 w-7 fill-slate-950" />
            </div>
          </div>

          {/* Прогресс просмотра */}
          {progress && (
            <div className="absolute inset-x-0 bottom-0 h-2 bg-black/70">
              <div
                className="h-full bg-gradient-to-r from-orange-500 to-amber-400"
                style={{ width: `${Math.max(8, progress.progressPercent)}%` }}
              />
            </div>
          )}
        </div>

        <div className="flex flex-1 flex-col justify-between p-3.5">
          <div>
            <h3 className="line-clamp-2 text-base font-bold leading-snug text-white group-hover:text-orange-300">
              {item.title}
            </h3>
            {progress ? (
              <p className="mt-1.5 text-xs font-semibold text-orange-300">
                {formatRemaining(progress)}
              </p>
            ) : (
              <p className="mt-1.5 text-xs font-medium text-slate-400">
                {item.year} • {item.genres.slice(0, 2).join(', ')}
              </p>
            )}
          </div>
        </div>
      </button>

      {hasRemoveButton && (
        <button
          type="button"
          title={confirmRemove ? 'Нажмите ещё раз, чтобы убрать' : 'Убрать из «Продолжить просмотр»'}
          aria-label={`Убрать «${item.title}» из списка «Продолжить просмотр»`}
          onClick={(e) => {
            e.stopPropagation();
            if (!confirmRemove) {
              setConfirmRemove(true);
              return;
            }
            setConfirmRemove(false);
            onRemoveProgress?.(item.id);
          }}
          className={`absolute right-2.5 top-2.5 z-10 flex h-9 items-center justify-center rounded-xl transition ${
            confirmRemove
              ? 'bg-red-500 px-2.5 text-xs font-extrabold text-white opacity-100 shadow-lg'
              : 'w-9 bg-black/75 text-slate-300 opacity-0 hover:bg-red-500/90 hover:text-white focus-visible:opacity-100 group-hover:opacity-100'
          }`}
        >
          {confirmRemove ? 'Убрать?' : <Trash2 className="h-4 w-4" />}
        </button>
      )}
    </div>
  );
});
