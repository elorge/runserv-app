const { railsFromCreditMethods, cleanTxText } = require('../paymentRails');

describe('railsFromCreditMethods', () => {
  test('keeps the country order, drops non-top-up methods, ignores case and duplicates', () => {
    expect(railsFromCreditMethods(['CASH', 'WALLET', 'flutterwave', 'PAYSTACK', 'PAYSTACK'])).toEqual(['flutterwave', 'paystack']);
  });
  test('Orange Money maps to its rail', () => {
    expect(railsFromCreditMethods(['ORANGE_MONEY', 'CASH'])).toEqual(['orange']);
  });
  test('nothing usable -> empty, and bad input never throws', () => {
    expect(railsFromCreditMethods(['CASH', 'WALLET'])).toEqual([]);
    expect(railsFromCreditMethods(undefined)).toEqual([]);
    expect(railsFromCreditMethods(null)).toEqual([]);
  });
});

describe('cleanTxText - customers never see who carried the payment', () => {
  test.each([
    ['Wallet top-up via Paystack', 'Wallet top-up'],
    ['Wallet top-up via Flutterwave', 'Wallet top-up'],
    ['Wallet top-up via Orange Money', 'Wallet top-up'],
    ['Wallet top-up (card/bank via Paystack)', 'Wallet top-up'],
    ['Wallet top-up VIA PAYSTACK', 'Wallet top-up'],
  ])('%s -> %s', (input, expected) => {
    expect(cleanTxText(input)).toBe(expected);
  });

  test('text without a provider is untouched', () => {
    expect(cleanTxText('Ride payment - Lekki to Ikeja')).toBe('Ride payment - Lekki to Ikeja');
    expect(cleanTxText('Transfer to Ada')).toBe('Transfer to Ada');
  });

  test('MTN MoMo is a method the customer chose, so it stays in history', () => {
    expect(cleanTxText('Ride payment via MTN MoMo')).toBe('Ride payment via MTN MoMo');
    expect(cleanTxText('MoMo payment - Ride 1042')).toBe('MoMo payment - Ride 1042');
  });

  test('a description that is only a provider name still shows something', () => {
    expect(cleanTxText('Paystack')).toBe('Wallet top-up');
  });

  test('empty / non-string input is safe', () => {
    expect(cleanTxText('')).toBe('');
    expect(cleanTxText(null)).toBe('');
    expect(cleanTxText(undefined)).toBe('');
  });

  test('no provider name survives in any cleaned output', () => {
    ['via Paystack', 'Flutterwave refund', 'Orange Money cash-in', 'top-up through Paystack'].forEach((s) => {
      expect(cleanTxText(s)).not.toMatch(/paystack|flutterwave|orange/i);
    });
  });
});
