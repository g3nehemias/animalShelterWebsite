import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { createDatabase } from '../src/database.js';
import { hashPassword } from '../src/modules/passwords.js';
import { digest, issueAccountToken, minute, resetPurpose } from '../src/modules/tokens.js';
import { serve } from './authentication.js';

const selfApplications = '/me/volunteer-applications';
const selfAssignments = '/me/volunteer-assignments';
const applications = '/staff/volunteer-applications';
const opportunities = '/staff/volunteer-opportunities';
const assignments = '/staff/volunteer-assignments';
const publicOpportunities = '/volunteer-opportunities';
const application = { phone: '555-123-4567', availability: 'Evenings', interests: 'Care',
  reason: 'Private application explanation', policyAgreed: true };
const reason = { reason: 'Private decision rationale' };
const at = (day, time) => `2037-01-${String(day).padStart(2, '0')}T${time}`;

export function registerVolunteerTests(isolated) {
  test('Phase 5 volunteer REST workflows against isolated PostgreSQL', async (context) => {
    const database = createDatabase(isolated.runtimeConfiguration);
    context.after(() => database.close());
    const db = database.client;
    const now = Date.parse('2037-01-01T00:00:00.000Z');
    const { browser, advance } = await serve(context, database, now);
    const password = 'volunteer fixture test phrase';
    const passwordHash = await hashPassword(password);
    const guest = browser();
    async function newUser(label, role = 'Adopter', accountStatus = 'Active') {
      const user = await db.user.create({ data: {
        firstName: 'Volunteer', lastName: label, email: `phase5-${label}@example.invalid`,
        accountStatus, passwordHash, role,
        ...(role !== 'Adopter' && { staff: { create: { position: role, employmentStatus: 'Active' } } })
      }, include: { staff: true } });
      const client = browser();
      assert.equal((await client.login(user.email, password)).status, accountStatus === 'Active' ? 200 : 401);
      return { client, user };
    }
    function checked(response, expected = 200) {
      assert.equal(response.status, expected, response.body.error?.message);
      return response.body.data;
    }
    const { client: owner, user } = await newUser('owner');
    const { client: another, user: other } = await newUser('other');
    const { user: unapprovedUser } = await newUser('unapproved');
    const { client: inactive } = await newUser('inactive', 'Adopter', 'Inactive');
    const { client: staff } = await newUser('employee', 'Staff');
    const { client: manager, user: managerUser } = await newUser('manager', 'Manager');
    // Use distinct management account locks in concurrent scheduling tests.
    const { client: scheduler } = await newUser('scheduler', 'Administrator');
    const submit = async (client) => checked(await client.write(selfApplications, application), 201).application;
    const review = (id, operation, body, client = manager) => client.write(`${applications}/${id}/${operation}`, body);
    const readPublic = async (query = '') => checked(await guest.request('GET', publicOpportunities + query));
    const changeShift = (shift, operation, body, client = manager) => client.write(`${opportunities}/${shift.id}/${operation}`, body);
    async function draft(title, startsAtLocal, endsAtLocal, capacity = 1) {
      return checked(await manager.write(opportunities, {
        title, startsAtLocal, endsAtLocal, capacity, description: 'Help at the shelter', duties: 'Set up supplies', location: 'Shelter'
      }), 201).opportunity;
    }
    async function published(...args) {
      const shift = await draft(...args);
      return checked(await changeShift(shift, 'publish')).opportunity;
    }
    const assign = (target, shift, client = manager) => client.write(assignments, { userId: target.id, opportunityId: shift.id });
    const transition = (path, item, operation, body, client = manager) => client.write(`${path}/${item.id}/${operation}`, body);
    const assigned = async (target, shift) => checked(await assign(target, shift), 201).assignment;
    const statuses = (results) => results.map(({ status }) => status).sort();
    const scheduledAudits = () => db.auditLog.count({ where: { action: 'VOLUNTEER_ASSIGNMENT_SCHEDULED' } });
    async function assertCutoffRejection(response, shift, auditCount) {
      assert.equal(response.status, 409);
      assert.equal(response.body.error.code, 'VOLUNTEER_CONFLICT');
      assert.match(response.body.error.message, /has not started/);
      assert.equal(await db.volunteerAssignment.count({ where: { opportunityId: shift.id } }), 0);
      const { capacity, _count } = await db.volunteerOpportunity.findUniqueOrThrow({
        where: { id: shift.id },
        select: { capacity: true, _count: { select: { assignments: { where: { status: 'Scheduled' } } } } }
      });
      assert.equal(capacity - _count.assignments, shift.capacity);
      assert.equal(await scheduledAudits(), auditCount);
    }
    let approved;
    let approvedOther;

    await context.test('enforces role permissions, session identity, CSRF, and ownership', async () => {
      for (const path of [applications, opportunities, assignments]) {
        assert.equal((await guest.request('GET', path)).status, 401);
        assert.equal((await owner.request('GET', path)).status, 403);
        assert.equal((await staff.request('GET', path)).status, 403);
        checked(await manager.request('GET', path));
        checked(await scheduler.request('GET', path));
      }
      const allowedOrigin = { Origin: 'http://localhost:5173' };
      assert.equal((await manager.request('POST', opportunities, {}, allowedOrigin)).body.error.code, 'CSRF_INVALID');
      assert.equal((await owner.request('POST', selfApplications, application, allowedOrigin)).body.error.code, 'CSRF_INVALID');
      assert.equal((await staff.write(selfApplications, application)).status, 403);
      assert.equal((await inactive.write(selfApplications, application)).status, 401);
      assert.equal((await owner.write(selfApplications, { ...application, applicantEmail: other.email })).status, 400);
      assert.equal((await owner.write(selfApplications, { ...application, policyAgreed: false })).status, 400);
      assert.equal((await owner.write(selfAssignments, { opportunityId: 1 })).status, 404);
      assert.equal((await owner.request('GET', `${selfAssignments}?userId=${other.id}`)).status, 400);
    });

    await context.test('serializes duplicate applications, preserves identity snapshots and allows immediate reapplication', async () => {
      const attempts = await Promise.all([owner.write(selfApplications, application), owner.write(selfApplications, application)]);
      assert.deepEqual(statuses(attempts), [201, 409]);
      const first = checked(attempts.find(({ status }) => status === 201), 201).application;
      assert.equal(first.applicantName, user.fullName);
      assert.equal(first.applicantEmail, user.email);
      assert.equal(first.userId, user.id);
      assert.equal(first.policyAgreedAt, new Date(now).toISOString());
      assert.equal((await transition(selfApplications, first, 'withdraw', undefined, another)).status, 404);
      assert.equal((await review(first.id, 'approve', undefined, staff)).status, 403);
      assert.equal(checked(await transition(selfApplications, first, 'withdraw', undefined, owner)).application.status, 'Withdrawn');
      const second = await submit(owner);
      assert.equal((await review(second.id, 'reject', { reason: '  ' })).status, 400);
      assert.equal(checked(await review(second.id, 'reject', reason)).application.rejectionReason, reason.reason);
      approved = checked(await review((await submit(owner)).id, 'approve')).application;
      approvedOther = checked(await review((await submit(another)).id, 'approve')).application;
      assert.equal(approved.reviewedByStaffId, managerUser.staff.id);
      await assert.rejects(db.volunteerApplication.create({ data: {
        userId: user.id, applicantName: user.fullName, applicantEmail: user.email, phone: application.phone,
        availability: application.availability, interests: application.interests,
        reason: application.reason, policyAgreedAt: new Date(now)
      } }), { code: 'P2002' });
      assert.equal((await transition(selfApplications, approved, 'withdraw', undefined, owner)).status, 409);
      assert.equal((await owner.write(selfApplications, application)).status, 409);
      assert.deepEqual(checked(await owner.request('GET', selfApplications)).items.map(({ status }) => status),
        ['Approved', 'Rejected', 'Withdrawn']);
      assert.equal((await db.user.findUniqueOrThrow({ where: { id: user.id } })).role, 'Adopter');
    });

    await context.test('publishes upcoming shifts, protects privacy and rejects invalid local shifts', async () => {
      const shift = await draft('Private overnight draft', at(2, '22:30'), at(3, '02:00'), 2);
      assert.equal(shift.status, 'Draft');
      assert.equal(shift.startsAt, '2037-01-03T04:30:00.000Z');
      assert.equal((await readPublic()).total, 0);
      assert.equal((await manager.request('GET', opportunities)).body.data.items[0].status, 'Draft');
      assert.equal((await assign(user, shift)).status, 409);
      for (const [startsAtLocal, endsAtLocal, message] of [
        ['2037-03-08T02:20', '2037-03-08T04:00', /does not exist/],
        ['2037-11-01T01:30', '2037-11-01T04:00', /ambiguous/],
        [at(3, '19:00'), at(3, '07:00'), /must be after/]
      ]) {
        const result = await manager.write(`${opportunities}/${shift.id}`, { startsAtLocal, endsAtLocal }, 'PATCH');
        assert.equal(result.status, 400);
        assert.match(result.body.error.message, message);
      }
      checked(await changeShift(shift, 'publish'));
      const listing = await readPublic();
      assert.equal(listing.total, 1);
      const [item] = listing.items;
      assert.equal(item.remainingCapacity, 2);
      assert.equal(item.endsAt, '2037-01-03T08:00:00.000Z');
      assert.deepEqual(Object.keys(item).sort(), [
        'id', 'title', 'description', 'duties', 'location', 'startsAt', 'endsAt', 'specialInstructions', 'remainingCapacity'
      ].sort());
      assert.deepEqual(await readPublic('?limit=1&page=2'), { items: [], total: 1, limit: 1, page: 2 });
      checked(await changeShift(shift, 'close'));
      assert.equal((await assign(user, shift)).status, 409);
      assert.equal((await readPublic()).total, 0);
      assert.equal((await changeShift(shift, 'cancel')).status, 400);
      checked(await changeShift(shift, 'cancel', reason));
      const spare = await draft('Cancelled draft', at(4, '08:00'), at(4, '09:00'));
      checked(await changeShift(spare, 'cancel', reason));
      assert.equal((await changeShift(spare, 'publish')).status, 409);
      const past = await published('Past public shift', '2036-12-30T09:00', '2036-12-30T10:00');
      assert.equal((await assign(user, past)).status, 409);
      assert.equal((await readPublic()).total, 0);
    });

    await context.test('serializes concurrent last-seat, duplicate, and overlapping assignments', async () => {
      const oneSeat = await published('One seat', at(6, '09:00'), at(6, '10:00'));
      const lastSeats = await Promise.all([assign(user, oneSeat), assign(other, oneSeat, scheduler)]);
      assert.deepEqual(statuses(lastSeats), [201, 409]);
      assert.equal((await readPublic()).items.some(({ id }) => id === oneSeat.id), false);
      const same = await published('Duplicate proof', at(7, '09:00'), at(7, '10:00'), 3);
      assert.deepEqual(statuses(await Promise.all([assign(user, same), assign(user, same, scheduler)])), [201, 409]);
      const shared = await published('Overnight setup', at(8, '22:00'), at(9, '02:00'));
      const overlap = await published('Overlap', at(9, '01:00'), at(9, '02:00'));
      const competing = await Promise.all([assign(user, shared), assign(user, overlap, scheduler)]);
      assert.deepEqual(statuses(competing), [201, 409]);
      assert.match(competing.find(({ status }) => status === 409).body.error.message, /overlaps/);
      const adjacent = await published('Adjacent', at(9, '02:00'), at(9, '03:00'));
      await assigned(user, adjacent);
      assert.equal((await assign(unapprovedUser, adjacent)).status, 409);
      assert.equal(await db.volunteerAssignment.count({ where: { opportunityId: oneSeat.id, status: 'Scheduled' } }), 1);
      assert.equal(await db.volunteerAssignment.count({ where: { opportunityId: same.id, status: 'Scheduled' } }), 1);
      await assert.rejects(db.volunteerAssignment.create({ data: {
        userId: user.id, applicationId: approved.id, opportunityId: same.id, assignedByStaffId: managerUser.staff.id
      } }), { code: 'P2002' });
      const scheduled = checked(await owner.request('GET', `${selfAssignments}?status=Scheduled`)).items;
      const starts = scheduled.map(({ opportunity }) => opportunity.startsAt);
      assert.deepEqual(starts, [...starts].sort());
    });

    await context.test('rejects assignments exactly at shift start and after it without reserving a seat or auditing success', async (t) => {
      const shift = await published('Exact assignment cutoff', at(21, '09:00'), at(21, '10:00'));
      const cutoffServer = await serve(t, database, Date.parse(shift.startsAt));
      const client = cutoffServer.browser();
      checked(await client.login(managerUser.email, password));
      const auditCount = await scheduledAudits();
      await assertCutoffRejection(await assign(user, shift, client), shift, auditCount);
      cutoffServer.advance(1);
      await assertCutoffRejection(await assign(user, shift, client), shift, auditCount);
    });

    await context.test('rejects an insert blocked from before shift start until after it, without side effects', async (t) => {
      const shift = await published('Assignment delayed by a lock', at(22, '09:00'), at(22, '10:00'));
      const cutoffServer = await serve(t, database, Date.now() - minute);
      const client = cutoffServer.browser();
      checked(await client.login(managerUser.email, password));
      const auditCount = await scheduledAudits();
      let request;
      try {
        await db.$transaction(async (blocker) => {
          // Reads can finish under this lock. The INSERT must wait for it.
          await blocker.$executeRaw`LOCK TABLE volunteer_assignments IN SHARE MODE`;
          const [{ pid }] = await blocker.$queryRaw`SELECT pg_backend_pid() AS pid`;
          const [{ startsAt }] = await db.$queryRaw`
            WITH cutoff AS (SELECT clock_timestamp() + interval '2 seconds' AS starts_at)
            UPDATE volunteer_opportunities
            SET starts_at = cutoff.starts_at, ends_at = cutoff.starts_at + interval '1 hour'
            FROM cutoff WHERE opportunity_id = ${shift.id}
            RETURNING volunteer_opportunities.starts_at AS "startsAt"`;
          request = assign(user, shift, client);
          void request.catch(() => {});

          for (;;) {
            const [{ waiting, beforeStart }] = await blocker.$queryRaw`
              SELECT EXISTS (
                SELECT 1 FROM pg_locks
                WHERE relation = 'public.volunteer_assignments'::regclass
                  AND mode = 'RowExclusiveLock' AND NOT granted
                  AND ${pid} = ANY(pg_blocking_pids(pg_locks.pid))
              ) AS waiting, clock_timestamp() < ${startsAt}::timestamptz AS "beforeStart"`;
            assert.ok(beforeStart, 'The assignment insert must be waiting before the shift starts.');
            if (waiting) break;
            await delay(25);
          }
          await blocker.$queryRaw`
            SELECT 1 FROM pg_sleep(GREATEST(0, EXTRACT(EPOCH FROM
              (${startsAt}::timestamptz - clock_timestamp())))::double precision + 0.05)`;
        });
        await assertCutoffRejection(await request, shift, auditCount);
      } finally {
        await request?.catch(() => {});
      }
    });

    await context.test('keeps shift times immutable and releases seats only when assignments are cancelled', async () => {
      const shift = await published('Capacity and cancellation', at(10, '09:00'), at(10, '10:00'), 2);
      const first = await assigned(user, shift);
      const second = await assigned(other, shift);
      assert.equal((await manager.write(`${opportunities}/${shift.id}`, { capacity: 1 }, 'PATCH')).status, 409);
      assert.equal((await manager.write(`${opportunities}/${shift.id}`, { endsAtLocal: at(10, '11:00') }, 'PATCH')).status, 409);
      assert.equal((await transition(selfAssignments, first, 'cancel', reason, another)).status, 404);
      assert.equal((await transition(selfAssignments, first, 'cancel', undefined, owner)).status, 400);
      assert.equal((await transition(assignments, first, 'complete')).status, 409);
      checked(await transition(selfAssignments, first, 'cancel', reason, owner));
      assert.equal((await readPublic()).items.find(({ id }) => id === shift.id).remainingCapacity, 1);
      const replacement = await assigned(user, shift);
      assert.notEqual(replacement.id, first.id);
      checked(await changeShift(shift, 'close'));
      assert.equal((await db.volunteerAssignment.findUniqueOrThrow({ where: { id: second.id } })).status, 'Scheduled');
      assert.equal((await assign(user, shift)).status, 409);
      checked(await changeShift(shift, 'cancel', reason));
      const history = checked(await owner.request('GET', `${selfAssignments}?status=Cancelled`)).items;
      assert.ok(history.some(({ id, cancellationReason }) => id === replacement.id && cancellationReason === 'Volunteer opportunity cancelled.'));
      assert.ok(history.some(({ id }) => id === first.id));
      assert.equal((await db.volunteerAssignment.findUniqueOrThrow({ where: { id: second.id } })).status, 'Cancelled');
    });

    await context.test('deactivation and role changes cancel only future assignments and roll back together', async () => {
      const shift = await published('Account lifecycle', at(11, '09:00'), at(11, '10:00'), 2);
      const future = await assigned(user, shift);
      const actual = Date.now();
      const ongoingShift = await db.volunteerOpportunity.create({ data: {
        title: 'Already underway on the database clock', description: 'Fixture', duties: 'Fixture', location: 'Shelter',
        startsAt: new Date(actual - 3_600_000), endsAt: new Date(actual + 3_600_000), capacity: 1,
        createdByStaffId: managerUser.staff.id, publishedAt: new Date(actual - 7_200_000), status: 'Published'
      } });
      const underway = await db.volunteerAssignment.create({ data: {
        userId: user.id, opportunityId: ongoingShift.id, applicationId: approved.id, assignedByStaffId: managerUser.staff.id
      } });
      const update = (tx, data) => tx.user.update({ where: { id: user.id }, data });
      const state = (id) => db.volunteerAssignment.findUniqueOrThrow({ where: { id } });
      const issueReset = () => issueAccountToken(db, user.id, resetPurpose, new Date(now), 30 * minute);
      const used = await issueReset();
      await db.passwordResetToken.update({ where: { tokenHash: digest(used) }, data: { usedAt: new Date(now) } });
      const unused = await issueReset();
      const token = (raw) => db.passwordResetToken.findUnique({ where: { tokenHash: digest(raw) } });
      await assert.rejects(db.$transaction(async (tx) => {
        await update(tx, { accountStatus: 'Inactive' });
        assert.equal((await tx.volunteerAssignment.findUniqueOrThrow({ where: { id: future.id } })).status, 'Cancelled');
        assert.equal(await tx.session.count({ where: { userId: user.id } }), 0);
        assert.equal(await tx.passwordResetToken.findUnique({ where: { tokenHash: digest(unused) } }), null);
        throw new Error('Force account transaction rollback');
      }), /Force account transaction rollback/);
      assert.equal((await state(future.id)).status, 'Scheduled');
      checked(await owner.request('GET', selfAssignments));
      assert.ok(await token(unused));
      assert.equal(await db.auditLog.count({ where: {
        entityType: 'VolunteerAssignment', entityId: future.id, action: 'VOLUNTEER_ASSIGNMENT_CANCELLED'
      } }), 0);
      await db.$transaction(async (tx) => {
        await tx.$executeRaw`CREATE TEMP TABLE sessions (LIKE public.sessions) ON COMMIT DROP`;
        await tx.$executeRaw`CREATE TEMP TABLE password_reset_tokens (LIKE public.password_reset_tokens) ON COMMIT DROP`;
        await tx.$executeRaw`CREATE TEMP TABLE volunteer_assignments (LIKE public.volunteer_assignments) ON COMMIT DROP`;
        await tx.$executeRaw`SET LOCAL search_path = pg_temp, public`;
        await update(tx, { accountStatus: 'Inactive' });
      });
      assert.equal((await state(future.id)).cancellationReason, 'Volunteer account deactivated.');
      assert.equal((await state(underway.id)).status, 'Scheduled');
      assert.equal(await token(unused), null);
      assert.ok((await token(used)).usedAt);
      assert.equal((await owner.request('GET', selfAssignments)).status, 401);
      assert.equal((await assign(user, shift)).status, 409);
      assert.equal((await db.volunteerApplication.findUniqueOrThrow({ where: { id: approved.id } })).status, 'Approved');
      await update(db, { accountStatus: 'Active' });
      assert.equal((await state(future.id)).status, 'Cancelled');
      assert.equal((await owner.request('GET', selfAssignments)).status, 401);
      assert.equal((await owner.write('/auth/password-reset/confirm', { token: unused, password })).body.error.code, 'INVALID_TOKEN');
      checked(await owner.login(user.email, password));
      const reactivated = await assigned(user, shift);
      const beforePromotion = await issueReset();
      await update(db, { role: 'Staff', staff: { create: { position: 'Staff', employmentStatus: 'Active' } } });
      assert.equal((await state(reactivated.id)).cancellationReason, 'Account moved to an internal role.');
      assert.equal((await state(underway.id)).status, 'Scheduled');
      assert.equal((await owner.request('GET', selfAssignments)).status, 401);
      assert.equal(await token(beforePromotion), null);
      checked(await owner.login(user.email, password));
      assert.equal((await owner.request('GET', selfAssignments)).status, 403);
      assert.equal((await assign(user, shift)).status, 409);
      const accountEvents = await db.auditLog.findMany({ where: { entityType: 'User', entityId: user.id, userId: null },
        orderBy: { id: 'asc' }, select: { action: true, changeDetails: true } });
      assert.deepEqual(accountEvents, [
        { action: 'ACCOUNT_STATUS_CHANGED', changeDetails: { previousStatus: 'Active', status: 'Inactive' } },
        { action: 'ACCOUNT_STATUS_CHANGED', changeDetails: { previousStatus: 'Inactive', status: 'Active' } },
        { action: 'ROLE_CHANGED', changeDetails: { previousRole: 'Adopter', role: 'Staff' } }
      ]);
    });

    await context.test('concurrent opportunity cancellation and account deactivation record one assignment cancellation', async () => {
      const shift = await published('Concurrent account cancellation', at(12, '09:00'), at(12, '11:00'));
      const scheduled = await assigned(other, shift);
      await Promise.all([
        changeShift(shift, 'cancel', reason).then((response) => checked(response)),
        db.user.update({ where: { id: other.id }, data: { accountStatus: 'Inactive' } })
      ]);
      const item = await db.volunteerAssignment.findUniqueOrThrow({ where: { id: scheduled.id } });
      assert.equal(item.status, 'Cancelled');
      const events = await db.auditLog.findMany({ where: {
        entityType: 'VolunteerAssignment', entityId: scheduled.id, action: 'VOLUNTEER_ASSIGNMENT_CANCELLED'
      } });
      assert.equal(events.length, 1);
      assert.deepEqual(events[0].changeDetails, {});
      assert.equal(events[0].userId, item.cancellationReason === 'Volunteer account deactivated.' ? null : managerUser.id);
      await db.user.update({ where: { id: other.id }, data: { accountStatus: 'Active' } });
    });

    await context.test('revocation, completion, automatic cancellation audit, and historical records survive', async () => {
      const current = await published('Underway review', at(13, '09:00'), at(13, '11:00'));
      const future = await published('Future review', at(14, '09:00'), at(14, '11:00'));
      const working = await assigned(other, current);
      const waiting = await assigned(other, future);
      await isolated.query(`ALTER TABLE audit_logs ADD CONSTRAINT phase5_test_abort_audit
        CHECK (action <> 'VOLUNTEER_OPPORTUNITY_CANCELLED') NOT VALID;`);
      try {
        assert.equal((await changeShift(future, 'cancel', reason)).status, 500);
        assert.equal((await db.volunteerOpportunity.findUniqueOrThrow({ where: { id: future.id } })).status, 'Published');
        assert.equal((await db.volunteerAssignment.findUniqueOrThrow({ where: { id: waiting.id } })).status, 'Scheduled');
      } finally {
        await isolated.query('ALTER TABLE audit_logs DROP CONSTRAINT phase5_test_abort_audit;');
      }
      const underway = Date.parse('2037-01-13T16:00:00Z');
      advance(underway - now);
      for (const [client, account] of [[another, other], [manager, managerUser]]) {
        checked(await client.login(account.email, password));
      }
      assert.equal((await transition(selfAssignments, working, 'cancel', reason, another)).status, 409);
      assert.equal((await transition(assignments, working, 'complete')).status, 409);
      assert.equal((await review(approvedOther.id, 'revoke')).status, 400);
      const revoked = checked(await review(approvedOther.id, 'revoke', reason)).application;
      assert.equal(revoked.reviewedAt, approvedOther.reviewedAt);
      assert.equal(revoked.revokedByStaffId, managerUser.staff.id);
      const own = async () => checked(await another.request('GET', selfAssignments)).items;
      assert.equal((await own()).find(({ id }) => id === waiting.id).status, 'Cancelled');
      checked(await changeShift(current, 'cancel', reason));
      assert.equal((await own()).find(({ id }) => id === working.id).status, 'Scheduled');
      assert.equal((await assign(other, future)).status, 409);
      advance(60 * 60 * 1000);
      checked(await manager.login(managerUser.email, password));
      checked(await another.login(other.email, password));
      checked(await transition(assignments, working, 'complete'));
      assert.equal((await own()).find(({ id }) => id === working.id).status, 'Completed');
      assert.equal((await transition(assignments, working, 'cancel', reason)).status, 409);
      const audits = await db.auditLog.findMany({ where: { action: { startsWith: 'VOLUNTEER_' } } });
      assert.ok(audits.some(({ action, entityId, userId }) => action === 'VOLUNTEER_ASSIGNMENT_CANCELLED'
        && entityId === waiting.id && userId === managerUser.id));
      assert.ok(audits.some(({ action, userId }) => action === 'VOLUNTEER_ASSIGNMENT_CANCELLED' && userId === null));
      assert.ok(audits.some(({ action, entityId }) => action === 'VOLUNTEER_ASSIGNMENT_COMPLETED' && entityId === working.id));
      assert.ok(audits.every(({ changeDetails }) => Object.keys(changeDetails).length === 0));
      await assert.rejects(db.volunteerAssignment.delete({ where: { id: working.id } }));
      await assert.rejects(db.volunteerApplication.delete({ where: { id: revoked.id } }));
      await assert.rejects(db.volunteerOpportunity.delete({ where: { id: future.id } }));
      assert.equal((await db.volunteerApplication.findUniqueOrThrow({ where: { id: revoked.id } })).status, 'Revoked');
    });

    await context.test('reapplication uses the latest revocation and allows exactly 30 days and later', async () => {
      const current = Date.parse('2037-01-13T17:00:00Z');
      const revocation = await db.volunteerApplication.findUniqueOrThrow({ where: { id: approvedOther.id } });
      const eligibleAt = new Date('2037-02-12T16:00:00.000Z');
      const older = new Date('2036-11-15T16:00:00Z');
      await db.volunteerApplication.create({ data: {
        userId: other.id, applicantName: other.fullName, applicantEmail: other.email, phone: application.phone,
        availability: application.availability, interests: application.interests, reason: application.reason,
        submittedAt: older, policyAgreedAt: older, status: 'Revoked', reviewedAt: older,
        reviewedByStaffId: managerUser.staff.id, revokedAt: older, revokedByStaffId: managerUser.staff.id,
        revocationReason: reason.reason
      } });
      assert.equal(revocation.revokedAt.toISOString(), '2037-01-13T16:00:00.000Z');
      advance(+eligibleAt - current - 1);
      checked(await another.login(other.email, password));
      const eligibility = async () => checked(await another.request('GET', `${selfApplications}?status=Withdrawn&limit=1&page=2`)).eligibility;
      assert.deepEqual(await eligibility(), { canApply: false, reapplyAt: eligibleAt.toISOString() });
      const blocked = await another.write(selfApplications, application);
      assert.equal(blocked.status, 409);
      assert.equal(blocked.body.error.code, 'VOLUNTEER_REAPPLICATION_WAIT');
      assert.ok(blocked.body.error.message.includes(eligibleAt.toISOString()));
      advance(1);
      assert.deepEqual(await eligibility(), { canApply: true, reapplyAt: null });
      const exact = await submit(another);
      assert.equal(exact.submittedAt, eligibleAt.toISOString());
      assert.deepEqual(await eligibility(), { canApply: false, reapplyAt: null });
      checked(await transition(selfApplications, exact, 'withdraw', undefined, another));
      advance(1);
      const late = await submit(another);
      assert.equal(late.submittedAt, new Date(+eligibleAt + 1).toISOString());
    });
  });
}
