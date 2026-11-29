import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createDatabase } from '../src/database.js';
import { hashPassword } from '../src/modules/passwords.js';
import { serve } from './authentication.js';

const animal = {
  name: 'Juniper', species: 'Dog', breed: 'Collie', gender: 'Female', age: 18, size: 'Medium',
  description: 'Friendly and curious.', color: 'Brown', location: 'Springfield', admissionDate: '2026-11-29',
  intakeWeightLb: 26.75, photoUrl: 'https://example.invalid/photo.jpg'
};
const staffPath = '/staff/animals';
const publicPath = '/animals';
const data = (response) => response.body.data;

export function registerAnimalTests(isolated) {
  test('Phase 3 animal catalog against isolated PostgreSQL', async (context) => {
    const database = createDatabase(isolated.runtimeConfiguration);
    const db = database.client;
    const { browser } = await serve(context, database);
    context.after(() => database.close());
    const guest = browser();
    async function signIn(role, label) {
      const email = `phase3-${label}@example.invalid`;
      const password = 'phase three fixture phrase';
      const user = await db.user.create({ data: {
        firstName: 'Catalog', lastName: 'Test', phone: '555-123-4567', email, role, accountStatus: 'Active',
        passwordHash: await hashPassword(password),
        ...(role !== 'Adopter' && { staff: { create: { position: 'Catalog staff', employmentStatus: 'Active' } } })
      } });
      const client = browser();
      assert.equal((await client.login(email, password)).status, 200);
      return { client, user };
    }
    const { client: staff, user: employee } = await signIn('Staff', 'staff');
    const { client: manager } = await signIn('Manager', 'manager');
    const { client: adopter, user } = await signIn('Adopter', 'one');
    const { client: other } = await signIn('Adopter', 'two');
    let id;
    let secondId;

    await context.test('public reads are anonymous and staff writes enforce CSRF, role, validation and audit', async () => {
      assert.equal((await guest.request('GET', staffPath)).status, 401);
      assert.equal((await adopter.request('GET', staffPath)).status, 403);
      assert.equal((await guest.write(staffPath, animal)).status, 401);
      assert.equal((await adopter.write(staffPath, animal)).status, 403);
      assert.equal((await staff.request('POST', staffPath, animal, { Origin: 'http://localhost:5173' })).status, 403);
      assert.equal((await staff.write(staffPath, { ...animal, age: -1 })).status, 400);
      assert.equal((await staff.write(staffPath, { ...animal, adoptionStatus: 'Adopted' })).status, 400);
      const response = await staff.write(staffPath, animal);
      assert.equal(response.status, 201);
      ({ id } = data(response).animal);
      assert.equal(data(response).animal.adoptionStatus, 'Available');
      assert.equal(Number(data(response).animal.intakeWeightLb), animal.intakeWeightLb);
      const detail = await guest.request('GET', `${publicPath}/${id}`);
      assert.equal(detail.status, 200);
      assert.equal(data(detail).animal.name, animal.name);
      for (const field of ['archivedAt', 'archiveReason', 'admissionDate', 'intakeWeightLb']) {
        assert.equal(Object.hasOwn(data(detail).animal, field), false);
      }
      const event = await db.auditLog.findFirst({ where: { entityType: 'Animal', entityId: id, action: 'ANIMAL_CREATED' } });
      assert.equal(event.userId, employee.id);
      assert.deepEqual(event.changeDetails, {});
    });

    await context.test('profile updates use the allowed fields and preserve adoption state', async () => {
      assert.equal((await adopter.write(`${staffPath}/${id}`, { color: 'Black' }, 'PATCH')).status, 403);
      assert.equal((await manager.write(`${staffPath}/${id}`, { adoptionStatus: 'Reserved' }, 'PATCH')).status, 400);
      assert.equal((await staff.write(`${staffPath}/${id}`, { gender: 'Invalid' }, 'PATCH')).status, 400);
      const result = await manager.write(`${staffPath}/${id}`, { color: 'Black', description: 'Updated description.' }, 'PATCH');
      assert.equal(result.status, 200);
      assert.equal(data(result).animal.adoptionStatus, 'Available');
      assert.equal((await db.animal.findUnique({ where: { id } })).description, 'Updated description.');
      assert.equal((await guest.request('GET', '/animals/2147483648')).status, 400);
      assert.equal((await staff.request('GET', '/staff/animals/2147483647')).status, 404);
    });

    await context.test('search combines case-insensitive fields, age, status and stable pagination', async () => {
      secondId = data(await staff.write(staffPath, { ...animal, name: 'Maple', age: 20 })).animal.id;
      await staff.write(staffPath, { ...animal, name: 'Spruce', age: 30, size: 'Large' });
      const filter = 'q=CoLL&species=dog&breed=collie&location=springfield&gender=Female&size=Medium&minAge=18&maxAge=20&status=Available&limit=1';
      const first = data(await guest.request('GET', `${publicPath}?${filter}&page=1`));
      const second = data(await guest.request('GET', `${publicPath}?${filter}&page=2`));
      assert.equal(first.total, 2);
      assert.deepEqual(first.items.map((item) => item.id), [id]);
      assert.deepEqual(second.items.map((item) => item.id), [secondId]);
      assert.equal(data(await guest.request('GET', `${publicPath}?q=junip`)).total, 1);
      assert.equal(data(await guest.request('GET', `${publicPath}?q=%25`)).total, 0);
      assert.equal((await guest.request('GET', `${publicPath}?minAge=30&maxAge=10`)).status, 400);
      assert.equal((await guest.request('GET', `${publicPath}?limit=101`)).status, 400);
    });

    await context.test('favorites are owner-scoped, constrained at the database and safe to retry', async () => {
      const path = `/me/favorites/${id}`;
      assert.equal((await guest.request('GET', '/me/favorites')).status, 401);
      assert.equal((await adopter.write(path, undefined, 'PUT')).status, 200);
      assert.equal((await adopter.write(path, undefined, 'PUT')).status, 200);
      assert.equal(await db.favoriteAnimal.count({ where: { userId: user.id, animalId: id } }), 1);
      await assert.rejects(db.favoriteAnimal.create({ data: { userId: user.id, animalId: id } }), { code: 'P2002' });
      assert.equal(data(await other.request('GET', path)).saved, false);
      assert.equal((await other.write(path, undefined, 'DELETE')).status, 200);
      const saved = data(await adopter.request('GET', '/me/favorites?limit=1'));
      assert.equal(saved.total, 1);
      assert.equal(saved.items[0].animal.id, id);
      assert.ok(saved.items[0].createdAt);
      assert.equal((await adopter.write(path, undefined, 'DELETE')).status, 200);
      assert.equal(data(await adopter.request('GET', path)).saved, false);
    });

    await context.test('archive requires a reason, hides public and favorite records and supports restoration', async () => {
      const favoritePath = `/me/favorites/${id}`;
      await adopter.write(favoritePath, undefined, 'PUT');
      assert.equal((await staff.write(`${staffPath}/${id}/archive`, { reason: '   ' })).status, 400);
      const archived = await staff.write(`${staffPath}/${id}/archive`, { reason: 'Transferred to partner shelter' });
      assert.ok(data(archived).animal.archivedAt);
      assert.equal(data(archived).animal.archiveReason, 'Transferred to partner shelter');
      assert.equal((await guest.request('GET', `${publicPath}/${id}`)).status, 404);
      assert.equal(data(await guest.request('GET', `${publicPath}?q=Juniper`)).total, 0);
      assert.equal(data(await staff.request('GET', `${staffPath}?archived=true&q=Juniper`)).total, 1);
      assert.equal((await other.write(favoritePath, undefined, 'PUT')).status, 404);
      assert.equal(data(await adopter.request('GET', '/me/favorites')).total, 0);
      assert.equal((await staff.write(`${staffPath}/${id}/restore`)).status, 200);
      assert.equal((await guest.request('GET', `${publicPath}/${id}`)).status, 200);
      assert.equal(data(await adopter.request('GET', '/me/favorites')).total, 1);
    });

    await context.test('archive cannot bypass an active reservation and dashboard reports persisted counts', async () => {
      await db.animal.update({ where: { id }, data: { adoptionStatus: 'Reserved' } });
      assert.equal((await staff.write(`${staffPath}/${id}/archive`, { reason: 'Transfer' })).status, 409);
      assert.equal(data(await guest.request('GET', `${publicPath}?status=Reserved&q=Juniper`)).total, 1);
      await db.adoptionApplication.create({ data: {
        userId: user.id, animalId: secondId, applicationDate: new Date('2026-11-29'), applicationStatus: 'Reserved',
        applicantFirstName: 'Catalog', applicantLastName: 'Test', applicantEmail: 'catalog@example.invalid',
        applicantPhone: '555-123-4567', applicantAddress: 'Example Street', applicantCity: 'Springfield',
        applicantState: 'MO', applicantZipCode: '65801', housingType: 'House', ownOrRent: 'Own', hasPets: false,
        petExperience: 'Previous pets', reason: 'Adopt', consentConfirmed: true, consentConfirmedAt: new Date(), approvedAt: new Date()
      } });
      assert.equal((await staff.write(`${staffPath}/${secondId}/archive`, { reason: 'Transfer' })).status, 409);
      const metricsPath = '/staff/dashboard/animals';
      assert.equal((await adopter.request('GET', metricsPath)).status, 403);
      const before = data(await manager.request('GET', metricsPath));
      await db.animal.update({ where: { id }, data: { adoptionStatus: 'Adopted' } });
      assert.equal((await staff.write(`${staffPath}/${id}/archive`, { reason: 'Preserve history' })).status, 200);
      const after = data(await manager.request('GET', metricsPath));
      assert.deepEqual(after, { ...before, total: before.total - 1, adopted: before.adopted + 1 });
    });
  });
}
