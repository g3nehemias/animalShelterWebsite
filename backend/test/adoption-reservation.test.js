import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const migration = readFileSync(new URL('../prisma/migrations/20261123000000_init/migration.sql', import.meta.url), 'utf8');
const adoptionMigration = readFileSync(new URL('../prisma/migrations/20261129010000_adoption_workflows/migration.sql', import.meta.url), 'utf8');
const schema = readFileSync(new URL('../prisma/schema.prisma', import.meta.url), 'utf8');

test('the migration and Prisma model declare the same partial unique reservation index', () => {
  assert.match(schema, /@@unique\(\[animalId\],\s*map:\s*"adoption_applications_one_reserved_per_animal",\s*where:\s*\{\s*applicationStatus:\s*"Approved"\s*\}\)/);
  assert.match(migration, /CREATE UNIQUE INDEX "adoption_applications_one_reserved_per_animal"\s+ON "adoption_applications"\s*\("animal_id"\)\s+WHERE\s+\(?"application_status"\s*=\s*'Reserved'\)?;/);
  assert.match(adoptionMigration, /CREATE UNIQUE INDEX "adoption_applications_one_reserved_per_animal"\s+ON "adoption_applications"\s*\("animal_id"\)\s+WHERE\s+\(?"application_status"\s*=\s*'Approved'\)?;/);
});

test('the application status check allows exactly the five approved statuses', () => {
  const constraint = migration.match(/ALTER TABLE "adoption_applications"\s+ADD CONSTRAINT "adoption_applications_status_check"\s+CHECK\s*\("application_status"\s+IN\s*\(([^)]+)\)\)/);
  assert.ok(constraint, 'adoption application status check is missing');
  assert.deepEqual(constraint[1].split(/\s*,\s*/), ["'Pending'", "'Reserved'", "'Completed'", "'Cancelled'", "'Rejected'"]);
  const updated = adoptionMigration.match(/ADD CONSTRAINT "adoption_applications_status_check"\s+CHECK\s*\("application_status"\s+IN\s*\(([^)]+)\)\)/);
  assert.ok(updated, 'updated application status check is missing');
  assert.deepEqual(updated[1].split(/\s*,\s*/), ["'Pending'", "'Approved'", "'Completed'", "'Cancelled'", "'Rejected'"]);
});

test('a completion date still requires an approval timestamp', () => {
  assert.match(migration, /ADD CONSTRAINT "adoption_applications_completion_check"\s+CHECK \("adoption_completion_date" IS NULL OR "approved_at" IS NOT NULL\)/);
});
