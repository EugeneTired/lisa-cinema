import Hls from 'hls.js';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  ExternalLink,
  Loader2,
  Maximize,
  Minimize,
  Moon,
  Pause,
  Play,
  RotateCcw,
  RotateCw,
  SkipBack,
  SkipForward,
  Subtitles,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { api } from '../api/client';
import {
  MediaItem,
  PlayerQualityOption,
  RemoteControlAction,
  RemotePlayerState,
  StreamSource,
} from '../types';

interface Props {
  item: MediaItem;
  sources: StreamSource[];
  activeSourceId?: string;
  season: number;
  episode: number;
  iframeReloadKey?: number;
  isSwitchingEpisode?: boolean;
  initialTimeSeconds?: number;
  sleepTurnOffDisplay?: boolean;
  remoteCommand?: {
    action: RemoteControlAction;
    value?: number | string;
    season?: number;
    episode?: number;
    seq: number;
  } | null;
  onSelectSource: (source: StreamSource) => void;
  onChangeEpisode?: (season: number, episode: number) => void;
  onSyncEpisode?: (season: number, episode: number) => void;
  onStateChange?: (state: RemotePlayerState) => void;
  onSaveProgress: (payload: {
    positionSeconds?: number;
    durationSeconds?: number;
    season?: number;
    episode?: number;
    lastSourceId?: string;
  }) => void;
  onClose: () => void;
}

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

type IframeProviderKind = 'rutube' | 'youtube' | 'kodik' | 'dailymotion' | 'other';

function detectIframeProvider(url: string): IframeProviderKind {
  const lower = url.toLowerCase();
  if (lower.includes('rutube.ru')) return 'rutube';
  if (lower.includes('youtube.com') || lower.includes('youtube-nocookie.com')) return 'youtube';
  if (lower.includes('kodik')) return 'kodik';
  if (lower.includes('dailymotion.com') || lower.includes('dai.ly')) return 'dailymotion';
  return 'other';
}

function buildIframeUrl(rawUrl: string): string {
  try {
    let parsed = new URL(rawUrl);
    let host = parsed.hostname.toLowerCase();

    // Конвертируем youtube.com/watch?v=... и youtu.be/... в /embed/...
    if (host.includes('youtube.com') && !parsed.pathname.startsWith('/embed/')) {
      const vid = parsed.searchParams.get('v');
      if (vid) {
        parsed = new URL(`https://www.youtube.com/embed/${encodeURIComponent(vid)}?rel=0`);
        host = parsed.hostname.toLowerCase();
      }
    } else if (host === 'youtu.be') {
      const vid = parsed.pathname.replace(/^\/+/, '').split('/')[0];
      if (vid) {
        parsed = new URL(`https://www.youtube.com/embed/${encodeURIComponent(vid)}?rel=0`);
        host = parsed.hostname.toLowerCase();
      }
    }

    if (host.includes('youtube.com') || host.includes('youtube-nocookie.com')) {
      if (!parsed.searchParams.has('enablejsapi')) {
        parsed.searchParams.set('enablejsapi', '1');
      }
      if (!parsed.searchParams.has('origin') && typeof window !== 'undefined' && window.location?.origin) {
        parsed.searchParams.set('origin', window.location.origin);
      }
      if (!parsed.searchParams.has('autoplay')) {
        parsed.searchParams.set('autoplay', '1');
      }
      if (!parsed.searchParams.has('playsinline')) {
        parsed.searchParams.set('playsinline', '1');
      }
      return parsed.toString();
    }
    if (host.includes('dailymotion.com')) {
      if (!parsed.searchParams.has('autoplay')) {
        parsed.searchParams.set('autoplay', '1');
      }
      return parsed.toString();
    }
  } catch {
    // Оставляем исходный URL
  }
  return rawUrl;
}

export const VideoPlayer: React.FC<Props> = ({
  item,
  sources,
  activeSourceId,
  season,
  episode,
  iframeReloadKey = 0,
  isSwitchingEpisode = false,
  initialTimeSeconds = 0,
  sleepTurnOffDisplay = false,
  remoteCommand,
  onSelectSource,
  onChangeEpisode,
  onSyncEpisode,
  onStateChange,
  onSaveProgress,
  onClose,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const hlsRef = useRef<Hls | null>(null);
  const hideTimerRef = useRef<number | null>(null);
  const panelHintTimerRef = useRef<number | null>(null);
  const fallbackPlayTimerRef = useRef<number | null>(null);
  const lastHandledSeqRef = useRef<number>(remoteCommand?.seq ?? 0);
  const iframePlayingRef = useRef<boolean>(true);
  const iframeStateEventAtRef = useRef<number>(0);
  const enteredBrowserFsRef = useRef<boolean>(false);
  const currentTimeRef = useRef<number>(initialTimeSeconds);
  const durationRef = useRef<number>(0);
  const qualityRawValuesRef = useRef<Map<string, string | number>>(new Map());
  const lastEmittedAtRef = useRef<number>(0);
  const iframeSeekedRef = useRef<boolean>(false);
  const onSyncEpisodeRef = useRef(onSyncEpisode);
  const seasonRef = useRef(season);
  const episodeRef = useRef(episode);
  const volumeRef = useRef(100);
  const isMutedRef = useRef(false);

  useEffect(() => {
    onSyncEpisodeRef.current = onSyncEpisode;
  }, [onSyncEpisode]);

  useEffect(() => {
    seasonRef.current = season;
    episodeRef.current = episode;
  }, [season, episode]);

  const activeSource =
    sources.find((s) => s.id === activeSourceId) || sources[0] || null;
  const iframeProviderKind: IframeProviderKind =
    activeSource?.kind === 'iframe' ? detectIframeProvider(activeSource.url) : 'other';
  const iframeSrc =
    activeSource?.kind === 'iframe' ? buildIframeUrl(activeSource.url) : '';

  const [isPlaying, setIsPlaying] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [volume, setVolume] = useState(100);

  useEffect(() => {
    volumeRef.current = volume;
  }, [volume]);

  useEffect(() => {
    isMutedRef.current = isMuted;
  }, [isMuted]);
  const [currentTime, setCurrentTime] = useState(initialTimeSeconds);
  const [duration, setDuration] = useState(0);
  const [qualities, setQualities] = useState<PlayerQualityOption[]>([]);
  const [currentQuality, setCurrentQuality] = useState<string | undefined>(undefined);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [cinemaFullscreen, setCinemaFullscreen] = useState(false);
  const [panelHintVisible, setPanelHintVisible] = useState(false);
  const [controlsVisible, setControlsVisible] = useState(true);
  const [streamError, setStreamError] = useState<string | null>(null);
  const [activeSubId, setActiveSubId] = useState<string>('off');
  const [codecHintDismissed, setCodecHintDismissed] = useState(false);

  // Таймер сна
  const [sleepMenuOpen, setSleepMenuOpen] = useState(false);
  const [sleepTimerMode, setSleepTimerMode] = useState<'off' | 'minutes' | 'episode'>('off');
  const [sleepTimerEndsAt, setSleepTimerEndsAt] = useState<number | null>(null);
  const [sleepRemainingSec, setSleepRemainingSec] = useState<number>(0);
  const [sleepNotice, setSleepNotice] = useState<string | null>(null);

  // Автопереход на следующую серию в конце видео
  const [upNextCountdown, setUpNextCountdown] = useState<{
    season: number;
    episode: number;
    secondsLeft: number;
  } | null>(null);

  const sleepTimerModeRef = useRef(sleepTimerMode);
  useEffect(() => {
    sleepTimerModeRef.current = sleepTimerMode;
  }, [sleepTimerMode]);

  useEffect(() => {
    setCodecHintDismissed(false);
    setUpNextCountdown(null);
    setActiveSubId('off');
  }, [activeSource?.id, season, episode]);

  // Скрываем полосу прокрутки страницы под плеером, чтобы справа не было тонкой полосочки
  useEffect(() => {
    const prevHtmlOverflow = document.documentElement.style.overflow;
    const prevBodyOverflow = document.body.style.overflow;
    document.documentElement.style.overflow = 'hidden';
    document.body.style.overflow = 'hidden';
    return () => {
      document.documentElement.style.overflow = prevHtmlOverflow;
      document.body.style.overflow = prevBodyOverflow;
      if (panelHintTimerRef.current) {
        window.clearTimeout(panelHintTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (cinemaFullscreen) {
      setPanelHintVisible(false);
    }
  }, [cinemaFullscreen]);

  const revealPanelHint = useCallback(() => {
    if (!cinemaFullscreen) return;
    setPanelHintVisible(true);
    if (panelHintTimerRef.current) {
      window.clearTimeout(panelHintTimerRef.current);
    }
    panelHintTimerRef.current = window.setTimeout(() => {
      setPanelHintVisible(false);
    }, 2500);
  }, [cinemaFullscreen]);

  useEffect(() => {
    currentTimeRef.current = currentTime;
  }, [currentTime]);

  useEffect(() => {
    durationRef.current = duration;
  }, [duration]);

  const bumpControls = useCallback(() => {
    setControlsVisible(true);
    revealPanelHint();
    if (hideTimerRef.current) {
      window.clearTimeout(hideTimerRef.current);
    }
    if (activeSource && (activeSource.kind === 'hls' || activeSource.kind === 'mp4')) {
      hideTimerRef.current = window.setTimeout(() => {
        setControlsVisible(false);
      }, 4500);
    }
  }, [activeSource, revealPanelHint]);

  const toggleFullscreen = useCallback(
    async (fromRemote = false) => {
      const el = containerRef.current;
      if (!el) return;

      const nextCinema = !(cinemaFullscreen || Boolean(document.fullscreenElement));
      setCinemaFullscreen(nextCinema);

      if (!fromRemote) {
        if (!nextCinema && enteredBrowserFsRef.current) {
          enteredBrowserFsRef.current = false;
        }
        try {
          if (nextCinema && !document.fullscreenElement) {
            await el.requestFullscreen();
          } else if (!nextCinema && document.fullscreenElement) {
            await document.exitFullscreen();
          }
        } catch {
          // Остаёмся в чистом режиме кинотеатра без рамок
        }
        return;
      }

      // С мобильного пульта: скрываем панели приложения (cinemaFullscreen),
      // а само окно Edge/Chrome переводим в настоящий полноэкранный режим через F11 (без синей шапки и панели задач).
      const windowCoversScreen =
        Boolean(document.fullscreenElement) ||
        (window.innerHeight >= window.screen.height - 16 &&
          window.innerWidth >= window.screen.width - 16);

      if (nextCinema) {
        if (!windowCoversScreen) {
          enteredBrowserFsRef.current = true;
          api.sendHostAction('toggleBrowserFullscreen').catch(() => undefined);
        }
      } else {
        if (document.fullscreenElement) {
          document.exitFullscreen().catch(() => undefined);
        } else if (enteredBrowserFsRef.current && windowCoversScreen) {
          enteredBrowserFsRef.current = false;
          api.sendHostAction('toggleBrowserFullscreen').catch(() => undefined);
        }
      }
    },
    [cinemaFullscreen]
  );

  const toggleIframePlay = useCallback(() => {
    const win = iframeRef.current?.contentWindow;
    const beforeTs = iframeStateEventAtRef.current;
    const shouldPause = iframePlayingRef.current;
    iframePlayingRef.current = !shouldPause;
    setIsPlaying(!shouldPause);

    if (fallbackPlayTimerRef.current) {
      window.clearTimeout(fallbackPlayTimerRef.current);
      fallbackPlayTimerRef.current = null;
    }

    if (win) {
      try {
        if (iframeProviderKind === 'rutube') {
          win.postMessage(
            JSON.stringify({ type: shouldPause ? 'player:pause' : 'player:play', data: {} }),
            '*'
          );
        } else if (iframeProviderKind === 'youtube') {
          win.postMessage(
            JSON.stringify({
              event: 'command',
              func: shouldPause ? 'pauseVideo' : 'playVideo',
              args: [],
            }),
            '*'
          );
        } else if (iframeProviderKind === 'kodik') {
          win.postMessage(
            { key: 'kodik_player_api', value: { method: shouldPause ? 'pause' : 'play' } },
            '*'
          );
        } else if (iframeProviderKind === 'dailymotion') {
          win.postMessage(shouldPause ? 'pause' : 'play', '*');
        } else {
          // PlayerJS / балансеры Kinobox
          win.postMessage({ api: shouldPause ? 'pause' : 'play' }, '*');
          win.postMessage({ api: 'toggle' }, '*');
        }
      } catch {
        // Если postMessage заблокирован — сработает системный fallback ниже
      }
    }

    // Для неизвестных cross-origin iframe сразу жмём системную медиа-клавишу Windows (VK_MEDIA_PLAY_PAUSE),
    // а для Rutube/YouTube/Kodik — только если сам плеер не откликнулся на postMessage за 320 мс.
    const delayMs = iframeProviderKind === 'other' || iframeProviderKind === 'dailymotion' ? 80 : 320;
    fallbackPlayTimerRef.current = window.setTimeout(() => {
      if (iframeStateEventAtRef.current === beforeTs) {
        api.sendHostAction('mediaPlayPause').catch(() => undefined);
      }
    }, delayMs);
  }, [iframeProviderKind]);

  const togglePlay = useCallback(() => {
    if (activeSource?.kind === 'iframe') {
      toggleIframePlay();
      return;
    }
    const video = videoRef.current;
    if (!video) return;
    if (video.paused) {
      video.play().catch(() => undefined);
    } else {
      video.pause();
    }
    bumpControls();
  }, [activeSource?.kind, bumpControls, toggleIframePlay]);

  const seekTo = useCallback(
    (targetSeconds: number) => {
      const clamped = Math.max(
        0,
        durationRef.current > 0 ? Math.min(durationRef.current, targetSeconds) : targetSeconds
      );

      if (activeSource?.kind === 'iframe') {
        const win = iframeRef.current?.contentWindow;
        setCurrentTime(clamped);
        currentTimeRef.current = clamped;
        if (!win) return;
        try {
          if (iframeProviderKind === 'rutube') {
            win.postMessage(
              JSON.stringify({ type: 'player:setCurrentTime', data: { time: Math.round(clamped) } }),
              '*'
            );
          } else if (iframeProviderKind === 'youtube') {
            win.postMessage(
              JSON.stringify({ event: 'command', func: 'seekTo', args: [Math.round(clamped), true] }),
              '*'
            );
          } else if (iframeProviderKind === 'kodik') {
            win.postMessage(
              { key: 'kodik_player_api', value: { method: 'seek', seconds: Math.round(clamped) } },
              '*'
            );
          } else {
            win.postMessage({ api: 'seek', set: Math.round(clamped) }, '*');
          }
        } catch {
          // Игнорируем ошибку postMessage
        }
        return;
      }

      const video = videoRef.current;
      if (!video) return;
      const safe = Math.max(0, Math.min(video.duration || Infinity, clamped));
      video.currentTime = safe;
      setCurrentTime(safe);
      currentTimeRef.current = safe;
      bumpControls();
    },
    [activeSource?.kind, bumpControls, iframeProviderKind]
  );

  const seekBy = useCallback(
    (delta: number) => {
      if (activeSource?.kind === 'iframe') {
        const win = iframeRef.current?.contentWindow;
        const nextTime = Math.max(
          0,
          durationRef.current > 0
            ? Math.min(durationRef.current, currentTimeRef.current + delta)
            : currentTimeRef.current + delta
        );
        setCurrentTime(nextTime);
        currentTimeRef.current = nextTime;
        if (!win) return;
        try {
          if (iframeProviderKind === 'rutube') {
            win.postMessage(
              JSON.stringify({ type: 'player:relativelySeek', data: { time: delta } }),
              '*'
            );
          } else {
            seekTo(nextTime);
          }
        } catch {
          // Игнорируем
        }
        return;
      }

      const video = videoRef.current;
      if (!video) return;
      const target = Math.max(
        0,
        Math.min(video.duration || Infinity, video.currentTime + delta)
      );
      video.currentTime = target;
      setCurrentTime(target);
      currentTimeRef.current = target;
      bumpControls();
    },
    [activeSource?.kind, bumpControls, iframeProviderKind, seekTo]
  );

  const canControlVolume =
    activeSource?.kind === 'hls' ||
    activeSource?.kind === 'mp4' ||
    (activeSource?.kind === 'iframe' &&
      (iframeProviderKind === 'kodik' ||
        iframeProviderKind === 'rutube' ||
        iframeProviderKind === 'youtube'));

  const applyVolume = useCallback(
    (rawPercent: number) => {
      const clamped = Math.max(0, Math.min(100, Math.round(rawPercent)));
      setVolume(clamped);
      volumeRef.current = clamped;

      if (activeSource?.kind === 'hls' || activeSource?.kind === 'mp4') {
        const video = videoRef.current;
        if (video) {
          video.volume = clamped / 100;
          if (clamped > 0 && video.muted) {
            video.muted = false;
            setIsMuted(false);
          } else if (clamped === 0 && !video.muted) {
            video.muted = true;
            setIsMuted(true);
          }
        }
        bumpControls();
        return;
      }

      if (activeSource?.kind === 'iframe') {
        const win = iframeRef.current?.contentWindow;
        if (!win) return;
        try {
          if (iframeProviderKind === 'kodik') {
            win.postMessage(
              { key: 'kodik_player_api', value: { method: 'volume', volume: clamped / 100 } },
              '*'
            );
            if (clamped > 0 && isMutedRef.current) {
              win.postMessage({ key: 'kodik_player_api', value: { method: 'unmute' } }, '*');
              setIsMuted(false);
            } else if (clamped === 0 && !isMutedRef.current) {
              win.postMessage({ key: 'kodik_player_api', value: { method: 'mute' } }, '*');
              setIsMuted(true);
            }
          } else if (iframeProviderKind === 'rutube') {
            win.postMessage(
              JSON.stringify({ type: 'player:setVolume', data: { volume: clamped } }),
              '*'
            );
            if (clamped > 0 && isMutedRef.current) {
              win.postMessage(JSON.stringify({ type: 'player:unmute', data: {} }), '*');
              setIsMuted(false);
            } else if (clamped === 0 && !isMutedRef.current) {
              win.postMessage(JSON.stringify({ type: 'player:mute', data: {} }), '*');
              setIsMuted(true);
            }
          } else if (iframeProviderKind === 'youtube') {
            win.postMessage(
              JSON.stringify({ event: 'command', func: 'setVolume', args: [clamped] }),
              '*'
            );
            if (clamped > 0 && isMutedRef.current) {
              win.postMessage(
                JSON.stringify({ event: 'command', func: 'unMute', args: [] }),
                '*'
              );
              setIsMuted(false);
            } else if (clamped === 0 && !isMutedRef.current) {
              win.postMessage(
                JSON.stringify({ event: 'command', func: 'mute', args: [] }),
                '*'
              );
              setIsMuted(true);
            }
          }
        } catch {
          // Игнорируем ошибку postMessage
        }
      }
    },
    [activeSource?.kind, bumpControls, iframeProviderKind]
  );

  const toggleMute = useCallback(() => {
    if (activeSource?.kind === 'hls' || activeSource?.kind === 'mp4') {
      const video = videoRef.current;
      if (video) {
        video.muted = !video.muted;
        setIsMuted(video.muted);
      }
      bumpControls();
      return;
    }

    if (activeSource?.kind === 'iframe') {
      const win = iframeRef.current?.contentWindow;
      const nextMuted = !isMutedRef.current;
      if (
        win &&
        (iframeProviderKind === 'kodik' ||
          iframeProviderKind === 'rutube' ||
          iframeProviderKind === 'youtube')
      ) {
        setIsMuted(nextMuted);
        try {
          if (iframeProviderKind === 'kodik') {
            win.postMessage(
              { key: 'kodik_player_api', value: { method: nextMuted ? 'mute' : 'unmute' } },
              '*'
            );
          } else if (iframeProviderKind === 'rutube') {
            win.postMessage(
              JSON.stringify({ type: nextMuted ? 'player:mute' : 'player:unmute', data: {} }),
              '*'
            );
          } else if (iframeProviderKind === 'youtube') {
            win.postMessage(
              JSON.stringify({
                event: 'command',
                func: nextMuted ? 'mute' : 'unMute',
                args: [],
              }),
              '*'
            );
          }
        } catch {
          // Игнорируем
        }
        return;
      }

      // Для остальных cross-origin плееров (Collaps, UpCDN, Alloha, HDVB) — системный звук ПК
      setIsMuted(nextMuted);
      api.sendHostAction('volumeMute').catch(() => undefined);
    }
  }, [activeSource?.kind, bumpControls, iframeProviderKind]);

  const stepVolume = useCallback(
    (delta: number) => {
      if (canControlVolume) {
        applyVolume(volumeRef.current + delta);
        return;
      }
      api.sendHostAction(delta >= 0 ? 'volumeUp' : 'volumeDown').catch(() => undefined);
    },
    [applyVolume, canControlVolume]
  );

  /**
   * В Kodik переключаем сезон/серию мгновенно через postMessage (without_reload: true),
   * чтобы iframe не перезагружался и сохранял выбранные 720p.
   * В остальных плеерах перезапрашиваем источники для новой серии.
   */
  const switchEpisodeSmart = useCallback(
    (nextSeason: number, nextEpisode: number) => {
      if (item.type !== 'tv') return;
      const safeSeason = Math.max(1, Math.floor(nextSeason));
      const safeEpisode = Math.max(1, Math.floor(nextEpisode));

      if (
        activeSource?.kind === 'iframe' &&
        iframeProviderKind === 'kodik' &&
        iframeRef.current?.contentWindow
      ) {
        try {
          iframeRef.current.contentWindow.postMessage(
            {
              key: 'kodik_player_api',
              value: {
                method: 'change_episode',
                season: safeSeason,
                episode: safeEpisode,
                without_reload: true,
              },
            },
            '*'
          );
          setCurrentTime(0);
          currentTimeRef.current = 0;
          onSyncEpisodeRef.current?.(safeSeason, safeEpisode);
          return;
        } catch {
          // Если postMessage не прошёл — падаем на стандартный перезапрос
        }
      }

      onChangeEpisode?.(safeSeason, safeEpisode);
    },
    [activeSource?.kind, iframeProviderKind, item.type, onChangeEpisode]
  );

  const selectQuality = useCallback(
    (qualityId: string) => {
      setCurrentQuality(qualityId);

      if (activeSource?.kind === 'hls' && hlsRef.current) {
        if (qualityId === 'auto') {
          hlsRef.current.currentLevel = -1;
          return;
        }
        const targetHeight = Number(qualityId);
        const levelIndex = hlsRef.current.levels.findIndex((lvl) => lvl.height === targetHeight);
        if (levelIndex >= 0) {
          hlsRef.current.currentLevel = levelIndex;
        }
        return;
      }

      if (activeSource?.kind === 'iframe') {
        const win = iframeRef.current?.contentWindow;
        if (!win) return;
        const rawVal = qualityRawValuesRef.current.get(qualityId) ?? qualityId;
        try {
          if (iframeProviderKind === 'rutube') {
            win.postMessage(
              JSON.stringify({ type: 'player:changeQuality', data: { quality: rawVal } }),
              '*'
            );
          } else if (iframeProviderKind === 'youtube') {
            win.postMessage(
              JSON.stringify({ event: 'command', func: 'setPlaybackQuality', args: [String(rawVal)] }),
              '*'
            );
          } else {
            win.postMessage({ api: 'quality', set: rawVal }, '*');
          }
        } catch {
          // Игнорируем
        }
      }
    },
    [activeSource?.kind, iframeProviderKind]
  );

  const persistNow = useCallback(() => {
    const video = videoRef.current;
    if (!activeSource) return;
    const pos = video ? video.currentTime : currentTimeRef.current;
    const dur = video ? video.duration || 0 : durationRef.current;
    onSaveProgress({
      positionSeconds: Number.isFinite(pos) ? pos : 0,
      durationSeconds: Number.isFinite(dur) ? dur : 0,
      season: item.type === 'tv' ? season : undefined,
      episode: item.type === 'tv' ? episode : undefined,
      lastSourceId: activeSource.id,
    });
  }, [activeSource, episode, item.type, onSaveProgress, season]);

  const pauseForSleep = useCallback(() => {
    if (activeSource?.kind === 'hls' || activeSource?.kind === 'mp4') {
      const video = videoRef.current;
      if (video && !video.paused) {
        video.pause();
      }
    } else if (activeSource?.kind === 'iframe') {
      const win = iframeRef.current?.contentWindow;
      const wasPlaying = iframePlayingRef.current;
      iframePlayingRef.current = false;
      setIsPlaying(false);
      if (win) {
        try {
          if (iframeProviderKind === 'rutube') {
            win.postMessage(JSON.stringify({ type: 'player:pause', data: {} }), '*');
          } else if (iframeProviderKind === 'youtube') {
            win.postMessage(JSON.stringify({ event: 'command', func: 'pauseVideo', args: [] }), '*');
          } else if (iframeProviderKind === 'kodik') {
            win.postMessage({ key: 'kodik_player_api', value: { method: 'pause' } }, '*');
          } else if (iframeProviderKind === 'dailymotion') {
            win.postMessage('pause', '*');
          } else {
            win.postMessage({ api: 'pause' }, '*');
          }
        } catch {
          // Игнорируем
        }
      }
      if (wasPlaying && (iframeProviderKind === 'other' || iframeProviderKind === 'dailymotion')) {
        api.sendHostAction('mediaPlayPause').catch(() => undefined);
      }
    }

    persistNow();
    setSleepTimerMode('off');
    setSleepTimerEndsAt(null);
    setSleepRemainingSec(0);
    setUpNextCountdown(null);
    setSleepNotice('Таймер сна сработал — просмотр поставлен на паузу, минута сохранена 🌙');

    if (sleepTurnOffDisplay) {
      window.setTimeout(() => {
        api.sendHostAction('turnOffDisplay').catch(() => undefined);
      }, 1500);
    }
  }, [activeSource?.kind, iframeProviderKind, persistNow, sleepTurnOffDisplay]);

  const applySleepTimer = useCallback((value: number | string) => {
    setSleepMenuOpen(false);
    setSleepNotice(null);
    if (value === 'episode') {
      setSleepTimerMode('episode');
      setSleepTimerEndsAt(null);
      setSleepRemainingSec(0);
      return;
    }
    const mins = Number(value);
    if (!Number.isFinite(mins) || mins <= 0) {
      setSleepTimerMode('off');
      setSleepTimerEndsAt(null);
      setSleepRemainingSec(0);
      return;
    }
    const endsAt = Date.now() + Math.round(mins) * 60 * 1000;
    setSleepTimerMode('minutes');
    setSleepTimerEndsAt(endsAt);
    setSleepRemainingSec(Math.round(mins) * 60);
  }, []);

  // Тик таймера сна
  useEffect(() => {
    if (sleepTimerMode !== 'minutes' || !sleepTimerEndsAt) {
      return;
    }
    const tick = () => {
      const leftMs = sleepTimerEndsAt - Date.now();
      if (leftMs <= 0) {
        pauseForSleep();
        return;
      }
      setSleepRemainingSec(Math.ceil(leftMs / 1000));
    };
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [pauseForSleep, sleepTimerEndsAt, sleepTimerMode]);

  // Синхронизация выбранных субтитров с <video>
  useEffect(() => {
    const video = videoRef.current;
    if (!video || !activeSource?.subtitles || activeSource.subtitles.length === 0) return;
    const applyTracks = () => {
      const tracks = video.textTracks;
      for (let i = 0; i < tracks.length; i++) {
        const sub = activeSource.subtitles?.[i];
        tracks[i].mode = sub && sub.id === activeSubId ? 'showing' : 'disabled';
      }
    };
    applyTracks();
    const timer = window.setTimeout(applyTracks, 250);
    return () => window.clearTimeout(timer);
  }, [activeSubId, activeSource?.id, activeSource?.subtitles]);

  // Обратный отсчёт автоперехода на следующую серию
  useEffect(() => {
    if (!upNextCountdown) return;
    if (upNextCountdown.secondsLeft <= 0) {
      const { season: nextS, episode: nextE } = upNextCountdown;
      setUpNextCountdown(null);
      switchEpisodeSmart(nextS, nextE);
      return;
    }
    const timer = window.setTimeout(() => {
      setUpNextCountdown((prev) =>
        prev ? { ...prev, secondsLeft: prev.secondsLeft - 1 } : null
      );
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [switchEpisodeSmart, upNextCountdown]);

  const computeNextEpisode = useCallback((): { season: number; episode: number } | null => {
    if (item.type !== 'tv' || !onChangeEpisode) return null;
    if (item.source === 'local' && item.localEpisodes && item.localEpisodes.length > 0) {
      const idx = item.localEpisodes.findIndex(
        (ep) => ep.season === season && ep.episode === episode
      );
      if (idx >= 0 && idx + 1 < item.localEpisodes.length) {
        const next = item.localEpisodes[idx + 1];
        return { season: next.season, episode: next.episode };
      }
      return null;
    }
    return { season, episode: episode + 1 };
  }, [episode, item.localEpisodes, item.source, item.type, onChangeEpisode, season]);

  // Сохраняем прогресс при закрытии вкладки или окна браузера (Alt+F4 / крестик)
  useEffect(() => {
    const handleBeforeUnload = () => {
      if (!activeSource) return;
      const video = videoRef.current;
      const pos = video ? video.currentTime : currentTimeRef.current;
      const dur = video ? video.duration || 0 : durationRef.current;
      api.saveProgressBeacon({
        item,
        positionSeconds: Number.isFinite(pos) ? pos : 0,
        durationSeconds: Number.isFinite(dur) ? dur : 0,
        season: item.type === 'tv' ? seasonRef.current : undefined,
        episode: item.type === 'tv' ? episodeRef.current : undefined,
        lastSourceId: activeSource.id,
      });
    };
    window.addEventListener('pagehide', handleBeforeUnload);
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => {
      window.removeEventListener('pagehide', handleBeforeUnload);
      window.removeEventListener('beforeunload', handleBeforeUnload);
    };
  }, [activeSource, item]);

  // Отслеживание состояния fullscreen
  useEffect(() => {
    const onFsChange = () => {
      const fsActive = Boolean(document.fullscreenElement);
      setIsFullscreen(fsActive);
      if (!fsActive) {
        setCinemaFullscreen(false);
      }
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  // Отслеживание событий от встроенных iframe-плееров (Rutube, YouTube, Kodik, PlayerJS)
  useEffect(() => {
    if (activeSource?.kind !== 'iframe') return;
    const initialPlaying = iframeProviderKind !== 'rutube';
    iframePlayingRef.current = initialPlaying;
    iframeStateEventAtRef.current = 0;
    lastEmittedAtRef.current = 0;
    iframeSeekedRef.current = false;
    setIsPlaying(initialPlaying);
    setCurrentTime(initialTimeSeconds);
    currentTimeRef.current = initialTimeSeconds;
    setDuration(0);
    durationRef.current = 0;
    setQualities([]);
    setCurrentQuality(undefined);
    qualityRawValuesRef.current.clear();

    const tryRestoreIframePosition = (win: Window | null | undefined) => {
      if (iframeSeekedRef.current || !win || initialTimeSeconds <= 5) return;
      iframeSeekedRef.current = true;
      const target = Math.round(initialTimeSeconds);
      try {
        if (iframeProviderKind === 'rutube') {
          win.postMessage(
            JSON.stringify({ type: 'player:setCurrentTime', data: { time: target } }),
            '*'
          );
        } else if (iframeProviderKind === 'youtube') {
          win.postMessage(
            JSON.stringify({ event: 'command', func: 'seekTo', args: [target, true] }),
            '*'
          );
        } else if (iframeProviderKind === 'kodik') {
          win.postMessage(
            { key: 'kodik_player_api', value: { method: 'seek', seconds: target } },
            '*'
          );
        }
      } catch {
        // Игнорируем ошибку postMessage
      }
    };

    const applyQualityList = (rawList: unknown[]) => {
      const seen = new Set<string>();
      const parsed: Array<{ id: string; label: string; sortNum: number; raw: string | number }> = [];

      for (const entry of rawList) {
        let rawVal: string | number | undefined;
        let label = '';
        if (typeof entry === 'number' || typeof entry === 'string') {
          rawVal = entry;
        } else if (entry && typeof entry === 'object') {
          const itemObj = entry as Record<string, unknown>;
          const candidate =
            itemObj.quality ?? itemObj.height ?? itemObj.id ?? itemObj.value ?? itemObj.name;
          if (typeof candidate === 'number' || typeof candidate === 'string') {
            rawVal = candidate;
          }
          if (typeof itemObj.label === 'string') {
            label = itemObj.label;
          }
        }
        if (rawVal === undefined) continue;
        const id = String(rawVal).trim();
        if (!id || seen.has(id)) continue;
        seen.add(id);

        const num = Number(id.replace(/p$/i, ''));
        const isAuto = id.toLowerCase() === 'auto' || num === 0;
        const displayLabel = label
          ? label
          : isAuto
            ? 'Авто'
            : Number.isFinite(num) && num > 0
              ? `${num}p`
              : id;

        parsed.push({
          id,
          label: displayLabel,
          sortNum: isAuto ? 99999 : Number.isFinite(num) ? num : -1,
          raw: rawVal,
        });
      }

      parsed.sort((a, b) => b.sortNum - a.sortNum);
      qualityRawValuesRef.current.clear();
      parsed.forEach((p) => qualityRawValuesRef.current.set(p.id, p.raw));
      setQualities(parsed.map(({ id, label }) => ({ id, label })));
    };

    const ensureRutubeDefaultQualities = () => {
      if (iframeProviderKind !== 'rutube' || qualityRawValuesRef.current.size > 0) return;
      applyQualityList(['1080', '720', '480', '360']);
    };

    const onMessage = (event: MessageEvent) => {
      let data: unknown = event.data;
      if (typeof data === 'string') {
        try {
          data = JSON.parse(data);
        } catch {
          return;
        }
      }
      if (!data || typeof data !== 'object') return;
      const obj = data as Record<string, unknown>;

      // Rutube: { type: 'player:ready' | 'player:changeState' | 'player:currentTime' | 'player:durationChange' | 'player:qualityList' | 'player:changeQuality' | 'player:currentQuality', data: ... }
      if (obj.type === 'player:ready') {
        iframePlayingRef.current = false;
        setIsPlaying(false);
        ensureRutubeDefaultQualities();
        try {
          const win = iframeRef.current?.contentWindow;
          tryRestoreIframePosition(win);
          win?.postMessage(
            JSON.stringify({ type: 'player:play', data: {} }),
            '*'
          );
        } catch {
          // Игнорируем
        }
        return;
      }
      if (obj.type === 'player:changeState' && obj.data && typeof obj.data === 'object') {
        const state = (obj.data as { state?: string }).state;
        if (state === 'playing') {
          iframePlayingRef.current = true;
          setIsPlaying(true);
          iframeStateEventAtRef.current = Date.now();
        } else if (state === 'paused' || state === 'stopped') {
          iframePlayingRef.current = false;
          setIsPlaying(false);
          iframeStateEventAtRef.current = Date.now();
        }
        return;
      }
      if (obj.type === 'player:currentTime' && obj.data && typeof obj.data === 'object') {
        const time = (obj.data as { time?: number }).time;
        if (typeof time === 'number' && Number.isFinite(time)) {
          setCurrentTime(time);
        }
        return;
      }
      if (obj.type === 'player:durationChange' && obj.data && typeof obj.data === 'object') {
        const dur = (obj.data as { duration?: number }).duration;
        if (typeof dur === 'number' && Number.isFinite(dur) && dur > 0) {
          setDuration(dur);
          ensureRutubeDefaultQualities();
        }
        return;
      }
      if (obj.type === 'player:qualityList') {
        const payload = obj.data;
        const list = Array.isArray(payload)
          ? payload
          : payload && typeof payload === 'object'
            ? Array.isArray((payload as { list?: unknown[] }).list)
              ? (payload as { list: unknown[] }).list
              : Array.isArray((payload as { qualities?: unknown[] }).qualities)
                ? (payload as { qualities: unknown[] }).qualities
                : []
            : [];
        if (list.length > 0) {
          applyQualityList(list);
        }
        return;
      }
      if (obj.type === 'player:volumeChange' && obj.data && typeof obj.data === 'object') {
        const volData = obj.data as { volume?: number; muted?: boolean };
        if (typeof volData.volume === 'number' && Number.isFinite(volData.volume)) {
          const pct = volData.volume <= 1 ? Math.round(volData.volume * 100) : Math.round(volData.volume);
          setVolume(Math.max(0, Math.min(100, pct)));
        }
        if (typeof volData.muted === 'boolean') {
          setIsMuted(volData.muted);
        }
        return;
      }
      if (
        (obj.type === 'player:changeQuality' || obj.type === 'player:currentQuality') &&
        obj.data &&
        typeof obj.data === 'object'
      ) {
        const q = (obj.data as { quality?: string | number }).quality;
        if (q !== undefined && q !== null) {
          setCurrentQuality(String(q));
        }
        return;
      }

      // Kodik
      if (obj.key === 'kodik_player_play') {
        iframePlayingRef.current = true;
        setIsPlaying(true);
        iframeStateEventAtRef.current = Date.now();
        return;
      }
      if (obj.key === 'kodik_player_pause') {
        iframePlayingRef.current = false;
        setIsPlaying(false);
        iframeStateEventAtRef.current = Date.now();
        return;
      }
      if (obj.key === 'kodik_player_time_update' && typeof obj.value === 'number') {
        setCurrentTime(obj.value);
        return;
      }
      if (obj.key === 'kodik_player_duration_update' && typeof obj.value === 'number') {
        setDuration(obj.value);
        tryRestoreIframePosition(iframeRef.current?.contentWindow);
        return;
      }
      if (obj.key === 'kodik_player_volume_change' && obj.value && typeof obj.value === 'object') {
        const volInfo = obj.value as { volume?: number; muted?: boolean };
        if (typeof volInfo.volume === 'number' && Number.isFinite(volInfo.volume)) {
          const pct = volInfo.volume <= 1 ? Math.round(volInfo.volume * 100) : Math.round(volInfo.volume);
          setVolume(Math.max(0, Math.min(100, pct)));
        }
        if (typeof volInfo.muted === 'boolean') {
          setIsMuted(volInfo.muted);
        }
        return;
      }
      if (
        obj.key === 'kodik_player_current_episode' &&
        obj.value &&
        typeof obj.value === 'object'
      ) {
        const epInfo = obj.value as { season?: number | string; episode?: number | string };
        const nextSeason = Number(epInfo.season);
        const nextEpisode = Number(epInfo.episode);
        if (
          Number.isFinite(nextSeason) &&
          nextSeason >= 1 &&
          Number.isFinite(nextEpisode) &&
          nextEpisode >= 1 &&
          (nextSeason !== seasonRef.current || nextEpisode !== episodeRef.current)
        ) {
          onSyncEpisodeRef.current?.(Math.floor(nextSeason), Math.floor(nextEpisode));
        }
        return;
      }

      // YouTube
      if (obj.event === 'onStateChange' && typeof obj.info === 'number') {
        if (obj.info === 1) {
          iframePlayingRef.current = true;
          setIsPlaying(true);
          iframeStateEventAtRef.current = Date.now();
        } else if (obj.info === 2 || obj.info === 0) {
          iframePlayingRef.current = false;
          setIsPlaying(false);
          iframeStateEventAtRef.current = Date.now();
        }
        return;
      }
      if (obj.event === 'infoDelivery' && obj.info && typeof obj.info === 'object') {
        const info = obj.info as {
          currentTime?: number;
          duration?: number;
          playerState?: number;
          volume?: number;
          muted?: boolean;
        };
        if (typeof info.volume === 'number' && Number.isFinite(info.volume)) {
          setVolume(Math.max(0, Math.min(100, Math.round(info.volume))));
        }
        if (typeof info.muted === 'boolean') {
          setIsMuted(info.muted);
        }
        if (typeof info.currentTime === 'number' && Number.isFinite(info.currentTime)) {
          setCurrentTime(info.currentTime);
        }
        if (typeof info.duration === 'number' && Number.isFinite(info.duration) && info.duration > 0) {
          setDuration(info.duration);
          tryRestoreIframePosition(iframeRef.current?.contentWindow);
        }
        if (info.playerState === 1) {
          iframePlayingRef.current = true;
          setIsPlaying(true);
        } else if (info.playerState === 2 || info.playerState === 0) {
          iframePlayingRef.current = false;
          setIsPlaying(false);
        }
        return;
      }

      // PlayerJS
      if (obj.event === 'play') {
        iframePlayingRef.current = true;
        setIsPlaying(true);
        iframeStateEventAtRef.current = Date.now();
      } else if (obj.event === 'pause') {
        iframePlayingRef.current = false;
        setIsPlaying(false);
        iframeStateEventAtRef.current = Date.now();
      } else if (obj.event === 'time' && typeof obj.data === 'number') {
        setCurrentTime(obj.data);
      } else if (obj.event === 'duration' && typeof obj.data === 'number') {
        setDuration(obj.data);
      }
    };

    window.addEventListener('message', onMessage);
    return () => {
      window.removeEventListener('message', onMessage);
      if (fallbackPlayTimerRef.current) {
        window.clearTimeout(fallbackPlayTimerRef.current);
        fallbackPlayTimerRef.current = null;
      }
    };
  }, [activeSource?.id, activeSource?.kind, activeSource?.url, iframeProviderKind, iframeReloadKey, initialTimeSeconds]);

  // Инициализация HLS.js или нативного MP4
  useEffect(() => {
    setStreamError(null);
    if (!activeSource || (activeSource.kind !== 'hls' && activeSource.kind !== 'mp4')) {
      // Для iframe фиксируем факт просмотра и серию, НЕ затирая сохранённый таймкод нулём
      if (activeSource) {
        onSaveProgress({
          season: item.type === 'tv' ? season : undefined,
          episode: item.type === 'tv' ? episode : undefined,
          lastSourceId: activeSource.id,
        });
      }
      return;
    }

    lastEmittedAtRef.current = 0;
    setCurrentTime(initialTimeSeconds);
    currentTimeRef.current = initialTimeSeconds;
    setDuration(0);
    durationRef.current = 0;

    const video = videoRef.current;
    if (!video) return;

    let hls: Hls | null = null;
    let onLoaded: (() => void) | null = null;
    const seekInitial = () => {
      if (initialTimeSeconds > 3 && Number.isFinite(video.duration)) {
        video.currentTime = Math.min(initialTimeSeconds, Math.max(0, video.duration - 5));
      }
    };

    if (activeSource.kind === 'hls' && Hls.isSupported()) {
      hls = new Hls({
        enableWorker: true,
        lowLatencyMode: false,
      });
      hlsRef.current = hls;
      hls.loadSource(activeSource.url);
      hls.attachMedia(video);
      hls.on(Hls.Events.MANIFEST_PARSED, () => {
        const uniqueHeights = Array.from(
          new Set(hls!.levels.map((l) => l.height).filter((h) => h > 0))
        ).sort((a, b) => b - a);
        if (uniqueHeights.length > 1) {
          setQualities([
            { id: 'auto', label: 'Авто' },
            ...uniqueHeights.map((h) => ({ id: String(h), label: `${h}p` })),
          ]);
          setCurrentQuality('auto');
        } else {
          setQualities([]);
          setCurrentQuality(undefined);
        }
        seekInitial();
        video.play().catch(() => undefined);
      });
      hls.on(Hls.Events.ERROR, (_event, data) => {
        if (data.fatal) {
          setStreamError('Поток временно не отвечает — попробуйте выбрать другой источник сверху.');
        }
      });
    } else {
      hlsRef.current = null;
      setQualities([]);
      setCurrentQuality(undefined);
      video.src = activeSource.url;
      onLoaded = () => {
        seekInitial();
        video.play().catch(() => undefined);
      };
      video.addEventListener('loadedmetadata', onLoaded, { once: true });
    }

    return () => {
      if (onLoaded) {
        video.removeEventListener('loadedmetadata', onLoaded);
      }
      hlsRef.current = null;
      if (hls) {
        hls.destroy();
      } else {
        video.pause();
        video.removeAttribute('src');
        video.load();
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeSource?.id, activeSource?.url, season, episode]);

  // Автосохранение прогресса каждые 5 секунд для видеопотока и iframe с таймкодом (Rutube/Kodik/YouTube)
  useEffect(() => {
    if (!activeSource || activeSource.kind === 'external') {
      return;
    }
    const timer = window.setInterval(() => {
      if (activeSource.kind === 'hls' || activeSource.kind === 'mp4') {
        const video = videoRef.current;
        if (video && !video.paused && video.currentTime > 1) {
          persistNow();
        }
      } else if (
        activeSource.kind === 'iframe' &&
        iframePlayingRef.current &&
        currentTimeRef.current > 2 &&
        durationRef.current > 0
      ) {
        persistNow();
      }
    }, 5000);
    return () => {
      window.clearInterval(timer);
    };
  }, [activeSource, persistNow]);

  // Горячие клавиши внутри плеера (работают для HLS/MP4 и iframe)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isInteractive =
        target?.tagName === 'INPUT' ||
        target?.tagName === 'TEXTAREA' ||
        target?.tagName === 'BUTTON' ||
        target?.tagName === 'A';

      if (e.key === 'Escape') {
        e.preventDefault();
        if (cinemaFullscreen) {
          setCinemaFullscreen(false);
          if (document.fullscreenElement) {
            document.exitFullscreen().catch(() => undefined);
          }
          return;
        }
        persistNow();
        onClose();
        return;
      }
      if (isInteractive) return;

      if (e.key === ' ' || e.key.toLowerCase() === 'k') {
        if (activeSource && activeSource.kind !== 'external') {
          e.preventDefault();
          togglePlay();
        }
        return;
      }
      if (e.key === 'ArrowLeft') {
        if (activeSource && activeSource.kind !== 'external') {
          e.preventDefault();
          seekBy(-15);
        }
        return;
      }
      if (e.key === 'ArrowRight') {
        if (activeSource && activeSource.kind !== 'external') {
          e.preventDefault();
          seekBy(15);
        }
        return;
      }
      if (e.key.toLowerCase() === 'f') {
        e.preventDefault();
        toggleFullscreen(false);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeSource, cinemaFullscreen, onClose, persistNow, seekBy, toggleFullscreen, togglePlay]);

  // Реакция на команды с мобильного пульта
  useEffect(() => {
    if (!remoteCommand || remoteCommand.seq <= lastHandledSeqRef.current) return;
    lastHandledSeqRef.current = remoteCommand.seq;

    if (remoteCommand.action === 'togglePlay') {
      togglePlay();
    } else if (remoteCommand.action === 'fullscreen') {
      toggleFullscreen(true);
    } else if (remoteCommand.action === 'seekBy') {
      const delta = typeof remoteCommand.value === 'number' ? remoteCommand.value : Number(remoteCommand.value || 0);
      if (Number.isFinite(delta) && delta !== 0) {
        seekBy(delta);
      }
    } else if (remoteCommand.action === 'seekTo') {
      const target = typeof remoteCommand.value === 'number' ? remoteCommand.value : Number(remoteCommand.value);
      if (Number.isFinite(target) && target >= 0) {
        seekTo(target);
      }
    } else if (remoteCommand.action === 'setQuality' && remoteCommand.value !== undefined) {
      selectQuality(String(remoteCommand.value));
    } else if (remoteCommand.action === 'selectSource' && remoteCommand.value !== undefined) {
      const targetId = String(remoteCommand.value);
      const found = sources.find((s) => s.id === targetId);
      if (found) {
        onSelectSource(found);
      }
    } else if (remoteCommand.action === 'back') {
      if (cinemaFullscreen) {
        toggleFullscreen(true);
        return;
      }
      persistNow();
      onClose();
    } else if (remoteCommand.action === 'setVolume' && remoteCommand.value !== undefined) {
      const nextVol = Number(remoteCommand.value);
      if (Number.isFinite(nextVol)) {
        applyVolume(nextVol);
      }
    } else if (remoteCommand.action === 'toggleMute') {
      toggleMute();
    } else if (remoteCommand.action === 'volumeStep') {
      const delta = Number(remoteCommand.value || 0);
      if (Number.isFinite(delta) && delta !== 0) {
        stepVolume(delta);
      }
    } else if (remoteCommand.action === 'setEpisode' && item.type === 'tv') {
      const nextSeason = Math.max(1, Math.floor(Number(remoteCommand.season || season)));
      const nextEpisode = Math.max(1, Math.floor(Number(remoteCommand.episode || 1)));
      switchEpisodeSmart(nextSeason, nextEpisode);
    } else if (remoteCommand.action === 'setSleepTimer') {
      applySleepTimer(remoteCommand.value ?? 0);
    } else if (remoteCommand.action === 'nextEpisode' && item.type === 'tv') {
      switchEpisodeSmart(season, episode + 1);
    } else if (remoteCommand.action === 'prevEpisode' && item.type === 'tv') {
      switchEpisodeSmart(season, Math.max(1, episode - 1));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [remoteCommand?.seq]);

  // Отправка живого состояния плеера на мобильный пульт (таймлайн, пауза, качества, источники)
  useEffect(() => {
    if (!onStateChange) return;
    const canSeek =
      activeSource?.kind === 'hls' ||
      activeSource?.kind === 'mp4' ||
      (activeSource?.kind === 'iframe' &&
        (iframeProviderKind === 'rutube' ||
          iframeProviderKind === 'youtube' ||
          iframeProviderKind === 'kodik' ||
          duration > 0));

    const playableSources = sources.filter((s) => s.kind !== 'external');
    const sourceList = (playableSources.length > 0 ? playableSources : sources).map((s) => ({
      id: s.id,
      label: s.label,
      provider: s.provider,
      kind: s.kind,
      translation: s.translation,
      isTrailer: s.isTrailer,
    }));

    const emit = () => {
      lastEmittedAtRef.current = Date.now();
      onStateChange({
        active: true,
        mediaId: item.id,
        title: item.title,
        mediaType: item.type,
        season: item.type === 'tv' ? season : undefined,
        episode: item.type === 'tv' ? episode : undefined,
        seasonsCount: item.seasonsCount,
        episodesCount: item.episodesCount,
        isPlaying,
        isFullscreen: isFullscreen || cinemaFullscreen,
        currentTime,
        duration,
        canSeek,
        volume,
        isMuted,
        canControlVolume,
        qualities,
        currentQuality,
        sources: sourceList,
        activeSourceId: activeSource?.id,
        provider: activeSource?.provider,
        sleepTimerEndsAt,
        sleepTimerMode,
      });
    };

    const elapsed = Date.now() - lastEmittedAtRef.current;
    if (elapsed >= 700) {
      emit();
      return;
    }

    const timer = window.setTimeout(emit, 700 - elapsed);
    return () => window.clearTimeout(timer);
  }, [
    activeSource?.id,
    activeSource?.kind,
    activeSource?.provider,
    canControlVolume,
    cinemaFullscreen,
    currentQuality,
    currentTime,
    duration,
    episode,
    iframeProviderKind,
    isFullscreen,
    isMuted,
    isPlaying,
    item.episodesCount,
    item.id,
    item.seasonsCount,
    item.title,
    item.type,
    onStateChange,
    qualities,
    season,
    sleepTimerEndsAt,
    sleepTimerMode,
    sources,
    volume,
  ]);

  const handleClose = () => {
    persistNow();
    if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => undefined);
    }
    onClose();
  };

  const isVideoElement =
    activeSource?.kind === 'hls' || activeSource?.kind === 'mp4';
  const effectiveFullscreen = isFullscreen || cinemaFullscreen;
  const hideChrome = cinemaFullscreen || (isVideoElement && !controlsVisible);

  return (
    <div
      ref={containerRef}
      onMouseMove={bumpControls}
      className="fixed inset-0 z-50 flex flex-col bg-black text-white"
    >
      {/* Верхняя панель: Назад + Заголовок + Переключатель источников в 1 клик */}
      {!cinemaFullscreen && (
        <div
          className={`flex flex-wrap items-center justify-between gap-3 border-b border-white/10 bg-[#14161D]/95 px-4 py-3 backdrop-blur transition-opacity duration-200 ${
            hideChrome ? 'pointer-events-none opacity-0' : 'opacity-100'
          }`}
        >
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={handleClose}
              className="flex items-center gap-2 rounded-2xl bg-white/10 px-4 py-2.5 text-base font-bold text-white transition hover:bg-orange-500 hover:text-slate-950"
            >
              <ArrowLeft className="h-5 w-5" />
              Назад
            </button>

            <div>
              <div className="text-lg font-extrabold leading-tight text-white">
                {item.title}
                {item.type === 'tv' && (
                  <span className="ml-2 text-orange-400">
                    • С{season} Е{episode}
                  </span>
                )}
              </div>
              {activeSource?.note && (
                <div className="text-xs text-slate-400">{activeSource.note}</div>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {item.type === 'tv' && onChangeEpisode && (
              <div className="flex items-center gap-1.5 rounded-2xl bg-white/5 p-1">
                <button
                  type="button"
                  onClick={() => switchEpisodeSmart(season, Math.max(1, episode - 1))}
                  disabled={episode <= 1 || isSwitchingEpisode}
                  className="flex items-center gap-1 rounded-xl px-3 py-2 text-sm font-bold text-slate-200 transition hover:bg-white/10 disabled:opacity-40"
                >
                  <SkipBack className="h-4 w-4" />
                  Пред. серия
                </button>
                <button
                  type="button"
                  onClick={() => switchEpisodeSmart(season, episode + 1)}
                  disabled={isSwitchingEpisode}
                  className="flex items-center gap-1 rounded-xl bg-orange-500/20 px-3 py-2 text-sm font-bold text-orange-300 transition hover:bg-orange-500 hover:text-slate-950 disabled:opacity-40"
                >
                  {isSwitchingEpisode ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <>
                      След. серия
                      <SkipForward className="h-4 w-4" />
                    </>
                  )}
                </button>
              </div>
            )}

            {/* Кнопка таймера сна */}
            <div className="relative">
              <button
                type="button"
                onClick={() => setSleepMenuOpen((prev) => !prev)}
                className={`flex items-center gap-2 rounded-2xl px-4 py-2.5 text-sm font-bold transition ${
                  sleepTimerMode !== 'off'
                    ? 'bg-indigo-500/30 text-indigo-200 ring-1 ring-indigo-400/60'
                    : 'bg-white/10 text-white hover:bg-orange-500 hover:text-slate-950'
                }`}
              >
                <Moon className="h-4 w-4" />
                {sleepTimerMode === 'minutes'
                  ? `Сон: ${Math.max(1, Math.ceil(sleepRemainingSec / 60))} мин`
                  : sleepTimerMode === 'episode'
                    ? 'Сон: до конца'
                    : 'Таймер сна'}
              </button>

              {sleepMenuOpen && (
                <div className="absolute right-0 top-12 z-30 w-56 space-y-1 rounded-2xl border border-white/15 bg-[#1B1E28] p-2 shadow-2xl">
                  {[
                    { val: 0, label: 'Выключить таймер' },
                    { val: 30, label: 'Через 30 минут' },
                    { val: 60, label: 'Через 60 минут' },
                    { val: 90, label: 'Через 90 минут' },
                    ...(isVideoElement ? [{ val: 'episode', label: 'До конца серии / фильма' }] : []),
                  ].map((opt) => (
                    <button
                      key={String(opt.val)}
                      type="button"
                      onClick={() => applySleepTimer(opt.val)}
                      className="flex w-full items-center justify-between rounded-xl px-3 py-2 text-left text-sm font-bold text-slate-200 transition hover:bg-orange-500 hover:text-slate-950"
                    >
                      <span>{opt.label}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => toggleFullscreen(false)}
              className="flex items-center gap-2 rounded-2xl bg-white/10 px-4 py-2.5 text-sm font-bold text-white transition hover:bg-orange-500 hover:text-slate-950"
            >
              {effectiveFullscreen ? (
                <>
                  <Minimize className="h-5 w-5" />
                  Обычный экран
                </>
              ) : (
                <>
                  <Maximize className="h-5 w-5" />
                  На весь экран
                </>
              )}
            </button>
          </div>
        </div>
      )}

      {/* Быстрый переключатель источников / балансеров */}
      {!cinemaFullscreen && sources.length > 0 && (
        <div
          className={`flex items-center gap-2 overflow-x-auto border-b border-white/10 bg-[#191B24]/95 px-4 py-2.5 transition-opacity duration-200 ${
            hideChrome ? 'pointer-events-none opacity-0' : 'opacity-100'
          }`}
        >
          <span className="shrink-0 text-xs font-bold uppercase tracking-wider text-slate-400">
            Источник:
          </span>
          {sources.map((src) => {
            const active = src.id === activeSource?.id;
            return (
              <button
                key={src.id}
                type="button"
                onClick={() => onSelectSource(src)}
                className={`shrink-0 rounded-xl px-3.5 py-2 text-sm font-bold transition ${
                  active
                    ? 'bg-orange-500 text-slate-950 shadow-foxGlow'
                    : 'bg-white/10 text-slate-200 hover:bg-white/20'
                }`}
              >
                {src.label}
              </button>
            );
          })}
        </div>
      )}

      {/* Основная область видео */}
      <div className="relative flex flex-1 items-center justify-center overflow-hidden bg-black">
        {cinemaFullscreen && (
          <div
            onMouseEnter={revealPanelHint}
            onMouseMove={revealPanelHint}
            className="absolute right-0 top-0 z-20 flex h-20 w-44 items-start justify-end p-4"
          >
            <button
              type="button"
              onClick={() => toggleFullscreen(false)}
              className={`flex items-center gap-2 rounded-2xl bg-black/70 px-4 py-2 text-sm font-bold text-white backdrop-blur transition-opacity duration-300 hover:bg-orange-500 hover:text-slate-950 ${
                panelHintVisible ? 'opacity-95' : 'pointer-events-none opacity-0'
              }`}
              title="Показать панель плеера (Esc / F)"
            >
              <Minimize className="h-4 w-4" />
              Панель
            </button>
          </div>
        )}
        {!activeSource && (
          <div className="max-w-lg space-y-4 p-8 text-center">
            <div className="text-2xl font-extrabold text-white">
              Источники видео не найдены
            </div>
            <p className="text-base text-slate-300">
              Попробуйте вернуться назад и выбрать другую озвучку или подключить профильный сайт в парсерах.
            </p>
          </div>
        )}

        {activeSource && isVideoElement && (
          <>
            <video
              ref={videoRef}
              onClick={togglePlay}
              onTimeUpdate={() => {
                if (videoRef.current) {
                  setCurrentTime(videoRef.current.currentTime);
                }
              }}
              onLoadedMetadata={() => {
                if (videoRef.current) {
                  setDuration(videoRef.current.duration || 0);
                }
              }}
              onPlay={() => setIsPlaying(true)}
              onPause={() => {
                setIsPlaying(false);
                persistNow();
              }}
              onVolumeChange={() => {
                if (videoRef.current) {
                  setIsMuted(videoRef.current.muted);
                  setVolume(Math.round(videoRef.current.volume * 100));
                }
              }}
              onEnded={() => {
                persistNow();
                if (sleepTimerModeRef.current === 'episode') {
                  pauseForSleep();
                  return;
                }
                const next = computeNextEpisode();
                if (next) {
                  setUpNextCountdown({ ...next, secondsLeft: 10 });
                }
              }}
              playsInline
              className="h-full w-full object-contain"
            >
              {activeSource.subtitles?.map((sub) => (
                <track
                  key={sub.id}
                  kind="subtitles"
                  src={sub.url}
                  srcLang={sub.lang}
                  label={sub.label}
                />
              ))}
            </video>

            {activeSource.codecWarning && !codecHintDismissed && (
              <div className="absolute left-6 top-6 z-20 flex max-w-lg items-start gap-3 rounded-2xl border border-amber-400/40 bg-black/80 px-4 py-3 text-xs text-amber-100 backdrop-blur">
                <span>{activeSource.codecWarning}</span>
                <button
                  type="button"
                  onClick={() => setCodecHintDismissed(true)}
                  className="shrink-0 rounded-lg bg-white/10 px-2 py-1 font-bold text-white hover:bg-white/20"
                >
                  Понятно
                </button>
              </div>
            )}

            {upNextCountdown && (
              <div className="absolute bottom-28 right-6 z-30 w-80 space-y-3 rounded-3xl border border-orange-400/60 bg-[#181A24]/95 p-5 shadow-2xl backdrop-blur">
                <div className="text-xs font-extrabold uppercase tracking-wider text-orange-300">
                  Следующая серия через {upNextCountdown.secondsLeft} сек
                </div>
                <div className="text-lg font-extrabold text-white">
                  {item.title} • С{upNextCountdown.season} Е{upNextCountdown.episode}
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      const next = upNextCountdown;
                      setUpNextCountdown(null);
                      switchEpisodeSmart(next.season, next.episode);
                    }}
                    className="flex-1 rounded-xl bg-orange-500 py-2.5 text-sm font-extrabold text-slate-950 hover:bg-orange-400"
                  >
                    Включить сейчас
                  </button>
                  <button
                    type="button"
                    onClick={() => setUpNextCountdown(null)}
                    className="rounded-xl bg-white/10 px-4 py-2.5 text-sm font-bold text-slate-200 hover:bg-white/20"
                  >
                    Отмена
                  </button>
                </div>
              </div>
            )}

            {streamError && (
              <div className="absolute inset-x-6 top-8 mx-auto max-w-xl rounded-2xl border border-red-500/40 bg-red-950/90 p-5 text-center text-base font-semibold text-red-100">
                {streamError}
              </div>
            )}

            {/* Нижняя панель управления HLS/MP4 */}
            <div
              className={`absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/95 via-black/75 to-transparent px-6 pb-6 pt-12 transition-opacity duration-200 ${
                controlsVisible ? 'opacity-100' : 'pointer-events-none opacity-0'
              }`}
            >
              <div className="mb-4 flex items-center gap-4">
                <span className="w-20 text-right font-mono text-sm font-bold text-slate-200">
                  {formatTime(currentTime)}
                </span>
                <input
                  type="range"
                  min={0}
                  max={duration > 0 ? duration : 100}
                  value={currentTime}
                  onChange={(e) => {
                    const val = Number(e.target.value);
                    if (videoRef.current) {
                      videoRef.current.currentTime = val;
                    }
                    setCurrentTime(val);
                  }}
                  className="h-3 flex-1 cursor-pointer accent-orange-500"
                />
                <span className="w-20 font-mono text-sm font-bold text-slate-400">
                  {formatTime(duration)}
                </span>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-4">
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => seekBy(-15)}
                    className="flex h-14 items-center gap-2 rounded-2xl bg-white/10 px-5 text-base font-bold transition hover:bg-white/20"
                  >
                    <RotateCcw className="h-5 w-5" />
                    −15с
                  </button>

                  <button
                    type="button"
                    onClick={togglePlay}
                    className="flex h-14 items-center gap-2 rounded-2xl bg-orange-500 px-7 text-lg font-extrabold text-slate-950 shadow-foxGlow transition hover:bg-orange-400"
                  >
                    {isPlaying ? (
                      <>
                        <Pause className="h-6 w-6 fill-slate-950" />
                        Пауза
                      </>
                    ) : (
                      <>
                        <Play className="h-6 w-6 fill-slate-950" />
                        Смотреть
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => seekBy(15)}
                    className="flex h-14 items-center gap-2 rounded-2xl bg-white/10 px-5 text-base font-bold transition hover:bg-white/20"
                  >
                    +15с
                    <RotateCw className="h-5 w-5" />
                  </button>
                </div>

                <div className="flex items-center gap-3">
                  {activeSource.subtitles && activeSource.subtitles.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        const subs = activeSource.subtitles || [];
                        if (activeSubId === 'off') {
                          setActiveSubId(subs[0].id);
                        } else {
                          const idx = subs.findIndex((s) => s.id === activeSubId);
                          setActiveSubId(idx + 1 < subs.length ? subs[idx + 1].id : 'off');
                        }
                      }}
                      className={`flex h-14 items-center gap-2 rounded-2xl px-4 text-sm font-bold transition ${
                        activeSubId !== 'off'
                          ? 'bg-orange-500 text-slate-950'
                          : 'bg-white/10 text-white hover:bg-white/20'
                      }`}
                    >
                      <Subtitles className="h-5 w-5" />
                      {activeSubId === 'off'
                        ? 'Субтитры'
                        : activeSource.subtitles.find((s) => s.id === activeSubId)?.label || 'Вкл'}
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={toggleMute}
                    className="flex h-14 items-center gap-2 rounded-2xl bg-white/10 px-5 text-base font-bold transition hover:bg-white/20"
                  >
                    {isMuted || volume === 0 ? (
                      <VolumeX className="h-5 w-5 text-orange-400" />
                    ) : (
                      <Volume2 className="h-5 w-5" />
                    )}
                    {isMuted || volume === 0 ? 'Без звука' : `${volume}%`}
                  </button>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    value={isMuted ? 0 : volume}
                    onChange={(e) => applyVolume(Number(e.target.value))}
                    aria-label="Громкость"
                    className="hidden h-2.5 w-28 cursor-pointer accent-orange-500 sm:block"
                  />
                </div>
              </div>
            </div>
          </>
        )}

        {sleepNotice && (
          <div className="absolute inset-x-6 top-8 z-30 mx-auto flex max-w-xl items-center justify-between gap-4 rounded-2xl border border-indigo-400/50 bg-[#1B1E2E]/95 px-5 py-4 text-base font-bold text-indigo-100 shadow-2xl backdrop-blur">
            <span>{sleepNotice}</span>
            <button
              type="button"
              onClick={() => setSleepNotice(null)}
              className="shrink-0 rounded-xl bg-white/10 px-3 py-1.5 text-sm font-bold text-white hover:bg-orange-500 hover:text-slate-950"
            >
              Ок
            </button>
          </div>
        )}

        {activeSource && activeSource.kind === 'iframe' && (
          <iframe
            ref={iframeRef}
            key={`${activeSource.id}-${iframeReloadKey}`}
            src={iframeSrc}
            title={item.title}
            allowFullScreen
            allow="autoplay; fullscreen; encrypted-media; picture-in-picture"
            referrerPolicy="no-referrer-when-downgrade"
            onLoad={() => {
              if (iframeProviderKind === 'youtube') {
                try {
                  iframeRef.current?.contentWindow?.postMessage(
                    JSON.stringify({ event: 'listening' }),
                    '*'
                  );
                } catch {
                  // Игнорируем
                }
              }
            }}
            className="h-full w-full border-0 bg-black"
          />
        )}

        {activeSource && activeSource.kind === 'external' && (
          <div className="max-w-xl space-y-5 rounded-3xl border border-cinema-border bg-cinema-card p-8 text-center">
            <div className="text-2xl font-extrabold text-white">
              {activeSource.label}
            </div>
            <p className="text-base text-slate-300">
              {activeSource.note ||
                'Этот источник открывается на сайте видеохостинга в отдельной вкладке браузера.'}
            </p>
            <a
              href={activeSource.url}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-3 rounded-2xl bg-orange-500 px-7 py-4 text-lg font-extrabold text-slate-950 shadow-foxGlow transition hover:bg-orange-400"
            >
              <ExternalLink className="h-6 w-6" />
              Открыть в новой вкладке
            </a>
          </div>
        )}
      </div>
    </div>
  );
};
