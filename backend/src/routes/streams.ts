import { Router } from 'express';
import { providerRegistry } from '../providers/registry';
import { metadataService } from '../services/metadata';
import { MediaItem } from '../types';

export const streamsRouter = Router();

streamsRouter.get('/streams/:id', async (req, res) => {
  try {
    const season = req.query.season ? Number(req.query.season) : undefined;
    const episode = req.query.episode ? Number(req.query.episode) : undefined;
    const item = await metadataService.getItemDetails(req.params.id);

    if (!item) {
      res.status(404).json({ error: 'Медиа-карточка не найдена', streams: [] });
      return;
    }

    const streams = await providerRegistry.getStreamsForItem(item, season, episode);
    res.json({ item, streams });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message, streams: [] });
  }
});

streamsRouter.post('/streams/resolve', async (req, res) => {
  try {
    const { item, season, episode } = req.body as {
      item?: MediaItem;
      season?: number;
      episode?: number;
    };

    if (!item || !item.id || !item.title) {
      res.status(400).json({ error: 'Передайте корректный объект item', streams: [] });
      return;
    }

    const streams = await providerRegistry.getStreamsForItem(item, season, episode);
    res.json({ streams });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message, streams: [] });
  }
});
