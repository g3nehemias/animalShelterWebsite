import { Router } from 'express';
import { ApiError, sendSuccess } from '../http/responses.js';
import { validate } from '../http/validation.js';
import { writeAudit } from './audit.js';
import { requirePermission } from './authorization.js';
import { createBrowserSecurity, requireAuthentication } from './sessions.js';
import {
  animalCreate, animalParams, animalPatch, archiveBody, favoritesQuery, publicAnimalQuery, publicStatuses, staffAnimalQuery
} from './animal-input.js';

const publicFields = {
  id: true, name: true, species: true, breed: true, age: true, gender: true, size: true,
  description: true, color: true, location: true, photoUrl: true, adoptionStatus: true
};
const staffFields = { ...publicFields, admissionDate: true, intakeWeightLb: true, archivedAt: true, archiveReason: true };
export const visibleAnimal = { archivedAt: null, adoptionStatus: { in: publicStatuses } };
export const animalNotFound = () => new ApiError(404, 'ANIMAL_NOT_FOUND', 'Animal not found.');
const equals = (value) => ({ equals: value, mode: 'insensitive' });
const contains = (value) => ({ contains: value.replace(/[\\%_]/g, '\\$&'), mode: 'insensitive' });
const pageArgs = ({ page, limit }) => ({ skip: (page - 1) * limit, take: limit });
const snapshot = { isolationLevel: 'RepeatableRead' };

export async function lockAnimal(tx, id) {
  const rows = await tx.$queryRaw`SELECT animal_id FROM animals WHERE animal_id = ${id} FOR UPDATE`;
  if (!rows.length) throw animalNotFound();
}

function catalogFilter(query) {
  const { q, species, breed, gender, size, location, minAge, maxAge, status, archived } = query;
  return {
    ...(q && { OR: ['name', 'species', 'breed'].map((field) => ({ [field]: contains(q) })) }),
    ...(species && { species: equals(species) }), ...(breed && { breed: equals(breed) }),
    ...(gender && { gender }), ...(size && { size }), ...(location && { location: equals(location) }),
    ...((minAge !== undefined || maxAge !== undefined) && { age: { gte: minAge, lte: maxAge } }),
    ...(status && { adoptionStatus: status }),
    ...(archived !== undefined && { archivedAt: archived ? { not: null } : null })
  };
}

export function createAnimalRoutes({ db, config, clock = () => new Date() }) {
  const router = Router();
  const browser = createBrowserSecurity(config);
  const requireUser = requireAuthentication(db, browser, clock);
  const readStaff = [requireUser, requirePermission('shelter:operate')];
  const readFavorites = [requireUser, requirePermission('favorites:self')];

  router.use(['/animals', '/staff/animals', '/staff/dashboard/animals', '/me/favorites'], (_request, response, next) => {
    response.set('Cache-Control', 'no-store');
    next();
  });

  function list(select, publicOnly) {
    return async (_request, response) => {
      const query = response.locals.input.query;
      const where = catalogFilter(publicOnly ? { ...query, archived: false } : query);
      const [items, total] = await db.$transaction([
        db.animal.findMany({ where, select, orderBy: { id: 'asc' }, ...pageArgs(query) }),
        db.animal.count({ where })
      ], snapshot);
      sendSuccess(response, { items, total, page: query.page, limit: query.limit });
    };
  }

  function get(select, scope = {}) {
    return async (_request, response) => {
      const animal = await db.animal.findUnique({ where: { id: response.locals.input.params.animalId, ...scope }, select });
      if (!animal) throw animalNotFound();
      sendSuccess(response, { animal });
    };
  }

  function write(action, operation, status = 200) {
    return async (_request, response) => {
      const { params, body } = response.locals.input ?? {};
      const animal = await db.$transaction(async (tx) => {
        const updated = await operation(tx, params?.animalId, body);
        if (updated.changed) await writeAudit(tx, action, response.locals.auth.user.id, updated.animal.id);
        return updated.animal;
      });
      sendSuccess(response, { animal }, status);
    };
  }

  router.get('/animals', validate({ query: publicAnimalQuery }), list(publicFields, true));
  router.get('/animals/:animalId', validate({ params: animalParams }), get(publicFields, visibleAnimal));
  router.get('/staff/animals', ...readStaff, validate({ query: staffAnimalQuery }), list(staffFields));
  router.get('/staff/animals/:animalId', ...readStaff, validate({ params: animalParams }), get(staffFields));
  router.post('/staff/animals', browser.requireCsrf, ...readStaff, validate({ body: animalCreate }),
    write('ANIMAL_CREATED', async (tx, _id, data) => ({
      animal: await tx.animal.create({ data: { ...data, adoptionStatus: 'Available' }, select: staffFields }), changed: true
    }), 201));
  router.patch('/staff/animals/:animalId', browser.requireCsrf, ...readStaff,
    validate({ params: animalParams, body: animalPatch }), write('ANIMAL_UPDATED', async (tx, id, data) => {
      await lockAnimal(tx, id);
      return { animal: await tx.animal.update({ where: { id }, data, select: staffFields }), changed: true };
    }));

  router.post('/staff/animals/:animalId/archive', browser.requireCsrf, ...readStaff,
    validate({ params: animalParams, body: archiveBody }), write('ANIMAL_ARCHIVED', async (tx, id, { reason }) => {
      await lockAnimal(tx, id);
      const animal = await tx.animal.findUnique({ where: { id }, select: staffFields });
      if (animal.archivedAt) return { animal, changed: false };
      if (animal.adoptionStatus === 'Reserved' || await tx.adoptionApplication.findFirst({
        where: { animalId: id, applicationStatus: 'Approved' }, select: { id: true }
      })) {
        throw new ApiError(409, 'ANIMAL_RESERVED', 'Resolve the active adoption reservation before archiving.');
      }
      const data = { archivedAt: clock(), archiveReason: reason };
      return { animal: await tx.animal.update({ where: { id }, data, select: staffFields }), changed: true };
    }));

  router.post('/staff/animals/:animalId/restore', browser.requireCsrf, ...readStaff,
    validate({ params: animalParams }), write('ANIMAL_RESTORED', async (tx, id) => {
      await lockAnimal(tx, id);
      const animal = await tx.animal.findUnique({ where: { id }, select: staffFields });
      if (!animal.archivedAt) return { animal, changed: false };
      const data = { archivedAt: null, archiveReason: null };
      return { animal: await tx.animal.update({ where: { id }, data, select: staffFields }), changed: true };
    }));

  router.get('/staff/dashboard/animals', ...readStaff, async (_request, response) => {
    const [total, available, adopted] = await db.$transaction([
      db.animal.count({ where: { archivedAt: null } }),
      db.animal.count({ where: { ...visibleAnimal, adoptionStatus: 'Available' } }),
      db.animal.count({ where: { adoptionStatus: 'Adopted' } })
    ], snapshot);
    sendSuccess(response, { total, available, adopted });
  });

  router.get('/me/favorites', ...readFavorites, validate({ query: favoritesQuery }), async (_request, response) => {
    const query = response.locals.input.query;
    const where = { userId: response.locals.auth.user.id, animal: visibleAnimal };
    const [rows, total] = await db.$transaction([
      db.favoriteAnimal.findMany({ where, orderBy: { animalId: 'asc' }, ...pageArgs(query),
        select: { createdAt: true, animal: { select: publicFields } } }),
      db.favoriteAnimal.count({ where })
    ], snapshot);
    sendSuccess(response, { items: rows, total, page: query.page, limit: query.limit });
  });

  router.get('/me/favorites/:animalId', ...readFavorites, validate({ params: animalParams }), async (_request, response) => {
    const { animalId } = response.locals.input.params;
    const favorite = await db.favoriteAnimal.findFirst({
      where: { userId: response.locals.auth.user.id, animalId, animal: visibleAnimal }, select: { animalId: true }
    });
    sendSuccess(response, { animalId, saved: Boolean(favorite) });
  });

  router.put('/me/favorites/:animalId', browser.requireCsrf, ...readFavorites, validate({ params: animalParams }),
    async (_request, response) => {
      const { animalId } = response.locals.input.params;
      const userId = response.locals.auth.user.id;
      await db.$transaction(async (tx) => {
        await lockAnimal(tx, animalId);
        if (!await tx.animal.findUnique({ where: { id: animalId, ...visibleAnimal }, select: { id: true } })) throw animalNotFound();
        await tx.favoriteAnimal.createMany({ data: { userId, animalId }, skipDuplicates: true });
      });
      sendSuccess(response, { animalId, saved: true });
    });

  router.delete('/me/favorites/:animalId', browser.requireCsrf, ...readFavorites, validate({ params: animalParams }),
    async (_request, response) => {
      const { animalId } = response.locals.input.params;
      await db.favoriteAnimal.deleteMany({ where: { userId: response.locals.auth.user.id, animalId } });
      sendSuccess(response, { animalId, saved: false });
    });

  return router;
}
