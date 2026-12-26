export const APP_TIME_ZONE = "Asia/Kolkata";
export const APP_UTC_OFFSET = "+05:30";

/** Current date and time for AI prompts, e.g. "Monday, 28 December 2026 at 14:05 IST (UTC+05:30)". */
export function currentTimeForPrompt(now = new Date()): string {
    const date = now.toLocaleDateString("en-GB", {
        weekday: "long",
        day: "numeric",
        month: "long",
        year: "numeric",
        timeZone: APP_TIME_ZONE,
    });
    const time = now.toLocaleTimeString("en-GB", {
        hour: "2-digit",
        minute: "2-digit",
        timeZone: APP_TIME_ZONE,
    });
    return `${date} at ${time} IST (UTC${APP_UTC_OFFSET})`;
}
