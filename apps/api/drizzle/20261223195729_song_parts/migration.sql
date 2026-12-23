CREATE TABLE "transcription" (
	"id" text PRIMARY KEY,
	"user_id" text NOT NULL,
	"job_id" text,
	"title" text NOT NULL,
	"youtube_id" text,
	"status" text DEFAULT 'queued' NOT NULL,
	"stage" text,
	"progress" real DEFAULT 0 NOT NULL,
	"error" text,
	"draft" jsonb,
	"arrangement_id" text,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "arrangement" ADD COLUMN "parts" jsonb DEFAULT '[]' NOT NULL;--> statement-breakpoint
ALTER TABLE "arrangement" ADD COLUMN "recording" jsonb;--> statement-breakpoint
CREATE INDEX "transcription_user_idx" ON "transcription" ("user_id");--> statement-breakpoint
ALTER TABLE "transcription" ADD CONSTRAINT "transcription_user_id_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "transcription" ADD CONSTRAINT "transcription_arrangement_id_arrangement_id_fkey" FOREIGN KEY ("arrangement_id") REFERENCES "arrangement"("id") ON DELETE SET NULL;