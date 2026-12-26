import React, { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  ArrowLeft,
  Check,
  Clock,
  Gift,
  Heart,
  Loader2,
  Play,
  Star,
  Tv,
  User,
  X,
} from 'lucide-react';
import { api, applyImageFallback, getCachedClientItem, posterFallbackUrl } from '../api/client';
import type { RemoteCommandPacket } from '../App';
import { MediaCard } from '../components/MediaCard';
import { MediaRow } from '../components/MediaRow';
import {
  EpisodeBrief,
  MediaItem,
  PersonFilmography,
  RemotePlayerState,
  StreamSource,
  UserDataState,
} from '../types';

interface Props {
  userState: UserDataState;
  remoteCommand?: RemoteCommandPacket | null;
  onReportRemoteState?: (state: RemotePlayerState | null) => void;
  onToggleFavorite: (item: MediaItem) => void;
  onToggleWatchLater: (item: MediaItem) => void;
  onSaveSeriesTrack: (item: MediaItem, season: number, episode: number) => void;
  onSaveRecommendation?: (item: MediaItem, note: string) => void;
  onRemoveRecommendation?: (mediaId: string) => void;
  onOpenItem?: (item: MediaItem, autoplay?: boolean) => void;
  onStartPlayback: (options: {
    item: MediaItem;
    sources: StreamSource[];
    sourceId?: string;
    season: number;
    episode: number;
    initialTimeSeconds: number;
  }) => void;
}

export const DetailsPage: React.FC<Props> = ({
  userState,
  remoteCommand,
  onReportRemoteState,
  onToggleFavorite,
  onToggleWatchLater,
  onSaveSeriesTrack,
  onSaveRecommendation,
  onRemoveRecommendation,
  onOpenItem,
  onStartPlayback,
}) => {
  const { id = '' } = useParams();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();

  const [item, setItem] = useState<MediaItem | null>(() => getCachedClientItem(id));
  const [loading, setLoading] = useState(true);
  const [detailsReadyId, setDetailsReadyId] = useState<string>(() =>
    id.startsWith('tmdb-') ? '' : id
  );
  const [sources, setSources] = useState<StreamSource[]>([]);
  const [loadingStreams, setLoadingStreams] = useState(true);

  const progress = userState.history.find((h) => h.mediaId === id);
  const existingRec = userState.recommendations?.find((r) => r.mediaId === id);
  const [season, setSeason] = useState<number>(progress?.season || 1);
  const [episode, setEpisode] = useState<number>(progress?.episode || 1);
  const [seasonEpisodes, setSeasonEpisodes] = useState<EpisodeBrief[]>([]);
  const [recEditorOpen, setRecEditorOpen] = useState(false);
  const [recNote, setRecNote] = useState(existingRec?.note || '');
  const [personModal, setPersonModal] = useState<{
    loading: boolean;
    name: string;
    data: PersonFilmography | null;
  } | null>(null);
  const lastAutoplayKeyRef = useRef<string>('');
  const lastRemoteCmdSeqRef = useRef<number>(remoteCommand?.seq ?? 0);
  const pendingRemotePlayRef = useRef<boolean>(false);

  useEffect(() => {
    setRecNote(existingRec?.note || '');
  }, [existingRec?.note, id]);

  useEffect(() => {
    let cancelled = false;
    const cached = getCachedClientItem(id);
    setItem(cached);
    setSources([]);
    setLoading(true);
    setLoadingStreams(true);
    // Для TMDB-карточек ждём полные детали (kinopoiskId, imdbId, trailerUrl) до запроса плееров
    setDetailsReadyId(id.startsWith('tmdb-') ? '' : id);

    api
      .getItem(id)
      .then((loaded) => {
        if (!cancelled) {
          setItem(loaded);
        }
      })
      .catch(() => {
        // Если сервер недоступен — остаёмся на кэшированной карточке (если она была)
      })
      .finally(() => {
        if (!cancelled) {
          setDetailsReadyId(id);
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [id]);

  useEffect(() => {
    setSeason(progress?.season || 1);
    setEpisode(progress?.episode || 1);
    setRecEditorOpen(false);
    setPersonModal(null);
    pendingRemotePlayRef.current = false;
  }, [id, progress?.season, progress?.episode]);

  // Загружаем названия и описания серий выбранного сезона TMDB
  useEffect(() => {
    if (!item || item.id !== id || item.type !== 'tv' || !item.tmdbId || item.source === 'local') {
      setSeasonEpisodes([]);
      return;
    }
    let cancelled = false;
    api
      .getTvSeasonEpisodes(item.tmdbId, season)
      .then((res) => {
        if (!cancelled) setSeasonEpisodes(res.episodes || []);
      })
      .catch(() => {
        if (!cancelled) setSeasonEpisodes([]);
      });
    return () => {
      cancelled = true;
    };
  }, [id, item, season]);

  useEffect(() => {
    if (!item || item.id !== id || detailsReadyId !== id) return;
    let cancelled = false;
    setLoadingStreams(true);
    setSources([]);
    api
      .resolveStreams(
        item,
        item.type === 'tv' ? season : undefined,
        item.type === 'tv' ? episode : undefined
      )
      .then((res) => {
        if (!cancelled) {
          setSources(res.streams);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setSources([]);
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoadingStreams(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [detailsReadyId, id, item, season, episode]);

  // Сообщаем мобильному пульту текущую карточку, список плееров и выбранную серию
  useEffect(() => {
    if (!onReportRemoteState) return;
    if (!item || item.id !== id) {
      onReportRemoteState(null);
      return;
    }

    const playableSources = sources.filter((s) => s.kind !== 'external');
    const sourceList = (playableSources.length > 0 ? playableSources : sources).map((s) => ({
      id: s.id,
      label: s.label,
      provider: s.provider,
      kind: s.kind,
      translation: s.translation,
      isTrailer: s.isTrailer,
    }));
    const mainList = sources.filter((s) => s.kind !== 'external' && !s.isTrailer);
    const trailerList = sources.filter((s) => s.isTrailer);
    const best =
      mainList.find((s) => s.id === progress?.lastSourceId) ||
      mainList[0] ||
      trailerList[0] ||
      sources[0];

    onReportRemoteState({
      active: false,
      onDetailsPage: true,
      mediaId: item.id,
      title: item.title,
      mediaType: item.type,
      season: item.type === 'tv' ? season : undefined,
      episode: item.type === 'tv' ? episode : undefined,
      seasonsCount: item.seasonsCount,
      episodesCount: item.episodesCount,
      isPlaying: false,
      isFullscreen: false,
      currentTime: 0,
      duration: 0,
      canSeek: false,
      qualities: [],
      sources: sourceList,
      activeSourceId: best?.id,
      provider: best?.provider,
    });
  }, [
    episode,
    id,
    item,
    onReportRemoteState,
    progress?.lastSourceId,
    season,
    sources,
  ]);

  useEffect(() => {
    return () => {
      onReportRemoteState?.(null);
    };
  }, [onReportRemoteState]);

  // Автозапуск по параметру ?autoplay=1 или по отложенной команде с телефона
  useEffect(() => {
    if (!item || item.id !== id || detailsReadyId !== id || loadingStreams || sources.length === 0) {
      return;
    }

    const wantsPendingRemote = pendingRemotePlayRef.current;
    const wantsAutoplay = searchParams.get('autoplay') === '1';
    const autoplayKey = wantsAutoplay ? `${id}:${searchParams.get('t') || '1'}` : '';
    const shouldStartByUrl = Boolean(autoplayKey && lastAutoplayKeyRef.current !== autoplayKey);

    if (!wantsPendingRemote && !shouldStartByUrl) {
      return;
    }

    pendingRemotePlayRef.current = false;
    if (shouldStartByUrl) {
      lastAutoplayKeyRef.current = autoplayKey;
    }

    const mainList = sources.filter((s) => s.kind !== 'external' && !s.isTrailer);
    const trailerList = sources.filter((s) => s.isTrailer);
    const bestSource =
      mainList.find((s) => s.id === progress?.lastSourceId) ||
      mainList[0] ||
      trailerList[0] ||
      sources[0];

    onStartPlayback({
      item,
      sources,
      sourceId: bestSource?.id,
      season,
      episode,
      initialTimeSeconds:
        item.type === 'movie' ||
        (progress?.season === season && progress?.episode === episode)
          ? progress?.positionSeconds || 0
          : 0,
    });
  }, [
    detailsReadyId,
    episode,
    id,
    item,
    loadingStreams,
    onStartPlayback,
    progress?.episode,
    progress?.lastSourceId,
    progress?.positionSeconds,
    progress?.season,
    searchParams,
    season,
    sources,
  ]);

  // Реакция на команды мобильного пульта прямо на странице карточки (до открытия плеера)
  useEffect(() => {
    if (!remoteCommand || remoteCommand.seq <= lastRemoteCmdSeqRef.current) return;
    if (!item || item.id !== id) return;
    lastRemoteCmdSeqRef.current = remoteCommand.seq;

    if (remoteCommand.action === 'setEpisode' && item.type === 'tv') {
      const nextS = Math.max(1, Math.floor(Number(remoteCommand.season || season)));
      const nextE = Math.max(1, Math.floor(Number(remoteCommand.episode || 1)));
      setSeason(nextS);
      setEpisode(nextE);
      onSaveSeriesTrack(item, nextS, nextE);
      return;
    }

    if (remoteCommand.action === 'nextEpisode' && item.type === 'tv') {
      const nextE = episode + 1;
      setEpisode(nextE);
      onSaveSeriesTrack(item, season, nextE);
      return;
    }

    if (remoteCommand.action === 'prevEpisode' && item.type === 'tv') {
      const prevE = Math.max(1, episode - 1);
      setEpisode(prevE);
      onSaveSeriesTrack(item, season, prevE);
      return;
    }

    if (remoteCommand.action === 'selectSource' && sources.length > 0) {
      const targetId = remoteCommand.value !== undefined ? String(remoteCommand.value) : undefined;
      const picked = targetId ? sources.find((s) => s.id === targetId) : undefined;
      onStartPlayback({
        item,
        sources,
        sourceId: picked?.id || sources[0]?.id,
        season,
        episode,
        initialTimeSeconds:
          item.type === 'movie' ||
          (progress?.season === season && progress?.episode === episode)
            ? progress?.positionSeconds || 0
            : 0,
      });
      return;
    }

    if (remoteCommand.action === 'togglePlay') {
      if (sources.length === 0) {
        if (loadingStreams) {
          pendingRemotePlayRef.current = true;
        }
        return;
      }
      const mainList = sources.filter((s) => s.kind !== 'external' && !s.isTrailer);
      const trailerList = sources.filter((s) => s.isTrailer);
      const bestSource =
        mainList.find((s) => s.id === progress?.lastSourceId) ||
        mainList[0] ||
        trailerList[0] ||
        sources[0];

      onStartPlayback({
        item,
        sources,
        sourceId: bestSource?.id,
        season,
        episode,
        initialTimeSeconds:
          item.type === 'movie' ||
          (progress?.season === season && progress?.episode === episode)
            ? progress?.positionSeconds || 0
            : 0,
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [remoteCommand?.seq]);

  if (loading && !item) {
    return (
      <div className="space-y-6">
        <div className="h-12 w-40 animate-pulse rounded-2xl bg-cinema-card" />
        <div className="h-96 animate-pulse rounded-3xl bg-cinema-card" />
      </div>
    );
  }

  if (!item) {
    return (
      <div className="space-y-5 rounded-3xl border border-cinema-border bg-cinema-surface p-8">
        <h1 className="text-2xl font-extrabold text-white">Карточка не найдена</h1>
        <button
          type="button"
          data-focusable="true"
          onClick={() => navigate(-1)}
          className="inline-flex items-center gap-2 rounded-2xl bg-orange-500 px-6 py-3 font-extrabold text-slate-950"
        >
          <ArrowLeft className="h-5 w-5" />
          Вернуться назад
        </button>
      </div>
    );
  }

  const isFavorite = userState.favorites.some((f) => f.id === item.id);
  const isWatchLater = userState.watchLater.some((w) => w.id === item.id);
  const favoriteIds = new Set(userState.favorites.map((f) => f.id));

  // Реальные сезоны и серии (для локальной папки — строго с диска, для TMDB — по метаданным сезона)
  const localSeasons =
    item.localEpisodes && item.localEpisodes.length > 0
      ? Array.from(new Set(item.localEpisodes.map((e) => e.season))).sort((a, b) => a - b)
      : [];
  const localSeasonEpisodes =
    item.localEpisodes?.filter((e) => e.season === season) || [];

  const tmdbSeasonMeta = item.seasons?.find((s) => s.seasonNumber === season);
  const knownSeasonEpCount =
    seasonEpisodes.length > 0
      ? seasonEpisodes.length
      : tmdbSeasonMeta?.episodeCount || undefined;

  const totalSeasons =
    localSeasons.length > 0
      ? localSeasons[localSeasons.length - 1]
      : item.seasons && item.seasons.length > 0
        ? Math.max(item.seasons[item.seasons.length - 1].seasonNumber, season)
        : Math.max(1, Math.min(Math.max(item.seasonsCount || 3, season), 50));

  const seasonChoices =
    localSeasons.length > 0
      ? localSeasons
      : item.seasons && item.seasons.length > 0
        ? item.seasons.map((s) => s.seasonNumber)
        : Array.from({ length: totalSeasons }, (_, i) => i + 1);

  const episodeWindowStart = Math.max(1, episode - 4);
  const episodeWindowCount = knownSeasonEpCount
    ? Math.min(15, Math.max(1, knownSeasonEpCount - episodeWindowStart + 1))
    : 12;
  const episodeChoices = Array.from(
    { length: episodeWindowCount },
    (_, idx) => episodeWindowStart + idx
  );
  const activeEpisodeInfo = seasonEpisodes.find((ep) => ep.episodeNumber === episode);

  const openPersonModal = (personId: number, personName: string) => {
    setPersonModal({ loading: true, name: personName, data: null });
    api
      .getPerson(personId)
      .then((res) => {
        setPersonModal({ loading: false, name: res.person.name, data: res.person });
      })
      .catch(() => {
        setPersonModal({ loading: false, name: personName, data: null });
      });
  };

  const mainPlayers = sources.filter((s) => s.kind !== 'external' && !s.isTrailer);
  const trailerSources = sources.filter((s) => s.isTrailer);
  const externalSources = sources.filter((s) => s.kind === 'external');
  const preferredSource =
    mainPlayers.find((s) => s.id === progress?.lastSourceId) ||
    mainPlayers[0] ||
    trailerSources[0] ||
    sources[0];

  const launch = (sourceId?: string) => {
    onStartPlayback({
      item,
      sources,
      sourceId: sourceId || preferredSource?.id,
      season,
      episode,
      initialTimeSeconds:
        item.type === 'movie' ||
        (progress?.season === season && progress?.episode === episode)
          ? progress?.positionSeconds || 0
          : 0,
    });
  };

  return (
    <div className="space-y-8">
      <button
        type="button"
        data-focusable="true"
        onClick={() => navigate(-1)}
        className="inline-flex items-center gap-2.5 rounded-2xl border border-cinema-border bg-cinema-card px-5 py-3 text-base font-bold text-white transition hover:border-orange-400 hover:bg-orange-500 hover:text-slate-950"
      >
        <ArrowLeft className="h-5 w-5" />
        Назад
      </button>

      {/* Главная карточка */}
      <div className="relative overflow-hidden rounded-3xl border border-cinema-border bg-cinema-surface p-6 sm:p-8">
        <div className="grid gap-8 lg:grid-cols-[290px_1fr]">
          <div className="mx-auto w-60 overflow-hidden rounded-2xl border border-white/10 shadow-2xl lg:w-full">
            <img
              src={item.posterUrl}
              alt={item.title}
              onError={(e) => applyImageFallback(e.currentTarget, posterFallbackUrl(item.id))}
              className="aspect-[2/3] w-full object-cover"
            />
          </div>

          <div className="space-y-5">
            <div className="space-y-2">
              {item.foundInProviders && (
                <span className="inline-block rounded-xl bg-orange-500/20 px-3 py-1 text-xs font-extrabold uppercase tracking-wide text-orange-300">
                  Найдено в источниках{item.providerName ? ` • ${item.providerName}` : ''}
                </span>
              )}
              <h1 className="text-3xl font-extrabold leading-tight text-white lg:text-4xl">
                {item.title}
              </h1>
              {item.originalTitle && item.originalTitle !== item.title && (
                <div className="text-base font-medium text-slate-400">
                  {item.originalTitle}
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-3 text-base font-bold">
              {(item.kpRating || item.rating > 0) && (
                <span className="inline-flex items-center gap-1.5 rounded-xl bg-amber-500/20 px-3.5 py-1.5 text-amber-300">
                  <Star className="h-4 w-4 fill-amber-400" />
                  {(item.kpRating || item.rating).toFixed(1)}
                </span>
              )}
              <span className="rounded-xl bg-cinema-card px-3.5 py-1.5 text-slate-200">
                {item.year}
              </span>
              {item.runtimeMinutes && (
                <span className="rounded-xl bg-cinema-card px-3.5 py-1.5 text-slate-200">
                  {item.runtimeMinutes} мин
                </span>
              )}
              {item.type === 'tv' && item.seasonsCount && (
                <span className="rounded-xl bg-cinema-card px-3.5 py-1.5 text-slate-200">
                  Сезонов: {item.seasonsCount}
                </span>
              )}
            </div>

            <div className="flex flex-wrap gap-2">
              {item.genres.map((g) => (
                <span
                  key={g}
                  className="rounded-xl border border-cinema-border bg-cinema-bg px-3.5 py-1 text-sm font-semibold text-slate-300"
                >
                  {g}
                </span>
              ))}
            </div>

            <p className="text-lg leading-relaxed text-slate-200">{item.overview}</p>

            {/* Главные кнопки действий */}
            <div className="flex flex-wrap gap-3 pt-2">
              <button
                type="button"
                data-focusable="true"
                disabled={sources.length === 0}
                onClick={() => launch()}
                className="flex items-center gap-3 rounded-2xl bg-gradient-to-r from-orange-500 to-amber-500 px-8 py-4 text-xl font-extrabold text-slate-950 shadow-foxGlow transition hover:brightness-110 disabled:opacity-50"
              >
                <Play className="h-6 w-6 fill-slate-950" />
                {loadingStreams && sources.length === 0
                  ? 'Ищем плееры...'
                  : sources.length === 0
                    ? 'Нет плееров'
                    : mainPlayers.length === 0 && trailerSources.length > 0
                      ? 'Смотреть трейлер'
                      : progress
                        ? item.type === 'tv'
                          ? `Продолжить С${season} Е${episode}`
                          : 'Продолжить просмотр'
                        : 'Смотреть'}
              </button>

              <button
                type="button"
                data-focusable="true"
                onClick={() => onToggleFavorite(item)}
                className={`flex items-center gap-2.5 rounded-2xl px-6 py-4 text-lg font-bold transition ${
                  isFavorite
                    ? 'bg-rose-500/20 text-rose-200 ring-2 ring-rose-400'
                    : 'border border-cinema-border bg-cinema-card text-slate-200 hover:bg-cinema-hover'
                }`}
              >
                <Heart className={`h-5 w-5 ${isFavorite ? 'fill-rose-400 text-rose-400' : ''}`} />
                {isFavorite ? 'В избранном' : 'В избранное'}
              </button>

              <button
                type="button"
                data-focusable="true"
                onClick={() => onToggleWatchLater(item)}
                className={`flex items-center gap-2.5 rounded-2xl px-6 py-4 text-lg font-bold transition ${
                  isWatchLater
                    ? 'bg-orange-500/20 text-orange-200 ring-2 ring-orange-400'
                    : 'border border-cinema-border bg-cinema-card text-slate-200 hover:bg-cinema-hover'
                }`}
              >
                {isWatchLater ? <Check className="h-5 w-5" /> : <Clock className="h-5 w-5" />}
                {isWatchLater ? 'Отложено' : 'Посмотреть позже'}
              </button>

              {onSaveRecommendation && (
                <button
                  type="button"
                  data-focusable="true"
                  onClick={() => setRecEditorOpen((prev) => !prev)}
                  className={`flex items-center gap-2.5 rounded-2xl px-5 py-4 text-base font-bold transition ${
                    existingRec
                      ? 'bg-purple-500/25 text-purple-100 ring-2 ring-purple-400'
                      : 'border border-cinema-border bg-cinema-card text-slate-200 hover:bg-cinema-hover'
                  }`}
                >
                  <Gift className="h-5 w-5 text-orange-300" />
                  {existingRec ? 'В советах 💌' : 'Посоветовать'}
                </button>
              )}
            </div>

            {recEditorOpen && onSaveRecommendation && (
              <div className="space-y-3 rounded-2xl border border-purple-400/35 bg-cinema-card/90 p-4">
                <div className="text-sm font-extrabold text-orange-200">
                  💌 Записка на полку «Советую посмотреть» на Главной:
                </div>
                <input
                  type="text"
                  data-focusable="true"
                  value={recNote}
                  onChange={(e) => setRecNote(e.target.value)}
                  maxLength={240}
                  placeholder="Например: Очень добрая комедия, тебе точно понравится!"
                  className="w-full rounded-xl border border-cinema-border bg-cinema-bg px-4 py-3 text-base text-white placeholder:text-slate-500 focus:border-orange-400"
                />
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    data-focusable="true"
                    onClick={() => {
                      onSaveRecommendation(item, recNote);
                      setRecEditorOpen(false);
                    }}
                    className="rounded-xl bg-orange-500 px-5 py-2.5 text-sm font-extrabold text-slate-950 hover:bg-orange-400"
                  >
                    Сохранить на полку
                  </button>
                  {existingRec && onRemoveRecommendation && (
                    <button
                      type="button"
                      data-focusable="true"
                      onClick={() => {
                        onRemoveRecommendation(item.id);
                        setRecEditorOpen(false);
                      }}
                      className="rounded-xl bg-rose-500/20 px-4 py-2.5 text-sm font-bold text-rose-200 hover:bg-rose-500 hover:text-white"
                    >
                      Убрать с полки
                    </button>
                  )}
                  <button
                    type="button"
                    data-focusable="true"
                    onClick={() => setRecEditorOpen(false)}
                    className="rounded-xl bg-white/10 px-4 py-2.5 text-sm font-bold text-slate-300 hover:bg-white/20"
                  >
                    Отмена
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Трекер сезона и серии для сериалов */}
      {item.type === 'tv' && (
        <section className="space-y-4 rounded-3xl border border-cinema-border bg-cinema-surface p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-2xl font-extrabold text-white">
                Трекер серий
              </h2>
              <p className="text-sm text-slate-400">
                Отметьте серию, на которой остановились — она сохранится автоматически
              </p>
            </div>
            <div className="rounded-2xl bg-orange-500/15 px-4 py-2 text-base font-bold text-orange-300">
              Сейчас выбрано: Сезон {season}, Серия {episode}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span className="mr-2 text-sm font-bold text-slate-400">Сезон:</span>
            {seasonChoices.map((s) => {
              const sMeta = item.seasons?.find((x) => x.seasonNumber === s);
              return (
                <button
                  key={s}
                  type="button"
                  data-focusable="true"
                  onClick={() => {
                    const nextEp =
                      s === season
                        ? episode
                        : localSeasons.length > 0
                          ? item.localEpisodes?.find((le) => le.season === s)?.episode || 1
                          : 1;
                    setSeason(s);
                    setEpisode(nextEp);
                    onSaveSeriesTrack(item, s, nextEp);
                  }}
                  className={`h-12 min-w-[3.2rem] rounded-xl px-4 text-base font-extrabold transition ${
                    season === s
                      ? 'bg-orange-500 text-slate-950'
                      : 'bg-cinema-card text-slate-200 hover:bg-cinema-hover'
                  }`}
                >
                  {s}
                  {sMeta?.episodeCount ? (
                    <span className="ml-1.5 text-xs font-semibold opacity-75">
                      ({sMeta.episodeCount} сер.)
                    </span>
                  ) : null}
                </button>
              );
            })}
            {localSeasons.length === 0 && !item.seasons?.length && totalSeasons < 50 && (
              <button
                type="button"
                data-focusable="true"
                onClick={() => {
                  const nextS = Math.min(50, totalSeasons + 1);
                  setSeason(nextS);
                  setEpisode(1);
                  onSaveSeriesTrack(item, nextS, 1);
                }}
                className="h-12 rounded-xl bg-cinema-card px-4 text-sm font-bold text-orange-300 hover:bg-cinema-hover"
              >
                +1 сезон
              </button>
            )}
          </div>

          {localSeasonEpisodes.length > 0 ? (
            <div className="space-y-2">
              <div className="text-sm font-bold text-slate-400">
                Доступные серии на компьютере ({localSeasonEpisodes.length}):
              </div>
              <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {localSeasonEpisodes.map((le) => {
                  const active = le.episode === episode;
                  return (
                    <button
                      key={le.fileId}
                      type="button"
                      data-focusable="true"
                      onClick={() => {
                        setEpisode(le.episode);
                        onSaveSeriesTrack(item, season, le.episode);
                      }}
                      className={`flex items-center justify-between gap-2 rounded-xl px-4 py-3 text-left transition ${
                        active
                          ? 'bg-orange-500 text-slate-950 shadow-foxGlow'
                          : 'bg-cinema-card text-slate-200 hover:bg-cinema-hover'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="text-sm font-extrabold">Серия {le.episode}</div>
                        <div
                          className={`truncate text-xs ${
                            active ? 'text-slate-900/80' : 'text-slate-400'
                          }`}
                        >
                          {le.fileName.replace(/\.[^.]+$/, '')}
                        </div>
                      </div>
                      {le.subtitles && le.subtitles.length > 0 && (
                        <span
                          className={`shrink-0 rounded-md px-2 py-0.5 text-[11px] font-bold ${
                            active ? 'bg-black/20 text-slate-950' : 'bg-white/10 text-orange-300'
                          }`}
                        >
                          SUB
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              <span className="mr-2 text-sm font-bold text-slate-400">Серия:</span>
              {episodeWindowStart > 1 && (
                <button
                  type="button"
                  data-focusable="true"
                  onClick={() => {
                    const prev = Math.max(1, episode - 5);
                    setEpisode(prev);
                    onSaveSeriesTrack(item, season, prev);
                  }}
                  className="h-12 rounded-xl bg-cinema-card px-4 text-sm font-bold text-slate-300 hover:bg-cinema-hover"
                >
                  ←
                </button>
              )}
              {episodeChoices.map((ep) => (
                <button
                  key={ep}
                  type="button"
                  data-focusable="true"
                  onClick={() => {
                    setEpisode(ep);
                    onSaveSeriesTrack(item, season, ep);
                  }}
                  className={`h-12 min-w-[3.2rem] rounded-xl px-3.5 text-base font-extrabold transition ${
                    episode === ep
                      ? 'bg-orange-500 text-slate-950 shadow-foxGlow'
                      : 'bg-cinema-card text-slate-200 hover:bg-cinema-hover'
                  }`}
                >
                  {ep}
                </button>
              ))}
              {(!knownSeasonEpCount || episode < knownSeasonEpCount) && (
                <button
                  type="button"
                  data-focusable="true"
                  onClick={() => {
                    const next = knownSeasonEpCount
                      ? Math.min(knownSeasonEpCount, episode + 1)
                      : episode + 1;
                    setEpisode(next);
                    onSaveSeriesTrack(item, season, next);
                  }}
                  className="h-12 rounded-xl bg-cinema-card px-4 text-sm font-bold text-orange-300 hover:bg-cinema-hover"
                >
                  +1 серия
                </button>
              )}
            </div>
          )}

          {(activeEpisodeInfo || item.lastEpisode || item.nextEpisode) && (
            <div className="flex flex-wrap items-start justify-between gap-3 rounded-2xl border border-cinema-border/80 bg-cinema-bg/70 p-4 text-sm">
              {activeEpisodeInfo ? (
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="font-extrabold text-white">
                    Серия {activeEpisodeInfo.episodeNumber}: {activeEpisodeInfo.name}
                    {activeEpisodeInfo.airDate ? (
                      <span className="ml-2 text-xs font-semibold text-slate-400">
                        ({activeEpisodeInfo.airDate})
                      </span>
                    ) : null}
                  </div>
                  {activeEpisodeInfo.overview && (
                    <p className="line-clamp-2 text-slate-300">{activeEpisodeInfo.overview}</p>
                  )}
                </div>
              ) : (
                <div />
              )}

              <div className="flex flex-wrap gap-2 text-xs font-bold">
                {item.lastEpisode && (
                  <span className="rounded-xl bg-emerald-500/15 px-3 py-1.5 text-emerald-300">
                    Последняя вышедшая: С{item.lastEpisode.seasonNumber} Е{item.lastEpisode.episodeNumber}
                    {item.lastEpisode.airDate ? ` (${item.lastEpisode.airDate})` : ''}
                  </span>
                )}
                {item.nextEpisode && (
                  <span className="rounded-xl bg-orange-500/15 px-3 py-1.5 text-orange-300">
                    Следующая: С{item.nextEpisode.seasonNumber} Е{item.nextEpisode.episodeNumber}
                    {item.nextEpisode.airDate ? ` • ${item.nextEpisode.airDate}` : ''}
                  </span>
                )}
              </div>
            </div>
          )}
        </section>
      )}

      {/* Выбор источника / балансера в 1 клик */}
      <section className="space-y-5 rounded-3xl border border-cinema-border bg-cinema-surface p-6">
        <div className="flex items-center gap-3">
          <Tv className="h-6 w-6 text-orange-400" />
          <h2 className="text-2xl font-extrabold text-white">
            Выбор источника видео
          </h2>
          {loadingStreams && <Loader2 className="h-5 w-5 animate-spin text-orange-400" />}
        </div>

        {!loadingStreams && mainPlayers.length === 0 && (
          <div className="rounded-2xl border border-amber-500/30 bg-amber-500/10 p-4 text-base text-amber-100">
            Точного совпадения во встроенных источниках пока не нашлось (возможно, это совсем свежая премьера или редкое название). Чтобы не показывать посторонние видео, лишние ролики скрыты — можно посмотреть трейлер или открыть запасной поиск ниже.
          </div>
        )}

        {mainPlayers.length > 0 && (
          <div className="space-y-3">
            <div className="text-sm font-bold uppercase tracking-wide text-slate-400">
              Встроенные плееры
            </div>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {mainPlayers.map((src) => (
                <button
                  key={src.id}
                  type="button"
                  data-focusable="true"
                  onClick={() => launch(src.id)}
                  className="flex flex-col justify-between rounded-2xl border border-cinema-border bg-cinema-card p-4 text-left transition hover:border-orange-400 hover:bg-cinema-hover"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-extrabold uppercase tracking-wide text-orange-400">
                      {src.provider}
                    </span>
                    <span className="rounded-lg bg-black/40 px-2.5 py-0.5 text-xs font-bold text-slate-300">
                      {src.kind === 'hls' || src.kind === 'mp4' ? 'Прямой поток' : 'Плеер'}
                    </span>
                  </div>
                  <div className="mt-2 text-base font-bold text-white">{src.label}</div>
                  {src.translation && (
                    <div className="mt-1 text-xs text-slate-400">{src.translation}</div>
                  )}
                </button>
              ))}
            </div>
          </div>
        )}

        {trailerSources.length > 0 && (
          <div className="space-y-3">
            <div className="text-sm font-bold uppercase tracking-wide text-slate-400">
              Трейлер
            </div>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {trailerSources.map((src) => (
                <button
                  key={src.id}
                  type="button"
                  data-focusable="true"
                  onClick={() => launch(src.id)}
                  className="flex flex-col justify-between rounded-2xl border border-orange-500/35 bg-orange-500/10 p-4 text-left transition hover:border-orange-400 hover:bg-orange-500/20"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-extrabold uppercase tracking-wide text-orange-300">
                      {src.provider}
                    </span>
                    <span className="rounded-lg bg-black/40 px-2.5 py-0.5 text-xs font-bold text-orange-200">
                      YouTube
                    </span>
                  </div>
                  <div className="mt-2 text-base font-bold text-white">{src.label}</div>
                </button>
              ))}
            </div>
          </div>
        )}

        {externalSources.length > 0 && (
          <div className="space-y-3">
            <div className="text-sm font-bold uppercase tracking-wide text-slate-400">
              Запасной поиск в новой вкладке
            </div>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {externalSources.map((src) => (
                <a
                  key={src.id}
                  href={src.url}
                  target="_blank"
                  rel="noreferrer"
                  data-focusable="true"
                  className="flex flex-col justify-between rounded-2xl border border-cinema-border bg-cinema-bg/80 p-4 text-left transition hover:border-orange-400 hover:bg-cinema-hover"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-extrabold uppercase tracking-wide text-slate-300">
                      {src.provider}
                    </span>
                    <span className="rounded-lg bg-black/40 px-2.5 py-0.5 text-xs font-bold text-slate-400">
                      Внешний
                    </span>
                  </div>
                  <div className="mt-2 text-base font-bold text-white">{src.label}</div>
                  {src.note && (
                    <div className="mt-1 text-xs text-slate-400">{src.note}</div>
                  )}
                </a>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* В главных ролях — клик по актёру открывает его фильмографию */}
      {item.cast && item.cast.length > 0 && (
        <section className="space-y-4">
          <h2 className="text-2xl font-extrabold text-white">
            В главных ролях{' '}
            <span className="text-sm font-semibold text-slate-400">
              (нажмите на актёра, чтобы увидеть другие его роли)
            </span>
          </h2>
          <div className="no-scrollbar flex gap-3 overflow-x-auto pb-2">
            {item.cast.map((actor) => (
              <button
                key={actor.id}
                type="button"
                data-focusable="true"
                onClick={() => openPersonModal(actor.id, actor.name)}
                className="group flex w-36 shrink-0 flex-col overflow-hidden rounded-2xl border border-cinema-border bg-cinema-card text-left transition hover:-translate-y-0.5 hover:border-orange-400"
              >
                <div className="flex aspect-[3/4] w-full items-center justify-center overflow-hidden bg-cinema-surface">
                  {actor.profileUrl ? (
                    <img
                      src={actor.profileUrl}
                      alt={actor.name}
                      loading="lazy"
                      className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                    />
                  ) : (
                    <User className="h-12 w-12 text-slate-600" />
                  )}
                </div>
                <div className="p-2.5">
                  <div className="line-clamp-2 text-sm font-extrabold text-white group-hover:text-orange-300">
                    {actor.name}
                  </div>
                  {actor.character && (
                    <div className="mt-0.5 line-clamp-1 text-xs text-slate-400">
                      {actor.character}
                    </div>
                  )}
                </div>
              </button>
            ))}
          </div>
        </section>
      )}

      {/* Похожие фильмы и сериалы */}
      {item.similar && item.similar.length > 0 && (
        <MediaRow
          title="Похожее, что может понравиться"
          items={item.similar}
          favoriteIds={favoriteIds}
          onOpen={(sim) =>
            onOpenItem ? onOpenItem(sim, false) : navigate(`/media/${encodeURIComponent(sim.id)}`)
          }
        />
      )}

      {/* Модальное окно с фильмографией актёра */}
      {personModal && (
        <div
          onClick={() => setPersonModal(null)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="max-h-[85vh] w-full max-w-5xl space-y-5 overflow-y-auto rounded-3xl border border-orange-500/35 bg-[#171923] p-6 shadow-2xl"
          >
            <div className="flex items-start justify-between gap-4">
              <div className="flex items-center gap-4">
                {personModal.data?.profileUrl && (
                  <img
                    src={personModal.data.profileUrl}
                    alt={personModal.name}
                    className="h-20 w-16 rounded-2xl object-cover"
                  />
                )}
                <div>
                  <div className="text-xs font-bold uppercase tracking-wider text-orange-300">
                    Фильмография актёра
                  </div>
                  <h3 className="text-2xl font-extrabold text-white">{personModal.name}</h3>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setPersonModal(null)}
                aria-label="Закрыть окно"
                className="flex h-11 w-11 items-center justify-center rounded-2xl bg-white/10 text-slate-200 hover:bg-orange-500 hover:text-slate-950"
              >
                <X className="h-6 w-6" />
              </button>
            </div>

            {personModal.loading ? (
              <div className="flex items-center justify-center gap-3 py-12 text-lg text-slate-300">
                <Loader2 className="h-6 w-6 animate-spin text-orange-400" />
                Загружаем фильмы и сериалы...
              </div>
            ) : !personModal.data || personModal.data.items.length === 0 ? (
              <div className="rounded-2xl bg-cinema-surface p-6 text-center text-slate-300">
                Не удалось загрузить фильмографию этого актёра.
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4">
                {personModal.data.items.map((work) => (
                  <MediaCard
                    key={work.id}
                    item={work}
                    isFavorite={favoriteIds.has(work.id)}
                    onOpen={(picked) => {
                      setPersonModal(null);
                      if (onOpenItem) {
                        onOpenItem(picked, false);
                      } else {
                        navigate(`/media/${encodeURIComponent(picked.id)}`);
                      }
                    }}
                  />
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
