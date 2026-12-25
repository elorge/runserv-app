import { registerActiveTrip, unregisterActiveTrip, getActiveTrip, subscribeActiveTrip, _resetActiveTrips } from '../activeTrip';

beforeEach(() => _resetActiveTrips());

test('inactive by default, active while any trip is registered', () => {
  expect(getActiveTrip().active).toBe(false);
  registerActiveTrip('a'); registerActiveTrip('b');
  expect(getActiveTrip().active).toBe(true);
  unregisterActiveTrip('a'); expect(getActiveTrip().active).toBe(true);
  unregisterActiveTrip('b'); expect(getActiveTrip().active).toBe(false);
});

test('background config comes from whichever trip asked for it, and goes away with it', () => {
  registerActiveTrip('rider'); expect(getActiveTrip().bg).toBeNull();
  registerActiveTrip('host', { bg: { kind: 'tag', tripId: 't1' } });
  expect(getActiveTrip().bg).toEqual({ kind: 'tag', tripId: 't1' });
  unregisterActiveTrip('host'); expect(getActiveTrip().bg).toBeNull();
});

test('listeners hear changes and can unsubscribe; snapshot is stable between changes', () => {
  const fn = jest.fn(); const off = subscribeActiveTrip(fn);
  registerActiveTrip('a'); expect(fn).toHaveBeenCalledTimes(1);
  expect(getActiveTrip()).toBe(getActiveTrip());
  off(); registerActiveTrip('b'); expect(fn).toHaveBeenCalledTimes(1);
});
