ALTER TABLE "transcription" ADD COLUMN "updated_at" timestamp DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "transcription" ADD COLUMN "removed_at" timestamp;