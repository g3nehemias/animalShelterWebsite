BEGIN;

-- CreateTable
CREATE TABLE "volunteer_applications" (
    "application_id" SERIAL NOT NULL,
    "user_id" INTEGER NOT NULL,
    "applicant_name" VARCHAR(100) NOT NULL,
    "applicant_email" VARCHAR(255) NOT NULL,
    "phone" VARCHAR(20) NOT NULL,
    "availability" TEXT NOT NULL,
    "interests" TEXT NOT NULL,
    "experience" TEXT,
    "reason" TEXT NOT NULL,
    "additional_information" TEXT,
    "policy_agreed_at" TIMESTAMPTZ(3) NOT NULL,
    "status" VARCHAR(30) NOT NULL DEFAULT 'Pending',
    "submitted_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reviewed_at" TIMESTAMPTZ(3),
    "reviewed_by_staff_id" INTEGER,
    "rejection_reason" TEXT,
    "withdrawn_at" TIMESTAMPTZ(3),
    "revoked_at" TIMESTAMPTZ(3),
    "revoked_by_staff_id" INTEGER,
    "revocation_reason" TEXT,

    CONSTRAINT "volunteer_applications_pkey" PRIMARY KEY ("application_id")
);

-- CreateTable
CREATE TABLE "volunteer_opportunities" (
    "opportunity_id" SERIAL NOT NULL,
    "title" VARCHAR(120) NOT NULL,
    "description" TEXT NOT NULL,
    "duties" TEXT NOT NULL,
    "location" VARCHAR(200) NOT NULL,
    "starts_at" TIMESTAMPTZ(3) NOT NULL,
    "ends_at" TIMESTAMPTZ(3) NOT NULL,
    "capacity" INTEGER NOT NULL,
    "special_instructions" TEXT,
    "status" VARCHAR(30) NOT NULL DEFAULT 'Draft',
    "created_by_staff_id" INTEGER NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "published_at" TIMESTAMPTZ(3),
    "closed_at" TIMESTAMPTZ(3),
    "cancelled_at" TIMESTAMPTZ(3),
    "cancellation_reason" TEXT,

    CONSTRAINT "volunteer_opportunities_pkey" PRIMARY KEY ("opportunity_id")
);

-- CreateTable
CREATE TABLE "volunteer_assignments" (
    "assignment_id" SERIAL NOT NULL,
    "application_id" INTEGER NOT NULL,
    "user_id" INTEGER NOT NULL,
    "opportunity_id" INTEGER NOT NULL,
    "assigned_by_staff_id" INTEGER NOT NULL,
    "status" VARCHAR(30) NOT NULL DEFAULT 'Scheduled',
    "assigned_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completed_at" TIMESTAMPTZ(3),
    "cancelled_at" TIMESTAMPTZ(3),
    "cancellation_reason" TEXT,

    CONSTRAINT "volunteer_assignments_pkey" PRIMARY KEY ("assignment_id")
);

-- CreateIndex
CREATE INDEX "volunteer_applications_user_id_application_id_idx" ON "volunteer_applications"("user_id", "application_id");

-- CreateIndex
CREATE INDEX "volunteer_applications_status_application_id_idx" ON "volunteer_applications"("status", "application_id");

-- CreateIndex
CREATE INDEX "volunteer_applications_reviewed_by_staff_id_idx" ON "volunteer_applications"("reviewed_by_staff_id");

-- CreateIndex
CREATE INDEX "volunteer_applications_revoked_by_staff_id_idx" ON "volunteer_applications"("revoked_by_staff_id");

-- CreateIndex
CREATE UNIQUE INDEX "volunteer_applications_application_id_user_id_key" ON "volunteer_applications"("application_id", "user_id");

-- CreateIndex
CREATE UNIQUE INDEX "volunteer_applications_one_open_per_user" ON "volunteer_applications"("user_id") WHERE (status IN ('Pending', 'Approved'));

-- CreateIndex
CREATE INDEX "volunteer_opportunities_status_starts_at_opportunity_id_idx" ON "volunteer_opportunities"("status", "starts_at", "opportunity_id");

-- CreateIndex
CREATE INDEX "volunteer_opportunities_created_by_staff_id_idx" ON "volunteer_opportunities"("created_by_staff_id");

-- CreateIndex
CREATE INDEX "volunteer_assignments_application_id_user_id_idx" ON "volunteer_assignments"("application_id", "user_id");

-- CreateIndex
CREATE INDEX "volunteer_assignments_user_id_status_assignment_id_idx" ON "volunteer_assignments"("user_id", "status", "assignment_id");

-- CreateIndex
CREATE INDEX "volunteer_assignments_opportunity_id_status_assignment_id_idx" ON "volunteer_assignments"("opportunity_id", "status", "assignment_id");

-- CreateIndex
CREATE INDEX "volunteer_assignments_assigned_by_staff_id_idx" ON "volunteer_assignments"("assigned_by_staff_id");

-- CreateIndex
CREATE UNIQUE INDEX "volunteer_assignments_one_active_per_shift" ON "volunteer_assignments"("user_id", "opportunity_id") WHERE (status <> 'Cancelled');

-- AddForeignKey
ALTER TABLE "volunteer_applications" ADD CONSTRAINT "volunteer_applications_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("user_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "volunteer_applications" ADD CONSTRAINT "volunteer_applications_reviewed_by_staff_id_fkey" FOREIGN KEY ("reviewed_by_staff_id") REFERENCES "staff"("staff_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "volunteer_applications" ADD CONSTRAINT "volunteer_applications_revoked_by_staff_id_fkey" FOREIGN KEY ("revoked_by_staff_id") REFERENCES "staff"("staff_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "volunteer_opportunities" ADD CONSTRAINT "volunteer_opportunities_created_by_staff_id_fkey" FOREIGN KEY ("created_by_staff_id") REFERENCES "staff"("staff_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "volunteer_assignments" ADD CONSTRAINT "volunteer_assignments_application_id_user_id_fkey" FOREIGN KEY ("application_id", "user_id") REFERENCES "volunteer_applications"("application_id", "user_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "volunteer_assignments" ADD CONSTRAINT "volunteer_assignments_opportunity_id_fkey" FOREIGN KEY ("opportunity_id") REFERENCES "volunteer_opportunities"("opportunity_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "volunteer_assignments" ADD CONSTRAINT "volunteer_assignments_assigned_by_staff_id_fkey" FOREIGN KEY ("assigned_by_staff_id") REFERENCES "staff"("staff_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE volunteer_applications
  ADD CONSTRAINT volunteer_applications_status_check CHECK (
    status IN ('Pending', 'Approved', 'Rejected', 'Withdrawn', 'Revoked')
    AND (reviewed_at IS NOT NULL) = (status IN ('Approved', 'Rejected', 'Revoked'))
    AND (reviewed_by_staff_id IS NOT NULL) = (reviewed_at IS NOT NULL)
    AND (rejection_reason IS NOT NULL) = (status = 'Rejected')
    AND (withdrawn_at IS NOT NULL) = (status = 'Withdrawn')
    AND (revoked_at IS NOT NULL) = (status = 'Revoked')
    AND (revoked_by_staff_id IS NOT NULL) = (revoked_at IS NOT NULL)
    AND (revocation_reason IS NOT NULL) = (revoked_at IS NOT NULL)
    AND length(btrim(rejection_reason)) > 0 IS NOT FALSE
    AND length(btrim(revocation_reason)) > 0 IS NOT FALSE
  );

ALTER TABLE volunteer_opportunities
  ADD CONSTRAINT volunteer_opportunities_shift_check CHECK (ends_at > starts_at AND capacity > 0),
  ADD CONSTRAINT volunteer_opportunities_status_check CHECK (
    status IN ('Draft', 'Published', 'Closed', 'Cancelled')
    AND (status <> 'Draft' OR published_at IS NULL)
    AND (status NOT IN ('Published', 'Closed') OR published_at IS NOT NULL)
    AND (closed_at IS NULL OR (published_at IS NOT NULL AND status IN ('Closed', 'Cancelled')))
    AND (status <> 'Closed' OR closed_at IS NOT NULL)
    AND (cancelled_at IS NOT NULL) = (status = 'Cancelled')
    AND (cancellation_reason IS NOT NULL) = (status = 'Cancelled')
    AND length(btrim(cancellation_reason)) > 0 IS NOT FALSE
  );

ALTER TABLE volunteer_assignments
  ADD CONSTRAINT volunteer_assignments_status_check CHECK (
    status IN ('Scheduled', 'Completed', 'Cancelled')
    AND (completed_at IS NOT NULL) = (status = 'Completed')
    AND (cancelled_at IS NOT NULL) = (status = 'Cancelled')
    AND (cancellation_reason IS NOT NULL) = (status = 'Cancelled')
    AND length(btrim(cancellation_reason)) > 0 IS NOT FALSE
  );

-- Eligibility writers hold the user row. Opportunity cancellation holds the opportunity row.
-- Neither cascade takes the other parent lock. Both visit assignment rows in ID order.
-- Resolve shelter tables before temporary relations, independent of the caller's search path.
CREATE FUNCTION cancel_future_volunteer_assignments(
  target_user integer, target_opportunity integer, cutoff timestamptz, cause text, actor integer
) RETURNS void LANGUAGE sql
SET search_path = pg_catalog, public, pg_temp
AS $$
  WITH affected AS MATERIALIZED (
    SELECT a.assignment_id
    FROM volunteer_assignments a
    JOIN volunteer_opportunities o USING (opportunity_id)
    WHERE a.status = 'Scheduled' AND o.starts_at > cutoff
      AND (target_user IS NULL OR a.user_id = target_user)
      AND (target_opportunity IS NULL OR a.opportunity_id = target_opportunity)
    ORDER BY a.assignment_id
    FOR UPDATE OF a
  ), cancelled AS (
    UPDATE volunteer_assignments a
    SET status = 'Cancelled', cancelled_at = cutoff, cancellation_reason = cause
    FROM affected
    WHERE a.assignment_id = affected.assignment_id
    RETURNING a.assignment_id
  )
  INSERT INTO audit_logs (user_id, action, entity_type, entity_id, change_details, created_at)
  SELECT actor, 'VOLUNTEER_ASSIGNMENT_CANCELLED', 'VolunteerAssignment', assignment_id, '{}'::jsonb, cutoff
  FROM cancelled;
$$;

-- The internal accounts API remains scoped to employees. A database hook also covers
-- Adopter status or role changes made through controlled account maintenance.
CREATE FUNCTION cancel_volunteer_assignments_on_account_change()
RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  cutoff timestamptz := clock_timestamp();
  cancellation_reason text;
BEGIN
  IF OLD.role = 'Adopter' AND NEW.role <> 'Adopter' THEN
    cancellation_reason := 'Account moved to an internal role.';
    INSERT INTO audit_logs (action, entity_type, entity_id, change_details, created_at)
    VALUES ('ROLE_CHANGED', 'User', NEW.user_id, jsonb_build_object('previousRole', OLD.role, 'role', NEW.role), cutoff);
  ELSIF OLD.role = 'Adopter' AND OLD.account_status = 'Active' AND NEW.account_status <> 'Active' THEN
    cancellation_reason := 'Volunteer account deactivated.';
  END IF;
  IF cancellation_reason IS NOT NULL THEN
    PERFORM cancel_future_volunteer_assignments(NEW.user_id, NULL, cutoff, cancellation_reason, NULL);
    -- An existing Adopter session or reset link must not carry into a different role.
    DELETE FROM sessions WHERE user_id = NEW.user_id;
    DELETE FROM password_reset_tokens WHERE user_id = NEW.user_id AND used_at IS NULL;
  END IF;
  IF OLD.role = 'Adopter' AND OLD.account_status IS DISTINCT FROM NEW.account_status THEN
    INSERT INTO audit_logs (action, entity_type, entity_id, change_details, created_at)
    VALUES ('ACCOUNT_STATUS_CHANGED', 'User', NEW.user_id,
      jsonb_build_object('previousStatus', OLD.account_status, 'status', NEW.account_status), cutoff);
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER users_cancel_future_volunteer_assignments
AFTER UPDATE OF role, account_status ON users
FOR EACH ROW WHEN (OLD.role = 'Adopter'
  AND (OLD.role IS DISTINCT FROM NEW.role OR OLD.account_status IS DISTINCT FROM NEW.account_status))
EXECUTE FUNCTION cancel_volunteer_assignments_on_account_change();

CREATE FUNCTION protect_volunteer_history()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Volunteer records are retained for history.' USING ERRCODE = 'check_violation';
END;
$$;

CREATE TRIGGER volunteer_applications_retain_history
BEFORE DELETE OR TRUNCATE ON volunteer_applications FOR EACH STATEMENT EXECUTE FUNCTION protect_volunteer_history();
CREATE TRIGGER volunteer_opportunities_retain_history
BEFORE DELETE OR TRUNCATE ON volunteer_opportunities FOR EACH STATEMENT EXECUTE FUNCTION protect_volunteer_history();
CREATE TRIGGER volunteer_assignments_retain_history
BEFORE DELETE OR TRUNCATE ON volunteer_assignments FOR EACH STATEMENT EXECUTE FUNCTION protect_volunteer_history();

COMMIT;
