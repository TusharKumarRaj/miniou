import { eq, lt, lte, or, sql } from "@repo/database";
import { db } from "@repo/database";
import { rateLimitBucketsTable } from "@repo/database/models/rate-limit-bucket";
import { usersTable } from "@repo/database/models/user";

import { env } from "../env";

function formatRateLimitWindow(windowMs: number): string {
    const hourMs = 60 * 60 * 1000;
    const dayMs = 24 * hourMs;

    if (windowMs >= dayMs && windowMs % dayMs === 0) {
        const days = windowMs / dayMs;
        return days === 1 ? "per day" : `per ${days} days`;
    }

    if (windowMs >= hourMs && windowMs % hourMs === 0) {
        const hours = windowMs / hourMs;
        return hours === 1 ? "per hour" : `per ${hours} hours`;
    }

    const minutes = Math.max(1, Math.round(windowMs / (60 * 1000)));
    return minutes === 1 ? "per minute" : `per ${minutes} minutes`;
}

export class MeetingRateLimitError extends Error {
    constructor() {
        const windowLabel = formatRateLimitWindow(env.MEETING_RATE_LIMIT_WINDOW_MS);
        super(
            `Rate limit exceeded. You can send up to ${env.MEETING_RATE_LIMIT_MAX} messages ${windowLabel}. Try again later.`,
        );
        this.name = "MeetingRateLimitError";
    }
}

async function isExempt(userId: string): Promise<boolean> {
    if (env.MEETING_RATE_LIMIT_EXEMPT_EMAILS.length === 0) return false;

    const [user] = await db
        .select({ email: usersTable.email })
        .from(usersTable)
        .where(eq(usersTable.id, userId))
        .limit(1);
    return Boolean(user && env.MEETING_RATE_LIMIT_EXEMPT_EMAILS.includes(user.email.toLowerCase()));
}

/** Checks and counts in one statement, so messages sent together can't all read the same old count. */
export async function assertMeetingRateLimit(userId: string) {
    if (await isExempt(userId)) return;

    const { bucketKey, count, windowStart } = rateLimitBucketsTable;
    const now = new Date();
    const windowExpired = lte(windowStart, new Date(now.getTime() - env.MEETING_RATE_LIMIT_WINDOW_MS));

    const counted = await db
        .insert(rateLimitBucketsTable)
        .values({ bucketKey: `meeting:sendMessage:${userId}`, count: 1, windowStart: now })
        .onConflictDoUpdate({
            target: bucketKey,
            set: {
                count: sql`case when ${windowExpired} then 1 else ${count} + 1 end`,
                windowStart: sql`case when ${windowExpired} then excluded.window_start else ${windowStart} end`,
            },
            setWhere: or(windowExpired, lt(count, env.MEETING_RATE_LIMIT_MAX)),
        })
        .returning({ count });

    if (counted.length === 0) throw new MeetingRateLimitError();
}
