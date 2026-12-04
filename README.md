# Animal Shelter Management System

**CSC 448 final submission · Team 15 · Nehemias Alas and Widler Noel**

The Animal Shelter Management System (ASMS) connects adopters and volunteers with a shelter and gives employees one place to manage animals, adoption applications and appointments, volunteer assignments, clinical records, and inquiries. The public site shows adoption listings and approved animal health summaries. Clinical records and inquiry messages are restricted to authorized employees.

**[Live academic deployment](https://asms-csc448.duckdns.org/)**

The deployment is temporary and will be available until one week after grading.

## Stack and prerequisites

- React and Vite for the browser application.
- Node.js and Express for the API, Prisma for database access, and PostgreSQL 17 in Docker Compose.
- Node's test runner and Playwright for automated checks. Mailpit captures local password recovery and employee activation emails.

Install Git, Node.js **22.12 or later in the 22.x line, or 24.x**, with npm, and Docker with the Compose v2-compatible `docker compose` command. Use Docker Desktop with Linux containers on Windows, Docker Desktop on macOS, or Docker Engine with the Compose plugin on Linux. Start Docker before running the database commands.

Windows examples use PowerShell and `npm.cmd` or `npx.cmd`. macOS and Linux examples use a POSIX-compatible shell and `npm` or `npx`.

## Local setup

### 1. Get the submission branch and install dependencies

Run these commands in the directory where you want the checkout. If you already have the submission branch checked out, start with the dependency commands from the repository root.

```text
git clone --branch feature/backend-development https://github.com/g3nehemias/animalShelterWebsite.git
cd animalShelterWebsite
```

**Windows PowerShell**

```powershell
npm.cmd --prefix backend ci
npm.cmd --prefix frontend ci
if (-not (Test-Path backend/.env)) { Copy-Item backend/.env.example backend/.env }
```

**macOS or Linux**

```sh
npm --prefix backend ci
npm --prefix frontend ci
test -f backend/.env || cp backend/.env.example backend/.env
```

### 2. Configure the local environment

Edit your local `backend/.env` using [backend/.env.example](backend/.env.example) as the template. Keep the file out of version control.

| Setting | Local configuration |
| --- | --- |
| `POSTGRES_DB`, `POSTGRES_USER`, `POSTGRES_PASSWORD` | Keep the template's local database and user for the standard setup. Replace the password placeholder with a password you choose and keep the literal value single-quoted in the file. |
| `POSTGRES_PORT`, `DATABASE_URL` | Use the same host port, database, user, and password in the URL as in the separate settings. Use `127.0.0.1`, the `public` schema, and the URL-encoded form of your password. The template uses port `5432`. If it is occupied, change both the port setting and the URL together before starting Compose. |
| `SESSION_SECRET` | Generate a fresh local 64-character hexadecimal value with the command below and put it in your local file. |
| `HOST`, `PORT` | Keep `127.0.0.1` and `3000` for the standard Vite proxy. |
| `APP_PUBLIC_URL`, `CORS_ALLOWED_ORIGINS` | Use `http://localhost:5174` for the app URL and include that exact origin in the allowed origins. Open the frontend with the same hostname used in the app URL. |
| `MAIL_MODE`, `MAIL_CAPTURE_PORT` | Keep `local` and `1025` when using the Mailpit setup below. |

```text
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

### 3. Start PostgreSQL, apply migrations, and generate Prisma Client

Run one of the blocks below from the repository root. Compose starts the `postgres` service from [backend/compose.yaml](backend/compose.yaml), binds it to IPv4 loopback, and keeps database files in a named volume. Confirm the target reported by `db:verify` before running the migration command. For a database you already use, back it up and review the pending migrations first.

**Windows PowerShell**

```powershell
cd backend
docker compose up -d --wait postgres
npm.cmd run db:verify
npx.cmd --no-install prisma migrate deploy
npx.cmd --no-install prisma migrate status
npm.cmd run prisma:generate
```

**macOS or Linux**

```sh
cd backend
docker compose up -d --wait postgres
npm run db:verify
npx --no-install prisma migrate deploy
npx --no-install prisma migrate status
npm run prisma:generate
```

Stop if a command fails. If the verifier reports an inherited database setting that differs from `backend/.env`, unset that variable in the current shell and retry. To stop PostgreSQL and retain its data, run `docker compose stop postgres` from `backend/`.

### 4. Initialize the first Administrator

From `backend/`, run **`npm.cmd run admin:initialize`** on Windows or **`npm run admin:initialize`** on macOS or Linux. Use an interactive terminal. Enter a first and last name, email, phone number, and a 12–128-character password. The password and confirmation are hidden. The command refuses to create a second initial Administrator.

### 5. Start local email capture

For employee activation, password recovery, and the live browser tests, start Mailpit. This command works on Windows, macOS, and Linux. Reuse a running local Mailpit if one is already available on the same ports. If the named container exists and is stopped, run `docker start asms-mailpit`.

```text
docker run -d --name asms-mailpit -p 127.0.0.1:1025:1025 -p 127.0.0.1:8025:8025 docker.io/axllent/mailpit
```

Open [the Mailpit inbox](http://127.0.0.1:8025/) for the activation and password reset links. Mailpit is a separate local service from the repository's PostgreSQL Compose file. [Mailpit Docker documentation](https://mailpit.axllent.org/docs/install/docker/)

### 6. Start the API and frontend

Use two terminals. In the first, run the command from `backend/`. In the second, run the command from `frontend/`.

| Terminal | Windows PowerShell | macOS or Linux |
| --- | --- | --- |
| API | `npm.cmd run dev` | `npm run dev` |
| Frontend | `npm.cmd run dev` | `npm run dev` |

Vite proxies `/api` to the local backend. A fresh database may show an empty catalog until an employee adds animals.

| Page or service | Local URL |
| --- | --- |
| Public home | [http://localhost:5174/home](http://localhost:5174/home) |
| Browse animals | [http://localhost:5174/animals](http://localhost:5174/animals) |
| Sign in and registration | [Sign in](http://localhost:5174/login) · [Register](http://localhost:5174/register) |
| Shelter contact | [http://localhost:5174/contact](http://localhost:5174/contact) |
| API liveness and database readiness | [Health](http://127.0.0.1:3000/api/v1/health) · [Readiness](http://127.0.0.1:3000/api/v1/ready) |
| Local email inbox | [http://127.0.0.1:8025/](http://127.0.0.1:8025/) |

## Using the application

| Role | Where to start |
| --- | --- |
| Guest | Open **Browse Animals** to search and filter listings, view profiles and public health summaries, or select **Ask about** for an animal-specific inquiry. Use **Contact** for general inquiries and **Volunteer** to see available public opportunities. |
| Adopter | Register and sign in to edit **My Account**, save **Favorites**, and apply from an available animal's profile. Use **My Applications** to track decisions and adoption appointments. Use **Volunteer Application** and **My Volunteer Schedule** for volunteer enrollment and assignments. |
| Staff | Use **Animal Management** to add, edit, archive, or restore animals and to update public health summaries from a profile's **Overview**. Use **Applications** to review adoption requests, **Appointments** for adoption appointments, **Medical Records** for private clinical entry and history, and **Inquiries** to read submissions. Clinical entry requires selection of an eligible veterinarian. |
| Manager | Has Staff access and can use **Volunteer Management** to review enrollment, manage opportunities, and assign volunteers. |
| Administrator | Has Manager access and can use **User Management** to provision and manage employee accounts, resend activation emails, and qualify eligible employees as veterinarians. New employees activate through the emailed link. |

## Automated tests

Install the Playwright browser after installing frontend dependencies. From `frontend/`, use the command for your platform.

| Platform | Browser installation |
| --- | --- |
| Windows | `npx.cmd --no-install playwright install chromium` |
| macOS | `npx --no-install playwright install chromium` |
| Supported Linux distributions | `npx --no-install playwright install --with-deps chromium` |

The Linux command also installs system dependencies and may require administrator access. See [Playwright's browser installation guide](https://playwright.dev/docs/browsers).

| Directory | Check | Windows PowerShell | macOS or Linux |
| --- | --- | --- | --- |
| `backend/` | Syntax, Prisma schema, and backend unit tests | `npm.cmd run check` | `npm run check` |
| `backend/` | Isolated PostgreSQL integration tests | `npm.cmd run test:integration` | `npm run test:integration` |
| `frontend/` | Frontend unit and API-mocked Playwright tests | `npm.cmd test` | `npm test` |
| `frontend/` | Live browser tests with PostgreSQL and Mailpit | `npm.cmd run test:live` | `npm run test:live` |
| `frontend/` | Production build | `npm.cmd run build` | `npm run build` |
| `frontend/` | ESLint | `npm.cmd run lint` | `npm run lint` |

The API-mocked Playwright suite starts Vite on port `4174` by default. The PostgreSQL and live browser suites require the running local Compose project `asms`, its `postgres:17` service, the local database named `asms`, and a PostgreSQL role that can create databases. Use a supported local Docker context and generate Prisma Client before running integration tests. The live suite also expects an initialized local Administrator and Mailpit. The runners create, migrate, and remove their own disposable databases. Use the local setup for these checks and leave the academic deployment out of the test targets.

## Known limitations and deferred features

- The **Appointments** screens handle adoption appointments. Veterinary appointment scheduling and separate follow-up care, weight, feeding, and behavioral record workflows are deferred.
- The **Staff Schedule** and **Inventory** screens are demonstrations without persistent business workflows. Animal photos use URLs supplied by staff. File upload and hosting are deferred.
- Adoption decisions and status are available in **My Applications**. Outbound adoption notifications and appointment reminders are deferred. Local email capture supports employee activation and password recovery.
- The contact page shows demonstration contact details. Submissions persist in a read-only staff inbox. Automated replies and inquiry status management are deferred.
- Verified email-address changes, full accessibility and cross-browser acceptance, and production load and recovery testing remain outside the documented verification.

See the [backend guide](backend/README.md), [frontend guide](frontend/README.md), [API reference](backend/src/modules/README.md), and [requirements traceability matrix](backend/REQUIREMENTS.md) for more detail.
