import { ApiError } from '../http/responses.js';
import { lockAccount, lockInternalAccounts } from './account-store.js';
import { writeAudit } from './audit.js';
import { authenticationRequired } from './authorization.js';
import { getSession } from './sessions.js';
import { hour } from './tokens.js';

export const eligibleAccount = { role: 'Adopter', accountStatus: 'Active' };
const openStatuses = ['Pending', 'Approved'];
const reapplicationWait = 30 * 24 * hour;
const snapshot = { isolationLevel: 'RepeatableRead' };
const scheduled = { status: 'Scheduled' };
const conflict = (message) => new ApiError(409, 'VOLUNTEER_CONFLICT', message);
const missing = (record) => new ApiError(404, 'VOLUNTEER_RECORD_NOT_FOUND', `Volunteer ${record} not found.`);
const managementRoles = ['Manager', 'Administrator'];
const shiftDetails = {
  id: true, title: true, location: true, startsAt: true, endsAt: true, status: true, specialInstructions: true
};
export const assignmentDetails = { opportunity: { select: shiftDetails } };
export const managementAssignmentDetails = {
  ...assignmentDetails,
  application: { select: { applicantName: true } }
};
export const opportunityDetails = { _count: { select: { assignments: { where: scheduled } } } };

function pageQueries(table, { page, limit }, where, include, orderBy = { id: 'desc' }) {
  return [
    table.findMany({ where, include, orderBy, skip: (page - 1) * limit, take: limit }),
    table.count({ where })
  ];
}

export async function listVolunteerRecords(db, table, query, where, include, orderBy) {
  const [items, total] = await db.$transaction(pageQueries(table, query, where, include, orderBy), snapshot);
  const { page, limit } = query;
  return { items, total, page, limit };
}

function eligibilityQueries(table, userId) {
  return [
    table.findFirst({ where: { userId, status: { in: openStatuses } }, select: { id: true } }),
    table.findFirst({
      where: { userId, status: 'Revoked' }, orderBy: { revokedAt: 'desc' }, select: { revokedAt: true }
    })
  ];
}

function applicationEligibility(open, lastRevocation, now) {
  const deadline = lastRevocation && new Date(+lastRevocation.revokedAt + reapplicationWait);
  const reapplyAt = deadline && deadline > now ? deadline : null;
  return { canApply: !open && !reapplyAt, reapplyAt };
}

export async function listOwnVolunteerApplications(db, query, userId, clock) {
  const table = db.volunteerApplication;
  const [items, total, open, lastRevocation] = await db.$transaction([
    ...pageQueries(table, query, { userId, status: query.status }), ...eligibilityQueries(table, userId)
  ], snapshot);
  return { items, total, page: query.page, limit: query.limit,
    eligibility: applicationEligibility(open, lastRevocation, clock()) };
}

export async function listPublicOpportunities(db, { page, limit }, now) {
  const [{ items, total }] = await db.$queryRaw`
    WITH available AS MATERIALIZED (
      SELECT o.opportunity_id AS id, o.title, o.description, o.duties, o.location,
        o.starts_at AS "startsAt", o.ends_at AS "endsAt",
        o.special_instructions AS "specialInstructions", o.capacity - seats.reserved AS "remainingCapacity"
      FROM volunteer_opportunities o
      CROSS JOIN LATERAL (
        SELECT count(*)::int AS reserved FROM volunteer_assignments a
        WHERE a.opportunity_id = o.opportunity_id AND a.status = 'Scheduled'
      ) seats
      WHERE o.status = 'Published' AND o.starts_at > ${now} AND seats.reserved < o.capacity
    )
    SELECT (SELECT count(*)::int FROM available) AS total,
      coalesce((SELECT jsonb_agg(to_jsonb(p) ORDER BY p."startsAt", p.id)
        FROM (SELECT * FROM available ORDER BY "startsAt", id
              LIMIT ${limit} OFFSET ${(page - 1) * limit}) AS p), '[]'::jsonb) AS items`;
  return { items: items.map((item) => ({
    ...item, startsAt: new Date(item.startsAt), endsAt: new Date(item.endsAt)
  })), total, page, limit };
}

async function lockOpportunity(tx, id) {
  await tx.$queryRaw`SELECT opportunity_id FROM volunteer_opportunities WHERE opportunity_id = ${id} FOR NO KEY UPDATE`;
  const opportunity = await tx.volunteerOpportunity.findUnique({ where: { id }, include: opportunityDetails });
  if (!opportunity) throw missing('opportunity');
  return opportunity;
}

async function cancelFutureAssignments(tx, { userId = null, opportunityId = null, now, reason, actorId }) {
  await tx.$queryRaw`SELECT 1 FROM public.cancel_future_volunteer_assignments(
    ${userId}::integer, ${opportunityId}::integer, ${now}::timestamptz, ${reason}::text, ${actorId}::integer)`;
}

function requireShiftOrder(startsAt, endsAt) {
  if (startsAt >= endsAt) throw new ApiError(400, 'INVALID_SHIFT_TIME', 'Shift end must be after shift start.');
}

export function createVolunteerStore(db, clock) {
  // Actor first, then the volunteer account if needed, then the opportunity. Bulk
  // cancellations only lock assignment rows after acquiring their parent lock.
  function mutate(auth, self, operation, reviewing = false) {
    return db.$transaction(async (tx) => {
      // Historical applicants may now be employees. Coordinate review with
      // Administrator edits before locking any account rows.
      if (reviewing) await lockInternalAccounts(tx);
      await lockAccount(tx, auth.user.id);
      const current = await getSession(tx, auth.idHash, clock());
      if (!current) throw authenticationRequired();
      if (!(self ? current.user.role === 'Adopter' : managementRoles.includes(current.user.role))) {
        throw new ApiError(403, 'FORBIDDEN', 'You do not have permission for this action.');
      }
      return operation(tx, current.user);
    }, { isolationLevel: 'ReadCommitted' });
  }

  function submit(auth, { policyAgreed: _policyAgreed, ...answers }) {
    return mutate(auth, true, async (tx, actor) => {
      const [findOpen, findLastRevocation] = eligibilityQueries(tx.volunteerApplication, actor.id);
      if (await findOpen) throw conflict('You already have a pending or approved volunteer application.');
      const lastRevocation = await findLastRevocation;
      const now = clock();
      const { reapplyAt } = applicationEligibility(null, lastRevocation, now);
      if (reapplyAt) {
        throw new ApiError(409, 'VOLUNTEER_REAPPLICATION_WAIT',
          `You can reapply to volunteer 30 days after your most recent revocation, on or after ${reapplyAt.toISOString()}.`);
      }
      const item = await tx.volunteerApplication.create({ data: {
        ...answers, userId: actor.id, applicantName: actor.fullName, applicantEmail: actor.email,
        policyAgreedAt: now, submittedAt: now
      } });
      await writeAudit(tx, 'VOLUNTEER_APPLICATION_SUBMITTED', actor.id, item.id);
      return item;
    });
  }

  function review(auth, id, status, reason) {
    const self = status === 'Withdrawn';
    return mutate(auth, self, async (tx, actor) => {
      const where = { id, ...(self && { userId: actor.id }) };
      const reference = await tx.volunteerApplication.findUnique({ where, select: { userId: true } });
      if (!reference) throw missing('application');
      if (!self && reference.userId !== actor.id) await lockAccount(tx, reference.userId);
      const current = await tx.volunteerApplication.findUnique({ where, include: {
        user: { select: { role: true, accountStatus: true } }
      } });
      if (current.status !== (status === 'Revoked' ? 'Approved' : 'Pending')) {
        throw conflict('This application cannot move to that status.');
      }
      if (status === 'Approved' && (current.user.role !== eligibleAccount.role || current.user.accountStatus !== eligibleAccount.accountStatus)) {
        throw conflict('Only active Adopter accounts can be approved to volunteer.');
      }
      const now = clock();
      let data = { status, reviewedAt: now, reviewedByStaffId: actor.staff?.id };
      if (status === 'Rejected') data.rejectionReason = reason;
      if (status === 'Withdrawn') data = { status, withdrawnAt: now };
      if (status === 'Revoked') {
        data = { status, revokedAt: now, revokedByStaffId: actor.staff.id, revocationReason: reason };
        await cancelFutureAssignments(tx, { userId: current.userId, now, reason: 'Volunteer enrollment revoked.', actorId: actor.id });
      }
      const item = await tx.volunteerApplication.update({ where: { id }, data });
      await writeAudit(tx, `VOLUNTEER_APPLICATION_${status.toUpperCase()}`, actor.id, id);
      return item;
    }, !self);
  }

  function createOpportunity(auth, data) {
    requireShiftOrder(data.startsAt, data.endsAt);
    return mutate(auth, false, async (tx, actor) => {
      const item = await tx.volunteerOpportunity.create({ data: { ...data, createdByStaffId: actor.staff.id } });
      await writeAudit(tx, 'VOLUNTEER_OPPORTUNITY_CREATED', actor.id, item.id);
      return item;
    });
  }

  function editOpportunity(auth, id, data) {
    return mutate(auth, false, async (tx, actor) => {
      const current = await lockOpportunity(tx, id);
      if (current.status === 'Cancelled') throw conflict('Cancelled opportunities cannot be edited.');
      const startsAt = data.startsAt ?? current.startsAt;
      const endsAt = data.endsAt ?? current.endsAt;
      requireShiftOrder(startsAt, endsAt);
      if ((+startsAt !== +current.startsAt || +endsAt !== +current.endsAt)
        && await tx.volunteerAssignment.count({ where: { opportunityId: id } })) {
        throw conflict('Shift times cannot change once assignment records exist.');
      }
      if (data.capacity !== undefined && data.capacity < current._count.assignments) {
        throw conflict('Capacity cannot be lower than the number of scheduled assignments.');
      }
      const item = await tx.volunteerOpportunity.update({ where: { id }, data });
      await writeAudit(tx, 'VOLUNTEER_OPPORTUNITY_UPDATED', actor.id, id);
      return item;
    });
  }

  function changeOpportunity(auth, id, status, reason) {
    return mutate(auth, false, async (tx, actor) => {
      const current = await lockOpportunity(tx, id);
      const allowed = { Published: ['Draft'], Closed: ['Published'], Cancelled: ['Draft', 'Published', 'Closed'] };
      if (!allowed[status].includes(current.status)) throw conflict('This opportunity cannot move to that status.');
      const now = clock();
      const timestamps = {
        Published: { publishedAt: now }, Closed: { closedAt: now },
        Cancelled: { cancelledAt: now, cancellationReason: reason }
      };
      const item = await tx.volunteerOpportunity.update({ where: { id }, data: { status, ...timestamps[status] } });
      if (status === 'Cancelled') {
        await cancelFutureAssignments(tx, { opportunityId: id, now, reason: 'Volunteer opportunity cancelled.', actorId: actor.id });
      }
      await writeAudit(tx, `VOLUNTEER_OPPORTUNITY_${status.toUpperCase()}`, actor.id, id);
      return item;
    });
  }

  function assign(auth, { userId, opportunityId }) {
    return mutate(auth, false, async (tx, actor) => {
      // Lock only eligible accounts so a request targeting an employee cannot
      // invert the existing Administrator-to-employee account lock order.
      const [volunteer] = await tx.$queryRaw`
        SELECT user_id FROM users
        WHERE user_id = ${userId} AND role = 'Adopter' AND account_status = 'Active'
        FOR UPDATE`;
      if (!volunteer) {
        throw conflict('Only active Adopters with approved enrollment can be assigned.');
      }
      const opportunity = await lockOpportunity(tx, opportunityId);
      const application = await tx.volunteerApplication.findFirst({
        where: { userId, status: 'Approved', user: eligibleAccount }, select: { id: true }
      });
      if (!application) throw conflict('Only active Adopters with approved enrollment can be assigned.');
      const unavailable = () => conflict('New assignments require a published shift that has not started.');
      if (opportunity.status !== 'Published') throw unavailable();
      if (await tx.volunteerAssignment.findFirst({ where: { userId, opportunityId, status: { not: 'Cancelled' } } })) {
        throw conflict('This volunteer already has an assignment for this shift.');
      }
      if (opportunity._count.assignments >= opportunity.capacity) throw conflict('This shift is full.');
      const { startsAt, endsAt } = opportunity;
      if (await tx.volunteerAssignment.findFirst({ where: {
        userId, ...scheduled, opportunity: { startsAt: { lt: endsAt }, endsAt: { gt: startsAt } }
      } })) throw conflict('This shift overlaps an existing volunteer assignment.');
      // Sample the database wall clock at the write, after lock waits and conflict checks.
      // Use the same instant for the cutoff and the millisecond-precision assigned_at.
      const [inserted] = await tx.$queryRaw`
        WITH insertion_time AS MATERIALIZED (
          SELECT GREATEST(date_trunc('milliseconds', clock_timestamp()), ${clock()}::timestamptz) AS assigned_at
        )
        INSERT INTO volunteer_assignments (application_id, user_id, opportunity_id, assigned_by_staff_id, assigned_at)
        SELECT ${application.id}, ${userId}, ${opportunityId}, ${actor.staff.id}, assigned_at
        FROM insertion_time
        WHERE assigned_at < ${startsAt}::timestamptz
        RETURNING assignment_id AS id`;
      if (!inserted) throw unavailable();
      await writeAudit(tx, 'VOLUNTEER_ASSIGNMENT_SCHEDULED', actor.id, inserted.id);
      return tx.volunteerAssignment.findUniqueOrThrow({ where: { id: inserted.id }, include: managementAssignmentDetails });
    });
  }

  function changeAssignment(auth, id, self, status, reason) {
    return mutate(auth, self, async (tx, actor) => {
      const where = { id, ...(self && { userId: actor.id }) };
      const reference = await tx.volunteerAssignment.findUnique({ where, select: { opportunityId: true } });
      if (!reference) throw missing('assignment');
      const opportunity = await lockOpportunity(tx, reference.opportunityId);
      const [current] = await tx.$queryRaw`SELECT status FROM volunteer_assignments WHERE assignment_id = ${id} FOR UPDATE`;
      if (current.status !== 'Scheduled') throw conflict('Only scheduled assignments can change status.');
      const now = clock();
      if (self && opportunity.startsAt <= now) throw conflict('You can only cancel before the shift begins.');
      if (status === 'Completed' && opportunity.endsAt > now) throw conflict('The shift must end before completion.');
      const data = status === 'Completed' ? { completedAt: now } : { cancelledAt: now, cancellationReason: reason };
      const item = await tx.volunteerAssignment.update({
        where, data: { status, ...data }, include: self ? assignmentDetails : managementAssignmentDetails
      });
      await writeAudit(tx, `VOLUNTEER_ASSIGNMENT_${status.toUpperCase()}`, actor.id, id);
      return item;
    });
  }

  return { submit, review, createOpportunity, editOpportunity, changeOpportunity, assign, changeAssignment };
}
