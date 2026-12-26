import { Router } from 'express';
import { localLibraryService } from '../services/localLibrary';
import { metadataService } from '../services/metadata';
import { renderBackdropSvg, renderPosterSvg } from '../services/mockPoster';
import { providerRegistry } from '../providers/registry';
import { ALL_MOCK_ITEMS, MOCK_RARE_PROVIDER_ITEMS } from '../services/mockData';
import { userStore } from '../services/userStore';
import { MediaCategory } from '../types';

export const catalogRouter = Router();

function parsePage(raw: unknown): number {
  const num = Number(raw);
  if (!Number.isFinite(num) || num < 1) return 1;
  return Math.min(500, Math.floor(num));
}

function pickOne<T extends string>(raw: unknown, allowed: readonly T[], fallback: T): T {
  return typeof raw === 'string' && (allowed as readonly string[]).includes(raw)
    ? (raw as T)
    : fallback;
}

const TURKISH_TABS = ['new', 'popular', 'rare'] as const;
const MOVIE_SORTS = ['new', 'popular', 'rating'] as const;
const HORROR_TABS = ['newHorrors', 'topRated', 'mysteryThrillers', 'classics'] as const;
const SEARCH_CATEGORIES = ['all', 'turkish', 'movie', 'horror'] as const;

catalogRouter.get('/catalog/home', async (_req, res) => {
  try {
    const data = await metadataService.getHomeCollections();
    res.json(data);
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

catalogRouter.get('/catalog/turkish', async (req, res) => {
  try {
    const tab = pickOne(req.query.tab, TURKISH_TABS, 'popular');
    const genre = typeof req.query.genre === 'string' && req.query.genre ? req.query.genre : 'all';
    const rareQuery = typeof req.query.q === 'string' ? req.query.q : '';
    const page = parsePage(req.query.page);
    const data = await metadataService.getTurkish({ tab, genre, rareQuery, page });
    res.json(data);
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

catalogRouter.get('/catalog/movies', async (req, res) => {
  try {
    const sort = pickOne(req.query.sort, MOVIE_SORTS, 'popular');
    const genre = typeof req.query.genre === 'string' && req.query.genre ? req.query.genre : 'all';
    const yearRange =
      typeof req.query.yearRange === 'string' && req.query.yearRange ? req.query.yearRange : 'all';
    const country =
      typeof req.query.country === 'string' && req.query.country ? req.query.country : 'all';
    const page = parsePage(req.query.page);
    const data = await metadataService.getMovies({ sort, genre, yearRange, country, page });
    res.json(data);
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

catalogRouter.get('/catalog/movies/random', async (req, res) => {
  try {
    const genre = typeof req.query.genre === 'string' && req.query.genre ? req.query.genre : 'all';
    const country =
      typeof req.query.country === 'string' && req.query.country ? req.query.country : 'all';
    const yearRange =
      typeof req.query.yearRange === 'string' && req.query.yearRange ? req.query.yearRange : 'all';
    const excludeRaw = typeof req.query.exclude === 'string' ? req.query.exclude : '';
    const extraExclude = excludeRaw ? excludeRaw.split(',').filter(Boolean) : [];
    const completedIds = userStore
      .getState()
      .history.filter((h) => h.completed)
      .map((h) => h.mediaId);
    const data = await metadataService.getRandomMovie({
      genre,
      country,
      yearRange,
      excludeIds: [...completedIds, ...extraExclude],
    });
    res.json(data);
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

catalogRouter.get('/catalog/mood/:mood', async (req, res) => {
  try {
    const data = await metadataService.getMoodCollection(req.params.mood);
    res.json(data);
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

catalogRouter.get('/catalog/tv/:tmdbId/season/:season', async (req, res) => {
  try {
    const tmdbId = Number(req.params.tmdbId);
    const season = Number(req.params.season);
    if (!Number.isFinite(tmdbId) || !Number.isFinite(season) || season < 1) {
      res.status(400).json({ error: 'Некорректные параметры сезона', episodes: [] });
      return;
    }
    const episodes = await metadataService.getTvSeasonEpisodes(tmdbId, Math.floor(season));
    res.json({ episodes });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message, episodes: [] });
  }
});

catalogRouter.get('/catalog/person/:personId', async (req, res) => {
  try {
    const personId = Number(req.params.personId);
    if (!Number.isFinite(personId) || personId <= 0) {
      res.status(400).json({ error: 'Некорректный ID актёра' });
      return;
    }
    const person = await metadataService.getPersonFilmography(Math.floor(personId));
    if (!person) {
      res.status(404).json({ error: 'Информация об актёре недоступна' });
      return;
    }
    res.json({ person });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

catalogRouter.get('/catalog/new-episodes', async (_req, res) => {
  try {
    const state = userStore.getState();
    const seen = new Set<string>();
    const tracked: Array<{
      item: typeof state.favorites[number];
      watchedSeason?: number;
      watchedEpisode?: number;
    }> = [];

    for (const h of state.history) {
      if (h.item.type === 'tv' && !seen.has(h.mediaId)) {
        seen.add(h.mediaId);
        tracked.push({ item: h.item, watchedSeason: h.season, watchedEpisode: h.episode });
      }
    }
    for (const fav of state.favorites) {
      if (fav.type === 'tv' && !seen.has(fav.id)) {
        seen.add(fav.id);
        tracked.push({ item: fav });
      }
    }

    const updates = await metadataService.checkNewEpisodes(tracked);
    res.json({ updates });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message, updates: [] });
  }
});

catalogRouter.get('/catalog/horror', async (_req, res) => {
  try {
    const data = await metadataService.getHorrors();
    res.json(data);
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

catalogRouter.get('/catalog/horror/list', async (req, res) => {
  try {
    const tab = pickOne(req.query.tab, HORROR_TABS, 'newHorrors');
    const page = parsePage(req.query.page);
    const data = await metadataService.getHorrorsPage({ tab, page });
    res.json(data);
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

catalogRouter.get('/catalog/search', async (req, res) => {
  try {
    const q = typeof req.query.q === 'string' ? req.query.q : '';
    const category = pickOne(req.query.category, SEARCH_CATEGORIES, 'all');
    const data = await metadataService.searchCatalog(q, category);
    res.json(data);
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

catalogRouter.get('/catalog/item/:id', async (req, res) => {
  try {
    const item = await metadataService.getItemDetails(req.params.id);
    if (!item) {
      res.status(404).json({ error: 'Карточка не найдена' });
      return;
    }
    res.json({ item });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

catalogRouter.get('/mock-poster/:id.svg', (req, res) => {
  const id = req.params.id;
  const known =
    localLibraryService.getItemSync(id) ||
    [...ALL_MOCK_ITEMS, ...MOCK_RARE_PROVIDER_ITEMS].find((m) => m.id === id) ||
    providerRegistry.getRememberedItem(id) ||
    userStore.findKnownItem(id);

  const svg = renderPosterSvg({
    title: known?.title || 'Лисий Кинозал',
    year: known?.year,
    rating: known?.rating,
    category: (known?.category || 'movie') as MediaCategory,
    subtitle: known?.type === 'tv' ? 'Сериал' : 'Фильм',
  });

  res.setHeader('Content-Type', 'image/svg+xml; charset=utf-8');
  res.setHeader('Cache-Control', 'public, max-age=86400');
  res.send(svg);
});

catalogRouter.get('/mock-backdrop/:id.svg', (req, res) => {
  const id = req.params.id;
  const known =
    localLibraryService.getItemSync(id) ||
    [...ALL_MOCK_ITEMS, ...MOCK_RARE_PROVIDER_ITEMS].find((m) => m.id === id) ||
    providerRegistry.getRememberedItem(id) ||
    userStore.findKnownItem(id);

  const svg = renderBackdropSvg({
    title: known?.title || 'Лисий Кинозал',
    year: known?.year,
    category: (known?.category || 'movie') as MediaCategory,
  });

  res.setHeader('Content-Type', 'image/svg+xml; charset=utf-8');
  res.setHeader('Cache-Control', 'public, max-age=86400');
  res.send(svg);
});
