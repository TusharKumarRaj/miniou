import { randomUUID } from "node:crypto";

import { corsair } from "@repo/corsair";
import { logger } from "@repo/logger";

import { env } from "../env";
import { PermanentJobError } from "../jobs/queue";

import { signWebhookTenant } from "./tenant-token";

export type CorsairPlugin = "gmail" | "googlecalendar";

type Watch = { channelId: string | null; resourceId: string | null; expiresAt: Date };

type PluginKeys = {
    keys: {
        get_refresh_token: () => Promise<string | null>;
        get_integration_credentials: () => Promise<{
            client_id?: string | null;
            client_secret?: string | null;
        }>;
    };
};

const CALENDAR_WATCH_MS = 6 * 24 * 60 * 60 * 1000;

async function postToGoogle(url: string, action: string, init: { headers?: HeadersInit; body: BodyInit }) {
    const response = await fetch(url, { method: "POST", signal: AbortSignal.timeout(30_000), ...init });
    if (response.ok) return response;

    const body = await response.text();
    const message = `${action} failed (${response.status}): ${body}`;
    // The user removed access, or left the permission unticked. Only reconnecting helps.
    if (/invalid_grant|insufficientPermissions/.test(body)) {
        throw new PermanentJobError(message, "access_lost");
    }
    // The request itself is wrong. Other errors, including 403 for too many requests, may pass.
    if (response.status === 400 || response.status === 404) throw new PermanentJobError(message);
    throw new Error(message);
}

/** Access tokens last an hour and renewals run days apart, so always get a fresh one. */
async function getFreshAccessToken(userId: string, plugin: CorsairPlugin): Promise<string> {
    const { keys } = (corsair.withTenant(userId) as unknown as Record<CorsairPlugin, PluginKeys>)[plugin];
    const [refreshToken, client] = await Promise.all([
        keys.get_refresh_token(),
        keys.get_integration_credentials(),
    ]);
    if (!refreshToken || !client.client_id || !client.client_secret) {
        throw new PermanentJobError(`${plugin} is not connected for this user`);
    }

    const response = await postToGoogle("https://oauth2.googleapis.com/token", "Token refresh", {
        body: new URLSearchParams({
            client_id: client.client_id,
            client_secret: client.client_secret,
            refresh_token: refreshToken,
            grant_type: "refresh_token",
        }),
    });
    const { access_token } = (await response.json()) as { access_token: string };
    return access_token;
}

async function callGoogleApi(userId: string, plugin: CorsairPlugin, action: string, url: string, body: object) {
    const accessToken = await getFreshAccessToken(userId, plugin);
    return postToGoogle(url, action, {
        headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
        body: JSON.stringify(body),
    });
}

export function buildWebhookUrl(userId: string): string {
    const baseUrl = env.APP_URL.replace(/\/$/, "");
    const tenant = signWebhookTenant(userId);
    return `${baseUrl}/api/webhooks?tenant=${encodeURIComponent(tenant)}`;
}

function decodeGmailPushEmail(body: unknown): string | null {
    if (!body || typeof body !== "object") return null;
    const message = (body as { message?: { data?: string } }).message;
    if (!message?.data) return null;

    try {
        const json = Buffer.from(message.data, "base64").toString("utf-8");
        const parsed = JSON.parse(json) as { emailAddress?: string };
        return parsed.emailAddress ?? null;
    } catch {
        return null;
    }
}

export function extractGmailPushEmail(body: unknown): string | null {
    return decodeGmailPushEmail(body);
}

async function registerGmailWatch(userId: string): Promise<Watch | null> {
    const topicName = env.GMAIL_PUBSUB_TOPIC?.trim();
    if (!topicName) {
        logger.debug("Skipping Gmail watch — GMAIL_PUBSUB_TOPIC is not set");
        return null;
    }

    const response = await callGoogleApi(
        userId,
        "gmail",
        "Gmail watch",
        "https://gmail.googleapis.com/gmail/v1/users/me/watch",
        { topicName, labelIds: ["INBOX"] },
    );
    const { expiration } = (await response.json()) as { expiration: string };
    return { channelId: null, resourceId: null, expiresAt: new Date(Number(expiration)) };
}

async function registerCalendarWatch(userId: string): Promise<Watch> {
    // Google rejects a channel id that is still in use, so every registration needs a new one.
    const channelId = randomUUID();
    const requestedExpiry = Date.now() + CALENDAR_WATCH_MS;

    const response = await callGoogleApi(
        userId,
        "googlecalendar",
        "Calendar watch",
        "https://www.googleapis.com/calendar/v3/calendars/primary/events/watch",
        {
            id: channelId,
            type: "web_hook",
            address: buildWebhookUrl(userId),
            expiration: String(requestedExpiry),
        },
    );
    const { resourceId, expiration } = (await response.json()) as {
        resourceId: string;
        expiration?: string;
    };
    return { channelId, resourceId, expiresAt: new Date(Number(expiration ?? requestedExpiry)) };
}

export async function stopCalendarChannel(userId: string, channelId: string, resourceId: string) {
    await callGoogleApi(
        userId,
        "googlecalendar",
        "Stopping calendar channel",
        "https://www.googleapis.com/calendar/v3/channels/stop",
        { id: channelId, resourceId },
    );
}

/** Returns null when push isn't configured for the plugin. */
export async function registerPluginWatch(userId: string, plugin: CorsairPlugin): Promise<Watch | null> {
    const watch = plugin === "gmail" ? await registerGmailWatch(userId) : await registerCalendarWatch(userId);
    if (watch) logger.info(`Registered ${plugin} watch for tenant ${userId}`);
    return watch;
}
