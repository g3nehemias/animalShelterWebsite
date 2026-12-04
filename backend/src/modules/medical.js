import { Router } from 'express';
import { ApiError, sendSuccess } from '../http/responses.js';
import { validate } from '../http/validation.js';
import { lockInternalAccounts } from './account-store.js';
import { animalParams } from './animal-input.js';
import { animalNotFound, lockAnimal, visibleAnimal } from './animals.js';
import { writeAudit } from './audit.js';
import { authenticationRequired, internalRoles, requirePermission } from './authorization.js';
import { healthSummaryPatch, medicalQuery, medicalRecordCreate, scopedMedicalQuery, veterinarianQuery } from './medical-input.js';
import { createBrowserSecurity, getSession, requireAuthentication } from './sessions.js';

const summaryFields = {
  vaccinationStatus: true, spayNeuterStatus: true, generalHealthSummary: true,
  dietaryRequirements: true, behavioralSummary: true, specialCareRequirements: true
};
const staffSummaryFields = { ...summaryFields, healthSummaryVersion: true };
const eligibleVeterinarian = {
  isVeterinarian: true, employmentStatus: 'Active', user: { accountStatus: 'Active', role: { in: internalRoles } }
};
const veterinarianFields = { id: true, user: { select: { fullName: true } } };
const recordFields = {
  id: true, animalId: true, veterinarianId: true, recordType: true, examinationDate: true, nextDueDate: true,
  diagnosis: true, vaccinationDetails: true, medicationDetails: true, treatmentDetails: true, notes: true,
  animal: { select: { id: true, name: true, archivedAt: true } },
  veterinarian: { select: veterinarianFields }
};
const snapshot = { isolationLevel: 'RepeatableRead' };
const dateOnly = (date) => date?.toISOString().slice(0, 10) ?? null;
const asDate = (value) => new Date(`${value}T00:00:00.000Z`);
const shelterCalendar = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/Chicago', year: 'numeric', month: '2-digit', day: '2-digit'
});
const contains = (value) => ({ contains: value.replace(/[\\%_]/g, '\\$&'), mode: 'insensitive' });
const unavailableVet = () => new ApiError(409, 'VETERINARIAN_INELIGIBLE', 'Choose an eligible veterinarian with active employment and an active account.');
const asRecord = (item) => ({ ...item, examinationDate: dateOnly(item.examinationDate), nextDueDate: dateOnly(item.nextDueDate) });

function shelterDate(now) {
  const { year, month, day } = Object.fromEntries(shelterCalendar.formatToParts(now).map(({ type, value }) => [type, value]));
  return `${year.padStart(4, '0')}-${month}-${day}`;
}

export function createMedicalRoutes({ db, config, clock = () => new Date() }) {
  const router = Router();
  const browser = createBrowserSecurity(config);
  const staff = [requireAuthentication(db, browser, clock), requirePermission('shelter:operate')];
  const globalRecords = '/staff/medical-records';
  const animalRecords = '/staff/animals/:animalId/medical-records';
  const internalSummary = '/staff/animals/:animalId/health-summary';
  const publicSummary = '/animals/:animalId/health-summary';

  router.use([globalRecords, animalRecords, internalSummary, publicSummary], (_request, response, next) => {
    response.set('Cache-Control', 'no-store');
    next();
  });

  function listRecords(scoped) {
    return async (_request, response) => {
      const { params, query } = response.locals.input;
      const { page, limit, veterinarianId, recordType, from, to, q } = query;
      const animalId = params?.animalId ?? query.animalId;
      const where = { animalId, veterinarianId, recordType,
        ...((from || to) && { examinationDate: { gte: from && asDate(from), lte: to && asDate(to) } }),
        ...(q && { animal: { name: contains(q) } }) };
      const [items, total, animal] = await db.$transaction([
        db.medicalRecord.findMany({ where, select: recordFields, orderBy: [{ examinationDate: 'desc' }, { id: 'desc' }],
          skip: (page - 1) * limit, take: limit }),
        db.medicalRecord.count({ where }),
        ...(scoped ? [db.animal.findUnique({ where: { id: animalId }, select: { id: true } })] : [])
      ], snapshot);
      if (scoped && !animal) throw animalNotFound();
      sendSuccess(response, { items: items.map(asRecord), total, page, limit });
    };
  }

  router.get(globalRecords, ...staff, validate({ query: medicalQuery }), listRecords(false));
  router.get(animalRecords, ...staff, validate({ params: animalParams, query: scopedMedicalQuery }), listRecords(true));
  router.get(`${globalRecords}/veterinarians`, ...staff, validate({ query: veterinarianQuery }), async (_request, response) => {
    const { page, limit, q } = response.locals.input.query;
    const where = q ? { ...eligibleVeterinarian, user: { ...eligibleVeterinarian.user, fullName: contains(q) } }
      : eligibleVeterinarian;
    const [items, total] = await db.$transaction([
      db.staff.findMany({ where, select: veterinarianFields, orderBy: [{ user: { fullName: 'asc' } }, { id: 'asc' }],
        skip: (page - 1) * limit, take: limit }),
      db.staff.count({ where })
    ], snapshot);
    sendSuccess(response, { items: items.map(({ id, user }) => ({ id, fullName: user.fullName })), total, page, limit });
  });

  function write(auth, animalId, veterinarianId, operation) {
    return db.$transaction(async (tx) => {
      // Account administration takes the exclusive advisory lock before account rows.
      // Animal archival and clinical writes take the same animal row lock.
      await lockInternalAccounts(tx, { shared: true });
      await lockAnimal(tx, animalId);
      const animal = await tx.animal.findUniqueOrThrow({
        where: { id: animalId }, select: { archivedAt: true, ...staffSummaryFields }
      });
      const vet = veterinarianId && await tx.staff.findUnique({
        where: { id: veterinarianId }, select: { userId: true }
      });
      await tx.$queryRaw`
        SELECT user_id FROM users WHERE user_id IN (${auth.user.id}, ${vet?.userId ?? auth.user.id})
        ORDER BY user_id FOR SHARE`;
      await tx.$queryRaw`
        SELECT staff_id FROM staff WHERE user_id = ${auth.user.id} OR staff_id = ${veterinarianId ?? 0}
        ORDER BY staff_id FOR SHARE`;
      const current = await getSession(tx, auth.idHash, clock());
      if (!current) throw authenticationRequired();
      if (!internalRoles.includes(current.user.role)) {
        throw new ApiError(403, 'FORBIDDEN', 'You do not have permission for this action.');
      }
      if (animal.archivedAt) throw new ApiError(409, 'ANIMAL_ARCHIVED', 'Archived animals cannot receive new medical records or summary updates.');
      if (veterinarianId && (!vet || !await tx.staff.findUnique({
        where: { id: veterinarianId, userId: vet.userId, ...eligibleVeterinarian }, select: { id: true }
      }))) throw unavailableVet();
      return operation(tx, animal, current.user.id);
    }, { isolationLevel: 'ReadCommitted' });
  }

  router.post(animalRecords, browser.requireCsrf, ...staff, validate({ params: animalParams, body: medicalRecordCreate }),
    async (_request, response) => {
      const { auth, input: { params: { animalId }, body } } = response.locals;
      const { examinationDate, nextDueDate, ...fields } = body;
      if (examinationDate > shelterDate(clock())) {
        throw new ApiError(400, 'VALIDATION_ERROR', 'The examination date cannot be in the future.');
      }
      const record = await write(auth, animalId, fields.veterinarianId, async (tx, _animal, actorId) => {
        const item = await tx.medicalRecord.create({ select: recordFields, data: {
          ...fields, animalId, examinationDate: asDate(examinationDate), nextDueDate: nextDueDate ? asDate(nextDueDate) : null
        } });
        await writeAudit(tx, 'MEDICAL_RECORD_CREATED', actorId, item.id);
        return asRecord(item);
      });
      sendSuccess(response, { record }, 201);
    });

  function getSummary(select, scope = {}) {
    return async (_request, response) => {
      const { animalId } = response.locals.input.params;
      const item = await db.animal.findUnique({ where: { id: animalId, ...scope }, select });
      if (!item) throw animalNotFound();
      const { healthSummaryVersion: version, ...summary } = item;
      sendSuccess(response, { summary, ...(version !== undefined && { version }) });
    };
  }

  router.get(publicSummary, validate({ params: animalParams }), getSummary(summaryFields, visibleAnimal));
  router.get(internalSummary, ...staff, validate({ params: animalParams }), getSummary(staffSummaryFields));
  router.patch(internalSummary, browser.requireCsrf, ...staff, validate({ params: animalParams, body: healthSummaryPatch }),
    async (_request, response) => {
      const { auth, input: { params: { animalId }, body: { version, ...fields } } } = response.locals;
      const updated = await write(auth, animalId, null, async (tx, animal, actorId) => {
        if (version !== animal.healthSummaryVersion) {
          throw new ApiError(409, 'HEALTH_SUMMARY_STALE', 'The health summary changed. Reload it before saving again.');
        }
        const { archivedAt: _archivedAt, healthSummaryVersion: _version, ...summary } = animal;
        if (Object.entries(fields).every(([field, value]) => summary[field] === value)) return { summary, version };
        const { healthSummaryVersion, ...saved } = await tx.animal.update({ where: { id: animalId },
          data: { ...fields, healthSummaryVersion: { increment: 1 } }, select: staffSummaryFields });
        await writeAudit(tx, 'ANIMAL_HEALTH_SUMMARY_UPDATED', actorId, animalId);
        return { summary: saved, version: healthSummaryVersion };
      });
      sendSuccess(response, updated);
    });

  return router;
}
