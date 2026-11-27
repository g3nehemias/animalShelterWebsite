# ASMS backend

Phase 1 provides an Express process health endpoint, Prisma schema and initial migration, and a local PostgreSQL 17 Compose service. The API process can start and report health without a database.

## Prerequisites

- Node.js 22.12+ on the 22.x line, or Node.js 24.x
- npm
- Docker with Compose v2 when the database phase is approved

Run the commands below from `backend/` in your clone. The Windows examples use PowerShell. On macOS or Linux, use `npm` and `npx` in place of `npm.cmd` and `npx.cmd`.

## Install and check without a database

```powershell
npm.cmd ci
npm.cmd run check
npm.cmd run prisma:generate
```

`check` verifies JavaScript syntax and the Prisma schema, then tests the liveness route on an ephemeral loopback port. Prisma validation and client generation require no database credentials. The generated client lives in `generated/prisma` and is ignored by Git.

Run `npm.cmd run dev` for watch mode or `npm.cmd start` for a normal start. Both read the optional local `.env`. The default listen address is `127.0.0.1:3000`. With the server running, check it from another shell:

```powershell
Invoke-RestMethod http://127.0.0.1:3000/api/v1/health
```

Expect HTTP 200 and `{"status":"ok"}`. The response represents process health.

## Local PostgreSQL after Phase 1 review

From `backend/`, copy the template if needed. Set a literal, single-quoted development password in `POSTGRES_PASSWORD` and use its URL-encoded form in `DATABASE_URL`. Use `127.0.0.1` and the `public` schema. The URL must match the Compose user, password, port, and database. The `asms_postgres_data` named volume persists across container restarts.

Choose an unused local host port. `5432` is the default. If another service is using it, choose another port such as `5544` and update both `POSTGRES_PORT` and the port in `DATABASE_URL`. Compose publishes the chosen port on `127.0.0.1` and forwards it to the container's fixed TCP port `5432`.

```powershell
if (!(Test-Path .env)) { Copy-Item .env.example .env }
# Edit .env locally before running the verifier.
npm.cmd run db:verify
```

Review the reported host, port, database, and schema. With the template defaults these are `127.0.0.1`, `5432`, `asms`, and `public`. The verifier and Prisma read the same `backend/.env` regardless of the working directory. They reject conflicting inherited `DATABASE_URL`, `POSTGRES_DB`, `POSTGRES_USER`, `POSTGRES_PASSWORD`, or `POSTGRES_PORT` values. If a conflict is reported, unset the named variable in the current shell and rerun the verifier. The verifier makes no connection and prints no credentials. It checks the target configuration, while database availability and credentials are verified only once PostgreSQL is running.

After Phase 1 approval, run the following in the same shell. Do not continue if a step fails. Repeat the verifier immediately before deploying the migration.

```powershell
docker compose --env-file .env -f compose.yaml config --quiet
if ($LASTEXITCODE -ne 0) { throw 'Invalid Compose configuration.' }
docker compose --env-file .env -f compose.yaml up -d --wait postgres
if ($LASTEXITCODE -ne 0) { throw 'PostgreSQL did not become ready.' }
npm.cmd run db:verify
if ($LASTEXITCODE -ne 0) { throw 'Database target verification failed.' }
npx.cmd --no-install prisma migrate deploy
if ($LASTEXITCODE -ne 0) { throw 'Migration failed.' }
npx.cmd --no-install prisma migrate status
npm.cmd run prisma:generate
npm.cmd run dev
```

On macOS or Linux, use this sequence after review:

```sh
[ -f .env ] || cp .env.example .env
# Edit .env locally before continuing.
npm run db:verify &&
docker compose --env-file .env -f compose.yaml config --quiet &&
docker compose --env-file .env -f compose.yaml up -d --wait postgres &&
npm run db:verify &&
npx --no-install prisma migrate deploy &&
npx --no-install prisma migrate status &&
npm run prisma:generate &&
npm run dev
```

The migration uses PostgreSQL's `btree_gist` extension. The local Compose database user can install it. On any later managed environment, arrange extension access before applying the migration. The frontend can be started independently by its owner.

## PostgreSQL integration tests

With the ASMS Compose service already running and `.env` configured for `127.0.0.1`, your chosen host port, database `asms`, and schema `public`, run from `backend/`:

```powershell
npm.cmd run db:verify
npm.cmd run test:integration
```

Select a local Docker context before running the suite and unset `DOCKER_HOST` if set. The runner accepts Windows Docker Desktop's local engine pipes, standard Docker Engine sockets on Linux (including the current user's rootless socket), and Docker Desktop's standard Unix sockets on macOS and Linux. Remote contexts, TCP Docker endpoints, and unrecognized sockets are rejected. The selected context is checked and the resolved local endpoint is pinned for the run.

The runner checks the ASMS container identity, Compose labels, IPv4 loopback binding, configured host port, and PostgreSQL major version. It creates a fresh `asms_integration_<random hex>` database from `template0` through the container socket, then verifies the isolated database and cluster identity over TCP before applying the existing migration with the isolated [Prisma test configuration](integration/prisma.config.mjs). It uses the `postgres` maintenance database for test database creation and cleanup. Test statements run only against the generated database. The runner drops it and verifies its removal. It prints the isolated target and test results without credentials. It requires local Docker access and a PostgreSQL role that can create databases in the ASMS instance.

The suite checks the SRS catalog mappings and exercises constraints through PostgreSQL, including two competing reservation transactions. The ordinary `npm.cmd test` command remains independent of PostgreSQL and Docker.

## Schema scope

- The ten domain models in SRS Section 6 retain their original column names and relationships. `Staff.user_id` is unique to enforce the ERD's one-to-zero-or-one User-to-Staff relationship. SRS `DATETIME` columns use `timestamptz(3)`. Date-only columns use `date` and shifts use local `time`.
- Approved extensions add split names and profile fields, account status and the four roles, veterinarian eligibility, animal photo/archive data, structured application snapshots and review fields, medical details, inventory metadata, and shift responsibilities.
- **Adoption Appointments** references Animals, Staff, and Adoption Applications. A composite foreign key requires the appointment to use the application's animal. Staff and appointment date may be absent while drafting an appointment.
- **Audit Logs** records actions against domain entities. System events can omit the actor. Historical care entries have no per-day uniqueness constraint. Future care corrections should write an audit entry in the same transaction and preserve previous values.
- The migration supplies SQL constraints beyond Prisma's schema language. PostgreSQL generates `users.full_name` from the split names. Omit it on writes. The migration enforces the four role labels, positive weight in pounds, nonnegative stock and thresholds, consistent consent metadata, an approval timestamp before recorded completion, veterinarian eligibility at assignment, and non-overlapping shifts per staff member. Low stock is derived as `quantity <= minimum_stock`.
- A shift date is its start date. An end time earlier than the start is on the following date. Equal start and end times are invalid, and shifts that meet at a boundary can coexist. PostgreSQL checks overlaps across dates, including overnight shifts.

## Adoption reservation workflow

The initial migration permits `Pending`, `Reserved`, `Completed`, `Cancelled`, and `Rejected` as application statuses through a custom SQL `CHECK`. The partial unique index `adoption_applications_one_reserved_per_animal` is also declared in Prisma using its `partialIndexes` preview feature. It covers only `Reserved` applications, so other applications and historical approvals can coexist for the same animal.

Implement the following in a later API phase. Serialize transitions for the same animal by locking its row or using an equivalent conditional write inside the transaction. Check the current application and animal states before changing either record.

| Action | Required transaction |
|---|---|
| Approve | Verify the application is `Pending` and the animal is available and unarchived. Set both statuses to `Reserved` and record the approval timestamp and review information. Return a conflict if another application already holds the reservation. |
| Cancel a reservation | Verify that this application holds the reservation. Change it to `Cancelled` and preserve its approval history. Return the animal to `Available` if the restriction check allows it. |
| Complete | Verify that this application holds the reservation. Change it to `Completed`, record the completion date, preserve the original approval, and set the animal to `Adopted`. |
| Reject | Change a `Pending` application to `Rejected` and record the rejection reason. Leave the animal unchanged. Use cancellation to release an existing reservation. |

For cancellation, check `animals.archived_at` and the current `animals.adoption_status` under the same lock. Preserve an explicit restriction such as `Fostered`, `Unavailable`, or `Adopted`. For an archived animal without another restrictive status, the proposed fallback is `Unavailable`, which clears the reservation without reopening availability. Confirm any additional restrictions before implementing the API. The current schema does not define an automatic availability hold based on medical records or appointments.

## Authentication design for the next phase

The operational `sessions` and `password_reset_tokens` tables support a future PostgreSQL-backed session store and recovery service. Use a SHA-256 hex digest of a randomly generated, opaque session ID as the lookup key. Persist last activity, reject anonymous sessions on protected routes, rotate session IDs on sign-in, and expire active sessions after 30 minutes of inactivity. Issue secure HttpOnly session cookies and require CSRF protection on state-changing requests. Hash passwords with Argon2id.

Store only a SHA-256 hex digest of each randomly generated password-reset token. Issue tokens for 30 minutes and atomically consume the token, replace the password hash, and invalidate all existing sessions for that user. Use configurable SMTP through Nodemailer and construct links from the configured application origin. SMTP and session settings in `.env.example` are reserved for that work. The future audit writer must authorize access and allowlist recorded fields so password hashes, session secrets, and recovery tokens cannot enter audit details.

Phase 1 does not wire a runtime Prisma client or auth middleware. Add the Prisma PostgreSQL driver adapter and auth dependencies when their consumers are implemented.

## Decisions for review

- Define the remaining account, employment, animal, and appointment status values and transitions. Define which Administrator and Manager accounts have Staff rows, including who can review applications. The schema uses an optional Staff reviewer and distinct approval and completion fields.
- Confirm whether medical assignments always require an eligible veterinarian and how to handle upcoming appointments when eligibility changes. The migration validates new assignments and preserves historical references.
- Confirm when a draft adoption appointment must acquire a date and Staff assignment. The API will enforce the approved scheduling transition.
- Confirm audit retention and visibility, care correction permissions, and shelter time-zone handling for schedules and appointments.
- The current frontend has an animal size control, and earlier SRS functional requirements mention size, color, location, and a medical cancellation reason. These have no approved schema columns in Phase 1. Confirm whether to approve them in a later increment.
