import React, { useEffect, useMemo, useState } from 'react';
import {
  Bell,
  Clock,
  Dices,
  Gift,
  Heart,
  Info,
  Loader2,
  Play,
  Sparkles,
  X,
} from 'lucide-react';
import { api, applyImageFallback, backdropFallbackUrl, posterFallbackUrl } from '../api/client';
import { MediaRow } from '../components/MediaRow';
import { MediaItem, NewEpisodeUpdate, UserDataState } from '../types';

interface Props {
  userState: UserDataState;
  onOpenItem: (item: MediaItem, autoplay?: boolean) => void;
  onRemoveProgress: (mediaId: string) => void;
  onRemoveRecommendation?: (mediaId: string) => void;
}

const MOOD_BUTTONS: Array<{ id: string; emoji: string; label: string }> = [
  { id: 'laugh', emoji: '😄', label: 'Посмеяться' },
  { id: 'romance', emoji: '💐', label: 'Красивая любовь' },
  { id: 'detective', emoji: '🔍', label: 'Загадочный детектив' },
  { id: 'russian', emoji: '🏡', label: 'Русское и советское' },
  { id: 'turkish', emoji: '🌙', label: 'Турецкие вечера' },
  { id: 'thrill', emoji: '🕯️', label: 'Пощекотать нервы' },
];

function getTimeGreeting(): string {
  const hour = new Date().getHours();
  if (hour >= 5 && hour < 12) return 'Доброе утро! Что посмотрим сегодня?';
  if (hour >= 12 && hour < 17) return 'Уютного дня в Лисьем Кинозале!';
  if (hour >= 17 && hour < 23) return 'Добрый вечер! Время уютного кино';
  return 'Тихой ночи и приятного сеанса!';
}

export const HomePage: React.FC<Props> = ({
  userState,
  onOpenItem,
  onRemoveProgress,
  onRemoveRecommendation,
}) => {
  const [hero, setHero] = useState<MediaItem | null>(null);
  const [heroCandidates, setHeroCandidates] = useState<MediaItem[]>([]);
  const [freshTurkish, setFreshTurkish] = useState<MediaItem[]>([]);
  const [newMovies, setNewMovies] = useState<MediaItem[]>([]);
  const [cozyRomComs, setCozyRomComs] = useState<MediaItem[]>([]);
  const [grippingThrillers, setGrippingThrillers] = useState<MediaItem[]>([]);
  const [belovedClassics, setBelovedClassics] = useState<MediaItem[]>([]);
  const [topHorrors, setTopHorrors] = useState<MediaItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [retrySeq, setRetrySeq] = useState(0);

  // Проверка выхода новых серий
  const [newEpisodes, setNewEpisodes] = useState<NewEpisodeUpdate[]>([]);

  // Подборки по настроению в 1 клик
  const [activeMood, setActiveMood] = useState<string | null>(null);
  const [moodData, setMoodData] = useState<{
    title: string;
    subtitle: string;
    items: MediaItem[];
  } | null>(null);
  const [moodLoading, setMoodLoading] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    api
      .getHome()
      .then((res) => {
        if (cancelled) return;
        setHero(res.hero);
        setHeroCandidates(res.heroCandidates || (res.hero ? [res.hero] : []));
        setFreshTurkish(res.freshTurkish);
        setNewMovies(res.newMovies);
        setCozyRomComs(res.cozyRomComs || []);
        setGrippingThrillers(res.grippingThrillers || []);
        setBelovedClassics(res.belovedClassics || []);
        setTopHorrors(res.topHorrors);
        setError(null);
      })
      .catch((err) => {
        if (!cancelled) setError((err as Error).message);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [retrySeq]);

  const hasTrackedSeries = useMemo(
    () =>
      userState.history.some((h) => h.item.type === 'tv') ||
      userState.favorites.some((f) => f.type === 'tv'),
    [userState.favorites, userState.history]
  );

  useEffect(() => {
    if (!hasTrackedSeries) {
      setNewEpisodes([]);
      return;
    }
    let cancelled = false;
    api
      .getNewEpisodes()
      .then((res) => {
        if (!cancelled) setNewEpisodes(res.updates || []);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [hasTrackedSeries]);

  const handleSelectMood = (moodId: string) => {
    if (activeMood === moodId) {
      setActiveMood(null);
      setMoodData(null);
      return;
    }
    setActiveMood(moodId);
    setMoodLoading(true);
    api
      .getMood(moodId)
      .then((res) => {
        setMoodData({ title: res.title, subtitle: res.subtitle, items: res.items });
      })
      .catch(() => {
        setMoodData(null);
      })
      .finally(() => setMoodLoading(false));
  };

  const cycleHero = () => {
    if (heroCandidates.length <= 1 || !hero) return;
    const curIdx = heroCandidates.findIndex((c) => c.id === hero.id);
    const nextIdx = (curIdx + 1) % heroCandidates.length;
    setHero(heroCandidates[nextIdx]);
  };

  const progressMap = useMemo(() => {
    const map = new Map(userState.history.map((h) => [h.mediaId, h]));
    return map;
  }, [userState.history]);

  const favoriteIds = useMemo(
    () => new Set(userState.favorites.map((f) => f.id)),
    [userState.favorites]
  );

  const continueItems = useMemo(
    () => userState.history.map((h) => h.item),
    [userState.history]
  );

  if (loading) {
    return (
      <div className="space-y-8">
        <div className="h-72 animate-pulse rounded-3xl bg-cinema-card" />
        <div className="h-56 animate-pulse rounded-3xl bg-cinema-card/70" />
      </div>
    );
  }

  if (error) {
    return (
      <div className="space-y-4 rounded-3xl border border-red-500/40 bg-red-950/30 p-8 text-center">
        <p className="text-lg text-red-200">Не удалось загрузить главную страницу: {error}</p>
        <button
          type="button"
          data-focusable="true"
          onClick={() => setRetrySeq((s) => s + 1)}
          className="rounded-2xl bg-orange-500 px-6 py-3 text-base font-extrabold text-slate-950 hover:bg-orange-400"
        >
          Повторить
        </button>
      </div>
    );
  }

  const recommendations = userState.recommendations || [];

  return (
    <div className="space-y-10">
      {/* Тёплое приветствие по времени суток */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="text-xl font-extrabold text-orange-200/95 sm:text-2xl">
          🦊 {getTimeGreeting()}
        </div>
      </div>

      {/* Уютный главный баннер с ежедневной сменой и кнопкой «Другой вариант» */}
      {hero && (
        <section className="relative overflow-hidden rounded-3xl border border-orange-500/25 bg-cinema-card shadow-2xl">
          <img
            src={hero.backdropUrl || hero.posterUrl}
            alt={hero.title}
            onError={(e) => applyImageFallback(e.currentTarget, backdropFallbackUrl(hero.id))}
            className="absolute inset-0 h-full w-full object-cover opacity-40"
          />
          <div className="absolute inset-0 bg-gradient-to-r from-[#111216] via-[#111216]/90 to-[#111216]/35" />

          <div className="relative z-10 flex flex-col gap-5 p-6 sm:p-9 lg:max-w-3xl">
            <div className="inline-flex w-fit items-center gap-2 rounded-full bg-orange-500/20 px-4 py-1.5 text-sm font-bold text-orange-300 ring-1 ring-orange-400/40">
              <Sparkles className="h-4 w-4" />
              Выбор вечера в Лисьем Кинозале
            </div>

            <h1 className="text-3xl font-extrabold leading-tight text-white sm:text-4xl lg:text-5xl">
              {hero.title}
            </h1>

            <div className="flex flex-wrap items-center gap-3 text-base font-semibold text-slate-300">
              <span className="rounded-xl bg-amber-500/20 px-3 py-1 text-amber-300">
                ★ {(hero.kpRating || hero.rating).toFixed(1)}
              </span>
              <span>{hero.year}</span>
              <span>•</span>
              <span>{hero.genres.slice(0, 3).join(', ')}</span>
            </div>

            <p className="line-clamp-3 text-base leading-relaxed text-slate-200 sm:text-lg">
              {hero.overview}
            </p>

            <div className="flex flex-wrap gap-3 pt-1">
              <button
                type="button"
                data-focusable="true"
                onClick={() => onOpenItem(hero, true)}
                className="flex items-center gap-3 rounded-2xl bg-gradient-to-r from-orange-500 to-amber-500 px-7 py-4 text-lg font-extrabold text-slate-950 shadow-foxGlow transition hover:brightness-110"
              >
                <Play className="h-6 w-6 fill-slate-950" />
                Смотреть сейчас
              </button>

              <button
                type="button"
                data-focusable="true"
                onClick={() => onOpenItem(hero, false)}
                className="flex items-center gap-3 rounded-2xl border border-cinema-border bg-cinema-surface/90 px-6 py-4 text-lg font-bold text-white transition hover:border-orange-400 hover:bg-cinema-hover"
              >
                <Info className="h-6 w-6" />
                Подробнее
              </button>

              {heroCandidates.length > 1 && (
                <button
                  type="button"
                  data-focusable="true"
                  onClick={cycleHero}
                  className="flex items-center gap-2.5 rounded-2xl border border-orange-400/35 bg-orange-500/10 px-5 py-4 text-base font-bold text-orange-200 transition hover:bg-orange-500 hover:text-slate-950"
                >
                  <Dices className="h-5 w-5" />
                  Другой вариант
                </button>
              )}
            </div>
          </div>
        </section>
      )}

      {/* Бейдж «Вышла новая серия!» для сериалов из Избранного и Истории */}
      {newEpisodes.length > 0 && (
        <section className="space-y-4 rounded-3xl border border-orange-500/35 bg-gradient-to-r from-orange-950/35 via-cinema-surface to-purple-950/30 p-5 sm:p-6">
          <div className="flex items-center gap-3">
            <Bell className="h-6 w-6 text-orange-400" />
            <div>
              <h2 className="text-2xl font-extrabold text-white">Вышли новые серии!</h2>
              <p className="text-sm text-slate-300">
                Свежие серии ваших любимых и начатых сериалов
              </p>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {newEpisodes.map((upd) => (
              <button
                key={upd.mediaId}
                type="button"
                data-focusable="true"
                onClick={() => onOpenItem(upd.item, false)}
                className="flex items-center gap-4 rounded-2xl border border-cinema-border bg-cinema-card/90 p-3 text-left transition hover:border-orange-400 hover:bg-cinema-hover"
              >
                <img
                  src={upd.item.posterUrl}
                  alt={upd.item.title}
                  onError={(e) => applyImageFallback(e.currentTarget, posterFallbackUrl(upd.item.id))}
                  className="h-24 w-16 shrink-0 rounded-xl object-cover"
                />
                <div className="min-w-0 flex-1 space-y-1">
                  <span className="inline-block rounded-lg bg-orange-500 px-2.5 py-0.5 text-xs font-extrabold text-slate-950">
                    Новая: С{upd.latestSeason} Е{upd.latestEpisode}
                  </span>
                  <div className="line-clamp-2 text-base font-extrabold text-white">
                    {upd.item.title}
                  </div>
                  {upd.episodeName && (
                    <div className="truncate text-xs text-slate-300">{upd.episodeName}</div>
                  )}
                  {upd.watchedSeason && upd.watchedEpisode && (
                    <div className="text-xs font-semibold text-orange-300/90">
                      Вы на С{upd.watchedSeason} Е{upd.watchedEpisode}
                    </div>
                  )}
                </div>
              </button>
            ))}
          </div>
        </section>
      )}

      {/* Личная полка «Советую посмотреть» с тёплыми записками */}
      {recommendations.length > 0 && (
        <section className="space-y-4">
          <div className="flex items-center gap-3">
            <Gift className="h-6 w-6 text-rose-400" />
            <div>
              <h2 className="text-2xl font-extrabold text-white lg:text-3xl">
                Советую посмотреть 💌
              </h2>
              <p className="text-sm text-slate-400">
                Личные рекомендации с записками специально для вас
              </p>
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {recommendations.map((rec) => (
              <div
                key={rec.mediaId}
                className="group relative flex gap-4 rounded-3xl border border-rose-400/30 bg-gradient-to-br from-cinema-card via-cinema-surface to-rose-950/20 p-4 transition hover:border-orange-400/70"
              >
                <button
                  type="button"
                  data-focusable="true"
                  onClick={() => onOpenItem(rec.item, false)}
                  className="flex flex-1 gap-4 text-left"
                >
                  <img
                    src={rec.item.posterUrl}
                    alt={rec.item.title}
                    onError={(e) => applyImageFallback(e.currentTarget, posterFallbackUrl(rec.item.id))}
                    className="h-32 w-22 shrink-0 rounded-2xl object-cover shadow-lg"
                  />
                  <div className="min-w-0 flex-1 space-y-2">
                    <div className="line-clamp-2 text-lg font-extrabold text-white group-hover:text-orange-300">
                      {rec.item.title}
                    </div>
                    <div className="text-xs font-semibold text-slate-400">
                      {rec.item.year} • {rec.item.genres.slice(0, 2).join(', ')}
                    </div>
                    {rec.note && (
                      <p className="line-clamp-3 rounded-xl bg-black/35 px-3 py-2 text-sm italic text-orange-100">
                        «{rec.note}»
                      </p>
                    )}
                  </div>
                </button>
                {onRemoveRecommendation && (
                  <button
                    type="button"
                    title="Убрать с полки советов"
                    aria-label={`Убрать «${rec.item.title}» из советов`}
                    onClick={() => onRemoveRecommendation(rec.mediaId)}
                    className="absolute right-3 top-3 flex h-8 w-8 items-center justify-center rounded-xl bg-black/60 text-slate-400 opacity-0 transition hover:bg-rose-500 hover:text-white group-hover:opacity-100"
                  >
                    <X className="h-4 w-4" />
                  </button>
                )}
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Подборки по настроению в 1 клик */}
      <section className="space-y-4">
        <h2 className="text-2xl font-extrabold text-white lg:text-3xl">
          Выбор по настроению
        </h2>
        <div className="flex flex-wrap gap-2.5">
          {MOOD_BUTTONS.map((m) => {
            const active = activeMood === m.id;
            return (
              <button
                key={m.id}
                type="button"
                data-focusable="true"
                onClick={() => handleSelectMood(m.id)}
                className={`inline-flex items-center gap-2 rounded-2xl px-5 py-3 text-base font-extrabold transition ${
                  active
                    ? 'bg-orange-500 text-slate-950 shadow-foxGlow'
                    : 'border border-cinema-border bg-cinema-card text-slate-100 hover:border-orange-400/60 hover:bg-cinema-hover'
                }`}
              >
                <span>{m.emoji}</span>
                <span>{m.label}</span>
              </button>
            );
          })}
        </div>

        {moodLoading && (
          <div className="flex items-center gap-3 py-4 text-base text-orange-200">
            <Loader2 className="h-5 w-5 animate-spin text-orange-400" />
            Подбираем кино под настроение...
          </div>
        )}

        {!moodLoading && moodData && (
          <div className="rounded-3xl border border-orange-500/25 bg-cinema-surface/70 p-5">
            <MediaRow
              title={moodData.title}
              subtitle={moodData.subtitle}
              items={moodData.items}
              progressMap={progressMap}
              favoriteIds={favoriteIds}
              onOpen={(item) => onOpenItem(item, false)}
            />
          </div>
        )}
      </section>

      {/* Продолжить просмотр */}
      {continueItems.length > 0 && (
        <MediaRow
          title="Продолжить просмотр"
          subtitle="Вы остановились на этом месте — можно продолжить в один клик"
          items={continueItems}
          progressMap={progressMap}
          favoriteIds={favoriteIds}
          onOpen={(item) => onOpenItem(item, false)}
          onRemoveProgress={onRemoveProgress}
        />
      )}

      {/* Избранное */}
      {userState.favorites.length > 0 ? (
        <MediaRow
          title="Избранное"
          subtitle="Ваши любимые фильмы и сериалы"
          items={userState.favorites}
          progressMap={progressMap}
          favoriteIds={favoriteIds}
          onOpen={(item) => onOpenItem(item, false)}
        />
      ) : (
        <div className="flex items-center gap-4 rounded-3xl border border-dashed border-cinema-border bg-cinema-surface/60 px-6 py-5 text-slate-300">
          <Heart className="h-8 w-8 shrink-0 text-orange-400" />
          <div>
            <div className="text-lg font-bold text-white">Избранное пока пустое</div>
            <div className="text-sm text-slate-400">
              Откройте любой фильм или сериал и нажмите «В избранное» — он всегда будет здесь под рукой.
            </div>
          </div>
        </div>
      )}

      {/* Посмотреть позже */}
      {userState.watchLater.length > 0 && (
        <MediaRow
          title="Посмотреть позже"
          subtitle="Отложенные фильмы и сериалы на вечер"
          items={userState.watchLater}
          progressMap={progressMap}
          favoriteIds={favoriteIds}
          onOpen={(item) => onOpenItem(item, false)}
        />
      )}

      {userState.watchLater.length === 0 && userState.history.length === 0 && (
        <div className="flex items-center gap-4 rounded-3xl border border-cinema-border/60 bg-cinema-surface/40 px-6 py-4 text-sm text-slate-400">
          <Clock className="h-6 w-6 shrink-0 text-orange-400/80" />
          <span>
            Список «Посмотреть позже» и «Продолжить просмотр» появятся здесь автоматически, как только вы откроете первый фильм.
          </span>
        </div>
      )}

      <MediaRow
        title="Свежие турецкие сериалы"
        items={freshTurkish}
        progressMap={progressMap}
        favoriteIds={favoriteIds}
        onOpen={(item) => onOpenItem(item, false)}
      />

      <MediaRow
        title="Новинки кино"
        items={newMovies}
        progressMap={progressMap}
        favoriteIds={favoriteIds}
        onOpen={(item) => onOpenItem(item, false)}
      />

      <MediaRow
        title="Душевные мелодрамы и комедии"
        subtitle="Тёплые фильмы для уютного вечера"
        items={cozyRomComs}
        progressMap={progressMap}
        favoriteIds={favoriteIds}
        onOpen={(item) => onOpenItem(item, false)}
      />

      <MediaRow
        title="Захватывающие детективы и триллеры"
        subtitle="Интрига и загадки до самого финала"
        items={grippingThrillers}
        progressMap={progressMap}
        favoriteIds={favoriteIds}
        onOpen={(item) => onOpenItem(item, false)}
      />

      <MediaRow
        title="Любимая классика с высоким рейтингом"
        subtitle="Проверенные временем шедевры кино"
        items={belovedClassics}
        progressMap={progressMap}
        favoriteIds={favoriteIds}
        onOpen={(item) => onOpenItem(item, false)}
      />

      <MediaRow
        title="Топ хорроров"
        items={topHorrors}
        progressMap={progressMap}
        favoriteIds={favoriteIds}
        onOpen={(item) => onOpenItem(item, false)}
      />
    </div>
  );
};
