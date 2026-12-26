import cors from 'cors';
import express from 'express';
import fs from 'fs';
import http from 'http';
import path from 'path';
import {
  FRONTEND_DIST_DIR,
  PORT,
  PUBLIC_HOST,
  getLocalLanIp,
  isMockMode,
  isPrivateLanAddress,
} from './config';
import { catalogRouter } from './routes/catalog';
import { imagesRouter } from './routes/images';
import { localRouter } from './routes/local';
import { remoteRouter } from './routes/remote';
import { streamsRouter } from './routes/streams';
import { systemRouter } from './routes/system';
import { userRouter } from './routes/user';
import { fileCache } from './services/cache';
import { cleanupImageCache } from './services/imageCache';
import { remoteHub } from './services/remoteHub';

const app = express();

function isAllowedOrigin(origin?: string): boolean {
  if (!origin) return true;
  try {
    const parsed = new URL(origin);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return false;
    }
    const host = parsed.hostname.replace(/^\[|\]$/g, '').toLowerCase();
    if (PUBLIC_HOST && host === PUBLIC_HOST.toLowerCase()) {
      return true;
    }
    if (host.endsWith('.local')) {
      return true;
    }
    return isPrivateLanAddress(host);
  } catch {
    return false;
  }
}

app.use(
  cors({
    origin: (origin, callback) => {
      callback(null, isAllowedOrigin(origin));
    },
  })
);

// Защита мутирующих локальных ручек от кросс-сайтовых запросов (включая сторонние iframe)
app.use('/api', (req, res, next) => {
  if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') {
    next();
    return;
  }
  const origin = req.headers.origin;
  if (origin && !isAllowedOrigin(origin)) {
    res.status(403).json({ error: 'Запрещено для внешнего источника' });
    return;
  }
  next();
});

app.use(express.json({ limit: '2mb' }));

app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    app: 'Лисий Кинозал',
    mockMode: isMockMode(),
    port: PORT,
    lanIp: getLocalLanIp(),
  });
});

app.use('/api', catalogRouter);
app.use('/api', imagesRouter);
app.use('/api', localRouter);
app.use('/api', streamsRouter);
app.use('/api', userRouter);
app.use('/api', remoteRouter);
app.use('/api', systemRouter);

const indexHtmlPath = path.join(FRONTEND_DIST_DIR, 'index.html');
if (fs.existsSync(indexHtmlPath)) {
  app.use(
    express.static(FRONTEND_DIST_DIR, {
      setHeaders: (res, filePath) => {
        if (filePath.endsWith('index.html')) {
          res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
        }
      },
    })
  );
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api/') || req.path.startsWith('/ws')) {
      next();
      return;
    }
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    res.sendFile(indexHtmlPath);
  });
}

const server = http.createServer(app);
remoteHub.attach(server);

const runCacheMaintenance = () => {
  void Promise.all([fileCache.cleanupExpired(), cleanupImageCache()]).catch(() => undefined);
};

server.listen(PORT, '0.0.0.0', () => {
  const lanIp = getLocalLanIp();
  console.log(`🦊 Лисий Кинозал запущен!`);
  console.log(`📺 Экран ТВ:  http://localhost:${PORT}`);
  console.log(`📱 Пульт Wi-Fi: http://${lanIp}:${PORT}/remote`);
  console.log(`🎬 Режим каталога: ${isMockMode() ? 'Встроенный демо-каталог (TMDB ключ не задан)' : 'TMDB (ru-RU)'}`);

  // Фоновая очистка просроченных кэшей при запуске и далее раз в 3 часа
  runCacheMaintenance();
  const cleanupTimer = setInterval(runCacheMaintenance, 3 * 60 * 60 * 1000);
  cleanupTimer.unref();

  let shuttingDown = false;
  const shutdown = () => {
    if (shuttingDown) return;
    shuttingDown = true;
    clearInterval(cleanupTimer);
    remoteHub.close();
    server.close(() => {
      process.exit(0);
    });
    setTimeout(() => process.exit(0), 2500).unref();
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
});
