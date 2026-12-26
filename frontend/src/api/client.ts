import {
  EpisodeBrief,
  MediaItem,
  NewEpisodeUpdate,
  PersonFilmography,
  RemoteCommand,
  RemoteInfo,
  StreamSource,
  SystemDiagnostics,
  UserDataState,
  UserSettings,
} from '../types';

const ITEM_CACHE_PREFIX = 'lisa_cinema_item_';

export function rememberClientItem(item: MediaItem): void {
  try {
    sessionStorage.setItem(`${ITEM_CACHE_PREFIX}${item.id}`, JSON.stringify(item));
  } catch {
    // Игнорируем переполнение sessionStorage
  }
}

export function getCachedClientItem(id: string): MediaItem | null {
  try {
    const raw = sessionStorage.getItem(`${ITEM_CACHE_PREFIX}${id}`);
    return raw ? (JSON.parse(raw) as MediaItem) : null;
  } catch {
    return null;
  }
}

export function posterFallbackUrl(id: string): string {
  return `/api/mock-poster/${encodeURIComponent(id)}.svg`;
}

export function backdropFallbackUrl(id: string): string {
  return `/api/mock-backdrop/${encodeURIComponent(id)}.svg`;
}

export function applyImageFallback(
  img: HTMLImageElement,
  fallbackUrl: string
): void {
  if (img.dataset.fallbackApplied === '1') return;
  img.dataset.fallbackApplied = '1';
  img.src = fallbackUrl;
}

async function fetchJson<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, {
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers || {}),
    },
    ...init,
  });

  if (!response.ok) {
    const text = await response.text().catch(() => '');
    throw new Error(text || `Ошибка запроса (${response.status})`);
  }

  return (await response.json()) as T;
}

export const api = {
  getHome() {
    return fetchJson<{
      mockMode: boolean;
      hero: MediaItem;
      heroCandidates?: MediaItem[];
      freshTurkish: MediaItem[];
      newMovies: MediaItem[];
      cozyRomComs?: MediaItem[];
      grippingThrillers?: MediaItem[];
      belovedClassics?: MediaItem[];
      topHorrors: MediaItem[];
    }>('/api/catalog/home');
  },

  getTurkish(params: {
    tab: 'new' | 'popular' | 'rare';
    genre?: string;
    q?: string;
    page?: number;
  }) {
    const search = new URLSearchParams({
      tab: params.tab,
      genre: params.genre || 'all',
      q: params.q || '',
      page: String(params.page || 1),
    });
    return fetchJson<{
      mockMode: boolean;
      items: MediaItem[];
      page: number;
      totalPages: number;
      hasMore: boolean;
    }>(`/api/catalog/turkish?${search.toString()}`);
  },

  getMovies(params: {
    sort: 'new' | 'popular' | 'rating';
    genre?: string;
    yearRange?: string;
    country?: string;
    page?: number;
  }) {
    const search = new URLSearchParams({
      sort: params.sort,
      genre: params.genre || 'all',
      yearRange: params.yearRange || 'all',
      country: params.country || 'all',
      page: String(params.page || 1),
    });
    return fetchJson<{
      mockMode: boolean;
      items: MediaItem[];
      page: number;
      totalPages: number;
      hasMore: boolean;
    }>(`/api/catalog/movies?${search.toString()}`);
  },

  getRandomMovie(params?: {
    genre?: string;
    country?: string;
    yearRange?: string;
    exclude?: string[];
  }) {
    const search = new URLSearchParams({
      genre: params?.genre || 'all',
      country: params?.country || 'all',
      yearRange: params?.yearRange || 'all',
    });
    if (params?.exclude && params.exclude.length > 0) {
      search.set('exclude', params.exclude.join(','));
    }
    return fetchJson<{ item: MediaItem | null }>(`/api/catalog/movies/random?${search.toString()}`);
  },

  getMood(mood: string) {
    return fetchJson<{
      mood: string;
      title: string;
      subtitle: string;
      items: MediaItem[];
    }>(`/api/catalog/mood/${encodeURIComponent(mood)}`);
  },

  getTvSeasonEpisodes(tmdbId: number, season: number) {
    return fetchJson<{ episodes: EpisodeBrief[] }>(
      `/api/catalog/tv/${encodeURIComponent(String(tmdbId))}/season/${encodeURIComponent(String(season))}`
    );
  },

  getPerson(personId: number) {
    return fetchJson<{ person: PersonFilmography }>(
      `/api/catalog/person/${encodeURIComponent(String(personId))}`
    );
  },

  getNewEpisodes() {
    return fetchJson<{ updates: NewEpisodeUpdate[] }>('/api/catalog/new-episodes');
  },

  getHorrors() {
    return fetchJson<{
      mockMode: boolean;
      collections: {
        newHorrors: MediaItem[];
        topRated: MediaItem[];
        mysteryThrillers: MediaItem[];
        classics: MediaItem[];
      };
    }>('/api/catalog/horror');
  },

  getHorrorsPage(params: {
    tab: 'newHorrors' | 'topRated' | 'mysteryThrillers' | 'classics';
    page?: number;
  }) {
    const search = new URLSearchParams({
      tab: params.tab,
      page: String(params.page || 1),
    });
    return fetchJson<{
      mockMode: boolean;
      items: MediaItem[];
      page: number;
      totalPages: number;
      hasMore: boolean;
    }>(`/api/catalog/horror/list?${search.toString()}`);
  },

  search(
    q: string,
    category: 'all' | 'turkish' | 'movie' | 'horror',
    signal?: AbortSignal
  ) {
    const search = new URLSearchParams({ q, category });
    return fetchJson<{
      mockMode: boolean;
      catalogItems: MediaItem[];
      providerItems: MediaItem[];
      mergedItems?: MediaItem[];
      suggestions?: MediaItem[];
    }>(`/api/catalog/search?${search.toString()}`, { signal });
  },

  async getItem(id: string): Promise<MediaItem> {
    try {
      const data = await fetchJson<{ item: MediaItem }>(
        `/api/catalog/item/${encodeURIComponent(id)}`
      );
      rememberClientItem(data.item);
      return data.item;
    } catch (err) {
      const cached = getCachedClientItem(id);
      if (cached) return cached;
      throw err;
    }
  },

  resolveStreams(item: MediaItem, season?: number, episode?: number) {
    return fetchJson<{ streams: StreamSource[] }>('/api/streams/resolve', {
      method: 'POST',
      body: JSON.stringify({ item, season, episode }),
    });
  },

  getUserState() {
    return fetchJson<UserDataState>('/api/user/state');
  },

  toggleFavorite(item: MediaItem) {
    return fetchJson<{ added: boolean; state: UserDataState }>('/api/user/favorites/toggle', {
      method: 'POST',
      body: JSON.stringify({ item }),
    });
  },

  toggleWatchLater(item: MediaItem) {
    return fetchJson<{ added: boolean; state: UserDataState }>('/api/user/watch-later/toggle', {
      method: 'POST',
      body: JSON.stringify({ item }),
    });
  },

  saveProgress(payload: {
    item: MediaItem;
    positionSeconds?: number;
    durationSeconds?: number;
    progressPercent?: number;
    season?: number;
    episode?: number;
    completed?: boolean;
    lastSourceId?: string;
  }) {
    return fetchJson<{ state: UserDataState }>('/api/user/progress', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  saveProgressBeacon(payload: {
    item: MediaItem;
    positionSeconds?: number;
    durationSeconds?: number;
    progressPercent?: number;
    season?: number;
    episode?: number;
    completed?: boolean;
    lastSourceId?: string;
  }) {
    try {
      if (typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function') {
        const blob = new Blob([JSON.stringify(payload)], { type: 'application/json' });
        navigator.sendBeacon('/api/user/progress', blob);
        return;
      }
    } catch {
      // Переходим к обычному fetch keepalive
    }
    fetch('/api/user/progress', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      keepalive: true,
    }).catch(() => undefined);
  },

  removeProgress(mediaId: string) {
    return fetchJson<{ state: UserDataState }>(
      `/api/user/progress/${encodeURIComponent(mediaId)}`,
      { method: 'DELETE' }
    );
  },

  saveRecommendation(item: MediaItem, note: string) {
    return fetchJson<{ state: UserDataState }>('/api/user/recommendations', {
      method: 'POST',
      body: JSON.stringify({ item, note }),
    });
  },

  removeRecommendation(mediaId: string) {
    return fetchJson<{ state: UserDataState }>(
      `/api/user/recommendations/${encodeURIComponent(mediaId)}`,
      { method: 'DELETE' }
    );
  },

  addRecentSearch(query: string) {
    return fetchJson<{ state: UserDataState }>('/api/user/recent-searches', {
      method: 'POST',
      body: JSON.stringify({ query }),
    });
  },

  clearRecentSearches() {
    return fetchJson<{ state: UserDataState }>('/api/user/recent-searches', {
      method: 'DELETE',
    });
  },

  updateSettings(patch: Partial<UserSettings>) {
    return fetchJson<{ state: UserDataState }>('/api/user/settings', {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
  },

  importUserState(data: Partial<UserDataState>) {
    return fetchJson<{ state: UserDataState }>('/api/user/import', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },

  getRemoteInfo() {
    return fetchJson<RemoteInfo>('/api/remote/info');
  },

  getLocalLibrary(params?: { refresh?: boolean; q?: string }) {
    const search = new URLSearchParams();
    if (params?.refresh) search.set('refresh', '1');
    if (params?.q) search.set('q', params.q);
    const qs = search.toString();
    return fetchJson<{ dir: string; items: MediaItem[]; total: number }>(
      `/api/local/library${qs ? `?${qs}` : ''}`
    );
  },

  openLocalFolder() {
    return fetchJson<{ ok: boolean; dir: string }>('/api/local/open-folder', {
      method: 'POST',
    });
  },

  getSystemDiagnostics(ping = false) {
    return fetchJson<SystemDiagnostics>(`/api/system/diagnostics${ping ? '?ping=1' : ''}`);
  },

  clearSystemCache() {
    return fetchJson<{ ok: boolean; removedFiles: number; freedBytes: number }>(
      '/api/system/cache/clear',
      { method: 'POST' }
    );
  },

  sendRemoteCommand(command: RemoteCommand) {
    return fetchJson<{ ok: boolean; connectedTvs: number; connectedRemotes: number }>(
      '/api/remote/command',
      {
        method: 'POST',
        body: JSON.stringify(command),
      }
    );
  },

  sendHostAction(
    action:
      | 'mediaPlayPause'
      | 'toggleBrowserFullscreen'
      | 'volumeUp'
      | 'volumeDown'
      | 'volumeMute'
      | 'turnOffDisplay'
  ) {
    return fetchJson<{ ok: boolean }>('/api/remote/host-action', {
      method: 'POST',
      body: JSON.stringify({ action }),
    });
  },
};

export function createWsUrl(): string {
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${protocol}//${window.location.host}/ws`;
}
