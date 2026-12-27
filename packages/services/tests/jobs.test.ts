/** The job queue and watch renewal, against a real Postgres with a fake Google. */
import "./setup";

import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";

import { pool } from "@repo/database";

import IntegrationService from "../integration";
import { claimJob, enqueueJob, PermanentJobError, retryDelayMs, runJob, startWorker } from "../jobs/queue";
import { enqueueMissingWatches, enqueueWatch, watchJobHandlers } from "../webhooks/watch-job";

import { cleanUp, createCalendarUser, createUser, sleep } from "./helpers";

let userId: string;

const enqueue = (key = "job") => enqueueJob({ type: "test", userId, dedupeKey: key });
const makeDue = () => pool.query("update jobs set run_at = now()");
const jobs = async () => (await pool.query("select * from jobs order by dedupe_key")).rows;

before(async () => {
    userId = await createUser();
});
beforeEach(() => pool.query("delete from jobs"));
after(cleanUp);

test("10 workers run each of 500 jobs exactly once", async () => {
    for (let i = 0; i < 500; i++) await enqueue(`job-${i}`);
    const runs = new Map<string, number>();
    const handlers = {
        test: async (job: { dedupeKey: string }) => {
            runs.set(job.dedupeKey, (runs.get(job.dedupeKey) ?? 0) + 1);
            await sleep(5);
        },
    };
    const stops = Array.from({ length: 10 }, () => startWorker(handlers, 20));
    for (let i = 0; i < 200 && (await jobs()).length > 0; i++) await sleep(50);
    await Promise.all(stops.map((stop) => stop()));

    assert.equal((await jobs()).length, 0);
    assert.equal(runs.size, 500);
    assert.ok([...runs.values()].every((count) => count === 1));
});

test("a failing job is retried later, then given up on", async () => {
    await enqueue();
    const handlers = { test: () => Promise.reject(new Error("Google is down")) };

    await runJob((await claimJob())!, handlers);
    assert.equal(await claimJob(), undefined, "must wait before retrying");

    for (let i = 2; i <= 8; i++) {
        await makeDue();
        await runJob((await claimJob())!, handlers);
    }
    const [job] = await jobs();
    assert.equal(job.attempts, 8);
    assert.equal(job.last_error, "Google is down");
    assert.ok(job.failed_at);
    await makeDue();
    assert.equal(await claimJob(), undefined);
});

test("retry delays grow and are capped at an hour", () => {
    for (const [attempt, full] of [[1, 30_000], [2, 60_000], [5, 480_000], [20, 3_600_000]] as const) {
        const delay = retryDelayMs(attempt);
        assert.ok(delay >= full / 2 && delay <= full, `attempt ${attempt}: ${delay}`);
    }
});

test("a permanent error is not retried", async () => {
    await enqueue();
    await runJob((await claimJob())!, { test: () => Promise.reject(new PermanentJobError("revoked")) });
    assert.ok((await jobs())[0].failed_at);
});

test("a crashed worker's job is picked up, and the old worker can't finish it", async () => {
    await enqueue();
    const crashed = (await claimJob())!;
    assert.equal(await claimJob(), undefined);

    await pool.query("update jobs set locked_until = now() - interval '1 second'");
    const second = (await claimJob())!;
    assert.equal(second.id, crashed.id);

    await runJob(crashed, { test: async () => undefined });
    assert.equal((await jobs()).length, 1, "the late worker must not delete the job");
    await runJob(second, { test: async () => undefined });
    assert.equal((await jobs()).length, 0);
});

test("a job enqueued again while running runs again", async () => {
    await enqueue();
    await runJob((await claimJob())!, { test: () => enqueue() });
    assert.ok(await claimJob());
});

test("calendar watches are renewed on a new channel, then the old one is stopped", async () => {
    const calendarUser = await createCalendarUser();
    const calls: { path: string; body: Record<string, string> }[] = [];
    const realFetch = globalThis.fetch;
    const status = () => new IntegrationService().getConnectionStatus(calendarUser);
    let revoked = false;
    globalThis.fetch = async (url, init) => {
        const { pathname, hostname } = new URL(String(url));
        if (hostname === "oauth2.googleapis.com") {
            return revoked
                ? Response.json({ error: "invalid_grant" }, { status: 400 })
                : Response.json({ access_token: "fresh" });
        }
        const body = JSON.parse(String(init?.body));
        calls.push({ path: pathname.split("/").at(-1)!, body });
        return Response.json({ resourceId: `resource-of-${body.id}`, expiration: body.expiration });
    };

    try {
        await enqueueMissingWatches();
        await enqueueMissingWatches();
        assert.equal((await jobs()).length, 1, "existing accounts get exactly one job");

        await runJob((await claimJob())!, watchJobHandlers);
        const daysUntilRenewal = ((await jobs())[0].run_at - Date.now()) / 86_400_000;
        assert.ok(daysUntilRenewal > 4.9 && daysUntilRenewal < 5.1, `renews in ${daysUntilRenewal} days`);

        await makeDue();
        await runJob((await claimJob())!, watchJobHandlers);
        const [first, second, stop] = calls;
        assert.deepEqual(calls.map((call) => call.path), ["watch", "watch", "stop"]);
        assert.notEqual(first!.body.id, second!.body.id);
        assert.deepEqual(stop!.body, { id: first!.body.id, resourceId: `resource-of-${first!.body.id}` });

        revoked = true;
        await makeDue();
        await runJob((await claimJob())!, watchJobHandlers);
        assert.match((await jobs())[0].last_error, /invalid_grant/);
        assert.ok((await jobs())[0].failed_at);
        assert.deepEqual(await status(), { gmail: false, googlecalendar: false, needsReconnect: ["googlecalendar"] });

        revoked = false;
        await enqueueWatch(calendarUser, "googlecalendar");
        assert.equal((await jobs())[0].failed_at, null, "reconnecting revives the job");
        assert.deepEqual(await status(), { gmail: false, googlecalendar: true, needsReconnect: [] });

        await new IntegrationService().disconnect(calendarUser, { plugin: "googlecalendar" });
        assert.equal((await jobs()).length, 0);
        assert.equal(calls.at(-1)!.body.id, second!.body.id, "disconnecting stops the live channel");
        assert.equal((await pool.query("select * from watch_subscriptions")).rowCount, 0);
    } finally {
        globalThis.fetch = realFetch;
    }
});

test("a missing permission gives up at once, but too many requests is retried", async () => {
    const calendarUser = await createCalendarUser();
    const realFetch = globalThis.fetch;
    let reason = "";
    globalThis.fetch = async (url) =>
        String(url).includes("oauth2")
            ? Response.json({ access_token: "fresh" })
            : Response.json({ error: { errors: [{ reason }] } }, { status: 403 });

    try {
        for (const [error, code] of [["rateLimitExceeded", null], ["insufficientPermissions", "access_lost"]] as const) {
            reason = error;
            await enqueueWatch(calendarUser, "googlecalendar");
            await runJob((await claimJob())!, watchJobHandlers);
            const [job] = await jobs();
            assert.equal(job.error_code, code);
            assert.equal(job.failed_at !== null, code !== null, error);
        }
    } finally {
        globalThis.fetch = realFetch;
    }
});
