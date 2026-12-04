import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { createDatabase } from '../src/database.js';
import { lockAccount } from '../src/modules/account-store.js';
import { hashPassword } from '../src/modules/passwords.js';
import { serve } from './authentication.js';
import { IntegrationDatabase } from './database.js';

const globalRecords = '/staff/medical-records';
const veterinarians = `${globalRecords}/veterinarians`;
const animalPath = (id) => `/staff/animals/${id}`;
const records = (id) => `${animalPath(id)}/medical-records`;
const staffSummary = (id) => `${animalPath(id)}/health-summary`;
const publicSummary = (id) => `/animals/${id}/health-summary`;
const defaultSummary = {
  vaccinationStatus: 'Unknown', spayNeuterStatus: 'Unknown', generalHealthSummary: null,
  dietaryRequirements: null, behavioralSummary: null, specialCareRequirements: null
};

function checked(response, status = 200) {
  assert.equal(response.status, status, response.body.error?.message);
  return response.body.data;
}

export function registerMedicalTests(isolated) {
  test('Phase 6B medical records and health summaries on isolated PostgreSQL', async (context) => {
    const database = createDatabase(isolated.runtimeConfiguration);
    context.after(() => database.close());
    const db = database.client;
    const { browser, logs } = await serve(context, database, Date.parse('2026-12-02T05:59:00Z'));
    const password = 'clinical test fixture passphrase';
    const passwordHash = await hashPassword(password);
    async function employee(label, { role = 'Staff', isVeterinarian = false, accountStatus = 'Active', employmentStatus = 'Active' } = {}) {
      const user = await db.user.create({
        data: { firstName: 'Clinic', lastName: label, email: `phase6b-${label}@example.invalid`, passwordHash, role, accountStatus,
          ...(role !== 'Adopter' && { staff: { create: { position: label, employmentStatus, isVeterinarian } } }) },
        include: { staff: true }
      });
      const client = browser();
      assert.equal((await client.login(user.email, password)).status,
        accountStatus === 'Active' && employmentStatus === 'Active' ? 200 : 401);
      return { user, client };
    }
    const staff = await employee('recorder');
    const vet = await employee('veterinarian', { isVeterinarian: true });
    const manager = await employee('manager', { role: 'Manager' });
    const admin = await employee('administrator', { role: 'Administrator' });
    const adopter = await employee('adopter', { role: 'Adopter' });
    const inactiveVet = await employee('inactive-vet', { isVeterinarian: true, employmentStatus: 'Inactive' });
    const disabledVet = await employee('disabled-vet', { isVeterinarian: true, accountStatus: 'Inactive' });
    const guest = browser();
    const newAnimal = (name, adoptionStatus = 'Available') => db.animal.create({ data: {
      name, species: 'Dog', age: 12, gender: 'Unknown', admissionDate: new Date('2026-11-02'), adoptionStatus
    } });
    const animal = await newAnimal('Clinic Atlas');
    const other = await newAnimal('Clinic Willow');
    const unavailable = await newAnimal('Clinic Private', 'Unavailable');
    const payload = { veterinarianId: vet.user.staff.id, recordType: 'Vaccination', examinationDate: '2026-12-01',
      vaccinationDetails: 'Internal vaccination record', diagnosis: 'Private diagnosis',
      medicationDetails: 'Private medication', treatmentDetails: 'Private treatment', notes: 'Private clinical note',
      nextDueDate: '2027-12-01' };
    const writeSummary = (client, id, data) => client.write(staffSummary(id), data, 'PATCH');

    function expectError(response, status, code) {
      assert.equal(response.status, status, response.body.error?.message);
      assert.equal(response.body.error.code, code);
    }

    await context.test('enforces employee roles, CSRF and administrator-only eligibility management', async () => {
      for (const route of [globalRecords, veterinarians, records(animal.id), staffSummary(animal.id)]) {
        expectError(await guest.request('GET', route), 401, 'AUTHENTICATION_REQUIRED');
        expectError(await adopter.client.request('GET', route), 403, 'FORBIDDEN');
        for (const { client } of [staff, manager, admin]) checked(await client.request('GET', route));
      }
      expectError(await guest.write(records(animal.id), payload), 401, 'AUTHENTICATION_REQUIRED');
      expectError(await adopter.client.write(records(animal.id), payload), 403, 'FORBIDDEN');
      expectError(await writeSummary(adopter.client, animal.id, { version: 0, vaccinationStatus: 'UpToDate' }), 403, 'FORBIDDEN');
      const allowedOrigin = { Origin: 'http://localhost:5173' };
      expectError(await staff.client.request('POST', records(animal.id), payload, allowedOrigin), 403, 'CSRF_INVALID');
      expectError(await staff.client.request('PATCH', staffSummary(animal.id), { version: 0 }, allowedOrigin), 403, 'CSRF_INVALID');
      for (const { client } of [staff, manager]) {
        expectError(await client.write(`/staff/users/${vet.user.id}`, { isVeterinarian: false }, 'PATCH'), 403, 'FORBIDDEN');
      }
      const response = await staff.client.request('GET', veterinarians + '?q=Clinic');
      assert.equal(response.headers.get('cache-control'), 'no-store');
      assert.deepEqual(checked(response).items, [{ id: vet.user.staff.id, fullName: vet.user.fullName }]);
    });

    let firstRecord;
    await context.test('ordinary Staff can create on behalf of a veterinarian and see stable filtered clinical history', async () => {
      firstRecord = checked(await staff.client.write(records(animal.id), payload), 201).record;
      assert.equal(firstRecord.examinationDate, payload.examinationDate);
      assert.equal(firstRecord.nextDueDate, payload.nextDueDate);
      assert.deepEqual(firstRecord.veterinarian, { id: vet.user.staff.id, user: { fullName: vet.user.fullName } });
      assert.deepEqual(checked(await guest.request('GET', publicSummary(animal.id))), { summary: defaultSummary });
      const audit = await db.auditLog.findFirstOrThrow({
        where: { entityId: firstRecord.id, entityType: 'MedicalRecord', action: 'MEDICAL_RECORD_CREATED' }
      });
      assert.equal(audit.userId, staff.user.id);
      assert.notEqual(audit.userId, vet.user.id);
      assert.deepEqual(audit.changeDetails, {});
      const second = checked(await manager.client.write(records(animal.id), { ...payload, recordType: 'Medication' }), 201).record;
      checked(await admin.client.write(records(other.id), payload), 201);
      const page = checked(await staff.client.request('GET',
        `${globalRecords}?q=atlas&veterinarianId=${vet.user.staff.id}&from=2026-12-01&to=2026-12-01&limit=1`));
      assert.equal(page.total, 2);
      assert.deepEqual(page.items.map(({ id }) => id), [second.id]);
      const history = checked(await staff.client.request('GET', records(animal.id) + '?recordType=Vaccination&limit=1'));
      assert.deepEqual(history.items.map(({ id }) => id), [firstRecord.id]);
      assert.deepEqual(checked(await staff.client.request('GET', globalRecords + '?q=%25')).items, []);
    });

    await context.test('rejects invalid clinical input and all ineligible veterinarian states', async () => {
      for (const { user } of [staff, inactiveVet, disabledVet, adopter]) {
        expectError(await staff.client.write(records(animal.id), { ...payload, veterinarianId: user.staff?.id ?? 2147483647 }),
          409, 'VETERINARIAN_INELIGIBLE');
      }
      for (const changes of [
        { examinationDate: '2026-12-02' }, { examinationDate: '2026-11-31' }, { nextDueDate: '2026-11-01' },
        { recordType: 'Medication', medicationDetails: null }, { recordType: 'Unknown' },
        { vaccinationDetails: ' ' }, { notes: 'x'.repeat(2001) }, { recordedByUserId: staff.user.id }
      ]) expectError(await staff.client.write(records(animal.id), { ...payload, ...changes }), 400, 'VALIDATION_ERROR');
      expectError(await staff.client.request('GET', records(2147483647)), 404, 'ANIMAL_NOT_FOUND');
      expectError(await staff.client.write(records(2147483647), payload), 404, 'ANIMAL_NOT_FOUND');
    });

    await context.test('persists exactly the public allowlist and keeps internal metadata out of public resources', async () => {
      assert.deepEqual(checked(await staff.client.request('GET', staffSummary(animal.id))), { summary: defaultSummary, version: 0 });
      const changes = {
        vaccinationStatus: 'UpToDate', spayNeuterStatus: 'Neutered', generalHealthSummary: 'Ready for adoption',
        dietaryRequirements: 'Special diet', behavioralSummary: 'Shy with visitors', specialCareRequirements: 'Quiet space'
      };
      const saved = checked(await writeSummary(staff.client, animal.id, { ...changes, version: 0 }));
      assert.deepEqual(saved, { summary: changes, version: 1 });
      assert.deepEqual(checked(await guest.request('GET', publicSummary(animal.id))), { summary: changes });
      assert.deepEqual(checked(await adopter.client.request('GET', publicSummary(animal.id))), { summary: changes });
      expectError(await guest.request('GET', publicSummary(unavailable.id)), 404, 'ANIMAL_NOT_FOUND');
      expectError(await writeSummary(staff.client, animal.id, { version: 1, notes: 'private' }), 400, 'VALIDATION_ERROR');
      const detail = checked(await guest.request('GET', `/animals/${animal.id}`)).animal;
      assert.ok(!Object.hasOwn(detail, 'medicalRecords') && !Object.hasOwn(detail, 'healthSummaryVersion'));
      const list = JSON.stringify(checked(await guest.request('GET', '/animals?q=Clinic')));
      for (const value of [payload.notes, payload.medicationDetails, payload.diagnosis, payload.treatmentDetails, vet.user.fullName]) {
        assert.ok(!list.includes(value));
      }
      const audit = await db.auditLog.findFirstOrThrow({
        where: { entityType: 'Animal', entityId: animal.id, action: 'ANIMAL_HEALTH_SUMMARY_UPDATED' }
      });
      assert.equal(audit.userId, staff.user.id);
      assert.deepEqual(audit.changeDetails, {});
      assert.deepEqual(checked(await writeSummary(staff.client, animal.id, { version: 1, behavioralSummary: changes.behavioralSummary })),
        { summary: changes, version: 1 });
    });

    await context.test('adopter applications, appointment history and favorites preserve their public projections', async (t) => {
      // Adoption and favorites use the wall clock, so issue sessions using that same clock.
      const { browser: currentBrowser } = await serve(t, database);
      const owner = currentBrowser();
      const reviewer = currentBrowser();
      checked(await owner.login(adopter.user.email, password));
      checked(await reviewer.login(staff.user.email, password));
      const veterinary = await db.medicalAppointment.create({ data: {
        animalId: animal.id, veterinarianId: vet.user.staff.id, appointmentDate: new Date('2026-11-20T16:00:00Z'),
        appointmentStatus: 'Completed', appointmentReason: 'Private veterinary appointment reason',
        appointmentOutcome: 'Private veterinary appointment outcome'
      } });
      const summary = checked(await guest.request('GET', publicSummary(animal.id))).summary;
      assert.deepEqual(Object.keys(summary).sort(), Object.keys(defaultSummary).sort());
      const appointmentNote = 'Private adoption appointment note';
      const privateFields = [
        'medicalRecords', 'medicalAppointments', 'diagnosis', 'notes', 'recordType', 'nextDueDate', 'vaccinationDetails',
        'medicationDetails', 'treatmentDetails', 'veterinarian', 'veterinarianId', 'appointmentReason', 'appointmentOutcome',
        'healthSummaryVersion', 'version'
      ];
      const privateValues = [
        payload.diagnosis, payload.notes, payload.vaccinationDetails, payload.medicationDetails, payload.treatmentDetails,
        vet.user.fullName, veterinary.appointmentReason, veterinary.appointmentOutcome, veterinary.appointmentDate.toISOString(),
        appointmentNote
      ];
      function assertPublicResponse(data) {
        const json = JSON.stringify(data);
        for (const field of privateFields) assert.ok(!json.includes(`${JSON.stringify(field)}:`), `Unexpected field ${field}`);
        for (const value of privateValues) assert.ok(!json.includes(value), 'Unexpected private clinical value');
      }

      const favoritePath = `/me/favorites/${animal.id}`;
      const saved = checked(await owner.write(favoritePath, undefined, 'PUT'));
      assert.deepEqual(saved, { animalId: animal.id, saved: true });
      assert.deepEqual(checked(await owner.request('GET', favoritePath)), saved);
      const favorite = checked(await owner.request('GET', '/me/favorites?limit=1'));
      assertPublicResponse(favorite);
      assert.equal(favorite.total, 1);
      const catalogAnimal = checked(await guest.request('GET', `/animals/${animal.id}`)).animal;
      assert.deepEqual(favorite.items[0].animal, catalogAnimal);
      assert.deepEqual(Object.keys(catalogAnimal).sort(), [
        'id', 'name', 'species', 'breed', 'age', 'gender', 'size', 'description', 'color', 'location', 'photoUrl', 'adoptionStatus'
      ].sort());

      const { application } = checked(await owner.write('/me/applications', {
        animalId: animal.id, firstName: adopter.user.firstName, lastName: adopter.user.lastName, email: adopter.user.email,
        phone: '555-123-4567', address: '1 Example Street', city: 'Springfield', state: 'MO', zipCode: '65801',
        housingType: 'House', ownOrRent: 'Own', hasPets: false, petExperience: 'Previously adopted a dog',
        reason: 'Offer a permanent home', consentConfirmed: true
      }), 201);
      assertPublicResponse(application);
      const adoptionDate = new Date(Date.now() + 86_400_000).toISOString();
      const { appointment } = checked(await reviewer.write('/staff/adoption-appointments', {
        applicationId: application.id, animalId: animal.id, staffId: staff.user.staff.id,
        appointmentDate: adoptionDate, appointmentType: 'Meet and Greet', notes: appointmentNote
      }), 201);
      const visibleAppointment = { id: appointment.id, applicationId: application.id, animalId: animal.id,
        appointmentDate: adoptionDate, appointmentType: 'Meet and Greet', appointmentStatus: 'Scheduled' };
      const visibleAnimal = { id: animal.id, name: animal.name, archivedAt: null, adoptionStatus: 'Available' };
      const listing = checked(await owner.request('GET', `/me/applications?animalId=${animal.id}`));
      assertPublicResponse(listing);
      assert.equal(listing.total, 1);
      assert.equal(listing.items[0].id, application.id);
      const { application: detail } = checked(await owner.request('GET', `/me/applications/${application.id}`));
      assertPublicResponse(detail);
      for (const item of [listing.items[0], detail]) {
        assert.deepEqual(item.animal, visibleAnimal);
        assert.deepEqual(item.appointments, [visibleAppointment]);
      }
      expectError(await owner.request('GET', '/staff/adoption-appointments'), 403, 'FORBIDDEN');

      const review = `/staff/applications/${application.id}`;
      checked(await reviewer.write(`${review}/approve`));
      checked(await reviewer.write(`${review}/complete`));
      const history = checked(await owner.request('GET', `/me/applications?animalId=${animal.id}&status=Completed`));
      assertPublicResponse(history);
      assert.equal(history.total, 1);
      const [completed] = history.items;
      assert.equal(completed.id, application.id);
      assert.equal(completed.applicationStatus, 'Completed');
      assert.ok(completed.adoptionCompletionDate);
      assert.deepEqual(completed.animal, { ...visibleAnimal, adoptionStatus: 'Adopted' });
      assert.deepEqual(completed.appointments, [{ ...visibleAppointment, appointmentStatus: 'Cancelled' }]);
      const adoptedFavorites = checked(await owner.request('GET', '/me/favorites'));
      assertPublicResponse(adoptedFavorites);
      assert.deepEqual(adoptedFavorites.items[0].animal, { ...catalogAnimal, adoptionStatus: 'Adopted' });
      assert.deepEqual(checked(await owner.request('GET', publicSummary(animal.id))), { summary });
    });

    await context.test('concurrent summary edits reject stale data and allow explicit clearing after reload', async () => {
      const edits = await Promise.all([
        writeSummary(staff.client, animal.id, { version: 1, generalHealthSummary: 'First edit' }),
        writeSummary(manager.client, animal.id, { version: 1, dietaryRequirements: null })
      ]);
      assert.deepEqual(edits.map(({ status }) => status).sort(), [200, 409]);
      expectError(edits.find(({ status }) => status === 409), 409, 'HEALTH_SUMMARY_STALE');
      const winner = checked(edits.find(({ status }) => status === 200));
      assert.deepEqual(checked(await staff.client.request('GET', staffSummary(animal.id))), winner);
      assert.equal(await db.auditLog.count({ where: { entityId: animal.id, action: 'ANIMAL_HEALTH_SUMMARY_UPDATED' } }), 2);
      const cleared = checked(await writeSummary(admin.client, animal.id, { version: 2, specialCareRequirements: null }));
      assert.equal(cleared.version, 3);
      assert.equal(cleared.summary.specialCareRequirements, null);
    });

    async function waitForBlockedPid(blockerPid) {
      const deadline = Date.now() + 2000;
      for (;;) {
        const [waiting] = await db.$queryRaw`SELECT pid FROM pg_stat_activity
          WHERE datname = current_database() AND wait_event_type = 'Lock'
            AND ${blockerPid} = ANY(pg_blocking_pids(pg_stat_activity.pid))`;
        if (waiting) return waiting.pid;
        assert.ok(Date.now() < deadline, 'Expected the request to wait on the concurrent change.');
        await delay(25);
      }
    }

    async function blockedWrite(change, request, beforeRelease) {
      const locked = Promise.withResolvers();
      const release = Promise.withResolvers();
      const holding = db.$transaction(async (tx) => {
        await change(tx);
        const [{ pid }] = await tx.$queryRaw`SELECT pg_backend_pid() AS pid`;
        locked.resolve(pid);
        await release.promise;
      });
      void holding.catch(locked.reject);
      let pending;
      try {
        const pid = await locked.promise;
        pending = request();
        void pending.catch(() => {});
        const waitingPid = await waitForBlockedPid(pid);
        if (beforeRelease) await beforeRelease(waitingPid);
      } finally {
        release.resolve();
        await holding;
        await pending?.catch(() => {});
      }
      return pending;
    }

    await context.test('serializes archive with medical creation and preserves authorized history', async () => {
      expectError(await blockedWrite(
        (tx) => tx.animal.update({ where: { id: animal.id }, data: { archivedAt: new Date(), archiveReason: 'Fixture archive' } }),
        () => staff.client.write(records(animal.id), payload)
      ), 409, 'ANIMAL_ARCHIVED');
      expectError(await writeSummary(staff.client, animal.id, { version: 3, generalHealthSummary: null }), 409, 'ANIMAL_ARCHIVED');
      expectError(await guest.request('GET', publicSummary(animal.id)), 404, 'ANIMAL_NOT_FOUND');
      assert.equal(checked(await staff.client.request('GET', records(animal.id))).total, 2);
      assert.equal(checked(await manager.client.request('GET', staffSummary(animal.id))).version, 3);
    });

    await context.test('rechecks concurrent veterinarian changes and preserves old records after revocation', async () => {
      expectError(await blockedWrite(
        (tx) => tx.staff.update({ where: { id: vet.user.staff.id }, data: { isVeterinarian: false } }),
        () => staff.client.write(records(other.id), payload)
      ), 409, 'VETERINARIAN_INELIGIBLE');
      const history = checked(await staff.client.request('GET', records(animal.id)));
      assert.equal(history.items.find(({ id }) => id === firstRecord.id).veterinarianId, vet.user.staff.id);
      assert.deepEqual(checked(await staff.client.request('GET', veterinarians + '?q=Clinic')).items, []);
      checked(await admin.client.write(`/staff/users/${vet.user.id}`, { isVeterinarian: true }, 'PATCH'));
      assert.equal(await db.medicalRecord.count({ where: { animalId: other.id } }), 1);
    });

    await context.test('rolls back record and summary writes when audit insertion fails and keeps logs redacted', async () => {
      await isolated.query(`ALTER TABLE audit_logs ADD CONSTRAINT phase6b_test_reject_audit
        CHECK (action NOT IN ('MEDICAL_RECORD_CREATED', 'ANIMAL_HEALTH_SUMMARY_UPDATED')) NOT VALID;`);
      try {
        expectError(await staff.client.write(records(other.id), payload), 500, 'INTERNAL_ERROR');
        expectError(await writeSummary(staff.client, other.id, { version: 0, generalHealthSummary: 'Never committed' }), 500, 'INTERNAL_ERROR');
        assert.equal(await db.medicalRecord.count({ where: { animalId: other.id } }), 1);
        assert.deepEqual(checked(await staff.client.request('GET', staffSummary(other.id))), { summary: defaultSummary, version: 0 });
        assert.equal(await db.auditLog.count({ where: { entityId: other.id, action: 'ANIMAL_HEALTH_SUMMARY_UPDATED' } }), 0);
        assert.ok(logs.every((event) => Object.keys(event).every((key) => ['event', 'requestId', 'status', 'code'].includes(key))));
      } finally {
        await isolated.query('ALTER TABLE audit_logs DROP CONSTRAINT phase6b_test_reject_audit;');
      }
    });

    await context.test('administrator deactivation wins before a queued clinical write can authorize again', async () => {
      const clinicalHistory = () => db.medicalRecord.findMany({ where: { animalId: other.id }, orderBy: { id: 'asc' } });
      const creationAudit = () => db.auditLog.findMany({
        where: { action: 'MEDICAL_RECORD_CREATED', entityType: 'MedicalRecord' }, orderBy: { id: 'asc' }
      });
      const existing = await clinicalHistory();
      const existingAudit = await creationAudit();
      assert.ok(existing.length > 0);
      checked(await staff.client.request('GET', records(other.id)));
      let clinical;
      try {
        const deactivated = await blockedWrite(
          (tx) => lockAccount(tx, staff.user.id),
          () => admin.client.write(`/staff/users/${staff.user.id}`, { accountStatus: 'Inactive' }, 'PATCH'),
          async (administratorPid) => {
            // The administrator holds the exclusive account lock while waiting on the employee row.
            // The clinical write passes request authentication and then waits on that advisory lock.
            clinical = staff.client.write(records(other.id), payload);
            void clinical.catch(() => {});
            const clinicalPid = await waitForBlockedPid(administratorPid);
            const [{ waitingForAdvisoryLock }] = await db.$queryRaw`SELECT EXISTS (
              SELECT 1 FROM pg_locks WHERE pid = ${clinicalPid} AND locktype = 'advisory' AND NOT granted
            ) AS "waitingForAdvisoryLock"`;
            assert.ok(waitingForAdvisoryLock);
          }
        );
        assert.equal(checked(deactivated).user.accountStatus, 'Inactive');
        expectError(await clinical, 401, 'AUTHENTICATION_REQUIRED');
        assert.deepEqual(await clinicalHistory(), existing);
        assert.deepEqual(await creationAudit(), existingAudit);
      } finally {
        await clinical?.catch(() => {});
      }
    });
  });

  test('Phase 6B migration preserves seeded Phase 5 records and initializes only unknown summary data', async (context) => {
    const legacy = new IntegrationDatabase();
    context.after(() => legacy.cleanUp());
    await legacy.setUp({ beforeMedicalMigration: async (db) => {
      await db.query(`
        BEGIN;
        INSERT INTO users (user_id, first_name, last_name, email, password_hash, role, account_status)
          VALUES (101, 'Legacy', 'Vet', 'legacy-vet@example.invalid', 'fixture', 'Staff', 'Active');
        INSERT INTO staff (staff_id, user_id, position, employment_status, is_veterinarian)
          VALUES (201, 101, 'Veterinarian', 'Active', true);
        INSERT INTO animals (animal_id, name, species, age, gender, admission_date, adoption_status)
          VALUES (301, 'Legacy Animal', 'Dog', 12, 'Unknown', '2026-11-01', 'Available');
        INSERT INTO medical_records (medical_record_id, animal_id, veterinarian_id, examination_date, record_type, diagnosis)
          VALUES (401, 301, 201, '2026-11-02', 'LegacyType', 'Legacy private diagnosis');
        INSERT INTO volunteer_opportunities (opportunity_id, title, description, duties, location, starts_at, ends_at, capacity, created_by_staff_id)
          VALUES (501, 'Legacy Shift', 'Description', 'Duties', 'Shelter', '2027-01-01 10:00Z', '2027-01-01 11:00Z', 2, 201);
        COMMIT;`);
      assert.equal(await db.query(`SELECT count(*) FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'animals' AND column_name = 'vaccination_status';`), '0');
    } });
    assert.equal(await legacy.query(`
      SELECT a.name, a.vaccination_status, a.spay_neuter_status, a.health_summary_version,
        a.general_health_summary IS NULL AND a.dietary_requirements IS NULL AND a.behavioral_summary IS NULL
        AND a.special_care_requirements IS NULL, m.record_type, m.diagnosis, m.veterinarian_id
      FROM animals a JOIN medical_records m USING (animal_id) WHERE a.animal_id = 301;`),
    'Legacy Animal|Unknown|Unknown|0|t|LegacyType|Legacy private diagnosis|201');
    assert.equal(await legacy.query('SELECT title FROM volunteer_opportunities WHERE opportunity_id = 501;'), 'Legacy Shift');
  });
}
