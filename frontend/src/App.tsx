import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { api, createWsUrl, rememberClientItem } from './api/client';
import { Sidebar } from './components/Sidebar';
import { VideoPlayer } from './components/VideoPlayer';
import { useKeyboardNav } from './hooks/useKeyboardNav';
import { DetailsPage } from './pages/DetailsPage';
import { HomePage } from './pages/HomePage';
import { HorrorPage } from './pages/HorrorPage';
import { LocalLibraryPage } from './pages/LocalLibraryPage';
import { MoviesPage } from './pages/MoviesPage';
import { RemotePage } from './pages/RemotePage';
import { SearchPage } from './pages/SearchPage';
import { SettingsPage } from './pages/SettingsPage';
import { TurkishPage } from './pages/TurkishPage';
import {
  MediaItem,
  RemoteCommand,
  RemoteControlAction,
  RemotePlayerState,
  StreamSource,
  UserDataState,
  UserSettings,
} from './types';

const INACTIVE_PLAYER_STATE: RemotePlayerState = {
  active: false,
  isPlaying: false,
  isFullscreen: false,
  currentTime: 0,
  duration: 0,
  canSeek: false,
  qualities: [],
  sources: [],
};

interface ActivePlayback {
  item: MediaItem;
  sources: StreamSource[];
  activeSourceId?: string;
  season: number;
  episode: number;
  sourcesEpisodeKey: string;
  iframeReloadKey: number;
  initialTimeSeconds: number;
}

export interface RemoteCommandPacket {
  action: RemoteControlAction;
  value?: number | string;
  season?: number;
  episode?: number;
  seq: number;
}

const TvShell: React.FC = () => {
  const navigate = useNavigate();
  const location = useLocation();

  const [userState, setUserState] = useState<UserDataState>({
    favorites: [],
    watchLater: [],
    history: [],
  });
  const [mockMode, setMockMode] = useState(true);
  const [connectedRemotes, setConnectedRemotes] = useState(0);
  const [toast, setToast] = useState<string | null>(null);
  const [searchSeed, setSearchSeed] = useState<{
    query: string;
    category: 'all' | 'turkish' | 'movie' | 'horror';
    seq: number;
  }>({ query: '', category: 'all', seq: 0 });

  const [playback, setPlayback] = useState<ActivePlayback | null>(null);
  const [isSwitchingEpisode, setIsSwitchingEpisode] = useState(false);
  const [remoteAction, setRemoteAction] = useState<RemoteCommandPacket | null>(null);
  const [detailsRemoteAction, setDetailsRemoteAction] = useState<RemoteCommandPacket | null>(null);

  const tvWsRef = useRef<WebSocket | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const playbackRef = useRef<ActivePlayback | null>(null);
  const pathnameRef = useRef<string>(location.pathname);
  const lastDetailsStateRef = useRef<RemotePlayerState | null>(null);
  const episodeSwitchSeqRef = useRef<number>(0);

  // Применяем выбранный размер шрифта к корневому <html>
  useEffect(() => {
    const scale = userState.settings?.uiScale || 'normal';
    if (scale === 'normal') {
      delete document.documentElement.dataset.uiScale;
    } else {
      document.documentElement.dataset.uiScale = scale;
    }
  }, [userState.settings?.uiScale]);

  const sendPlayerState = useCallback((state: RemotePlayerState) => {
    const ws = tvWsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: 'PLAYER_STATE', state }));
    }
  }, []);

  const handleReportDetailsState = useCallback(
    (state: RemotePlayerState | null) => {
      lastDetailsStateRef.current = state;
      if (!playbackRef.current) {
        sendPlayerState(state || INACTIVE_PLAYER_STATE);
      }
    },
    [sendPlayerState]
  );

  useEffect(() => {
    playbackRef.current = playback;
    if (!playback) {
      sendPlayerState(lastDetailsStateRef.current || INACTIVE_PLAYER_STATE);
    }
  }, [playback, sendPlayerState]);

  useEffect(() => {
    pathnameRef.current = location.pathname;
    const ws = tvWsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: 'TV_STATE', path: location.pathname }));
    }
    if (!location.pathname.startsWith('/media/')) {
      lastDetailsStateRef.current = null;
      if (!playbackRef.current) {
        sendPlayerState(INACTIVE_PLAYER_STATE);
      }
    }
  }, [location.pathname, sendPlayerState]);

  const showToast = useCallback((text: string) => {
    setToast(text);
    if (toastTimerRef.current) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null);
      toastTimerRef.current = null;
    }, 3200);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  useKeyboardNav({
    disabled: Boolean(playback),
    onBack: () => {
      if (location.pathname !== '/') {
        navigate(-1);
      }
    },
  });

  useEffect(() => {
    api
      .getUserState()
      .then(setUserState)
      .catch(() => undefined);
    api
      .getRemoteInfo()
      .then((info) => {
        setMockMode(info.mockMode);
        setConnectedRemotes(info.connectedRemotes);
      })
      .catch(() => undefined);
  }, []);

  // Подключение ТВ-экрана к WebSocket для команд с телефона
  useEffect(() => {
    let active = true;
    let ws: WebSocket | null = null;
    let reconnectTimer: number | null = null;

    const connect = () => {
      if (!active) return;
      ws = new WebSocket(createWsUrl());
      tvWsRef.current = ws;

      ws.onopen = () => {
        ws?.send(JSON.stringify({ type: 'REGISTER', role: 'tv', deviceName: 'Экран ТВ' }));
        ws?.send(JSON.stringify({ type: 'TV_STATE', path: pathnameRef.current }));
        if (!playbackRef.current) {
          ws?.send(
            JSON.stringify({
              type: 'PLAYER_STATE',
              state: lastDetailsStateRef.current || INACTIVE_PLAYER_STATE,
            })
          );
        }
      };

      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data) as RemoteCommand;
          if (msg.type === 'PRESENCE') {
            setConnectedRemotes(msg.connectedRemotes);
          } else if (msg.type === 'USER_STATE_UPDATED') {
            setUserState(msg.state);
          } else if (msg.type === 'OPEN_MEDIA') {
            rememberClientItem(msg.item);
            setPlayback(null);
            showToast(`С телефона открыт: ${msg.item.title}`);
            navigate(
              `/media/${encodeURIComponent(msg.item.id)}${
                msg.autoplay ? `?autoplay=1&t=${Date.now()}` : ''
              }`
            );
          } else if (msg.type === 'SEARCH') {
            setPlayback(null);
            setSearchSeed((prev) => ({
              query: msg.query,
              category: msg.category || 'all',
              seq: prev.seq + 1,
            }));
            showToast(`Поиск с телефона: «${msg.query}»`);
            navigate('/search');
          } else if (msg.type === 'NAVIGATE') {
            setPlayback(null);
            navigate(msg.path);
          } else if (msg.type === 'PLAYER_CONTROL') {
            if (playbackRef.current) {
              setRemoteAction((prev) => ({
                action: msg.action,
                value: msg.value,
                season: msg.season,
                episode: msg.episode,
                seq: (prev?.seq || 0) + 1,
              }));
            } else if (msg.action === 'back') {
              if (pathnameRef.current !== '/') {
                navigate(-1);
              }
            } else if (msg.action === 'fullscreen') {
              api.sendHostAction('toggleBrowserFullscreen').catch(() => undefined);
            } else if (msg.action === 'toggleMute') {
              api.sendHostAction('volumeMute').catch(() => undefined);
            } else if (msg.action === 'volumeStep') {
              const delta = Number(msg.value || 0);
              api
                .sendHostAction(delta >= 0 ? 'volumeUp' : 'volumeDown')
                .catch(() => undefined);
            } else if (
              pathnameRef.current.startsWith('/media/') &&
              (msg.action === 'togglePlay' ||
                msg.action === 'selectSource' ||
                msg.action === 'setEpisode' ||
                msg.action === 'nextEpisode' ||
                msg.action === 'prevEpisode')
            ) {
              setDetailsRemoteAction((prev) => ({
                action: msg.action,
                value: msg.value,
                season: msg.season,
                episode: msg.episode,
                seq: (prev?.seq || 0) + 1,
              }));
            }
          }
        } catch {
          // Игнорируем некорректный пакет
        }
      };

      ws.onclose = () => {
        if (active) {
          reconnectTimer = window.setTimeout(connect, 2500);
        }
      };
    };

    connect();
    return () => {
      active = false;
      if (reconnectTimer) window.clearTimeout(reconnectTimer);
      ws?.close();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [navigate, showToast]);

  const handleOpenItem = useCallback(
    (item: MediaItem, autoplay = false) => {
      rememberClientItem(item);
      navigate(`/media/${encodeURIComponent(item.id)}${autoplay ? '?autoplay=1' : ''}`);
    },
    [navigate]
  );

  const handleToggleFavorite = useCallback((item: MediaItem) => {
    api
      .toggleFavorite(item)
      .then((res) => setUserState(res.state))
      .catch(() => undefined);
  }, []);

  const handleToggleWatchLater = useCallback((item: MediaItem) => {
    api
      .toggleWatchLater(item)
      .then((res) => setUserState(res.state))
      .catch(() => undefined);
  }, []);

  const handleSaveSeriesTrack = useCallback(
    (item: MediaItem, season: number, episode: number) => {
      api
        .saveProgress({ item, season, episode })
        .then((res) => setUserState(res.state))
        .catch(() => undefined);
    },
    []
  );

  const handleRemoveProgress = useCallback((mediaId: string) => {
    api
      .removeProgress(mediaId)
      .then((res) => setUserState(res.state))
      .catch(() => undefined);
  }, []);

  const handleSaveRecommendation = useCallback(
    (item: MediaItem, note: string) => {
      api
        .saveRecommendation(item, note)
        .then((res) => {
          setUserState(res.state);
          showToast(`Добавлено в «Советую посмотреть»: ${item.title}`);
        })
        .catch(() => undefined);
    },
    [showToast]
  );

  const handleRemoveRecommendation = useCallback((mediaId: string) => {
    api
      .removeRecommendation(mediaId)
      .then((res) => setUserState(res.state))
      .catch(() => undefined);
  }, []);

  const handleUpdateSettings = useCallback((patch: Partial<UserSettings>) => {
    api
      .updateSettings(patch)
      .then((res) => setUserState(res.state))
      .catch(() => undefined);
  }, []);

  const handleAddRecentSearch = useCallback((query: string) => {
    api
      .addRecentSearch(query)
      .then((res) => setUserState(res.state))
      .catch(() => undefined);
  }, []);

  const handleClearRecentSearches = useCallback(() => {
    api
      .clearRecentSearches()
      .then((res) => setUserState(res.state))
      .catch(() => undefined);
  }, []);

  const handleChangeEpisodeInPlayer = useCallback(
    async (season: number, episode: number) => {
      const current = playbackRef.current;
      if (!current) return;
      const reqSeq = ++episodeSwitchSeqRef.current;
      setIsSwitchingEpisode(true);

      try {
        const res = await api.resolveStreams(current.item, season, episode);
        if (episodeSwitchSeqRef.current !== reqSeq) return;

        setPlayback((prev) => {
          if (!prev || prev.item.id !== current.item.id) return prev;
          const nextSources = res.streams.length > 0 ? res.streams : prev.sources;
          const prevActive = prev.sources.find((s) => s.id === prev.activeSourceId);
          const playableNext = nextSources.filter((s) => s.kind !== 'external' && !s.isTrailer);

          // Сначала оставляем ТОЧНО тот же плеер (по id или label), а если id сменился (как у Rutube) — по provider
          const matchedNext = prevActive
            ? playableNext.find((s) => s.id === prevActive.id) ||
              playableNext.find((s) => s.label === prevActive.label) ||
              playableNext.find((s) => s.provider === prevActive.provider)
            : undefined;
          const nextActiveSource = matchedNext || playableNext[0] || nextSources[0];

          return {
            ...prev,
            season,
            episode,
            sourcesEpisodeKey: `${season}:${episode}`,
            iframeReloadKey: prev.iframeReloadKey + 1,
            sources: nextSources,
            activeSourceId: nextActiveSource?.id,
            initialTimeSeconds: 0,
          };
        });
        const saved = await api.saveProgress({
          item: current.item,
          season,
          episode,
          positionSeconds: 0,
        });
        if (episodeSwitchSeqRef.current === reqSeq) {
          setUserState(saved.state);
        }
      } catch {
        // Оставляем текущий список источников
      } finally {
        if (episodeSwitchSeqRef.current === reqSeq) {
          setIsSwitchingEpisode(false);
        }
      }
    },
    []
  );

  // Синхронизация серии, когда пользователь переключил её прямо внутри встроенного плеера (например, Kodik)
  const handleSyncEpisodeInPlayer = useCallback((season: number, episode: number) => {
    const current = playbackRef.current;
    if (!current) return;
    setPlayback((prev) => (prev ? { ...prev, season, episode } : null));
    api
      .saveProgress({
        item: current.item,
        season,
        episode,
        lastSourceId: current.activeSourceId,
      })
      .then((res) => setUserState(res.state))
      .catch(() => undefined);
  }, []);

  const handleSelectSourceInPlayer = useCallback((src: StreamSource) => {
    const current = playbackRef.current;
    if (!current) return;

    const curKey = `${current.season}:${current.episode}`;
    const needsRefresh = current.item.type === 'tv' && current.sourcesEpisodeKey !== curKey;

    setPlayback((prev) =>
      prev
        ? { ...prev, activeSourceId: src.id, iframeReloadKey: prev.iframeReloadKey + 1 }
        : null
    );

    // Если серии ранее переключались плавно внутри Kodik, при переходе на другой плеер обновляем URL под актуальную серию
    if (needsRefresh) {
      const reqSeq = ++episodeSwitchSeqRef.current;
      api
        .resolveStreams(current.item, current.season, current.episode)
        .then((res) => {
          if (episodeSwitchSeqRef.current !== reqSeq || res.streams.length === 0) return;
          setPlayback((prev) => {
            if (!prev || prev.item.id !== current.item.id) return prev;
            const matched =
              res.streams.find((s) => s.id === src.id) ||
              res.streams.find((s) => s.label === src.label) ||
              res.streams.find((s) => s.provider === src.provider) ||
              res.streams[0];
            return {
              ...prev,
              sources: res.streams,
              sourcesEpisodeKey: curKey,
              activeSourceId: matched?.id || src.id,
              iframeReloadKey: prev.iframeReloadKey + 1,
            };
          });
        })
        .catch(() => undefined);
    }
  }, []);

  const handleSavePlayerProgress = useCallback(
    (payload: {
      positionSeconds?: number;
      durationSeconds?: number;
      season?: number;
      episode?: number;
      lastSourceId?: string;
    }) => {
      const current = playbackRef.current;
      if (!current) return;
      api
        .saveProgress({
          item: current.item,
          ...payload,
        })
        .then((res) => setUserState(res.state))
        .catch(() => undefined);
    },
    []
  );

  const handleClosePlayer = useCallback(() => {
    setPlayback(null);
  }, []);

  const handleStartPlayback = useCallback(
    (opts: {
      item: MediaItem;
      sources: StreamSource[];
      sourceId?: string;
      season: number;
      episode: number;
      initialTimeSeconds: number;
    }) => {
      setPlayback({
        item: opts.item,
        sources: opts.sources,
        activeSourceId: opts.sourceId,
        season: opts.season,
        episode: opts.episode,
        sourcesEpisodeKey: `${opts.season}:${opts.episode}`,
        iframeReloadKey: 0,
        initialTimeSeconds: opts.initialTimeSeconds,
      });
    },
    []
  );

  return (
    <div className="flex min-h-screen flex-col bg-[#111216] text-slate-100 lg:flex-row">
      <Sidebar connectedRemotes={connectedRemotes} mockMode={mockMode} />

      <main className="min-w-0 flex-1 px-4 py-6 sm:px-8 lg:px-10 lg:py-8">
        <div className="mx-auto max-w-[1440px]">
          <Routes>
            <Route
              path="/"
              element={
                <HomePage
                  userState={userState}
                  onOpenItem={handleOpenItem}
                  onRemoveProgress={handleRemoveProgress}
                  onRemoveRecommendation={handleRemoveRecommendation}
                />
              }
            />
            <Route
              path="/turkish"
              element={<TurkishPage userState={userState} onOpenItem={handleOpenItem} />}
            />
            <Route
              path="/movies"
              element={<MoviesPage userState={userState} onOpenItem={handleOpenItem} />}
            />
            <Route
              path="/horror"
              element={<HorrorPage userState={userState} onOpenItem={handleOpenItem} />}
            />
            <Route
              path="/local"
              element={<LocalLibraryPage userState={userState} onOpenItem={handleOpenItem} />}
            />
            <Route
              path="/settings"
              element={
                <SettingsPage
                  userState={userState}
                  onUpdateSettings={handleUpdateSettings}
                  onImportState={setUserState}
                />
              }
            />
            <Route
              path="/search"
              element={
                <SearchPage
                  userState={userState}
                  connectedRemotes={connectedRemotes}
                  initialQuery={searchSeed.query}
                  initialCategory={searchSeed.category}
                  searchSeedSeq={searchSeed.seq}
                  onOpenItem={handleOpenItem}
                  onRecordSearch={handleAddRecentSearch}
                  onClearRecentSearches={handleClearRecentSearches}
                />
              }
            />
            <Route
              path="/media/:id"
              element={
                <DetailsPage
                  userState={userState}
                  remoteCommand={detailsRemoteAction}
                  onReportRemoteState={handleReportDetailsState}
                  onToggleFavorite={handleToggleFavorite}
                  onToggleWatchLater={handleToggleWatchLater}
                  onSaveSeriesTrack={handleSaveSeriesTrack}
                  onSaveRecommendation={handleSaveRecommendation}
                  onRemoveRecommendation={handleRemoveRecommendation}
                  onOpenItem={handleOpenItem}
                  onStartPlayback={handleStartPlayback}
                />
              }
            />
          </Routes>
        </div>
      </main>

      {toast && (
        <div className="fixed bottom-6 right-6 z-40 rounded-2xl border border-orange-400/50 bg-[#1F222C] px-5 py-3.5 text-base font-bold text-orange-200 shadow-foxGlow">
          🦊 {toast}
        </div>
      )}

      {playback && (
        <VideoPlayer
          item={playback.item}
          sources={playback.sources}
          activeSourceId={playback.activeSourceId}
          season={playback.season}
          episode={playback.episode}
          iframeReloadKey={playback.iframeReloadKey}
          isSwitchingEpisode={isSwitchingEpisode}
          initialTimeSeconds={playback.initialTimeSeconds}
          sleepTurnOffDisplay={Boolean(userState.settings?.sleepTurnOffDisplay)}
          remoteCommand={remoteAction}
          onStateChange={sendPlayerState}
          onSelectSource={handleSelectSourceInPlayer}
          onChangeEpisode={handleChangeEpisodeInPlayer}
          onSyncEpisode={handleSyncEpisodeInPlayer}
          onSaveProgress={handleSavePlayerProgress}
          onClose={handleClosePlayer}
        />
      )}
    </div>
  );
};

export const App: React.FC = () => {
  return (
    <Routes>
      <Route path="/remote" element={<RemotePage />} />
      <Route path="/*" element={<TvShell />} />
    </Routes>
  );
};
