'use strict';
const { resolveActingRole, accountRoleOf, isActingAsCustomer } = require('../src/utils/actingRole');
const req = (variant) => ({ headers: variant === undefined ? {} : { 'x-app-variant': variant } });

describe('resolveActingRole', () => {
  test.each(['DRIVER', 'DELIVERY_PARTNER'])('%s in the customer app acts as CUSTOMER', (r) => {
    expect(resolveActingRole(r, req('customer'))).toBe('CUSTOMER');
    expect(resolveActingRole(r, req(' Customer '))).toBe('CUSTOMER');
  });
  test.each(['DRIVER', 'DELIVERY_PARTNER'])('%s in the driver app (or no header) keeps their role', (r) => {
    expect(resolveActingRole(r, req('driver'))).toBe(r);
    expect(resolveActingRole(r, req())).toBe(r);
    expect(resolveActingRole(r, req('nonsense'))).toBe(r);
  });
  test('never changes CUSTOMER or staff roles, whatever the header says', () => {
    for (const r of ['CUSTOMER', 'ADMIN', 'SUPER_ADMIN', 'SUPPORT', 'MODERATOR']) {
      expect(resolveActingRole(r, req('customer'))).toBe(r);
      expect(resolveActingRole(r, req('driver'))).toBe(r);
    }
  });
  test('helpers', () => {
    const u = { role: 'CUSTOMER', accountRole: 'DRIVER' };
    expect(accountRoleOf({ user: u })).toBe('DRIVER');
    expect(isActingAsCustomer({ user: u })).toBe(true);
    expect(isActingAsCustomer({ user: { role: 'CUSTOMER', accountRole: 'CUSTOMER' } })).toBe(false);
    expect(isActingAsCustomer({ user: { role: 'DRIVER', accountRole: 'DRIVER' } })).toBe(false);
  });
});
