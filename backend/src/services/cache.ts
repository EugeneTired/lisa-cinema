import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { CACHE_DIR } from '../config';

interface CacheEnvelope<T> {
  expiresAt: number;
  createdAt: number;
  value: T;
}

interface CacheHit<T> {
  found: boolean;
  value: T | null;
}

export interface CacheGetOrSetOptions<T> {
  /** Опционально: вернуть false, чтобы не сохранять неудачный/пустой ответ в кэш */
  shouldCache?: (value: T) => boolean;
  /** Короткий TTL для пустых массивов/null, чтобы не застревать на 30 минут при временном сбое */
  emptyTtlSeconds?: number;
}

const MAX_MEMORY_ENTRIES = 350;

export class FileCache {
  private readonly dir: string;
  private readonly memory = new Map<string, CacheEnvelope<unknown>>();
  private readonly inflight = new Map<string, Promise<unknown>>();
  private writeCounter = 0;

  constructor(dir = CACHE_DIR) {
    this.dir = dir;
    fs.mkdirSync(this.dir, { recursive: true });
  }

  private filePath(key: string): string {
    const hash = crypto.createHash('sha256').update(key).digest('hex');
    return path.join(this.dir, `${hash}.json`);
  }

  private rememberInMemory<T>(key: string, envelope: CacheEnvelope<T>): void {
    this.memory.delete(key);
    this.memory.set(key, envelope);
    if (this.memory.size > MAX_MEMORY_ENTRIES) {
      const oldestKey = this.memory.keys().next().value;
      if (oldestKey !== undefined) {
        this.memory.delete(oldestKey);
      }
    }
  }

  private peekMemory<T>(key: string): CacheHit<T> {
    const entry = this.memory.get(key) as CacheEnvelope<T> | undefined;
    if (!entry) {
      return { found: false, value: null };
    }
    if (Date.now() > entry.expiresAt) {
      this.memory.delete(key);
      return { found: false, value: null };
    }
    // Обновляем порядок LRU
    this.memory.delete(key);
    this.memory.set(key, entry);
    return { found: true, value: entry.value };
  }

  /// Синхронное чтение для редких синхронных путей (например, mock-poster).
  private peekSync<T>(key: string): CacheHit<T> {
    const mem = this.peekMemory<T>(key);
    if (mem.found) {
      return mem;
    }

    const target = this.filePath(key);
    if (!fs.existsSync(target)) {
      return { found: false, value: null };
    }

    try {
      const raw = fs.readFileSync(target, 'utf8');
      const parsed = JSON.parse(raw) as CacheEnvelope<T>;
      if (!parsed || typeof parsed.expiresAt !== 'number') {
        return { found: false, value: null };
      }
      if (Date.now() > parsed.expiresAt) {
        void fs.promises.unlink(target).catch(() => undefined);
        return { found: false, value: null };
      }
      this.rememberInMemory(key, parsed);
      return { found: true, value: parsed.value };
    } catch {
      return { found: false, value: null };
    }
  }

  /// Асинхронное чтение с диска — не блокирует event loop.
  private async peekAsync<T>(key: string): Promise<CacheHit<T>> {
    const mem = this.peekMemory<T>(key);
    if (mem.found) {
      return mem;
    }

    const target = this.filePath(key);
    try {
      const raw = await fs.promises.readFile(target, 'utf8');
      const parsed = JSON.parse(raw) as CacheEnvelope<T>;
      if (!parsed || typeof parsed.expiresAt !== 'number') {
        return { found: false, value: null };
      }
      if (Date.now() > parsed.expiresAt) {
        await fs.promises.unlink(target).catch(() => undefined);
        return { found: false, value: null };
      }
      this.rememberInMemory(key, parsed);
      return { found: true, value: parsed.value };
    } catch {
      return { found: false, value: null };
    }
  }

  get<T>(key: string): T | null {
    return this.peekSync<T>(key).value;
  }

  set<T>(key: string, value: T, ttlSeconds: number): void {
    const now = Date.now();
    const payload: CacheEnvelope<T> = {
      createdAt: now,
      expiresAt: now + ttlSeconds * 1000,
      value,
    };
    this.rememberInMemory(key, payload);
    void this.writeDisk(key, payload);
  }

  private async writeDisk<T>(key: string, payload: CacheEnvelope<T>): Promise<void> {
    const target = this.filePath(key);
    this.writeCounter = (this.writeCounter + 1) % 100000;
    const tmp = `${target}.${process.pid}.${Date.now()}.${this.writeCounter}.tmp`;

    try {
      await fs.promises.mkdir(this.dir, { recursive: true });
      await fs.promises.writeFile(tmp, JSON.stringify(payload), 'utf8');
      try {
        await fs.promises.rename(tmp, target);
      } catch {
        // На Windows rename поверх открытого файла иногда даёт EPERM/EBUSY
        await fs.promises.copyFile(tmp, target);
        await fs.promises.unlink(tmp).catch(() => undefined);
      }
    } catch {
      await fs.promises.unlink(tmp).catch(() => undefined);
    }
  }

  async getOrSet<T>(
    key: string,
    ttlSeconds: number,
    loader: () => Promise<T>,
    options?: CacheGetOrSetOptions<T>
  ): Promise<T> {
    const cached = await this.peekAsync<T>(key);
    if (cached.found) {
      return cached.value as T;
    }

    // Параллельные запросы одного ключа ждут общий промис вместо повторного похода наверх
    const pending = this.inflight.get(key) as Promise<T> | undefined;
    if (pending) {
      return pending;
    }

    const promise = (async () => {
      const fresh = await loader();
      const allowed = options?.shouldCache ? options.shouldCache(fresh) : true;
      if (allowed) {
        const isEmpty =
          fresh === null ||
          fresh === undefined ||
          (Array.isArray(fresh) && fresh.length === 0);
        const effectiveTtl =
          isEmpty && typeof options?.emptyTtlSeconds === 'number'
            ? options.emptyTtlSeconds
            : ttlSeconds;
        if (effectiveTtl > 0) {
          this.set(key, fresh, effectiveTtl);
        }
      }
      return fresh;
    })();

    this.inflight.set(key, promise);
    try {
      return await promise;
    } finally {
      this.inflight.delete(key);
    }
  }

  /** Фоновая уборка просроченных .json и брошенных .tmp файлов */
  async cleanupExpired(): Promise<number> {
    let removed = 0;
    const now = Date.now();

    for (const [key, entry] of this.memory.entries()) {
      if (now > entry.expiresAt) {
        this.memory.delete(key);
      }
    }

    let entries: fs.Dirent[];
    try {
      entries = await fs.promises.readdir(this.dir, { withFileTypes: true });
    } catch {
      return 0;
    }

    for (const entry of entries) {
      if (!entry.isFile()) continue;
      const fullPath = path.join(this.dir, entry.name);

      if (entry.name.endsWith('.tmp')) {
        try {
          const stat = await fs.promises.stat(fullPath);
          if (now - stat.mtimeMs > 5 * 60 * 1000) {
            await fs.promises.unlink(fullPath);
            removed += 1;
          }
        } catch {
          // Игнорируем гонку удаления
        }
        continue;
      }

      if (!entry.name.endsWith('.json')) continue;

      try {
        const raw = await fs.promises.readFile(fullPath, 'utf8');
        const parsed = JSON.parse(raw) as { expiresAt?: unknown };
        if (typeof parsed?.expiresAt !== 'number' || now > parsed.expiresAt) {
          await fs.promises.unlink(fullPath);
          removed += 1;
        }
      } catch {
        // Битый JSON тоже удаляем
        await fs.promises.unlink(fullPath).catch(() => undefined);
        removed += 1;
      }
    }

    return removed;
  }

  async getStats(): Promise<{ files: number; bytes: number }> {
    let entries: fs.Dirent[];
    try {
      entries = await fs.promises.readdir(this.dir, { withFileTypes: true });
    } catch {
      return { files: 0, bytes: 0 };
    }
    let files = 0;
    let bytes = 0;
    for (const entry of entries) {
      if (!entry.isFile()) continue;
      try {
        const stat = await fs.promises.stat(path.join(this.dir, entry.name));
        files += 1;
        bytes += stat.size;
      } catch {
        // Игнорируем
      }
    }
    return { files, bytes };
  }

  async clearAll(): Promise<{ removedFiles: number; freedBytes: number }> {
    this.memory.clear();
    let entries: fs.Dirent[];
    try {
      entries = await fs.promises.readdir(this.dir, { withFileTypes: true });
    } catch {
      return { removedFiles: 0, freedBytes: 0 };
    }
    let removedFiles = 0;
    let freedBytes = 0;
    for (const entry of entries) {
      if (!entry.isFile()) continue;
      const fullPath = path.join(this.dir, entry.name);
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
}

export const fileCache = new FileCache();
