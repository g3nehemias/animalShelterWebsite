ALTER TABLE "animals"
    ADD COLUMN "size" VARCHAR(10),
    ADD COLUMN "description" TEXT,
    ADD COLUMN "color" VARCHAR(80),
    ADD COLUMN "location" VARCHAR(100),
    ADD COLUMN "intake_weight_lb" DECIMAL(6,2),
    ADD CONSTRAINT "animals_size_check" CHECK ("size" IN ('Small', 'Medium', 'Large')),
    ADD CONSTRAINT "animals_intake_weight_check" CHECK ("intake_weight_lb" > 0);

CREATE INDEX "animals_catalog_status_idx" ON "animals" ("archived_at", "adoption_status", "animal_id");

CREATE TABLE "favorite_animals" (
    "user_id" INTEGER NOT NULL,
    "animal_id" INTEGER NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "favorite_animals_pkey" PRIMARY KEY ("user_id", "animal_id"),
    CONSTRAINT "favorite_animals_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("user_id") ON DELETE CASCADE ON UPDATE RESTRICT,
    CONSTRAINT "favorite_animals_animal_id_fkey" FOREIGN KEY ("animal_id") REFERENCES "animals"("animal_id") ON DELETE RESTRICT ON UPDATE RESTRICT
);

CREATE INDEX "favorite_animals_animal_id_idx" ON "favorite_animals" ("animal_id");
