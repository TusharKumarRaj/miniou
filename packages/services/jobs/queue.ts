import { randomUUID } from "node:crypto";

import { and, eq, sql } from "@repo/database";
import { db } from "@repo/database";
import { jobsTable } from "@repo/database/models/job";
import { logger } from "@repo/logger";

/** If a worker dies, its job becomes available again after this long. */
const LEASE_MS = 5 * 60 * 1000;
const MAX_ATTEMPTS = 8;
const FIRST_RETRY_MS = 30 * 1000;
const MAX_RETRY_MS = 60 * 60 * 1000;

export type Job = typeof jobsTable.$inferSelect;

/** Returns when to run again, or nothing if the job is finished. */
export type JobHandler = (job: Job) => Promise<Date | void>;

/** Thrown by a handler when retrying can't help. */
export class PermanentJobError extends Error {
    constructor(
        message: string,
        readonly code: Job["errorCode"] = null,
    ) {
        super(message);
    }
}

const inMs = (ms: number) => sql`now() + ${ms} * interval '1 millisecond'`;

/** Doubles each time, with jitter so jobs that failed together don't all retry together. */
export function retryDelayMs(attempts: number): number {
    const delay = Math.min(FIRST_RETRY_MS * 2 ** (attempts - 1), MAX_RETRY_MS);
    return Math.round(delay * (0.5 + Math.random() / 2));
}

/** Runs the job as soon as possible, replacing any existing job with the same key. */
export async function enqueueJob(job: { type: string; userId: string; dedupeKey: string }) {
    await db
        .insert(jobsTable)
        .values(job)
        .onConflictDoUpdate({
            target: jobsTable.dedupeKey,
            // Clearing the token means a run already in progress can't overwrite this request.
            set: {
                runAt: sql`now()`,
                attempts: 0,
                lockToken: null,
                lockedUntil: null,
                lastError: null,
                errorCode: null,
                failedAt: null,
            },
        });
}

/**
 * Takes the next due job, or returns undefined.
 * FOR UPDATE SKIP LOCKED makes workers pass over a row another worker is claiming instead of waiting.
 */
export async function claimJob(): Promise<Job | undefined> {
    const next = sql`(
        select id from jobs
        where failed_at is null and run_at <= now() and (locked_until is null or locked_until <= now())
        order by run_at
        limit 1
        for update skip locked
    )`;
    const [job] = await db
        .update(jobsTable)
        .set({
            lockToken: randomUUID(),
            lockedUntil: inMs(LEASE_MS),
            attempts: sql`${jobsTable.attempts} + 1`,
        })
        .where(eq(jobsTable.id, next))
        .returning();
    return job;
}

export async function runJob(job: Job, handlers: Record<string, JobHandler>): Promise<void> {
    // Only the current holder may record a result; a run that outlived its lease changes nothing.
    const stillOurs = and(eq(jobsTable.id, job.id), eq(jobsTable.lockToken, job.lockToken!));
    const release = { lockToken: null, lockedUntil: null };

    try {
        // Attempts are counted when claiming, so a job that keeps crashing its worker also runs out.
        if (job.attempts > MAX_ATTEMPTS) throw new PermanentJobError("Worker died on every attempt");
        const handler = handlers[job.type];
        if (!handler) throw new PermanentJobError(`No handler for job type ${job.type}`);

        const runAgainAt = await handler(job);
        if (runAgainAt) {
            await db
                .update(jobsTable)
                .set({ ...release, runAt: runAgainAt, attempts: 0, lastError: null })
                .where(stillOurs);
        } else {
            await db.delete(jobsTable).where(stillOurs);
        }
    } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        const giveUp = err instanceof PermanentJobError || job.attempts >= MAX_ATTEMPTS;
        logger.warn(`Job ${job.dedupeKey} failed (attempt ${job.attempts}${giveUp ? ", giving up" : ""}): ${message}`);
        await db
            .update(jobsTable)
            .set({
                ...release,
                lastError: message.slice(0, 1000),
                errorCode: err instanceof PermanentJobError ? err.code : null,
                ...(giveUp ? { failedAt: sql`now()` } : { runAt: inMs(retryDelayMs(job.attempts)) }),
            })
            .where(stillOurs);
    }
}

/** Starts polling for jobs. Returns a function that stops after the current job finishes. */
export function startWorker(handlers: Record<string, JobHandler>, pollMs = 5000): () => Promise<void> {
    const stopping = new AbortController();

    async function loop() {
        while (!stopping.signal.aborted) {
            try {
                const job = await claimJob();
                if (job) {
                    await runJob(job, handlers);
                    continue;
                }
            } catch (err) {
                logger.error(`Job worker error: ${err instanceof Error ? err.message : String(err)}`);
            }
            await new Promise<void>((resolve) => {
                const timer = setTimeout(done, pollMs);
                function done() {
                    clearTimeout(timer);
                    stopping.signal.removeEventListener("abort", done);
                    resolve();
                }
                stopping.signal.addEventListener("abort", done);
            });
        }
    }

    const finished = loop();
    return () => {
        stopping.abort();
        return finished;
    };
}
