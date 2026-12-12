jest.mock('react-native', () => ({ Linking: { openURL: jest.fn(() => Promise.resolve()) } }), { virtual: true });
jest.mock('expo-web-browser', () => ({ openBrowserAsync: jest.fn(() => Promise.resolve()) }), { virtual: true });
jest.mock('../api', () => ({ walletAPI: { startTopUp: jest.fn(), confirmTopUp: jest.fn() } }));

const { Linking } = require('react-native');
const WebBrowser = require('expo-web-browser');
const { walletAPI } = require('../api');
const { startTopUp, confirmTopUp, openCheckout, canTopUp } = require('../paymentGateway');

beforeEach(() => { jest.clearAllMocks(); walletAPI.startTopUp.mockReset(); walletAPI.confirmTopUp.mockReset(); });

const started = (over = {}) => ({ success: true, data: { checkoutUrl: 'https://pay.example/c', reference: 'REF-1', amount: 5000, method: 'PAYSTACK', ...over } });

describe('startTopUp', () => {
  test('asks the backend to start a payment and returns a session', async () => {
    walletAPI.startTopUp.mockResolvedValue(started());
    const s = await startTopUp({ amount: 5000 });
    expect(walletAPI.startTopUp).toHaveBeenCalledWith({ amount: 5000 });
    expect(s).toEqual({ reference: 'REF-1', checkoutUrl: 'https://pay.example/c', amount: 5000, method: 'PAYSTACK' });
  });

  test("passes the customer's own choice through (CARD / ORANGE_MONEY), and only then", async () => {
    walletAPI.startTopUp.mockResolvedValue(started({ method: 'ORANGE_MONEY' }));
    await startTopUp({ amount: 1000, method: 'ORANGE_MONEY' });
    expect(walletAPI.startTopUp).toHaveBeenCalledWith({ amount: 1000, method: 'ORANGE_MONEY' });
    await startTopUp({ amount: 1000 });
    expect(walletAPI.startTopUp).toHaveBeenLastCalledWith({ amount: 1000 });
  });

  test('shows the amount the backend actually charges (it may have rounded)', async () => {
    walletAPI.startTopUp.mockResolvedValue(started({ amount: 1501 }));
    expect((await startTopUp({ amount: 1500.6 })).amount).toBe(1501);
  });

  test('a backend answer without a checkout url is an error, not a blank screen', async () => {
    walletAPI.startTopUp.mockResolvedValue({ success: true, data: {} });
    await expect(startTopUp({ amount: 1000 })).rejects.toThrow('NO_CHECKOUT_URL');
  });

  test('the backend message (limits, unavailable) reaches the caller untouched', async () => {
    walletAPI.startTopUp.mockRejectedValue({ status: 400, message: 'Minimum top-up is ₦100' });
    await expect(startTopUp({ amount: 5 })).rejects.toMatchObject({ message: 'Minimum top-up is ₦100' });
  });

  test('nothing the screens display carries a provider name', async () => {
    walletAPI.startTopUp.mockResolvedValue(started());
    const { checkoutUrl, reference, amount } = await startTopUp({ amount: 1000 });
    expect(`${checkoutUrl}${reference}${amount}`).not.toMatch(/paystack|flutterwave|orange/i);
  });
});

describe('confirmTopUp', () => {
  const session = { reference: 'REF-1' };

  test('COMPLETED -> success, asked by our own reference', async () => {
    walletAPI.confirmTopUp.mockResolvedValue({ data: { status: 'COMPLETED' } });
    await expect(confirmTopUp(session)).resolves.toEqual({ status: 'success' });
    expect(walletAPI.confirmTopUp).toHaveBeenCalledWith({ reference: 'REF-1' });
  });

  test('PENDING -> pending; patient mode keeps asking until it settles', async () => {
    walletAPI.confirmTopUp
      .mockResolvedValueOnce({ data: { status: 'PENDING' } })
      .mockResolvedValueOnce({ data: { status: 'PENDING' } })
      .mockResolvedValueOnce({ data: { status: 'COMPLETED' } });
    await expect(confirmTopUp(session)).resolves.toEqual({ status: 'pending' });
    walletAPI.confirmTopUp.mockClear();
    walletAPI.confirmTopUp
      .mockResolvedValueOnce({ data: { status: 'PENDING' } })
      .mockResolvedValueOnce({ data: { status: 'COMPLETED' } });
    await expect(confirmTopUp(session, { attempts: 5, intervalMs: 0 })).resolves.toEqual({ status: 'success' });
    expect(walletAPI.confirmTopUp).toHaveBeenCalledTimes(2);
  });

  test('still pending after every attempt -> pending, not an error', async () => {
    walletAPI.confirmTopUp.mockResolvedValue({ data: { status: 'PENDING' } });
    await expect(confirmTopUp(session, { attempts: 3, intervalMs: 0 })).resolves.toEqual({ status: 'pending' });
    expect(walletAPI.confirmTopUp).toHaveBeenCalledTimes(3);
  });

  test('FAILED rejects with a message the screen can show, and stops asking', async () => {
    walletAPI.confirmTopUp.mockResolvedValue({ data: { status: 'FAILED', message: 'This payment was not completed.' } });
    await expect(confirmTopUp(session, { attempts: 5, intervalMs: 0 })).rejects.toThrow('This payment was not completed.');
    expect(walletAPI.confirmTopUp).toHaveBeenCalledTimes(1);
  });

  test('a backend "could not confirm yet" rejects so the screen can say so', async () => {
    walletAPI.confirmTopUp.mockRejectedValue({ status: 400, message: 'Payment verification failed' });
    await expect(confirmTopUp(session)).rejects.toMatchObject({ status: 400 });
  });

  test('no session -> refused before any network call', async () => {
    await expect(confirmTopUp(null)).rejects.toThrow('UNKNOWN_SESSION');
    await expect(confirmTopUp({})).rejects.toThrow('UNKNOWN_SESSION');
    expect(walletAPI.confirmTopUp).not.toHaveBeenCalled();
  });
});

describe('canTopUp / openCheckout', () => {
  test('canTopUp reflects what the country offers', () => {
    expect(canTopUp(['CASH', 'PAYSTACK'])).toBe(true);
    expect(canTopUp(['ORANGE_MONEY'])).toBe(true);
    expect(canTopUp(['CASH', 'WALLET'])).toBe(false);
    expect(canTopUp(undefined)).toBe(false);
  });
  test('openCheckout uses the in-app browser and falls back to the system one', async () => {
    await openCheckout('https://pay.example/a');
    expect(WebBrowser.openBrowserAsync).toHaveBeenCalledWith('https://pay.example/a', expect.any(Object));
    WebBrowser.openBrowserAsync.mockRejectedValueOnce(new Error('no browser'));
    await openCheckout('https://pay.example/b');
    expect(Linking.openURL).toHaveBeenCalledWith('https://pay.example/b');
  });
});
