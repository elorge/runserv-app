import { arrangeBillers, SEARCH_FROM, billFee, customerLabelKey, cleanCustomer, customerOk, chargeFor, payState, newIdemKey, requestSig, isTerminal, nextPollDelay, POLL_STEPS_MS } from '../billFlow';

const fixed = { id: 'B~I', fixedAmount: true, amount: 1000 };
const open = { id: 'B~J', fixedAmount: false, amount: null };

test('labels by category and provider label', () => {
  expect(customerLabelKey('AIRTIME', open)).toBe('billPay.phoneLabel');
  expect(customerLabelKey('ELECTRICITY', {})).toBe('billPay.meterLabel');
  expect(customerLabelKey('CABLE_TV', {})).toBe('billPay.smartcardLabel');
  expect(customerLabelKey('INTERNET', { labelName: 'Account ID' })).toBe('billPay.accountLabel');
  expect(customerLabelKey('INTERNET', { labelName: 'Mobile Number' })).toBe('billPay.phoneLabel');
});
test('customer cleaning and validity', () => {
  expect(cleanCustomer(' 0803 123 4567 ')).toBe('08031234567');
  expect(customerOk('08031234567')).toBe(true);
  expect(customerOk('12')).toBe(false);
  expect(customerOk('08; DROP')).toBe(false);
});
test('chargeFor: fixed option ignores typed amount; open option uses it', () => {
  expect(chargeFor(fixed, '5')).toBe(1000);
  expect(chargeFor(open, '1,500')).toBe(1500);
  expect(chargeFor(open, 'abc')).toBe(0);
  expect(chargeFor(null, 5)).toBe(0);
});
describe('payState', () => {
  const base = { item: open, customer: '08031234567', typed: '500', balance: 2000, limits: { min: 50, max: 100000 } };
  test('ok', () => expect(payState(base)).toMatchObject({ ok: true, amount: 500 }));
  test('each reason', () => {
    expect(payState({ ...base, item: null }).reason).toBe('item');
    expect(payState({ ...base, customer: '1' }).reason).toBe('customer');
    expect(payState({ ...base, typed: '' }).reason).toBe('amount');
    expect(payState({ ...base, typed: '10' }).reason).toBe('range');
    expect(payState({ ...base, typed: '999999' }).reason).toBe('range');
    expect(payState({ ...base, needsVerify: true, verified: false }).reason).toBe('verify');
    expect(payState({ ...base, balance: 100 })).toMatchObject({ ok: false, reason: 'funds', amount: 500 });
  });
  test('limits do not apply to fixed-price options', () => expect(payState({ ...base, item: fixed, typed: '' }).ok).toBe(true));
  test('unknown balance does not block', () => expect(payState({ ...base, balance: null }).ok).toBe(true));
});
test('idempotency key is long enough and unique; signature changes with the request', () => {
  const a = newIdemKey(); const b = newIdemKey();
  expect(a).toMatch(/^[A-Za-z0-9_.:-]{8,100}$/);
  expect(a).not.toBe(b);
  const r = { category: 'AIRTIME', itemId: 'x', customer: '0803 1234567', amount: 500 };
  expect(requestSig(r)).toBe(requestSig({ ...r, customer: '08031234567' }));
  expect(requestSig(r)).not.toBe(requestSig({ ...r, amount: 600 }));
});
test('terminal states and polling schedule', () => {
  expect(isTerminal('COMPLETED')).toBe(true); expect(isTerminal('FAILED')).toBe(true); expect(isTerminal('PENDING')).toBe(false);
  expect(nextPollDelay(0)).toBe(1500);
  expect(nextPollDelay(POLL_STEPS_MS.length)).toBeNull();
  expect(POLL_STEPS_MS.reduce((a, b) => a + b, 0)).toBeLessThan(150000);
});

describe('billFee (must match the server rule)', () => {
  test('flat, percent, percent with min/max, none', () => {
    expect(billFee({ flat: 50, pct: 0, min: 0, max: 0 }, 2000)).toBe(50);
    expect(billFee({ flat: 0, pct: 1, min: 0, max: 0 }, 2550)).toBe(25.5);
    expect(billFee({ flat: 0, pct: 1, min: 20, max: 200 }, 500)).toBe(20);
    expect(billFee({ flat: 0, pct: 1, min: 20, max: 200 }, 100000)).toBe(200);
    expect(billFee({ flat: 0, pct: 0, min: 0, max: 0 }, 500)).toBe(0);
    expect(billFee(undefined, 500)).toBe(0);
    expect(billFee({ flat: 50 }, 0)).toBe(0);
  });
  test('payState includes the fee in the total and the balance check', () => {
    const rule = { flat: 50, pct: 0, min: 0, max: 0 };
    const base = { item: { id: 'x', fixedAmount: false }, customer: '08031234567', typed: '2000', limits: { min: 50, max: 100000 }, feeRule: rule };
    expect(payState({ ...base, balance: 5000 })).toMatchObject({ ok: true, amount: 2000, fee: 50, total: 2050 });
    expect(payState({ ...base, balance: 2040 })).toMatchObject({ ok: false, reason: 'funds', total: 2050 });
    expect(payState({ ...base, balance: 5000, feeRule: undefined })).toMatchObject({ ok: true, fee: 0, total: 2000 });
  });
});

describe('arrangeBillers', () => {
  const list = [{ id: 'z', name: 'Zamfara Power' }, { id: 'a', name: 'Aba Power' }, { id: 'g', name: 'GLO Airtime' }, { id: 'm', name: 'MTN Nigeria' }, { id: 'i', name: 'Ikeja Electric (IKEDC)' }, { id: 'e', name: 'Eko Electricity' }];
  test('popular first in a fixed order, the rest A-Z', () => {
    expect(arrangeBillers(list).map((b) => b.id)).toEqual(['m', 'g', 'i', 'e', 'a', 'z']);
  });
  test('search is case and punctuation insensitive', () => {
    expect(arrangeBillers(list, 'ikeja').map((b) => b.id)).toEqual(['i']);
    expect(arrangeBillers(list, '  POWER ').map((b) => b.id)).toEqual(['a', 'z']);
    expect(arrangeBillers(list, 'mtn-').map((b) => b.id)).toEqual(['m']);
    expect(arrangeBillers(list, 'nothing')).toEqual([]);
  });
  test('does not mutate and tolerates junk', () => {
    const copy = JSON.stringify(list); arrangeBillers(list, 'a'); expect(JSON.stringify(list)).toBe(copy);
    expect(arrangeBillers(null)).toEqual([]);
    expect(SEARCH_FROM).toBeGreaterThan(0);
  });
});
