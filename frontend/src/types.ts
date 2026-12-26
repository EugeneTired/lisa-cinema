export type MediaType = 'movie' | 'tv';

export type MediaCategory = 'turkish' | 'movie' | 'horror' | 'provider' | 'local';

export interface SubtitleTrack {
  id: string;
  label: string;
  lang: string;
  url: string;
}

export interface LocalEpisodeInfo {
  season: number;
  episode: number;
  fileId: string;
  fileName: string;
  sizeBytes: number;
  subtitles?: SubtitleTrack[];
}

export interface CastMember {
  id: number;
  name: string;
  character?: string;
  profileUrl?: string;
}

export interface SeasonSummary {
  seasonNumber: number;
  name: string;
  episodeCount: number;
  airDate?: string;
  posterUrl?: string;
}

export interface EpisodeBrief {
  seasonNumber: number;
  episodeNumber: number;
  name: string;
  airDate?: string;
  overview?: string;
  stillUrl?: string;
}

export interface MediaItem {
  id: string;
  source: 'tmdb' | 'mock' | 'provider' | 'local';
  tmdbId?: number;
  kinopoiskId?: number;
  imdbId?: string;
  type: MediaType;
  category: MediaCategory;
  title: string;
  originalTitle?: string;
  year: number;
  rating: number;
  kpRating?: number;
  overview: string;
  posterUrl: string;
  backdropUrl?: string;
  genres: string[];
  genreIds?: number[];
  runtimeMinutes?: number;
  seasonsCount?: number;
  episodesCount?: number;
  originCountry?: string[];
  providerName?: string;
  providerUrl?: string;
  foundInProviders?: boolean;
  tagline?: string;
  trailerUrl?: string;
  trailerTitle?: string;
  cast?: CastMember[];
  similar?: MediaItem[];
  seasons?: SeasonSummary[];
  lastEpisode?: EpisodeBrief;
  nextEpisode?: EpisodeBrief;
  localEpisodes?: LocalEpisodeInfo[];
}

export interface StreamSource {
  id: string;
  provider: string;
  label: string;
  kind: 'hls' | 'mp4' | 'iframe' | 'external';
  url: string;
  quality?: string;
  translation?: string;
  isDemo?: boolean;
  isTrailer?: boolean;
  note?: string;
  subtitles?: SubtitleTrack[];
  codecWarning?: string;
}

export interface WatchProgress {
  mediaId: string;
  item: MediaItem;
  updatedAt: number;
  positionSeconds: number;
  durationSeconds: number;
  progressPercent: number;
  season?: number;
  episode?: number;
  completed?: boolean;
  lastSourceId?: string;
}

export type UiScale = 'normal' | 'large' | 'xlarge';

export interface UserSettings {
  uiScale: UiScale;
  sleepTurnOffDisplay: boolean;
}

export interface PersonalRecommendation {
  mediaId: string;
  item: MediaItem;
  note: string;
  addedAt: number;
}

export interface UserDataState {
  favorites: MediaItem[];
  watchLater: MediaItem[];
  history: WatchProgress[];
  recommendations?: PersonalRecommendation[];
  recentSearches?: string[];
  settings?: UserSettings;
}

export interface NewEpisodeUpdate {
  mediaId: string;
  item: MediaItem;
  latestSeason: number;
  latestEpisode: number;
  episodeName?: string;
  airDate?: string;
  watchedSeason?: number;
  watchedEpisode?: number;
}

export interface PersonFilmography {
  id: number;
  name: string;
  biography?: string;
  profileUrl?: string;
  items: MediaItem[];
}

export interface SystemDiagnostics {
  app: string;
  mockMode: boolean;
  keys: {
    tmdb: boolean;
    kinopoisk: boolean;
    youtube: boolean;
  };
  network: {
    lanIp: string;
    port: number;
    connectedTvs: number;
    connectedRemotes: number;
  };
  cache: {
    apiFiles: number;
    apiBytes: number;
    imageFiles: number;
    imageBytes: number;
    totalBytes: number;
  };
  localLibrary: {
    dir: string;
    itemsCount: number;
  };
  userCounts: {
    favorites: number;
    watchLater: number;
    history: number;
    recommendations: number;
  };
  parsers: Array<{
    id: string;
    name: string;
    mode: string;
    baseUrl: string;
    categories: string[];
  }>;
  checks?: {
    tmdb?: { ok: boolean; latencyMs: number };
    kinobox?: { ok: boolean; latencyMs: number };
    parsers?: Array<{ id: string; name: string; ok: boolean; latencyMs: number }>;
  };
  uptimeSeconds: number;
}

export interface RemoteInfo {
  ip: string;
  port: number;
  remoteUrl: string;
  tvUrl: string;
  mockMode: boolean;
  connectedTvs: number;
  connectedRemotes: number;
}

export type RemoteControlAction =
  | 'togglePlay'
  | 'back'
  | 'fullscreen'
  | 'nextEpisode'
  | 'prevEpisode'
  | 'setEpisode'
  | 'seekBy'
  | 'seekTo'
  | 'setQuality'
  | 'selectSource'
  | 'setVolume'
  | 'toggleMute'
  | 'volumeStep'
  | 'setSleepTimer';

export interface PlayerQualityOption {
  id: string;
  label: string;
}

export interface PlayerSourceOption {
  id: string;
  label: string;
  provider: string;
  kind: StreamSource['kind'];
  translation?: string;
  isTrailer?: boolean;
}

export interface RemotePlayerState {
  active: boolean;
  onDetailsPage?: boolean;
  mediaId?: string;
  title?: string;
  mediaType?: MediaType;
  season?: number;
  episode?: number;
  seasonsCount?: number;
  episodesCount?: number;
  isPlaying: boolean;
  isFullscreen: boolean;
  currentTime: number;
  duration: number;
  canSeek: boolean;
  volume?: number;
  isMuted?: boolean;
  canControlVolume?: boolean;
  qualities: PlayerQualityOption[];
  currentQuality?: string;
  sources: PlayerSourceOption[];
  activeSourceId?: string;
  provider?: string;
  sleepTimerEndsAt?: number | null;
  sleepTimerMode?: 'off' | 'minutes' | 'episode';
}

export type RemoteCommand =
  | { type: 'OPEN_MEDIA'; item: MediaItem; autoplay?: boolean }
  | { type: 'SEARCH'; query: string; category?: 'all' | 'turkish' | 'movie' | 'horror' }
  | { type: 'NAVIGATE'; path: string }
  | {
      type: 'PLAYER_CONTROL';
      action: RemoteControlAction;
      value?: number | string;
      season?: number;
      episode?: number;
    }
  | { type: 'PLAYER_STATE'; state: RemotePlayerState }
  | { type: 'TV_STATE'; path: string; title?: string }
  | { type: 'PRESENCE'; connectedTvs: number; connectedRemotes: number }
  | { type: 'USER_STATE_UPDATED'; state: UserDataState };
