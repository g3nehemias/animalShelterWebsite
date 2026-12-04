# ASMS frontend

The React frontend uses the [ASMS account API](../backend/src/modules/README.md). Run the frontend commands from `frontend/` with Node.js 22.12+ or Node.js 24.x.

## Local development

```powershell
npm.cmd ci
npm.cmd run dev
```

Open `http://localhost:5174`. Vite forwards `/api` to `http://127.0.0.1:3000` and preserves the browser's `Origin` header. On the backend, include `http://localhost:5174` in `CORS_ALLOWED_ORIGINS` and use `APP_PUBLIC_URL=http://localhost:5174` for recovery and activation links. Keep `MAIL_MODE=local` and point `MAIL_CAPTURE_PORT` at the existing Mailpit SMTP listener. Mailpit's browser inbox is at `http://localhost:8025` in the current setup. See the [backend setup](../backend/README.md).

To target a different same-site API, set `VITE_API_BASE_URL` to the full API base including `/api/v1`, for example `http://localhost:3001/api/v1`. Keep the browser host and API host consistent so the browser can send `SameSite=Lax` cookies. Production hosting can serve the UI and API from one HTTPS origin by forwarding `/api` to the backend and serving `index.html` for client page paths, including `/reset-password` and `/activate-account`.

## Automated checks

```powershell
npx.cmd playwright install chromium
npm.cmd test
npm.cmd run build
```

For an existing Microsoft Edge installation, set `$env:ASMS_TEST_BROWSER_CHANNEL = 'msedge'` before running `npm.cmd test` to use it in place of Chromium. Playwright starts Vite on port `4174` and intercepts API calls with in-memory test fixtures. Set `ASMS_TEST_BROWSER_PORT` to an available port if the default port is in use. Backend database and mail behavior are covered by the [isolated PostgreSQL suite](../backend/README.md#postgresql-integration-tests).

### Live authentication checks

With the backend dependencies and Prisma client installed, start the existing local PostgreSQL container and Mailpit. The suite uses the backend's configured `MAIL_CAPTURE_PORT` and Mailpit's HTTP API at `http://127.0.0.1:8025`. From `frontend/` run:

```powershell
$env:ASMS_TEST_BROWSER_CHANNEL = 'msedge' # Omit if using Playwright Chromium
npm.cmd run test:live
```

The live suite uses the verified backend integration runner to create and migrate a disposable database. It generates its own Administrator credentials and launches the real account API and Vite on assigned loopback ports. Playwright makes real account requests through Vite and opens links delivered to Mailpit. The suite compares read-only primary database fingerprints before and after the run, stops its own listeners, and verifies removal of its database and messages.

### Phase 3 catalog checks

Open `http://localhost:5174/animals` to browse without signing in. Search by name, species, or breed and combine the filters. Public profiles also support direct links at `/animals/:id`. Adopters can save or remove a favorite from the profile and revisit it from **Favorites** after signing out, signing in, or refreshing.

Staff, Managers, and Administrators use **Animal Management** to create and edit profiles, confirm archiving with a reason, view archived records, and restore them. New records are available by default. Reservation and adoption status come from the adoption lifecycle. The dashboard loads animal counts from the API and shows the count of pending adoption applications from the API.

`npm.cmd run test:live` also verifies catalog writes, anonymous filtering and profiles, adoption-form return navigation, persistent favorites, archive visibility, and dashboard counts in the disposable database. For a manual check, follow the [approved migration steps](../backend/README.md#applying-the-phase-3-migration-to-development-after-approval), open the public catalog, and sign in to check the role-specific screens. Use the isolated suite for account and catalog writes during verification.

### Phase 4 adoption checks

Adopters apply from an available animal's profile. The form starts with their saved contact details and asks for housing, pet experience, an adoption reason, and consent. **Back to Animal Details** and **Cancel** reopen the selected animal. **My Applications** shows persisted status, decision reasons, adoption dates, and appointment details. It allows cancellation with a reason for pending or approved applications.

Staff, Managers, and Administrators review applications from **Applications** and the animal profile. Approving an application displays **Approved** and reserves the animal. Completion records the adoption under the animal's **Adoption History** tab. Both staff and applicant views retain the animal's name after archiving. **Appointments** manages persisted adoption appointments and their assigned employees, notes, and outcomes. The appointment list and animal profile share the same scheduling controls.

The shared appointment UI manages adoption appointments. Veterinary scheduling, outbound application notifications, and appointment reminders remain pending.

The live suite tests form submission and tracking through a browser reload, employee approval, appointment scheduling and updates, adoption completion, and historical names after archiving. It exercises the real API against a disposable database and compares the primary database's read-only fingerprints before and after. To activate Phase 4 locally after approval, follow the [Phase 4 migration steps](../backend/README.md#applying-the-phase-4-migration-to-development-after-approval).

### Phase 5 volunteer checks

**Volunteer** is available to visitors and lists upcoming published shifts with open places. Active Adopters can open **Volunteer Application** to apply, view their application history and decisions, or withdraw a pending application. After revocation, the page shows the Central Time eligibility date and offers **Refresh Eligibility** to check again once the 30-day wait has elapsed. **My Volunteer Schedule** shows their own upcoming assignments and history, including after enrollment revocation, and accepts cancellation with a reason before a shift starts.

Managers and Administrators use **Volunteer Management** from the internal dashboard. **Applications** is for enrollment review. **Opportunities** creates, edits, publishes, closes, and cancels one-time shifts. **Assignments** schedules eligible volunteers, cancels with a reason, and records completion after the shift ends. Volunteer scheduling has its own page, separate from **Staff Schedule**.

All shift entry and display use Central Time. Enter the next calendar date for an overnight end. If a local time is missing or repeated at a daylight saving transition, the form displays the API validation message and lets the manager pick a different time.

For a manual workflow, use separate browser contexts for a guest, an Adopter, and a Manager or Administrator against a disposable deployment. Submit and approve an application, create a draft, verify that only management sees it, then publish and assign the volunteer. Verify the volunteer's schedule and the available-place count. Cancel the assignment before the shift starts and confirm the public opening and cancelled history. Set one browser to another timezone and verify that the shift still displays Central Time. The live suite exercises that flow through the configured backend, including enrollment revocation after reassignment. See the [Phase 5 migration steps](../backend/README.md#applying-the-phase-5-migration-to-development-after-approval).

### Phase 6B medical records and public health summaries

Active Staff, Managers, and Administrators can open **Medical Records** for shelter-wide history or open an animal's **Medical Records** tab. Search shelter-wide records by animal name and combine record type, veterinarian ID, and inclusive examination date filters. The server paginates both histories. Veterinarian IDs on historical entries remain available for filtering after the veterinarian becomes ineligible.

To enter a record, select an active animal and an eligible veterinarian, choose the record type, and enter the Central Time examination date and clinical details. The form explains when no veterinarian is eligible. Administrators continue to manage the veterinarian qualification under **User Management**. Archived animals keep their medical history and summary in the staff profile.

The staff animal profile's **Overview** contains **Public Health Summary**. Staff can edit vaccination status, spay/neuter status, general health summary, dietary requirements, behavioral summary, and special care requirements. The public profile displays those fields and uses **Unknown** or **Not recorded** for missing values. If a concurrent save makes the form stale, the editor discards the stale draft, reloads the current summary, and asks staff to review it before starting a fresh edit.

For a manual workflow, use a disposable deployment with separate employee and guest browser contexts. Verify the empty veterinarian state before qualifying an employee as an Administrator. Create a clinical record as an active employee, reload the profile, and find the same record with global filters. Edit the public summary in two employee contexts and save one first. Confirm the other sees the conflict and the saved summary. Check the six public fields in the guest context and verify that private medical routes require sign-in. Archive the fixture animal and confirm the staff history remains readable while the public profile is unavailable.

The live suite exercises medical routes through the real frontend and a disposable PostgreSQL database. It verifies teardown and compares read-only development table and sequence fingerprints.

### PA2-8 shelter contact and inquiries

Open **Contact** from public navigation for general inquiries, or select **Ask about** on a public animal profile to open the same form for that animal. The contact page labels its phone, email, and hours as demonstration information. Active employees can review stored submissions in **Inquiries**. This workflow stores messages for staff review.

For a submission demo, apply the contact-inquiry migration to a verified disposable database, regenerate Prisma Client, and start the current API. Submit one inquiry from each entry point and verify that both appear in the staff inbox. Check that a signed-out visitor or Adopter cannot open the inbox.

## Manual browser checks with Mailpit

Run account-changing checks against a disposable local backend and database. Set up a separate checkout with its own backend `.env`, a dedicated PostgreSQL host port, and a distinct Compose project. Run `docker compose -p asms-browser up -d postgres` in that checkout and verify the disposable target with `npm.cmd run db:verify` before applying migrations or initializing a test Administrator. Use backend port `3001` if the primary server is on `3000`, keep `MAIL_MODE=local`, and point this frontend at the disposable API with `$env:VITE_API_BASE_URL = 'http://localhost:3001/api/v1'` before starting Vite.

1. Open `/account` in a fresh browser context and verify that it asks you to sign in. Register an Adopter with a test address such as `adopter@example.invalid`, try an incorrect password, then sign in. Open **Account**, edit contact or address fields, refresh to verify the saved values, and log out. Check that `/account` requires sign-in again.
2. Select **Forgot password?** and request a link for the test Adopter. Verify the generic confirmation. Open the captured message in Mailpit and follow its link. Verify the fragment disappears from the address bar, set a new password, and sign in with it. Reopening the original link should produce an invalid or expired token response on submission.
3. Sign in as the test Administrator and open **User Management**. Create a Staff account and a Manager account with test addresses. Check the pending activation status, use **Resend Activation**, and activate through the newest Mailpit message. Refresh the list to verify the account is active. Edit a position or employment status and verify the saved value after refresh.
4. Use separate browser contexts to check the Staff and Manager dashboards. Both should show shelter operations, only the Manager should see **Staff Schedule**, and direct visits to `/admin-users` should show **Access denied**. Check that the Administrator can open that page.
5. Stop the disposable API temporarily. Verify the frontend shows an error on session restoration or submission. Restart it and use **Retry session check** or retry the failed action.
