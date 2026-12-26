const EMAIL_INTENT_RE =
    /\b(send|email|e-mail|write to|mail to|compose|draft an? email|notify|invite|remind)\b/i;

const CALENDAR_INTENT_RE =
    /\b(calendar|google calendar|schedule|reschedule|book|appointment|meeting|call|sync|fix the time|set the time|move the meeting|update the meeting|change the time|event)\b/i;

const CALENDAR_CREATE_RE =
    /\b(schedule|book|create|add|set\s*up|arrange|plan|organi[sz]e|put|block)\b/i;

/** "my schedule" is a noun, not a request to schedule something. */
const SCHEDULE_NOUN_RE = /\b(my|our|the|your|\w+['’]s)\s+schedule\b/gi;

/** Questions and changes to existing events belong to the chat agent, not a new-event draft. */
const CALENDAR_NOT_CREATE_RE =
    /^\s*((?:what|when|where|which|who|how)s?|why|do i|did i|am i|is|are|show|list|check|find|tell|any)\b|\b(cancel|delete|remove|reschedule|postpone|move|update|change)\b/i;

/** Route to prepareCalendarDraft instead of the general chat agent. */
export function shouldPrepareCalendarDraft(message: string): boolean {
    const trimmed = message.trim();
    if (!trimmed) return false;
    if (EMAIL_INTENT_RE.test(trimmed)) return false;
    if (CALENDAR_NOT_CREATE_RE.test(trimmed)) return false;
    return CALENDAR_CREATE_RE.test(trimmed.replace(SCHEDULE_NOUN_RE, "")) && CALENDAR_INTENT_RE.test(trimmed);
}
