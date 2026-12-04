import assert from 'node:assert/strict';
import test from 'node:test';
import { healthSummaryPatch, medicalQuery, medicalRecordCreate, scopedMedicalQuery } from '../src/modules/medical-input.js';

const record = { veterinarianId: 12, examinationDate: '2024-02-29', recordType: 'Vaccination', vaccinationDetails: 'Rabies' };

test('medical input validates calendar dates, eligible field shapes and explicit record types', () => {
  assert.equal(medicalRecordCreate.safeParse({ ...record, nextDueDate: '2025-02-28' }).success, true);
  for (const overrides of [
    { examinationDate: '2025-02-29' }, { examinationDate: '0000-01-01' }, { examinationDate: '2024-02-29T00:00:00Z' },
    { nextDueDate: '2024-02-28' }, { recordType: 'Unknown' }, { veterinarianId: '12' },
    { vaccinationDetails: ' ' }, { vaccinationDetails: 'a'.repeat(2001) }, { notes: 'bad\0text' },
    { veterinarianId: 2147483648 }, { recordedByStaffId: 1 }, { animalId: 1 }
  ]) assert.equal(medicalRecordCreate.safeParse({ ...record, ...overrides }).success, false);
});

test('each medical type requires meaningful corresponding clinical content', () => {
  const base = { veterinarianId: 12, examinationDate: '2024-02-29' };
  for (const [recordType, field] of [
    ['Checkup', 'diagnosis'], ['Vaccination', 'vaccinationDetails'], ['Medication', 'medicationDetails'],
    ['Treatment', 'treatmentDetails'], ['Surgery', 'treatmentDetails'], ['Other', 'notes']
  ]) {
    assert.equal(medicalRecordCreate.safeParse({ ...base, recordType }).success, false);
    assert.equal(medicalRecordCreate.safeParse({ ...base, recordType, [field]: '  Details  ' }).data[field], 'Details');
  }
});

test('clinical search validates ranges and pagination; scoped queries cannot override the animal', () => {
  assert.deepEqual(medicalQuery.parse({ animalId: '14', veterinarianId: '15', page: '2', q: ' Atlas ' }),
    { animalId: 14, veterinarianId: 15, page: 2, limit: 24, q: 'Atlas' });
  assert.equal(medicalQuery.safeParse({ from: '2026-11-02', to: '2026-11-01' }).success, false);
  assert.equal(medicalQuery.safeParse({ limit: '101' }).success, false);
  assert.equal(scopedMedicalQuery.safeParse({ animalId: '14' }).success, false);
});

test('summary patches require a version and allow only public fields with explicit clearing', () => {
  assert.deepEqual(healthSummaryPatch.parse({ version: 0, spayNeuterStatus: 'Unknown', dietaryRequirements: null }),
    { version: 0, spayNeuterStatus: 'Unknown', dietaryRequirements: null });
  for (const input of [
    { version: 0 }, { generalHealthSummary: 'Missing version' }, { version: -1, vaccinationStatus: 'Unknown' },
    { version: 0, vaccinationStatus: 'Pending' }, { version: 0, spayNeuterStatus: null },
    { version: 0, behavioralSummary: ' ' }, { version: 0, notes: 'Private' }, { version: 0, veterinarianId: 12 }
  ]) assert.equal(healthSummaryPatch.safeParse(input).success, false);
});
