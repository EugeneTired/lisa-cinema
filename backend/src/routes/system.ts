import { Router } from 'express';
import {
  KINOBOX_API_URL,
  PORT,
  TMDB_API_KEY,
  getLocalLanIp,
  hasKpKey,
  hasTmdbKey,
  hasYoutubeKey,
  isMockMode,
} from '../config';
import { providerRegistry } from '../providers/registry';
import { fileCache } from '../services/cache';
import { clearImageCache, getImageCacheStats } from '../services/imageCache';
import { localLibraryService } from '../services/localLibrary';
import { remoteHub } from '../services/remoteHub';
import { userStore } from '../services/userStore';

export const systemRouter = Router();

async function quickPing(url: string, headers?: Record<string, string>): Promise<{ ok: boolean; latencyMs: number }> {
  const started = Date.now();
  try {
    const res = await fetch(url, {
      headers,
      signal: AbortSignal.timeout(3200),
    });
    return { ok: res.ok || res.status < 500, latencyMs: Date.now() - started };
  } catch {
    return { ok: false, latencyMs: Date.now() - started };
  }
}

systemRouter.get('/system/diagnostics', async (req, res) => {
  try {
    const withPing = req.query.ping === '1' || req.query.ping === 'true';
    const [apiCacheStats, imgCacheStats, localItems] = await Promise.all([
      fileCache.getStats(),
      getImageCacheStats(),
      localLibraryService.scan(false).catch(() => []),
    ]);

    const parsers = providerRegistry.getCustomParserConfigs().map((p) => ({
      id: p.id,
      name: p.name,
      mode: p.mode || 'scrape',
      baseUrl: p.baseUrl || '',
      categories: p.categories || [],
    }));

    let checks:
      | {
          tmdb?: { ok: boolean; latencyMs: number };
          kinobox?: { ok: boolean; latencyMs: number };
          parsers?: Array<{ id: string; name: string; ok: boolean; latencyMs: number }>;
        }
      | undefined;

    if (withPing) {
      const tmdbHeaders: Record<string, string> = { Accept: 'application/json' };
      let tmdbUrl = 'https://api.themoviedb.org/3/configuration';
      if (hasTmdbKey()) {
        if (TMDB_API_KEY.length > 50 || TMDB_API_KEY.includes('.')) {
          tmdbHeaders.Authorization = `Bearer ${TMDB_API_KEY}`;
        } else {
          tmdbUrl = `${tmdbUrl}?api_key=${encodeURIComponent(TMDB_API_KEY)}`;
        }
      }

      const [tmdbPing, kinoboxPing, parserPings] = await Promise.all([
        hasTmdbKey() ? quickPing(tmdbUrl, tmdbHeaders) : Promise.resolve(undefined),
        quickPing(`${KINOBOX_API_URL}?kinopoisk=435`, { Accept: 'application/json' }),
        Promise.all(
          parsers
            .filter((p) => p.baseUrl)
            .map(async (p) => {
              const ping = await quickPing(p.baseUrl, {
                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) LisaCinema/1.0',
              });
              return { id: p.id, name: p.name, ...ping };
            })
        ),
      ]);

      checks = {
        tmdb: tmdbPing,
        kinobox: kinoboxPing,
        parsers: parserPings,
      };
    }

    const userState = userStore.getState();

    res.json({
      app: 'Лисий Кинозал',
      mockMode: isMockMode(),
      keys: {
        tmdb: hasTmdbKey(),
        kinopoisk: hasKpKey(),
        youtube: hasYoutubeKey(),
      },
      network: {
        lanIp: getLocalLanIp(),
        port: PORT,
        ...remoteHub.getCounts(),
      },
      cache: {
        apiFiles: apiCacheStats.files,
        apiBytes: apiCacheStats.bytes,
        imageFiles: imgCacheStats.files,
        imageBytes: imgCacheStats.bytes,
        totalBytes: apiCacheStats.bytes + imgCacheStats.bytes,
      },
      localLibrary: {
        dir: localLibraryService.libraryDir,
        itemsCount: localItems.length,
      },
      userCounts: {
        favorites: userState.favorites.length,
        watchLater: userState.watchLater.length,
        history: userState.history.length,
        recommendations: userState.recommendations.length,
      },
      parsers,
      checks,
      uptimeSeconds: Math.round(process.uptime()),
    });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

systemRouter.post('/system/cache/clear', async (_req, res) => {
  try {
    const [apiRes, imgRes] = await Promise.all([
      fileCache.clearAll(),
      clearImageCache(),
    ]);
    res.json({
      ok: true,
      removedFiles: apiRes.removedFiles + imgRes.removedFiles,
      freedBytes: apiRes.freedBytes + imgRes.freedBytes,
    });
  } catch (err) {
    res.status(500).json({ ok: false, error: (err as Error).message });
  }
});
