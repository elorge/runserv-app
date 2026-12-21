'use strict';
const { forDriver, listForDriver, nameForDriver } = require('../src/utils/tripPrivacy');
const ride = () => ({ id: 'r1', customer: { firstName: 'Ada' }, corporateTrip: { purpose: 'Client visit - merger talks', department: 'Legal', costCenter: 'CC-9', company: { name: 'Acme Ltd', showNameToDrivers: false } } });

describe('company trips: what the driver sees', () => {
  test('hides the company name by default, and the purpose and anything else always', () => {
    const out = forDriver(ride());
    expect(out.corporateTrip).toEqual({ company: null });
    expect(JSON.stringify(out)).not.toMatch(/Acme|merger|Legal|CC-9|purpose/);
  });
  test('shows the company name only when the company switched it on', () => {
    const r = ride(); r.corporateTrip.company.showNameToDrivers = true;
    const out = forDriver(r);
    expect(out.corporateTrip).toEqual({ company: { name: 'Acme Ltd' } });
    expect(JSON.stringify(out)).not.toMatch(/merger|Legal|CC-9|purpose/);
  });
  test('nameForDriver: off, missing or non-true flag gives null', () => {
    expect(nameForDriver({ name: 'Acme', showNameToDrivers: false })).toBeNull();
    expect(nameForDriver({ name: 'Acme' })).toBeNull();
    expect(nameForDriver(null)).toBeNull();
    expect(nameForDriver({ name: 'Acme', showNameToDrivers: true })).toBe('Acme');
  });
  test('personal rides and missing data pass through untouched', () => {
    expect(forDriver({ id: 'r2', corporateTrip: null })).toEqual({ id: 'r2', corporateTrip: null });
    expect(forDriver(null)).toBeNull();
  });
  test('works on a list and does not change the original (the company portal still reads it whole)', () => {
    const original = ride();
    const out = listForDriver([original]);
    expect(out[0].corporateTrip.purpose).toBeUndefined();
    expect(original.corporateTrip.purpose).toBe('Client visit - merger talks');
  });
});
