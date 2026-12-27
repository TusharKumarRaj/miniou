/** The Google response cache. Needs TEST_REDIS_URL as well. */
import "./setup";

import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";

import { Redis } from "ioredis";

import { cached, closeCache, invalidateCache } from "../cache";
import CalendarService from "../calendar";

import { cleanUp, createCalendarUser, sleep } from "./helpers";

if (!process.env.TEST_REDIS_URL) throw new Error("Set TEST_REDIS_URL to a test Redis");
const redis = new Redis(process.env.TEST_REDIS_URL);

let loads = 0;
const load = async () => {
    const value = ++loads;
    await sleep(50);
    return value;
};

before(() => sleep(300)); // let the cache's own connection open
beforeEach(async () => {
    loads = 0;
    await redis.flushdb();
});
after(async () => {
    redis.disconnect();
    await closeCache();
    await cleanUp();
});

test("100 simultaneous reads cause one load, and later reads none", async () => {
    const results = await Promise.all(Array.from({ length: 100 }, () => cached("a", "gmail", {}, load)));
    assert.ok(results.every((value) => value === 1));
    assert.equal(await cached("a", "gmail", {}, load), 1);
    assert.equal(loads, 1);
});

test("users, services and queries don't share entries", async () => {
    await cached("a", "gmail", { page: 1 }, load);
    await cached("b", "gmail", { page: 1 }, load);
    await cached("a", "googlecalendar", { page: 1 }, load);
    await cached("a", "gmail", { page: 2 }, load);
    assert.equal(loads, 4);
});

test("invalidating affects only that user and service", async () => {
    await cached("a", "gmail", {}, load);
    await cached("b", "gmail", {}, load);
    await invalidateCache("a", "gmail");
    assert.equal(await cached("a", "gmail", {}, load), 3);
    assert.equal(await cached("b", "gmail", {}, load), 2);
});

test("a load that started before a change is never served after it", async () => {
    const slow = cached("a", "gmail", {}, load);
    await sleep(20);
    await invalidateCache("a", "gmail");
    assert.equal(await slow, 1);
    assert.equal(await cached("a", "gmail", {}, load), 2);
});

test("failed loads aren't cached, and data expires within a minute", async () => {
    await assert.rejects(cached("a", "gmail", {}, () => Promise.reject(new Error("no"))));
    await cached("a", "gmail", {}, load);
    const [key] = await redis.keys("data:*");
    const ttl = await redis.pttl(key!);
    assert.ok(ttl > 0 && ttl <= 60_000);
});

test("the calendar is read from cache until the user adds an event", async () => {
    const userId = await createCalendarUser();
    const calendar = new CalendarService();
    const realFetch = globalThis.fetch;
    let reads = 0;
    globalThis.fetch = async (_url, init) => {
        if (init?.method !== "POST") reads++;
        return Response.json({ id: "1", items: [] });
    };
    const list = () => calendar.listEvents(userId, { maxResults: 50 });
    try {
        await list();
        await list();
        assert.equal(reads, 1);
        await calendar.createEvent(userId, { title: "x", start: "2027-01-01T10:00:00Z", end: "2027-01-01T11:00:00Z" });
        await list();
        assert.equal(reads, 2);
    } finally {
        globalThis.fetch = realFetch;
    }
});

test("everything still works when Redis is down", async () => {
    await closeCache();
    assert.equal(await cached("a", "gmail", {}, load), 1);
    assert.equal(await cached("a", "gmail", {}, load), 2);
    await invalidateCache("a", "gmail");
});
