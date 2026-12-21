const { onMaintenanceHit, emitMaintenanceHit, isMaintenanceError } = require('../maintenanceBus');

describe('maintenance reply detection', () => {
  it('recognises the server maintenance reply only', () => {
    expect(isMaintenanceError({ response: { status: 503, data: { maintenance: true } } })).toBe(true);
    expect(isMaintenanceError({ response: { status: 503, data: {} } })).toBe(false);
    expect(isMaintenanceError({ response: { status: 500, data: { maintenance: true } } })).toBe(false);
    expect(isMaintenanceError(new Error('network'))).toBe(false);
  });
  it('tells listeners, and stops after they unsubscribe', () => {
    const fn = jest.fn(); const off = onMaintenanceHit(fn);
    emitMaintenanceHit({ message: 'm' }); off(); emitMaintenanceHit({ message: 'x' });
    expect(fn).toHaveBeenCalledTimes(1);
  });
});
