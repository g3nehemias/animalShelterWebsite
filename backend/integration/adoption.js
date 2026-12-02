import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createDatabase } from '../src/database.js';
import { hashPassword } from '../src/modules/passwords.js';
import { serve } from './authentication.js';

const mine = '/me/applications';
const review = '/staff/applications';
const calendar = '/staff/adoption-appointments';
const metrics = '/staff/dashboard/applications';
const data = (response) => response.body.data;
const applicant = {
  firstName: 'Sample', lastName: 'Adopter', email: 'form@example.invalid', phone: '555-123-4567',
  address: '1 Example Street', city: 'Springfield', state: 'MO', zipCode: '65801',
  housingType: 'House', ownOrRent: 'Own', hasPets: false, petExperience: 'Previously adopted a dog',
  reason: 'Offer a permanent home', consentConfirmed: true
};

export function registerAdoptionTests(isolated) {
  test('Phase 4 adoption application and appointment API against isolated PostgreSQL', async (context) => {
    const database = createDatabase(isolated.runtimeConfiguration);
    const db = database.client;
    const { browser } = await serve(context, database);
    context.after(() => database.close());
    const guest = browser();
    const password = 'phase four fixture phrase';
    const passwordHash = await hashPassword(password);
    async function signIn(role, label) {
      const user = await db.user.create({ data: {
        firstName: 'Adoption', lastName: label, email: `phase4-${label}@example.invalid`, role, accountStatus: 'Active',
        passwordHash, ...(role !== 'Adopter' && { staff: { create: { position: role, employmentStatus: 'Active' } } })
      }, include: { staff: true } });
      const client = browser();
      assert.equal((await client.login(user.email, password)).status, 200);
      return { client, user };
    }
    const { client: owner, user } = await signIn('Adopter', 'owner');
    const { client: other } = await signIn('Adopter', 'other');
    const { client: staff, user: employee } = await signIn('Staff', 'reviewer');
    const { client: manager } = await signIn('Manager', 'manager');
    const createAnimal = (name, adoptionStatus = 'Available') => db.animal.create({ data: {
      name, species: 'Dog', age: 12, gender: 'Unknown', admissionDate: new Date('2026-11-28'), adoptionStatus
    } });
    const animal = await createAnimal('Adoption Cedar');
    const unavailable = await createAnimal('Adoption Aspen', 'Unavailable');
    const history = await createAnimal('Adoption Willow');
    const appointmentAnimal = await createAnimal('Adoption Birch');
    const stage = (id, action) => `${review}/${id}/${action}`;
    async function submit(client, animalId = animal.id) {
      const result = await client.write(mine, { ...applicant, animalId });
      assert.equal(result.status, 201, result.body.error?.code);
      return data(result).application;
    }
    let first;

    await context.test('submission persists owned applicant snapshots, consent and audit without reserving', async () => {
      first = await submit(owner);
      assert.equal(first.applicationStatus, 'Pending');
      assert.equal(first.animal.adoptionStatus, 'Available');
      const stored = await db.adoptionApplication.findUniqueOrThrow({ where: { id: first.id } });
      assert.equal(stored.userId, user.id);
      assert.equal(stored.applicantEmail, applicant.email);
      assert.equal(stored.petExperience, applicant.petExperience);
      assert.equal(stored.hasPets, false);
      assert.ok(stored.consentConfirmedAt);
      const event = await db.auditLog.findFirstOrThrow({ where: {
        action: 'APPLICATION_SUBMITTED', entityType: 'AdoptionApplication', entityId: first.id
      } });
      assert.equal(event.userId, user.id);
      assert.deepEqual(event.changeDetails, {});
      assert.deepEqual(data(await owner.request('GET', mine)).items.map(({ id }) => id), [first.id]);
      const publicAnimal = data(await guest.request('GET', `/animals/${animal.id}`)).animal;
      assert.equal(Object.hasOwn(publicAnimal, 'applications'), false);
      assert.equal(Object.hasOwn(publicAnimal, 'applicantEmail'), false);
    });

    await context.test('submission rejects invalid fields, missing consent, archived and unavailable animals', async () => {
      for (const invalid of [{ userId: user.id }, { consentConfirmed: false }, { phone: 'text' }, { email: 'bad' },
        { firstName: ' ' }, { ownOrRent: 'Other' }, { hasPets: 'false' }, { petExperience: '' }, { reason: ' ' }]) {
        assert.equal((await owner.write(mine, { ...applicant, animalId: animal.id, ...invalid })).status, 400);
      }
      assert.equal((await owner.write(mine, { ...applicant, animalId: unavailable.id })).status, 409);
      const archived = await createAnimal('Adoption Archived');
      assert.equal((await staff.write(`/staff/animals/${archived.id}/archive`, { reason: 'Transferred' })).status, 200);
      assert.equal((await owner.write(mine, { ...applicant, animalId: archived.id })).status, 404);
      assert.equal(await db.adoptionApplication.count({ where: { animalId: animal.id } }), 1);
    });

    await context.test('permissions, ownership and CSRF block unauthorized reads and writes', async () => {
      assert.equal((await guest.request('GET', mine)).status, 401);
      assert.equal((await guest.write(mine, { ...applicant, animalId: animal.id })).status, 401);
      assert.equal((await staff.write(mine, { ...applicant, animalId: animal.id })).status, 403);
      assert.equal((await other.request('GET', `${mine}/${first.id}`)).status, 404);
      assert.equal(data(await other.request('GET', mine)).total, 0);
      assert.equal((await other.write(`${mine}/${first.id}/cancel`, { reason: 'Withdrawn' })).status, 404);
      assert.equal((await owner.request('GET', review)).status, 403);
      assert.equal((await owner.write(stage(first.id, 'approve'))).status, 403);
      assert.equal((await staff.request('POST', stage(first.id, 'approve'))).status, 403);
      assert.equal((await staff.request('GET', `${review}?status=Reserved`)).status, 400);
      assert.equal(data(await staff.request('GET', `${review}/${first.id}`)).application.id, first.id);
    });

    await context.test('concurrent approval has one winner and cancellation of unrelated Pending preserves the reservation', async () => {
      const second = await submit(other);
      const before = data(await staff.request('GET', metrics));
      const results = await Promise.all([staff.write(stage(first.id, 'approve')), manager.write(stage(second.id, 'approve'))]);
      assert.deepEqual(results.map(({ status }) => status).sort(), [200, 409]);
      const winner = data(results.find(({ status }) => status === 200)).application;
      const loser = winner.id === first.id ? second : first;
      const winnerOwner = winner.id === first.id ? owner : other;
      const loserOwner = winner.id === first.id ? other : owner;
      assert.equal(winner.applicationStatus, 'Approved');
      assert.equal(winner.animal.adoptionStatus, 'Reserved');
      assert.ok(winner.reviewedByStaffId && winner.approvedAt);
      assert.equal(await db.adoptionApplication.count({ where: { animalId: animal.id, applicationStatus: 'Approved' } }), 1);
      assert.equal((await owner.write(mine, { ...applicant, animalId: animal.id })).status, 409);
      assert.equal((await staff.write(stage(winner.id, 'reject'), { reason: 'Wrong transition' })).status, 409);
      assert.equal((await loserOwner.write(`${mine}/${loser.id}/cancel`, { reason: ' ' })).status, 400);
      const cancelled = data(await loserOwner.write(`${mine}/${loser.id}/cancel`, { reason: 'Plans changed' })).application;
      assert.equal(cancelled.cancellationReason, 'Plans changed');
      assert.equal(cancelled.applicationStatus, 'Cancelled');
      assert.equal(cancelled.animal.adoptionStatus, 'Reserved');
      assert.equal((await db.adoptionApplication.findUnique({ where: { id: winner.id } })).applicationStatus, 'Approved');
      const reserved = data(await staff.request('GET', metrics));
      assert.deepEqual(reserved, { ...before, pending: before.pending - 2, approved: before.approved + 1, cancelled: before.cancelled + 1 });
      const released = data(await winnerOwner.write(`${mine}/${winner.id}/cancel`, { reason: 'Moved away' })).application;
      assert.equal(released.animal.adoptionStatus, 'Available');
      assert.equal(released.approvedAt, winner.approvedAt);
      assert.equal(released.cancellationReason, 'Moved away');
      assert.equal((await staff.write(stage(winner.id, 'complete'))).status, 409);
    });

    await context.test('rejection requires a reason and leaves the animal available', async () => {
      const rejected = await submit(owner);
      assert.equal((await staff.write(stage(rejected.id, 'reject'), { reason: ' ' })).status, 400);
      const result = data(await staff.write(stage(rejected.id, 'reject'), { reason: 'Housing requirements' })).application;
      assert.equal(result.applicationStatus, 'Rejected');
      assert.equal(result.rejectionReason, 'Housing requirements');
      assert.equal(result.cancellationReason, null);
      assert.equal(result.animal.adoptionStatus, 'Available');
      assert.equal((await staff.write(stage(rejected.id, 'approve'))).status, 409);
    });

    await context.test('appointments validate relationships and persist schedules, notes, reassignment, outcomes and cancellation', async () => {
      const application = await submit(owner, appointmentAnimal.id);
      const employees = data(await staff.request('GET', `${calendar}/employees`)).items;
      const secondEmployee = employees.find(({ user }) => user.lastName === 'manager');
      const payload = { applicationId: application.id, animalId: appointmentAnimal.id, staffId: employee.staff.id,
        appointmentType: 'Meet and Greet', appointmentDate: new Date(Date.now() + 86400000).toISOString(), notes: 'Internal note' };
      assert.equal((await owner.request('GET', calendar)).status, 403);
      assert.equal((await owner.write(calendar, payload)).status, 403);
      assert.equal((await staff.write(calendar, { ...payload, animalId: animal.id })).status, 404);
      assert.equal((await staff.write(calendar, { ...payload, staffId: 2147483647 })).status, 400);
      assert.equal((await staff.write(calendar, { ...payload, appointmentDate: '2020-01-01T12:00:00Z' })).status, 400);
      assert.equal((await staff.write(calendar, { ...payload, appointmentType: 'Veterinary Visit' })).status, 400);
      const scheduled = await staff.write(calendar, payload);
      assert.equal(scheduled.status, 201);
      const { id } = data(scheduled).appointment;
      const edit = (body) => staff.write(`${calendar}/${id}`, body, 'PATCH');
      const date = new Date(Date.now() + 172800000).toISOString();
      const changed = data(await edit({ action: 'reschedule', staffId: secondEmployee.id, appointmentDate: date })).appointment;
      assert.equal(changed.staffId, secondEmployee.id);
      assert.equal(changed.appointmentDate, date);
      assert.equal(changed.notes, payload.notes);
      assert.equal(data(await edit({ action: 'note', notes: 'Updated note' })).appointment.notes, 'Updated note');
      const cancelled = data(await staff.write(calendar, payload)).appointment;
      assert.equal(data(await staff.write(`${calendar}/${cancelled.id}`, { action: 'cancel', reason: 'Adopter travel' }, 'PATCH')).appointment.outcome, 'Adopter travel');
      const completed = data(await edit({ action: 'complete', outcome: 'Visit went well' })).appointment;
      assert.equal(completed.appointmentStatus, 'Completed');
      assert.equal(completed.outcome, 'Visit went well');
      assert.equal((await edit({ action: 'reschedule', staffId: employee.staff.id, appointmentDate: date })).status, 409);
      const tracked = data(await owner.request('GET', `${mine}/${application.id}`)).application.appointments;
      assert.deepEqual(tracked.map(({ appointmentStatus }) => appointmentStatus), ['Cancelled', 'Completed']);
      assert.equal(tracked.some((item) => 'notes' in item || 'outcome' in item), false);
      assert.equal(await db.medicalAppointment.count({ where: { animalId: appointmentAnimal.id } }), 0);
      assert.equal(await db.auditLog.count({ where: { entityType: 'AdoptionAppointment', entityId: id } }), 4);
    });

    await context.test('completion adopts the animal, closes competing applications, and retains archived names and metrics', async () => {
      const winner = await submit(owner, history.id);
      const competing = await submit(other, history.id);
      const appointment = data(await staff.write(calendar, { applicationId: competing.id, animalId: history.id,
        staffId: employee.staff.id, appointmentDate: new Date(Date.now() + 86400000).toISOString(),
        appointmentType: 'Adoption Interview' })).appointment;
      assert.equal((await staff.write(stage(winner.id, 'complete'))).status, 409);
      const before = data(await staff.request('GET', metrics));
      const approved = data(await staff.write(stage(winner.id, 'approve'))).application;
      assert.equal((await other.request('GET', `${mine}/${competing.id}`)).body.data.application.applicationStatus, 'Pending');
      const completed = data(await staff.write(stage(winner.id, 'complete'))).application;
      assert.equal(completed.applicationStatus, 'Completed');
      assert.equal(completed.animal.adoptionStatus, 'Adopted');
      assert.equal(completed.approvedAt, approved.approvedAt);
      assert.ok(completed.adoptionCompletionDate);
      const rejected = data(await other.request('GET', `${mine}/${competing.id}`)).application;
      assert.equal(rejected.applicationStatus, 'Rejected');
      assert.match(rejected.rejectionReason, /another application/);
      assert.equal((await db.adoptionAppointment.findUnique({ where: { id: appointment.id } })).appointmentStatus, 'Cancelled');

      const { client: newAdopter } = await signIn('Adopter', 'after-completion');
      const applicationWhere = { id: winner.id };
      const animalWhere = { id: history.id };
      const applicationsForAnimal = { animalId: history.id };
      const applicationBefore = await db.adoptionApplication.findUniqueOrThrow({ where: applicationWhere });
      const animalBefore = await db.animal.findUniqueOrThrow({ where: animalWhere });
      const countBefore = await db.adoptionApplication.count({ where: applicationsForAnimal });
      assert.equal(applicationBefore.applicationStatus, 'Completed');
      assert.equal(animalBefore.adoptionStatus, 'Adopted');

      const blocked = await newAdopter.write(mine, { ...applicant, animalId: history.id });
      assert.equal(blocked.status, 409);
      assert.equal(blocked.body.error.code, 'ADOPTION_CONFLICT');
      assert.equal(await db.adoptionApplication.count({ where: applicationsForAnimal }), countBefore);
      assert.deepEqual(await db.adoptionApplication.findUniqueOrThrow({ where: applicationWhere }), applicationBefore);
      assert.deepEqual(await db.animal.findUniqueOrThrow({ where: animalWhere }), animalBefore);

      assert.equal((await owner.write(`${mine}/${winner.id}/cancel`, { reason: 'Too late' })).status, 409);
      assert.equal((await staff.write(`/staff/animals/${history.id}/archive`, { reason: 'Adopted' })).status, 200);
      assert.equal((await guest.request('GET', `/animals/${history.id}`)).status, 404);
      const archive = data(await staff.request('GET', `${review}?animalId=${history.id}&status=Completed`));
      assert.equal(archive.items[0].animal.name, history.name);
      assert.equal(data(await owner.request('GET', `${mine}/${winner.id}`)).application.animal.name, history.name);
      assert.ok(data(await staff.request('GET', `${calendar}?animalId=${history.id}`)).items.every(({ animal }) => animal.name === history.name));
      assert.deepEqual(data(await staff.request('GET', metrics)),
        { ...before, pending: before.pending - 2, rejected: before.rejected + 1, completed: before.completed + 1 });
      assert.equal((await owner.request('GET', metrics)).status, 403);
    });
  });
}
