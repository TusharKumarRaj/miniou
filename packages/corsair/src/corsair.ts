import "dotenv/config";

import { createCorsair } from "corsair";
import { gmail } from "@corsair-dev/gmail";
import { googlecalendar } from "@corsair-dev/googlecalendar";

import { pool } from "@repo/database";

import { env } from "./env";

// Must match the scopes registered in Google Auth Platform → Data access.
// Corsair's defaults ask for more than miniou uses.
const GMAIL_SCOPES = [
    "https://www.googleapis.com/auth/gmail.readonly",
    "https://www.googleapis.com/auth/gmail.send",
];
const CALENDAR_SCOPES = ["https://www.googleapis.com/auth/calendar.events"];

function withScopes<T extends { oauthConfig?: { scopes: string[] } }>(plugin: T, scopes: string[]): T {
    if (!plugin.oauthConfig) throw new Error("Corsair plugin has no OAuth config to set scopes on");
    return { ...plugin, oauthConfig: { ...plugin.oauthConfig, scopes } };
}

export const corsair = createCorsair({
    multiTenancy: true,
    plugins: [
        withScopes(gmail({ permissions: { mode: "open" } }), GMAIL_SCOPES),
        withScopes(
            googlecalendar({
                permissions: {
                    mode: "cautious",
                    // Only reachable from the calendar page's delete button, which is the user's approval.
                    overrides: { "events.delete": "allow" },
                },
            }),
            CALENDAR_SCOPES,
        ),
    ],
    database: pool,
    kek: env.CORSAIR_KEK,
});
