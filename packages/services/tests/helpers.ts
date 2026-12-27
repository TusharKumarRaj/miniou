import { randomUUID } from "node:crypto";

import { corsair, withUserTenant } from "@repo/corsair";
import { pool } from "@repo/database";

import IntegrationService from "../integration";

const createdUsers: string[] = [];

export async function createUser(): Promise<string> {
    const { rows } = await pool.query(
        "insert into users (full_name, email) values ('Test', $1) returning id",
        [`${randomUUID()}@example.test`],
    );
    createdUsers.push(rows[0].id);
    return rows[0].id;
}

export async function createCalendarUser(): Promise<string> {
    const userId = await createUser();
    await new IntegrationService().ensureTenant(userId);
    await corsair.keys.googlecalendar.set_client_id("test");
    await corsair.keys.googlecalendar.set_client_secret("test");
    const { keys } = withUserTenant(userId).googlecalendar;
    await keys.set_access_token("test");
    await keys.set_refresh_token("test");
    await keys.set_expires_at(String(Math.floor(Date.now() / 1000) + 3600));
    return userId;
}

export async function cleanUp() {
    const accounts = "(select id from corsair_accounts where tenant_id = any($1))";
    await pool.query(`delete from corsair_events where account_id in ${accounts}`, [createdUsers]);
    await pool.query(`delete from corsair_entities where account_id in ${accounts}`, [createdUsers]);
    await pool.query("delete from corsair_accounts where tenant_id = any($1)", [createdUsers]);
    await pool.query("delete from users where id = any($1)", [createdUsers]);
    await pool.end();
}

export const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
