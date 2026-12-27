import { sql } from "drizzle-orm";
import { index, integer, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";

import { usersTable } from "./user";

/** Background work. A finished job is deleted; a recurring one has its run_at moved forward. */
export const jobsTable = pgTable(
    "jobs",
    {
        id: uuid("id").primaryKey().defaultRandom(),
        type: text("type").notNull(),
        userId: uuid("user_id")
            .notNull()
            .references(() => usersTable.id, { onDelete: "cascade" }),

        /** At most one job per key, so enqueueing twice is harmless. */
        dedupeKey: text("dedupe_key").notNull().unique(),

        runAt: timestamp("run_at", { withTimezone: true }).notNull().defaultNow(),
        attempts: integer("attempts").notNull().default(0),

        /** Identifies the worker run that holds the job until locked_until. */
        lockToken: uuid("lock_token"),
        lockedUntil: timestamp("locked_until", { withTimezone: true }),

        lastError: text("last_error"),
        /** Why a job gave up, when the app needs to act on it. */
        errorCode: text("error_code").$type<"access_lost">(),
        /** Set when retries ran out. The row stays so the failure can be inspected. */
        failedAt: timestamp("failed_at", { withTimezone: true }),
        createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    },
    (table) => [index("jobs_due_idx").on(table.runAt).where(sql`${table.failedAt} is null`)],
);
