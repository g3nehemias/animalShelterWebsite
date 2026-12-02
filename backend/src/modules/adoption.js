import { Router } from 'express';
import { ApiError, sendSuccess } from '../http/responses.js';
import { validate } from '../http/validation.js';
import { writeAudit } from './audit.js';
import { internalRoles, requirePermission, requireRoles } from './authorization.js';
import { createBrowserSecurity, requireAuthentication } from './sessions.js';
import {
  applicationCreate, applicationParams, applicationQuery, applicationStatuses, reasonBody,
  appointmentCreate, appointmentEdit, appointmentParams, appointmentQuery
} from './adoption-input.js';

const applicationMissing = () => new ApiError(404, 'APPLICATION_NOT_FOUND', 'Adoption application not found.');
const appointmentMissing = () => new ApiError(404, 'APPOINTMENT_NOT_FOUND', 'Adoption appointment not found.');
const conflict = (message) => new ApiError(409, 'ADOPTION_CONFLICT', message);
const animalReference = { select: { id: true, name: true, archivedAt: true, adoptionStatus: true } };
const publicAppointment = {
  id: true, applicationId: true, animalId: true, appointmentType: true, appointmentDate: true, appointmentStatus: true
};
const staffAppointment = {
  ...publicAppointment, animal: animalReference, staffId: true, notes: true, outcome: true,
  staff: { select: { user: { select: { firstName: true, lastName: true } } } },
  application: { select: { applicantFirstName: true, applicantLastName: true } }
};
const applicationDetails = {
  animal: animalReference,
  appointments: { select: publicAppointment, orderBy: { id: 'desc' } }
};
const snapshot = { isolationLevel: 'RepeatableRead' };

async function lockAnimal(tx, id) {
  await tx.$queryRaw`SELECT animal_id FROM animals WHERE animal_id = ${id} FOR UPDATE`;
  return tx.animal.findUnique({ where: { id }, select: animalReference.select });
}

async function list(db, model, query, scope, projection) {
  const { page, limit, animalId, applicationId, status } = query;
  const where = {
    ...scope, animalId, ...(applicationId !== undefined && { applicationId }),
    [model === 'adoptionApplication' ? 'applicationStatus' : 'appointmentStatus']: status
  };
  const table = db[model];
  const [items, total] = await db.$transaction([
    table.findMany({ where, ...projection, orderBy: { id: 'desc' }, skip: (page - 1) * limit, take: limit }),
    table.count({ where })
  ], snapshot);
  return { items, total, page, limit };
}

async function closeAppointments(tx, applicationId, actor, outcome) {
  const open = await tx.adoptionAppointment.findMany({
    where: { applicationId, appointmentStatus: { in: ['Draft', 'Scheduled'] } }, select: { id: true }
  });
  for (const { id } of open) {
    await tx.adoptionAppointment.update({ where: { id }, data: { appointmentStatus: 'Cancelled', outcome } });
    await writeAudit(tx, 'APPOINTMENT_CANCELLED', actor.id, id);
  }
}

async function transition(tx, application, animal, nextStatus, reason, actor, now) {
  const current = application.applicationStatus;
  const allowedFrom = { Approved: ['Pending'], Rejected: ['Pending'], Cancelled: ['Pending', 'Approved'], Completed: ['Approved'] };
  if (!allowedFrom[nextStatus].includes(current)) throw conflict(`Cannot change a ${current} application to ${nextStatus}.`);
  const data = { applicationStatus: nextStatus };
  if (nextStatus === 'Approved' || nextStatus === 'Rejected') {
    data.reviewedAt = now;
    data.reviewedByStaffId = actor.staff.id;
  }
  let adoptionStatus;
  if (nextStatus === 'Approved') {
    if (animal.archivedAt || animal.adoptionStatus !== 'Available' || await tx.adoptionApplication.findFirst({
      where: { animalId: animal.id, applicationStatus: 'Approved' }, select: { id: true }
    })) throw conflict('This animal is no longer available for reservation.');
    data.approvedAt = now;
    adoptionStatus = 'Reserved';
  }
  if (nextStatus === 'Rejected') data.rejectionReason = reason;
  if (nextStatus === 'Cancelled') {
    data.cancellationReason = reason;
    if (current === 'Approved' && animal.adoptionStatus === 'Reserved') {
      adoptionStatus = animal.archivedAt ? 'Unavailable' : 'Available';
    }
  }
  if (nextStatus === 'Completed') {
    if (animal.archivedAt || animal.adoptionStatus !== 'Reserved') throw conflict('This animal has no completable reservation.');
    data.adoptionCompletionDate = now;
    adoptionStatus = 'Adopted';
  }
  if (adoptionStatus) await tx.animal.update({ where: { id: animal.id }, data: { adoptionStatus } });
  if (nextStatus !== 'Approved') {
    await closeAppointments(tx, application.id, actor, `Application ${nextStatus.toLowerCase()}.`);
  }
  if (nextStatus === 'Completed') {
    const competing = await tx.adoptionApplication.findMany({
      where: { animalId: animal.id, applicationStatus: 'Pending' }, select: { id: true }
    });
    for (const { id } of competing) {
      await tx.adoptionApplication.update({ where: { id }, data: {
        applicationStatus: 'Rejected', rejectionReason: 'The animal was adopted through another application.',
        reviewedAt: now, reviewedByStaffId: actor.staff.id
      } });
      await closeAppointments(tx, id, actor, 'Application rejected.');
      await writeAudit(tx, 'APPLICATION_REJECTED', actor.id, id);
    }
  }
  const updated = await tx.adoptionApplication.update({ where: { id: application.id }, data, include: applicationDetails });
  await writeAudit(tx, `APPLICATION_${nextStatus.toUpperCase()}`, actor.id, application.id);
  return updated;
}

function canSchedule(application, animal) {
  return !animal.archivedAt && (
    application.applicationStatus === 'Pending' && animal.adoptionStatus === 'Available'
    || application.applicationStatus === 'Approved' && animal.adoptionStatus === 'Reserved'
  );
}

async function verifySchedule(tx, application, animal, { staffId, appointmentDate }, now) {
  if (!canSchedule(application, animal)) throw conflict('The application and animal must be available for scheduling.');
  if (appointmentDate <= now) throw new ApiError(400, 'VALIDATION_ERROR', 'Choose a future appointment date.');
  const staff = await tx.$queryRaw`
    SELECT staff.staff_id FROM staff JOIN users ON users.user_id = staff.user_id
    WHERE staff.staff_id = ${staffId} AND staff.employment_status = 'Active' AND users.account_status = 'Active'
      AND users.role IN ('Staff', 'Manager', 'Administrator')
    FOR SHARE OF staff, users`;
  if (!staff.length) throw new ApiError(400, 'INVALID_APPOINTMENT_STAFF', 'Choose an active employee.');
}

const appointmentActions = {
  reschedule: 'RESCHEDULED', note: 'NOTED', cancel: 'CANCELLED', complete: 'COMPLETED'
};

export function createAdoptionRoutes({ db, config, clock = () => new Date() }) {
  const router = Router();
  const browser = createBrowserSecurity(config);
  const requireUser = requireAuthentication(db, browser, clock);
  const self = [requireUser, requireRoles('Adopter'), requirePermission('adoption:self')];
  const staff = [requireUser, requirePermission('shelter:operate')];
  const selfPath = '/me/applications';
  const staffPath = '/staff/applications';
  const appointmentsPath = '/staff/adoption-appointments';
  const metricsPath = '/staff/dashboard/applications';

  router.use([selfPath, staffPath, appointmentsPath, metricsPath], (_request, response, next) => {
    response.set('Cache-Control', 'no-store');
    next();
  });
  const ownerScope = (response) => ({ userId: response.locals.auth.user.id });
  const all = () => ({});

  for (const [path, access, scope] of [[selfPath, self, ownerScope], [staffPath, staff, all]]) {
    router.get(path, ...access, validate({ query: applicationQuery }), async (_request, response) => {
      sendSuccess(response, await list(db, 'adoptionApplication', response.locals.input.query,
        scope(response), { include: applicationDetails }));
    });
    router.get(`${path}/:applicationId`, ...access, validate({ params: applicationParams }), async (_request, response) => {
      const application = await db.adoptionApplication.findUnique({
        where: { id: response.locals.input.params.applicationId, ...scope(response) }, include: applicationDetails
      });
      if (!application) throw applicationMissing();
      sendSuccess(response, { application });
    });
  }

  router.post(selfPath, browser.requireCsrf, ...self, validate({ body: applicationCreate }), async (_request, response) => {
    const { animalId, firstName, lastName, email, phone, address, city, state, zipCode, ...answers } = response.locals.input.body;
    const userId = response.locals.auth.user.id;
    const application = await db.$transaction(async (tx) => {
      const animal = await lockAnimal(tx, animalId);
      if (!animal || animal.archivedAt) throw new ApiError(404, 'ANIMAL_NOT_FOUND', 'Animal not found.');
      if (animal.adoptionStatus !== 'Available') throw conflict('This animal is no longer available for applications.');
      const now = clock();
      const created = await tx.adoptionApplication.create({ data: {
        ...answers, userId, animalId, applicationDate: now, applicationStatus: 'Pending', consentConfirmedAt: now,
        applicantFirstName: firstName, applicantLastName: lastName, applicantEmail: email, applicantPhone: phone,
        applicantAddress: address, applicantCity: city, applicantState: state, applicantZipCode: zipCode
      }, include: applicationDetails });
      await writeAudit(tx, 'APPLICATION_SUBMITTED', userId, created.id);
      return created;
    });
    sendSuccess(response, { application }, 201);
  });

  function changeApplication(path, action, access, scope, status, requiresReason) {
    router.post(`${path}/:applicationId/${action}`, browser.requireCsrf, ...access,
      validate({ params: applicationParams, ...(requiresReason && { body: reasonBody }) }), async (_request, response) => {
        const { params, body } = response.locals.input;
        const where = { id: params.applicationId, ...scope(response) };
        const actor = response.locals.auth.user;
        const application = await db.$transaction(async (tx) => {
          const reference = await tx.adoptionApplication.findUnique({ where, select: { animalId: true } });
          if (!reference) throw applicationMissing();
          const animal = await lockAnimal(tx, reference.animalId);
          const current = await tx.adoptionApplication.findUnique({ where });
          return transition(tx, current, animal, status, body?.reason, actor, clock());
        });
        sendSuccess(response, { application });
      });
  }
  changeApplication(selfPath, 'cancel', self, ownerScope, 'Cancelled', true);
  changeApplication(staffPath, 'approve', staff, all, 'Approved', false);
  changeApplication(staffPath, 'reject', staff, all, 'Rejected', true);
  changeApplication(staffPath, 'cancel', staff, all, 'Cancelled', true);
  changeApplication(staffPath, 'complete', staff, all, 'Completed', false);

  router.get(metricsPath, ...staff, async (_request, response) => {
    const counts = await db.adoptionApplication.groupBy({ by: ['applicationStatus'], _count: { _all: true } });
    const metrics = Object.fromEntries(applicationStatuses.map((status) => [
      status.toLowerCase(), counts.find((row) => row.applicationStatus === status)?._count._all ?? 0
    ]));
    sendSuccess(response, { ...metrics, total: counts.reduce((sum, row) => sum + row._count._all, 0) });
  });

  router.get(appointmentsPath, ...staff, validate({ query: appointmentQuery }), async (_request, response) => {
    sendSuccess(response, await list(db, 'adoptionAppointment', response.locals.input.query, {}, { select: staffAppointment }));
  });

  router.get(`${appointmentsPath}/employees`, ...staff, async (_request, response) => {
    const items = await db.staff.findMany({
      where: { employmentStatus: 'Active', user: { accountStatus: 'Active', role: { in: internalRoles } } },
      select: { id: true, user: { select: { firstName: true, lastName: true } } }, orderBy: { id: 'asc' }
    });
    sendSuccess(response, { items });
  });

  router.post(appointmentsPath, browser.requireCsrf, ...staff, validate({ body: appointmentCreate }), async (_request, response) => {
    const input = response.locals.input.body;
    const appointment = await db.$transaction(async (tx) => {
      const animal = await lockAnimal(tx, input.animalId);
      const application = await tx.adoptionApplication.findUnique({ where: { id: input.applicationId, animalId: input.animalId } });
      if (!application || !animal) throw applicationMissing();
      await verifySchedule(tx, application, animal, input, clock());
      const created = await tx.adoptionAppointment.create({
        data: { ...input, appointmentStatus: 'Scheduled' }, select: staffAppointment
      });
      await writeAudit(tx, 'APPOINTMENT_SCHEDULED', response.locals.auth.user.id, created.id);
      return created;
    });
    sendSuccess(response, { appointment }, 201);
  });

  router.patch(`${appointmentsPath}/:appointmentId`, browser.requireCsrf, ...staff,
    validate({ params: appointmentParams, body: appointmentEdit }), async (_request, response) => {
      const { params: { appointmentId: id }, body: input } = response.locals.input;
      const appointment = await db.$transaction(async (tx) => {
        const reference = await tx.adoptionAppointment.findUnique({ where: { id }, select: { animalId: true } });
        if (!reference) throw appointmentMissing();
        const animal = await lockAnimal(tx, reference.animalId);
        const current = await tx.adoptionAppointment.findUnique({ where: { id }, include: { application: true } });
        const { action, notes, staffId, appointmentDate, reason, outcome } = input;
        const data = { notes };
        if (action !== 'note' && current.appointmentStatus !== 'Scheduled'
            && !(current.appointmentStatus === 'Draft' && ['reschedule', 'cancel'].includes(action))) {
          throw conflict('This appointment cannot be changed to that status.');
        }
        if (action === 'reschedule') {
          await verifySchedule(tx, current.application, animal, input, clock());
          Object.assign(data, { staffId, appointmentDate, appointmentStatus: 'Scheduled' });
        }
        if (action === 'cancel') Object.assign(data, { appointmentStatus: 'Cancelled', outcome: reason });
        if (action === 'complete') Object.assign(data, { appointmentStatus: 'Completed', outcome });
        const updated = await tx.adoptionAppointment.update({ where: { id }, data, select: staffAppointment });
        await writeAudit(tx, `APPOINTMENT_${appointmentActions[action]}`, response.locals.auth.user.id, id);
        return updated;
      });
      sendSuccess(response, { appointment });
    });

  return router;
}
