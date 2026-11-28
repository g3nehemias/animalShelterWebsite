# ASMS backend

Phase 2B.1 connects the Express runtime to the Phase 1 PostgreSQL foundation. It adds API middleware and a database readiness probe. Authentication and business routes are pending. See the [requirements traceability matrix](REQUIREMENTS.md) and [module plan](src/modules/README.md).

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

Run `npm.cmd run dev` for watch mode or `npm.cmd start` for a normal start. Both read `backend/.env` when present. The default listen address is `127.0.0.1:3000`. With the server running, check it from another shell.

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

For the existing Phase 1 database, start the Compose service if it is stopped, run `npm.cmd run db:verify`, and use `npx.cmd --no-install prisma migrate status` to check the applied history. Phase 2B.1 requires no migration. The deployment sequence below is for a fresh local database that still needs the approved initial migration. Stop if any step fails and repeat the verifier immediately before deploying.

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
npm.cmd run prisma:generate
npm.cmd run test:integration
npm.cmd audit
```

Select a local Docker context before running the suite and unset `DOCKER_HOST` if set. The runner accepts Windows Docker Desktop's local engine pipes, standard Docker Engine sockets on Linux (including the current user's rootless socket), and Docker Desktop's standard Unix sockets on macOS and Linux. Remote contexts, TCP Docker endpoints, and unrecognized sockets are rejected. The selected context is checked and the resolved local endpoint is pinned for the run.

The runner checks the ASMS container identity, Compose labels, IPv4 loopback binding, configured host port, and PostgreSQL major version. It creates a fresh `asms_integration_<random hex>` database from `template0` through the container socket, then verifies the isolated database and cluster identity over TCP before applying the existing migration with the isolated [Prisma test configuration](integration/prisma.config.mjs). It uses the `postgres` maintenance database for test database creation and cleanup. Test statements run only against the generated database. The runner drops it and verifies its removal. It prints the isolated target and test results without credentials. It requires local Docker access and a PostgreSQL role that can create databases in the ASMS instance.

The suite checks the SRS catalog mappings and exercises constraints through PostgreSQL, including two competing reservation transactions. It also verifies an HTTP readiness response and a Prisma model query against the verified isolated database. The ordinary `npm.cmd test` command remains independent of PostgreSQL and Docker.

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

## Authentication design for the next increment

The existing `sessions`, `password_reset_tokens`, and `audit_logs` tables provide starting points for authentication. The [module plan](src/modules/README.md) records the approved policy and the schema decisions that need separate review. SMTP and session settings in `.env.example` are reserved for that increment.

## Decisions for review

- Define the remaining account, employment, animal, and appointment status values and transitions. Every internal account must have a Staff row. Confirm which internal users can review applications. The schema uses an optional Staff reviewer and distinct approval and completion fields.
- Confirm whether medical assignments always require an eligible veterinarian and how to handle upcoming appointments when eligibility changes. The migration validates new assignments and preserves historical references.
- Confirm when a draft adoption appointment must acquire a date and Staff assignment. The API will enforce the approved scheduling transition.
- Confirm audit retention and visibility, care correction permissions, and shelter time-zone handling for schedules and appointments.
- The current frontend has an animal size control, and earlier SRS functional requirements mention size, color, location, and a medical cancellation reason. These have no approved schema columns in Phase 1. Confirm whether to approve them in a later increment.
