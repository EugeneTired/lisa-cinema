import { Router } from 'express';
import { getTmdbImage, imageContentType } from '../services/imageCache';

const SIZE_PATTERN = /^[A-Za-z0-9_-]{1,16}$/;
const FILE_PATTERN = /^[A-Za-z0-9_-]+\.(jpe?g|png|webp)$/i;

export const imagesRouter = Router();

imagesRouter.get('/images/tmdb/:size/:file', async (req, res) => {
  const { size, file } = req.params;
  if (!SIZE_PATTERN.test(size) || !FILE_PATTERN.test(file)) {
    res.status(400).json({ error: 'invalid image path' });
    return;
  }

  const image = await getTmdbImage(size, file);
  if (!image) {
    res.status(502).json({ error: 'image unavailable' });
    return;
  }

  res.setHeader('Content-Type', imageContentType(file));
  // Свежие картинки браузер кэширует на 7 дней;
  // просроченный fallback при недоступном TMDB — на 5 минут
  res.setHeader('Cache-Control', image.stale ? 'public, max-age=300' : 'public, max-age=604800');
  res.send(image.buffer);
});
