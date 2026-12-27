ALTER TABLE "jobs" ADD COLUMN "error_code" text;
--> statement-breakpoint
-- Label jobs that already gave up for this reason, so those users are asked to reconnect too.
UPDATE "jobs" SET "error_code" = 'access_lost'
WHERE "failed_at" IS NOT NULL AND "last_error" ~ 'invalid_grant|insufficientPermissions';
