import assert from 'node:assert/strict';
import test from 'node:test';
import { hasPermission, resolvePage } from '../src/access.js';
import { readRoute } from '../src/accountNavigation.js';
import { profileChanges, validateNewPassword } from '../src/accountFields.js';

test('guards internal and own-account routes using canonical roles and active employment', () => {
  const adopter = { role: 'Adopter', staff: null };
  const employee = (role, isVeterinarian = false, employmentStatus = 'Active') => ({ role, accountStatus: 'Active', staff: { employmentStatus, isVeterinarian } });
  assert.equal(resolvePage('account', null), 'login');
  assert.equal(resolvePage('admin-dashboard', null), 'login');
  assert.equal(resolvePage('account', adopter), 'account');
  assert.equal(resolvePage('admin-dashboard', adopter), 'forbidden');
  assert.equal(resolvePage('admin-animals', employee('Staff')), 'admin-animals');
  assert.equal(resolvePage('admin-staff-schedule', employee('Staff')), 'forbidden');
  assert.equal(resolvePage('admin-staff-schedule', employee('Manager')), 'admin-staff-schedule');
  assert.equal(resolvePage('admin-users', employee('Manager')), 'forbidden');
  assert.equal(resolvePage('admin-users', employee('Administrator')), 'admin-users');
  assert.equal(hasPermission(employee('Staff', true), 'edit-medical-records'), true);
  for (const role of ['Staff', 'Manager', 'Administrator']) {
    assert.equal(hasPermission(employee(role), 'edit-medical-records'), true);
  }
  assert.equal(hasPermission(adopter, 'edit-medical-records'), false);
  assert.equal(hasPermission(employee('Staff', true, 'Inactive'), 'edit-medical-records'), false);
  assert.equal(hasPermission({ ...employee('Administrator'), accountStatus: 'PendingActivation' }, 'users'), false);
});

test('reads confirmation fragments and removes them with history replacement', () => {
  const state = { unrelated: 'value' };
  const calls = [];
  const browser = {
    location: { pathname: '/activate-account/', search: '?source=mail', hash: '#token=fake_token' },
    history: { state, replaceState: (...args) => calls.push(args) }
  };
  assert.equal(readRoute(browser).token, 'fake_token');
  assert.deepEqual(calls, [[state, '', '/activate-account/?source=mail']]);
});

test('submits only supported changed profile fields and normalizes cleared address fields', () => {
  const user = { firstName: 'Jamie', lastName: 'Parker', phone: '555-123-4567', address: '12 Main St', city: null, state: null, zipCode: null };
  assert.deepEqual(profileChanges({ ...user, email: 'ignored@example.invalid', firstName: ' Jamie ', address: ' ' }, user), { address: null });
  const legacyUser = { ...user, phone: null };
  assert.deepEqual(profileChanges({ ...legacyUser, city: 'Springfield' }, legacyUser), { city: 'Springfield' });
  assert.throws(() => validateNewPassword('short', 'short'), /12 to 128/);
  assert.throws(() => validateNewPassword('longer passphrase', 'different passphrase'), /do not match/);
  assert.doesNotThrow(() => validateNewPassword('🐾'.repeat(12), '🐾'.repeat(12)));
});
