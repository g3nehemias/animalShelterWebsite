# Authentication and account module boundaries

Pass the shared Prisma Client to feature modules at composition time. Use the shared HTTP validation and response helpers in routes. Keep transaction boundaries in services so HTTP requests and provisioning commands can share business rules.

| Planned module | Responsibility and approved behavior |
| --- | --- |
| `auth/` | Register Adopters server-side, verify 12–128 character passwords with Argon2id, and apply IP rate limits. Restrict the account for 15 minutes after five failed login attempts within 15 minutes. Handle counters atomically and provide generic login failures. |
| `sessions/` | Store a digest of each random opaque session ID in PostgreSQL. Rotate the identifier at login, enforce 30 minutes of inactivity and a 24-hour absolute lifetime, and revoke sessions on logout, password reset, role change, or deactivation. Use HttpOnly cookies with SameSite=Lax and Secure in production. Implement CSRF checks on state-changing requests. |
| `authorization/` | Enforce `Adopter`, `Staff`, `Manager`, and `Administrator` permissions at the API and apply ownership checks. Require a linked Staff row for every internal account. Evaluate veterinarian eligibility independently of account role. |
| `users/` | Own profile updates and Administrator-controlled employee provisioning. Provide a local command for secure first-Administrator provisioning without accepting a password as a command-line argument. Create the User and required Staff row atomically. |
| `password-recovery/` | Generate random reset tokens, store only their digests, and use the existing 30-minute expiry. Return a generic request response. Atomically consume the token once, change the password, and revoke existing sessions. Deliver reset instructions through configured SMTP. |
| `audit/` | Record significant actions with actor, entity, and time in the same transaction as the change. Allowlist change fields. Exclude password hashes, credentials, cookies, session identifiers, and reset tokens. |

## Schema decisions for approval

- Add an explicit creation timestamp to sessions for the absolute lifetime, with a policy for existing rows. The current table has `lastActivityAt` and JSON data. An explicit column makes expiry queryable and easier to verify.
- Choose durable account lockout storage that can enforce both 15-minute windows across processes. One option is indexed failed-attempt timestamps by user plus a restriction deadline, with updates serialized per account. The current schema has no dedicated storage for this policy. Choose an IP limiter store when the deployment topology is known.
- Enforce the linked Staff rule transactionally during provisioning and role changes. The existing unique foreign key limits a user to one Staff row. Review whether to enforce the internal-role requirement at the database level as well.
