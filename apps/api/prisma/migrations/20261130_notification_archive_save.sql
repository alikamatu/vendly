ALTER TABLE "notifications" ADD COLUMN IF NOT EXISTS "archived_at" TIMESTAMPTZ;
ALTER TABLE "notifications" ADD COLUMN IF NOT EXISTS "saved_at" TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS "notifications_archived_at_idx" ON "notifications" ("archived_at");
CREATE INDEX IF NOT EXISTS "notifications_saved_at_idx" ON "notifications" ("saved_at");
