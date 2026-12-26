import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  ChevronDown,
  ChevronUp,
  Clock,
  Dices,
  Film,
  Flame,
  Gift,
  HardDrive,
  Heart,
  History,
  Home,
  Layers,
  ListVideo,
  Loader2,
  Maximize,
  Minimize,
  Moon,
  Pause,
  Play,
  RotateCcw,
  RotateCw,
  Search,
  Settings2,
  SkipBack,
  SkipForward,
  Sparkles,
  Star,
  Tv,
  Volume1,
  Volume2,
  VolumeX,
  Wifi,
  X,
} from 'lucide-react';
import { api, applyImageFallback, createWsUrl, posterFallbackUrl } from '../api/client';
import { FoxLogo } from '../components/FoxLogo';
import {
  MediaItem,
  PersonalRecommendation,
  RemoteCommand,
  RemoteControlAction,
  RemotePlayerState,
  UserDataState,
  WatchProgress,
} from '../types';

type BrowseTab = 'home' | 'turkish' | 'movies' | 'horror' | 'local';

interface CatalogSection {
  title: string;
  items: MediaItem[];
}

const CATEGORIES: Array<{ id: 'all' | 'turkish' | 'movie' | 'horror'; label: string }> = [
  { id: 'all', label: 'Всё' },
  { id: 'turkish', label: 'Турецкие' },
  { id: 'movie', label: 'Фильмы' },
  { id: 'horror', label: 'Хорроры' },
];

const BROWSE_TABS: Array<{
  id: BrowseTab;
  label: string;
  tvPath: string;
  tvNotice: string;
}> = [
  { id: 'home', label: 'Главная', tvPath: '/', tvNotice: 'Главная на ТВ' },
  { id: 'turkish', label: 'Турецкие', tvPath: '/turkish', tvNotice: 'Турецкие на ТВ' },
  { id: 'movies', label: 'Фильмы', tvPath: '/movies', tvNotice: 'Фильмы на ТВ' },
  { id: 'horror', label: 'Хорроры', tvPath: '/horror', tvNotice: 'Хорроры на ТВ' },
  { id: 'local', label: 'На ПК', tvPath: '/local', tvNotice: 'На компьютере на ТВ' },
];

const INITIAL_PLAYER_STATE: RemotePlayerState = {
  active: false,
  isPlaying: false,
  isFullscreen: false,
  currentTime: 0,
  duration: 0,
  canSeek: false,
  qualities: [],
  sources: [],
};

function formatTime(totalSeconds: number): string {
  if (!Number.isFinite(totalSeconds) || totalSeconds <= 0) return '0:00';
  const s = Math.floor(totalSeconds);
  const hours = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  if (hours > 0) {
    return `${hours}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

export const RemotePage: React.FC = () => {
  const wsRef = useRef<WebSocket | null>(null);
  const reconnectFnRef = useRef<(() => void) | null>(null);
  const feedbackTimerRef = useRef<number | null>(null);
  const lastMediaKeyRef = useRef<string>('');

  const [connected, setConnected] = useState(false);
  const [connectedTvs, setConnectedTvs] = useState(0);
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<'all' | 'turkish' | 'movie' | 'horror'>('all');
  const [results, setResults] = useState<MediaItem[]>([]);
  const [loadingSearch, setLoadingSearch] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  // Каталог с постерами на телефоне
  const [browseTab, setBrowseTab] = useState<BrowseTab>('home');
  const [turkishSubTab, setTurkishSubTab] = useState<'new' | 'popular' | 'rare'>('new');
  const [moviesSort, setMoviesSort] = useState<'new' | 'popular' | 'rating'>('popular');
  const [browseSections, setBrowseSections] = useState<CatalogSection[]>([]);
  const [continueList, setContinueList] = useState<WatchProgress[]>([]);
  const [favoritesList, setFavoritesList] = useState<MediaItem[]>([]);
  const [watchLaterList, setWatchLaterList] = useState<MediaItem[]>([]);
  const [recommendationsList, setRecommendationsList] = useState<PersonalRecommendation[]>([]);
  const [recentSearches, setRecentSearches] = useState<string[]>([]);
  const [loadingBrowse, setLoadingBrowse] = useState(true);
  const [pickingRandom, setPickingRandom] = useState(false);

  // Живое состояние плеера или открытой карточки на ТВ
  const [playerState, setPlayerState] = useState<RemotePlayerState>(INITIAL_PLAYER_STATE);
  const [scrubTime, setScrubTime] = useState<number | null>(null);
  const scrubTimeRef = useRef<number | null>(null);
  const [volumeDraft, setVolumeDraft] = useState<number | null>(null);
  const lastVolumeSentAtRef = useRef<number>(0);
  const [dockPanel, setDockPanel] = useState<
    'none' | 'quality' | 'sources' | 'episodes' | 'volume' | 'sleep'
  >('none');
  const [dockCollapsed, setDockCollapsed] = useState(false);
  const [nowTs, setNowTs] = useState(() => Date.now());

  const applyUserState = useCallback((userState: UserDataState | null) => {
    if (!userState) return;
    setContinueList((userState.history || []).slice(0, 8));
    setFavoritesList(userState.favorites || []);
    setWatchLaterList(userState.watchLater || []);
    setRecommendationsList(userState.recommendations || []);
    setRecentSearches(userState.recentSearches || []);
  }, []);

  useEffect(() => {
    api
      .getUserState()
      .then(applyUserState)
      .catch(() => undefined);
  }, [applyUserState]);

  useEffect(() => {
    if (playerState.sleepTimerMode !== 'minutes' || !playerState.sleepTimerEndsAt) return;
    const timer = window.setInterval(() => setNowTs(Date.now()), 5000);
    return () => window.clearInterval(timer);
  }, [playerState.sleepTimerEndsAt, playerState.sleepTimerMode]);

  const showFeedback = useCallback((text: string) => {
    setFeedback(text);
    if (feedbackTimerRef.current) {
      window.clearTimeout(feedbackTimerRef.current);
    }
    feedbackTimerRef.current = window.setTimeout(() => {
      setFeedback(null);
    }, 2200);
  }, []);

  useEffect(() => {
    let active = true;
    let reconnectTimer: number | null = null;

    const connect = () => {
      if (!active) return;
      if (
        wsRef.current &&
        (wsRef.current.readyState === WebSocket.OPEN ||
          wsRef.current.readyState === WebSocket.CONNECTING)
      ) {
        return;
      }

      const ws = new WebSocket(createWsUrl());
      wsRef.current = ws;

      ws.onopen = () => {
        setConnected(true);
        ws.send(JSON.stringify({ type: 'REGISTER', role: 'remote', deviceName: 'Телефон' }));
      };

      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data) as RemoteCommand;
          if (msg.type === 'PRESENCE') {
            setConnectedTvs(msg.connectedTvs);
          } else if (msg.type === 'USER_STATE_UPDATED') {
            applyUserState(msg.state);
          } else if (msg.type === 'PLAYER_STATE') {
            const mediaKey = `${msg.state.mediaId || msg.state.title || ''}|${msg.state.season || ''}|${msg.state.episode || ''}|${msg.state.activeSourceId || ''}`;
            if (mediaKey !== lastMediaKeyRef.current) {
              lastMediaKeyRef.current = mediaKey;
              scrubTimeRef.current = null;
              setScrubTime(null);
            }
            setPlayerState(msg.state);
            if (!msg.state.active && !msg.state.onDetailsPage) {
              setDockPanel((prev) => (prev === 'volume' ? 'volume' : 'none'));
              scrubTimeRef.current = null;
              setScrubTime(null);
            }
          }
        } catch {
          // Игнорируем некорректное сообщение
        }
      };

      ws.onclose = () => {
        setConnected(false);
        if (active) {
          if (reconnectTimer) window.clearTimeout(reconnectTimer);
          reconnectTimer = window.setTimeout(connect, 2000);
        }
      };
    };

    reconnectFnRef.current = connect;
    connect();

    const handleWake = () => {
      if (document.visibilityState === 'visible') {
        connect();
      }
    };

    document.addEventListener('visibilitychange', handleWake);
    window.addEventListener('focus', connect);
    window.addEventListener('online', connect);

    return () => {
      active = false;
      reconnectFnRef.current = null;
      document.removeEventListener('visibilitychange', handleWake);
      window.removeEventListener('focus', connect);
      window.removeEventListener('online', connect);
      if (reconnectTimer) window.clearTimeout(reconnectTimer);
      if (feedbackTimerRef.current) window.clearTimeout(feedbackTimerRef.current);
      wsRef.current?.close();
    };
  }, [applyUserState]);

  // Загрузка витрины с постерами для выбранной вкладки на телефоне
  useEffect(() => {
    if (query.trim()) return;
    let cancelled = false;
    setLoadingBrowse(true);

    const load = async () => {
      try {
        if (browseTab === 'home') {
          const [home, userState] = await Promise.all([
            api.getHome(),
            api.getUserState().catch(() => null),
          ]);
          if (cancelled) return;
          applyUserState(userState);
          const sections: CatalogSection[] = [];
          if (home.freshTurkish.length > 0) {
            sections.push({
              title: 'Свежие турецкие сериалы',
              items: home.freshTurkish.slice(0, 10),
            });
          }
          if (home.newMovies.length > 0) {
            sections.push({
              title: 'Новые фильмы',
              items: home.newMovies.slice(0, 10),
            });
          }
          if (home.topHorrors.length > 0) {
            sections.push({
              title: 'Топ хорроров',
              items: home.topHorrors.slice(0, 10),
            });
          }
          setBrowseSections(sections);
        } else if (browseTab === 'turkish') {
          const data = await api.getTurkish({ tab: turkishSubTab, page: 1 });
          if (cancelled) return;
          const label =
            turkishSubTab === 'new'
              ? 'Свежие турецкие сериалы'
              : turkishSubTab === 'popular'
                ? 'Популярные турецкие сериалы'
                : 'Найдено на турецких сайтах';
          setBrowseSections([{ title: label, items: data.items.slice(0, 20) }]);
        } else if (browseTab === 'movies') {
          const data = await api.getMovies({ sort: moviesSort, page: 1 });
          if (cancelled) return;
          const label =
            moviesSort === 'new'
              ? 'Новые фильмы'
              : moviesSort === 'rating'
                ? 'Лучшие по рейтингу'
                : 'Популярные фильмы';
          setBrowseSections([{ title: label, items: data.items.slice(0, 20) }]);
        } else if (browseTab === 'horror') {
          const data = await api.getHorrors();
          if (cancelled) return;
          const sections: CatalogSection[] = [
            { title: 'Новые хорроры', items: data.collections.newHorrors.slice(0, 10) },
            { title: 'Топ рейтинга', items: data.collections.topRated.slice(0, 10) },
            { title: 'Мистика и триллеры', items: data.collections.mysteryThrillers.slice(0, 10) },
          ].filter((s) => s.items.length > 0);
          setBrowseSections(sections);
        } else if (browseTab === 'local') {
          const data = await api.getLocalLibrary();
          if (cancelled) return;
          setBrowseSections([
            {
              title: data.items.length > 0 ? 'На компьютере' : 'Домашняя папка пока пустая',
              items: data.items,
            },
          ]);
        }
      } catch {
        if (!cancelled) {
          setBrowseSections([]);
        }
      } finally {
        if (!cancelled) {
          setLoadingBrowse(false);
        }
      }
    };

    load();
    return () => {
      cancelled = true;
    };
  }, [browseTab, moviesSort, query, turkishSubTab]);

  // Поиск с телефона (с отменой устаревших запросов)
  useEffect(() => {
    const clean = query.trim();
    if (!clean) {
      setResults([]);
      setLoadingSearch(false);
      return;
    }

    let cancelled = false;
    const controller = new AbortController();
    setLoadingSearch(true);
    const timer = window.setTimeout(() => {
      api
        .search(clean, category, controller.signal)
        .then((res) => {
          if (!cancelled) {
            setResults(res.mergedItems || [...res.catalogItems, ...res.providerItems]);
          }
        })
        .catch(() => {
          if (!cancelled) setResults([]);
        })
        .finally(() => {
          if (!cancelled) setLoadingSearch(false);
        });
    }, 300);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [query, category]);

  const sendCommand = (cmd: RemoteCommand, notice?: string) => {
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify(cmd));
      if (notice) {
        showFeedback(notice);
      }
      return;
    }

    // Если WebSocket на телефоне уснул — доставляем команду через HTTP и тихо переподключаем WS
    reconnectFnRef.current?.();
    api
      .sendRemoteCommand(cmd)
      .then((res) => {
        setConnectedTvs(res.connectedTvs);
        if (notice) {
          showFeedback(notice);
        }
      })
      .catch(() => {
        showFeedback('Нет связи с сервером — проверьте Wi-Fi');
      });
  };

  const control = (
    action: RemoteControlAction,
    label?: string,
    value?: number | string,
    extra?: { season?: number; episode?: number }
  ) => {
    sendCommand(
      {
        type: 'PLAYER_CONTROL',
        action,
        value,
        season: extra?.season,
        episode: extra?.episode,
      },
      label
    );
  };

  const hasActiveMedia = playerState.active || Boolean(playerState.onDetailsPage);
  const isSeries = hasActiveMedia && playerState.mediaType === 'tv';
  const isMovie = hasActiveMedia && playerState.mediaType === 'movie';
  const currentSeason = playerState.season || 1;
  const currentEpisode = playerState.episode || 1;
  const totalSeasons = Math.max(1, Math.min(Math.max(playerState.seasonsCount || 3, currentSeason), 50));
  const episodeWindowStart = Math.max(1, currentEpisode - 3);
  const episodeChoices = Array.from({ length: 10 }, (_, idx) => episodeWindowStart + idx);

  const displayedTime = scrubTime !== null ? scrubTime : playerState.currentTime;
  const displayedVolume =
    volumeDraft !== null ? volumeDraft : playerState.isMuted ? 0 : playerState.volume ?? 100;
  const hasVolumeSlider = Boolean(playerState.active && playerState.canControlVolume);
  const hasTimeline = playerState.active && playerState.canSeek && playerState.duration > 0;
  const hasQualities = playerState.active && playerState.qualities.length > 0;
  const hasSources = hasActiveMedia && playerState.sources.length > 0;
  const currentQualityLabel =
    playerState.qualities.find((q) => q.id === playerState.currentQuality)?.label ||
    (playerState.currentQuality ? `${playerState.currentQuality}p` : 'Кач-во');
  const activeTabMeta = BROWSE_TABS.find((t) => t.id === browseTab) || BROWSE_TABS[0];

  const commitScrub = () => {
    const target = scrubTimeRef.current;
    if (target === null) return;
    scrubTimeRef.current = null;
    setScrubTime(null);
    control('seekTo', `Перемотка на ${formatTime(target)}`, Math.round(target));
  };

  const commitVolume = () => {
    if (volumeDraft === null) return;
    const v = volumeDraft;
    setVolumeDraft(null);
    control('setVolume', undefined, v);
  };

  const handleToggleFavorite = (item: MediaItem) => {
    api
      .toggleFavorite(item)
      .then((res) => {
        applyUserState(res.state);
        showFeedback(res.added ? `В избранном: ${item.title}` : `Убрано из избранного`);
      })
      .catch(() => showFeedback('Не удалось обновить избранное'));
  };

  const handleToggleWatchLater = (item: MediaItem) => {
    api
      .toggleWatchLater(item)
      .then((res) => {
        applyUserState(res.state);
        showFeedback(res.added ? `Отложено: ${item.title}` : `Убрано из отложенных`);
      })
      .catch(() => showFeedback('Не удалось обновить список'));
  };

  const handleRandomPickOnTv = () => {
    if (pickingRandom) return;
    setPickingRandom(true);
    api
      .getRandomMovie()
      .then((res) => {
        if (res.item) {
          sendCommand(
            { type: 'OPEN_MEDIA', item: res.item, autoplay: false },
            `Случайный выбор: «${res.item.title}» на ТВ!`
          );
        } else {
          showFeedback('Не удалось подобрать фильм');
        }
      })
      .catch(() => showFeedback('Ошибка сети при выборе фильма'))
      .finally(() => setPickingRandom(false));
  };

  const favoriteIds = new Set(favoritesList.map((f) => f.id));
  const watchLaterIds = new Set(watchLaterList.map((w) => w.id));
  const sleepLeftMins =
    playerState.sleepTimerMode === 'minutes' && playerState.sleepTimerEndsAt
      ? Math.max(1, Math.ceil((playerState.sleepTimerEndsAt - nowTs) / 60000))
      : 0;

  const renderPosterCard = (item: MediaItem, badgeText?: string, noteText?: string) => {
    const ratingVal = item.kpRating || item.rating;
    const isFav = favoriteIds.has(item.id);
    const isLater = watchLaterIds.has(item.id);
    return (
      <div
        key={item.id}
        className="flex flex-col overflow-hidden rounded-2xl border border-cinema-border bg-cinema-surface"
      >
        <div className="relative aspect-[2/3] w-full overflow-hidden bg-cinema-card">
          <img
            src={item.posterUrl}
            alt={item.title}
            loading="lazy"
            onError={(e) => applyImageFallback(e.currentTarget, posterFallbackUrl(item.id))}
            className="h-full w-full object-cover"
          />
          {ratingVal > 0 && (
            <span className="absolute left-2 top-2 inline-flex items-center gap-1 rounded-lg bg-black/75 px-1.5 py-0.5 text-[11px] font-extrabold text-amber-300 backdrop-blur">
              <Star className="h-3 w-3 fill-amber-400" />
              {ratingVal.toFixed(1)}
            </span>
          )}
          <div className="absolute right-1.5 top-1.5 flex gap-1">
            <button
              type="button"
              onClick={() => handleToggleFavorite(item)}
              aria-label="В избранное"
              className={`flex h-7 w-7 items-center justify-center rounded-lg backdrop-blur active:scale-90 ${
                isFav ? 'bg-rose-500 text-white' : 'bg-black/70 text-slate-200'
              }`}
            >
              <Heart className={`h-3.5 w-3.5 ${isFav ? 'fill-white' : ''}`} />
            </button>
            <button
              type="button"
              onClick={() => handleToggleWatchLater(item)}
              aria-label="Посмотреть позже"
              className={`flex h-7 w-7 items-center justify-center rounded-lg backdrop-blur active:scale-90 ${
                isLater ? 'bg-orange-500 text-slate-950' : 'bg-black/70 text-slate-200'
              }`}
            >
              <Clock className="h-3.5 w-3.5" />
            </button>
          </div>
          {badgeText && (
            <span className="absolute bottom-2 left-2 rounded-lg bg-orange-500 px-2 py-0.5 text-[11px] font-extrabold text-slate-950 shadow">
              {badgeText}
            </span>
          )}
        </div>

        <div className="flex flex-1 flex-col justify-between p-2.5">
          <div>
            <div className="line-clamp-2 text-xs font-extrabold leading-snug text-white">
              {item.title}
            </div>
            <div className="mt-0.5 truncate text-[11px] text-slate-400">
              {item.year}
              {item.genres[0] ? ` • ${item.genres[0]}` : ''}
            </div>
            {noteText && (
              <div className="mt-1 line-clamp-2 rounded-lg bg-black/35 px-2 py-1 text-[10px] italic text-orange-200">
                «{noteText}»
              </div>
            )}
          </div>

          <div className="mt-2.5 flex gap-1.5">
            <button
              type="button"
              onClick={() =>
                sendCommand(
                  { type: 'OPEN_MEDIA', item, autoplay: false },
                  `Открываю «${item.title}» на ТВ`
                )
              }
              className="flex flex-1 items-center justify-center gap-1 rounded-xl bg-white/10 py-2 text-[11px] font-bold text-slate-100 active:scale-95"
            >
              <Tv className="h-3.5 w-3.5 text-orange-400" />
              На ТВ
            </button>
            <button
              type="button"
              onClick={() =>
                sendCommand(
                  { type: 'OPEN_MEDIA', item, autoplay: true },
                  `Включаю «${item.title}» на ТВ`
                )
              }
              className="flex flex-1 items-center justify-center gap-1 rounded-xl bg-orange-500 py-2 text-[11px] font-extrabold text-slate-950 active:scale-95"
            >
              <Play className="h-3.5 w-3.5 fill-slate-950" />
              Смотреть
            </button>
          </div>
        </div>
      </div>
    );
  };

  return (
    <div
      className={`min-h-screen bg-[#111216] px-4 pt-4 text-white ${
        dockCollapsed ? 'pb-24' : hasTimeline ? 'pb-72' : 'pb-56'
      }`}
    >
      {feedback && (
        <div className="pointer-events-none fixed left-1/2 top-3 z-40 w-[calc(100%-2rem)] max-w-lg -translate-x-1/2 rounded-2xl bg-orange-500 px-4 py-3 text-center text-sm font-extrabold text-slate-950 shadow-foxGlow">
          {feedback}
        </div>
      )}

      <div className="mx-auto max-w-lg space-y-4">
        {/* Шапка пульта */}
        <div className="flex items-center justify-between gap-3 rounded-2xl border border-cinema-border bg-cinema-surface p-3.5">
          <FoxLogo />
          <div
            className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold ${
              connected && connectedTvs > 0
                ? 'bg-emerald-500/20 text-emerald-300'
                : 'bg-amber-500/20 text-amber-300'
            }`}
          >
            <Wifi className="h-3.5 w-3.5" />
            {connected && connectedTvs > 0 ? 'ТВ на связи' : 'Поиск ТВ...'}
          </div>
        </div>

        {/* Разделы каталога на телефоне + быстрый переход на ТВ */}
        <div className="grid grid-cols-5 gap-1.5">
          {BROWSE_TABS.map((tab) => {
            const active = !query.trim() && browseTab === tab.id;
            const Icon =
              tab.id === 'home'
                ? Home
                : tab.id === 'turkish'
                  ? Sparkles
                  : tab.id === 'movies'
                    ? Film
                    : tab.id === 'horror'
                      ? Flame
                      : HardDrive;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  setQuery('');
                  setBrowseTab(tab.id);
                }}
                className={`flex flex-col items-center justify-center gap-1 rounded-2xl border py-2.5 text-[11px] font-bold transition active:scale-95 ${
                  active
                    ? 'border-orange-400 bg-orange-500 text-slate-950 shadow-foxGlow'
                    : 'border-cinema-border bg-cinema-surface text-slate-200'
                }`}
              >
                <Icon className={`h-4 w-4 ${active ? 'text-slate-950' : 'text-orange-400'}`} />
                {tab.label}
              </button>
            );
          })}
        </div>

        {/* Поиск с телефона */}
        <div className="space-y-3 rounded-2xl border border-cinema-border bg-cinema-surface p-3.5">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-5 w-5 -translate-y-1/2 text-orange-400" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Найти фильм или сериал..."
              className="w-full rounded-xl border border-cinema-border bg-cinema-bg py-3 pl-11 pr-10 text-base text-white placeholder:text-slate-500"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                aria-label="Очистить поиск"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-lg p-1.5 text-slate-400 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>

          {!query.trim() && recentSearches.length > 0 && (
            <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
              <History className="h-3.5 w-3.5 shrink-0 text-slate-400" />
              {recentSearches.slice(0, 6).map((term) => (
                <button
                  key={term}
                  type="button"
                  onClick={() => setQuery(term)}
                  className="shrink-0 rounded-lg border border-cinema-border bg-cinema-card px-2.5 py-1 text-xs font-bold text-slate-200 active:scale-95"
                >
                  {term}
                </button>
              ))}
            </div>
          )}

          {query.trim() && (
            <>
              <div className="grid grid-cols-4 gap-1.5">
                {CATEGORIES.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => setCategory(c.id)}
                    className={`rounded-xl py-2 text-xs font-bold ${
                      category === c.id
                        ? 'bg-orange-500 text-slate-950'
                        : 'bg-cinema-card text-slate-300'
                    }`}
                  >
                    {c.label}
                  </button>
                ))}
              </div>

              <button
                type="button"
                onClick={() =>
                  sendCommand(
                    { type: 'SEARCH', query: query.trim(), category },
                    `Поиск «${query.trim()}» отправлен на ТВ`
                  )
                }
                className="w-full rounded-xl border border-orange-500/40 bg-orange-500/15 py-2.5 text-sm font-bold text-orange-300 active:scale-[0.99]"
              >
                Показать этот запрос в поиске на ТВ
              </button>
            </>
          )}
        </div>

        {/* Режим поиска */}
        {query.trim() ? (
          <>
            {loadingSearch && (
              <div className="flex items-center justify-center gap-2 py-6 text-sm text-slate-400">
                <Loader2 className="h-4 w-4 animate-spin text-orange-400" />
                Ищу фильмы...
              </div>
            )}

            {!loadingSearch && results.length === 0 && (
              <div className="rounded-2xl border border-cinema-border bg-cinema-surface p-5 text-center text-sm text-slate-400">
                Ничего не нашлось — попробуйте другое название
              </div>
            )}

            {results.length > 0 && (
              <div className="space-y-3">
                {results.map((item) => (
                  <div
                    key={item.id}
                    className="flex gap-3 rounded-2xl border border-cinema-border bg-cinema-surface p-3"
                  >
                    <img
                      src={item.posterUrl}
                      alt={item.title}
                      loading="lazy"
                      onError={(e) => applyImageFallback(e.currentTarget, posterFallbackUrl(item.id))}
                      className="h-24 w-16 shrink-0 rounded-xl object-cover"
                    />
                    <div className="flex flex-1 flex-col justify-between">
                      <div>
                        <div className="line-clamp-2 text-base font-bold text-white">
                          {item.title}
                        </div>
                        <div className="text-xs text-slate-400">
                          {item.year} • {item.genres.slice(0, 2).join(', ')}
                        </div>
                      </div>

                      <div className="mt-2 flex gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            if (query.trim().length >= 2) {
                              api.addRecentSearch(query.trim()).then((r) => applyUserState(r.state)).catch(() => undefined);
                            }
                            sendCommand(
                              { type: 'OPEN_MEDIA', item, autoplay: false },
                              `Открываю «${item.title}» на ТВ`
                            );
                          }}
                          className="flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-orange-500 py-2.5 text-xs font-extrabold text-slate-950 active:scale-[0.98]"
                        >
                          <Tv className="h-4 w-4" />
                          Открыть на экране
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            if (query.trim().length >= 2) {
                              api.addRecentSearch(query.trim()).then((r) => applyUserState(r.state)).catch(() => undefined);
                            }
                            sendCommand(
                              { type: 'OPEN_MEDIA', item, autoplay: true },
                              `Включаю «${item.title}» на ТВ`
                            );
                          }}
                          className="flex items-center justify-center gap-1 rounded-xl bg-white/10 px-3 py-2.5 text-xs font-bold text-white active:scale-[0.98]"
                        >
                          <Play className="h-4 w-4" />
                          Смотреть
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </>
        ) : (
          /* Витрина с постерами как на ПК */
          <div className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-sm font-extrabold text-slate-200">
                Раздел: {activeTabMeta.label}
              </div>
              <div className="flex items-center gap-1.5">
                {(browseTab === 'home' || browseTab === 'movies') && (
                  <button
                    type="button"
                    disabled={pickingRandom}
                    onClick={handleRandomPickOnTv}
                    className="inline-flex items-center gap-1 rounded-xl bg-gradient-to-r from-amber-400 to-orange-500 px-3 py-1.5 text-xs font-extrabold text-slate-950 active:scale-95 disabled:opacity-60"
                  >
                    {pickingRandom ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Dices className="h-3.5 w-3.5" />
                    )}
                    Случайный
                  </button>
                )}
                <button
                  type="button"
                  onClick={() =>
                    sendCommand({ type: 'NAVIGATE', path: activeTabMeta.tvPath }, activeTabMeta.tvNotice)
                  }
                  className="inline-flex items-center gap-1.5 rounded-xl border border-orange-500/35 bg-orange-500/10 px-3 py-1.5 text-xs font-bold text-orange-300 active:scale-95"
                >
                  <Tv className="h-3.5 w-3.5" />
                  На ТВ
                </button>
              </div>
            </div>

            {browseTab === 'turkish' && (
              <div className="grid grid-cols-3 gap-1.5">
                {(
                  [
                    { id: 'new', label: 'Новинки' },
                    { id: 'popular', label: 'Популярные' },
                    { id: 'rare', label: 'С сайтов' },
                  ] as const
                ).map((sub) => (
                  <button
                    key={sub.id}
                    type="button"
                    onClick={() => setTurkishSubTab(sub.id)}
                    className={`rounded-xl py-2 text-xs font-bold ${
                      turkishSubTab === sub.id
                        ? 'bg-orange-500 text-slate-950'
                        : 'bg-cinema-surface text-slate-300'
                    }`}
                  >
                    {sub.label}
                  </button>
                ))}
              </div>
            )}

            {browseTab === 'movies' && (
              <div className="grid grid-cols-3 gap-1.5">
                {(
                  [
                    { id: 'popular', label: 'Популярные' },
                    { id: 'new', label: 'Новинки' },
                    { id: 'rating', label: 'Топ рейтинга' },
                  ] as const
                ).map((sub) => (
                  <button
                    key={sub.id}
                    type="button"
                    onClick={() => setMoviesSort(sub.id)}
                    className={`rounded-xl py-2 text-xs font-bold ${
                      moviesSort === sub.id
                        ? 'bg-orange-500 text-slate-950'
                        : 'bg-cinema-surface text-slate-300'
                    }`}
                  >
                    {sub.label}
                  </button>
                ))}
              </div>
            )}

            {/* Советую посмотреть на Главной */}
            {browseTab === 'home' && recommendationsList.length > 0 && (
              <section className="space-y-2.5">
                <h2 className="flex items-center gap-1.5 text-base font-extrabold text-white">
                  <Gift className="h-4 w-4 text-rose-400" />
                  Советую посмотреть 💌
                </h2>
                <div className="grid grid-cols-2 gap-3">
                  {recommendationsList.slice(0, 6).map((rec) =>
                    renderPosterCard(rec.item, undefined, rec.note)
                  )}
                </div>
              </section>
            )}

            {/* Продолжить просмотр на Главной */}
            {browseTab === 'home' && continueList.length > 0 && (
              <section className="space-y-2.5">
                <h2 className="text-base font-extrabold text-white">Продолжить просмотр</h2>
                <div className="grid grid-cols-2 gap-3">
                  {continueList.slice(0, 4).map((entry) =>
                    renderPosterCard(
                      entry.item,
                      entry.item.type === 'tv' && entry.episode
                        ? `С${entry.season || 1} Е${entry.episode}`
                        : entry.progressPercent > 0
                          ? `${Math.round(entry.progressPercent)}%`
                          : undefined
                    )
                  )}
                </div>
              </section>
            )}

            {/* Избранное на Главной */}
            {browseTab === 'home' && favoritesList.length > 0 && (
              <section className="space-y-2.5">
                <h2 className="flex items-center gap-1.5 text-base font-extrabold text-white">
                  <Heart className="h-4 w-4 fill-rose-400 text-rose-400" />
                  Избранное
                </h2>
                <div className="grid grid-cols-2 gap-3">
                  {favoritesList.slice(0, 6).map((item) => renderPosterCard(item))}
                </div>
              </section>
            )}

            {/* Посмотреть позже на Главной */}
            {browseTab === 'home' && watchLaterList.length > 0 && (
              <section className="space-y-2.5">
                <h2 className="flex items-center gap-1.5 text-base font-extrabold text-white">
                  <Clock className="h-4 w-4 text-orange-400" />
                  Посмотреть позже
                </h2>
                <div className="grid grid-cols-2 gap-3">
                  {watchLaterList.slice(0, 6).map((item) => renderPosterCard(item))}
                </div>
              </section>
            )}

            {loadingBrowse ? (
              <div className="grid grid-cols-2 gap-3">
                {Array.from({ length: 4 }).map((_, idx) => (
                  <div
                    key={idx}
                    className="aspect-[2/3] animate-pulse rounded-2xl bg-cinema-surface"
                  />
                ))}
              </div>
            ) : (
              browseSections.map((section) => (
                <section key={section.title} className="space-y-2.5">
                  <h2 className="text-base font-extrabold text-white">{section.title}</h2>
                  {section.items.length === 0 ? (
                    <div className="rounded-2xl border border-cinema-border bg-cinema-surface p-4 text-center text-xs text-slate-400">
                      Положите видеофайлы в папку library на ПК — и они появятся здесь
                    </div>
                  ) : (
                    <div className="grid grid-cols-2 gap-3">
                      {section.items.map((item) => renderPosterCard(item))}
                    </div>
                  )}
                </section>
              ))
            )}
          </div>
        )}
      </div>

      {/* Закреплённый пульт управления плеером — всегда под пальцем */}
      <div className="fixed inset-x-0 bottom-0 z-30 border-t border-cinema-border bg-[#15171F]/95 px-4 pt-2.5 pb-[max(0.85rem,env(safe-area-inset-bottom))] shadow-[0_-10px_30px_rgba(0,0,0,0.6)] backdrop-blur-lg">
        <div className="mx-auto max-w-lg space-y-2.5">
          {/* Заголовок пульта + Серии + Плеер + Качество + Свернуть */}
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setDockCollapsed((prev) => !prev)}
              className="flex min-w-0 flex-1 items-center gap-2 text-left"
            >
              <span
                className={`h-2 w-2 shrink-0 rounded-full ${
                  playerState.active
                    ? 'bg-orange-400'
                    : playerState.onDetailsPage
                      ? 'bg-amber-300'
                      : 'bg-slate-500'
                }`}
              />
              <span className="truncate text-xs font-bold text-slate-300">
                {hasActiveMedia && playerState.title
                  ? `${playerState.title}${
                      isSeries ? ` • С${currentSeason} Е${currentEpisode}` : ''
                    }`
                  : 'Пульт управления'}
              </span>
            </button>

            <div className="flex shrink-0 items-center gap-1.5">
              {isSeries && !dockCollapsed && (
                <button
                  type="button"
                  onClick={() =>
                    setDockPanel((prev) => (prev === 'episodes' ? 'none' : 'episodes'))
                  }
                  className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-bold transition ${
                    dockPanel === 'episodes'
                      ? 'bg-orange-500 text-slate-950'
                      : 'bg-cinema-card text-orange-300 ring-1 ring-orange-500/35'
                  }`}
                >
                  <ListVideo className="h-3.5 w-3.5" />
                  С{currentSeason} Е{currentEpisode}
                </button>
              )}

              {hasSources && !dockCollapsed && (
                <button
                  type="button"
                  onClick={() =>
                    setDockPanel((prev) => (prev === 'sources' ? 'none' : 'sources'))
                  }
                  className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-bold transition ${
                    dockPanel === 'sources'
                      ? 'bg-orange-500 text-slate-950'
                      : 'bg-cinema-card text-slate-200 ring-1 ring-white/10'
                  }`}
                >
                  <Layers
                    className={`h-3.5 w-3.5 ${
                      dockPanel === 'sources' ? 'text-slate-950' : 'text-orange-400'
                    }`}
                  />
                  Плеер{playerState.sources.length > 1 ? ` (${playerState.sources.length})` : ''}
                </button>
              )}

              {hasQualities && !dockCollapsed && (
                <button
                  type="button"
                  onClick={() =>
                    setDockPanel((prev) => (prev === 'quality' ? 'none' : 'quality'))
                  }
                  className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-bold transition ${
                    dockPanel === 'quality'
                      ? 'bg-orange-500 text-slate-950'
                      : 'bg-cinema-card text-orange-300 ring-1 ring-orange-500/30'
                  }`}
                >
                  <Settings2 className="h-3.5 w-3.5" />
                  {currentQualityLabel}
                </button>
              )}

              {playerState.active && !dockCollapsed && (
                <button
                  type="button"
                  onClick={() =>
                    setDockPanel((prev) => (prev === 'sleep' ? 'none' : 'sleep'))
                  }
                  aria-label="Таймер сна"
                  className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-bold transition ${
                    dockPanel === 'sleep'
                      ? 'bg-orange-500 text-slate-950'
                      : playerState.sleepTimerMode && playerState.sleepTimerMode !== 'off'
                        ? 'bg-indigo-500/30 text-indigo-200 ring-1 ring-indigo-400/50'
                        : 'bg-cinema-card text-slate-200 ring-1 ring-white/10'
                  }`}
                >
                  <Moon className="h-3.5 w-3.5" />
                  {playerState.sleepTimerMode === 'minutes' && sleepLeftMins > 0
                    ? `${sleepLeftMins}м`
                    : playerState.sleepTimerMode === 'episode'
                      ? 'Конец'
                      : null}
                </button>
              )}

              {!dockCollapsed && (
                <button
                  type="button"
                  onClick={() =>
                    setDockPanel((prev) => (prev === 'volume' ? 'none' : 'volume'))
                  }
                  aria-label="Громкость"
                  className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-bold transition ${
                    dockPanel === 'volume'
                      ? 'bg-orange-500 text-slate-950'
                      : playerState.isMuted
                        ? 'bg-rose-500/20 text-rose-300 ring-1 ring-rose-400/40'
                        : 'bg-cinema-card text-slate-200 ring-1 ring-white/10'
                  }`}
                >
                  {playerState.isMuted || displayedVolume === 0 ? (
                    <VolumeX className="h-3.5 w-3.5" />
                  ) : (
                    <Volume2
                      className={`h-3.5 w-3.5 ${
                        dockPanel === 'volume' ? 'text-slate-950' : 'text-orange-400'
                      }`}
                    />
                  )}
                </button>
              )}

              <button
                type="button"
                onClick={() => setDockCollapsed((prev) => !prev)}
                aria-label={dockCollapsed ? 'Развернуть пульт' : 'Свернуть пульт'}
                className="inline-flex items-center gap-1 rounded-lg bg-cinema-card px-2 py-1 text-xs font-bold text-slate-300"
              >
                {dockCollapsed ? (
                  <>
                    <ChevronUp className="h-4 w-4 text-orange-400" />
                    Пульт
                  </>
                ) : (
                  <ChevronDown className="h-4 w-4 text-slate-400" />
                )}
              </button>
            </div>
          </div>

          {!dockCollapsed && (
            <>
              {/* Выпадающий выбор сезона и серии для сериалов */}
              {isSeries && dockPanel === 'episodes' && (
                <div className="space-y-2.5 rounded-xl border border-orange-500/30 bg-black/55 p-2.5">
                  <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
                    <span className="shrink-0 text-[11px] font-bold text-slate-400">Сезон:</span>
                    {Array.from({ length: totalSeasons }, (_, idx) => idx + 1).map((s) => (
                      <button
                        key={s}
                        type="button"
                        onClick={() => {
                          const nextEp = s === currentSeason ? currentEpisode : 1;
                          control(
                            'setEpisode',
                            `Сезон ${s}, серия ${nextEp}`,
                            undefined,
                            { season: s, episode: nextEp }
                          );
                        }}
                        className={`shrink-0 rounded-lg px-2.5 py-1 text-xs font-extrabold transition active:scale-95 ${
                          s === currentSeason
                            ? 'bg-orange-500 text-slate-950'
                            : 'bg-cinema-card text-slate-200'
                        }`}
                      >
                        {s}
                      </button>
                    ))}
                    {totalSeasons < 50 && (
                      <button
                        type="button"
                        onClick={() => {
                          const nextS = Math.min(50, totalSeasons + 1);
                          control(
                            'setEpisode',
                            `Сезон ${nextS}, серия 1`,
                            undefined,
                            { season: nextS, episode: 1 }
                          );
                        }}
                        className="shrink-0 rounded-lg bg-cinema-card px-2.5 py-1 text-xs font-extrabold text-orange-300 active:scale-95"
                      >
                        +1
                      </button>
                    )}
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-[11px] font-bold text-slate-400">
                      <span>Серия (Сезон {currentSeason}):</span>
                      <div className="flex items-center gap-1">
                        {currentEpisode > 5 && (
                          <button
                            type="button"
                            onClick={() =>
                              control(
                                'setEpisode',
                                `С${currentSeason} Е${Math.max(1, currentEpisode - 5)}`,
                                undefined,
                                { season: currentSeason, episode: Math.max(1, currentEpisode - 5) }
                              )
                            }
                            className="rounded-md bg-cinema-card px-2 py-0.5 text-[11px] text-slate-200 active:scale-95"
                          >
                            −5
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() =>
                            control(
                              'setEpisode',
                              `С${currentSeason} Е${currentEpisode + 5}`,
                              undefined,
                              { season: currentSeason, episode: currentEpisode + 5 }
                            )
                          }
                          className="rounded-md bg-cinema-card px-2 py-0.5 text-[11px] text-orange-300 active:scale-95"
                        >
                          +5
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-5 gap-1.5">
                      {episodeChoices.map((ep) => (
                        <button
                          key={ep}
                          type="button"
                          onClick={() => {
                            control(
                              'setEpisode',
                              `С${currentSeason} Е${ep}`,
                              undefined,
                              { season: currentSeason, episode: ep }
                            );
                            setDockPanel('none');
                          }}
                          className={`rounded-lg py-1.5 text-xs font-extrabold transition active:scale-95 ${
                            ep === currentEpisode
                              ? 'bg-orange-500 text-slate-950 shadow-foxGlow'
                              : 'bg-cinema-card text-slate-200'
                          }`}
                        >
                          {ep}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {/* Выпадающий список источников/плееров */}
              {hasSources && dockPanel === 'sources' && (
                <div className="max-h-48 space-y-1.5 overflow-y-auto rounded-xl border border-white/15 bg-black/55 p-2">
                  {playerState.sources.map((src) => {
                    const active = src.id === playerState.activeSourceId;
                    return (
                      <button
                        key={src.id}
                        type="button"
                        onClick={() => {
                          control('selectSource', `Плеер: ${src.label}`, src.id);
                          setDockPanel('none');
                        }}
                        className={`flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-left transition active:scale-[0.99] ${
                          active
                            ? 'bg-orange-500 text-slate-950'
                            : 'bg-cinema-card text-slate-100'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="truncate text-xs font-extrabold">{src.label}</div>
                          {src.translation && (
                            <div
                              className={`truncate text-[10px] font-semibold ${
                                active ? 'text-slate-900/80' : 'text-slate-400'
                              }`}
                            >
                              {src.translation}
                            </div>
                          )}
                        </div>
                        {src.isTrailer && (
                          <span
                            className={`shrink-0 rounded-md px-1.5 py-0.5 text-[10px] font-extrabold ${
                              active
                                ? 'bg-black/20 text-slate-950'
                                : 'bg-orange-500/20 text-orange-300'
                            }`}
                          >
                            Трейлер
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}

              {/* Выпадающая панель громкости и «Без звука» */}
              {dockPanel === 'volume' && (
                <div className="space-y-2 rounded-xl border border-orange-500/30 bg-black/55 p-2.5">
                  {hasVolumeSlider ? (
                    <>
                      <div className="flex items-center gap-2.5">
                        <button
                          type="button"
                          onClick={() =>
                            control(
                              'toggleMute',
                              playerState.isMuted ? 'Звук включён' : 'Без звука'
                            )
                          }
                          className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg transition active:scale-95 ${
                            playerState.isMuted || displayedVolume === 0
                              ? 'bg-rose-500 text-white'
                              : 'bg-cinema-card text-orange-400'
                          }`}
                        >
                          {playerState.isMuted || displayedVolume === 0 ? (
                            <VolumeX className="h-4 w-4" />
                          ) : (
                            <Volume2 className="h-4 w-4" />
                          )}
                        </button>
                        <input
                          type="range"
                          min={0}
                          max={100}
                          value={displayedVolume}
                          onChange={(e) => {
                            const v = Number(e.target.value);
                            setVolumeDraft(v);
                            const now = Date.now();
                            if (now - lastVolumeSentAtRef.current >= 110) {
                              lastVolumeSentAtRef.current = now;
                              control('setVolume', undefined, v);
                            }
                          }}
                          onPointerUp={commitVolume}
                          onTouchEnd={commitVolume}
                          onMouseUp={commitVolume}
                          className="h-2.5 flex-1 cursor-pointer accent-orange-500"
                        />
                        <span className="w-10 text-right font-mono text-xs font-bold text-orange-300">
                          {displayedVolume}%
                        </span>
                      </div>
                      <div className="grid grid-cols-3 gap-1.5">
                        <button
                          type="button"
                          onClick={() => control('volumeStep', 'Тише', -10)}
                          className="flex items-center justify-center gap-1 rounded-lg bg-cinema-card py-1.5 text-xs font-bold text-slate-200 active:scale-95"
                        >
                          <Volume1 className="h-3.5 w-3.5 text-orange-400" />
                          −10%
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            control(
                              'toggleMute',
                              playerState.isMuted ? 'Звук включён' : 'Без звука'
                            )
                          }
                          className="rounded-lg bg-cinema-card py-1.5 text-xs font-bold text-slate-200 active:scale-95"
                        >
                          {playerState.isMuted ? 'Вкл. звук' : 'Без звука'}
                        </button>
                        <button
                          type="button"
                          onClick={() => control('volumeStep', 'Громче', 10)}
                          className="flex items-center justify-center gap-1 rounded-lg bg-cinema-card py-1.5 text-xs font-bold text-slate-200 active:scale-95"
                        >
                          <Volume2 className="h-3.5 w-3.5 text-orange-400" />
                          +10%
                        </button>
                      </div>
                    </>
                  ) : (
                    <div className="space-y-1.5">
                      <div className="text-[11px] font-bold text-slate-400">
                        Громкость телевизора / ПК:
                      </div>
                      <div className="grid grid-cols-3 gap-2">
                        <button
                          type="button"
                          onClick={() => control('volumeStep', 'Тише', -10)}
                          className="flex items-center justify-center gap-1.5 rounded-xl bg-cinema-card py-2.5 text-xs font-extrabold text-slate-100 active:scale-95"
                        >
                          <Volume1 className="h-4 w-4 text-orange-400" />
                          Тише −
                        </button>
                        <button
                          type="button"
                          onClick={() => control('toggleMute', 'Без звука')}
                          className="flex items-center justify-center gap-1.5 rounded-xl bg-cinema-card py-2.5 text-xs font-extrabold text-slate-100 active:scale-95"
                        >
                          <VolumeX className="h-4 w-4 text-rose-400" />
                          Без звука
                        </button>
                        <button
                          type="button"
                          onClick={() => control('volumeStep', 'Громче', 10)}
                          className="flex items-center justify-center gap-1.5 rounded-xl bg-cinema-card py-2.5 text-xs font-extrabold text-slate-100 active:scale-95"
                        >
                          <Volume2 className="h-4 w-4 text-orange-400" />
                          Громче +
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Выпадающая панель таймера сна */}
              {playerState.active && dockPanel === 'sleep' && (
                <div className="space-y-2 rounded-xl border border-indigo-400/35 bg-black/55 p-2.5">
                  <div className="text-[11px] font-bold text-indigo-200">
                    🌙 Таймер сна (поставит видео на паузу и сохранит минуту):
                  </div>
                  <div className="grid grid-cols-5 gap-1.5">
                    {[
                      { val: 0, label: 'Выкл' },
                      { val: 30, label: '30м' },
                      { val: 60, label: '60м' },
                      { val: 90, label: '90м' },
                      { val: 'episode', label: 'Конец' },
                    ].map((opt) => (
                      <button
                        key={String(opt.val)}
                        type="button"
                        onClick={() => {
                          control(
                            'setSleepTimer',
                            opt.val === 0
                              ? 'Таймер сна выключен'
                              : opt.val === 'episode'
                                ? 'Сон: до конца серии'
                                : `Таймер сна: ${opt.val} мин`,
                            opt.val
                          );
                          setDockPanel('none');
                        }}
                        className="rounded-lg bg-cinema-card py-2 text-xs font-extrabold text-slate-100 active:scale-95"
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Выпадающий выбор качества (Rutube / HLS) */}
              {hasQualities && dockPanel === 'quality' && (
                <div className="flex items-center gap-1.5 overflow-x-auto rounded-xl border border-orange-500/30 bg-black/45 p-1.5">
                  {playerState.qualities.map((q) => {
                    const active = q.id === playerState.currentQuality;
                    return (
                      <button
                        key={q.id}
                        type="button"
                        onClick={() => {
                          control('setQuality', `Качество: ${q.label}`, q.id);
                          setDockPanel('none');
                        }}
                        className={`shrink-0 rounded-lg px-3 py-1.5 text-xs font-extrabold transition active:scale-95 ${
                          active
                            ? 'bg-orange-500 text-slate-950'
                            : 'bg-cinema-card text-slate-200'
                        }`}
                      >
                        {q.label}
                      </button>
                    );
                  })}
                </div>
              )}

              {/* Живой слайдер перемотки */}
              {hasTimeline && (
                <div className="space-y-1">
                  <input
                    type="range"
                    min={0}
                    max={Math.max(1, Math.floor(playerState.duration))}
                    value={Math.min(
                      Math.floor(playerState.duration),
                      Math.max(0, Math.floor(displayedTime))
                    )}
                    onChange={(e) => {
                      const val = Number(e.target.value);
                      scrubTimeRef.current = val;
                      setScrubTime(val);
                    }}
                    onPointerUp={commitScrub}
                    onTouchEnd={commitScrub}
                    onMouseUp={commitScrub}
                    className="h-2.5 w-full cursor-pointer accent-orange-500"
                  />
                  <div className="flex items-center justify-between font-mono text-[11px] font-bold text-slate-400">
                    <span>{formatTime(displayedTime)}</span>
                    <span>{formatTime(playerState.duration)}</span>
                  </div>
                </div>
              )}

              {/* Главные кнопки воспроизведения и перемотки +-10с */}
              {playerState.active ? (
                <div className="grid grid-cols-4 gap-2">
                  <button
                    type="button"
                    onClick={() => control('seekBy', '−10 сек', -10)}
                    className="flex flex-col items-center justify-center gap-0.5 rounded-xl bg-cinema-card py-2.5 text-[11px] font-bold text-slate-100 ring-1 ring-white/10 active:scale-95"
                  >
                    <RotateCcw className="h-4 w-4 text-orange-400" />
                    −10с
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      control('togglePlay', playerState.isPlaying ? 'Пауза' : 'Воспроизведение')
                    }
                    className="flex flex-col items-center justify-center gap-0.5 rounded-xl bg-orange-500 py-2.5 text-[11px] font-extrabold text-slate-950 shadow-foxGlow active:scale-95"
                  >
                    {playerState.isPlaying ? (
                      <>
                        <Pause className="h-4 w-4 fill-slate-950" />
                        Пауза
                      </>
                    ) : (
                      <>
                        <Play className="h-4 w-4 fill-slate-950" />
                        Плей
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => control('seekBy', '+10 сек', 10)}
                    className="flex flex-col items-center justify-center gap-0.5 rounded-xl bg-cinema-card py-2.5 text-[11px] font-bold text-slate-100 ring-1 ring-white/10 active:scale-95"
                  >
                    <RotateCw className="h-4 w-4 text-orange-400" />
                    +10с
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      control(
                        'fullscreen',
                        playerState.isFullscreen ? 'Обычный экран' : 'Полный экран'
                      )
                    }
                    className="flex flex-col items-center justify-center gap-0.5 rounded-xl bg-cinema-card py-2.5 text-[11px] font-bold text-white ring-1 ring-white/10 active:scale-95"
                  >
                    {playerState.isFullscreen ? (
                      <>
                        <Minimize className="h-4 w-4 text-orange-400" />
                        Свернуть
                      </>
                    ) : (
                      <>
                        <Maximize className="h-4 w-4 text-orange-400" />
                        Экран
                      </>
                    )}
                  </button>
                </div>
              ) : playerState.onDetailsPage ? (
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => control('togglePlay', 'Включаю на ТВ')}
                    className="flex items-center justify-center gap-2 rounded-xl bg-orange-500 py-3 text-sm font-extrabold text-slate-950 shadow-foxGlow active:scale-[0.98]"
                  >
                    <Play className="h-4 w-4 fill-slate-950" />
                    Включить на ТВ
                  </button>
                  <button
                    type="button"
                    onClick={() => control('fullscreen', 'Полный экран')}
                    className="flex items-center justify-center gap-2 rounded-xl bg-cinema-card py-3 text-sm font-bold text-white ring-1 ring-white/10 active:scale-[0.98]"
                  >
                    <Maximize className="h-4 w-4 text-orange-400" />
                    Полный экран
                  </button>
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => control('back', 'Назад')}
                    className="flex items-center justify-center gap-2 rounded-xl bg-cinema-card py-3 text-sm font-bold text-slate-200 ring-1 ring-white/10 active:scale-[0.98]"
                  >
                    <ArrowLeft className="h-4 w-4 text-orange-400" />
                    Назад на ТВ
                  </button>
                  <button
                    type="button"
                    onClick={() => control('fullscreen', 'Полный экран')}
                    className="flex items-center justify-center gap-2 rounded-xl bg-cinema-card py-3 text-sm font-bold text-white ring-1 ring-white/10 active:scale-[0.98]"
                  >
                    <Maximize className="h-4 w-4 text-orange-400" />
                    Полный экран
                  </button>
                </div>
              )}

              {/* Назад + (для сериалов) Пред. серия / След. серия */}
              {hasActiveMedia &&
                (isMovie ? (
                  <button
                    type="button"
                    onClick={() => control('back', 'Назад')}
                    className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-cinema-card/90 py-2.5 text-xs font-bold text-slate-200 active:scale-95"
                  >
                    <ArrowLeft className="h-4 w-4" />
                    Назад
                  </button>
                ) : (
                  <div className="grid grid-cols-3 gap-2">
                    <button
                      type="button"
                      onClick={() => control('back', 'Назад')}
                      className="flex items-center justify-center gap-1.5 rounded-xl bg-cinema-card/90 py-2.5 text-xs font-bold text-slate-200 active:scale-95"
                    >
                      <ArrowLeft className="h-4 w-4" />
                      Назад
                    </button>
                    <button
                      type="button"
                      disabled={isSeries && currentEpisode <= 1}
                      onClick={() => control('prevEpisode', 'Предыдущая серия')}
                      className="flex items-center justify-center gap-1.5 rounded-xl bg-cinema-card/90 py-2.5 text-xs font-bold text-slate-200 active:scale-95 disabled:opacity-40"
                    >
                      <SkipBack className="h-4 w-4" />
                      Пред. серия
                    </button>
                    <button
                      type="button"
                      onClick={() => control('nextEpisode', 'Следующая серия')}
                      className="flex items-center justify-center gap-1.5 rounded-xl bg-cinema-card/90 py-2.5 text-xs font-bold text-slate-200 active:scale-95"
                    >
                      <SkipForward className="h-4 w-4" />
                      След. серия
                    </button>
                  </div>
                ))}
            </>
          )}
        </div>
      </div>
    </div>
  );
};
