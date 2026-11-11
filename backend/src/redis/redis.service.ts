import { Injectable, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import Redis from "ioredis";

function sanitizeRedisUrl(url: string | undefined): string {
  if (!url) return "redis://127.0.0.1:6379";
  try {
    const parsed = new URL(url);
    if (parsed.hostname === "localhost") {
      parsed.hostname = "127.0.0.1";
      return parsed.toString();
    }
  } catch {
    return url.replace("://localhost:", "://127.0.0.1:").replace("://localhost/", "://127.0.0.1/");
  }
  return url;
}

export const SESSION_STORE_PREFIX = "sess:";

@Injectable()
export class RedisService implements OnModuleInit, OnModuleDestroy {
  private client: Redis;

  constructor(private readonly configService: ConfigService) {
    const rawUrl = this.configService.get<string>("redisUrl") || "redis://127.0.0.1:6379";
    const redisUrl = sanitizeRedisUrl(rawUrl);
    this.client = new Redis(redisUrl, {
      maxRetriesPerRequest: null,
      enableReadyCheck: false,
    });
  }

  onModuleInit() {
    // client initialized in constructor
  }

  getClient(): Redis {
    return this.client;
  }

  async get(key: string): Promise<string | null> {
    return this.client.get(key);
  }

  async set(key: string, value: string, ttlSeconds?: number): Promise<void> {
    if (ttlSeconds) {
      await this.client.set(key, value, "EX", ttlSeconds);
    } else {
      await this.client.set(key, value);
    }
  }

  async del(key: string): Promise<void> {
    await this.client.del(key);
  }

  async invalidateSessionsForUser(userId: string): Promise<number> {
    let cursor = "0";
    let deleted = 0;

    do {
      const [nextCursor, keys] = await this.client.scan(
        cursor,
        "MATCH",
        `${SESSION_STORE_PREFIX}*`,
        "COUNT",
        "100",
      );
      cursor = nextCursor;
      if (!keys.length) continue;

      const values = await this.client.mget(...keys);
      const keysToDelete: string[] = [];
      values.forEach((raw, index) => {
        if (!raw) return;
        try {
          const session = JSON.parse(raw) as { userId?: string };
          if (session?.userId === userId) keysToDelete.push(keys[index]);
        } catch {
          // Ignore malformed data; SessionAuthGuard remains authoritative.
        }
      });

      if (keysToDelete.length) deleted += await this.client.del(...keysToDelete);
    } while (cursor !== "0");

    return deleted;
  }

  async onModuleDestroy() {
    if (this.client) {
      await this.client.quit();
    }
  }
}
