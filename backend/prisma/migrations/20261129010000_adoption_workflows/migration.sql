BEGIN;

ALTER TABLE "adoption_applications"
    DROP CONSTRAINT "adoption_applications_status_check",
    ADD COLUMN "cancellation_reason" TEXT;

UPDATE "adoption_applications"
SET "application_status" = 'Approved'
WHERE "application_status" = 'Reserved';

DROP INDEX "adoption_applications_one_reserved_per_animal";

ALTER TABLE "adoption_applications"
    ADD CONSTRAINT "adoption_applications_status_check"
        CHECK ("application_status" IN ('Pending', 'Approved', 'Completed', 'Cancelled', 'Rejected'));

CREATE UNIQUE INDEX "adoption_applications_one_reserved_per_animal"
    ON "adoption_applications" ("animal_id") WHERE ("application_status" = 'Approved');

COMMIT;
