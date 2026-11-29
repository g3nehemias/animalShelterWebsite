BEGIN;

-- Fail without exposing addresses or account identifiers if existing data needs review.
LOCK TABLE "users", "staff" IN SHARE ROW EXCLUSIVE MODE;
DO $preflight$
BEGIN
  IF EXISTS (SELECT 1 FROM "users" GROUP BY lower(btrim("email")) HAVING count(*) > 1) THEN
    RAISE EXCEPTION 'Existing users have conflicting normalized email addresses.';
  END IF;
  IF EXISTS (
    SELECT 1 FROM "users" u LEFT JOIN "staff" s USING ("user_id")
    WHERE u."role" <> 'Adopter' AND s."staff_id" IS NULL
  ) THEN
    RAISE EXCEPTION 'Existing internal accounts must have linked Staff records.';
  END IF;
END;
$preflight$;

UPDATE "users" SET "email" = lower(btrim("email")) WHERE "email" <> lower(btrim("email"));
ALTER TABLE "users"
  ADD COLUMN "failed_login_at" timestamptz(3)[] NOT NULL DEFAULT ARRAY[]::timestamptz[],
  ADD COLUMN "login_restricted_until" timestamptz(3),
  ADD CONSTRAINT "users_email_normalized_check" CHECK ("email" = lower(btrim("email"))),
  ADD CONSTRAINT "users_failed_login_limit_check" CHECK (cardinality("failed_login_at") <= 5),
  ADD CONSTRAINT "users_active_password_check" CHECK ("account_status" <> 'Active' OR "password_hash" <> '!');

ALTER TABLE "sessions" ADD COLUMN "created_at" timestamptz(3);
UPDATE "sessions" SET "created_at" = "last_activity_at";
ALTER TABLE "sessions" ALTER COLUMN "created_at" SET DEFAULT CURRENT_TIMESTAMP,
  ALTER COLUMN "created_at" SET NOT NULL;
CREATE INDEX "sessions_created_at_idx" ON "sessions" ("created_at");

ALTER TABLE "password_reset_tokens"
  ADD COLUMN "purpose" varchar(30) NOT NULL DEFAULT 'PasswordReset',
  DROP CONSTRAINT "password_reset_tokens_validity_check",
  ADD CONSTRAINT "password_reset_tokens_validity_check" CHECK (
    (("purpose" = 'PasswordReset' AND "expires_at" = "created_at" + INTERVAL '30 minutes')
      OR ("purpose" = 'EmployeeActivation' AND "expires_at" > "created_at"
        AND "expires_at" <= "created_at" + INTERVAL '168 hours'))
    AND ("used_at" IS NULL OR ("used_at" >= "created_at" AND "used_at" < "expires_at"))
  );
CREATE INDEX "password_reset_tokens_user_id_purpose_idx" ON "password_reset_tokens" ("user_id", "purpose");

CREATE FUNCTION "require_internal_staff"() RETURNS trigger
LANGUAGE plpgsql
SET search_path FROM CURRENT
AS $function$
DECLARE
  affected_user integer;
  account_role varchar(30);
BEGIN
  IF TG_TABLE_NAME = 'users' THEN
    affected_user := NEW."user_id";
  ELSE
    affected_user := OLD."user_id";
  END IF;

  SELECT "role" INTO account_role FROM "users" WHERE "user_id" = affected_user FOR NO KEY UPDATE;
  IF account_role <> 'Adopter' AND NOT EXISTS (
    SELECT 1 FROM "staff" WHERE "user_id" = affected_user
  ) THEN
    RAISE EXCEPTION 'Internal accounts require a Staff record.'
      USING ERRCODE = '23514', CONSTRAINT = 'users_internal_staff_required';
  END IF;
  RETURN NULL;
END;
$function$;

CREATE CONSTRAINT TRIGGER "users_internal_staff_required"
  AFTER INSERT OR UPDATE OF "role" ON "users"
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION "require_internal_staff"();
CREATE CONSTRAINT TRIGGER "staff_internal_user_required"
  AFTER DELETE OR UPDATE OF "user_id" ON "staff"
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION "require_internal_staff"();

COMMIT;
