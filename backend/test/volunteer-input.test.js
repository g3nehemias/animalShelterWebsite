import assert from 'node:assert/strict';
import test from 'node:test';
import { applicationCreate, centralInstant, opportunityCreate, opportunityEdit } from '../src/modules/volunteer-input.js';

test('Central wall-clock times resolve to winter and summer instants and allow overnight dates', () => {
  assert.equal(centralInstant('2030-01-12T22:30', 'Shift start').toISOString(), '2030-01-13T04:30:00.000Z');
  assert.equal(centralInstant('2030-07-13T02:00', 'Shift end').toISOString(), '2030-07-13T07:00:00.000Z');
  assert.equal(centralInstant('2030-07-13T02:00:00.1', 'Shift end').toISOString(), '2030-07-13T07:00:00.100Z');
});

test('Central wall-clock validation distinguishes clock gaps, repeated times and invalid calendar input', () => {
  assert.throws(() => centralInstant('2030-03-10T02:30', 'Shift start'), /does not exist/);
  assert.throws(() => centralInstant('2030-11-03T01:30', 'Shift end'), /ambiguous/);
  assert.throws(() => centralInstant('2030-02-30T15:00', 'Shift start'), /valid calendar/);
  assert.throws(() => centralInstant('2030-02-01T08:00Z', 'Shift start'), /local Central/);
  assert.equal(centralInstant('2030-11-03T02:00', 'Shift end').toISOString(), '2030-11-03T08:00:00.000Z');
});

test('Volunteer input rejects spoofed account data, missing consent, invalid capacity and empty edits', () => {
  const application = { phone: '555-123-4567', availability: 'Evenings', interests: 'Animal care',
    reason: 'Support the shelter', policyAgreed: true };
  assert.equal(applicationCreate.safeParse(application).success, true);
  for (const overrides of [{ fullName: 'Wrong' }, { userId: 77 }, { policyAgreed: false }, { interests: '' }, { phone: 'Not a number' }]) {
    assert.equal(applicationCreate.safeParse({ ...application, ...overrides }).success, false);
  }
  const shift = { title: 'Care', description: 'Help', duties: 'Feed animals', location: 'Shelter',
    startsAtLocal: '2030-02-01T08:00', endsAtLocal: '2030-02-01T09:00', capacity: 1 };
  assert.equal(opportunityCreate.safeParse(shift).success, true);
  assert.equal(opportunityCreate.safeParse({ ...shift, capacity: 0 }).success, false);
  assert.equal(opportunityEdit.safeParse({}).success, false);
});
