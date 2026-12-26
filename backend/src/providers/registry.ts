import { isMockMode } from '../config';
import { fileCache } from '../services/cache';
import { localLibraryService } from '../services/localLibrary';
import { MediaCategory, MediaItem, StreamSource } from '../types';
import { CustomSiteParserProvider } from './customParser';
import { FallbackSearchProvider } from './fallbackSearch';
import { InternetArchiveProvider } from './internetArchive';
import { KinoboxProvider } from './kinobox';
import { VideoProvider } from './types';

const DEMO_HLS_STREAM: StreamSource = {
  id: 'demo-hls-mux',
  provider: 'Демо-плеер',
  label: 'Тестовый поток HLS (проверка плеера и таймкода)',
  kind: 'hls',
  url: 'https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8',
  quality: '1080p',
  translation: 'Демо-проверка hls.js',
  isDemo: true,
  note: 'Безопасный тестовый видеопоток для проверки перемотки, паузы и сохранения времени просмотра.',
};

const MAX_MEMORY_ITEMS = 600;

class ProviderRegistry {
  private readonly kinobox = new KinoboxProvider();
  private readonly customParser = new CustomSiteParserProvider();
  private readonly internetArchive = new InternetArchiveProvider();
  private readonly fallbackSearch = new FallbackSearchProvider();
  private readonly memoryItems = new Map<string, MediaItem>();

  get providers(): VideoProvider[] {
    return [this.kinobox, this.customParser, this.internetArchive, this.fallbackSearch];
  }

  rememberItems(items: MediaItem[]): void {
    for (const item of items) {
      const existed = this.memoryItems.get(item.id);
      // Обновляем порядок LRU в памяти
      this.memoryItems.delete(item.id);
      this.memoryItems.set(item.id, item);

      if (this.memoryItems.size > MAX_MEMORY_ITEMS) {
        const oldestKey = this.memoryItems.keys().next().value;
        if (oldestKey !== undefined) {
          this.memoryItems.delete(oldestKey);
        }
      }

      // На диск сохраняем только карточки внешних парсеров (TMDB и mock восстанавливаются по ID),
      // и не перезаписываем файл повторно, если карточка уже в памяти без изменений
      if (
        item.source === 'provider' &&
        (!existed || existed.providerUrl !== item.providerUrl || existed.title !== item.title)
      ) {
        fileCache.set(`media-item:${item.id}`, item, 86400);
      }
    }
  }

  getRememberedItem(id: string): MediaItem | null {
    const inMemory = this.memoryItems.get(id);
    if (inMemory) return inMemory;
    return fileCache.get<MediaItem>(`media-item:${id}`);
  }

  async searchProviders(
    query: string,
    category: MediaCategory | 'all' = 'all'
  ): Promise<MediaItem[]> {
    const settled = await Promise.allSettled(
      this.providers.filter((p) => p.enabled).map((p) => p.search(query, category))
    );

    const items: MediaItem[] = [];
    const seenTitles = new Set<string>();

    for (const res of settled) {
      if (res.status !== 'fulfilled') continue;
      for (const item of res.value) {
        const key = `${item.title.toLowerCase()}::${item.year}`;
        if (seenTitles.has(key)) continue;
        seenTitles.add(key);
        items.push({ ...item, foundInProviders: true });
      }
    }

    this.rememberItems(items);
    return items;
  }

  async getCustomRareItems(query = ''): Promise<MediaItem[]> {
    const items = await this.customParser.search(query, 'turkish');
    this.rememberItems(items);
    return items;
  }

  getCustomParserConfigs() {
    return this.customParser.getActiveConfigs();
  }

  async getStreamsForItem(
    item: MediaItem,
    season?: number,
    episode?: number
  ): Promise<StreamSource[]> {
    this.rememberItems([item]);

    // Локальные файлы с ПК отдаём сразу напрямую без сетевых запросов
    if (item.source === 'local' || item.id.startsWith('local-')) {
      return localLibraryService.getStreams(item, season, episode);
    }

    const settled = await Promise.allSettled(
      this.providers
        .filter((p) => p.enabled)
        .map((p) => p.getStreams(item, season, episode))
    );

    const collected: StreamSource[] = [];
    const seenUrls = new Set<string>();

    for (const res of settled) {
      if (res.status !== 'fulfilled') continue;
      for (const src of res.value) {
        if (!src.url || seenUrls.has(src.url)) continue;
        seenUrls.add(src.url);
        collected.push(src);
      }
    }

    // Официальный трейлер из TMDB (если найден)
    if (item.trailerUrl && !seenUrls.has(item.trailerUrl)) {
      seenUrls.add(item.trailerUrl);
      collected.push({
        id: `tmdb-trailer-${item.id}`,
        provider: 'TMDB Трейлер',
        label: item.trailerTitle || 'Официальный трейлер',
        kind: 'iframe',
        url: item.trailerUrl,
        isTrailer: true,
        note: 'Официальный трейлер фильма/сериала',
      });
    }

    // Демо HLS-поток добавляем только в демо-режиме (чтобы в реальном каталоге не подмешивать тестовый ролик)
    if (isMockMode() || item.source === 'mock') {
      const hasDemo = collected.some((s) => s.id === DEMO_HLS_STREAM.id);
      if (!hasDemo) {
        collected.unshift(DEMO_HLS_STREAM);
      }
    }

    return collected;
  }
}

export const providerRegistry = new ProviderRegistry();
