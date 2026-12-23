ALTER TABLE "arrangement" ADD COLUMN "level" smallint;--> statement-breakpoint
ALTER TABLE "arrangement" ADD COLUMN "easy" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "arrangement" ADD COLUMN "barre" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "arrangement" ADD COLUMN "tabs" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "arrangement" ADD COLUMN "instruments" text[] DEFAULT '{}'::text[] NOT NULL;--> statement-breakpoint
ALTER TABLE "arrangement" ADD COLUMN "summary_version" smallint DEFAULT 0 NOT NULL;--> statement-breakpoint
CREATE INDEX "arrangement_popular_idx" ON "arrangement" ("view_count" DESC,"created_at" DESC,"id") WHERE "status" = 'published';--> statement-breakpoint
CREATE INDEX "arrangement_new_idx" ON "arrangement" ("created_at" DESC,"id") WHERE "status" = 'published';--> statement-breakpoint
CREATE INDEX "arrangement_play_recent_idx" ON "arrangement_play" ("last_played_at");--> statement-breakpoint
CREATE INDEX "arrangement_view_day_idx" ON "arrangement_view" ("day","arrangement_id");