CREATE TABLE "pin_visits" (
	"id" text PRIMARY KEY NOT NULL,
	"pin_id" text NOT NULL,
	"trip_id" text NOT NULL,
	"start_date" date,
	"end_date" date,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "trips" ADD COLUMN "circle_id" text;
--> statement-breakpoint
UPDATE "trips" AS t
SET "circle_id" = p."circle_id"
FROM "pins" AS p
WHERE p."id" = t."pin_id";
--> statement-breakpoint
INSERT INTO "pin_visits" ("id", "pin_id", "trip_id", "start_date", "end_date", "sort_order", "created_at", "updated_at")
SELECT 'visit_' || t."id", t."pin_id", t."id", t."start_date", t."end_date", 0, t."created_at", t."updated_at"
FROM "trips" AS t
WHERE t."pin_id" IS NOT NULL AND t."circle_id" IS NOT NULL;
--> statement-breakpoint
DELETE FROM "trips" WHERE "circle_id" IS NULL;
--> statement-breakpoint
ALTER TABLE "trips" ALTER COLUMN "circle_id" SET NOT NULL;
--> statement-breakpoint
ALTER TABLE "trips" DROP CONSTRAINT "trips_pin_id_pins_id_fk";
--> statement-breakpoint
DROP INDEX "trips_pin_id_idx";
--> statement-breakpoint
ALTER TABLE "trips" DROP COLUMN "pin_id";
--> statement-breakpoint
ALTER TABLE "trips" DROP COLUMN "start_date";
--> statement-breakpoint
ALTER TABLE "trips" DROP COLUMN "end_date";
--> statement-breakpoint
ALTER TABLE "pin_visits" ADD CONSTRAINT "pin_visits_pin_id_pins_id_fk" FOREIGN KEY ("pin_id") REFERENCES "public"."pins"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "pin_visits" ADD CONSTRAINT "pin_visits_trip_id_trips_id_fk" FOREIGN KEY ("trip_id") REFERENCES "public"."trips"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
CREATE UNIQUE INDEX "pin_visits_trip_pin_idx" ON "pin_visits" USING btree ("trip_id","pin_id");
--> statement-breakpoint
CREATE INDEX "pin_visits_pin_id_idx" ON "pin_visits" USING btree ("pin_id");
--> statement-breakpoint
CREATE INDEX "pin_visits_trip_id_idx" ON "pin_visits" USING btree ("trip_id");
--> statement-breakpoint
ALTER TABLE "trips" ADD CONSTRAINT "trips_circle_id_circles_id_fk" FOREIGN KEY ("circle_id") REFERENCES "public"."circles"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
CREATE INDEX "trips_circle_id_idx" ON "trips" USING btree ("circle_id");
