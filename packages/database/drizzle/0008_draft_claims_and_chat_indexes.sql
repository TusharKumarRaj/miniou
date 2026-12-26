ALTER TABLE "chat_sessions" ADD COLUMN "draft_claimed_at" timestamp with time zone;
--> statement-breakpoint
CREATE INDEX "chat_sessions_user_id_updated_at_idx" ON "chat_sessions" ("user_id", "updated_at" DESC);
--> statement-breakpoint
CREATE INDEX "chat_messages_session_id_created_at_idx" ON "chat_messages" ("session_id", "created_at" DESC);
