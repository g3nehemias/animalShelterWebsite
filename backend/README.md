# ASMS backend

Phase 2B.2 adds authentication, authorization, profile management, and internal accounts to the existing Express runtime. See the [authentication API and module documentation](src/modules/README.md) and [requirements traceability matrix](REQUIREMENTS.md).

Phase 2B.3 connects the React frontend at `http://localhost:5174`. Use that exact origin in `CORS_ALLOWED_ORIGINS` and set `APP_PUBLIC_URL` to it for local Mailpit links. See the [frontend setup and browser checks](../frontend/README.md).

Phase 3 adds the public animal catalog, internal animal management, per-user favorites, and animal dashboard counts. See the [catalog API contract](src/modules/README.md#animal-catalog-api).

Phase 6B adds clinical records and explicitly authored public health summaries to the backend and frontend. See the [medical API contract](src/modules/README.md#medical-records-and-health-summaries).

## Prerequisites

- Node.js 22.12+ on the 22.x line, or Node.js 24.x
- npm
- Docker with Compose v2 for local PostgreSQL and isolated integration tests

Run the commands below from `backend/` in your clone. The Windows examples use PowerShell. On macOS or Linux, use `npm` and `npx` in place of `npm.cmd` and `npx.cmd`.

## Install and check without a database

```powershell
npm.cmd ci
npm.cmd run check
npm.cmd run prisma:generate
```

`check` verifies JavaScript syntax and the Prisma schema, then runs the database-independent tests. Prisma CLI, Client, and the PostgreSQL adapter are pinned to 7.10.1. Client generation requires no database connection. The generated TypeScript client lives in `generated/prisma`, which is ignored by Git. Run `prisma:generate` after installing dependencies and after approved schema changes. The runtime and PostgreSQL test scripts use Node's type stripping to import the generated client.

Run `npm.cmd run dev` for watch mode or `npm.cmd start` for a normal start. Both read `backend/.env` when present. The default listen address is `127.0.0.1:3000`. A configured database requires valid authentication settings at startup. Set `SESSION_SECRET`, `APP_PUBLIC_URL`, and `CORS_ALLOWED_ORIGINS` as described below. With the server running, check it from another shell.

```powershell
Invoke-RestMethod http://127.0.0.1:3000/api/v1/health
Invoke-RestMethod http://127.0.0.1:3000/api/v1/ready
```

| Endpoint | Response |
| --- | --- |
| `GET /api/v1/health` | HTTP 200 with `{"status":"ok"}`, independent of the database. |
| `GET /api/v1/ready` | HTTP 200 with `{"success":true,"data":{"status":"ready"}}` after a successful `SELECT 1`. An absent or failing connection yields HTTP 503 with `SERVICE_UNAVAILABLE`. This checks connectivity. Use `prisma migrate status` for migration state. |

The server creates one Prisma Client with the PostgreSQL adapter. It acquires database connections on demand so liveness remains available during a database outage. The pool bounds connection acquisition and SQL waits. `SIGINT` and `SIGTERM` stop the HTTP listener, drain active HTTP connections for up to 10 seconds, and then disconnect Prisma. Startup and shutdown messages omit connection information.

## API contract and settings

- New routes return `{"success":true,"data":{}}` or `{"success":false,"error":{"code":"ERROR_CODE","message":"Human-readable message."}}`. `sendSuccess` and `ApiError` provide the shared contract. Use fixed, public-safe error messages. Unexpected errors use `INTERNAL_ERROR` with a generic response in every environment.
- Helmet sets security headers. JSON API requests have a 1 MiB body limit. Malformed JSON returns `INVALID_JSON`, oversized JSON returns `PAYLOAD_TOO_LARGE`, and unknown routes return `NOT_FOUND`.
- `CORS_ALLOWED_ORIGINS` accepts a comma-separated list of exact HTTP(S) origins without paths or trailing slashes. An empty value disables cross-origin browser access. Approved origins receive credentialed CORS headers. Requests with a disallowed `Origin` receive HTTP 403. Requests without an `Origin` can reach the API. List the browser-facing origin even if using a proxy that forwards its `Origin` header. CORS does not authenticate a request or enforce CSRF protection.
- Every response has a server-generated `X-Request-Id`. Error logs record the ID, status, and stable code. Keep raw exceptions, URLs, headers, request bodies, and connection settings out of logs. Access from an allowed browser origin can read the request ID.
- Route middleware can call `validate({ body, query, params })` with the required Zod schemas. Handlers consume parsed input from `response.locals.input`. Validation responses omit supplied values and schema internals.

## Local PostgreSQL

From `backend/`, copy the template if needed. Set a literal, single-quoted development password in `POSTGRES_PASSWORD` and use its URL-encoded form in `DATABASE_URL`. Use `127.0.0.1` and the `public` schema. The URL must match the Compose user, password, port, and database. The `asms_postgres_data` named volume persists across container restarts.

The Compose default host port is `5432`. The current project setup uses `5435`. Keep the port in `DATABASE_URL` and `POSTGRES_PORT` aligned with the existing binding. Compose publishes the chosen port on `127.0.0.1` and forwards it to the container's fixed TCP port `5432`.

```powershell
if (!(Test-Path .env)) { Copy-Item .env.example .env }
# Edit .env locally before running the verifier.
npm.cmd run db:verify
```

Review the reported host, port, database, and schema. With the template defaults these are `127.0.0.1`, `5432`, `asms`, and `public`. The verifier, Prisma CLI, and API runtime share the database configuration and reject conflicting inherited `DATABASE_URL`, `POSTGRES_DB`, `POSTGRES_USER`, `POSTGRES_PASSWORD`, or `POSTGRES_PORT` values. If a conflict is reported, unset the named variable in the current shell and rerun the verifier. The verifier prints the target without credentials and makes no connection.

For the existing Phase 1 database, start the Compose service if it is stopped. Use `npx.cmd --no-install prisma migrate status` to check the applied history. Before approval, expect `20261123000000_init` applied and `20261128000000_authentication` pending. Use the isolated suite for migration review.

### Applying the authentication migration after approval

1. Review [the migration SQL](prisma/migrations/20261128000000_authentication/migration.sql), then run the validation, generation, and isolated integration commands below. The migration aborts if existing email addresses collide after normalization or an internal account lacks a Staff row. Resolve those cases explicitly before deployment.
2. Back up the intended database and pause the API during deployment. Run `npm.cmd run db:verify` and confirm the intended host, port, database, and schema. Run `npx.cmd --no-install prisma migrate status` and confirm the expected migration history. A pending migration produces a nonzero status before deployment.
3. Run `npx.cmd --no-install prisma migrate deploy` after approval for every pending migration in the checkout. Stop on error and review the reported migration state before retrying. Run `npx.cmd --no-install prisma migrate status` again to confirm the expected migrations are applied. Run `npm.cmd run prisma:generate`.
4. Add the authentication settings to the existing private `.env` while preserving its database settings. Start the API and verify `/api/v1/health` and `/api/v1/ready`. Provision the first Administrator only as a separately authorized operational step.

The migration uses PostgreSQL's `btree_gist` extension. The local Compose database user can install it. On any later managed environment, arrange extension access before applying the migration. The frontend can be started independently by its owner.

## PostgreSQL integration tests

With the ASMS Compose service already running and `.env` configured for `127.0.0.1`, your chosen host port, database `asms`, and schema `public`, run from `backend/`:

```powershell
npm.cmd run db:verify
npm.cmd run prisma:generate
npm.cmd run test:integration
npm.cmd audit
```

Select a local Docker context before running the suite and unset `DOCKER_HOST` if set. The runner accepts Windows Docker Desktop's local engine pipes, standard Docker Engine sockets on Linux (including the current user's rootless socket), and Docker Desktop's standard Unix sockets on macOS and Linux. Remote contexts, TCP Docker endpoints, and unrecognized sockets are rejected. The selected context is checked and the resolved local endpoint is pinned for the run.

The runner checks the ASMS container identity, Compose labels, IPv4 loopback binding, configured host port, and PostgreSQL major version. It creates a fresh `asms_integration_<random hex>` database from `template0` through the container socket, then verifies the isolated database and cluster identity over TCP before applying all six migrations with the isolated [Prisma test configuration](integration/prisma.config.mjs). It uses the `postgres` maintenance database for test database creation and cleanup. Test statements run only against the generated database. The runner drops it and verifies its removal. It prints the isolated target and test results without credentials. It requires local Docker access and a PostgreSQL role that can create databases in the ASMS instance.

### Applying the Phase 3 migration to development after approval

Run the following from `backend/`. Confirm `db:verify` reports the intended local database and `migrate status` lists `20261129000000_animal_catalog` as the only pending migration. A pending migration makes `migrate status` exit nonzero.

```powershell
npm.cmd run db:verify
npx.cmd --no-install prisma migrate status
```

After explicit approval to migrate the primary development database, deploy the new migration, confirm the result, and regenerate the client. Restart the development API with `npm.cmd run dev` in its terminal after generation.

```powershell
npx.cmd --no-install prisma migrate deploy
npx.cmd --no-install prisma migrate status
npm.cmd run prisma:generate
```

Check the running API from another terminal. An empty catalog is a valid response if there are no available animals.

```powershell
Invoke-RestMethod 'http://127.0.0.1:3000/api/v1/ready'
Invoke-RestMethod 'http://127.0.0.1:3000/api/v1/animals?limit=5'
```

The migration adds optional size, description, color, public location, and intake weight in pounds. Existing records retain their status, age in months, photo URL, and archive metadata. The favorites table has a composite primary key over user and animal, a timestamp, foreign keys, and an animal lookup index. The catalog index supports archive and status filtering. Intake weight is separate from the existing historical weight records.

The suite checks SRS catalog mappings, database constraints, HTTP readiness, and authentication and account workflows. Authentication tests use fake email delivery or Nodemailer's non-delivering JSON transport. The ordinary `npm.cmd test` command is independent of PostgreSQL and Docker.

Phase 3 verification passed 30 backend unit checks and 42 PostgreSQL integration checks. The catalog checks cover validation, role enforcement, combined search and pagination, archive and reservation rules, favorites, and persisted dashboard counts.

## Schema scope

- The ten domain models in SRS Section 6 retain their original column names and relationships. `Staff.user_id` is unique to enforce the ERD's one-to-zero-or-one User-to-Staff relationship. SRS `DATETIME` columns use `timestamptz(3)`. Date-only columns use `date` and shifts use local `time`.
- Approved extensions add split names and profile fields, account status and the four roles, veterinarian eligibility, animal photo/archive data, structured application snapshots and review fields, medical details, inventory metadata, and shift responsibilities.
- **Adoption Appointments** references Animals, Staff, and Adoption Applications. A composite foreign key requires the appointment to use the application's animal. Legacy draft appointments may omit a date or employee. Scheduling requires both.
- **Audit Logs** records actions against domain entities. System events can omit the actor. Historical care entries have no per-day uniqueness constraint. Future care corrections should write an audit entry in the same transaction and preserve previous values.
- The migration supplies SQL constraints beyond Prisma's schema language. PostgreSQL generates `users.full_name` from the split names. Omit it on writes. The migration enforces the four role labels, positive weight in pounds, nonnegative stock and thresholds, consistent consent metadata, an approval timestamp before recorded completion, veterinarian eligibility at assignment, and non-overlapping shifts per staff member. Low stock is derived as `quantity <= minimum_stock`.
- A shift date is its start date. An end time earlier than the start is on the following date. Equal start and end times are invalid, and shifts that meet at a boundary can coexist. PostgreSQL checks overlaps across dates, including overnight shifts.

## Adoption reservation workflow

The application status is `Approved` while the associated animal is `Reserved`. The partial unique index `adoption_applications_one_reserved_per_animal` covers every `Approved` application. Submission, application transitions, and appointment writes share the animal row lock with catalog updates and archiving. Related changes and their audit entries commit in the same PostgreSQL transaction.

| Action | Result |
|---|---|
| Submit | An authenticated Adopter submits an applicant snapshot and consent for an available, unarchived animal. The application starts `Pending`. Multiple pending applications can coexist. |
| Approve | Staff, Managers, and Administrators can approve a pending application for an available, unarchived animal. Records review and approval timestamps, changes the animal to `Reserved`, and returns HTTP 409 to competing approval attempts. Other applications stay pending. |
| Reject | An employee can reject a pending application with a reason. The animal's status is unaffected. |
| Cancel | The owner or an employee can cancel a pending or approved application with a reason. Only cancellation of the approved application releases its reservation. A currently reserved animal goes to `Available`, or `Unavailable` if archived. An existing restriction such as `Fostered`, `Unavailable`, or `Adopted` is preserved. |
| Complete | An employee can complete the approved application while the animal is reserved and unarchived. Records the adoption date, sets the animal to `Adopted`, and rejects remaining pending applications for that animal with the reason recorded. |

Rejection, cancellation, and completion cancel any remaining draft or scheduled appointments on the affected applications. Completed appointment history and timestamps are preserved. The animal name is resolved from the persisted animal relation, including after archiving. The adopter sees owned status and appointment updates in My Applications. Outbound approval and rejection notifications are pending.

Employees schedule appointments for a pending application on an available animal or an approved application on its reserved animal. The API checks the application and animal linkage, a future date, and an active employee account and Staff record. Employees can reschedule or cancel open appointments, complete scheduled appointments with an outcome, and edit notes. Archived animals cannot receive new or rescheduled appointments. Existing appointments remain accessible for history and staff follow-up. Client dates are displayed in the browser's local time, and PostgreSQL stores appointment instants with time-zone information. Employee calendar overlap detection and automated reminders are pending.

## Applying the Phase 4 migration to development after approval

`20261129010000_adoption_workflows` adds nullable `cancellation_reason`, converts existing application `Reserved` rows to `Approved`, replaces the application status check, and rebuilds the unique reservation index with the new predicate. The application row, review and approval metadata, appointment links, animal status, and existing rejection reasons are retained. Legacy cancellations can have a null cancellation reason. Every cancellation performed through the API requires a reason. The first three migrations retain their original checksums.

From the repository root, stop the development backend before deployment and run the following after approval. Review the redacted verified target before running deploy.

```powershell
Set-Location .\backend
npm.cmd run db:verify
if ($LASTEXITCODE -ne 0) { throw 'Database target verification failed.' }
npm.cmd exec -- prisma migrate deploy
if ($LASTEXITCODE -ne 0) { throw 'Migration deployment failed.' }
npm.cmd run prisma:generate
```

The PostgreSQL suite exercises the full migration chain on a fresh database and the Phase 4 upgrade on a second disposable database populated after the first three migrations. It verifies existing reservation metadata and appointment links, database and API concurrency, role and ownership checks, release after cancellation, unrelated pending cancellation, status history, and dashboard counts. The live browser suite uses a separate verified disposable database and compares primary database fingerprints with read-only snapshots.

## Volunteer management

The fifth migration, `20261201000000_volunteer_management`, adds three tables linked to the existing User and Staff records. `VolunteerApplication` stores an account name and email snapshot, application answers, policy agreement, and separate review and revocation metadata. `VolunteerOpportunity` stores one dated shift and its publication, closure, and cancellation metadata. `VolunteerAssignment` links a volunteer and their approved application to a shift and records who scheduled it and how it ended. The composite enrollment foreign key ensures the assignment matches the applicant. PostgreSQL checks status metadata and positive capacity, enforces one pending or approved application per user and one non-cancelled assignment per user and shift, and protects all three tables from deletion and truncation.

Only active Adopters can apply or be assigned. Managers and Administrators review applications, publish opportunities, and schedule volunteers. Public listings return future published shifts with open places. Assignment creation rechecks capacity, eligibility, and overlaps after locking the related accounts and opportunity. Shift conflicts use half-open intervals, so adjacent shifts are valid. A shift uses Central wall-clock input and is stored as an instant. Enter the next date for an overnight end. The API reports invalid, nonexistent, and ambiguous local times as validation errors.

Rejected and withdrawn applicants can reapply immediately. Revoked applicants can reapply at or after 30 elapsed days from their most recent revocation. The API checks the deadline under the same account lock used for application review and submission.

Cancelling an opportunity or revoking enrollment cancels that record's affected future assignments in the same transaction. A database hook handles Adopter account deactivation and transition to an internal role, including session and unused-token revocation. The hook resolves shelter tables ahead of temporary relations. The existing internal accounts API keeps its employee scope. The hook attributes its audit entries to the system, and API decisions use the authenticated actor. Underway assignments stay available for management follow-up. Reactivating an Adopter with approved enrollment restores eligibility for new assignments.

### Applying the Phase 5 migration to development after approval

From `backend/`, verify the intended database and confirm the Phase 5 migration is the sole pending migration. Prisma reports a nonzero status while a migration is pending.

```powershell
npm.cmd run db:verify
npm.cmd exec -- prisma migrate status
```

After approval for the verified target, deploy and regenerate the client, then restart the API.

```powershell
npm.cmd exec -- prisma migrate deploy
if ($LASTEXITCODE -ne 0) { throw 'Migration deployment failed.' }
npm.cmd run prisma:generate
npm.cmd run dev
```

For workflow verification, use a disposable database. Check `GET /api/v1/volunteer-opportunities` before publication, after publication, after filling the shift, and after releasing a seat. Run the integration suite for concurrency, retention, automatic cancellation and rollback checks. The live frontend suite exercises the browser flow with its own disposable database. See the [volunteer API contract](src/modules/README.md#volunteer-management).

## Phase 6B medical records and health summaries

The migration `20261202000000_medical_health_summaries` adds six public summary fields and an internal version to `animals`. Existing animals start with both statuses set to `Unknown`, all four text fields null, and version zero. The migration preserves existing clinical records and veterinarian references. Clinical record creation links to the responsible veterinarian in `medical_records` and records the authenticated employee in the same transaction in `audit_logs`.

Active Staff, Managers, and Administrators can read clinical history, create records on behalf of an active eligible veterinarian, and edit public summaries. Archived animals retain readable staff history and summaries. New record creation and summary edits require an unarchived animal. Public summary visibility follows the existing catalog detail endpoint. Summary text is explicitly entered by employees. The update takes the last-read version and returns a conflict for stale edits. Clinical and summary contents are excluded from audit change details.

The isolated integration suite tests a fresh migration chain and a seeded Phase 5 upgrade. After deploying the migration to an approved target, regenerate Prisma Client and restart the API. Staff screens consume the protected medical API, and the public animal profile uses the public summary endpoint. See the [Phase 6B frontend checks](../frontend/README.md#phase-6b-medical-records-and-public-health-summaries).

## Authentication settings and initial Administrator

- Generate a 32-byte hexadecimal `SESSION_SECRET` in a private terminal and place it in the existing `.env`. The command is in [the configuration template](.env.example). The secret signs CSRF tokens. Rotating it invalidates outstanding CSRF tokens, which clients can refresh.
- Set `APP_PUBLIC_URL` to the exact browser-facing origin and include it in `CORS_ALLOWED_ORIGINS`. Production requires an HTTPS origin. For local development, use the same hostname on both the Vite and API URLs or use a same-origin Vite proxy so SameSite cookies work.
- The default `MAIL_MODE=local` sends to a loopback SMTP capture server at `127.0.0.1:1025`, such as a locally configured Mailpit instance. Disable relay and forwarding in the capture server. To use a real mail service in production, set `MAIL_MODE=smtp` and the `SMTP_*` settings with implicit TLS or required STARTTLS. `EMPLOYEE_ACTIVATION_HOURS` defaults to 24 and accepts integers from 1 through 168.
- After migration review, run `npm.cmd run db:verify`, confirm the target, then run `npm.cmd run admin:initialize` in an interactive terminal for first-time setup. The CLI prompts twice with hidden password input. It atomically creates the Administrator, Staff record, and audit event. It refuses arguments or piped input and refuses to initialize if any Administrator exists.

See the [endpoint inventory, cookies, CSRF examples, and role matrix](src/modules/README.md).

## Decisions for review

- Define remaining status transitions for veterinary and other shelter workflows.
- Define how upcoming veterinary appointments respond to eligibility changes. Clinical record creation uses the active eligible veterinarian policy and preserves historical references.
- Confirm audit retention and visibility, care correction permissions, and shelter time-zone handling for schedules and appointments.
- The current frontend has an animal size control, and earlier SRS functional requirements mention size, color, location, and a medical cancellation reason. These have no approved schema columns in Phase 1. Confirm whether to approve them in a later increment.
