-- Initial SRS schema, approved extensions, and operational tables.
BEGIN;

-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateTable
CREATE TABLE "users" (
    "user_id" SERIAL NOT NULL,
    "full_name" VARCHAR(100) GENERATED ALWAYS AS (
        btrim(btrim("first_name") || ' ' || btrim("last_name"))
    ) STORED NOT NULL,
    "first_name" TEXT NOT NULL,
    "last_name" TEXT NOT NULL,
    "email" VARCHAR(255) NOT NULL,
    "phone" VARCHAR(20),
    "password_hash" VARCHAR(255) NOT NULL,
    "role" VARCHAR(30) NOT NULL,
    "address" TEXT,
    "city" TEXT,
    "state" TEXT,
    "zip_code" TEXT,
    "account_status" VARCHAR(30) NOT NULL,

    CONSTRAINT "users_pkey" PRIMARY KEY ("user_id")
);

-- CreateTable
CREATE TABLE "staff" (
    "staff_id" SERIAL NOT NULL,
    "user_id" INTEGER NOT NULL,
    "position" VARCHAR(100) NOT NULL,
    "employment_status" VARCHAR(30) NOT NULL,
    "is_veterinarian" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "staff_pkey" PRIMARY KEY ("staff_id")
);

-- CreateTable
CREATE TABLE "animals" (
    "animal_id" SERIAL NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "species" VARCHAR(50) NOT NULL,
    "breed" VARCHAR(100),
    "age" INTEGER NOT NULL,
    "gender" VARCHAR(20) NOT NULL,
    "admission_date" DATE NOT NULL,
    "adoption_status" VARCHAR(30) NOT NULL,
    "photo_url" TEXT,
    "archived_at" TIMESTAMPTZ(3),
    "archive_reason" TEXT,

    CONSTRAINT "animals_pkey" PRIMARY KEY ("animal_id")
);

-- CreateTable
CREATE TABLE "adoption_applications" (
    "application_id" SERIAL NOT NULL,
    "user_id" INTEGER NOT NULL,
    "animal_id" INTEGER NOT NULL,
    "application_date" DATE NOT NULL,
    "application_status" VARCHAR(30) NOT NULL,
    "additional_information" TEXT,
    "applicant_first_name" TEXT NOT NULL,
    "applicant_last_name" TEXT NOT NULL,
    "applicant_email" VARCHAR(255) NOT NULL,
    "applicant_phone" VARCHAR(20) NOT NULL,
    "applicant_address" TEXT NOT NULL,
    "applicant_city" TEXT NOT NULL,
    "applicant_state" TEXT NOT NULL,
    "applicant_zip_code" TEXT NOT NULL,
    "housing_type" TEXT NOT NULL,
    "own_or_rent" TEXT NOT NULL,
    "has_pets" BOOLEAN NOT NULL,
    "pet_experience" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "consent_confirmed" BOOLEAN NOT NULL,
    "consent_confirmed_at" TIMESTAMPTZ(3),
    "rejection_reason" TEXT,
    "reviewed_at" TIMESTAMPTZ(3),
    "reviewed_by_staff_id" INTEGER,
    "approved_at" TIMESTAMPTZ(3),
    "adoption_completion_date" DATE,

    CONSTRAINT "adoption_applications_pkey" PRIMARY KEY ("application_id")
);

-- CreateTable
CREATE TABLE "medical_records" (
    "medical_record_id" SERIAL NOT NULL,
    "animal_id" INTEGER NOT NULL,
    "veterinarian_id" INTEGER NOT NULL,
    "examination_date" DATE NOT NULL,
    "diagnosis" TEXT,
    "vaccination_details" TEXT,
    "medication_details" TEXT,
    "record_type" VARCHAR(30) NOT NULL,
    "treatment_details" TEXT,
    "notes" TEXT,
    "next_due_date" DATE,

    CONSTRAINT "medical_records_pkey" PRIMARY KEY ("medical_record_id")
);

-- CreateTable
CREATE TABLE "medical_appointments" (
    "appointment_id" SERIAL NOT NULL,
    "animal_id" INTEGER NOT NULL,
    "veterinarian_id" INTEGER NOT NULL,
    "appointment_date" TIMESTAMPTZ(3) NOT NULL,
    "appointment_status" VARCHAR(30) NOT NULL,
    "appointment_reason" TEXT NOT NULL,
    "appointment_outcome" TEXT,

    CONSTRAINT "medical_appointments_pkey" PRIMARY KEY ("appointment_id")
);

-- CreateTable
CREATE TABLE "adoption_appointments" (
    "appointment_id" SERIAL NOT NULL,
    "application_id" INTEGER NOT NULL,
    "animal_id" INTEGER NOT NULL,
    "staff_id" INTEGER,
    "appointment_type" VARCHAR(30) NOT NULL,
    "appointment_date" TIMESTAMPTZ(3),
    "appointment_status" VARCHAR(30) NOT NULL,
    "notes" TEXT,
    "outcome" TEXT,

    CONSTRAINT "adoption_appointments_pkey" PRIMARY KEY ("appointment_id")
);

-- CreateTable
CREATE TABLE "animal_care_records" (
    "care_record_id" SERIAL NOT NULL,
    "animal_id" INTEGER NOT NULL,
    "staff_id" INTEGER NOT NULL,
    "record_date" DATE NOT NULL,
    "behavioral_assessment" TEXT,
    "feeding_information" TEXT,
    "dietary_restrictions" TEXT,
    "followup_care" TEXT,

    CONSTRAINT "animal_care_records_pkey" PRIMARY KEY ("care_record_id")
);

-- CreateTable
CREATE TABLE "animal_weight_records" (
    "weight_record_id" SERIAL NOT NULL,
    "animal_id" INTEGER NOT NULL,
    "staff_id" INTEGER NOT NULL,
    "measurement_date" DATE NOT NULL,
    "weight_value" DECIMAL(6,2) NOT NULL,

    CONSTRAINT "animal_weight_records_pkey" PRIMARY KEY ("weight_record_id")
);

-- CreateTable
CREATE TABLE "inventory" (
    "inventory_id" SERIAL NOT NULL,
    "item_name" VARCHAR(100) NOT NULL,
    "item_description" TEXT,
    "quantity" INTEGER NOT NULL,
    "last_updated" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "category" TEXT NOT NULL,
    "unit" TEXT NOT NULL,
    "minimum_stock" INTEGER NOT NULL,
    "supplier" TEXT,
    "expiration_date" DATE,

    CONSTRAINT "inventory_pkey" PRIMARY KEY ("inventory_id")
);

-- CreateTable
CREATE TABLE "staff_schedules" (
    "schedule_id" SERIAL NOT NULL,
    "staff_id" INTEGER NOT NULL,
    "shift_date" DATE NOT NULL,
    "start_time" TIME(0) NOT NULL,
    "end_time" TIME(0) NOT NULL,
    "assigned_responsibilities" TEXT,

    CONSTRAINT "staff_schedules_pkey" PRIMARY KEY ("schedule_id")
);

-- CreateTable
CREATE TABLE "audit_logs" (
    "audit_id" SERIAL NOT NULL,
    "user_id" INTEGER,
    "action" TEXT NOT NULL,
    "entity_type" TEXT NOT NULL,
    "entity_id" INTEGER NOT NULL,
    "change_details" JSONB NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "audit_logs_pkey" PRIMARY KEY ("audit_id")
);

-- CreateTable
CREATE TABLE "sessions" (
    "session_id_hash" VARCHAR(64) NOT NULL,
    "user_id" INTEGER,
    "data" JSONB NOT NULL,
    "last_activity_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "sessions_pkey" PRIMARY KEY ("session_id_hash")
);

-- CreateTable
CREATE TABLE "password_reset_tokens" (
    "token_hash" VARCHAR(64) NOT NULL,
    "user_id" INTEGER NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMPTZ(3) NOT NULL DEFAULT (CURRENT_TIMESTAMP + '00:30:00'::interval),
    "used_at" TIMESTAMPTZ(3),

    CONSTRAINT "password_reset_tokens_pkey" PRIMARY KEY ("token_hash")
);

-- CreateIndex
CREATE UNIQUE INDEX "users_email_key" ON "users"("email");

-- CreateIndex
CREATE UNIQUE INDEX "staff_user_id_key" ON "staff"("user_id");

-- CreateIndex
CREATE INDEX "adoption_applications_user_id_idx" ON "adoption_applications"("user_id");

-- CreateIndex
CREATE INDEX "adoption_applications_animal_id_idx" ON "adoption_applications"("animal_id");

-- CreateIndex
CREATE INDEX "adoption_applications_reviewed_by_staff_id_idx" ON "adoption_applications"("reviewed_by_staff_id");

-- CreateIndex
CREATE UNIQUE INDEX "adoption_applications_application_id_animal_id_key" ON "adoption_applications"("application_id", "animal_id");

-- CreateIndex
CREATE UNIQUE INDEX "adoption_applications_one_reserved_per_animal" ON "adoption_applications"("animal_id") WHERE ("application_status" = 'Reserved');

-- CreateIndex
CREATE INDEX "medical_records_animal_id_idx" ON "medical_records"("animal_id");

-- CreateIndex
CREATE INDEX "medical_records_veterinarian_id_idx" ON "medical_records"("veterinarian_id");

-- CreateIndex
CREATE INDEX "medical_appointments_animal_id_idx" ON "medical_appointments"("animal_id");

-- CreateIndex
CREATE INDEX "medical_appointments_veterinarian_id_idx" ON "medical_appointments"("veterinarian_id");

-- CreateIndex
CREATE INDEX "adoption_appointments_application_id_animal_id_idx" ON "adoption_appointments"("application_id", "animal_id");

-- CreateIndex
CREATE INDEX "adoption_appointments_animal_id_idx" ON "adoption_appointments"("animal_id");

-- CreateIndex
CREATE INDEX "adoption_appointments_staff_id_idx" ON "adoption_appointments"("staff_id");

-- CreateIndex
CREATE INDEX "animal_care_records_animal_id_record_date_idx" ON "animal_care_records"("animal_id", "record_date");

-- CreateIndex
CREATE INDEX "animal_care_records_staff_id_idx" ON "animal_care_records"("staff_id");

-- CreateIndex
CREATE INDEX "animal_weight_records_animal_id_measurement_date_idx" ON "animal_weight_records"("animal_id", "measurement_date");

-- CreateIndex
CREATE INDEX "animal_weight_records_staff_id_idx" ON "animal_weight_records"("staff_id");

-- CreateIndex
CREATE INDEX "staff_schedules_staff_id_shift_date_idx" ON "staff_schedules"("staff_id", "shift_date");

-- CreateIndex
CREATE INDEX "audit_logs_entity_type_entity_id_created_at_idx" ON "audit_logs"("entity_type", "entity_id", "created_at");

-- CreateIndex
CREATE INDEX "audit_logs_user_id_idx" ON "audit_logs"("user_id");

-- CreateIndex
CREATE INDEX "sessions_last_activity_at_idx" ON "sessions"("last_activity_at");

-- CreateIndex
CREATE INDEX "sessions_user_id_idx" ON "sessions"("user_id");

-- CreateIndex
CREATE INDEX "password_reset_tokens_user_id_idx" ON "password_reset_tokens"("user_id");

-- CreateIndex
CREATE INDEX "password_reset_tokens_expires_at_idx" ON "password_reset_tokens"("expires_at");

-- AddForeignKey
ALTER TABLE "staff" ADD CONSTRAINT "staff_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("user_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "adoption_applications" ADD CONSTRAINT "adoption_applications_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("user_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "adoption_applications" ADD CONSTRAINT "adoption_applications_animal_id_fkey" FOREIGN KEY ("animal_id") REFERENCES "animals"("animal_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "adoption_applications" ADD CONSTRAINT "adoption_applications_reviewed_by_staff_id_fkey" FOREIGN KEY ("reviewed_by_staff_id") REFERENCES "staff"("staff_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "medical_records" ADD CONSTRAINT "medical_records_animal_id_fkey" FOREIGN KEY ("animal_id") REFERENCES "animals"("animal_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "medical_records" ADD CONSTRAINT "medical_records_veterinarian_id_fkey" FOREIGN KEY ("veterinarian_id") REFERENCES "staff"("staff_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "medical_appointments" ADD CONSTRAINT "medical_appointments_animal_id_fkey" FOREIGN KEY ("animal_id") REFERENCES "animals"("animal_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "medical_appointments" ADD CONSTRAINT "medical_appointments_veterinarian_id_fkey" FOREIGN KEY ("veterinarian_id") REFERENCES "staff"("staff_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "adoption_appointments" ADD CONSTRAINT "adoption_appointments_animal_id_fkey" FOREIGN KEY ("animal_id") REFERENCES "animals"("animal_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "adoption_appointments" ADD CONSTRAINT "adoption_appointments_application_id_animal_id_fkey" FOREIGN KEY ("application_id", "animal_id") REFERENCES "adoption_applications"("application_id", "animal_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "adoption_appointments" ADD CONSTRAINT "adoption_appointments_staff_id_fkey" FOREIGN KEY ("staff_id") REFERENCES "staff"("staff_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "animal_care_records" ADD CONSTRAINT "animal_care_records_animal_id_fkey" FOREIGN KEY ("animal_id") REFERENCES "animals"("animal_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "animal_care_records" ADD CONSTRAINT "animal_care_records_staff_id_fkey" FOREIGN KEY ("staff_id") REFERENCES "staff"("staff_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "animal_weight_records" ADD CONSTRAINT "animal_weight_records_animal_id_fkey" FOREIGN KEY ("animal_id") REFERENCES "animals"("animal_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "animal_weight_records" ADD CONSTRAINT "animal_weight_records_staff_id_fkey" FOREIGN KEY ("staff_id") REFERENCES "staff"("staff_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "staff_schedules" ADD CONSTRAINT "staff_schedules_staff_id_fkey" FOREIGN KEY ("staff_id") REFERENCES "staff"("staff_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("user_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("user_id") ON DELETE CASCADE ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "password_reset_tokens" ADD CONSTRAINT "password_reset_tokens_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("user_id") ON DELETE CASCADE ON UPDATE RESTRICT;

-- Preserve the SRS role type while enforcing the four approved labels.
ALTER TABLE "users" ADD CONSTRAINT "users_role_check"
    CHECK ("role" IN ('Adopter', 'Staff', 'Manager', 'Administrator'));

ALTER TABLE "animals" ADD CONSTRAINT "animals_age_check"
    CHECK ("age" >= 0);

ALTER TABLE "adoption_applications"
    ADD CONSTRAINT "adoption_applications_status_check"
        CHECK ("application_status" IN ('Pending', 'Reserved', 'Completed', 'Cancelled', 'Rejected')),
    ADD CONSTRAINT "adoption_applications_consent_check"
        CHECK ("consent_confirmed" = ("consent_confirmed_at" IS NOT NULL)),
    ADD CONSTRAINT "adoption_applications_completion_check"
        CHECK ("adoption_completion_date" IS NULL OR "approved_at" IS NOT NULL);

ALTER TABLE "animal_weight_records" ADD CONSTRAINT "animal_weight_records_positive_weight"
    CHECK ("weight_value" > 0 AND "weight_value" <> 'NaN'::numeric);

ALTER TABLE "inventory" ADD CONSTRAINT "inventory_nonnegative_stock"
    CHECK ("quantity" >= 0 AND "minimum_stock" >= 0);

ALTER TABLE "password_reset_tokens" ADD CONSTRAINT "password_reset_tokens_validity_check"
    CHECK (
        "expires_at" = "created_at" + INTERVAL '30 minutes'
        AND ("used_at" IS NULL OR ("used_at" >= "created_at" AND "used_at" < "expires_at"))
    );

-- Staff eligibility is checked when assigned. Historical assignments remain valid.
CREATE FUNCTION "require_eligible_veterinarian"() RETURNS trigger
LANGUAGE plpgsql
SET search_path FROM CURRENT
AS $function$
BEGIN
    IF TG_OP = 'UPDATE' THEN
        IF NEW.veterinarian_id = OLD.veterinarian_id THEN
            RETURN NEW;
        END IF;
    END IF;

    PERFORM 1 FROM "staff"
        WHERE "staff_id" = NEW.veterinarian_id AND "is_veterinarian"
        FOR SHARE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Veterinarian assignment requires an eligible staff member'
            USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
END;
$function$;

CREATE TRIGGER "medical_records_eligible_veterinarian"
    BEFORE INSERT OR UPDATE OF "veterinarian_id" ON "medical_records"
    FOR EACH ROW EXECUTE FUNCTION "require_eligible_veterinarian"();

CREATE TRIGGER "medical_appointments_eligible_veterinarian"
    BEFORE INSERT OR UPDATE OF "veterinarian_id" ON "medical_appointments"
    FOR EACH ROW EXECUTE FUNCTION "require_eligible_veterinarian"();

-- Half-open ranges allow adjacent shifts. Earlier end times roll to the next day.
CREATE EXTENSION IF NOT EXISTS btree_gist;

ALTER TABLE "staff_schedules"
    ADD CONSTRAINT "staff_schedules_shift_times_check"
        CHECK (
            "start_time" <> "end_time"
            AND "start_time" < TIME '24:00:00'
            AND "end_time" < TIME '24:00:00'
        ),
    ADD CONSTRAINT "staff_schedules_no_overlap"
        EXCLUDE USING gist (
            "staff_id" WITH =,
            (tsrange(
                "shift_date" + "start_time",
                "shift_date" + "end_time"
                    + CASE WHEN "end_time" < "start_time" THEN INTERVAL '1 day' ELSE INTERVAL '0 days' END,
                '[)'
            )) WITH &&
        );

COMMIT;
