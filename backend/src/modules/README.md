# ASMS authentication API

All routes below use the `/api/v1` prefix. Successful responses return `{"success":true,"data":...}`. Errors return `{"success":false,"error":{"code":"ERROR_CODE","message":"Human-readable message."}}`. Account responses use `Cache-Control: no-store`. Write requests require the approved browser `Origin` and a valid `X-CSRF-Token`. JSON objects reject unknown fields.

## Endpoints

| Method and path | Input and access | Successful response |
| --- | --- | --- |
| `GET /auth/csrf` | Public. Include existing cookies. | 200 with `{csrfToken}` and an HTTP-only CSRF context cookie. |
| `POST /auth/register` | Public. `{firstName,lastName,email,phone,password}`. | 201 with `{user}`. The account is an Adopter. Sign in separately. |
| `POST /auth/login` | Public. `{email,password}`. | 200 with `{user}` and a new session cookie. |
| `POST /auth/logout` | Public with CSRF in the browser's current context. Empty body. | 200 with `{}`. Revokes the presented session and clears its cookie. |
| `POST /auth/session/activity` | Signed in. Empty body. Call only in response to user interaction. | 200 with `{}`. Updates the server-side inactivity deadline. |
| `POST /auth/password-reset/request` | Public. `{email}`. | 202 with `{}` for known, unknown, and inactive accounts. |
| `POST /auth/password-reset/confirm` | Public. `{token,password}`. | 200 with `{}`. Consumes the token, changes the password, revokes account sessions, and clears the browser's session cookie. |
| `POST /auth/activation/confirm` | Public. `{token,password}`. | 200 with `{}`. Activates the internal account. Sign in separately. |
| `GET /me` | Signed in. | 200 with `{user}` reflecting the current role, profile, and Staff record. |
| `PATCH /me` | Signed in. Any of `firstName`, `lastName`, `phone`, `address`, `city`, `state`, `zipCode`. Address fields may be null. | 200 with `{user}`. Email changes are deferred until there is current-password and new-email verification. |
| `GET /staff/users` | Administrator. Optional `page` (default 1) and `limit` (default 25, maximum 100). | 200 with `{items,page,limit,total}`. Lists internal accounts in ID order. |
| `POST /staff/users` | Administrator. `{firstName,lastName,email,phone,role,position,isVeterinarian?}`. Internal role only. | 201 with `{user,delivery}`. Creates a pending account and attempts delivery. |
| `GET /staff/users/:userId` | Administrator. Positive integer ID for an internal account. | 200 with `{user}`. |
| `PATCH /staff/users/:userId` | Administrator. Any of `firstName`, `lastName`, `phone`, `role`, `position`, `employmentStatus`, `isVeterinarian`, `accountStatus`. | 200 with `{user}`. Security-sensitive changes revoke existing sessions. |
| `POST /staff/users/:userId/activation/resend` | Administrator. Pending internal account with active employment. | 202 with `{delivery}`. Revokes the previous unused activation link and issues a fresh one. |

`delivery` is `sent` when SMTP accepted the message and `failed` when the attempt failed. The account persists on delivery failure. Use the resend endpoint after correcting delivery. Employment status is `Active` or `Inactive`. Account status is `PendingActivation`, `Active`, or `Inactive`. Pending users must set their own passwords using a valid activation token. There is no destructive account deletion endpoint. Security fields and credentials are excluded from user responses.

A representative registration request and response are below. All example data are fictional.

```json
{
  "firstName": "Jamie",
  "lastName": "Parker",
  "email": "jamie@example.invalid",
  "phone": "555-123-4567",
  "password": "example password phrase"
}
```

```json
{
  "success": true,
  "data": {
    "user": {
      "id": 123,
      "fullName": "Jamie Parker",
      "firstName": "Jamie",
      "lastName": "Parker",
      "email": "jamie@example.invalid",
      "phone": "555-123-4567",
      "role": "Adopter",
      "accountStatus": "Active",
      "address": null,
      "city": null,
      "state": null,
      "zipCode": null,
      "staff": null
    }
  }
}
```

```json
{"success":false,"error":{"code":"INVALID_CREDENTIALS","message":"Email or password is incorrect."}}
```

Typical errors include 400 `VALIDATION_ERROR` or `INVALID_TOKEN`, 401 `INVALID_CREDENTIALS` or `AUTHENTICATION_REQUIRED`, 403 `ORIGIN_NOT_ALLOWED`, `CSRF_INVALID`, or `FORBIDDEN`, 404 `USER_NOT_FOUND`, 409 `EMAIL_UNAVAILABLE`, `ACTIVATION_UNAVAILABLE`, or `LAST_ADMINISTRATOR`, and 429 `RATE_LIMITED`. An account login restriction returns the generic 401 login response.

## React and cookie integration

Use `credentials: 'include'` for all account calls and keep the CSRF token in memory. The browser sends the configured origin on writes. After a login, logout, or password reset, fetch a fresh CSRF token before the next write because the token is bound to the browser's current session context.

```js
const api = '/api/v1'; // Same-origin proxy. An approved same-site API base also works.
const csrf = await fetch(api + '/auth/csrf', { credentials: 'include' });
const { data: { csrfToken } } = await csrf.json();
const response = await fetch(api + '/auth/login', {
  method: 'POST',
  credentials: 'include',
  headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken },
  body: JSON.stringify({ email, password })
});
```

The authentication cookie is `HttpOnly`, `SameSite=Lax`, and scoped to `/` without a Domain attribute. Production cookies also use `Secure` and the `__Host-` prefix. The cookie lasts up to 24 hours. PostgreSQL rejects the session at 30 minutes of inactivity or at 24 hours after creation, whichever comes first. Background reads such as `GET /me` never extend it. Send a debounced activity request after actual interaction if the user needs to keep an active session. The API cannot distinguish a real interaction from a client that deliberately calls the activity endpoint. The server prunes expired sessions and account tokens every 15 minutes, while request-time checks enforce expiry immediately.

CSRF tokens have a signed 30-minute lifetime and are bound to an HTTP-only browser nonce and the presented session digest or anonymous context. Refresh after a 403 `CSRF_INVALID`, then retry a write at most once if it is appropriate to retry. The configured origin must be supplied for browser writes even when same-site cookies are present.

Recovery and activation links target `/reset-password#token=...` and `/activate-account#token=...` at `APP_PUBLIC_URL`. The React pages read the fragment, remove it from the address bar with history replacement, and send the token in the JSON confirmation body. The fragment keeps it out of HTTP request URLs. In automation use a fake or non-delivering Nodemailer transport. The reset endpoint sends its generic response before starting a best-effort lookup and delivery. If the process stops during that work, the user can request another link.

## Roles and permissions

| Role | Self-service | Shelter operations | Staff schedules and volunteer management | Internal accounts |
| --- | --- | --- | --- | --- |
| Adopter | Own profile, session, recovery, and volunteer records | — | — | — |
| Staff | Own profile, session, and recovery | Yes | — | — |
| Manager | Own profile, session, and recovery | Yes | Yes | — |
| Administrator | Own profile, session, and recovery | Yes | Yes | Yes |

Shelter operations, scheduling, volunteer management, and adopter resource grants are enforced through middleware. Internal accounts require an existing Staff row and active employment for sign-in and session authorization. Veterinarian eligibility is an independent Staff flag, with active employment required for veterinarian-specific actions. Internal `Admin*` React components represent shared shelter operations. Middleware checks the current account, canonical role, and ownership from the server.

## Implementation boundaries

- `account-routes.js` composes route validation, origin and CSRF checks, session authentication, and permission middleware. The IP limiter uses the direct socket peer and ignores forwarding headers. Its 15-minute buckets allow 40 auth requests and 8 sensitive mail/token requests per peer. A deployment with multiple processes needs a shared limiter store. A reverse proxy requires an explicitly reviewed trusted-IP setup to avoid treating all clients as one peer.
- `authentication.js` owns registration, sign-in, and token confirmation. Argon2id uses 19 MiB, two passes, and parallelism one. Missing or unusable accounts verify against a decoy hash. Durable account lockout serializes attempts on the User row. Successful login, activation, or password reset clears the account counter. Recovery email requests have a one-minute per-account cooldown.
- `sessions.js` owns cookie and CSRF handling, live session lookup, rotation, refresh, revocation, and expiry. `authorization.js` exposes role, permission, ownership, and veterinarian checks.
- `users.js` owns profile updates, Administrator provisioning and internal management. Admin-group writes and initial provisioning serialize on one transaction advisory lock. Writes affecting role, account status, employment status, or veterinarian eligibility revoke affected sessions. The transaction rejects removal of the last usable Administrator.
- `tokens.js` issues digest-only purpose-scoped links. Resend replaces the unused token of that purpose. A transaction locks the account, consumes the correct unexpired token, changes account state, revokes sessions, and writes the audit event. `account-mail.js` handles rendering and delivery.
- `audit.js` admits known events, fields, and enum or boolean values. Account changes and their audit records commit together. `20261128000000_authentication` keeps the existing table layout, adds lockout history and session creation time, scopes account tokens by purpose, and enforces normalized emails and linked Staff rows.
# Animal catalog API

These routes use the same `/api/v1` prefix, response envelope, validation middleware, cookie sessions, and CSRF header as the account API. Browser writes include cookies, an approved `Origin`, and `X-CSRF-Token`. Catalog responses use `Cache-Control: no-store`.

| Method and path | Access and inputs | Success data |
| --- | --- | --- |
| `GET /animals` | Public. Optional catalog query below. | `200 {items,total,page,limit}` |
| `GET /animals/:animalId` | Public. Positive integer ID for an unarchived, visible animal. | `200 {animal}` |
| `GET /staff/animals` | Staff, Manager, Administrator. Catalog query, plus optional `archived=true` or `archived=false`. Omitting `archived` includes both. | `200 {items,total,page,limit}` |
| `GET /staff/animals/:animalId` | Staff, Manager, Administrator. Includes archived animals. | `200 {animal}` |
| `POST /staff/animals` | Staff, Manager, Administrator. Animal fields below. | `201 {animal}` |
| `PATCH /staff/animals/:animalId` | Staff, Manager, Administrator. Nonempty subset of animal fields. | `200 {animal}` |
| `POST /staff/animals/:animalId/archive` | Staff, Manager, Administrator. `{reason}` (1–500 characters). | `200 {animal}` |
| `POST /staff/animals/:animalId/restore` | Staff, Manager, Administrator. Empty body. | `200 {animal}` |
| `GET /staff/dashboard/animals` | Staff, Manager, Administrator. | `200 {total,available,adopted}` |
| `GET /me/favorites` | Signed in with `favorites:self`. Optional `page` and `limit`. | `200 {items:[{animal,createdAt}],total,page,limit}` |
| `GET /me/favorites/:animalId` | Signed in with `favorites:self`. | `200 {animalId,saved}` |
| `PUT /me/favorites/:animalId` | Signed in with `favorites:self`. Empty body. Animal must be publicly visible. | `200 {animalId,saved:true}` |
| `DELETE /me/favorites/:animalId` | Signed in with `favorites:self`. Empty body. | `200 {animalId,saved:false}` |

List results are ordered by animal ID. `page` defaults to 1 and accepts 1–10,000. `limit` defaults to 24 and accepts 1–100. `q` (up to 100 characters) searches name, species, and breed by case-insensitive substring. `species`, `breed`, and `location` match full values case-insensitively. `gender`, `size`, `status`, `minAge`, and `maxAge` combine with these filters. Age bounds are inclusive whole months. Public `status` defaults to `Available` and also accepts `Reserved` and `Adopted`. Staff filters also accept `Fostered` and `Unavailable`. Archived animals are excluded from public lists, profiles, and saved-animal lists.

Creation requires `name` (up to 100 characters), `species` (50), `age` (nonnegative integer months), `gender` (`Male`, `Female`, `Unknown`), and `admissionDate` (`YYYY-MM-DD`). Optional nullable fields are `breed` (100), `size` (`Small`, `Medium`, `Large`), `description` (2,000), `color` (80), `location` (100, public-facing text), `intakeWeightLb` (0.01–9,999.99, at most two decimal places), and `photoUrl` (absolute HTTP(S), up to 2,048 characters, without embedded credentials). Dates in responses use ISO timestamps. Prisma serializes intake weight as a decimal string.

Public projections include `id`, `name`, `species`, `breed`, `age`, `gender`, `size`, `description`, `color`, `location`, `photoUrl`, and `adoptionStatus`. Staff projections also include `admissionDate`, `intakeWeightLb`, `archivedAt`, and `archiveReason`. Uploads and image hosting are outside this phase.

New animals begin `Available`. `Reserved` represents an approved reservation. `Adopted` represents a completed adoption, and `Pending` is an application status. Profile writes cannot change animal status or archive metadata. Archiving a reserved animal or an animal with a `Reserved` application returns `409 ANIMAL_RESERVED`. Archive and restore use the same animal row lock required by the future adoption workflow, preserve adoption status, and write allowlisted audit events in the transaction. Repeated archive and restore requests preserve the first successful result. Dashboard `total` counts unarchived animals, `available` counts unarchived `Available` animals, and `adopted` includes archived historical adoptions.

Favorites always use the signed-in user's ID. Staff roles inherit `favorites:self` under the existing permission matrix. The React Favorites interface is shown to Adopters. Saving and removing are idempotent. An archived or restricted animal drops out of the saved list. Its preference remains stored and becomes visible again if the animal returns to the public catalog.
## Adoption applications and appointments

All paths in this section are relative to `/api/v1`. Reads require the session cookie. Writes also use the existing browser origin and CSRF checks. Adoption responses are private and use `Cache-Control: no-store`.

| Method and path | Permission | Behavior |
|---|---|---|
| `POST /me/applications` | Active Adopter with `adoption:self` | Submit applicant contact, address, housing, current pets, experience, adoption reason, and confirmed consent for an available animal. |
| `GET /me/applications`, `GET /me/applications/:applicationId` | Active Adopter with `adoption:self` | List or read owned applications with animal name and appointment status. An application owned by someone else returns 404. |
| `POST /me/applications/:applicationId/cancel` | Active Adopter with `adoption:self`, owner only | Cancel an owned pending or approved application with `{ reason }`. |
| `GET /staff/applications`, `GET /staff/applications/:applicationId` | `shelter:operate` | Read applications and applicant snapshots. Filter by `status=Completed` for completed adoption history. |
| `POST /staff/applications/:applicationId/approve`, `/reject`, `/cancel`, `/complete` | `shelter:operate` | Apply a lifecycle transition. Reject and cancel require `{ reason }`. |
| `GET /staff/dashboard/applications` | `shelter:operate` | Persistent total and counts for each application status. |
| `GET /staff/adoption-appointments` | `shelter:operate` | Read adoption appointments with assigned employee, notes, and outcomes. |
| `GET /staff/adoption-appointments/employees` | `shelter:operate` | Get IDs and names of active Staff, Managers, and Administrators for assignment. |
| `POST /staff/adoption-appointments` | `shelter:operate` | Schedule an appointment with `applicationId`, `animalId`, `staffId`, `appointmentType`, an ISO timestamp `appointmentDate` with offset, and optional `notes`. |
| `PATCH /staff/adoption-appointments/:appointmentId` | `shelter:operate` | Send an `action` of `reschedule` with date and Staff ID, `note` with notes or null, `cancel` with reason, or `complete` with outcome. |

Application lists accept `page`, `limit`, `animalId`, and `status`. Appointment lists also accept `applicationId`. Appointment types are Meet and Greet, Adoption Interview, and Adoption Pickup. Owners see appointment time, type and status. Staff views also show assignment, notes and outcome. Applicant details are excluded from public animal responses.

Invalid input returns 400, forbidden access returns 403, and invalid transitions or competing reservation attempts return 409. The [backend README](../../README.md#adoption-reservation-workflow) describes the lifecycle, audit behavior, and database migration.

## Volunteer management

All endpoints use the `/api/v1` prefix. Self-service requires an active Adopter session. Management requires an active Manager or Administrator session and Staff record. All writes use the approved browser origin and session-bound CSRF token. Responses use `Cache-Control: no-store`.

| Method and path | Access | Input and result |
|---|---|---|
| `GET /volunteer-opportunities` | Public | Future published shifts with available capacity. Includes title, description, duties, location, time, special instructions, and remaining places. |
| `GET /me/volunteer-applications` | Adopter | Owned application history. Optional `status`. |
| `POST /me/volunteer-applications` | Adopter | Create an application. Returns `201 {application}`. |
| `POST /me/volunteer-applications/:id/withdraw` | Adopter, owner | Withdraw a pending application. Returns `{application}`. |
| `GET /me/volunteer-assignments` | Adopter | Owned schedule and history, including after enrollment revocation. Optional `status`. |
| `POST /me/volunteer-assignments/:id/cancel` | Adopter, owner | Cancel an upcoming scheduled assignment with `{reason}`. Returns `{assignment}`. |
| `GET /staff/volunteer-applications` | Management | Application history. Optional `status` or `eligible=true` for current active approved Adopters. |
| `POST /staff/volunteer-applications/:id/approve` | Management | Approve a pending application from an active Adopter. |
| `POST /staff/volunteer-applications/:id/reject` | Management | Reject a pending application with `{reason}`. |
| `POST /staff/volunteer-applications/:id/revoke` | Management | Revoke approved enrollment with `{reason}` and cancel affected future assignments. |
| `GET /staff/volunteer-opportunities` | Management | Management listing including drafts and scheduled assignment counts. Optional `status` and `upcoming=true`. |
| `POST /staff/volunteer-opportunities` | Management | Create a draft. Returns `201 {opportunity}`. |
| `PATCH /staff/volunteer-opportunities/:id` | Management | Edit a nonempty subset of opportunity fields. Returns `{opportunity}`. |
| `POST /staff/volunteer-opportunities/:id/publish` | Management | Publish a draft. |
| `POST /staff/volunteer-opportunities/:id/close` | Management | Close a published shift to new assignments. |
| `POST /staff/volunteer-opportunities/:id/cancel` | Management | Cancel a draft, published, or closed shift with `{reason}` and cancel affected future assignments. |
| `GET /staff/volunteer-assignments` | Management | Assignment history with volunteer and shift references. Optional `status`, `userId`, and `opportunityId`. |
| `POST /staff/volunteer-assignments` | Management | Schedule with `{userId, opportunityId}`. Returns `201 {assignment}`. |
| `POST /staff/volunteer-assignments/:id/cancel` | Management | Cancel a scheduled assignment with `{reason}`. |
| `POST /staff/volunteer-assignments/:id/complete` | Management | Complete a scheduled assignment at or after shift end. |

All lists return `{items,page,limit,total}`. Page defaults to 1 and accepts 1–10,000. Limit defaults to 25 and accepts 1–100. Transitions return the updated record under `application`, `opportunity`, or `assignment`. Reject, revoke, and cancel reasons accept 1–500 characters.

The owned application list also returns `eligibility: {canApply, reapplyAt}` across all history, independent of pagination and status filters. `reapplyAt` is an ISO timestamp during a revocation waiting period and otherwise `null`. Rejected and withdrawn applicants can reapply immediately. For revoked applicants, the first allowed instant is 30 elapsed days after the most recent `revokedAt`. A premature submission returns `409 VOLUNTEER_REAPPLICATION_WAIT` with the eligibility timestamp in the message.

Application submissions use `phone`, `availability`, `interests`, `reason`, `policyAgreed: true`, and optional `experience` and `additionalInformation`. The API takes the applicant name, email, and user ID from the authenticated account. Opportunity fields are `title`, `description`, `duties`, `location`, `startsAtLocal`, `endsAtLocal`, positive integer `capacity`, and optional nullable `specialInstructions`. Time input uses Central wall-clock values such as `2030-07-12T22:00` and `2030-07-13T02:00`. Responses return `startsAt` and `endsAt` as ISO 8601 instants.

Validation errors return 400, account access failures return 401 or 403, and missing or unowned records return 404. Invalid transitions, duplicate open applications, ineligible assignment targets, full shifts, and overlaps return 409. Audit events identify the action, record, and authenticated actor or system. Application answers and free-text decision reasons stay in the private tables.

Management changes recheck actor access under the existing account lock. Scheduling then locks the Adopter and opportunity before rechecking constraints. Cascades lock affected assignment rows in ID order and share the transaction of the triggering change. The database hook covers Adopter account status and role changes while the existing internal account routes retain their employee scope.

## Shelter contact inquiries

| Method and path | Access | Result |
| --- | --- | --- |
| `POST /api/v1/inquiries` | Public with origin and CSRF checks. Eight attempts per 15 minutes per client address. | Accepts `name`, `email`, `message`, and optional `animalId` for a publicly visible animal. Returns HTTP 201 after storing the inquiry. |
| `GET /api/v1/staff/inquiries` | Active Staff, Managers, and Administrators. | Lists newest inquiries first with `page` and `limit`. Includes sender contact details, message, submitted time, and the linked animal when applicable. |

The inbox is read-only and responses use `Cache-Control: no-store`. Archiving an animal preserves its existing inquiries and prevents new submissions about that animal.

## Medical records and health summaries

Routes use the `/api/v1` prefix. Protected operations require an active Staff, Manager, or Administrator account with active employment. Writes require the existing browser origin and CSRF token. The Administrator-only account API owns veterinarian eligibility.

| Method and path | Access | Behavior |
|---|---|---|
| `GET /staff/medical-records` | Internal | Paged clinical history, including archived animals. Filters include `animalId`, `veterinarianId`, `recordType`, inclusive `from` and `to` dates, and `q` for animal name. |
| `GET /staff/animals/:animalId/medical-records` | Internal | Scoped history, including for an archived animal. Supports veterinarian, type, and date filters. |
| `POST /staff/animals/:animalId/medical-records` | Internal | Create a record on behalf of the eligible veterinarian. Returns `201 {record}`. |
| `GET /staff/medical-records/veterinarians` | Internal | Paged lookup of eligible veterinarians with active accounts and employment. `q` filters by name. Items expose Staff ID and full name. |
| `GET /staff/animals/:animalId/health-summary` | Internal | Returns `{summary,version}`, including for archived animals. |
| `PATCH /staff/animals/:animalId/health-summary` | Internal | Patch one or more approved fields using the last-read integer `version`. Returns `{summary,version}`. |
| `GET /animals/:animalId/health-summary` | Public | Returns only `{summary}` for animals visible in the existing catalog. |

Lists return `{items,total,page,limit}` with a default limit of 24 and a maximum of 100. Clinical history sorts by examination date and record ID, newest first. Records expose the clinical fields and limited animal and veterinarian references. Historical clinicians remain attached to their records after losing eligibility.

Creation requires a numeric Staff `veterinarianId`, `examinationDate` in `YYYY-MM-DD`, and `recordType`. The supported types are `Checkup`, `Vaccination`, `Medication`, `Treatment`, `Surgery`, and `Other`. Vaccination and Medication require their corresponding details. Treatment and Surgery require treatment details. Checkup requires diagnosis, treatment, or notes. Other requires at least one clinical detail. The optional fields are `diagnosis`, `vaccinationDetails`, `medicationDetails`, `treatmentDetails`, `notes`, and `nextDueDate`. Text is trimmed and limited to 2,000 characters. An examination date cannot be after the shelter’s current Central calendar date, and a due date cannot precede the examination date.

The public allowlist is `vaccinationStatus` (`Unknown`, `UpToDate`, `NotUpToDate`), `spayNeuterStatus` (`Unknown`, `Spayed`, `Neutered`, `Intact`), and `generalHealthSummary`, `dietaryRequirements`, `behavioralSummary`, and `specialCareRequirements`. The four text fields accept trimmed text up to 2,000 characters or `null` to clear. The public endpoint omits the version, clinical data, and clinician references. Staff provide the summary text independently of medical record creation.

Writes take the same animal lock used by archival and coordinate with account administration before taking shared account and Staff row locks. They recheck session and veterinarian eligibility before writing. Record creation and changed summaries are audited in the same transaction using the employee’s account ID, with no clinical or summary text in audit details. Stale versions return `409 HEALTH_SUMMARY_STALE`. Archived writes and ineligible veterinarians return `409 ANIMAL_ARCHIVED` and `409 VETERINARIAN_INELIGIBLE` respectively.
