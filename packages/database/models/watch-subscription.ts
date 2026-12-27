import { pgTable, primaryKey, text, timestamp, uuid } from "drizzle-orm/pg-core";

import { usersTable } from "./user";

/** The Google push subscription currently active for each user and plugin. */
export const watchSubscriptionsTable = pgTable(
    "watch_subscriptions",
    {
        userId: uuid("user_id")
            .notNull()
            .references(() => usersTable.id, { onDelete: "cascade" }),
        plugin: text("plugin").$type<"gmail" | "googlecalendar">().notNull(),

        /** Calendar only: both ids are needed to stop a channel. */
        channelId: text("channel_id"),
        resourceId: text("resource_id"),

        expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    },
    (table) => [primaryKey({ columns: [table.userId, table.plugin] })],
);
