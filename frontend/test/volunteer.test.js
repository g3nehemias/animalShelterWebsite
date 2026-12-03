import assert from 'node:assert/strict';
import test from 'node:test';
import { hasPermission, resolvePage } from '../src/access.js';
import { centralInput, formatCentral } from '../src/volunteerDates.js';

test('Volunteer navigation restricts self-service and management to eligible account roles', () => {
    const adopter = { role: 'Adopter', accountStatus: 'Active' };
    const staff = { role: 'Staff', accountStatus: 'Active', staff: { employmentStatus: 'Active' } };
    assert.equal(resolvePage('volunteer', null), 'volunteer');
    assert.equal(resolvePage('volunteer-schedule', null), 'login');
    assert.equal(resolvePage('volunteer-application', adopter), 'volunteer-application');
    assert.equal(resolvePage('volunteer-schedule', { ...adopter, accountStatus: 'Inactive' }), 'forbidden');
    assert.equal(resolvePage('volunteer-application', staff), 'forbidden');
    assert.equal(resolvePage('admin-volunteers', staff), 'forbidden');
    for (const role of ['Manager', 'Administrator']) {
        assert.equal(hasPermission({ ...staff, role }, 'volunteers'), true);
        assert.equal(hasPermission({ ...staff, role, staff: { employmentStatus: 'Inactive' } }, 'volunteers'), false);
    }
});

test('Volunteer dates show Chicago time with correct seasonal offsets and local input precision', () => {
    assert.match(formatCentral('2030-01-13T04:30:00.000Z'), /10:30.*PM CST/);
    assert.match(formatCentral('2030-07-13T05:30:00.000Z'), /12:30.*AM CDT/);
    assert.equal(centralInput('2030-01-13T04:30:00.000Z'), '2030-01-12T22:30');
    assert.equal(centralInput('2030-07-13T05:30:00.000Z'), '2030-07-13T00:30');
    assert.equal(centralInput('2030-07-13T05:30:10.125Z'), '2030-07-13T00:30:10.125');
});
