import { Router } from 'express';
import { remoteHub } from '../services/remoteHub';
import { userStore } from '../services/userStore';
import { MediaItem, UserDataState, UserSettings } from '../types';

export const userRouter = Router();

userRouter.get('/user/state', (_req, res) => {
  res.json(userStore.getState());
});

userRouter.post('/user/favorites/toggle', (req, res) => {
  const item = req.body?.item as MediaItem | undefined;
  if (!item || !item.id) {
    res.status(400).json({ error: 'Нужен объект item' });
    return;
  }
  const result = userStore.toggleFavorite(item);
  remoteHub.broadcastUserState(result.state);
  res.json(result);
});

userRouter.post('/user/watch-later/toggle', (req, res) => {
  const item = req.body?.item as MediaItem | undefined;
  if (!item || !item.id) {
    res.status(400).json({ error: 'Нужен объект item' });
    return;
  }
  const result = userStore.toggleWatchLater(item);
  remoteHub.broadcastUserState(result.state);
  res.json(result);
});

userRouter.post('/user/progress', (req, res) => {
  const body = req.body as {
    item?: MediaItem;
    positionSeconds?: number;
    durationSeconds?: number;
    progressPercent?: number;
    season?: number;
    episode?: number;
    completed?: boolean;
    lastSourceId?: string;
  };

  if (!body?.item || !body.item.id) {
    res.status(400).json({ error: 'Нужен объект item для сохранения прогресса' });
    return;
  }

  const state = userStore.upsertProgress({
    item: body.item,
    positionSeconds: body.positionSeconds,
    durationSeconds: body.durationSeconds,
    progressPercent: body.progressPercent,
    season: body.season,
    episode: body.episode,
    completed: body.completed,
    lastSourceId: body.lastSourceId,
  });

  remoteHub.broadcastUserState(state);
  res.json({ state });
});

userRouter.delete('/user/progress/:mediaId', (req, res) => {
  const state = userStore.removeProgress(req.params.mediaId);
  remoteHub.broadcastUserState(state);
  res.json({ state });
});

userRouter.post('/user/recommendations', (req, res) => {
  const item = req.body?.item as MediaItem | undefined;
  const note = typeof req.body?.note === 'string' ? req.body.note : '';
  if (!item || !item.id) {
    res.status(400).json({ error: 'Нужен объект item' });
    return;
  }
  const state = userStore.upsertRecommendation(item, note);
  remoteHub.broadcastUserState(state);
  res.json({ state });
});

userRouter.delete('/user/recommendations/:mediaId', (req, res) => {
  const state = userStore.removeRecommendation(req.params.mediaId);
  remoteHub.broadcastUserState(state);
  res.json({ state });
});

userRouter.post('/user/recent-searches', (req, res) => {
  const query = typeof req.body?.query === 'string' ? req.body.query : '';
  const state = userStore.addRecentSearch(query);
  remoteHub.broadcastUserState(state);
  res.json({ state });
});

userRouter.delete('/user/recent-searches', (_req, res) => {
  const state = userStore.clearRecentSearches();
  remoteHub.broadcastUserState(state);
  res.json({ state });
});

userRouter.patch('/user/settings', (req, res) => {
  const patch = (req.body || {}) as Partial<UserSettings>;
  const state = userStore.updateSettings(patch);
  remoteHub.broadcastUserState(state);
  res.json({ state });
});

userRouter.get('/user/export', (_req, res) => {
  const state = userStore.getState();
  const stamp = new Date().toISOString().slice(0, 10);
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader(
    'Content-Disposition',
    `attachment; filename="lisa-cinema-backup-${stamp}.json"`
  );
  res.send(JSON.stringify(state, null, 2));
});

userRouter.post('/user/import', (req, res) => {
  const raw = req.body as Partial<UserDataState> | undefined;
  if (!raw || typeof raw !== 'object') {
    res.status(400).json({ error: 'Передайте корректный JSON-файл резервной копии' });
    return;
  }
  const hasAnySection =
    Array.isArray(raw.favorites) ||
    Array.isArray(raw.watchLater) ||
    Array.isArray(raw.history) ||
    Array.isArray(raw.recommendations);
  if (!hasAnySection) {
    res.status(400).json({ error: 'В файле не найдены списки Избранного или Истории' });
    return;
  }
  const state = userStore.importState(raw);
  remoteHub.broadcastUserState(state);
  res.json({ state });
});
