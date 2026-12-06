import { Redis } from 'ioredis';

export interface CacheStore {
  mode: 'redis' | 'memory';
  get(key: string): Promise<string | null>;
  set(key: string, value: string, ttlSeconds?: number): Promise<void>;
  del(key: string): Promise<void>;
  incrWithWindow(key: string, windowSeconds: number): Promise<number>;
  sadd(key: string, member: string): Promise<void>;
  srem(key: string, member: string): Promise<void>;
  smembers(key: string): Promise<string[]>;
  ping(): Promise<boolean>;
  close(): Promise<void>;
}

class MemoryCacheStore implements CacheStore {
  mode: 'memory' = 'memory';
  private kv = new Map<string, { value: string; expiresAt: number | null }>();
  private sets = new Map<string, Set<string>>();

  async get(key: string): Promise<string | null> {
    const entry = this.kv.get(key);
    if (!entry) return null;
    if (entry.expiresAt && Date.now() > entry.expiresAt) {
      this.kv.delete(key);
      return null;
    }
    return entry.value;
  }

  async set(key: string, value: string, ttlSeconds?: number): Promise<void> {
    const expiresAt = ttlSeconds ? Date.now() + ttlSeconds * 1000 : null;
    this.kv.set(key, { value, expiresAt });
  }

  async del(key: string): Promise<void> {
    this.kv.delete(key);
    this.sets.delete(key);
  }

  async incrWithWindow(key: string, windowSeconds: number): Promise<number> {
    const existing = await this.get(key);
    const next = existing ? Number(existing) + 1 : 1;
    const prevEntry = this.kv.get(key);
    const expiresAt =
      prevEntry?.expiresAt && prevEntry.expiresAt > Date.now()
        ? prevEntry.expiresAt
        : Date.now() + windowSeconds * 1000;
    this.kv.set(key, { value: String(next), expiresAt });
    return next;
  }

  async sadd(key: string, member: string): Promise<void> {
    if (!this.sets.has(key)) this.sets.set(key, new Set());
    this.sets.get(key)!.add(member);
  }

  async srem(key: string, member: string): Promise<void> {
    this.sets.get(key)?.delete(member);
  }

  async smembers(key: string): Promise<string[]> {
    return Array.from(this.sets.get(key) ?? []);
  }

  async ping(): Promise<boolean> {
    return true;
  }

  async close(): Promise<void> {
    this.kv.clear();
    this.sets.clear();
  }
}

export function createCacheStore(redisUrl?: string): CacheStore {
  if (!redisUrl) {
    return new MemoryCacheStore();
  }

  const client = new Redis(redisUrl, {
    maxRetriesPerRequest: 2,
    lazyConnect: true,
  });

  client.on('error', () => {
    // Handled gracefully by health check and operations
  });

  return {
    mode: 'redis',
    async get(key: string) {
      return client.get(key);
    },
    async set(key: string, value: string, ttlSeconds?: number) {
      if (ttlSeconds) {
        await client.set(key, value, 'EX', ttlSeconds);
      } else {
        await client.set(key, value);
      }
    },
    async del(key: string) {
      await client.del(key);
    },
    async incrWithWindow(key: string, windowSeconds: number) {
      const count = await client.incr(key);
      if (count === 1) {
        await client.expire(key, windowSeconds);
      }
      return count;
    },
    async sadd(key: string, member: string) {
      await client.sadd(key, member);
    },
    async srem(key: string, member: string) {
      await client.srem(key, member);
    },
    async smembers(key: string) {
      return client.smembers(key);
    },
    async ping() {
      try {
        const res = await client.ping();
        return res === 'PONG';
      } catch {
        return false;
      }
    },
    async close() {
      await client.quit().catch(() => {});
    },
  };
}
