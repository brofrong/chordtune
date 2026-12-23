CREATE TABLE "rig" (
	"id" text PRIMARY KEY,
	"user_id" text NOT NULL,
	"name" text NOT NULL,
	"rig" jsonb NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "rig_user_idx" ON "rig" ("user_id","updated_at");--> statement-breakpoint
ALTER TABLE "rig" ADD CONSTRAINT "rig_user_id_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE CASCADE;