import assert from 'node:assert/strict';
import test from 'node:test';
import { createAccountApi } from '../src/accountApi.js';
import { clinicalPayload, clinicalValidation, medicalRecordsPath, shelterDate, summaryPatch, summaryValue } from '../src/medicalData.js';

test('medical entry uses the Central calendar date and validates each record type', () => {
  const today = shelterDate(new Date('2026-12-03T05:59:59Z'));
  assert.equal(today, '2026-12-02');
  assert.equal(shelterDate(new Date('2026-12-03T06:00:00Z')), '2026-12-03');
  for (const [recordType, field] of Object.entries({
    Checkup: 'diagnosis', Vaccination: 'vaccinationDetails', Medication: 'medicationDetails',
    Treatment: 'treatmentDetails', Surgery: 'treatmentDetails', Other: 'notes'
  })) {
    const record = clinicalPayload({
      veterinarianId: '32', recordType, examinationDate: today, [field]: '   Recorded detail   ', unknown: true
    });
    assert.equal(record[field], 'Recorded detail');
    assert.equal(record.veterinarianId, 32);
    assert.equal(record.nextDueDate, null);
    assert.equal(Object.hasOwn(record, 'unknown'), false);
    assert.equal(clinicalValidation(record, today), '');
    assert.match(clinicalValidation({ ...record, [field]: null }, today), /Enter/);
    assert.match(clinicalValidation({ ...record, examinationDate: '2026-12-03' }, today), /Central Time/);
    assert.match(clinicalValidation({ ...record, nextDueDate: '2026-12-01' }, today), /next due date/);
  }
});

test('summary edits include only changed approved fields and retain the read version', () => {
  const summary = {
    vaccinationStatus: 'Unknown', spayNeuterStatus: 'Intact', generalHealthSummary: 'Stable',
    dietaryRequirements: null, behavioralSummary: null, specialCareRequirements: null
  };
  const base = { summary, version: 0 };
  assert.equal(summaryPatch({ ...summary, dietaryRequirements: '   ' }, base), null);
  assert.deepEqual(summaryPatch({ ...summary, vaccinationStatus: 'UpToDate', generalHealthSummary: '', diagnosis: 'Private' }, base),
    { version: 0, vaccinationStatus: 'UpToDate', generalHealthSummary: null });
  assert.equal(summaryValue('vaccinationStatus'), 'Unknown');
  assert.equal(summaryValue('spayNeuterStatus', 'constructor'), 'Unknown');
  assert.equal(summaryValue('dietaryRequirements', null), 'Not recorded');
});

test('medical API writes use the session CSRF token and surface stale conflicts without retry', async () => {
  const requests = [];
  const api = createAccountApi(undefined, async (path, { method, headers, credentials, body }) => {
    requests.push([path, method, headers['X-CSRF-Token'], credentials, body && JSON.parse(body)]);
    if (path.endsWith('/auth/csrf')) return Response.json({ success: true, data: { csrfToken: 'test-token' } });
    if (method === 'PATCH') return Response.json({ success: false, error: { code: 'HEALTH_SUMMARY_STALE' } }, { status: 409 });
    return Response.json({ success: true, data: {} }, { status: 201 });
  });
  assert.equal(medicalRecordsPath(), '/staff/medical-records');
  assert.equal(medicalRecordsPath(42), '/staff/animals/42/medical-records');
  await api.createMedicalRecord(42, { veterinarianId: 1 });
  await assert.rejects(api.updateHealthSummary(42, { version: 0, behavioralSummary: 'Social' }),
    { status: 409, code: 'HEALTH_SUMMARY_STALE' });
  assert.deepEqual(requests.slice(1), [
    ['/api/v1/staff/animals/42/medical-records', 'POST', 'test-token', 'include', { veterinarianId: 1 }],
    ['/api/v1/staff/animals/42/health-summary', 'PATCH', 'test-token', 'include', { version: 0, behavioralSummary: 'Social' }]
  ]);
});
