jest.mock('expo-task-manager', () => ({ defineTask: jest.fn(), isTaskDefined: jest.fn(() => false) }), { virtual: true });
jest.mock('expo-location', () => ({}), { virtual: true });
const mockSend = jest.fn().mockResolvedValue({});
jest.mock('../api', () => ({ tagAPI: { sendLocation: (...a) => mockSend(...a) } }));
const mockUpdate = jest.fn();
jest.mock('../socket', () => ({ __esModule: true, default: { setRole: jest.fn(), updateLocation: (...a) => mockUpdate(...a) } }));
const { deliverFix } = require('../backgroundTrip');

const loc = { timestamp: 5, coords: { latitude: 6.5, longitude: 3.1, accuracy: 9, heading: -1, speed: 4 } };
test('Tag Along fixes go to the trip endpoint', async () => {
  expect(await deliverFix({ kind: 'tag', tripId: 't1' }, loc)).toBe(true);
  expect(mockSend).toHaveBeenCalledWith('t1', { lat: 6.5, lng: 3.1, accuracy: 9 });
});
test('driver fixes go over the socket with unknown heading as null', async () => {
  expect(await deliverFix({ kind: 'socket', role: 'DRIVER' }, loc)).toBe(true);
  expect(mockUpdate).toHaveBeenCalledWith(expect.objectContaining({ latitude: 6.5, heading: null, speed: 4 }));
});
test('nothing to deliver, nothing sent', async () => {
  expect(await deliverFix(null, loc)).toBe(false); expect(await deliverFix({ kind: 'x' }, loc)).toBe(false);
});
