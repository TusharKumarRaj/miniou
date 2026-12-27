import { eq } from "@repo/database";
import { db } from "@repo/database";
import { usersTable } from "@repo/database/models/user";
import { invalidateCache } from "../cache";

import { extractGmailPushEmail } from "./register";
import { verifyWebhookTenant } from "./tenant-token";
import { enqueueWatch } from "./watch-job";

export { buildWebhookUrl, extractGmailPushEmail } from "./register";
export { signWebhookTenant, verifyWebhookTenant } from "./tenant-token";

export default class WebhookService {
    public resolveTenantId(query: Record<string, unknown>): string | null {
        const tenantParam = query.tenant;
        if (typeof tenantParam === "string" && tenantParam.length > 0) {
            const userId = verifyWebhookTenant(tenantParam);
            if (userId) return userId;
        }

        return null;
    }

    public async resolveTenantIdFromGmailPush(body: unknown): Promise<string | null> {
        const email = extractGmailPushEmail(body);
        if (!email) return null;

        const rows = await db
            .select({ id: usersTable.id })
            .from(usersTable)
            .where(eq(usersTable.email, email))
            .limit(1);

        return rows[0]?.id ?? null;
    }

    public async registerAfterConnect(userId: string, plugin: "gmail" | "googlecalendar"): Promise<void> {
        await invalidateCache(userId, plugin);
        await enqueueWatch(userId, plugin);
    }
}
