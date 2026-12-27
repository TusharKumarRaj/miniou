import { and, eq, sql } from "@repo/database";
import { db } from "@repo/database";
import { jobsTable } from "@repo/database/models/job";
import { watchSubscriptionsTable } from "@repo/database/models/watch-subscription";
import { logger } from "@repo/logger";

import { enqueueJob, type Job, type JobHandler } from "../jobs/queue";

import { type CorsairPlugin, registerPluginWatch, stopCalendarChannel } from "./register";

const JOB_TYPE = {
    gmail: "watch.renew.gmail",
    googlecalendar: "watch.renew.googlecalendar",
} as const;

const DAY_MS = 24 * 60 * 60 * 1000;

const watchJobKey = (userId: string, plugin: CorsairPlugin) => `watch:${plugin}:${userId}`;

const subscriptionOf = (userId: string, plugin: CorsairPlugin) =>
    and(eq(watchSubscriptionsTable.userId, userId), eq(watchSubscriptionsTable.plugin, plugin));

export async function enqueueWatch(userId: string, plugin: CorsairPlugin) {
    await enqueueJob({ type: JOB_TYPE[plugin], userId, dedupeKey: watchJobKey(userId, plugin) });
}

/** Plugins Google no longer lets us use for this user, as found by the last renewal. */
export async function getPluginsWithLostAccess(userId: string): Promise<CorsairPlugin[]> {
    const lost = await db
        .select({ type: jobsTable.type })
        .from(jobsTable)
        .where(and(eq(jobsTable.userId, userId), eq(jobsTable.errorCode, "access_lost")));
    return (["gmail", "googlecalendar"] as const).filter((plugin) =>
        lost.some((job) => job.type === JOB_TYPE[plugin]),
    );
}

/** Google only pushes changes for about a week per registration, so register again before it lapses. */
async function renewWatch({ userId }: Job, plugin: CorsairPlugin): Promise<Date | void> {
    const watch = await registerPluginWatch(userId, plugin);
    if (!watch) return;

    const [previous] = await db
        .select()
        .from(watchSubscriptionsTable)
        .where(subscriptionOf(userId, plugin));
    await db
        .insert(watchSubscriptionsTable)
        .values({ userId, plugin, ...watch })
        .onConflictDoUpdate({
            target: [watchSubscriptionsTable.userId, watchSubscriptionsTable.plugin],
            set: watch,
        });

    // The new channel is already live, so no change is missed while the old one is stopped.
    if (previous) await stopQuietly(userId, previous);

    // Google asks for a daily renewal for Gmail. Calendar channels are replaced a day before expiry.
    return new Date(plugin === "gmail" ? Date.now() + DAY_MS : watch.expiresAt.getTime() - DAY_MS);
}

export const watchJobHandlers: Record<string, JobHandler> = {
    [JOB_TYPE.gmail]: (job) => renewWatch(job, "gmail"),
    [JOB_TYPE.googlecalendar]: (job) => renewWatch(job, "googlecalendar"),
};

async function stopQuietly(userId: string, channel: { channelId: string | null; resourceId: string | null }) {
    if (!channel.channelId || !channel.resourceId) return;
    try {
        await stopCalendarChannel(userId, channel.channelId, channel.resourceId);
    } catch (err) {
        // Harmless: it expires by itself within days.
        logger.warn(`Could not stop calendar channel: ${err instanceof Error ? err.message : String(err)}`);
    }
}

/** Call before the user's tokens are deleted: stopping a channel needs them. */
export async function cancelWatch(userId: string, plugin: CorsairPlugin) {
    await db.delete(jobsTable).where(eq(jobsTable.dedupeKey, watchJobKey(userId, plugin)));
    const [channel] = await db
        .delete(watchSubscriptionsTable)
        .where(subscriptionOf(userId, plugin))
        .returning();
    if (channel) await stopQuietly(userId, channel);
}

/** Creates jobs for accounts connected before renewal existed. Safe to run on every start. */
export async function enqueueMissingWatches() {
    await db.execute(sql`
        insert into jobs (type, user_id, dedupe_key)
        select 'watch.renew.' || i.name, u.id, 'watch:' || i.name || ':' || u.id
        from corsair_accounts a
        join corsair_integrations i on i.id = a.integration_id
        join users u on u.id::text = a.tenant_id
        where i.name in ('gmail', 'googlecalendar')
          and jsonb_typeof(a.config -> 'refresh_token') = 'string'
        on conflict (dedupe_key) do nothing
    `);
}
