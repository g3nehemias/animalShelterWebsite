import assert from 'node:assert/strict';
import test from 'node:test';
import { animalCreate, animalParams, animalPatch, archiveBody, publicAnimalQuery, staffAnimalQuery } from '../src/modules/animal-input.js';

const animal = { name: ' Juniper ', species: 'Dog', age: 17, gender: 'Female', admissionDate: '2026-11-28' };

test('animal input validates catalog fields and rejects writes to lifecycle and archival fields', () => {
  const created = animalCreate.parse({ ...animal, intakeWeightLb: 23.45, photoUrl: 'https://example.invalid/dog.jpg' });
  assert.equal(created.name, 'Juniper');
  assert.equal(created.admissionDate.toISOString(), '2026-11-28T00:00:00.000Z');
  for (const input of [
    { name: ' ' }, { age: -1 }, { age: 2.5 }, { intakeWeightLb: 2.345 }, { size: 'Extra Large' },
    { admissionDate: '2026-02-30' }, { photoUrl: 'javascript:alert(1)' },
    { photoUrl: 'https://user:password@example.invalid/dog.jpg' }, { photoUrl: '/local.jpg' }, { photoUrl: 'https:example.invalid' },
    { adoptionStatus: 'Adopted' }, { archivedAt: null }, { id: 1 }, { archiveReason: 'other' }
  ]) {
    assert.equal(animalCreate.safeParse({ ...animal, ...input }).success, false);
    assert.equal(animalPatch.safeParse(input).success, false);
  }
  assert.equal(animalPatch.safeParse({}).success, false);
  assert.equal(archiveBody.safeParse({ reason: '  ' }).success, false);
});

test('animal query validation bounds identifiers and pagination and separates public status filters', () => {
  assert.deepEqual(publicAnimalQuery.parse({}), { page: 1, limit: 24, status: 'Available' });
  assert.equal(publicAnimalQuery.safeParse({ minAge: '5', maxAge: '4' }).success, false);
  assert.equal(publicAnimalQuery.safeParse({ limit: '101', page: '0' }).success, false);
  assert.equal(publicAnimalQuery.safeParse({ archived: 'true' }).success, false);
  assert.equal(publicAnimalQuery.safeParse({ status: 'Fostered' }).success, false);
  assert.equal(staffAnimalQuery.parse({ archived: 'true', status: 'Fostered' }).archived, true);
  assert.equal(animalParams.safeParse({ animalId: '2147483648' }).success, false);
  assert.equal(animalParams.parse({ animalId: '12' }).animalId, 12);
});
