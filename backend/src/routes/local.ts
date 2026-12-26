import { Router } from 'express';
import fs from 'fs';
import { isPrivateLanAddress } from '../config';
import { openFolderInExplorer } from '../services/hostControl';
import { localLibraryService, videoMimeType } from '../services/localLibrary';

export const localRouter = Router();

function decodeSubtitleBuffer(buf: Buffer): string {
  // Убираем UTF-8 BOM, если есть
  const cleanBuf =
    buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf
      ? buf.subarray(3)
      : buf;

  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(cleanBuf);
  } catch {
    // Многие русские .srt субтитры сохранены в Windows-1251
    try {
      return new TextDecoder('windows-1251').decode(cleanBuf);
    } catch {
      return cleanBuf.toString('utf8');
    }
  }
}

function srtToVtt(raw: string): string {
  const normalized = raw.replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim();
  if (normalized.startsWith('WEBVTT')) {
    return `${normalized}\n`;
  }
  const converted = normalized.replace(
    /(\d{1,2}:\d{2}:\d{2}),(\d{3})\s*-->\s*(\d{1,2}:\d{2}:\d{2}),(\d{3})/g,
    '$1.$2 --> $3.$4'
  );
  return `WEBVTT\n\n${converted}\n`;
}

localRouter.get('/local/library', async (req, res) => {
  try {
    const forceRefresh = req.query.refresh === '1' || req.query.refresh === 'true';
    const query = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    const allItems = await localLibraryService.scan(forceRefresh);
    const items = query
      ? allItems.filter(
          (item) =>
            item.title.toLowerCase().includes(query.toLowerCase()) ||
            (item.originalTitle || '').toLowerCase().includes(query.toLowerCase())
        )
      : allItems;

    res.json({
      dir: localLibraryService.libraryDir,
      items,
      total: allItems.length,
    });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

localRouter.post('/local/open-folder', async (req, res) => {
  const clientIp = req.socket.remoteAddress || req.ip;
  if (!isPrivateLanAddress(clientIp)) {
    res.status(403).json({ ok: false, error: 'Доступно только из локальной сети' });
    return;
  }
  await fs.promises.mkdir(localLibraryService.libraryDir, { recursive: true }).catch(() => undefined);
  const ok = await openFolderInExplorer(localLibraryService.libraryDir);
  res.json({ ok, dir: localLibraryService.libraryDir });
});

localRouter.get('/local/subtitle/:subId', async (req, res) => {
  const sub = await localLibraryService.getSubtitleForStream(req.params.subId);
  if (!sub || !fs.existsSync(sub.filePath)) {
    res.status(404).json({ error: 'Файл субтитров не найден' });
    return;
  }
  try {
    const rawBuf = await fs.promises.readFile(sub.filePath);
    const text = decodeSubtitleBuffer(rawBuf);
    const vtt = sub.ext === '.vtt' ? text : srtToVtt(text);
    res.setHeader('Content-Type', 'text/vtt; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.send(vtt);
  } catch {
    res.status(500).json({ error: 'Не удалось прочитать субтитры' });
  }
});

localRouter.get('/local/stream/:fileId', async (req, res) => {
  const file = await localLibraryService.getFileForStream(req.params.fileId);
  if (!file || !fs.existsSync(file.filePath)) {
    res.status(404).json({ error: 'Локальный видеофайл не найден' });
    return;
  }

  let stat: fs.Stats;
  try {
    stat = await fs.promises.stat(file.filePath);
  } catch {
    res.status(404).json({ error: 'Не удалось прочитать файл' });
    return;
  }

  const fileSize = stat.size;
  const contentType = videoMimeType(file.ext);
  const range = req.headers.range;

  const pipeSafely = (stream: fs.ReadStream) => {
    const cleanup = () => {
      if (!stream.destroyed) {
        stream.destroy();
      }
    };
    req.on('close', cleanup);
    res.on('close', cleanup);
    stream.on('error', () => {
      cleanup();
      if (!res.headersSent) res.status(500).end();
      else res.end();
    });
    stream.pipe(res);
  };

  if (range) {
    const match = range.match(/^bytes=(\d*)-(\d*)$/);
    if (!match || (!match[1] && !match[2])) {
      res.status(416).setHeader('Content-Range', `bytes */${fileSize}`).end();
      return;
    }

    let start: number;
    let end: number;

    if (!match[1] && match[2]) {
      // Suffix byte range: последние N байт файла (часто используется браузером для moov-атома MP4)
      const suffixLength = Number(match[2]);
      if (!Number.isFinite(suffixLength) || suffixLength <= 0) {
        res.status(416).setHeader('Content-Range', `bytes */${fileSize}`).end();
        return;
      }
      start = Math.max(0, fileSize - suffixLength);
      end = fileSize - 1;
    } else {
      start = Number(match[1]);
      end = match[2] ? Math.min(Number(match[2]), fileSize - 1) : fileSize - 1;
    }

    if (
      !Number.isFinite(start) ||
      !Number.isFinite(end) ||
      start < 0 ||
      start >= fileSize ||
      start > end
    ) {
      res.status(416).setHeader('Content-Range', `bytes */${fileSize}`).end();
      return;
    }

    const chunkSize = end - start + 1;
    res.writeHead(206, {
      'Content-Range': `bytes ${start}-${end}/${fileSize}`,
      'Accept-Ranges': 'bytes',
      'Content-Length': chunkSize,
      'Content-Type': contentType,
      'Cache-Control': 'no-store',
    });

    pipeSafely(fs.createReadStream(file.filePath, { start, end }));
    return;
  }

  res.writeHead(200, {
    'Accept-Ranges': 'bytes',
    'Content-Length': fileSize,
    'Content-Type': contentType,
    'Cache-Control': 'no-store',
  });
  pipeSafely(fs.createReadStream(file.filePath));
});
