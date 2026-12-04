import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { createApp } from '../src/app.js';
import { createDatabase } from '../src/database.js';
import { startHttpServer } from '../src/http-server.js';
import { assertReservationConflict, IntegrationDatabase, rejects } from './database.js';
import { expectedPrimaryKeys, expectedSrsColumns, srsForeignKeys } from './srs.js';
import { registerAuthenticationTests } from './authentication.js';
import { registerAnimalTests } from './animal-catalog.js';
import { registerAdoptionTests } from './adoption.js';
import { registerVolunteerTests } from './volunteer.js';
import { registerMedicalTests } from './medical.js';

const db = new IntegrationDatabase();
const unique = '23505';
const fk = '23503';
const constraint = '23514';
const exclusion = '23P01';

const user = (id, email = `person${id}@example.invalid`, role = 'Adopter') => `
  INSERT INTO users (user_id, first_name, last_name, email, password_hash, role, account_status)
  VALUES (${id}, ' Jane ', ' Doe ', '${email}', 'fixture-hash', '${role}', 'Active')`;
const staff = (id, userId, vet = false) => `
  INSERT INTO staff (staff_id, user_id, position, employment_status, is_veterinarian)
  VALUES (${id}, ${userId}, 'Staff', 'Active', ${vet})`;
const animal = (id, age = 18) => `
  INSERT INTO animals (animal_id, name, species, age, gender, admission_date, adoption_status)
  VALUES (${id}, 'Buddy', 'Dog', ${age}, 'Male', '2026-11-01', 'Available')`;
const weight = (value) => `
  INSERT INTO animal_weight_records (animal_id, staff_id, measurement_date, weight_value)
  VALUES (301, 201, '2026-11-26', ${value})`;
const stock = (quantity, minimum = 3) => `
  INSERT INTO inventory (item_name, quantity, category, unit, minimum_stock)
  VALUES ('Dog food', ${quantity}, 'Food', 'Bags', ${minimum})`;
const medicalRecord = (vet) => `
  INSERT INTO medical_records (animal_id, veterinarian_id, examination_date, record_type)
  VALUES (301, ${vet}, '2026-11-26', 'Checkup')`;
const medicalAppointment = (vet) => `
  INSERT INTO medical_appointments (animal_id, veterinarian_id, appointment_date, appointment_status, appointment_reason)
  VALUES (301, ${vet}, '2026-11-26T16:00:00Z', 'Scheduled', 'Checkup')`;
const shift = (day, start, end, staffId = 201) => `
  INSERT INTO staff_schedules (staff_id, shift_date, start_time, end_time)
  VALUES (${staffId}, '2026-11-${day}', '${start}', '${end}')`;
const application = (id, status = 'Pending', animalId = 301) => `
  INSERT INTO adoption_applications (
    application_id, user_id, animal_id, application_date, application_status, applicant_first_name,
    applicant_last_name, applicant_email, applicant_phone, applicant_address, applicant_city,
    applicant_state, applicant_zip_code, housing_type, own_or_rent, has_pets, pet_experience,
    reason, consent_confirmed, consent_confirmed_at, approved_at
  ) VALUES (
    ${id}, 101, ${animalId}, '2026-11-26', '${status}', 'Jane', 'Doe', 'jane@example.invalid',
    '5550100', '1 Example', 'Springfield', 'MO', '65801', 'House', 'Own', false, 'None',
    'Ready to adopt', true, now(), ${['Approved', 'Reserved'].includes(status) ? 'now()' : 'NULL'}
  )`;
const adoptionAppointment = (animalId) => `
  INSERT INTO adoption_appointments (application_id, animal_id, appointment_type, appointment_status)
  VALUES (401, ${animalId}, 'Meet and Greet', 'Draft')`;

before(async () => {
  await db.setUp();
  await db.query(`
    BEGIN;
    ${user(101)};
    ${user(102, undefined, 'Staff')};
    ${user(103, undefined, 'Staff')};
    ${staff(201, 102, true)};
    ${staff(202, 103)};
    ${animal(301)};
    ${animal(302)};
    COMMIT;
  `);
});
after(() => db.cleanUp());

test('runtime Prisma client connects to the isolated database and serves readiness', async () => {
  const configuration = db.runtimeConfiguration;
  const database = createDatabase(configuration);
  const app = createApp({ checkDatabase: database.check });
  const runtime = await startHttpServer({ app, database, host: '127.0.0.1', port: 0 });
  try {
    const { port } = runtime.server.address();
    const response = await fetch(`http://127.0.0.1:${port}/api/v1/ready`);
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { success: true, data: { status: 'ready' } });

    const [target] = await database.client.$queryRaw`SELECT current_database() AS name, current_schema() AS schema`;
    assert.deepEqual(target, { name: configuration.target.database, schema: 'public' });
    assert.equal(await database.client.animal.count(), 2);
  } finally {
    await runtime.close();
  }
});

test('01 all original public tables and the approved extension tables exist', async () => {
  const rows = await db.query(`
    SELECT table_name FROM information_schema.tables
      WHERE table_schema = 'public' AND table_type = 'BASE TABLE' ORDER BY table_name;
  `);
  assert.deepEqual(rows.split('\n').map((line) => line.trim()),
    [...new Set(expectedPrimaryKeys.map((field) => field.split('.')[0]))].sort());
});

test('02 all 61 SRS columns and 12 original foreign keys retain their mappings', async () => {
  const columns = new Set((await db.query(`
    SELECT tab.relname || '.' || col.attname || ':' || format_type(col.atttypid, col.atttypmod)
    FROM pg_attribute col JOIN pg_class tab ON tab.oid = col.attrelid
    JOIN pg_namespace ns ON ns.oid = tab.relnamespace
    WHERE ns.nspname = 'public' AND tab.relkind = 'r' AND col.attnum > 0 AND NOT col.attisdropped;
  `)).split(/\r?\n/));
  const foreignKeys = new Set((await db.query(`
    SELECT child.relname || '.' || source.attname || '->' || parent.relname || '.' || target.attname
    FROM pg_constraint c
    JOIN pg_class child ON child.oid = c.conrelid
    JOIN pg_class parent ON parent.oid = c.confrelid
    JOIN pg_attribute source ON source.attrelid = child.oid AND source.attnum = c.conkey[1]
    JOIN pg_attribute target ON target.attrelid = parent.oid AND target.attnum = c.confkey[1]
    WHERE c.contype = 'f' AND c.convalidated AND cardinality(c.conkey) = 1
      AND child.relnamespace = 'public'::regnamespace AND parent.relnamespace = 'public'::regnamespace;
  `)).split(/\r?\n/));
  assert.equal(expectedSrsColumns.length, 61);
  assert.equal(srsForeignKeys.length, 12);
  assert.deepEqual(expectedSrsColumns.filter((column) => !columns.has(column)), []);
  assert.deepEqual(srsForeignKeys.filter((key) => !foreignKeys.has(key)), []);
});

test('03 primary keys and foreign keys are enforced', async () => {
  const keys = await db.query(`
    SELECT tab.relname || '.' || col.attname FROM pg_constraint c
    JOIN pg_class tab ON tab.oid = c.conrelid
    JOIN pg_attribute col ON col.attrelid = tab.oid AND col.attnum = ANY(c.conkey)
    WHERE c.contype = 'p' AND tab.relnamespace = 'public'::regnamespace;
  `);
  assert.deepEqual(keys.split(/\r?\n/).sort(), [...expectedPrimaryKeys].sort());
  await db.check(`
    ${rejects(user(101, 'other@example.invalid'), unique, 'users_pkey')}
    ${rejects(staff(203, 9999), fk, 'staff_user_id_fkey')}
    ${rejects(application(400, 'Pending', 9999), fk, 'adoption_applications_animal_id_fkey')}
    ${rejects("INSERT INTO contact_inquiries (animal_id, name, email, message) VALUES (9999, 'Guest', 'guest@example.invalid', 'Inquiry')",
      fk, 'contact_inquiries_animal_id_fkey')}
    ${rejects('DELETE FROM users WHERE user_id = 102', fk, 'staff_user_id_fkey')}
  `);
});

test('04 duplicate user emails are rejected', () =>
  db.check(rejects(user(104, 'person101@example.invalid'), unique, 'users_email_key')));

test('05 only approved user roles are accepted', () => db.check(`
  ${user(104, undefined, 'Manager')};
  ${user(105, undefined, 'Administrator')};
  ${rejects(user(106, undefined, 'Superuser'), constraint, 'users_role_check')}
`));

test('06 a user may have zero or one Staff record', async () => {
  assert.equal(await db.query('SELECT count(*) FROM staff WHERE user_id = 101;'), '0');
  await db.check(`
    ${staff(203, 101)};
    ${rejects(staff(204, 101), unique, 'staff_user_id_key')}
  `);
});

test('07 full_name is generated on insert and changes with the split name', async () => {
  assert.equal(await db.check(`
    SELECT full_name FROM users WHERE user_id = 101;
    UPDATE users SET last_name = ' Smith ' WHERE user_id = 101 RETURNING full_name;
    ${rejects("UPDATE users SET full_name = 'Manual name' WHERE user_id = 101", '428C9', '')}
  `), 'Jane Doe\nJane Smith');
});

test('08 negative animal ages are rejected and zero months is accepted', () => db.check(`
  ${animal(303, 0)};
  ${rejects(animal(304, -1), constraint, 'animals_age_check')}
`));

test('09 zero and negative animal weights are rejected', () => db.check(`
  ${weight(15.25)};
  ${rejects(weight(0), constraint, 'animal_weight_records_positive_weight')}
  ${rejects(weight(-0.01), constraint, 'animal_weight_records_positive_weight')}
`));

test('10 negative inventory quantities and thresholds are rejected', () => db.check(`
  ${stock(0, 0)};
  ${rejects(stock(-1), constraint, 'inventory_nonnegative_stock')}
  ${rejects(stock(1, -1), constraint, 'inventory_nonnegative_stock')}
`));

test('11 veterinarian assignments require eligible Staff and historical links survive revocation', () => db.check(`
  ${medicalRecord(201)};
  ${medicalAppointment(201)};
  ${rejects(medicalRecord(202), constraint, '')}
  ${rejects(medicalAppointment(202), constraint, '')}
  ${rejects('UPDATE medical_records SET veterinarian_id = 202 WHERE animal_id = 301', constraint, '')}
  UPDATE staff SET is_veterinarian = false WHERE staff_id = 201;
  UPDATE medical_records SET notes = 'Follow-up' WHERE animal_id = 301;
  UPDATE medical_appointments SET appointment_outcome = 'Completed' WHERE animal_id = 301;
  ${rejects(medicalAppointment(201), constraint, '')}
  UPDATE staff SET is_veterinarian = true WHERE staff_id = 202;
  UPDATE medical_appointments SET veterinarian_id = 202 WHERE animal_id = 301;
`));

test('12 overlapping shifts are rejected for the same staff member', () => db.check(`
  ${shift(26, '09:00', '13:00')};
  ${shift(26, '11:00', '14:00', 202)};
  ${rejects(shift(26, '11:00', '14:00'), exclusion, 'staff_schedules_no_overlap')}
`));

test('13 an overnight shift conflicts with the next day', () => db.check(`
  ${shift(26, '22:00', '06:00')};
  ${rejects(shift(27, '05:00', '07:00'), exclusion, 'staff_schedules_no_overlap')}
`));

test('14 adjacent shifts are accepted on the same day and after midnight', () => db.check(`
  ${shift(26, '09:00', '13:00')};
  ${shift(26, '13:00', '17:00')};
  ${shift(26, '22:00', '06:00')};
  ${shift(27, '06:00', '10:00')};
`));

async function awaitActivity(applicationName, condition) {
  const deadline = Date.now() + 7_000;
  while (Date.now() < deadline) {
    const found = await db.query(`
      SELECT EXISTS (SELECT 1 FROM pg_stat_activity WHERE datname = current_database()
        AND application_name = '${applicationName}' AND ${condition});
    `);
    if (found === 't') return;
    await delay(80);
  }
  assert.fail(`Expected database activity was not observed for ${applicationName}.`);
}

test('15 only one Approved application per animal, including concurrent attempts', async () => {
  await db.check(`
    ${application(401, 'Approved')};
    ${application(402, 'Approved', 302)};
    ${rejects(application(403, 'Approved'), unique, 'adoption_applications_one_reserved_per_animal')}
  `);
  await db.query(`${application(451)}; ${application(452)};`);
  const reserve = (id) => `UPDATE adoption_applications SET application_status = 'Approved', approved_at = now() WHERE application_id = ${id};`;
  const winner = db.openSession(`SET application_name = 'asms_int_winner'; BEGIN; ${reserve(451)}`);
  let loser;
  try {
    await awaitActivity('asms_int_winner', "state = 'idle in transaction'");
    loser = db.openSession(`SET application_name = 'asms_int_loser'; BEGIN; ${reserve(452)} COMMIT;`);
    loser.child.stdin.end();
    await awaitActivity('asms_int_loser', "wait_event_type = 'Lock'");
    winner.child.stdin.end('COMMIT;\n');
    assert.equal((await winner.done).code, 0, 'Winning transaction failed.');
    assertReservationConflict(await loser.done);
    assert.equal(await db.query(`
      SELECT application_id || ':' || application_status FROM adoption_applications ORDER BY application_id;
    `), '451:Approved\n452:Pending');
  } finally {
    winner.child.stdin.destroy();
    loser?.child.stdin.destroy();
    await Promise.all([winner.done, loser?.done]);
    await db.query('DELETE FROM adoption_applications WHERE application_id IN (451, 452);');
  }
});

test('16 multiple Pending applications can coexist for the same animal', async () => {
  assert.equal(await db.check(`
    ${application(401)}; ${application(402)};
    SELECT count(*) FROM adoption_applications WHERE animal_id = 301 AND application_status = 'Pending';
  `), '2');
});

test('17 cancellation releases a reservation and preserves approval history', async () => {
  assert.equal(await db.check(`
    ${application(401, 'Approved')};
    UPDATE adoption_applications SET application_status = 'Cancelled', cancellation_reason = 'Withdrawn' WHERE application_id = 401;
    ${application(402, 'Approved')};
    SELECT application_status, approved_at IS NOT NULL
    FROM adoption_applications ORDER BY application_id;
  `), 'Cancelled|t\nApproved|t');
});

test('18 invalid application statuses are rejected', () => db.check(`
  ${application(401, 'Rejected')};
  ${rejects(application(402, 'Accepted'), constraint, 'adoption_applications_status_check')}
`));

test('19 adoption appointments must reference the same animal as the application', () => db.check(`
  ${application(401)};
  ${adoptionAppointment(301)};
  ${rejects(adoptionAppointment(302), fk, 'adoption_appointments_application_id_animal_id_fkey')}
`));

test('20 completing with a date requires an approval timestamp', async () => {
  assert.equal(await db.check(`
    ${application(401)};
    ${rejects("UPDATE adoption_applications SET application_status = 'Completed', adoption_completion_date = '2026-11-27' WHERE application_id = 401", constraint, 'adoption_applications_completion_check')}
    UPDATE adoption_applications SET application_status = 'Approved', approved_at = TIMESTAMPTZ '2026-11-26 16:00Z'
    WHERE application_id = 401;
    UPDATE adoption_applications SET application_status = 'Completed', adoption_completion_date = '2026-11-27'
    WHERE application_id = 401 RETURNING approved_at = TIMESTAMPTZ '2026-11-26 16:00Z';
  `), 't');
});

test('21 reset tokens expire after 30 minutes and only accept use within their lifetime', async () => {
  assert.equal(await db.check(`
    INSERT INTO password_reset_tokens (token_hash, user_id) VALUES (repeat('a', 64), 101)
      RETURNING expires_at = created_at + interval '30 minutes';
    UPDATE password_reset_tokens SET used_at = created_at + interval '1 minute'
      RETURNING used_at < expires_at;
    ${rejects("INSERT INTO password_reset_tokens (token_hash, user_id, expires_at) VALUES (repeat('b',64), 101, now() + interval '31 minutes')", constraint, 'password_reset_tokens_validity_check')}
    ${rejects("UPDATE password_reset_tokens SET used_at = created_at - interval '1 second'", constraint, 'password_reset_tokens_validity_check')}
    ${rejects('UPDATE password_reset_tokens SET used_at = expires_at', constraint, 'password_reset_tokens_validity_check')}
  `), 't\nt');
});

registerAuthenticationTests(db);
registerAnimalTests(db);

registerAdoptionTests(db);
registerVolunteerTests(db);
registerMedicalTests(db);

test('Phase 4 upgrades legacy reservations in an independently migrated disposable database', async (context) => {
  const legacy = new IntegrationDatabase();
  context.after(() => legacy.cleanUp());
  const approval = '2026-11-26 16:00:00+00';
  await legacy.setUp({ beforeAdoptionMigration: async (target) => {
    await target.query(`
      ${user(101)};
      ${animal(301)};
      UPDATE animals SET adoption_status = 'Reserved' WHERE animal_id = 301;
      ${application(401, 'Reserved')};
      ${application(402)};
      ${application(403, 'Cancelled')};
      UPDATE adoption_applications SET approved_at = '${approval}' WHERE application_id IN (401, 403);
      ${adoptionAppointment(301)};
    `);
    assert.equal(await target.query("SELECT application_status FROM adoption_applications WHERE application_id = 401;"), 'Reserved');
  } });
  assert.equal(await legacy.query(`
    SELECT application_id, application_status, approved_at = '${approval}', cancellation_reason IS NULL
    FROM adoption_applications ORDER BY application_id;
  `), '401|Approved|t|t\n402|Pending||t\n403|Cancelled|t|t');
  assert.equal(await legacy.query('SELECT adoption_status FROM animals WHERE animal_id = 301;'), 'Reserved');
  assert.equal(await legacy.query('SELECT application_id FROM adoption_appointments;'), '401');
  await legacy.check(`
    ${rejects(application(404, 'Approved'), unique, 'adoption_applications_one_reserved_per_animal')}
    ${rejects(application(405, 'Reserved'), constraint, 'adoption_applications_status_check')}
  `);
});
