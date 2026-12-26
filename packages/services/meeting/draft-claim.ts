import { and, eq, isNotNull, isNull, lt, or } from "@repo/database";
import { db } from "@repo/database";
import { chatSessionsTable } from "@repo/database/models/chat-session";

/** A claim older than this was left by a crashed request, so the draft can be claimed again. */
const CLAIM_TIMEOUT_MS = 10 * 60 * 1000;

const DRAFT_COLUMNS = {
    email: chatSessionsTable.pendingEmail,
    calendar: chatSessionsTable.pendingCalendar,
};

export type DraftKind = keyof typeof DRAFT_COLUMNS;

export class DraftInProgressError extends Error {
    constructor() {
        super("This draft is already being sent. Refresh in a moment to see the result.");
        this.name = "DraftInProgressError";
    }
}

export class DraftOutcomeUnknownError extends Error {
    constructor(kind: DraftKind) {
        super(
            kind === "email"
                ? "Google didn't confirm whether this email was sent. Check your Sent folder before trying again."
                : "Google didn't confirm whether this event was created. Check your calendar before trying again.",
        );
        this.name = "DraftOutcomeUnknownError";
    }
}

/** True when Google refused the request, or it failed before reaching Google. */
function definitelyNotSent(err: unknown): boolean {
    if (!(err instanceof Error)) return false;
    const { status, request } = err as { status?: unknown; request?: { method?: string } };
    // Corsair reads an email back after sending it, so a failed read means it was already sent.
    if (request?.method === "GET") return false;
    if (typeof status === "number") return status >= 400 && status < 500 && status !== 408;
    // Corsair uses these for sign-in problems, which happen before the request is made.
    return err.message.startsWith("[corsair:") || /access token/i.test(err.message);
}

function unclaimed() {
    return or(
        isNull(chatSessionsTable.draftClaimedAt),
        lt(chatSessionsTable.draftClaimedAt, new Date(Date.now() - CLAIM_TIMEOUT_MS)),
    );
}

/**
 * Runs `send` for a session's draft, at most once however many requests arrive together.
 * The conditional UPDATE is atomic, so Postgres picks one winner. No lock is held during the Google call.
 */
export async function sendDraftOnce<T>(
    sessionId: string,
    kind: DraftKind,
    send: () => Promise<T>,
): Promise<T> {
    const claimedAt = new Date();
    const claimed = await db
        .update(chatSessionsTable)
        .set({ draftClaimedAt: claimedAt })
        .where(and(eq(chatSessionsTable.id, sessionId), isNotNull(DRAFT_COLUMNS[kind]), unclaimed()))
        .returning({ id: chatSessionsTable.id });
    if (claimed.length === 0) throw new DraftInProgressError();

    // Matching on our own claim leaves alone any newer draft written while Google was responding.
    const ownClaim = and(
        eq(chatSessionsTable.id, sessionId),
        eq(chatSessionsTable.draftClaimedAt, claimedAt),
    );

    let result: T;
    try {
        result = await send();
    } catch (err) {
        await db.update(chatSessionsTable).set({ draftClaimedAt: null }).where(ownClaim);
        throw definitelyNotSent(err) ? err : new DraftOutcomeUnknownError(kind);
    }

    await db
        .update(chatSessionsTable)
        .set({ pendingEmail: null, pendingCalendar: null, draftClaimedAt: null })
        .where(ownClaim);
    return result;
}

/** Discards a session's draft, unless it is already being sent. */
export async function discardDraft(sessionId: string): Promise<void> {
    const discarded = await db
        .update(chatSessionsTable)
        .set({
            pendingEmail: null,
            pendingCalendar: null,
            draftClaimedAt: null,
            updatedAt: new Date(),
        })
        .where(and(eq(chatSessionsTable.id, sessionId), unclaimed()))
        .returning({ id: chatSessionsTable.id });
    if (discarded.length === 0) throw new DraftInProgressError();
}
