/**
 * Fires many requests at once against a real Postgres, with Google replaced by a fake.
 * Needs TEST_DATABASE_URL: a migrated database used only for tests.
 */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, beforeEach, test } from "node:test";

const EXEMPT_EMAIL = "exempt@example.test";
const LIMIT = 5;

if (!process.env.TEST_DATABASE_URL) throw new Error("Set TEST_DATABASE_URL to a test database");
Object.assign(process.env, {
    DATABASE_URL: process.env.TEST_DATABASE_URL,
    JWT_SECRET: "test",
    CORSAIR_KEK: "0".repeat(64),
    MEETING_RATE_LIMIT_MAX: String(LIMIT),
    MEETING_RATE_LIMIT_WINDOW_MS: "3600000",
    MEETING_RATE_LIMIT_EXEMPT_EMAILS: ` ${EXEMPT_EMAIL.toUpperCase()} , other@example.test`,
});

const EMAIL = { to: "someone@example.test", subject: "Hi", body: "Hello" };
const EVENT = {
    title: "Standup",
    description: "",
    location: "",
    start: "2027-01-01T10:00:00+05:30",
    end: "2027-01-01T10:30:00+05:30",
    timeZone: "Asia/Kolkata",
    attendeeEmails: [],
};

let pool: typeof import("@repo/database").pool;
let meeting: InstanceType<typeof import("../meeting").default>;
let assertMeetingRateLimit: typeof import("../meeting/rate-limit").assertMeetingRateLimit;

let userId: string;
let sessionId: string;
const createdUsers: string[] = [];

/** Sends and creates that reached the fake Google, and how it should answer. */
let googleCalls = 0;
let googleStatus = 200;
let readBackStatus = 200;
let whileGoogleResponds: () => Promise<unknown>;

const realFetch = globalThis.fetch;

async function createUser(email = `${randomUUID()}@example.test`) {
    const { rows } = await pool.query(
        "insert into users (full_name, email) values ('Test', $1) returning id",
        [email],
    );
    createdUsers.push(rows[0].id);
    return rows[0].id as string;
}

async function setDraft(column: "pending_email" | "pending_calendar", draft: object) {
    await pool.query(`update chat_sessions set ${column} = $1 where id = $2`, [draft, sessionId]);
}

async function readSession() {
    const { rows } = await pool.query("select * from chat_sessions where id = $1", [sessionId]);
    return rows[0];
}

function together<T>(count: number, run: () => Promise<T>) {
    return Promise.allSettled(Array.from({ length: count }, run));
}

const succeeded = (results: PromiseSettledResult<unknown>[]) =>
    results.filter((result) => result.status === "fulfilled").length;

before(async () => {
    globalThis.fetch = async (_url, init) => {
        const isSend = init?.method === "POST";
        if (isSend) {
            googleCalls++;
            await whileGoogleResponds();
        }
        return Response.json(
            { id: "google-id", summary: EVENT.title, start: { dateTime: EVENT.start } },
            { status: isSend ? googleStatus : readBackStatus },
        );
    };

    ({ pool } = await import("@repo/database"));
    const { corsair, withUserTenant } = await import("@repo/corsair");
    const { default: IntegrationService } = await import("../integration");
    const { default: MeetingService } = await import("../meeting");
    ({ assertMeetingRateLimit } = await import("../meeting/rate-limit"));
    meeting = new MeetingService();

    userId = await createUser();
    await new IntegrationService().ensureTenant(userId);
    for (const plugin of ["gmail", "googlecalendar"] as const) {
        await corsair.keys[plugin].set_client_id("test");
        await corsair.keys[plugin].set_client_secret("test");
        const { keys } = withUserTenant(userId)[plugin];
        await keys.set_access_token("test");
        await keys.set_refresh_token("test");
        await keys.set_expires_at(String(Math.floor(Date.now() / 1000) + 3600));
    }
});

beforeEach(async () => {
    googleCalls = 0;
    googleStatus = 200;
    readBackStatus = 200;
    whileGoogleResponds = () => new Promise((resolve) => setTimeout(resolve, 200));
    const { rows } = await pool.query("insert into chat_sessions (user_id) values ($1) returning id", [userId]);
    sessionId = rows[0].id;
});

after(async () => {
    globalThis.fetch = realFetch;
    await pool.query("delete from corsair_events where account_id in (select id from corsair_accounts where tenant_id = $1)", [userId]);
    await pool.query("delete from corsair_entities where account_id in (select id from corsair_accounts where tenant_id = $1)", [userId]);
    await pool.query("delete from corsair_accounts where tenant_id = $1", [userId]);
    await pool.query("delete from rate_limit_buckets where bucket_key like any($1)", [createdUsers.map((id) => `%${id}`)]);
    await pool.query("delete from users where id = any($1)", [createdUsers]);
    await pool.end();
});

test("100 simultaneous confirms send one email", async () => {
    await setDraft("pending_email", EMAIL);
    const results = await together(100, () => meeting.confirmEmailSend(userId, { sessionId }));
    assert.equal(googleCalls, 1);
    assert.equal(succeeded(results), 1);
    assert.equal((await readSession()).pending_email, null);
});

test("100 simultaneous confirms create one calendar event", async () => {
    await setDraft("pending_calendar", EVENT);
    const results = await together(100, () => meeting.confirmCalendarEvent(userId, { sessionId }));
    assert.equal(googleCalls, 1);
    assert.equal(succeeded(results), 1);
    assert.equal((await readSession()).pending_calendar, null);
});

test("a draft Google rejects can be sent again", async () => {
    await setDraft("pending_email", EMAIL);
    googleStatus = 400;
    await assert.rejects(meeting.confirmEmailSend(userId, { sessionId }), { name: "ApiError" });
    googleStatus = 200;
    await meeting.confirmEmailSend(userId, { sessionId });
    assert.equal(googleCalls, 2);
});

test("a dropped connection keeps the draft and asks the user to check", async () => {
    await setDraft("pending_email", EMAIL);
    whileGoogleResponds = () => Promise.reject(new TypeError("fetch failed"));
    await assert.rejects(meeting.confirmEmailSend(userId, { sessionId }), /Check your Sent folder/);
    assert.equal(googleCalls, 1);
    assert.deepEqual((await readSession()).pending_email, EMAIL);
});

test("a failure after the email went out isn't reported as unsent", async () => {
    await setDraft("pending_email", EMAIL);
    readBackStatus = 403;
    await assert.rejects(meeting.confirmEmailSend(userId, { sessionId }), /Check your Sent folder/);
    assert.equal(googleCalls, 1);
});

test("a draft being sent can't be discarded", async () => {
    await setDraft("pending_email", EMAIL);
    whileGoogleResponds = () =>
        assert.rejects(meeting.cancelEmailPreview(userId, { sessionId }), { name: "DraftInProgressError" });
    await meeting.confirmEmailSend(userId, { sessionId });
});

test("a newer draft written during a send is kept", async () => {
    await setDraft("pending_email", EMAIL);
    const newer = { ...EMAIL, subject: "Newer" };
    whileGoogleResponds = () =>
        pool.query("update chat_sessions set pending_email = $1, draft_claimed_at = null where id = $2", [newer, sessionId]);
    await meeting.confirmEmailSend(userId, { sessionId });
    assert.deepEqual((await readSession()).pending_email, newer);
});

test("a claim left by a crash expires", async () => {
    await setDraft("pending_email", EMAIL);
    const claimAgedMinutes = (minutes: number) =>
        pool.query("update chat_sessions set draft_claimed_at = now() - $1 * interval '1 minute' where id = $2", [minutes, sessionId]);
    await claimAgedMinutes(5);
    await assert.rejects(meeting.confirmEmailSend(userId, { sessionId }), { name: "DraftInProgressError" });
    await claimAgedMinutes(11);
    await meeting.confirmEmailSend(userId, { sessionId });
    assert.equal(googleCalls, 1);
});

test("simultaneous messages can't exceed the limit, before or after the window resets", async () => {
    const user = await createUser();
    assert.equal(succeeded(await together(100, () => assertMeetingRateLimit(user))), LIMIT);
    await pool.query(
        "update rate_limit_buckets set window_start = now() - interval '61 minutes' where bucket_key like $1",
        [`%${user}`],
    );
    assert.equal(succeeded(await together(100, () => assertMeetingRateLimit(user))), LIMIT);
});

test("an exempt account has no limit", async () => {
    const user = await createUser(EXEMPT_EMAIL);
    assert.equal(succeeded(await together(30, () => assertMeetingRateLimit(user))), 30);
});
