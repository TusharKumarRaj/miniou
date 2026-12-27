import { createHash } from "node:crypto";

import { Redis } from "ioredis";

import { logger } from "@repo/logger";

import { env } from "../env";
import type { SyncChannel } from "../sync-signal";

/** Upper bound on staleness if a change notification from Google never arrives. */
const TTL_MS = 60 * 1000;

/** The cache is optional: with no Redis, or a broken one, every call goes to Google as before. */
const redis = env.REDIS_URL
    ? new Redis(env.REDIS_URL, {
          enableOfflineQueue: false,
          maxRetriesPerRequest: 0,
          commandTimeout: 250,
      })
    : null;
redis?.on("error", (err) => logger.debug(`Redis: ${err.message}`));

/** Loads in progress in this process, so identical requests share one. */
const loading = new Map<string, Promise<unknown>>();

const versionKey = (userId: string, channel: SyncChannel) => `version:${channel}:${userId}`;

/**
 * Cache-aside read. The key contains a version that invalidateCache increments, so a slow load
 * that started before a change stores its result under the old version, where nobody reads it.
 */
export async function cached<T>(
    userId: string,
    channel: SyncChannel,
    params: unknown,
    load: () => Promise<T>,
): Promise<T> {
    if (!redis) return load();

    let key: string;
    try {
        const version = (await redis.get(versionKey(userId, channel))) ?? "0";
        const hash = createHash("sha256").update(JSON.stringify(params)).digest("hex");
        key = `data:${channel}:${userId}:${version}:${hash}`;
        const hit = await redis.get(key);
        if (hit !== null) return JSON.parse(hit) as T;
    } catch {
        return load();
    }

    const existing = loading.get(key);
    if (existing) return existing as Promise<T>;

    const promise = load()
        .then(async (value) => {
            await redis.set(key, JSON.stringify(value), "PX", TTL_MS).catch(() => undefined);
            return value;
        })
        .finally(() => loading.delete(key));
    loading.set(key, promise);
    return promise;
}

export async function invalidateCache(userId: string, channel: SyncChannel): Promise<void> {
    try {
        await redis?.incr(versionKey(userId, channel));
    } catch (err) {
        logger.warn(`Cache invalidation failed, data may be stale for a minute: ${(err as Error).message}`);
    }
}

/** Runs a change and then invalidates, even on error: a failed request may still have reached Google. */
export async function invalidatingCache<T>(
    userId: string,
    channel: SyncChannel,
    change: () => Promise<T>,
): Promise<T> {
    try {
        return await change();
    } finally {
        await invalidateCache(userId, channel);
    }
}

export async function closeCache(): Promise<void> {
    redis?.disconnect();
}
