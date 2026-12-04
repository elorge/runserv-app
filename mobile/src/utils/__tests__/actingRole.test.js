jest.mock('expo-constants', () => ({ __esModule: true, default: { expoConfig: { extra: { appVariant: 'customer' } } } }));
const { userForApp, VARIANTS, rolesFor } = require('../../config/variant');

describe('userForApp', () => {
  test.each(['DRIVER', 'DELIVERY_PARTNER'])('%s becomes a customer in the customer app, real role kept', (role) => {
    const u = userForApp(VARIANTS.customer, { id: '1', role, email: 'a@b.c' });
    expect(u).toMatchObject({ id: '1', role: 'CUSTOMER', accountRole: role, email: 'a@b.c' });
  });
  test('idempotent', () => {
    const once = userForApp('customer', { id: '1', role: 'DRIVER' });
    expect(userForApp('customer', once)).toEqual(once);
  });
  test('driver app leaves a driver untouched', () => {
    const u = { id: '1', role: 'DRIVER' };
    expect(userForApp(VARIANTS.driver, u)).toBe(u);
  });
  test('customers and staff are never changed; null passes through', () => {
    const c = { id: '2', role: 'CUSTOMER' };
    expect(userForApp('customer', c)).toBe(c);
    expect(userForApp('customer', { role: 'ADMIN' })).toEqual({ role: 'ADMIN' });
    expect(userForApp('customer', null)).toBeNull();
  });
  test('registering in the customer app still only offers CUSTOMER', () => {
    expect(rolesFor(VARIANTS.customer, [{ id: 'CUSTOMER' }, { id: 'DRIVER' }, { id: 'DELIVERY_PARTNER' }]).map((r) => r.id)).toEqual(['CUSTOMER']);
  });
});
