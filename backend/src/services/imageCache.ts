import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { IMAGE_CACHE_DIR } from '../config';

const TMDB_IMAGE_BASE = 'https://image.tmdb.org/t/p';
const TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 дней
const HARD_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000; // 30 дней — предел для старых файлов при уборке
const MAX_CACHE_BYTES = 350 * 1024 * 1024; // 350 МБ
const MAX_CACHE_FILES = 2500;
const FETCH_TIMEOUT_MS = 10_000;

const inflight = new Map<string, Promise<Buffer | null>>();
let writeSeq = 0;

function cacheFilePath(size: string, file: string): string {
  const hash = crypto.createHash('sha256').update(`${size}/${file}`).digest('hex');
  return path.join(IMAGE_CACHE_DIR, `${hash}${path.extname(file).toLowerCase()}`);
}

/**
 * Читает файл с диска без удаления просроченного:
 * - если в пределах TTL -> fresh: true
 * - если просрочен -> fresh: false (можно использовать как stale-fallback, если TMDB не ответит!)
 */
async function readCached(target: string): Promise<{ buffer: Buffer; fresh: boolean } | null> {
  try {
    const stat = await fs.promises.stat(target);
    const buffer = await fs.promises.readFile(target);
    const fresh = Date.now() - stat.mtimeMs <= TTL_MS;
    return { buffer, fresh };
  } catch {
    return null;
  }
}

async function download(size: string, file: string): Promise<Buffer | null> {
  try {
    const response = await fetch(`${TMDB_IMAGE_BASE}/${size}/${file}`, {
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
    const contentType = response.headers.get('content-type') || '';
    if (!response.ok || !contentType.startsWith('image/')) {
      return null;
    }
    return Buffer.from(await response.arrayBuffer());
  } catch {
    return null;
  }
}

async function persistImage(target: string, data: Buffer): Promise<void> {
  writeSeq = (writeSeq + 1) % 100000;
  const tmp = `${target}.${process.pid}.${Date.now()}.${writeSeq}.tmp`;
  try {
    await fs.promises.mkdir(IMAGE_CACHE_DIR, { recursive: true });
    await fs.promises.writeFile(tmp, data);
    try {
      await fs.promises.rename(tmp, target);
    } catch {
      await fs.promises.copyFile(tmp, target);
      await fs.promises.unlink(tmp).catch(() => undefined);
    }
  } catch {
    await fs.promises.unlink(tmp).catch(() => undefined);
  }
}

export function imageContentType(file: string): string {
  const ext = path.extname(file).toLowerCase();
  if (ext === '.png') {
    return 'image/png';
  }
  if (ext === '.webp') {
    return 'image/webp';
  }
  return 'image/jpeg';
}

/**
 * Отдаёт картинку из локального кэша; при промахе или истечении TTL один раз скачивает её с TMDB
 * и атомарно сохраняет на диск. Параллельные запросы одного файла объединяются в один.
 * Если TMDB временно недоступен, безопасно отдаётся просроченная копия (`stale: true`).
 */
export async function getTmdbImage(
  size: string,
  file: string
): Promise<{ buffer: Buffer; stale: boolean } | null> {
  const target = cacheFilePath(size, file);
  const cached = await readCached(target);

  if (cached?.fresh) {
    return { buffer: cached.buffer, stale: false };
  }

  const key = `${size}/${file}`;
  let pending = inflight.get(key);
  if (!pending) {
    pending = (async () => {
      const downloaded = await download(size, file);
      if (downloaded) {
        await persistImage(target, downloaded);
      }
      return downloaded;
    })();
    inflight.set(key, pending);
    void pending.finally(() => inflight.delete(key));
  }

  const downloaded = await pending;
  if (downloaded) {
    return { buffer: downloaded, stale: false };
  }

  // TMDB не ответил — возвращаем сохранённую просроченную картинку, если она есть на диске
  if (cached) {
    return { buffer: cached.buffer, stale: true };
  }

  return null;
}

/** Фоновая уборка старых картинок и контроль лимита размера кэша на диске */
export async function cleanupImageCache(): Promise<number> {
  let entries: fs.Dirent[];
  try {
    entries = await fs.promises.readdir(IMAGE_CACHE_DIR, { withFileTypes: true });
  } catch {
    return 0;
  }

  const now = Date.now();
  let removed = 0;
  const kept: Array<{ fullPath: string; size: number; mtimeMs: number }> = [];

  for (const entry of entries) {
    if (!entry.isFile()) continue;
    const fullPath = path.join(IMAGE_CACHE_DIR, entry.name);
    try {
      const stat = await fs.promises.stat(fullPath);
      if (entry.name.endsWith('.tmp')) {
        if (now - stat.mtimeMs > 5 * 60 * 1000) {
          await fs.promises.unlink(fullPath);
          removed += 1;
        }
        continue;
      }
      if (now - stat.mtimeMs > HARD_MAX_AGE_MS) {
        await fs.promises.unlink(fullPath);
        removed += 1;
        continue;
      }
      kept.push({ fullPath, size: stat.size, mtimeMs: stat.mtimeMs });
    } catch {
      // Игнорируем файлы, которые уже удалены
    }
  }

  let totalBytes = kept.reduce((sum, item) => sum + item.size, 0);
  if (totalBytes > MAX_CACHE_BYTES || kept.length > MAX_CACHE_FILES) {
    // Сначала удаляем самые старые файлы
    kept.sort((a, b) => a.mtimeMs - b.mtimeMs);
    let remainingCount = kept.length;
    for (const file of kept) {
      if (totalBytes <= MAX_CACHE_BYTES && remainingCount <= MAX_CACHE_FILES) {
        break;
      }
      try {
        await fs.promises.unlink(file.fullPath);
        totalBytes -= file.size;
        remainingCount -= 1;
        removed += 1;
      } catch {
        // Игнорируем
      }
    }
  }

  return removed;
}

export async function getImageCacheStats(): Promise<{ files: number; bytes: number }> {
  let entries: fs.Dirent[];
  try {
    entries = await fs.promises.readdir(IMAGE_CACHE_DIR, { withFileTypes: true });
  } catch {
    return { files: 0, bytes: 0 };
  }
  let files = 0;
  let bytes = 0;
  for (const entry of entries) {
    if (!entry.isFile()) continue;
    try {
      const stat = await fs.promises.stat(path.join(IMAGE_CACHE_DIR, entry.name));
      files += 1;
      bytes += stat.size;
    } catch {
      // Игнорируем
    }
  }
  return { files, bytes };
}

export async function clearImageCache(): Promise<{ removedFiles: number; freedBytes: number }> {
  let entries: fs.Dirent[];
  try {
    entries = await fs.promises.readdir(IMAGE_CACHE_DIR, { withFileTypes: true });
  } catch {
    return { removedFiles: 0, freedBytes: 0 };
  }
  let removedFiles = 0;
  let freedBytes = 0;
  for (const entry of entries) {
    if (!entry.isFile()) continue;
    const fullPath = path.join(IMAGE_CACHE_DIR, entry.name);
    try {
      const stat = await fs.promises.stat(fullPath);
      await fs.promises.unlink(fullPath);
      removedFiles += 1;
      freedBytes += stat.size;
    } catch {
      // Игнорируем
    }
  }
  return { removedFiles, freedBytes };
}
