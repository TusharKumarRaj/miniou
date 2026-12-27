import { setupCorsair } from "corsair";
import { and, eq } from "@repo/database";
import { db } from "@repo/database";
import {
    corsairAccounts,
    corsairEntities,
    corsairEvents,
    corsairIntegrations,
} from "@repo/database/models/corsair";
import { corsair } from "@repo/corsair";

import { invalidateCache } from "../cache";
import { env } from "../env";

import { getSyncSignals } from "../sync-signal";
import { cancelWatch, getPluginsWithLostAccess } from "../webhooks/watch-job";

import {
    type CorsairPlugin,
    disconnectInputModel,
    type DisconnectInputModel,
    getConnectUrlInputModel,
    type GetConnectUrlInputModel,
} from "./model";

function isAccountConnected(config: Record<string, unknown>) {
    return (
        typeof config.access_token === "string" ||
        typeof config.refresh_token === "string"
    );
}

export default class IntegrationService {
    public async ensureTenant(userId: string) {
        await setupCorsair(corsair, { tenantId: userId });
    }

    public async getConnectionStatus(userId: string) {
        const accounts = await db
            .select({
                name: corsairIntegrations.name,
                config: corsairAccounts.config,
            })
            .from(corsairAccounts)
            .innerJoin(
                corsairIntegrations,
                eq(corsairAccounts.integrationId, corsairIntegrations.id),
            )
            .where(eq(corsairAccounts.tenantId, userId));

        const lostAccess = await getPluginsWithLostAccess(userId);
        const status = {
            gmail: false,
            googlecalendar: false,
            needsReconnect: [] as CorsairPlugin[],
        };

        for (const account of accounts) {
            const config = account.config as Record<string, unknown>;
            if (!isAccountConnected(config)) continue;

            if (account.name !== "gmail" && account.name !== "googlecalendar") continue;
            if (lostAccess.includes(account.name)) status.needsReconnect.push(account.name);
            else status[account.name] = true;
        }

        return status;
    }

    public async getConnectUrl(userId: string, payload: GetConnectUrlInputModel) {
        const { plugin } = await getConnectUrlInputModel.parseAsync(payload);

        await this.ensureTenant(userId);

        const url = new URL("/api/integrations/connect", env.APP_URL);
        url.searchParams.set("plugin", plugin);

        return { url: url.toString() };
    }

    /**
     * Forgets the saved Google tokens and the mail/calendar data cached for this plugin.
     * Does not revoke at Google: that would also cut off the other plugin, since both share one client.
     */
    public async disconnect(userId: string, payload: DisconnectInputModel) {
        const { plugin } = await disconnectInputModel.parseAsync(payload);

        await cancelWatch(userId, plugin);

        await db.transaction(async (tx) => {
            const accounts = await tx
                .select({ id: corsairAccounts.id })
                .from(corsairAccounts)
                .innerJoin(
                    corsairIntegrations,
                    eq(corsairAccounts.integrationId, corsairIntegrations.id),
                )
                .where(
                    and(eq(corsairAccounts.tenantId, userId), eq(corsairIntegrations.name, plugin)),
                );

            for (const { id } of accounts) {
                await tx.delete(corsairEvents).where(eq(corsairEvents.accountId, id));
                await tx.delete(corsairEntities).where(eq(corsairEntities.accountId, id));
                await tx
                    .update(corsairAccounts)
                    .set({ config: {}, updatedAt: new Date() })
                    .where(eq(corsairAccounts.id, id));
            }
        });
        await invalidateCache(userId, plugin);

        return { success: true as const };
    }

    public getSyncRevision(userId: string) {
        return getSyncSignals(userId);
    }
}
