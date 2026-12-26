import * as cheerio from 'cheerio';
import crypto from 'crypto';
import fs from 'fs';
import {
  CUSTOM_PARSERS_JSON,
  LOCAL_PARSERS_CONFIG_FILE,
  PARSERS_CONFIG_FILE,
  isMockMode,
} from '../config';
import { fileCache } from '../services/cache';
import { MOCK_RARE_PROVIDER_ITEMS } from '../services/mockData';
import { MediaCategory, MediaItem, StreamSource } from '../types';
import { VideoProvider } from './types';

export interface CustomParserSiteConfig {
  id: string;
  name: string;
  enabled: boolean;
  mode?: 'scrape' | 'embed';
  categories?: MediaCategory[];
  baseUrl?: string;
  catalogUrl?: string;
  searchUrlTemplate?: string;
  embedUrlTemplate?: string;
  itemSelector?: string;
  titleSelector?: string;
  linkSelector?: string;
  posterSelector?: string;
  yearSelector?: string;
  iframeSelector?: string;
  videoSelector?: string;
  headers?: Record<string, string>;
}

let cachedConfigsKey = '';
let cachedConfigsEnv = '';
let cachedSiteConfigs: CustomParserSiteConfig[] | null = null;

function readJsonConfigsFromFile(filePath: string): CustomParserSiteConfig[] {
  try {
    if (!fs.existsSync(filePath)) return [];
    const raw = fs.readFileSync(filePath, 'utf8');
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as CustomParserSiteConfig[]) : [];
  } catch {
    return [];
  }
}

function getFileMtime(filePath: string): number {
  try {
    return fs.existsSync(filePath) ? fs.statSync(filePath).mtimeMs : 0;
  } catch {
    return 0;
  }
}

function loadSiteConfigs(): CustomParserSiteConfig[] {
  const baseMtime = getFileMtime(PARSERS_CONFIG_FILE);
  const localMtime =
    LOCAL_PARSERS_CONFIG_FILE !== PARSERS_CONFIG_FILE
      ? getFileMtime(LOCAL_PARSERS_CONFIG_FILE)
      : 0;
  const currentKey = `${baseMtime}:${localMtime}`;

  if (
    cachedSiteConfigs !== null &&
    currentKey === cachedConfigsKey &&
    CUSTOM_PARSERS_JSON === cachedConfigsEnv
  ) {
    return cachedSiteConfigs;
  }

  const byId = new Map<string, CustomParserSiteConfig>();

  for (const cfg of readJsonConfigsFromFile(PARSERS_CONFIG_FILE)) {
    if (cfg && cfg.id) byId.set(cfg.id, cfg);
  }
  // Локальный parsers.local.json (игнорируется Git) дополняет и переопределяет базовые шаблоны
  if (LOCAL_PARSERS_CONFIG_FILE !== PARSERS_CONFIG_FILE) {
    for (const cfg of readJsonConfigsFromFile(LOCAL_PARSERS_CONFIG_FILE)) {
      if (cfg && cfg.id) byId.set(cfg.id, cfg);
    }
  }

  if (CUSTOM_PARSERS_JSON) {
    try {
      const parsedEnv = JSON.parse(CUSTOM_PARSERS_JSON) as unknown;
      if (Array.isArray(parsedEnv)) {
        for (const cfg of parsedEnv as CustomParserSiteConfig[]) {
          if (cfg && cfg.id) byId.set(cfg.id, cfg);
        }
      }
    } catch {
      // Игнорируем ошибку парсинга env JSON
    }
  }

  cachedSiteConfigs = Array.from(byId.values()).filter(
    (site) =>
      Boolean(site && site.enabled) &&
      Boolean(
        site.searchUrlTemplate ||
          site.catalogUrl ||
          (site.mode === 'embed' && site.embedUrlTemplate)
      )
  );
  cachedConfigsKey = currentKey;
  cachedConfigsEnv = CUSTOM_PARSERS_JSON;
  return cachedSiteConfigs;
}

function normalizeYouTubeEmbedUrl(url: string): string | null {
  try {
    const parsed = new URL(url);
    const host = parsed.hostname.toLowerCase();
    if (host.includes('youtube.com')) {
      if (parsed.pathname.startsWith('/embed/')) {
        return url;
      }
      const videoId = parsed.searchParams.get('v');
      if (videoId) {
        return `https://www.youtube.com/embed/${encodeURIComponent(videoId)}?rel=0`;
      }
      const shortsMatch = parsed.pathname.match(/^\/shorts\/([^/?#]+)/);
      if (shortsMatch?.[1]) {
        return `https://www.youtube.com/embed/${encodeURIComponent(shortsMatch[1])}?rel=0`;
      }
    }
    if (host === 'youtu.be') {
      const id = parsed.pathname.replace(/^\/+/, '').split('/')[0];
      if (id) {
        return `https://www.youtube.com/embed/${encodeURIComponent(id)}?rel=0`;
      }
    }
  } catch {
    // Некорректный URL
  }
  return null;
}

function detectIframeBalancer(rawUrl: string): {
  name?: string;
  supportsEpisodeParams: boolean;
  isTrailerHint?: boolean;
} {
  try {
    const parsed = new URL(rawUrl);
    const host = parsed.hostname.toLowerCase();
    const full = rawUrl.toLowerCase();

    if (host.includes('youtube.com') || host.includes('youtube-nocookie.com') || host === 'youtu.be') {
      return { name: 'YouTube', supportsEpisodeParams: false, isTrailerHint: true };
    }
    if (host.includes('rutube.ru')) {
      return { name: 'Rutube', supportsEpisodeParams: false };
    }
    if (host.includes('dailymotion.com') || host.includes('dai.ly')) {
      return { name: 'Dailymotion', supportsEpisodeParams: false };
    }
    if (host.includes('vk.com') || host.includes('vkvideo.ru')) {
      return { name: 'VK Видео', supportsEpisodeParams: false };
    }
    if (host.includes('kodik')) {
      return { name: 'Kodik', supportsEpisodeParams: true };
    }
    if (host.includes('upcdn.cc')) {
      const isApiMovie = parsed.pathname.includes('/api/movies/') || parsed.searchParams.has('season');
      return { name: isApiMovie ? 'UpCDN' : 'Flowplayer', supportsEpisodeParams: isApiMovie };
    }
    if (host.includes('datavex') || host.includes('collaps') || parsed.pathname.includes('/embed/movie/')) {
      return { name: 'Collaps', supportsEpisodeParams: true };
    }
    if (host.includes('alloha') || host.includes('stravers') || parsed.searchParams.has('token_movie')) {
      return { name: 'Alloha', supportsEpisodeParams: true };
    }
    if (parsed.pathname.includes('/balancer-api/iframe') || host.includes('hdvb')) {
      return { name: 'HDVB', supportsEpisodeParams: true };
    }
    if (host.includes('obrut.show') || host.includes('turbo')) {
      return { name: 'Turbo', supportsEpisodeParams: true };
    }
    if (host.includes('vibix') || host.includes('ashdi') || host.includes('videocdn') || full.includes('season=')) {
      return { name: 'Балансер', supportsEpisodeParams: true };
    }
  } catch {
    // Оставляем значения по умолчанию
  }
  return { supportsEpisodeParams: false };
}

function applyEpisodeParamsToSource(
  source: StreamSource,
  isSeries: boolean,
  season?: number,
  episode?: number
): StreamSource {
  if (source.kind !== 'iframe') {
    return source;
  }

  // Конвертируем youtube.com/watch?v=... в /embed/..., чтобы iframe не блокировался X-Frame-Options
  const ytEmbed = normalizeYouTubeEmbedUrl(source.url);
  let nextUrl = ytEmbed || source.url;

  if (isSeries && season && episode) {
    const info = detectIframeBalancer(nextUrl);
    if (info.supportsEpisodeParams) {
      try {
        const parsed = new URL(nextUrl);
        parsed.searchParams.set('season', String(season));
        parsed.searchParams.set('episode', String(episode));
        nextUrl = parsed.toString();
      } catch {
        // Оставляем URL без изменений
      }
    }
  }

  if (nextUrl === source.url) {
    return source;
  }
  return { ...source, url: nextUrl };
}

function normalizeMatchTitle(value: string): string {
  return value
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/\([^)]*\)/g, ' ')
    .replace(/[^a-zа-я0-9\s]/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function isSameTitle(candidateTitle: string, item: MediaItem): boolean {
  const cand = normalizeMatchTitle(candidateTitle);
  if (!cand) return false;

  const targets = [item.title, item.originalTitle]
    .filter((t): t is string => Boolean(t && t.trim()))
    .map(normalizeMatchTitle)
    .filter(Boolean);

  for (const target of targets) {
    if (cand === target || cand.includes(target) || target.includes(cand)) {
      return true;
    }
    const words = target.split(' ').filter((w) => w.length >= 3);
    if (words.length > 0) {
      const hitCount = words.filter((w) => {
        const stem = w.length >= 5 ? w.slice(0, w.length - 1) : w;
        return cand.includes(stem);
      }).length;
      if (hitCount / words.length >= 0.75) {
        return true;
      }
    }
  }
  return false;
}

function resolveUrl(baseUrl: string, rawPath?: string): string | undefined {
  if (!rawPath) return undefined;
  const trimmed = rawPath.trim();
  if (!trimmed) return undefined;
  const candidate = trimmed.startsWith('//') ? `https:${trimmed}` : trimmed;
  try {
    const parsed = new URL(candidate, baseUrl);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return undefined;
    }
    return parsed.toString();
  } catch {
    return undefined;
  }
}

function sameOrigin(urlA?: string, urlB?: string): boolean {
  if (!urlA || !urlB) return false;
  try {
    return new URL(urlA).origin === new URL(urlB).origin;
  } catch {
    return false;
  }
}

export class CustomSiteParserProvider implements VideoProvider {
  readonly name = 'CustomSiteParser';

  get enabled(): boolean {
    return loadSiteConfigs().length > 0 || isMockMode();
  }

  getActiveConfigs(): CustomParserSiteConfig[] {
    return loadSiteConfigs();
  }

  async search(query: string, category?: MediaCategory | 'all'): Promise<MediaItem[]> {
    const sites = loadSiteConfigs();
    const cleanQuery = query.trim();

    if (sites.length === 0) {
      // В демо-режиме (или пока сайты не настроены) возвращаем демонстрационные редкие находки при совпадении
      if (!cleanQuery) {
        return MOCK_RARE_PROVIDER_ITEMS.filter(
          (item) => !category || category === 'all' || item.category === category
        );
      }
      const lower = cleanQuery.toLowerCase();
      return MOCK_RARE_PROVIDER_ITEMS.filter((item) => {
        const catMatch = !category || category === 'all' || item.category === category;
        const textMatch =
          item.title.toLowerCase().includes(lower) ||
          (item.originalTitle || '').toLowerCase().includes(lower) ||
          item.overview.toLowerCase().includes(lower);
        return catMatch && textMatch;
      });
    }

    const filteredSites = sites.filter(
      (site) =>
        site.mode !== 'embed' &&
        Boolean(cleanQuery ? site.searchUrlTemplate : site.catalogUrl || site.baseUrl) &&
        (!category || category === 'all' || !site.categories || site.categories.includes(category))
    );

    if (!cleanQuery) {
      const browsed = await Promise.all(
        filteredSites.map((site) => this.browseSingleSite(site, category))
      );
      return browsed.flat();
    }

    const results = await Promise.all(
      filteredSites.map((site) => this.searchSingleSite(site, cleanQuery, category))
    );

    return results.flat();
  }

  private parseCardsFromHtml(
    html: string,
    site: CustomParserSiteConfig,
    category?: MediaCategory | 'all',
    limit = 20
  ): MediaItem[] {
    if (!site.baseUrl || !site.itemSelector || !site.titleSelector || !site.linkSelector) {
      return [];
    }
    const baseUrl = site.baseUrl;
    const $ = cheerio.load(html);
    const items: MediaItem[] = [];
    const seenLinks = new Set<string>();

    $(site.itemSelector)
      .slice(0, limit)
      .each((_, element) => {
        const card = $(element);
        const titleText = card.find(site.titleSelector!).first().text().trim();
        const rawLink =
          card.find(site.linkSelector!).first().attr('href') ||
          card.attr('href') ||
          '';
        const link = resolveUrl(baseUrl, rawLink);
        if (!titleText || !link || seenLinks.has(link)) return;
        seenLinks.add(link);

        const posterRaw = site.posterSelector
          ? card.find(site.posterSelector).first().attr('data-src') ||
            card.find(site.posterSelector).first().attr('src')
          : undefined;
        const posterUrl = resolveUrl(baseUrl, posterRaw);

        const yearText = site.yearSelector
          ? card.find(site.yearSelector).first().text().trim()
          : '';
        const yearMatch = yearText.match(/(19\d{2}|20\d{2})/);
        const year = yearMatch ? Number(yearMatch[1]) : new Date().getFullYear();

        const idHash = crypto
          .createHash('sha1')
          .update(`${site.id}:${link}`)
          .digest('hex')
          .slice(0, 12);
        const id = `prov-${site.id}-${idHash}`;
        const inferredCategory: MediaCategory =
          category && category !== 'all'
            ? category
            : site.categories?.[0] || 'provider';

        items.push({
          id,
          source: 'provider',
          type: inferredCategory === 'turkish' ? 'tv' : 'movie',
          category: inferredCategory,
          title: titleText,
          year,
          rating: 0,
          overview: `Найдено через подключённый парсер «${site.name}». Откройте карточку для загрузки доступных плееров.`,
          posterUrl: posterUrl || `/api/mock-poster/${encodeURIComponent(id)}.svg`,
          backdropUrl: `/api/mock-backdrop/${encodeURIComponent(id)}.svg`,
          genres: inferredCategory === 'turkish' ? ['Турецкий сериал'] : ['Редкое'],
          providerName: site.name,
          providerUrl: link,
          foundInProviders: true,
        });
      });

    return items;
  }

  private async browseSingleSite(
    site: CustomParserSiteConfig,
    category?: MediaCategory | 'all'
  ): Promise<MediaItem[]> {
    const targetUrl = site.catalogUrl || site.baseUrl;
    if (!targetUrl || !site.baseUrl || !site.itemSelector || !site.titleSelector || !site.linkSelector) {
      return [];
    }

    const cacheKey = `custom-parser:browse:${site.id}:${targetUrl}`;
    try {
      return await fileCache.getOrSet(
        cacheKey,
        1800,
        async () => {
          const response = await fetch(targetUrl, {
            headers: {
              'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) LisaCinema/1.0',
              Accept: 'text/html,application/xhtml+xml',
              ...(site.headers || {}),
            },
            signal: AbortSignal.timeout(6500),
          });

          if (!response.ok) {
            throw new Error(`HTTP ${response.status}`);
          }
          const html = await response.text();
          return this.parseCardsFromHtml(html, site, category, 24);
        },
        { emptyTtlSeconds: 60 }
      );
    } catch {
      return [];
    }
  }

  private async searchSingleSite(
    site: CustomParserSiteConfig,
    query: string,
    category?: MediaCategory | 'all'
  ): Promise<MediaItem[]> {
    if (!site.searchUrlTemplate || !site.baseUrl || !site.itemSelector || !site.titleSelector || !site.linkSelector) {
      return [];
    }
    const searchUrlTemplate = site.searchUrlTemplate;

    const cacheKey = `custom-parser:search:${site.id}:${query.toLowerCase()}`;
    try {
      return await fileCache.getOrSet(
        cacheKey,
        1800,
        async () => {
          const targetUrl = searchUrlTemplate.replace(
            /\{query\}/g,
            encodeURIComponent(query)
          );
          const response = await fetch(targetUrl, {
            headers: {
              'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) LisaCinema/1.0',
              Accept: 'text/html,application/xhtml+xml',
              ...(site.headers || {}),
            },
            signal: AbortSignal.timeout(6500),
          });

          if (!response.ok) {
            throw new Error(`HTTP ${response.status}`);
          }
          const html = await response.text();
          const items = this.parseCardsFromHtml(html, site, category, 20);
          if (!searchUrlTemplate.includes('{query}')) {
            const lowerQuery = query.toLowerCase();
            return items.filter((item) => item.title.toLowerCase().includes(lowerQuery));
          }
          return items;
        },
        { emptyTtlSeconds: 60 }
      );
    } catch {
      return [];
    }
  }

  async getStreams(item: MediaItem, season?: number, episode?: number): Promise<StreamSource[]> {
    const sites = loadSiteConfigs();
    if (sites.length === 0) {
      return [];
    }

    const collected: StreamSource[] = [];

    // 1. Шаблонные embed-источники (mode: "embed")
    for (const site of sites) {
      if (site.mode !== 'embed' || !site.embedUrlTemplate) continue;
      if (site.categories && !site.categories.includes(item.category)) continue;

      const tpl = site.embedUrlTemplate;
      if (tpl.includes('{kpId}') && !item.kinopoiskId) continue;
      if (tpl.includes('{imdbId}') && !item.imdbId) continue;
      if (tpl.includes('{tmdbId}') && !item.tmdbId) continue;

      const url = tpl
        .replace(/\{kpId\}/g, encodeURIComponent(String(item.kinopoiskId || '')))
        .replace(/\{imdbId\}/g, encodeURIComponent(item.imdbId || ''))
        .replace(/\{tmdbId\}/g, encodeURIComponent(String(item.tmdbId || '')))
        .replace(/\{title\}/g, encodeURIComponent(item.title))
        .replace(/\{season\}/g, String(season || 1))
        .replace(/\{episode\}/g, String(episode || 1));

      collected.push({
        id: `embed-${site.id}`,
        provider: site.name,
        label: site.name,
        kind: 'iframe',
        url,
      });
    }

    // 2. HTML-парсеры (mode: "scrape")
    const scrapeSites = sites.filter(
      (s) =>
        s.mode !== 'embed' &&
        Boolean(s.baseUrl) &&
        (!s.categories || s.categories.includes(item.category))
    );

    const directSite =
      scrapeSites.find((s) => s.name === item.providerName) ||
      scrapeSites.find((s) => sameOrigin(item.providerUrl, s.baseUrl));

    const isSeries = item.type === 'tv';

    if (item.providerUrl && directSite) {
      const directStreams = await this.scrapePageStreams(directSite, item.providerUrl);
      return [
        ...collected,
        ...directStreams.map((src) => applyEpisodeParamsToSource(src, isSeries, season, episode)),
      ];
    }

    // Если карточка пришла из TMDB/каталога — параллельно ищем её на всех включённых парсерах
    const matchedTargets = await Promise.all(
      scrapeSites.map(async (site) => {
        const found = await this.searchSingleSite(site, item.title, item.category);
        const match = found.find((candidate) => isSameTitle(candidate.title, item));
        if (match?.providerUrl) {
          return { site, pageUrl: match.providerUrl };
        }
        return null;
      })
    );

    const validTargets = matchedTargets.filter(
      (entry): entry is { site: CustomParserSiteConfig; pageUrl: string } => Boolean(entry)
    );

    if (validTargets.length === 0) {
      return collected;
    }

    const scrapedLists = await Promise.all(
      validTargets.map(({ site, pageUrl }) => this.scrapePageStreams(site, pageUrl))
    );

    return [
      ...collected,
      ...scrapedLists
        .flat()
        .map((src) => applyEpisodeParamsToSource(src, isSeries, season, episode)),
    ];
  }

  private async scrapePageStreams(
    targetSite: CustomParserSiteConfig,
    pageUrl: string
  ): Promise<StreamSource[]> {
    if (!targetSite.baseUrl) return [];
    const targetBaseUrl = targetSite.baseUrl;
    const cacheKey = `custom-parser:v2:streams:${targetSite.id}:${pageUrl}`;
    const shortSiteName = targetSite.name.replace(/\s*\([^)]*\)\s*/g, '').trim() || targetSite.name;

    try {
      return await fileCache.getOrSet(
        cacheKey,
        1800,
        async () => {
          const response = await fetch(pageUrl, {
            headers: {
              'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) LisaCinema/1.0',
              Accept: 'text/html,application/xhtml+xml',
              ...(targetSite.headers || {}),
            },
            signal: AbortSignal.timeout(6500),
          });

          if (!response.ok) {
            throw new Error(`HTTP ${response.status}`);
          }
          const html = await response.text();
          const $ = cheerio.load(html);
          const sources: StreamSource[] = [];
          const seen = new Set<string>();
          const balancerCounts = new Map<string, number>();

          const iframeSelector = targetSite.iframeSelector || 'iframe[src]';
          $(iframeSelector).each((idx, el) => {
            const raw = $(el).attr('data-src') || $(el).attr('src');
            const resolved = resolveUrl(targetBaseUrl, raw);
            if (!resolved) return;
            const url = normalizeYouTubeEmbedUrl(resolved) || resolved;
            if (seen.has(url)) return;
            seen.add(url);

            const info = detectIframeBalancer(url);
            const balancerLabel = info.name || `Плеер #${sources.length + 1}`;
            const count = (balancerCounts.get(balancerLabel) || 0) + 1;
            balancerCounts.set(balancerLabel, count);
            const suffix = count > 1 ? ` #${count}` : '';

            sources.push({
              id: `custom-${targetSite.id}-iframe-${idx}`,
              provider: targetSite.name,
              label: `${shortSiteName} • ${balancerLabel}${suffix}`,
              kind: 'iframe',
              url,
              isTrailer: info.isTrailerHint,
              translation: info.supportsEpisodeParams
                ? 'Поддерживает выбор серий'
                : undefined,
            });
          });

          const videoSelector = targetSite.videoSelector || 'video source[src], video[src]';
          $(videoSelector).each((idx, el) => {
            const raw = $(el).attr('src');
            const url = resolveUrl(targetBaseUrl, raw);
            if (!url || seen.has(url)) return;
            seen.add(url);
            const isHls = url.includes('.m3u8');
            sources.push({
              id: `custom-${targetSite.id}-video-${idx}`,
              provider: targetSite.name,
              label: `${shortSiteName} • ${isHls ? 'HLS' : 'MP4'}`,
              kind: isHls ? 'hls' : 'mp4',
              url,
            });
          });

          // Поиск прямых .m3u8 ссылок в скриптах страницы
          const m3u8Matches = html.match(/https?:\/\/[^\s"'<>\\]+\.m3u8[^\s"'<>\\]*/g) || [];
          m3u8Matches.slice(0, 3).forEach((url, idx) => {
            if (seen.has(url)) return;
            seen.add(url);
            sources.push({
              id: `custom-${targetSite.id}-m3u8-${idx}`,
              provider: targetSite.name,
              label: `${shortSiteName} • Прямой HLS #${idx + 1}`,
              kind: 'hls',
              url,
            });
          });

          return sources;
        },
        { emptyTtlSeconds: 60 }
      );
    } catch {
      return [];
    }
  }
}
